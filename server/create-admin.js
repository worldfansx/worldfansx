// Uso: ADMIN_EMAIL=tu@correo.com ADMIN_PASSWORD='clave-larga-12+' npm run admin:create
require("dotenv").config();
const bcrypt = require("bcryptjs");
const { pool } = require("./database");

(async () => {
  try {
    const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const password = String(process.env.ADMIN_PASSWORD || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("ADMIN_EMAIL no es válido.");
    if (password.length < 12) throw new Error("ADMIN_PASSWORD debe tener al menos 12 caracteres.");
    const hash = await bcrypt.hash(password, 12);
    await pool.query(
      `INSERT INTO users (email, password_hash, role, status, email_verified_at)
       VALUES ($1, $2, 'admin', 'active', NOW())
       ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash, role = 'admin', status = 'active', updated_at = NOW()`,
      [email, hash]
    );
    console.log("Administrador listo:", email);
  } catch (err) {
    console.error("Error:", err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
