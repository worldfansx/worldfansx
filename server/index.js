import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";

const { Pool } = pg;
const scrypt = promisify(scryptCallback);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pool = process.env.DATABASE_URL ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined, max: 5 }) : null;
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const SESSION_DAYS = 30;
const mime = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".svg":"image/svg+xml" };
let schemaReady;
const attempts = new Map();

async function ensureSchema() {
  if (!pool) throw new Error("DATABASE_URL no está configurada.");
  if (!schemaReady) schemaReady = pool.query(`
    CREATE TABLE IF NOT EXISTS timroyal_users (
      id BIGSERIAL PRIMARY KEY,
      country_code VARCHAR(2) NOT NULL,
      dial_code VARCHAR(8) NOT NULL,
      phone_digits VARCHAR(18) NOT NULL,
      phone_key VARCHAR(64) NOT NULL UNIQUE,
      username VARCHAR(20),
      email VARCHAR(254),
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_login_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS timroyal_sessions (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES timroyal_users(id) ON DELETE CASCADE,
      token_hash CHAR(64) NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE timroyal_users ADD COLUMN IF NOT EXISTS username VARCHAR(20);
    ALTER TABLE timroyal_users ADD COLUMN IF NOT EXISTS email VARCHAR(254);
    CREATE UNIQUE INDEX IF NOT EXISTS timroyal_users_email_unique ON timroyal_users(LOWER(email)) WHERE email IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS timroyal_users_username_unique ON timroyal_users(LOWER(username)) WHERE username IS NOT NULL;
    CREATE INDEX IF NOT EXISTS timroyal_sessions_expiry_idx ON timroyal_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS timroyal_wallets (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL UNIQUE REFERENCES timroyal_users(id) ON DELETE RESTRICT,
      currency CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency='USD'),
      balance_cents BIGINT NOT NULL DEFAULT 0 CHECK (balance_cents >= 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS timroyal_wallet_transactions (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES timroyal_users(id) ON DELETE RESTRICT,
      currency CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency='USD'),
      transaction_type VARCHAR(24) NOT NULL CHECK (transaction_type IN ('deposit','withdrawal','wager','win','refund','adjustment')),
      status VARCHAR(20) NOT NULL CHECK (status IN ('pending','authorized','completed','failed','cancelled','reversed')),
      amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
      idempotency_key VARCHAR(128) NOT NULL UNIQUE,
      provider VARCHAR(40),
      provider_reference VARCHAR(160),
      description TEXT,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      settled_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS timroyal_wallet_transactions_user_created_idx ON timroyal_wallet_transactions(user_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS timroyal_payment_methods (
      code VARCHAR(40) PRIMARY KEY,
      display_name VARCHAR(80) NOT NULL,
      currency CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency='USD'),
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      provider_connected BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    INSERT INTO timroyal_payment_methods(code,display_name) VALUES
      ('bank_transfer','Transferencia bancaria'),
      ('banreservas','Banreservas'),
      ('popular','Banco Popular'),
      ('bhd','Banco BHD'),
      ('qik','Qik'),
      ('paypal','PayPal'),
      ('zelle','Zelle')
    ON CONFLICT (code) DO NOTHING;
  `);
  await schemaReady;
}
function json(res, status, data, extra = {}) {
  res.writeHead(status, { "content-type":"application/json; charset=utf-8", "cache-control":"no-store", "x-content-type-options":"nosniff", ...extra });
  res.end(JSON.stringify(data));
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(";").map(v => v.trim()).filter(Boolean).map(v => { const i=v.indexOf("="); return [v.slice(0,i), decodeURIComponent(v.slice(i+1))]; }));
}
function tokenHash(token) { return createHash("sha256").update(token).digest("hex"); }
function cookieHeader(value, maxAge) {
  const secure = process.env.NODE_ENV === "production" || String(process.env.RAILWAY_PUBLIC_DOMAIN || "").length > 0;
  return `tr_session=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}
function clientKey(req) { return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim(); }
function rateLimit(req, res) {
  const key=clientKey(req), now=Date.now(), old=attempts.get(key) || { start:now, count:0 };
  if (now-old.start > 10*60*1000) { old.start=now; old.count=0; }
  old.count++; attempts.set(key,old);
  if (old.count > 25) { json(res,429,{error:"Demasiados intentos. Espera unos minutos y vuelve a intentarlo."}); return false; }
  return true;
}
async function body(req) {
  let raw=""; for await (const chunk of req) { raw+=chunk; if(raw.length>8192) throw new Error("Solicitud demasiado grande."); }
  return JSON.parse(raw || "{}");
}
function validateIdentity(data) {
  const country=String(data.countryCode||"").toUpperCase();
  const dial=String(data.dialCode||"");
  const digits=String(data.phone||"").replace(/\D/g,"");
  if (!/^[A-Z]{2}$/.test(country) || !/^\+[0-9]{1,4}$/.test(dial) || digits.length<6 || digits.length>15) throw new Error("Revisa el país y el número de teléfono.");
  if (country==="DO" && dial==="+1" && !/^(809|829|849)\d{7}$/.test(digits)) throw new Error("Para República Dominicana, introduce un número que comience por 809, 829 u 849.");
  return { country, dial, digits, key: country+":"+dial+":"+digits };
}
async function hashPassword(password) {
  const salt=randomBytes(16);
  const derived=await scrypt(password,salt,64);
  return "scrypt$"+salt.toString("hex")+"$"+Buffer.from(derived).toString("hex");
}
async function verifyPassword(password, stored) {
  const [kind,saltHex,hashHex]=String(stored).split("$");
  if(kind!=="scrypt" || !saltHex || !hashHex) return false;
  const actual=Buffer.from(await scrypt(password,Buffer.from(saltHex,"hex"),64));
  const expected=Buffer.from(hashHex,"hex");
  return actual.length===expected.length && timingSafeEqual(actual,expected);
}
async function createSession(userId,res) {
  const token=randomBytes(32).toString("base64url");
  await pool.query("INSERT INTO timroyal_sessions(user_id,token_hash,expires_at) VALUES($1,$2,NOW()+INTERVAL '30 days')",[userId,tokenHash(token)]);
  res.setHeader("set-cookie",cookieHeader(token,SESSION_DAYS*86400));
}
async function currentUser(req) {
  const token=cookies(req).tr_session;
  if(!token) return null;
  const result=await pool.query("SELECT u.id,u.country_code,u.dial_code,u.phone_digits,u.username,u.email,u.created_at FROM timroyal_sessions s JOIN timroyal_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>NOW()",[tokenHash(token)]);
  return result.rows[0] || null;
}
async function api(req,res,url) {
  if(url.pathname==="/api/health") return json(res,200,{ok:true,brand:"TIMROYAL",database:pool?"configured":"missing",accounts:pool?"enabled":"disabled",wagering:"disabled",mode:"prelaunch"});
  if(!pool) return json(res,503,{error:"El acceso de cuentas todavía no está conectado a la base de datos."});
  try { await ensureSchema(); } catch(e) { console.error("DB init:",e.message); return json(res,503,{error:"No se pudo preparar la base de datos. Revisa la conexión del servicio."}); }
  if(req.method==="GET" && url.pathname==="/api/me") {
    const user=await currentUser(req); return json(res,200,{authenticated:!!user,user:user?{id:user.id,username:user.username,countryCode:user.country_code,phone:user.phone_digits,createdAt:user.created_at}:null});
  }
  if(req.method==="POST" && ["/api/register","/api/login"].includes(url.pathname)) {
    if(!rateLimit(req,res)) return;
    const origin=req.headers.origin;
    if(origin) { const host=req.headers["x-forwarded-host"] || req.headers.host; if(new URL(origin).host!==host) return json(res,403,{error:"Solicitud no permitida."}); }
    let data; try { data=await body(req); } catch { return json(res,400,{error:"Solicitud inválida."}); }
    const password=String(data.password||"");
    if(password.length<8 || password.length>72) return json(res,400,{error:"La contraseña debe tener entre 8 y 72 caracteres."});
    let identity; try { identity=validateIdentity(data); } catch(e) { return json(res,400,{error:e.message}); }
    if(url.pathname==="/api/register") {
      const username=String(data.username||"").trim();
      const email=String(data.email||"").trim().toLowerCase();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254) return json(res,400,{error:"Introduce un correo electrónico válido."});
      if(!/^[A-Za-z0-9_]{3,20}$/.test(username)) return json(res,400,{error:"El nombre de usuario debe tener entre 3 y 20 caracteres: letras, números o guion bajo."});
      const hashed=await hashPassword(password);
      try {
        const result=await pool.query("INSERT INTO timroyal_users(country_code,dial_code,phone_digits,phone_key,username,email,password_hash,last_login_at) VALUES($1,$2,$3,$4,$5,$6,$7,NOW()) RETURNING id,country_code,phone_digits,username,email,created_at",[identity.country,identity.dial,identity.digits,identity.key,username,email,hashed]);
        await createSession(result.rows[0].id,res);
        return json(res,201,{ok:true,user:{id:result.rows[0].id,username:result.rows[0].username,email:result.rows[0].email,countryCode:identity.country,phone:identity.digits,createdAt:result.rows[0].created_at}});
      } catch(e) { if(e.code==="23505") return json(res,409,{error:e.constraint==="timroyal_users_username_unique"?"Ese nombre de usuario ya está ocupado. Elige otro.":e.constraint==="timroyal_users_email_unique"?"Ese correo electrónico ya está registrado. Usa otro correo o inicia sesión.":"Ya existe una cuenta con ese país y número. Inicia sesión."}); throw e; }
    }
    const result=await pool.query("SELECT id,password_hash,country_code,phone_digits,username,email,created_at FROM timroyal_users WHERE phone_key=$1",[identity.key]);
    if(!result.rows[0] || !(await verifyPassword(password,result.rows[0].password_hash))) return json(res,401,{error:"País, número o contraseña incorrectos."});
    await pool.query("UPDATE timroyal_users SET last_login_at=NOW() WHERE id=$1",[result.rows[0].id]);
    await createSession(result.rows[0].id,res);
    return json(res,200,{ok:true,user:{id:result.rows[0].id,username:result.rows[0].username,email:result.rows[0].email,countryCode:identity.country,phone:identity.digits,createdAt:result.rows[0].created_at}});
  }
  if(req.method==="POST" && url.pathname==="/api/logout") {
    const token=cookies(req).tr_session;
    if(token) await pool.query("DELETE FROM timroyal_sessions WHERE token_hash=$1",[tokenHash(token)]);
    return json(res,200,{ok:true},{ "set-cookie":cookieHeader("",0) });
  }
  return json(res,404,{error:"Ruta no encontrada."});
}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname.startsWith("/api/")) { try { return await api(req,res,url); } catch(e) { console.error("API:",e.message); return json(res,500,{error:"Ocurrió un error. Inténtalo de nuevo."}); } }
  let pathname=decodeURIComponent(url.pathname); if(pathname==="/") pathname="/index.html";
  const base=path.resolve(root,"public"), file=path.resolve(base,"."+pathname);
  if(!file.startsWith(base+path.sep)) { res.writeHead(403); return res.end("Prohibido"); }
  try { const data=await readFile(file); res.writeHead(200,{"content-type":mime[path.extname(file)]||"application/octet-stream","x-content-type-options":"nosniff","referrer-policy":"strict-origin-when-cross-origin","cache-control":pathname==="/index.html"?"no-store":"public, max-age=300"}); res.end(data); }
  catch { res.writeHead(404,{"content-type":"text/plain; charset=utf-8"}); res.end("No encontrado"); }
});
server.listen(process.env.PORT||3000,"0.0.0.0",()=>console.log("TIMROYAL pre-lanzamiento listo; apuestas desactivadas"));
