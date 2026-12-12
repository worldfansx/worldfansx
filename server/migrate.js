require("dotenv").config();
const fs = require("fs");
const path = require("path");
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
