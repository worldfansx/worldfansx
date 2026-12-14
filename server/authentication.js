const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("./database");
const { getSessionToken, setSessionCookie, clearSessionCookie } = require("./session");

const router = express.Router();

const messagingSchemaSql = `
CREATE TABLE IF NOT EXISTS conversations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 participant_low UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 participant_high UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CHECK(participant_low < participant_high),
 UNIQUE(participant_low,participant_high)
);
CREATE TABLE IF NOT EXISTS direct_messages (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 body TEXT NOT NULL CHECK(char_length(body) BETWEEN 1 AND 3000),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_direct_messages_conversation ON direct_messages(conversation_id,created_at DESC);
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
`;
let messagingSchemaPromise;
async function ensureMessagingSchema(req,res,next){
 try{
  if(!messagingSchemaPromise) messagingSchemaPromise=db.query(messagingSchemaSql).catch(err=>{messagingSchemaPromise=null;throw err;});
  await messagingSchemaPromise;
  next();
 }catch(err){next(err);}
}


function createToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "365d", issuer: "worldfansx" }
  );
}

async function requireCreator(req, res, next) {
  try {
    const token = getSessionToken(req);
    if (!token) return res.status(401).json({ error: "Inicia sesión para continuar." });
    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: "worldfansx" });
    const { rows } = await db.query(
      "SELECT id, email, role, status, avatar_url FROM users WHERE id = $1",
      [payload.sub]
    );
    const user = rows[0];
    if (!user || user.status !== "active") return res.status(401).json({ error: "Tu sesión no está disponible." });
    if (user.role !== "creator") return res.status(403).json({ error: "Esta función es solo para creadores aprobados." });
    req.user = user;
    next();
  } catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Tu sesión venció. Inicia sesión otra vez." });
    }
    next(err);
  }
}


async function requireSupportUser(req, res, next) {
  try {
    const token = getSessionToken(req);
    if (!token) return res.status(401).json({ error: "Inicia sesión para contactar con soporte." });
    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: "worldfansx" });
    const { rows } = await db.query("SELECT id, role, status FROM users WHERE id=$1", [payload.sub]);
    const user = rows[0];
    if (!user || user.status !== "active" || !["fan","creator"].includes(user.role)) {
      return res.status(403).json({ error: "Tu cuenta no puede abrir solicitudes de soporte." });
    }
    req.user = user;
    next();
  } catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Tu sesión venció. Inicia sesión otra vez." });
    }
    next(err);
  }
}

async function requireFan(req, res, next) {
  try {
    const token = getSessionToken(req);
    if (!token) return res.status(401).json({ error: "Inicia sesión como fan para guardar favoritos." });
    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: "worldfansx" });
    const { rows } = await db.query("SELECT id, role, status FROM users WHERE id = $1", [payload.sub]);
    const user = rows[0];
    if (!user || user.status !== "active") return res.status(401).json({ error: "Tu sesión no está disponible." });
    if (user.role !== "fan") return res.status(403).json({ error: "Los favoritos están disponibles para cuentas de fans." });
    req.user = user;
    next();
  } catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Tu sesión venció. Inicia sesión otra vez." });
    }
    next(err);
  }
}



