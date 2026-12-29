const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("./database");
const { getSessionToken } = require("./session");

const router = express.Router();

// Verifica el token Y confirma en la base de datos que sigue siendo admin activo.
async function requireAdmin(req, res, next) {
  try {
    const token = getSessionToken(req);
    if (!token) return res.status(401).json({ error: "No autorizado." });

    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: "worldfansx" });
    const { rows } = await db.query(
      "SELECT id, email, role, status FROM users WHERE id = $1",
      [payload.sub]
    );
    const user = rows[0];
    if (!user || user.role !== "admin" || user.status !== "active") {
      return res.status(403).json({ error: "Acceso solo para administradores." });
    }
    req.admin = user;
    next();
  } catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Sesión inválida o vencida." });
    }
    next(err);
  }
}

router.use(requireAdmin);

router.get("/me", (req, res) => res.json({ email: req.admin.email, role: req.admin.role }));

let adminNotificationsSchemaPromise;
async function ensureAdminNotifications(req,res,next){
  try{
    if(!adminNotificationsSchemaPromise) adminNotificationsSchemaPromise=db.query(`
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
    `).catch(err=>{adminNotificationsSchemaPromise=null;throw err;});
    await adminNotificationsSchemaPromise;
    next();
  }catch(err){next(err);}
}

router.get("/notifications", ensureAdminNotifications, async(req,res,next)=>{
  try{
    const {rows}=await db.query(
      "SELECT n.id,n.type,n.title,n.body,n.target_url,n.created_at,n.read_at,u.email AS actor_email FROM notifications n LEFT JOIN users u ON u.id=n.actor_id WHERE n.user_id=$1 ORDER BY n.created_at DESC LIMIT 50",
      [req.admin.id]
    );
    res.json({notifications:rows,unreadCount:rows.filter(n=>!n.read_at).length});
  }catch(err){next(err);}
});

router.patch("/notifications/:id/read", ensureAdminNotifications, async(req,res,next)=>{
  try{
    const {rowCount}=await db.query(
      "UPDATE notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=$1 AND user_id=$2",
      [req.params.id,req.admin.id]
    );
    if(!rowCount)return res.status(404).json({error:"No encontramos esa notificación."});
    res.json({ok:true});
  }catch(err){if(err.code==="22P02")return res.status(400).json({error:"Notificación no válida."});next(err);}
});


router.get("/stats", async (_req, res, next) => {
  try {
    const [users, byRole, byStatus, subs, tx, posts, reports, payouts] = await Promise.all([
      db.query("SELECT COUNT(*)::int AS n FROM users"),
      db.query("SELECT role, COUNT(*)::int AS n FROM users GROUP BY role"),
      db.query("SELECT status, COUNT(*)::int AS n FROM users GROUP BY status"),
      db.query("SELECT COUNT(*)::int AS n FROM subscriptions WHERE status = 'active'"),
      db.query(`SELECT COALESCE(SUM(gross_cents),0)::bigint AS gross,
                       COALESCE(SUM(platform_fee_cents),0)::bigint AS fees
                FROM transactions WHERE status = 'succeeded'`),
      db.query("SELECT COUNT(*)::int AS n FROM posts"),
      db.query("SELECT COUNT(*)::int AS n FROM reports WHERE status = 'open'"),
      db.query("SELECT COUNT(*)::int AS n FROM payouts WHERE status IN ('requested','under_review')")
    ]);
    res.json({
      users: users.rows[0].n,
      usersByRole: Object.fromEntries(byRole.rows.map((r) => [r.role, r.n])),
      usersByStatus: Object.fromEntries(byStatus.rows.map((r) => [r.status, r.n])),
      activeSubscriptions: subs.rows[0].n,
      grossCents: Number(tx.rows[0].gross),
      platformFeeCents: Number(tx.rows[0].fees),
      posts: posts.rows[0].n,
      openReports: reports.rows[0].n,
      pendingPayouts: payouts.rows[0].n
    });
  } catch (err) {
    next(err);
  }
});

router.get("/users", async (req, res, next) => {
  try {
    const search = String(req.query.search || "").trim().toLowerCase();
    const role = String(req.query.role || "");
    const status = String(req.query.status || "");
    const allowedRoles = ["fan","creator","admin"];
    const allowedStatuses = ["pending","active","suspended","closed"];
    if(role && !allowedRoles.includes(role))return res.status(400).json({error:"Filtro de rol no válido."});
    if(status && !allowedStatuses.includes(status))return res.status(400).json({error:"Filtro de estado no válido."});
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const { rows } = await db.query(
      `SELECT id, email, role, status, email_verified_at, created_at
       FROM users
       WHERE ($1 = '' OR email ILIKE '%' || $1 || '%')
         AND ($2 = '' OR role::text = $2)
         AND ($3 = '' OR status::text = $3)
       ORDER BY created_at DESC
       LIMIT $4`,
      [search, role, status, limit]
    );
    res.json({ users: rows });
  } catch (err) {
    next(err);
  }
});


