(function () {
  var KEY = "wfx_admin_token";
  var $ = function (id) { return document.getElementById(id); };
  var token = null;
  try { token = sessionStorage.getItem(KEY); } catch (e) {}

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
    opts.headers = Object.assign({ "Content-Type": "application/json", Authorization: "Bearer " + token }, opts.headers);
    return fetch(path, opts).then(function (r) {
      return r.json().then(function (data) {
        if (r.status === 401 || r.status === 403) { logout(); throw new Error(data.error || "No autorizado."); }
        if (!r.ok) throw new Error(data.error || "Error.");
        return data;
      });
    });
  }

  function logout() {
    token = null;
    try { sessionStorage.removeItem(KEY); } catch (e) {}
    $("dash").hidden = true; $("login-box").hidden = false;
    $("logout").hidden = true; $("who").textContent = "";
  }

  function showDash() {
    $("login-box").hidden = true; $("dash").hidden = false; $("logout").hidden = false;
    api("/api/admin/me").then(function (m) { $("who").textContent = m.email; }).catch(function () {});
    loadStats(); loadUsers();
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
    }).catch(function () {});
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

  $("login-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    $("login-msg").textContent = "";
    fetch("/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: $("email").value, password: $("password").value })
    }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error(res.d.error || "Error al entrar.");
        if (res.d.user.role !== "admin") throw new Error("Esta cuenta no es administrador.");
        token = res.d.token;
        try { sessionStorage.setItem(KEY, token); } catch (e) {}
        $("password").value = "";
        showDash();
      }).catch(function (e) { $("login-msg").textContent = e.message; });
  });

  var timer;
  $("search").addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(loadUsers, 300); });
  $("logout").addEventListener("click", logout);

  if (token) showDash();
})();