router.post("/reports", requireFan, async (req,res,next)=>{
  try{
    const postId=String(req.body.postId||"").trim()||null;
    const username=String(req.body.username||"").trim().toLowerCase();
    const reason=String(req.body.reason||"").trim().slice(0,80);
    const details=String(req.body.details||"").trim().slice(0,1000);
    if(!reason)return res.status(400).json({error:"Selecciona el motivo del reporte."});
    if(!postId&&!username)return res.status(400).json({error:"No encontramos el contenido que quieres reportar."});
    let reportedUserId=null;
    if(postId){
      const found=await db.query("SELECT p.creator_id FROM posts p JOIN users u ON u.id=p.creator_id WHERE p.id=$1 AND u.role='creator' AND u.status='active'",[postId]);
      if(!found.rows[0])return res.status(404).json({error:"La publicación ya no está disponible."});
      reportedUserId=found.rows[0].creator_id;
    }else{
      const found=await db.query("SELECT user_id FROM creator_profiles WHERE username=$1",[username]);
      if(!found.rows[0])return res.status(404).json({error:"No encontramos ese perfil."});
      reportedUserId=found.rows[0].user_id;
    }
    if(reportedUserId===req.user.id)return res.status(400).json({error:"No puedes reportar tu propio contenido."});
    const recent=await db.query("SELECT COUNT(*)::int AS total FROM reports WHERE reporter_id=$1 AND created_at>NOW()-INTERVAL '1 hour'",[req.user.id]);
    if(recent.rows[0].total>=10)return res.status(429).json({error:"Has enviado varios reportes recientemente. Inténtalo más tarde."});
    const inserted=await db.query("INSERT INTO reports (reporter_id,post_id,reported_user_id,reason,details) VALUES ($1,$2,$3,$4,$5) RETURNING id,created_at",[req.user.id,postId,reportedUserId,reason,details||null]);
    res.status(201).json({message:"Gracias. Recibimos tu reporte y nuestro equipo lo revisará.",report:inserted.rows[0]});
  }catch(err){if(err.code==="22P02")return res.status(400).json({error:"El reporte no es válido."});next(err);}
});

router.post("/register", async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const role = "fan";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Introduce un correo válido." });
    }
    if (password.length < 12) {
      return res.status(400).json({ error: "La contraseña debe tener al menos 12 caracteres." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const result = await db.query(
      `INSERT INTO users (email, password_hash, role, status)
       VALUES ($1, $2, $3, 'active')
       RETURNING id, email, role, status, created_at`,
      [email, passwordHash, role]
    );

    const user = result.rows[0];
    setSessionCookie(res, createToken(user));
    return res.status(201).json({
      message: "Cuenta de fan creada. Si resides en República Dominicana, puedes solicitar una cuenta de creador desde tu panel.",
      user
    });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Ese correo ya está registrado." });
    next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const result = await db.query(
      "SELECT id, email, password_hash, role, status FROM users WHERE email = $1",
      [email]
    );
    const user = result.rows[0];
    if (!user || !user.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: "Correo o contraseña incorrectos." });
    }
    if (user.status === "suspended" || user.status === "closed") {
      return res.status(403).json({ error: "La cuenta no está disponible." });
    }
    setSessionCookie(res, createToken(user));
    return res.json({
      user: { id: user.id, email: user.email, role: user.role, status: user.status }
    });
  } catch (err) {
    next(err);
  }
});

router.get("/me", async (req, res, next) => {
  try {
    const token = getSessionToken(req);
    if (!token) return res.status(401).json({ error: "No hay una sesión activa." });
    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: "worldfansx" });
    const { rows } = await db.query(
      "SELECT id, email, role, status, avatar_url FROM users WHERE id = $1",
      [payload.sub]
    );
    const user = rows[0];
    if (!user || user.status === "suspended" || user.status === "closed") {
      clearSessionCookie(res);
      return res.status(401).json({ error: "La sesión ya no está disponible." });
    }
    return res.json({ user });
  } catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
      clearSessionCookie(res);
      return res.status(401).json({ error: "La sesión venció. Inicia sesión otra vez." });
    }
    next(err);
  }
});


// Solicitud de cuenta de creador: requiere residencia declarada en República Dominicana y aprobación administrativa.
router.post("/creator/apply", async (req, res, next) => {
  const token = getSessionToken(req);
  if (!token) return res.status(401).json({ error: "Inicia sesión para continuar." });
  let payload;
  try { payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: "worldfansx" }); }
  catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Tu sesión venció. Inicia sesión otra vez." });
    }
    return next(err);
  }
  try {
    const province = String(req.body.province || "").trim();
    const municipality = String(req.body.municipality || "").trim();
    const confirmed = req.body.residencyConfirmed === true;
    if (!confirmed) return res.status(400).json({ error: "Debes confirmar que resides en República Dominicana." });
    if (province.length < 2 || province.length > 80 || municipality.length < 2 || municipality.length > 80) {
      return res.status(400).json({ error: "Indica tu provincia y municipio." });
    }
    const { rows } = await db.query("SELECT id, role, status FROM users WHERE id=$1", [payload.sub]);
    const user = rows[0];
    if (!user || user.status !== "active") return res.status(403).json({ error: "Tu cuenta no está activa." });
    if (user.role === "admin") return res.status(403).json({ error: "Las cuentas administrativas no pueden solicitar este rol." });
    if (user.role === "creator") return res.status(409).json({ error: "Tu cuenta ya es de creador." });
    const result = await db.query(
      `INSERT INTO creator_applications (user_id, country_code, province, municipality, residency_confirmed)
       VALUES ($1,'DO',$2,$3,TRUE)
       ON CONFLICT (user_id) DO UPDATE SET province=EXCLUDED.province, municipality=EXCLUDED.municipality,
       residency_confirmed=TRUE, status='pending', reviewed_by=NULL, reviewed_at=NULL, review_note=NULL
       RETURNING id,status`,
      [user.id, province, municipality]
    );
    res.status(201).json({ message: "Solicitud enviada. El equipo revisará que cumplas el requisito de residencia en República Dominicana.", application: result.rows[0] });
  } catch (err) { next(err); }
});

