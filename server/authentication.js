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

router.post("/register", async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const role = req.body.role === "creator" ? "creator" : "fan";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Introduce un correo válido." });
    }
    if (password.length < 12) {
      return res.status(400).json({ error: "La contraseña debe tener al menos 12 caracteres." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const result = await db.query(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, $2, $3)
       RETURNING id, email, role, status, created_at`,
      [email, passwordHash, role]
    );

    const user = result.rows[0];
    setSessionCookie(res, createToken(user));
    return res.status(201).json({
      message: "Cuenta creada. La verificación de correo se habilitará en una próxima actualización.",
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

router.post("/logout", (_req, res) => {
  clearSessionCookie(res);
  return res.json({ ok: true });
});

module.exports = router;
