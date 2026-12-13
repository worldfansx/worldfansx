const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();

const registerForm = document.getElementById("register-form");
const registerMessage = document.getElementById("form-message");
const loginForm = document.getElementById("login-form");
const loginMessage = document.getElementById("login-message");
const sessionState = document.getElementById("session-state");
const logoutButton = document.getElementById("logout-button");

function showSession(user) {
  if (!sessionState) return;
  sessionState.textContent = user ? "Sesión activa: " + user.email : "";
  if (logoutButton) logoutButton.hidden = !user;
}

function goToUserArea(user, messageElement) {
  const destination = user && user.role === "admin" ? "/admin.html" : "/cuenta.html";
  if (messageElement) {
    const link = document.createElement("a");
    link.href = destination;
    link.textContent = " Entrar ahora";
    link.style.color = "#ffffff";
    link.style.textDecoration = "underline";
    messageElement.appendChild(link);
  }
  window.location.href = destination;
}

async function requestAuth(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "No se pudo completar la solicitud.");
  return result;
}

registerForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  registerMessage.textContent = "Creando tu cuenta...";
  const data = Object.fromEntries(new FormData(registerForm).entries());
  try {
    const result = await requestAuth("/api/auth/register", data);
    registerMessage.textContent = result.message;
    registerForm.reset();
    showSession(result.user);
    goToUserArea(result.user, registerMessage);
  } catch (error) {
    registerMessage.textContent = error.message === "Failed to fetch"
      ? "No se pudo conectar con el servidor. Intenta otra vez."
      : error.message;
  }
});

loginForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginMessage.textContent = "Iniciando sesión...";
  const data = Object.fromEntries(new FormData(loginForm).entries());
  try {
    const result = await requestAuth("/api/auth/login", data);
    loginMessage.textContent = "Sesión iniciada correctamente.";
    loginForm.reset();
    showSession(result.user);
    goToUserArea(result.user, loginMessage);
  } catch (error) {
    loginMessage.textContent = error.message === "Failed to fetch"
      ? "No se pudo conectar con el servidor. Intenta otra vez."
      : error.message;
  }
});

logoutButton?.addEventListener("click", async () => {
  try {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
  } finally {
    showSession(null);
    if (loginMessage) loginMessage.textContent = "Has cerrado sesión.";
    if (registerMessage) registerMessage.textContent = "";
  }
});

async function restoreSession() {
  try {
    const response = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (!response.ok) return showSession(null);
    const result = await response.json();
    showSession(result.user);
  } catch (_error) {
    showSession(null);
  }
}

restoreSession();

async function setupGoogleSignIn() {
  const containers = [document.getElementById("google-register-button"), document.getElementById("google-login-button")].filter(Boolean);
  if (!containers.length) return;
  try {
    const response = await fetch("/api/auth/google/config", { credentials: "same-origin" });
    const config = await response.json();
    if (!config.clientId) {
      containers.forEach((container) => {
        container.textContent = "Acceso con Google estará disponible próximamente.";
        container.classList.add("google-auth-unavailable");
      });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (!window.google || !window.google.accounts) return;
      window.google.accounts.id.initialize({
        client_id: config.clientId,
        callback: async (response) => {
          const target = loginMessage || registerMessage;
          if (target) target.textContent = "Verificando tu cuenta de Google...";
          try {
            const result = await requestAuth("/api/auth/google", { credential: response.credential });
            showSession(result.user);
            goToUserArea(result.user, target);
          } catch (error) {
            if (target) target.textContent = error.message;
          }
        }
      });
      containers.forEach((container) => window.google.accounts.id.renderButton(container, {
        type: "standard", theme: "outline", size: "large", text: "continue_with",
        shape: "rectangular", width: Math.min(320, container.clientWidth || 320), locale: "es"
      }));
    };
    script.onerror = () => containers.forEach((container) => { container.textContent = "No se pudo cargar Google. Intenta más tarde."; });
    document.head.appendChild(script);
  } catch (_error) {
    containers.forEach((container) => { container.textContent = "No se pudo preparar el acceso con Google."; });
  }
}
setupGoogleSignIn();
