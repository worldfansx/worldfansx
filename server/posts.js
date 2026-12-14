const express = require("express");
const jwt = require("jsonwebtoken");
const { randomUUID } = require("crypto");
const db = require("./database");
const { getSessionToken, clearSessionCookie } = require("./session");
const { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const router = express.Router();
const MAX_BYTES = 100 * 1024 * 1024;
let notificationSchemaPromise;
async function ensureNotificationSchema(){
  if(!notificationSchemaPromise){
    notificationSchemaPromise=db.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
        type VARCHAR(32) NOT NULL,
        title VARCHAR(120) NOT NULL,
        body VARCHAR(240) NOT NULL,
        target_url TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        read_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id,created_at DESC);
    `).catch(err=>{notificationSchemaPromise=null;throw err;});
  }
  await notificationSchemaPromise;
}
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const AVATAR_TYPES = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' };
const TYPES = { "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp", "image/gif":"gif", "video/mp4":"mp4", "video/webm":"webm", "video/quicktime":"mov" };

function storage() {
  const required = ["S3_ENDPOINT","S3_BUCKET","S3_ACCESS_KEY_ID","S3_SECRET_ACCESS_KEY"];
  if (required.some((key) => !process.env[key])) throw new Error("Almacenamiento no configurado.");
  return new S3Client({
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: false,
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY }
  });
}
async function requireCreator(req,res,next) {
  try {
    const token = getSessionToken(req);
    if (!token) return res.status(401).json({error:"Inicia sesión para continuar."});
    const payload = jwt.verify(token,process.env.JWT_SECRET,{issuer:"worldfansx"});
    const result = await db.query("SELECT id,email,role,status FROM users WHERE id=$1",[payload.sub]);
    const user = result.rows[0];
    if (!user || user.status !== "active") return res.status(401).json({error:"Tu sesión no está disponible."});
    if (user.role !== "creator") return res.status(403).json({error:"Esta función es solo para creadores."});
    req.user=user; next();
  } catch(err) {
    if (err.name==="JsonWebTokenError" || err.name==="TokenExpiredError") { clearSessionCookie(res); return res.status(401).json({error:"Tu sesión venció. Inicia sesión otra vez."}); }
    next(err);
  }
}
function mediaType(key) {
  const ext=String(key).split(".").pop().toLowerCase();
  const found=Object.entries(TYPES).find((entry)=>entry[1]===ext);
  return found ? found[0] : "application/octet-stream";
}
async function signedMedia(key) {
  return getSignedUrl(storage(),new GetObjectCommand({Bucket:process.env.S3_BUCKET,Key:key}),{expiresIn:3600});
}

router.post("/upload-ticket",requireCreator,(req,res)=>{
  try {
    const contentType=String(req.body.contentType||"").toLowerCase();
    const size=Number(req.body.size);
    const extension=TYPES[contentType];
    if (!extension) return res.status(400).json({error:"Formato no permitido. Usa JPG, PNG, WEBP, GIF, MP4, WEBM o MOV."});
    if (!Number.isSafeInteger(size)||size<1||size>MAX_BYTES) return res.status(400).json({error:"El archivo debe pesar menos de 100 MB."});
    const key="creators/"+req.user.id+"/"+randomUUID()+"."+extension;
    const ticket=jwt.sign({sub:req.user.id,scope:"post-upload",key,contentType,size},process.env.JWT_SECRET,{expiresIn:"10m",issuer:"worldfansx"});
    res.json({uploadUrl:"/api/posts/upload/"+ticket,uploadToken:ticket,maxBytes:MAX_BYTES});
  } catch(err) { res.status(503).json({error:"El almacenamiento no está disponible por ahora."}); }
});

// La subida pasa por el servidor; las credenciales del bucket nunca llegan al navegador.
router.put("/upload/:token",async(req,res,next)=>{
  try {
    const ticket=jwt.verify(req.params.token,process.env.JWT_SECRET,{issuer:"worldfansx"});
    if(ticket.scope!=="post-upload") return res.status(403).json({error:"Permiso de subida no válido."});
    const result=await db.query("SELECT id,role,status FROM users WHERE id=$1",[ticket.sub]);
    if(!result.rows[0]||result.rows[0].role!=="creator"||result.rows[0].status!=="active") return res.status(403).json({error:"La cuenta de creador no está activa."});
    const contentType=String(req.headers["content-type"]||"").toLowerCase();
    const size=Number(req.headers["content-length"]);
    if(contentType!==ticket.contentType||size!==ticket.size||size>MAX_BYTES) return res.status(400).json({error:"El archivo no coincide con el permiso de subida."});
    await storage().send(new PutObjectCommand({Bucket:process.env.S3_BUCKET,Key:ticket.key,Body:req,ContentLength:size,ContentType:contentType}));
    res.json({ok:true});
  } catch(err) {
    if(err.name==="JsonWebTokenError"||err.name==="TokenExpiredError") return res.status(401).json({error:"El permiso de subida venció. Selecciona el archivo otra vez."});
    next(err);
  }
});

router.post("/",requireCreator,async(req,res,next)=>{
  try {
    const uploadToken=String(req.body.uploadToken||"");
    const caption=String(req.body.caption||"").trim();
    const visibility=String(req.body.visibility||"public");
    if(caption.length>2000) return res.status(400).json({error:"La descripción no puede superar 2,000 caracteres."});
    if(!["public","subscribers"].includes(visibility)) return res.status(400).json({error:"Elige contenido público o exclusivo para suscriptores."});
    let ticket;
    try { ticket=jwt.verify(uploadToken,process.env.JWT_SECRET,{issuer:"worldfansx"}); }
    catch(_) { return res.status(401).json({error:"El permiso de subida venció. Sube el archivo otra vez."}); }
    if(ticket.scope!=="post-upload"||ticket.sub!==req.user.id||!ticket.key.startsWith("creators/"+req.user.id+"/")) return res.status(403).json({error:"El archivo no pertenece a esta cuenta."});
    const head=await storage().send(new HeadObjectCommand({Bucket:process.env.S3_BUCKET,Key:ticket.key}));
    if(Number(head.ContentLength)!==ticket.size||head.ContentType!==ticket.contentType) return res.status(400).json({error:"No pudimos verificar el archivo subido."});
    const result=await db.query("INSERT INTO posts (creator_id,caption,media_storage_key,visibility,published_at) VALUES ($1,$2,$3,$4,NOW()) RETURNING id,caption,media_storage_key,visibility,published_at,created_at",[req.user.id,caption,ticket.key,visibility]);
    const post=result.rows[0];
    await ensureNotificationSchema();
    const creator=await db.query("SELECT username FROM creator_profiles WHERE user_id=$1 LIMIT 1",[req.user.id]);
    const username=creator.rows[0]?.username;
    if(username){
      const preview=caption?caption.slice(0,180):"Hay contenido nuevo disponible.";
      await db.query(`
        INSERT INTO notifications(user_id,actor_id,type,title,body,target_url)
        SELECT recipients.user_id,$1,'new_post','Nueva publicación',$2,$3
        FROM (
          SELECT fan_id AS user_id FROM subscriptions WHERE creator_id=$1 AND status='active'
          UNION
          SELECT fan_id AS user_id FROM creator_favorites WHERE creator_id=$1 AND $4='public'
        ) recipients
        WHERE recipients.user_id<>$1
      `,[req.user.id,preview,"/creador.html?u="+encodeURIComponent(username),visibility]);
    }
    res.status(201).json({message:"¡Tu publicación ya está lista!",post:{...post,media_url:await signedMedia(post.media_storage_key),media_type:ticket.contentType}});
  } catch(err) {
    if(err.name==="NotFound"||err.$metadata?.httpStatusCode===404) return res.status(400).json({error:"Primero termina de subir el archivo."});
    next(err);
  }
});

router.get("/mine",requireCreator,async(req,res,next)=>{
  try {
    const result=await db.query("SELECT id,caption,media_storage_key,visibility,published_at,created_at FROM posts WHERE creator_id=$1 ORDER BY created_at DESC LIMIT 100",[req.user.id]);
    const posts=await Promise.all(result.rows.map(async(post)=>({...post,media_url:await signedMedia(post.media_storage_key),media_type:mediaType(post.media_storage_key)})));
    res.json({posts});
  } catch(err) { next(err); }
});


router.patch("/:id",requireCreator,async(req,res,next)=>{
  try {
    const caption=String(req.body.caption||"").trim();
    const visibility=String(req.body.visibility||"");
    if(caption.length>2000)return res.status(400).json({error:"La descripción no puede superar 2,000 caracteres."});
    if(!["public","subscribers"].includes(visibility))return res.status(400).json({error:"Elige contenido público o exclusivo para suscriptores."});
    const result=await db.query(
      "UPDATE posts SET caption=$1,visibility=$2 WHERE id=$3 AND creator_id=$4 RETURNING id,caption,visibility,created_at",
      [caption,visibility,req.params.id,req.user.id]
    );
    if(!result.rows[0])return res.status(404).json({error:"No encontramos esa publicación."});
    res.json({message:"Publicación actualizada.",post:result.rows[0]});
  } catch(err){if(err.code==="22P02")return res.status(400).json({error:"ID de publicación no válido."});next(err);}
});
router.delete("/:id",requireCreator,async(req,res,next)=>{
  try {
    const result=await db.query("DELETE FROM posts WHERE id=$1 AND creator_id=$2 RETURNING id,media_storage_key",[req.params.id,req.user.id]);
    if(!result.rows[0]) return res.status(404).json({error:"No encontramos esa publicación."});
    try { await storage().send(new DeleteObjectCommand({Bucket:process.env.S3_BUCKET,Key:result.rows[0].media_storage_key})); }
    catch(storageError) { console.error("No se pudo borrar el archivo:",storageError.message); }
    res.json({ok:true,message:"Publicación eliminada."});
  } catch(err) { next(err); }
});

router.get("/public/:username",async(req,res,next)=>{
  try {
    const username=String(req.params.username||"").trim().toLowerCase();
    const result=await db.query("SELECT p.id,p.caption,p.media_storage_key,p.published_at FROM posts p JOIN creator_profiles cp ON cp.user_id=p.creator_id JOIN users u ON u.id=p.creator_id WHERE cp.username=$1 AND u.role='creator' AND u.status='active' AND p.visibility='public' AND p.published_at IS NOT NULL ORDER BY p.published_at DESC LIMIT 60",[username]);
    const posts=await Promise.all(result.rows.map(async(post)=>({id:post.id,caption:post.caption,published_at:post.published_at,media_url:await signedMedia(post.media_storage_key),media_type:mediaType(post.media_storage_key)})));
    res.json({posts});
  } catch(err) { next(err); }
});

async function requireSignedIn(req,res,next) {
  try {
    const token=getSessionToken(req);
    if(!token)return res.status(401).json({error:"Inicia sesión para continuar."});
    const payload=jwt.verify(token,process.env.JWT_SECRET,{issuer:"worldfansx"});
    const result=await db.query("SELECT id,role,status FROM users WHERE id=$1",[payload.sub]);
    const user=result.rows[0];
    if(!user||user.status!=="active")return res.status(401).json({error:"Tu sesión no está disponible."});
    req.user=user;next();
  } catch(err) {
    if(err.name==="JsonWebTokenError"||err.name==="TokenExpiredError"){clearSessionCookie(res);return res.status(401).json({error:"Tu sesión venció. Inicia sesión otra vez."});}
    next(err);
  }
}
router.post("/profile-upload-ticket",requireSignedIn,(req,res)=>{
  try {
    const contentType=String(req.body.contentType||"").toLowerCase(),size=Number(req.body.size),extension=AVATAR_TYPES[contentType];
    if(!extension)return res.status(400).json({error:"Usa una imagen JPG, PNG o WEBP."});
    if(!Number.isSafeInteger(size)||size<1||size>MAX_AVATAR_BYTES)return res.status(400).json({error:"La foto debe pesar 5 MB o menos."});
    const key="users/"+req.user.id+"/avatar/"+randomUUID()+"."+extension;
    const uploadToken=jwt.sign({sub:req.user.id,scope:"profile-avatar",key,contentType,size},process.env.JWT_SECRET,{expiresIn:"10m",issuer:"worldfansx"});
    res.json({uploadUrl:"/api/posts/profile-upload/"+uploadToken,uploadToken});
  } catch(err){res.status(503).json({error:"El almacenamiento no está disponible por ahora."});}
});
router.put("/profile-upload/:token",async(req,res,next)=>{
  try {
    const ticket=jwt.verify(req.params.token,process.env.JWT_SECRET,{issuer:"worldfansx"});
    if(ticket.scope!=="profile-avatar")return res.status(403).json({error:"Permiso de subida no válido."});
    const user=await db.query("SELECT id,status FROM users WHERE id=$1",[ticket.sub]);
    if(!user.rows[0]||user.rows[0].status!=="active")return res.status(403).json({error:"La cuenta no está activa."});
    const type=String(req.headers["content-type"]||"").toLowerCase(),size=Number(req.headers["content-length"]);
    if(type!==ticket.contentType||size!==ticket.size||size>MAX_AVATAR_BYTES)return res.status(400).json({error:"La imagen no coincide con el permiso de subida."});
    await storage().send(new PutObjectCommand({Bucket:process.env.S3_BUCKET,Key:ticket.key,Body:req,ContentLength:size,ContentType:type}));
    res.json({ok:true});
  } catch(err){if(err.name==="JsonWebTokenError"||err.name==="TokenExpiredError")return res.status(401).json({error:"El permiso venció. Selecciona la foto otra vez."});next(err);}
});
router.post("/profile/confirm",requireSignedIn,async(req,res,next)=>{
  try {
    const ticket=jwt.verify(String(req.body.uploadToken||""),process.env.JWT_SECRET,{issuer:"worldfansx"});
    if(ticket.scope!=="profile-avatar"||ticket.sub!==req.user.id||!ticket.key.startsWith("users/"+req.user.id+"/avatar/"))return res.status(403).json({error:"La foto no pertenece a esta cuenta."});
    const head=await storage().send(new HeadObjectCommand({Bucket:process.env.S3_BUCKET,Key:ticket.key}));
    if(Number(head.ContentLength)!==ticket.size||head.ContentType!==ticket.contentType)return res.status(400).json({error:"No pudimos verificar la foto."});
    const avatarUrl="/api/posts/avatar/"+req.user.id;
    await db.query("UPDATE users SET avatar_url=$1,avatar_storage_key=$2,updated_at=NOW() WHERE id=$3",[avatarUrl,ticket.key,req.user.id]);
    if(req.user.role==="creator")await db.query("UPDATE creator_profiles SET avatar_url=$1 WHERE user_id=$2",[avatarUrl,req.user.id]);
    res.json({message:"Tu foto de perfil se actualizó.",avatar_url:avatarUrl});
  } catch(err){if(err.name==="JsonWebTokenError"||err.name==="TokenExpiredError")return res.status(401).json({error:"El permiso venció. Selecciona la foto otra vez."});if(err.name==="NotFound"||err.$metadata?.httpStatusCode===404)return res.status(400).json({error:"Primero termina de subir la foto."});next(err);}
});
router.get("/avatar/:userId",async(req,res,next)=>{
  try {
    const result=await db.query("SELECT avatar_storage_key FROM users WHERE id=$1 AND status='active'",[req.params.userId]);
    if(!result.rows[0]||!result.rows[0].avatar_storage_key)return res.status(404).end();
    const signed=await getSignedUrl(storage(),new GetObjectCommand({Bucket:process.env.S3_BUCKET,Key:result.rows[0].avatar_storage_key}),{expiresIn:3600});
    res.redirect(302,signed);
  } catch(err){next(err);}
});


/* Portada del perfil público del creador. */
router.post("/cover-upload-ticket",requireCreator,(req,res)=>{
  try {
    const contentType=String(req.body.contentType||"").toLowerCase(),size=Number(req.body.size),extension=AVATAR_TYPES[contentType];
    if(!extension)return res.status(400).json({error:"Usa una imagen JPG, PNG o WEBP."});
    if(!Number.isSafeInteger(size)||size<1||size>5*1024*1024)return res.status(400).json({error:"La portada debe pesar 5 MB o menos."});
    const key="users/"+req.user.id+"/cover/"+randomUUID()+"."+extension;
    const uploadToken=jwt.sign({sub:req.user.id,scope:"profile-cover",key,contentType,size},process.env.JWT_SECRET,{expiresIn:"10m",issuer:"worldfansx"});
    res.json({uploadUrl:"/api/posts/cover-upload/"+uploadToken,uploadToken});
  } catch(err){res.status(503).json({error:"El almacenamiento no está disponible por ahora."});}
});
router.put("/cover-upload/:token",async(req,res,next)=>{
  try {
    const ticket=jwt.verify(req.params.token,process.env.JWT_SECRET,{issuer:"worldfansx"});
    if(ticket.scope!=="profile-cover")return res.status(403).json({error:"Permiso de subida no válido."});
    const user=await db.query("SELECT id,role,status FROM users WHERE id=$1",[ticket.sub]);
    if(!user.rows[0]||user.rows[0].role!=="creator"||user.rows[0].status!=="active")return res.status(403).json({error:"La cuenta de creador no está activa."});
    const type=String(req.headers["content-type"]||"").toLowerCase(),size=Number(req.headers["content-length"]);
    if(type!==ticket.contentType||size!==ticket.size||size>5*1024*1024)return res.status(400).json({error:"La imagen no coincide con el permiso de subida."});
    await storage().send(new PutObjectCommand({Bucket:process.env.S3_BUCKET,Key:ticket.key,Body:req,ContentLength:size,ContentType:type}));
    res.json({ok:true});
  } catch(err){if(err.name==="JsonWebTokenError"||err.name==="TokenExpiredError")return res.status(401).json({error:"El permiso venció. Selecciona la portada otra vez."});next(err);}
});
router.post("/cover/confirm",requireCreator,async(req,res,next)=>{
  try {
    const ticket=jwt.verify(String(req.body.uploadToken||""),process.env.JWT_SECRET,{issuer:"worldfansx"});
    if(ticket.scope!=="profile-cover"||ticket.sub!==req.user.id||!ticket.key.startsWith("users/"+req.user.id+"/cover/"))return res.status(403).json({error:"La portada no pertenece a esta cuenta."});
    const head=await storage().send(new HeadObjectCommand({Bucket:process.env.S3_BUCKET,Key:ticket.key}));
    if(Number(head.ContentLength)!==ticket.size||head.ContentType!==ticket.contentType)return res.status(400).json({error:"No pudimos verificar la portada."});
    const coverUrl="/api/posts/cover/"+req.user.id;
    await db.query("UPDATE creator_profiles SET cover_url=$1,cover_storage_key=$2 WHERE user_id=$3",[coverUrl,ticket.key,req.user.id]);
    res.json({message:"La portada de tu perfil se actualizó.",cover_url:coverUrl});
  } catch(err){if(err.name==="JsonWebTokenError"||err.name==="TokenExpiredError")return res.status(401).json({error:"El permiso venció. Selecciona la portada otra vez."});if(err.name==="NotFound"||err.$metadata?.httpStatusCode===404)return res.status(400).json({error:"Primero termina de subir la portada."});next(err);}
});
router.get("/cover/:userId",async(req,res,next)=>{
  try {
    const result=await db.query("SELECT cp.cover_storage_key FROM creator_profiles cp JOIN users u ON u.id=cp.user_id WHERE cp.user_id=$1 AND u.role='creator' AND u.status='active'",[req.params.userId]);
    if(!result.rows[0]||!result.rows[0].cover_storage_key)return res.status(404).end();
    const signed=await getSignedUrl(storage(),new GetObjectCommand({Bucket:process.env.S3_BUCKET,Key:result.rows[0].cover_storage_key}),{expiresIn:3600});
    res.redirect(302,signed);
  } catch(err){next(err);}
});

module.exports=router;
