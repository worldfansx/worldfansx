const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("./database");
const { getSessionToken, setSessionCookie, clearSessionCookie } = require("./session");

const router = express.Router();

function createToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "2h", issuer: "worldfansx" }
  );
}

async function requireCreator(req, res, next) {
  try {
    const token = getSessionToken(req);
    if (!token) return res.status(401).json({ error: "Inicia sesión para continuar." });
    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: "worldfansx" });
    const { rows } = await db.query(
      "SELECT id, email, role, status FROM users WHERE id = $1",
      [payload.sub]
    );
    const user = rows[0];
    if (!user || user.status !== "active") return res.status(401).json({ error: "Tu sesión no está disponible." });
    if (user.role !== "creator") return res.status(403).json({ error: "Esta función es solo para creadores." });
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

router.post("/register", async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const role = req.body.role === "creator" ? "creator" : "fan";

    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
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
      message: "Cuenta creada y activada. Ya puedes entrar a WORLDFANSX.",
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
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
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
      "SELECT id, email, role, status FROM users WHERE id = $1",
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

router.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  return res.json({ ok: true });
});

module.exports = router;
