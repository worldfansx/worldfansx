require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const path = require("path");
const authRoutes = require("./authentication");
const db = require("./database");
const adminRoutes = require("./admin");
const bootstrapAdmin = require("./bootstrap-admin");

const app = express();
const port = Number(process.env.PORT || 3000);

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.warn("WARNING: Set a strong JWT_SECRET (at least 32 characters) before deployment.");
}

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:"],
      scriptSrc: ["'self'", "https://accounts.google.com/gsi/client"],
      frameSrc: ["https://accounts.google.com"],
      connectSrc: ["'self'", "https://accounts.google.com"]
    }
  }
}));
app.use(cors({
  origin: process.env.CLIENT_URL || "http://localhost:3000",
  credentials: true
}));
app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "WORLDFANSX" }));
app.get("/api/health/db", async (_req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ ok: true, database: "connected" });
  } catch (err) {
    console.error("DB health check failed:", err.message);
    res.status(503).json({ ok: false, database: "unavailable" });
  }
});
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);

app.use((err, _req, res, _next) => {
  console.error(err.message);
  res.status(500).json({ error: "Ocurrió un error interno." });
});

app.listen(port, () => {
  console.log(`WORLDFANSX running on port ${port}`);
  bootstrapAdmin();
});
