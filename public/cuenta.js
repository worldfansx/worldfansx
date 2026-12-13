(function () {
  var $ = function (id) { return document.getElementById(id); };
  var year = $("year");
  if (year) year.textContent = new Date().getFullYear();

  var fanCards = [
    { icon: "⌕", title: "Explorar creadores", description: "Descubre perfiles y encuentra nuevas comunidades.", status: "Disponible", href: "/#creadores", available: true },
    { icon: "♡", title: "Mis suscripciones", description: "Aquí podrás consultar los creadores a los que sigues.", status: "Próximamente" },
    { icon: "☆", title: "Favoritos", description: "Un espacio para tener a mano tus perfiles preferidos.", status: "Próximamente" },
    { icon: "⚙", title: "Mi cuenta", description: "Consulta tu correo y el estado de tu acceso.", status: "Disponible", href: "#cuenta", available: true },
    { icon: "✦", title: "Quiero ser creador", description: "Activa tu espacio de creador y comienza a preparar tu perfil público.", status: "Activa tu perfil", action: "activateCreator", available: true }
  ];
  var creatorCards = [
    { icon: "◎", title: "Mi perfil público", description: "Prepara el espacio donde tus fans podrán conocerte.", status: "Próximamente" },
    { icon: "▤", title: "Mis publicaciones", description: "Aquí podrás organizar y administrar tu contenido.", status: "Próximamente" },
    { icon: "♡", title: "Mis suscriptores", description: "Consulta aquí la comunidad que sigue tu trabajo.", status: "Próximamente" },
    { icon: "▥", title: "Ingresos", description: "Un futuro resumen de tus movimientos y ganancias.", status: "Próximamente" }
  ];

  function loadCreatorProfile() {
    var section = $("creator-profile-section");
    section.hidden = false;
    fetch("/api/auth/creator/profile", { credentials: "same-origin" })
      .then(function (r) { return r.json().then(function (data) { if (!r.ok) throw new Error(data.error || "No se pudo cargar el perfil."); return data; }); })
      .then(function (data) {
        $("creator-display-name").value = data.profile.display_name || "";
        $("creator-username").value = data.profile.username || "";
        $("creator-bio").value = data.profile.bio || "";
        var publicLink = $("creator-public-link");\n        publicLink.href = "/creador.html?u=" + encodeURIComponent(data.profile.username);
        publicLink.hidden = false;
      })
      .catch(function (error) { $("creator-profile-message").textContent = error.message; });
  }

  $("creator-profile-form").addEventListener("submit", function (event) {
    event.preventDefault();
    var message = $("creator-profile-message");
    var button = event.currentTarget.querySelector("button[type=submit]");
    button.disabled = true;
    message.textContent = "Guardando...";
    fetch("/api/auth/creator/profile", {
      method: "PUT", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        display_name: $("creator-display-name").value,
        username: $("creator-username").value,
        bio: $("creator-bio").value
      })
    }).then(function (r) { return r.json().then(function (data) { if (!r.ok) throw new Error(data.error || "No se pudo guardar."); return data; }); })
      .then(function (data) {
        message.textContent = data.message;
        var publicLink = $("creator-public-link");
        publicLink.href = "/creador.html?u=" + encodeURIComponent(data.profile.username);
        publicLink.hidden = false;
      })
      .catch(function (error) { message.textContent = error.message; })
      .finally(function () { button.disabled = false; });
  });

  function renderCards(cards) {
    var container = $("dashboard-cards");
    container.textContent = "";
    cards.forEach(function (card) {
      var item = document.createElement(card.href ? "a" : "article");
      item.className = "dashboard-tile" + (card.available ? " available" : "");
      if (card.href) item.href = card.href;
      var icon = document.createElement("span");
      icon.className = "tile-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = card.icon;
      var title = document.createElement("h3");
      title.textContent = card.title;
      var description = document.createElement("p");
      description.textContent = card.description;
      var status = document.createElement("span");
      status.className = "tile-status";
      status.textContent = card.status;
      item.append(icon, title, description, status);
      if (card.action === "activateCreator") {
        var actionButton = document.createElement("button");
        actionButton.type = "button";
        actionButton.className = "button small creator-activate-button";
        actionButton.textContent = "Quiero ser creador";
        actionButton.addEventListener("click", function () {
          actionButton.disabled = true;
          actionButton.textContent = "Activando...";
          fetch("/api/auth/creator/activate", {
            method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json" }, body: "{}"
          }).then(function (r) {
            return r.json().then(function (data) {
              if (!r.ok) throw new Error(data.error || "No se pudo activar el perfil.");
              return data;
            });
          }).then(function (data) {
            $("account-message").textContent = data.message;
            window.location.reload();
          }).catch(function (error) {
            $("account-message").textContent = error.message;
            actionButton.disabled = false;
            actionButton.textContent = "Intentar de nuevo";
          });
        });
        item.appendChild(actionButton);
      }
      container.appendChild(item);
    });
  }

  fetch("/api/auth/me", { credentials: "same-origin" })
    .then(function (response) {
      if (!response.ok) {
        window.location.replace("/#iniciar-sesion");
        throw new Error("No hay una sesión activa.");
      }
      return response.json();
    })
    .then(function (data) {
      var user = data.user;
      if (!user) {
        window.location.replace("/#iniciar-sesion");
        return;
      }
      if (user.role === "admin") {
        window.location.replace("/admin.html");
        return;
      }
      var isCreator = user.role === "creator";
      $("account-email").textContent = user.email;
      $("account-role").textContent = isCreator ? "CREADOR" : "FAN";
      $("account-status").textContent = user.status === "active" ? "Activa" : user.status;
      $("welcome-title").innerHTML = isCreator ? "Bienvenido, <em>creador.</em>" : "Bienvenido a <em>tu espacio.</em>";
      $("welcome-description").textContent = isCreator
        ? "Este es el punto de partida para construir y administrar tu presencia en WORLDFANSX."
        : "Aquí tienes tu espacio para descubrir creadores y seguir las comunidades que te gustan.";
      $("panel-title").textContent = isCreator ? "Herramientas para tu comunidad" : "Tu experiencia como fan";
      $("account-message").textContent = "Tu cuenta está activa. ¡Qué bueno tenerte aquí!";
      renderCards(isCreator ? creatorCards : fanCards);
      if (isCreator) loadCreatorProfile();
    })
    .catch(function (error) {
      if (error.message !== "No hay una sesión activa.") {
        $("account-message").textContent = "No se pudo cargar tu cuenta. Vuelve a iniciar sesión.";
      }
    });

  $("logout-button").addEventListener("click", function () {
    fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" })
      .finally(function () { window.location.assign("/#iniciar-sesion"); });
  });
})();