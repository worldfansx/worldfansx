function getSessionToken(req) {
  const authorization = req.headers.authorization || "";
  if (authorization.startsWith("Bearer ")) return authorization.slice(7);
  const cookies = String(req.headers.cookie || "").split(";");
  const entry = cookies.map((part) => part.trim()).find((part) => part.startsWith("wfx_session="));
  if (!entry) return null;
  try { return decodeURIComponent(entry.slice("wfx_session=".length)); }
  catch (_err) { return null; }
}

function isSecureCookie() {
  return process.env.NODE_ENV === "production" ||
    process.env.RAILWAY_ENVIRONMENT_NAME === "production";
}

function setSessionCookie(res, token) {
  const secure = isSecureCookie() ? "; Secure" : "";
  res.setHeader("Set-Cookie",
    "wfx_session=" + encodeURIComponent(token) +
    "; HttpOnly; Path=/; SameSite=Lax; Max-Age=31536000" + secure
  );
}

function clearSessionCookie(res) {
  const secure = isSecureCookie() ? "; Secure" : "";
  res.setHeader("Set-Cookie",
    "wfx_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT" + secure
  );
}

module.exports = { getSessionToken, setSessionCookie, clearSessionCookie };
