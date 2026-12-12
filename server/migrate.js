require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { pool } = require("./database");

(async () => {
  try {
    const sql = fs.readFileSync(path.join(__dirname, "..", "database", "schema.sql"), "utf8");
    await pool.query(sql);
    const { rows } = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1"
    );
    console.log("Migración OK. Tablas:", rows.map((r) => r.table_name).join(", "));
  } catch (err) {
    console.error("Migración falló:", err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