router.get("/creator/application", async (req, res, next) => {
  try {
    const token = getSessionToken(req);
    if (!token) return res.status(401).json({ error: "Inicia sesión para continuar." });
    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: "worldfansx" });
    const { rows } = await db.query("SELECT status,province,municipality,review_note,created_at FROM creator_applications WHERE user_id=$1", [payload.sub]);
    res.json({ application: rows[0] || null });
  } catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") return res.status(401).json({ error: "Tu sesión venció." });
    next(err);
  }
});

// Perfil de creador: se crea automáticamente la primera vez que se consulta.
router.get("/creator/profile", requireCreator, async (req, res, next) => {
  try {
    const base = req.user.email.split("@")[0].toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24) || "creador";
    const username = base + "_" + req.user.id.replace(/-/g, "").slice(0, 6);
    const { rows } = await db.query(
      `INSERT INTO creator_profiles (user_id, username, display_name)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
       RETURNING username, display_name, bio, avatar_url, cover_url, monthly_price_cents, currency`,
      [req.user.id, username, base]
    );
    res.json({ profile: rows[0] });
  } catch (err) { next(err); }
});

router.put("/creator/profile", requireCreator, async (req, res, next) => {
  try {
    const username = String(req.body.username || "").trim().toLowerCase();
    const displayName = String(req.body.display_name || "").trim();
    const bio = String(req.body.bio || "").trim();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      return res.status(400).json({ error: "El usuario debe tener 3 a 30 caracteres: letras, números o guion bajo." });
    }
    if (displayName.length < 2 || displayName.length > 80) {
      return res.status(400).json({ error: "El nombre público debe tener entre 2 y 80 caracteres." });
    }
    if (bio.length > 500) return res.status(400).json({ error: "La biografía no puede superar 500 caracteres." });
    const { rows } = await db.query(
      `INSERT INTO creator_profiles (user_id, username, display_name, bio)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE
       SET username = EXCLUDED.username, display_name = EXCLUDED.display_name, bio = EXCLUDED.bio
       RETURNING username, display_name, bio, avatar_url, cover_url, monthly_price_cents, currency`,
      [req.user.id, username, displayName, bio]
    );
    res.json({ profile: rows[0], message: "Tu perfil se guardó correctamente." });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Ese nombre de usuario ya está ocupado." });
    next(err);
  }
});



/* Resumen privado de ingresos del creador: solo pagos confirmados. */
router.get("/creator/earnings", requireCreator, async (req, res, next) => {
  try {
    const [transactions, subscriptions, payouts] = await Promise.all([
      db.query(
        `SELECT currency,
                COALESCE(SUM(creator_share_cents),0)::bigint AS earned_cents,
                COUNT(*)::int AS payment_count
         FROM transactions
         WHERE creator_id=$1 AND status='succeeded'
         GROUP BY currency ORDER BY currency`,
        [req.user.id]
      ),
      db.query(
        "SELECT COUNT(*)::int AS total FROM subscriptions WHERE creator_id=$1 AND status='active'",
        [req.user.id]
      ),
      db.query(
        `SELECT currency,
                COALESCE(SUM(amount_cents) FILTER (WHERE status IN ('requested','under_review','approved')),0)::bigint AS pending_cents,
                COALESCE(SUM(amount_cents) FILTER (WHERE status='paid'),0)::bigint AS paid_cents
         FROM payouts WHERE creator_id=$1 GROUP BY currency ORDER BY currency`,
        [req.user.id]
      )
    ]);
    res.json({
      transactions: transactions.rows.map(row => ({
        currency: row.currency,
        earnedCents: Number(row.earned_cents),
        paymentCount: row.payment_count
      })),
      activeSubscribers: subscriptions.rows[0].total,
      payouts: payouts.rows.map(row => ({
        currency: row.currency,
        pendingCents: Number(row.pending_cents),
        paidCents: Number(row.paid_cents)
      })),
      note: "Solo se cuentan pagos confirmados. Las suscripciones y pagos todavía dependen de la integración de un proveedor de pagos."
    });
  } catch (err) { next(err); }
});

