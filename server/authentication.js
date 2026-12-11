const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("./database");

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
    return res.status(201).json({
      message: "Cuenta creada. Completa la verificación de correo antes de activar funciones.",
      user,
      token: createToken(user)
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
    return res.json({
      user: { id: user.id, email: user.email, role: user.role, status: user.status },
      token: createToken(user)
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