router.get("/users/:id", async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT u.id,u.email,u.role,u.status,u.email_verified_at,u.created_at,u.updated_at,
              u.avatar_url,
              cp.username,cp.display_name,cp.bio,cp.identity_status,cp.age_verified_at,
              cp.monthly_price_cents,cp.currency,
              (SELECT COUNT(*)::int FROM posts p WHERE p.creator_id=u.id) AS posts_count,
              (SELECT COUNT(*)::int FROM subscriptions s WHERE s.creator_id=u.id AND s.status='active') AS active_subscribers,
              (SELECT COUNT(*)::int FROM subscriptions s WHERE s.fan_id=u.id AND s.status='active') AS active_subscriptions
       FROM users u
       LEFT JOIN creator_profiles cp ON cp.user_id=u.id
       WHERE u.id=$1
       LIMIT 1`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Usuario no encontrado." });
    res.json({ user: rows[0] });
  } catch (err) {
    if (err.code === "22P02") return res.status(400).json({ error: "ID de usuario no válido." });
    next(err);
  }
});

const ALLOWED_STATUS = ["pending", "active", "suspended", "closed"];

router.patch("/users/:id/status", express.json({ limit: "5kb" }), async (req, res, next) => {
  try {
    const { id } = req.params;
    const status = String(req.body.status || "");
    if (!ALLOWED_STATUS.includes(status)) {
      return res.status(400).json({ error: "Estado no válido." });
    }
    if (id === req.admin.id) {
      return res.status(400).json({ error: "No puedes cambiar tu propia cuenta." });
    }
    const { rows } = await db.query(
      `UPDATE users SET status = $1, updated_at = NOW()
       WHERE id = $2 AND role <> 'admin'
       RETURNING id, email, role, status`,
      [status, id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Usuario no encontrado o es administrador." });
    console.log(`AUDIT admin=${req.admin.email} set ${rows[0].email} -> ${status}`);
    res.json({ user: rows[0] });
  } catch (err) {
    if (err.code === "22P02") return res.status(400).json({ error: "ID no válido." });
    next(err);
  }
});

const REPORT_STATUSES = ["open", "reviewing", "resolved", "dismissed"];


router.get("/creator-applications", async (_req, res, next) => {
  try {
    const { rows } = await db.query(
      `SELECT a.id,a.user_id,u.email,a.country_code,a.province,a.municipality,a.status,a.created_at
       FROM creator_applications a JOIN users u ON u.id=a.user_id
       WHERE a.status='pending' ORDER BY a.created_at ASC LIMIT 200`
    );
    res.json({ applications: rows });
  } catch (err) { next(err); }
});

router.patch("/creator-applications/:id/review", express.json({limit:"5kb"}), async (req,res,next) => {
  const decision=String(req.body.decision||"");
  const note=String(req.body.note||"").trim().slice(0,500);
  if (!["approved","rejected"].includes(decision)) return res.status(400).json({error:"Decisión no válida."});
  const client=await db.pool.connect();
  try {
    await client.query("BEGIN");
    const found=await client.query(
      `SELECT a.id,a.user_id,a.province,a.municipality,u.email,u.status AS user_status
       FROM creator_applications a JOIN users u ON u.id=a.user_id
       WHERE a.id=$1 AND a.status='pending' FOR UPDATE OF a,u`,[req.params.id]
    );
    const app=found.rows[0];
    if(!app){await client.query("ROLLBACK");return res.status(404).json({error:"Solicitud no encontrada o ya revisada."});}
    if(decision==="approved"){
      if(app.user_status!=="active"){await client.query("ROLLBACK");return res.status(409).json({error:"La cuenta debe estar activa para aprobarla."});}
      await client.query("UPDATE users SET role='creator',updated_at=NOW() WHERE id=$1",[app.user_id]);
      const base=app.email.split("@")[0].toLowerCase().replace(/[^a-z0-9_]/g,"").slice(0,24)||"creador";
      const username=base+"_"+app.user_id.replace(/-/g,"").slice(0,10);
      await client.query(
        "INSERT INTO creator_profiles (user_id,username,display_name,country_code) VALUES ($1,$2,$3,'DO') ON CONFLICT (user_id) DO NOTHING",
        [app.user_id,username,base]
      );
    }
    await client.query(
      "UPDATE creator_applications SET status=$1,reviewed_by=$2,reviewed_at=NOW(),review_note=$3 WHERE id=$4",
      [decision,req.admin.id,note,app.id]
    );
    await client.query("COMMIT");
    console.log("AUDIT admin="+req.admin.email+" reviewed creator application="+app.id+" decision="+decision);
    res.json({ok:true,decision});
  } catch(err){await client.query("ROLLBACK");if(err.code==="22P02")return res.status(400).json({error:"ID de solicitud no válido."});next(err);}
  finally{client.release();}
});

router.get("/reports", async (_req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(_req.query.limit, 10) || 100, 1), 200);
    const { rows } = await db.query(
      `SELECT r.id, r.reason, r.details, r.status, r.created_at,
              reporter.email AS reporter_email,
              reported.email AS reported_email,
              r.post_id
       FROM reports r
       LEFT JOIN users reporter ON reporter.id = r.reporter_id
       LEFT JOIN users reported ON reported.id = r.reported_user_id
       ORDER BY CASE WHEN r.status = 'open' THEN 0 WHEN r.status = 'reviewing' THEN 1 ELSE 2 END,
                r.created_at DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ reports: rows });
  } catch (err) { next(err); }
});

