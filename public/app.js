const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();

const registerForm = document.getElementById("register-form");
const registerMessage = document.getElementById("form-message");
const loginForm = document.getElementById("login-form");
const loginMessage = document.getElementById("login-message");
const sessionState = document.getElementById("session-state");
const logoutButton = document.getElementById("logout-button");

function showSession(user) {
  const authArea = document.getElementById("acceso");
  if (authArea) authArea.hidden = Boolean(user);
  if (sessionState) sessionState.textContent = user ? "Sesión activa: " + user.email : "";
  if (logoutButton) logoutButton.hidden = !user;
  const navActions = document.querySelector(".home-topbar .nav-actions");
  if (!navActions) return;
  navActions.replaceChildren();
  if (user) {
    const accountLink = document.createElement("a");
    accountLink.className = "login";
    accountLink.href = user.role === "admin" ? "/admin.html" : user.role === "creator" ? "/cuenta.html" : "/inicio.html";
    accountLink.textContent = user.role === "admin" ? "Administración" : "Mi cuenta";
    navActions.appendChild(accountLink);
    const signOut = document.createElement("button");
    signOut.className = "button small";
    signOut.type = "button";
    signOut.textContent = "Cerrar sesión";
    signOut.addEventListener("click", logoutSession);
    navActions.appendChild(signOut);
  } else {
    const loginLink = document.createElement("a");
    loginLink.className = "login";
    loginLink.href = "#iniciar-sesion";
    loginLink.textContent = "Iniciar sesión";
    const registerLink = document.createElement("a");
    registerLink.className = "button small";
    registerLink.href = "#registro";
    registerLink.textContent = "Registrarse";
    navActions.append(loginLink, registerLink);
  }
}

function goToUserArea(user) {
  const destination = user && user.role === "admin" ? "/admin.html" : user && user.role === "creator" ? "/cuenta.html" : "/inicio.html";
  // Tras autenticarse, abrir directamente el espacio correspondiente al rol.
  window.location.assign(destination);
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
    goToUserArea(result.user);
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
    goToUserArea(result.user);
  } catch (error) {
    loginMessage.textContent = error.message === "Failed to fetch"
      ? "No se pudo conectar con el servidor. Intenta otra vez."
      : error.message;
  }
});

async function logoutSession() {
  try {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
  } finally {
    showSession(null);
    const authArea = document.getElementById("acceso");
    if (authArea) authArea.hidden = false;
    if (loginMessage) loginMessage.textContent = "Has cerrado sesión.";
    if (registerMessage) registerMessage.textContent = "";
    if (typeof showAuth === "function") showAuth("login", false);
    history.replaceState(null, "", "#iniciar-sesion");
  }
}
logoutButton?.addEventListener("click", logoutSession);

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



/* Carga de creadores reales desde el directorio público. */
(function(){
  var grid=document.getElementById("creator-grid");
  var search=document.getElementById("creator-search");
  if(!grid)return;
  function make(tag,cls,txt){var n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;}
  function load(q){
    grid.textContent="Buscando creadores...";
    fetch("/api/auth/creators?search="+encodeURIComponent(q||""),{credentials:"same-origin"})
      .then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo cargar el directorio.");return d;});})
      .then(function(d){
        grid.textContent="";
        if(!d.creators.length){grid.appendChild(make("p","creator-loading","Todavía no hay creadores públicos. ¡Puedes ser el primero!"));return;}
        d.creators.forEach(function(c){
          var card=make("article","creator-card");
          var cover=make("div","creator-card-cover");
          if(c.cover_url)cover.style.backgroundImage="linear-gradient(0deg,#0b090c66,transparent),url("+JSON.stringify(c.cover_url)+")";
          else cover.style.backgroundImage="linear-gradient(145deg,#4a101f,#171218)";
          if(c.avatar_url){var avatar=make("img","creator-card-avatar");avatar.src=c.avatar_url;avatar.alt="";cover.appendChild(avatar);}
          card.appendChild(cover);
          var body=make("div","creator-card-body");
          body.appendChild(make("h3",null,c.display_name));
          body.appendChild(make("small",null,"@"+c.username+" · "+c.post_count+" publicaciones"));
          body.appendChild(make("p",null,c.bio||"Conoce su perfil y descubre su contenido."));
          var link=make("a","creator-card-link","Ver perfil →");link.href="/creador.html?u="+encodeURIComponent(c.username);body.appendChild(link);
          card.appendChild(body);grid.appendChild(card);
        });
      }).catch(function(e){grid.textContent=e.message;});
  }
  load("");
  var timer;search&&search.addEventListener("input",function(){clearTimeout(timer);timer=setTimeout(function(){load(search.value.trim());},280);});
  var toggle=document.getElementById("mobile-menu-button"),header=document.querySelector(".home-topbar");
  toggle&&toggle.addEventListener("click",function(){var open=header.classList.toggle("menu-open");toggle.setAttribute("aria-expanded",String(open));});
})();

/* Alterna registro e inicio de sesión también desde los enlaces del menú. */
(function(){
  var register=document.getElementById("registro");
  var login=document.getElementById("iniciar-sesion");
  if(!register||!login)return;

  function showAuth(view,focus){
    var area=document.getElementById("acceso");
    if(area)area.hidden=false;
    var showLogin=view!=="register";
    register.hidden=showLogin;
    login.hidden=!showLogin;
    if(focus){
      var target=showLogin?document.getElementById("login-email"):document.querySelector('#register-form input[name="email"]');
      if(target)target.focus();
    }
  }

  function syncFromHash(){
    if(location.hash==="#registro")showAuth("register",false);
    else if(location.hash==="#iniciar-sesion")showAuth("login",false);
  }

  document.querySelectorAll('a[href="#registro"]').forEach(function(link){
    link.addEventListener("click",function(){showAuth("register",false);});
  });
  document.querySelectorAll('a[href="#iniciar-sesion"]').forEach(function(link){
    link.addEventListener("click",function(){showAuth("login",false);});
  });
  document.querySelectorAll("[data-auth-switch]").forEach(function(button){
    button.addEventListener("click",function(){
      var view=button.getAttribute("data-auth-switch")==="login"?"login":"register";
      showAuth(view,true);
      history.replaceState(null,"",view==="login"?"#iniciar-sesion":"#registro");
    });
  });
  window.addEventListener("hashchange",syncFromHash);
  syncFromHash();
})();
