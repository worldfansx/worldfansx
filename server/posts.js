const express = require("express");
const jwt = require("jsonwebtoken");
const { randomUUID } = require("crypto");
const db = require("./database");
const { getSessionToken, clearSessionCookie } = require("./session");
const { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const router = express.Router();
const MAX_BYTES = 100 * 1024 * 1024;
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
module.exports=router;