router.patch("/reports/:id/status", express.json({ limit: "5kb" }), async (req, res, next) => {
  try {
    const status = String(req.body.status || "");
    if (!REPORT_STATUSES.includes(status)) {
      return res.status(400).json({ error: "Estado de reporte no válido." });
    }
    const { rows } = await db.query(
      "UPDATE reports SET status = $1 WHERE id = $2 RETURNING id, status",
      [status, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Reporte no encontrado." });
    console.log(`AUDIT admin=${req.admin.email} updated report=${rows[0].id} status=${status}`);
    res.json({ report: rows[0] });
  } catch (err) {
    if (err.code === "22P02") return res.status(400).json({ error: "ID de reporte no válido." });
    next(err);
  }
});


const SUPPORT_STATUSES = ["open","in_progress","answered","resolved","closed"];
router.get("/support/tickets", async (req,res,next) => {
  try {
    const limit=Math.min(Math.max(parseInt(req.query.limit,10)||100,1),200);
    const status=String(req.query.status||"");
    if(status&&!SUPPORT_STATUSES.includes(status))return res.status(400).json({error:"Filtro de estado no válido."});
    const {rows}=await db.query(
      `SELECT t.id,t.category,t.subject,t.message,t.status,t.staff_reply,t.replied_at,t.created_at,t.updated_at,
              u.email AS user_email,u.role AS user_role
       FROM support_tickets t JOIN users u ON u.id=t.user_id
       WHERE ($1='' OR t.status=$1)
       ORDER BY CASE WHEN t.status='open' THEN 0 WHEN t.status='in_progress' THEN 1 ELSE 2 END,t.created_at ASC
       LIMIT $2`,
      [status,limit]
    );
    res.json({tickets:rows});
  } catch(err){next(err);}
});

router.patch("/support/tickets/:id", ensureAdminNotifications, express.json({limit:"10kb"}), async (req,res,next) => {
  try {
    const status=String(req.body.status||"");
    const reply=String(req.body.reply||"").trim();
    if(!SUPPORT_STATUSES.includes(status))return res.status(400).json({error:"Estado de solicitud no válido."});
    if(reply.length>4000)return res.status(400).json({error:"La respuesta no puede superar 4,000 caracteres."});
    if(status==="answered"&&!reply)return res.status(400).json({error:"Escribe una respuesta antes de marcarla como respondida."});
    const {rows}=await db.query(
      `UPDATE support_tickets SET status=$1,
         staff_reply=CASE WHEN $2<>'' THEN $2 ELSE staff_reply END,
         replied_at=CASE WHEN $2<>'' THEN NOW() ELSE replied_at END,
         updated_at=NOW()
       WHERE id=$3
       RETURNING id,user_id,status,staff_reply,replied_at,updated_at`,
      [status,reply,req.params.id]
    );
    if(!rows[0])return res.status(404).json({error:"Solicitud de soporte no encontrada."});
    const ticket=rows[0];
    const statusLabels={open:"abierta",in_progress:"en revisión",answered:"respondida",resolved:"resuelta",closed:"cerrada"};
    const notificationTitle=reply?"Soporte respondió tu solicitud":"Actualización de tu solicitud de soporte";
    const notificationBody=reply?reply.slice(0,240):"El estado de tu solicitud ahora es: "+(statusLabels[status]||status)+".";
    try{
      await db.query(
        "INSERT INTO notifications(user_id,actor_id,type,title,body,target_url) VALUES($1,$2,'support_reply',$3,$4,$5)",
        [ticket.user_id,req.admin.id,notificationTitle,notificationBody,"/cuenta.html#support-center"]
      );
    }catch(notificationError){console.error("Could not notify support requester:",notificationError);}
    console.log("AUDIT admin="+req.admin.email+" updated support ticket="+ticket.id+" status="+status);
    res.json({ticket});
  } catch(err){if(err.code==="22P02")return res.status(400).json({error:"ID de solicitud no válido."});next(err);}
});

module.exports = router;
