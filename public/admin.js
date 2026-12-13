(function () {
  var $ = function (id) { return document.getElementById(id); };

  function money(cents) {
    return "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  function api(path, opts) {
    opts = opts || {};
    opts.credentials = "same-origin";
    opts.headers = Object.assign({ "Content-Type": "application/json" }, opts.headers);
    return fetch(path, opts).then(function (r) {
      return r.json().then(function (data) {
        if (r.status === 401 || r.status === 403) throw new Error(data.error || "No autorizado.");
        if (!r.ok) throw new Error(data.error || "Error.");
        return data;
      });
    });
  }

  function logout(remote) {
    if (remote) fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(function () {});
    $("dash").hidden = true;
    $("login-box").hidden = false;
    $("logout").hidden = true;
    $("who").textContent = "";
  }

  function showDash() {
    api("/api/admin/me").then(function (m) {
      $("login-box").hidden = true;
      $("dash").hidden = false;
      $("logout").hidden = false;
      $("who").textContent = m.email;
      loadStats();
      loadUsers();
      loadReports();
    }).catch(function () { logout(false); });
  }

  function loadStats() {
    api("/api/admin/stats").then(function (s) {
      var items = [
        ["Usuarios", s.users], ["Suscripciones activas", s.activeSubscriptions],
        ["Publicaciones", s.posts], ["Reportes abiertos", s.openReports],
        ["Pagos pendientes", s.pendingPayouts], ["Ingresos brutos", money(s.grossCents)],
        ["Comisión plataforma", money(s.platformFeeCents)],
        ["Fans / Creadores", (s.usersByRole.fan || 0) + " / " + (s.usersByRole.creator || 0)]
      ];
      var box = $("stats"); box.textContent = "";
      items.forEach(function (i) {
        var d = el("div", undefined, "stat");
        d.appendChild(el("strong", String(i[1])));
        d.appendChild(el("span", i[0]));
        box.appendChild(d);
      });
    }).catch(function (e) { $("users-msg").textContent = e.message; });
  }

  function loadUsers() {
    var q = encodeURIComponent($("search").value.trim());
    api("/api/admin/users?search=" + q).then(function (d) {
      $("users-msg").textContent = "";
      var tb = $("users"); tb.textContent = "";
      d.users.forEach(function (u) {
        var tr = document.createElement("tr");
        tr.appendChild(el("td", u.email));
        tr.appendChild(el("td", u.role));
        var st = el("td"); st.appendChild(el("span", u.status, "badge " + u.status)); tr.appendChild(st);
        tr.appendChild(el("td", new Date(u.created_at).toLocaleDateString()));
        var act = el("td");
        if (u.role !== "admin") {
          var sel = document.createElement("select");
          ["pending", "active", "suspended", "closed"].forEach(function (s) {
            var o = el("option", s); o.value = s; if (s === u.status) o.selected = true; sel.appendChild(o);
          });
          sel.addEventListener("change", function () {
            if (!confirm("¿Cambiar " + u.email + " a " + sel.value + "?")) { sel.value = u.status; return; }
            api("/api/admin/users/" + u.id + "/status", { method: "PATCH", body: JSON.stringify({ status: sel.value }) })
              .then(function () { loadUsers(); loadStats(); })
              .catch(function (e) { $("users-msg").textContent = e.message; sel.value = u.status; });
          });
          act.appendChild(sel);
        }
        tr.appendChild(act);
        tb.appendChild(tr);
      });
      if (!d.users.length) $("users-msg").textContent = "Sin resultados.";
    }).catch(function (e) { $("users-msg").textContent = e.message; });
  }


  function loadReports() {
    api("/api/admin/reports").then(function (d) {
      var tb = $("reports"); tb.textContent = "";
      $("reports-msg").textContent = d.reports.length ? "" : "Todavía no hay reportes.";
      d.reports.forEach(function (r) {
        var tr = document.createElement("tr");
        tr.appendChild(el("td", r.reporter_email || "Cuenta eliminada"));
        tr.appendChild(el("td", r.reported_email || (r.post_id ? "Publicación" : "—")));
        tr.appendChild(el("td", r.reason));
        tr.appendChild(el("td", r.details || "—", "report-detail"));
        tr.appendChild(el("td", new Date(r.created_at).toLocaleDateString()));
        var act = el("td");
        var sel = document.createElement("select");
        [["open","Abierto"],["reviewing","En revisión"],["resolved","Resuelto"],["dismissed","Descartado"]].forEach(function (item) {
          var o = el("option", item[1]); o.value = item[0]; o.selected = item[0] === r.status; sel.appendChild(o);
        });
        sel.addEventListener("change", function () {
          var previous = r.status;
          api("/api/admin/reports/" + r.id + "/status", {
            method: "PATCH", body: JSON.stringify({ status: sel.value })
          }).then(function () { loadReports(); loadStats(); })
            .catch(function (e) { $("reports-msg").textContent = e.message; sel.value = previous; });
        });
        act.appendChild(sel); tr.appendChild(act); tb.appendChild(tr);
      });
    }).catch(function (e) { $("reports-msg").textContent = e.message; });
  }

  $("login-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    $("login-msg").textContent = "Iniciando sesión...";
    api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: $("email").value, password: $("password").value })
    }).then(function (result) {
      $("password").value = "";
      if (!result.user || result.user.role !== "admin") {
        fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(function () {});
        throw new Error("Esta cuenta no es administrador.");
      }
      showDash();
    }).catch(function (e) { $("login-msg").textContent = e.message; });
  });

  var timer;
  $("search").addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(loadUsers, 300); });
  $("logout").addEventListener("click", function () { logout(true); });
  $("refresh-reports").addEventListener("click", loadReports);
  showDash();
})();
