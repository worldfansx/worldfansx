(function () {
  var $ = function (id) { return document.getElementById(id); };
  var year = $("year");
  if (year) year.textContent = new Date().getFullYear();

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
      $("account-email").textContent = user.email;
      $("account-role").textContent = user.role === "creator" ? "Creador" : "Fan";
      $("account-status").textContent = user.status === "active" ? "Activa" : user.status;
      $("account-message").textContent = "Tu cuenta está lista y no requiere activación manual.";
    })
    .catch(function (error) {
      if (error.message !== "No hay una sesión activa.") {
        $("account-message").textContent = "No se pudo cargar tu cuenta. Vuelve a iniciar sesión.";
      }
    });

  $("logout-button").addEventListener("click", function () {
    fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin"
    }).finally(function () {
      window.location.assign("/#iniciar-sesion");
    });
  });
})();
