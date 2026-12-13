require("dotenv").config();
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const { pool } = require("./database");

const MAX_TRIES = Number(process.env.MIGRATE_RETRIES || 15);
const WAIT_MS = Number(process.env.MIGRATE_WAIT_MS || 3000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function describe(err) {
  const parts = [err.code, err.message];
  if (err.errors) parts.push(err.errors.map((e) => `${e.code} ${e.address || ""}:${e.port || ""}`).join(", "));
  return parts.filter(Boolean).join(" | ") || String(err);
}

(async () => {
  try {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL no está definida en las variables de este servicio.");
    }
    const sql = fs.readFileSync(path.join(__dirname, "..", "database", "schema.sql"), "utf8");

    // La red privada de Railway puede tardar unos segundos en estar lista al arrancar.
    for (let i = 1; i <= MAX_TRIES; i++) {
      try {
        await pool.query(sql);
        break;
      } catch (err) {
        const transient = ["ENOTFOUND", "ECONNREFUSED", "ETIMEDOUT", "EAI_AGAIN", "ECONNRESET"].includes(err.code)
          || (err.errors && err.errors.length);
        if (!transient || i === MAX_TRIES) throw err;
        console.warn(`Base de datos no disponible (${describe(err)}). Intento ${i}/${MAX_TRIES}, reintentando...`);
        await sleep(WAIT_MS);
      }
    }

    // Bootstrap explícito: solo crea/promueve el correo configurado en Railway.
    // La contraseña se almacena como hash bcrypt, nunca en texto plano en la base de datos.
    const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const adminPassword = String(process.env.ADMIN_BOOTSTRAP_PASSWORD || "");
    if (adminEmail && adminPassword) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
        throw new Error("ADMIN_EMAIL no contiene un correo válido.");
      }
      if (adminPassword.length < 12) {
        throw new Error("ADMIN_BOOTSTRAP_PASSWORD debe tener al menos 12 caracteres.");
      }

      const passwordHash = await bcrypt.hash(adminPassword, 12);
      const { rows: adminRows } = await pool.query(
        `INSERT INTO users (email, password_hash, role, status, email_verified_at)
         VALUES ($1, $2, 'admin', 'active', NOW())
         ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             role = 'admin',
             status = 'active',
             email_verified_at = COALESCE(users.email_verified_at, NOW()),
             updated_at = NOW()
         RETURNING email, role, status`,
        [adminEmail, passwordHash]
      );
      console.log(`Cuenta administradora configurada: ${adminRows[0].email}`);
    }

    // Las cuentas de fans y creadores ya no requieren aprobación manual.
    // Activa también las cuentas antiguas que quedaron pendientes.
    const activated = await pool.query(
      `UPDATE users
       SET status = 'active', updated_at = NOW()
       WHERE role IN ('fan', 'creator') AND status = 'pending'`
    );
    if (activated.rowCount > 0) {
      console.log(`Cuentas activadas automáticamente: ${activated.rowCount}`);
    }

    const { rows } = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1"
    );
    console.log("Migración OK. Tablas:", rows.map((r) => r.table_name).join(", "));
  } catch (err) {
    console.error("Migración falló:", describe(err));
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();