// Perfil público de un creador activo: solo expone datos destinados a mostrarse.
router.get("/public/:username", async (req, res, next) => {
  try {
    const username = String(req.params.username || "").trim().toLowerCase();
    const { rows } = await db.query(
      `SELECT cp.username, cp.display_name, cp.bio, cp.avatar_url, cp.cover_url
       FROM creator_profiles cp
       JOIN users u ON u.id = cp.user_id
       WHERE cp.username = $1 AND u.role = 'creator' AND u.status = 'active'
       LIMIT 1`,
      [username]
    );
    if (!rows[0]) return res.status(404).json({ error: "No encontramos ese perfil de creador." });
    return res.json({ profile: rows[0] });
  } catch (err) { next(err); }
});


/* Directorio público de creadores activos. */
router.get("/creators", async (req, res, next) => {
  try {
    const search = String(req.query.search || "").trim().slice(0, 60);
    const { rows } = await db.query(
      `SELECT cp.username, cp.display_name, cp.bio, cp.avatar_url, cp.cover_url,
              cp.monthly_price_cents, cp.currency,
              (SELECT COUNT(*)::int FROM posts p WHERE p.creator_id = cp.user_id AND p.published_at IS NOT NULL) AS post_count
       FROM creator_profiles cp
       JOIN users u ON u.id = cp.user_id
       WHERE u.role = 'creator' AND u.status = 'active'
         AND ($1 = '' OR cp.display_name ILIKE '%' || $1 || '%' OR cp.username ILIKE '%' || $1 || '%')
       ORDER BY post_count DESC, cp.created_at DESC
       LIMIT 12`,
      [search]
    );
    res.json({ creators: rows });
  } catch (err) { next(err); }
});


