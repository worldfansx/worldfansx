(function () {
  var params = new URLSearchParams(window.location.search);
  var username = params.get("u");
  var error = document.getElementById("creator-error");
  if (!username) { error.textContent = "Este enlace no contiene un nombre de usuario."; document.getElementById("creator-name").textContent = "Perfil no disponible"; return; }
  fetch("/api/auth/public/" + encodeURIComponent(username), { credentials: "same-origin" })
    .then(function (response) { return response.json().then(function (data) { if (!response.ok) throw new Error(data.error || "No se pudo cargar el perfil."); return data; }); })
    .then(function (data) {
      var profile = data.profile;
      document.title = profile.display_name + " · WORLDFANSX";
      document.getElementById("creator-name").textContent = profile.display_name;
      document.getElementById("creator-username").textContent = "@" + profile.username;
      document.getElementById("creator-bio").textContent = profile.bio || "Este creador todavía no ha añadido una biografía.";
      document.getElementById("creator-avatar").textContent = profile.display_name.trim().slice(0, 2).toUpperCase();
      if (profile.cover_url) document.querySelector(".public-creator-cover").style.backgroundImage = "url(" + JSON.stringify(profile.cover_url) + ")";
      if (profile.avatar_url) {
        var avatar = document.getElementById("creator-avatar");
        avatar.textContent = "";
        avatar.style.backgroundImage = "url(" + JSON.stringify(profile.avatar_url) + ")";
        avatar.style.backgroundSize = "cover";
      }
    })
    .catch(function (err) { document.getElementById("creator-name").textContent = "Perfil no disponible"; error.textContent = err.message; });
})();