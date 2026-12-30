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
const ADMIN_TOKEN = process.env.TIMROYAL_ADMIN_TOKEN || "";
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
    CREATE TABLE IF NOT EXISTS timroyal_deposit_requests (
      id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES timroyal_users(id) ON DELETE RESTRICT,
      amount_cents BIGINT NOT NULL CHECK (amount_cents BETWEEN 100 AND 100000000),
      bank_code VARCHAR(40) NOT NULL, sender_name VARCHAR(120) NOT NULL, transfer_reference VARCHAR(100) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      reviewed_by VARCHAR(120), reviewed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE timroyal_deposit_requests ADD COLUMN IF NOT EXISTS receipt_data BYTEA;
    ALTER TABLE timroyal_deposit_requests ADD COLUMN IF NOT EXISTS receipt_mime VARCHAR(40);
    ALTER TABLE timroyal_deposit_requests ADD COLUMN IF NOT EXISTS receipt_name VARCHAR(180);
    CREATE INDEX IF NOT EXISTS timroyal_deposit_requests_status_idx ON timroyal_deposit_requests(status,created_at DESC);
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
  let raw=""; for await (const chunk of req) { raw+=chunk; if(raw.length>5*1024*1024) throw new Error("Solicitud demasiado grande. El comprobante no puede superar 3 MB."); }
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
        await pool.query("INSERT INTO timroyal_wallets(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING",[result.rows[0].id]);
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

  if(req.method==="GET" && url.pathname==="/api/wallet") {
    const user=await currentUser(req); if(!user) return json(res,401,{error:"Inicia sesión para ver tu billetera."});
    await pool.query("INSERT INTO timroyal_wallets(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING",[user.id]);
    const [w,rs]=await Promise.all([pool.query("SELECT balance_cents,currency FROM timroyal_wallets WHERE user_id=$1",[user.id]),pool.query("SELECT id,amount_cents,bank_code,status,created_at FROM timroyal_deposit_requests WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10",[user.id])]);
    return json(res,200,{wallet:w.rows[0],requests:rs.rows});
  }
  if(req.method==="POST" && url.pathname==="/api/deposits") {
    const user=await currentUser(req); if(!user) return json(res,401,{error:"Inicia sesión para solicitar una recarga."});
    let d;try{d=await body(req);}catch{return json(res,400,{error:"Solicitud inválida."});}
    const amount=Number(d.amount), cents=Math.round(amount*100), bank=String(d.bank||""), sender=String(d.senderName||"").trim(), reference=String(d.reference||"").trim();
    if(!Number.isFinite(amount)||cents<100||cents>100000000||Math.abs(amount*100-cents)>0.001) return json(res,400,{error:"El importe debe estar entre US$1.00 y US$1,000,000.00."});
    if(!["bank_transfer","banreservas","popular","bhd","qik"].includes(bank)||sender.length<3||sender.length>120||reference.length<6||reference.length>100) return json(res,400,{error:"Completa banco, titular y referencia de transferencia."});
    let receipt=null, receiptMime=null, receiptName=null;
    if(d.receiptData){
      const match=String(d.receiptData).match(/^data:(image\\/(?:jpeg|png)|application\\/pdf);base64,([A-Za-z0-9+/=]+)$/);
      if(!match) return json(res,400,{error:"El comprobante debe ser una imagen JPG/PNG o un PDF."});
      receipt=Buffer.from(match[2],"base64"); receiptMime=match[1]; receiptName=String(d.receiptName||"comprobante").replace(/[^A-Za-z0-9._-]/g,"_").slice(0,180);
      if(!receipt.length||receipt.length>3*1024*1024) return json(res,400,{error:"El comprobante no puede superar 3 MB."});
      const valid=receiptMime==="application/pdf"?receipt.subarray(0,5).toString()==="%PDF-":receiptMime==="image/png"?receipt.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):receipt[0]===0xff&&receipt[1]===0xd8&&receipt[2]===0xff;
      if(!valid) return json(res,400,{error:"El archivo no parece ser un comprobante válido."});
    }
    const r=await pool.query("INSERT INTO timroyal_deposit_requests(user_id,amount_cents,bank_code,sender_name,transfer_reference,receipt_data,receipt_mime,receipt_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,amount_cents,status,created_at",[user.id,cents,bank,sender,reference,receipt,receiptMime,receiptName]);
    return json(res,201,{ok:true,request:r.rows[0],message:"Solicitud recibida. El saldo no se acredita hasta verificar el ingreso real."});
  }
  if(req.method==="GET" && /^\\/api\\/admin\\/deposits\\/\\d+\\/receipt$/.test(url.pathname)) {
    const supplied=String(req.headers.authorization||"").replace(/^Bearer /i,"");
    if(!ADMIN_TOKEN||supplied.length!==ADMIN_TOKEN.length||!timingSafeEqual(Buffer.from(supplied),Buffer.from(ADMIN_TOKEN))) return json(res,401,{error:"Acceso administrativo no autorizado."});
    const id=Number(url.pathname.split("/")[4]);
    const file=await pool.query("SELECT receipt_data,receipt_mime,receipt_name FROM timroyal_deposit_requests WHERE id=$1",[id]);
    if(!file.rows[0]?.receipt_data) return json(res,404,{error:"No hay comprobante adjunto."});
    res.writeHead(200,{"content-type":file.rows[0].receipt_mime,"content-disposition":`inline; filename="${file.rows[0].receipt_name||"comprobante"}"`,"cache-control":"no-store","x-content-type-options":"nosniff"});
    return res.end(file.rows[0].receipt_data);
  }
  if(url.pathname==="/api/admin/deposits" || url.pathname==="/api/admin/deposits/approve") {
    const supplied=String(req.headers.authorization||"").replace(/^Bearer /i,"");
    if(!ADMIN_TOKEN||supplied.length!==ADMIN_TOKEN.length||!timingSafeEqual(Buffer.from(supplied),Buffer.from(ADMIN_TOKEN))) return json(res,401,{error:"Acceso administrativo no autorizado."});
    if(req.method==="GET"&&url.pathname==="/api/admin/deposits") {
      const r=await pool.query("SELECT d.id,d.user_id,u.username,u.email,d.amount_cents,d.bank_code,d.sender_name,d.transfer_reference,d.created_at,(d.receipt_data IS NOT NULL) AS has_receipt FROM timroyal_deposit_requests d JOIN timroyal_users u ON u.id=d.user_id WHERE d.status='pending' ORDER BY d.created_at LIMIT 100");
      return json(res,200,{requests:r.rows});
    }
    if(req.method==="POST"&&url.pathname==="/api/admin/deposits/approve") {
      let d;try{d=await body(req);}catch{return json(res,400,{error:"Solicitud inválida."});}
      const id=Number(d.id);if(!Number.isSafeInteger(id)||id<1)return json(res,400,{error:"ID inválido."});
      const c=await pool.connect();
      try{
        await c.query("BEGIN");
        const q=await c.query("SELECT * FROM timroyal_deposit_requests WHERE id=$1 FOR UPDATE",[id]);
        if(!q.rows[0]||q.rows[0].status!=="pending"){await c.query("ROLLBACK");return json(res,409,{error:"La solicitud ya fue revisada o no existe."});}
        const dep=q.rows[0];
        await c.query("INSERT INTO timroyal_wallets(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING",[dep.user_id]);
        await c.query("UPDATE timroyal_wallets SET balance_cents=balance_cents+$2,updated_at=NOW() WHERE user_id=$1",[dep.user_id,dep.amount_cents]);
        await c.query("INSERT INTO timroyal_wallet_transactions(user_id,transaction_type,status,amount_cents,idempotency_key,provider,provider_reference,description,metadata,settled_at) VALUES($1,'deposit','completed',$2,$3,$4,$5,'Recarga confirmada manualmente',$6,NOW())",[dep.user_id,dep.amount_cents,"deposit-request:"+dep.id,dep.bank_code,dep.transfer_reference,{reviewedBy:"authorized_employee"}]);
        await c.query("UPDATE timroyal_deposit_requests SET status='approved',reviewed_by='authorized_employee',reviewed_at=NOW() WHERE id=$1",[id]);
        await c.query("COMMIT");return json(res,200,{ok:true,message:"Recarga confirmada y saldo acreditado."});
      }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
    }
    return json(res,405,{error:"Método no permitido."});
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
