// Si existen ADMIN_EMAIL y ADMIN_PASSWORD y todavía NO hay ningún admin,
// crea el primer administrador al arrancar el servidor. Después borra esas variables.
const bcrypt = require("bcryptjs");
const db = require("./database");

module.exports = async function bootstrapAdmin() {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || "");
  if (!email || !password) return;
  try {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12) {
      console.warn("Bootstrap admin: correo no válido o clave menor de 12 caracteres. Se omite.");
      return;
    }
    const existing = await db.query("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1");
    if (existing.rowCount > 0) {
      console.log("Bootstrap admin: ya existe un admin. Borra ADMIN_EMAIL y ADMIN_PASSWORD de las variables.");
      return;
    }
    const hash = await bcrypt.hash(password, 12);
    await db.query(
      `INSERT INTO users (email, password_hash, role, status, email_verified_at)
       VALUES ($1, $2, 'admin', 'active', NOW())
       ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash, role = 'admin', status = 'active', updated_at = NOW()`,
      [email, hash]
    );
    console.log("Bootstrap admin: administrador creado:", email, "- borra ADMIN_PASSWORD de las variables.");
  } catch (err) {
    console.error("Bootstrap admin falló:", err.message);
  }
};
