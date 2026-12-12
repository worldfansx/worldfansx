const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("./database");

const router = express.Router();

// Verifica el token Y confirma en la base de datos que sigue siendo admin activo.
async function requireAdmin(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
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
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const { rows } = await db.query(
      `SELECT id, email, role, status, email_verified_at, created_at
       FROM users
       WHERE ($1 = '' OR email ILIKE '%' || $1 || '%')
       ORDER BY created_at DESC
       LIMIT $2`,
      [search, limit]
    );
    res.json({ users: rows });
  } catch (err) {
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

module.exports = router;