/* Favoritos personales de cada fan. */
router.get("/favorites", requireFan, async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT cf.creator_id, cp.username, cp.display_name, cp.bio, cp.avatar_url
       FROM creator_favorites cf
       JOIN creator_profiles cp ON cp.user_id = cf.creator_id
       JOIN users u ON u.id = cf.creator_id
       WHERE cf.fan_id = $1 AND u.role = 'creator' AND u.status = 'active'
       ORDER BY cf.created_at DESC`,
      [req.user.id]
    );
    res.json({ favorites: rows });
  } catch (err) { next(err); }
});

router.post("/favorites/:username", ensureMessagingSchema, requireFan, async (req, res, next) => {
  try {
    const username = String(req.params.username || "").trim().toLowerCase();
    const { rows } = await db.query(
      `SELECT cp.user_id
       FROM creator_profiles cp
       JOIN users u ON u.id = cp.user_id
       WHERE cp.username = $1 AND u.role = 'creator' AND u.status = 'active'
       LIMIT 1`,
      [username]
    );
    if (!rows[0]) return res.status(404).json({ error: "No encontramos ese creador." });
    const saved = await db.query(
      "INSERT INTO creator_favorites (fan_id, creator_id) VALUES ($1, $2) ON CONFLICT (fan_id, creator_id) DO NOTHING RETURNING creator_id",
      [req.user.id, rows[0].user_id]
    );
    if (saved.rowCount) {
      await db.query(
        "INSERT INTO notifications (user_id, actor_id, type, title, body, target_url) VALUES ($1, $2, 'new_favorite', 'Nuevo favorito', 'Un fan guardó tu perfil en favoritos.', '/cuenta.html#notifications-center')",
        [rows[0].user_id, req.user.id]
      );
    }
    res.status(200).json({ ok: true, saved: true, username });
  } catch (err) { next(err); }
});

router.delete("/favorites/:username", requireFan, async (req, res, next) => {
  try {
    const username = String(req.params.username || "").trim().toLowerCase();
    await db.query(
      `DELETE FROM creator_favorites cf
       USING creator_profiles cp
       WHERE cf.creator_id = cp.user_id AND cf.fan_id = $1 AND cp.username = $2`,
      [req.user.id, username]
    );
    res.json({ ok: true, saved: false, username });
  } catch (err) { next(err); }
});



/* Mensajes privados y notificaciones: datos aislados por usuario y conversación. */
router.get("/messages/conversations", ensureMessagingSchema, requireSupportUser, async (req,res,next)=>{
 try{
  const {rows}=await db.query(`SELECT c.id,c.updated_at,
   CASE WHEN c.participant_low=$1 THEN c.participant_high ELSE c.participant_low END AS other_user_id,
   u.email AS other_email,cp.username,COALESCE(cp.display_name,u.email) AS display_name,cp.avatar_url,
   (SELECT body FROM direct_messages dm WHERE dm.conversation_id=c.id ORDER BY dm.created_at DESC LIMIT 1) AS last_message,
   (SELECT COUNT(*)::int FROM direct_messages dm WHERE dm.conversation_id=c.id AND dm.sender_id<>$1 AND dm.read_at IS NULL) AS unread_count
   FROM conversations c JOIN users u ON u.id=CASE WHEN c.participant_low=$1 THEN c.participant_high ELSE c.participant_low END
   LEFT JOIN creator_profiles cp ON cp.user_id=u.id
   WHERE c.participant_low=$1 OR c.participant_high=$1 ORDER BY c.updated_at DESC LIMIT 50`,[req.user.id]);
  res.json({conversations:rows});
 }catch(err){next(err);}
});
router.get("/messages/:conversationId", ensureMessagingSchema, requireSupportUser, async(req,res,next)=>{
 try{
  const owned=await db.query("SELECT id FROM conversations WHERE id=$1 AND (participant_low=$2 OR participant_high=$2)",[req.params.conversationId,req.user.id]);
  if(!owned.rows[0])return res.status(404).json({error:"No encontramos esa conversación."});
  const {rows}=await db.query(`SELECT dm.id,dm.sender_id,dm.body,dm.created_at,dm.read_at,COALESCE(cp.display_name,u.email) AS sender_name
   FROM direct_messages dm JOIN users u ON u.id=dm.sender_id LEFT JOIN creator_profiles cp ON cp.user_id=u.id
   WHERE dm.conversation_id=$1 ORDER BY dm.created_at DESC LIMIT 100`,[req.params.conversationId]);
  await db.query("UPDATE direct_messages SET read_at=NOW() WHERE conversation_id=$1 AND sender_id<>$2 AND read_at IS NULL",[req.params.conversationId,req.user.id]);
  res.json({messages:rows.reverse()});
 }catch(err){if(err.code==="22P02")return res.status(400).json({error:"Conversación no válida."});next(err);}
});
router.post("/messages", ensureMessagingSchema, requireSupportUser, async(req,res,next)=>{
 try{
  const username=String(req.body.username||"").trim().replace(/^@/,"").toLowerCase();
  const body=String(req.body.body||"").trim();
  if(!username)return res.status(400).json({error:"Escribe el usuario destinatario."});
  if(body.length<1||body.length>3000)return res.status(400).json({error:"El mensaje debe tener entre 1 y 3,000 caracteres."});
  const recent=await db.query("SELECT COUNT(*)::int AS total FROM direct_messages WHERE sender_id=$1 AND created_at>NOW()-INTERVAL '1 hour'",[req.user.id]);
  if(recent.rows[0].total>=30)return res.status(429).json({error:"Has enviado muchos mensajes en poco tiempo. Inténtalo más tarde."});
  const found=await db.query(`SELECT u.id FROM users u LEFT JOIN creator_profiles cp ON cp.user_id=u.id
   WHERE (cp.username=$1 OR lower(split_part(u.email,'@',1))=$1) AND u.status='active' AND u.role IN ('fan','creator') LIMIT 1`,[username]);
  const recipient=found.rows[0];
  if(!recipient)return res.status(404).json({error:"No encontramos una cuenta activa con ese usuario."});
  if(recipient.id===req.user.id)return res.status(400).json({error:"No puedes enviarte mensajes a ti mismo."});
  const pair=[req.user.id,recipient.id].sort();
  const conv=await db.query(`INSERT INTO conversations(participant_low,participant_high) VALUES($1,$2)
   ON CONFLICT(participant_low,participant_high) DO UPDATE SET updated_at=NOW() RETURNING id`,pair);
  const conversationId=conv.rows[0].id;
  const inserted=await db.query("INSERT INTO direct_messages(conversation_id,sender_id,body) VALUES($1,$2,$3) RETURNING id,sender_id,body,created_at",[conversationId,req.user.id,body]);
  await db.query("UPDATE conversations SET updated_at=NOW() WHERE id=$1",[conversationId]);
  await db.query("INSERT INTO notifications(user_id,actor_id,type,title,body,target_url) VALUES($1,$2,'message','Nuevo mensaje',$3,'/cuenta.html#messages-center')",[recipient.id,req.user.id,body.slice(0,180)]);
  res.status(201).json({conversationId,message:inserted.rows[0],notice:"Mensaje enviado."});
 }catch(err){if(err.code==="22P02")return res.status(400).json({error:"El usuario no es válido."});next(err);}
});
router.get("/notifications", ensureMessagingSchema, requireSupportUser, async(req,res,next)=>{
 try{const {rows}=await db.query("SELECT id,type,title,body,target_url,created_at,read_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",[req.user.id]);res.json({notifications:rows,unreadCount:rows.filter(x=>!x.read_at).length});}
 catch(err){next(err);}
});
router.patch("/notifications/:id/read", ensureMessagingSchema, requireSupportUser, async(req,res,next)=>{
 try{const {rowCount}=await db.query("UPDATE notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=$1 AND user_id=$2",[req.params.id,req.user.id]);if(!rowCount)return res.status(404).json({error:"No encontramos esa notificación."});res.json({ok:true});}
 catch(err){if(err.code==="22P02")return res.status(400).json({error:"Notificación no válida."});next(err);}
});

/* Centro de soporte: cada usuario solo puede consultar sus propios casos. */
router.get("/support/tickets", requireSupportUser, async (req, res, next) => {
  try {
    const { rows } = await db.query(
      "SELECT id,category,subject,message,status,staff_reply,replied_at,created_at,updated_at FROM support_tickets WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",
      [req.user.id]
    );
    res.json({ tickets: rows });
  } catch (err) { next(err); }
});

router.post("/support/tickets", ensureMessagingSchema, requireSupportUser, async (req, res, next) => {
  try {
    const categories = ["account","login","profile","posts","payments","security","other"];
    const category = String(req.body.category || "other").trim();
    const subject = String(req.body.subject || "").trim();
    const message = String(req.body.message || "").trim();
    if (!categories.includes(category)) return res.status(400).json({ error: "Selecciona una categoría válida." });
    if (subject.length < 4 || subject.length > 120) return res.status(400).json({ error: "El asunto debe tener entre 4 y 120 caracteres." });
    if (message.length < 10 || message.length > 4000) return res.status(400).json({ error: "Describe el problema con entre 10 y 4,000 caracteres." });
    const { rows } = await db.query(
      "INSERT INTO support_tickets (user_id,category,subject,message) VALUES ($1,$2,$3,$4) RETURNING id,category,subject,message,status,created_at",
      [req.user.id,category,subject,message]
    );
    await db.query(
      `INSERT INTO notifications (user_id, actor_id, type, title, body, target_url)
       SELECT id, $1, 'support_ticket', 'Nueva solicitud de soporte', $2, '/admin.html'
       FROM users WHERE role='admin' AND status='active'`,
      [req.user.id, subject.slice(0, 180)]
    );
    res.status(201).json({ ticket: rows[0], message: "Tu solicitud fue enviada. Puedes consultar su estado en esta sección." });
  } catch (err) { next(err); }
});

router.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  return res.json({ ok: true });
});

module.exports = router;
