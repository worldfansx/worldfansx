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
      loadApplications();
      loadSupportTickets();
      loadAdminNotifications();
    }).catch(function () { logout(false); });
  }

  function loadStats() {
    return api("/api/admin/stats").then(function (s) {
      var items = [
        ["♙","Usuarios totales",s.users,"Cuentas registradas"],
        ["♛","Creadores",s.usersByRole.creator || 0,"Perfiles de creador"],
        ["♡","Suscripciones activas",s.activeSubscriptions,"Suscripciones registradas"],
        ["▤","Ventas registradas",money(s.grossCents),"Pagos completados"],
        ["▣","Publicaciones",s.posts,"Contenido publicado"],
        ["⚑","Reportes abiertos",s.openReports,"Pendientes de revisión"],
        ["⇧","Retiros pendientes",s.pendingPayouts,"Solicitudes pendientes"],
        ["◆","Comisión plataforma",money(s.platformFeeCents),"Sobre pagos completados"]
      ];
      var box = $("stats"); box.textContent = "";
      items.forEach(function (i) {
        var d = el("article", undefined, "admin-stat");
        d.appendChild(el("span", i[0], "stat-icon"));
        d.appendChild(el("strong", String(i[2])));
        d.appendChild(el("small", i[1] + " · " + i[3]));
        box.appendChild(d);
      });
      var activity = [
        ["Fans",s.usersByRole.fan || 0],
        ["Creadores",s.usersByRole.creator || 0],
        ["Suscripciones",s.activeSubscriptions],
        ["Publicaciones",s.posts]
      ];
      var max = Math.max.apply(null,activity.map(function(x){return x[1];}).concat([1]));
      var chart = $("activity-chart"); chart.textContent = "";
      activity.forEach(function(item){
        var row=el("div",undefined,"chart-row");
        row.appendChild(el("label",item[0]));
        var track=el("div",undefined,"chart-track");
        var fill=el("div",undefined,"chart-fill");
        fill.style.width=(item[1] ? Math.max(2,(item[1]/max)*100) : 0)+"%";
        track.appendChild(fill);row.appendChild(track);row.appendChild(el("strong",String(item[1])));chart.appendChild(row);
      });
      var attention=$("attention-list");attention.textContent="";
      [[ "Reportes por revisar",s.openReports ],["Retiros pendientes",s.pendingPayouts],["Cuentas suspendidas",s.usersByStatus.suspended || 0]].forEach(function(item){
        var row=el("div",undefined,"attention-item");row.appendChild(el("span",item[0]));row.appendChild(el("strong",String(item[1])));attention.appendChild(row);
      });
    }).catch(function (e) { $("users-msg").textContent = e.message; });
  }

  function loadUsers() {
    var params = new URLSearchParams({
      search: $("search").value.trim(),
      role: $("role-filter").value,
      status: $("status-filter").value
    });
    return api("/api/admin/users?" + params.toString()).then(function (d) {
      $("users-msg").textContent = "";
      var tb = $("users"); tb.textContent = "";
      d.users.forEach(function (u) {
        var tr = document.createElement("tr");
        tr.appendChild(el("td", u.email));
        var roleNames = { fan: "Fan", creator: "Creador", admin: "Administrador" };
        tr.appendChild(el("td", roleNames[u.role] || u.role));
        var statusNames = { active: "Activo", pending: "Pendiente", suspended: "Suspendido", closed: "Cerrado" };
        var st = el("td"); st.appendChild(el("span", statusNames[u.status] || u.status, "badge " + u.status)); tr.appendChild(st);
        tr.appendChild(el("td", new Date(u.created_at).toLocaleDateString()));
        var act = el("td");
        if (u.role !== "admin") {
          var sel = document.createElement("select");
          [[ "pending", "Pendiente" ], [ "active", "Activo" ], [ "suspended", "Suspendido" ], [ "closed", "Cerrado" ]].forEach(function (entry) {
            var s = entry[0]; var o = el("option", entry[1]); o.value = s; if (s === u.status) o.selected = true; sel.appendChild(o);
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



  function loadApplications() {
    return api("/api/admin/creator-applications").then(function(d){
      var tb=$("applications");tb.textContent="";
      $("applications-msg").textContent=d.applications.length?"":"No hay solicitudes pendientes.";
      d.applications.forEach(function(a){
        var tr=document.createElement("tr");
        tr.appendChild(el("td",a.email));tr.appendChild(el("td",a.province));tr.appendChild(el("td",a.municipality));tr.appendChild(el("td","República Dominicana"));tr.appendChild(el("td",new Date(a.created_at).toLocaleDateString()));
        var cell=el("td");var approve=el("button","Aprobar","button small");var reject=el("button","Rechazar","button small secondary");
        function review(decision){if(!confirm((decision==="approved"?"¿Aprobar":"¿Rechazar")+" la solicitud de "+a.email+"?"))return;approve.disabled=true;reject.disabled=true;api("/api/admin/creator-applications/"+a.id+"/review",{method:"PATCH",body:JSON.stringify({decision:decision})}).then(function(){loadApplications();loadUsers();loadStats();}).catch(function(e){$("applications-msg").textContent=e.message;approve.disabled=false;reject.disabled=false;});}
        approve.addEventListener("click",function(){review("approved");});reject.addEventListener("click",function(){review("rejected");});cell.append(approve,reject);tr.appendChild(cell);tb.appendChild(tr);
      });
    }).catch(function(e){$("applications-msg").textContent=e.message;});
  }



  function loadAdminNotifications() {
    return api("/api/admin/notifications").then(function (d) {
      var box=$("admin-notifications-list");box.textContent="";
      var badge=$("admin-notification-badge");
      badge.textContent=String(d.unreadCount);
      badge.hidden=!d.unreadCount;
      $("admin-notifications-msg").textContent=d.notifications.length?d.unreadCount+" aviso(s) sin leer.":"Todavía no hay notificaciones.";
      d.notifications.forEach(function(n){
        var card=el("article",undefined,"support-admin-ticket"+(n.read_at?"":" admin-notification-unread"));
        var head=el("div",undefined,"support-admin-head");
        head.append(el("strong",n.title),el("span",n.actor_email||"Sistema"));
        card.append(head);
        card.append(el("p",n.body,"support-admin-message"));
        card.append(el("p",new Date(n.created_at).toLocaleString(),"support-admin-meta"));
        if(!n.read_at){
          var mark=el("button","Marcar como leído","button small secondary");mark.type="button";
          mark.addEventListener("click",function(){
            mark.disabled=true;
            api("/api/admin/notifications/"+n.id+"/read",{method:"PATCH"})
              .then(loadAdminNotifications)
              .catch(function(e){$("admin-notifications-msg").textContent=e.message;mark.disabled=false;});
          });
          card.append(mark);
        }else{
          card.append(el("span","Leída","coming-soon"));
        }
        box.appendChild(card);
      });
    }).catch(function(e){$("admin-notifications-msg").textContent=e.message;});
  }

  function loadSupportTickets() {
    return api("/api/admin/support/tickets").then(function (d) {
      var box = $("support-admin-list"); box.textContent = "";
      $("support-admin-msg").textContent = d.tickets.length ? d.tickets.length + " solicitud(es) para revisar." : "No hay solicitudes de soporte.";
      d.tickets.forEach(function (t) {
        var card = el("article", undefined, "support-admin-ticket");
        var head = el("div", undefined, "support-admin-head");
        head.append(el("strong", t.subject), el("span", (t.user_email || "Usuario") + " · " + (t.user_role || "")));
        var meta = el("p", (t.category || "general") + " · " + new Date(t.created_at).toLocaleString(), "support-admin-meta");
        var message = el("p", t.message, "support-admin-message");
        var controls = el("div", undefined, "support-admin-controls");
        var status = document.createElement("select");
        [["open","Abierta"],["in_progress","En revisión"],["answered","Respondida"],["resolved","Resuelta"],["closed","Cerrada"]].forEach(function (v) {
          var o = el("option", v[1]); o.value = v[0]; o.selected = v[0] === t.status; status.appendChild(o);
        });
        var reply = document.createElement("textarea"); reply.rows = 3; reply.maxLength = 4000;
        reply.placeholder = "Escribe aquí la respuesta para el usuario...";
        reply.value = t.staff_reply || "";
        var save = el("button", "Guardar respuesta y estado", "button small"); save.type = "button";
        var result = el("p", "", "support-admin-result");
        save.addEventListener("click", function () {
          save.disabled = true; result.textContent = "Guardando...";
          api("/api/admin/support/tickets/" + t.id, {method:"PATCH",body:JSON.stringify({status:status.value,reply:reply.value})})
            .then(function () { result.textContent = "Solicitud actualizada."; loadSupportTickets(); })
            .catch(function (e) { result.textContent = e.message; save.disabled = false; });
        });
        controls.append(status, reply, save);
        card.append(head, meta, message);
        if (t.staff_reply) card.append(el("p", "Respuesta enviada: " + t.staff_reply, "support-admin-existing-reply"));
        card.append(controls, result); box.appendChild(card);
      });
    }).catch(function (e) { $("support-admin-msg").textContent = e.message; });
  }

  function loadReports() {
    return api("/api/admin/reports").then(function (d) {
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

  function refreshAll() {
    var button = $("refresh-all");
    if (button) { button.disabled = true; button.textContent = "Actualizando..."; }
    Promise.all([loadStats(), loadUsers(), loadReports(), loadApplications(), loadSupportTickets(), loadAdminNotifications()])
      .finally(function () {
        if (button) { button.disabled = false; button.textContent = "↻ Actualizar panel"; }
      });
  }

  function updateActiveNavigation() {
    var hash = window.location.hash || "#overview";
    var links = document.querySelectorAll(".admin-nav a[href^='#']");
    links.forEach(function (link) {
      var active = link.getAttribute("href") === hash;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  }

  document.querySelectorAll(".admin-nav a[href^='#']").forEach(function (link) {
    link.addEventListener("click", function () {
      window.setTimeout(updateActiveNavigation, 0);
    });
  });
  window.addEventListener("hashchange", updateActiveNavigation);
  updateActiveNavigation();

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
  $("role-filter").addEventListener("change", loadUsers);
  $("status-filter").addEventListener("change", loadUsers);
  $("logout").addEventListener("click", function () { logout(true); });
  $("refresh-reports").addEventListener("click", loadReports);
  $("refresh-support").addEventListener("click", loadSupportTickets);
  $("refresh-admin-notifications").addEventListener("click", loadAdminNotifications);
  $("refresh-applications").addEventListener("click", loadApplications);
  $("refresh-all").addEventListener("click", refreshAll);
  showDash();
})();
