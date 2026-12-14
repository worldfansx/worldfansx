(function(){
var $=function(id){return document.getElementById(id);},year=$("year");if(year)year.textContent=new Date().getFullYear();
var fanCards=[
{icon:"⌕",title:"Explorar creadores",description:"Descubre perfiles y encuentra nuevas comunidades.",status:"Disponible",href:"/#creadores",available:true},
{icon:"✉",title:"Mensajes privados",description:"Envía y recibe mensajes de fans y creadores.",status:"Abrir mensajes",href:"#messages-center",available:true},
{icon:"♢",title:"Notificaciones",description:"Consulta avisos y mensajes nuevos de tu comunidad.",status:"Ver notificaciones",href:"#notifications-center",available:true},
{icon:"♡",title:"Mis suscripciones",description:"Aquí podrás consultar los creadores a los que sigues.",status:"Próximamente"},
{icon:"☆",title:"Favoritos",description:"Encuentra rápidamente los creadores que guardaste.",status:"Ver favoritos",href:"#favorite-creators",available:true},
{icon:"⚙",title:"Mi cuenta",description:"Consulta tu correo y el estado de tu acceso.",status:"Disponible",href:"#cuenta",available:true},
{icon:"🛠",title:"Soporte técnico",description:"Contacta con nuestro equipo y consulta tus solicitudes.",status:"Abrir soporte",href:"#support-center",available:true},
{icon:"✦",title:"Quiero ser creador",description:"Activa tu espacio de creador y comienza a preparar tu perfil público.",status:"Solicitar aprobación",action:"applyCreator",available:true}
];
var creatorCards=[
{icon:"◎",title:"Mi perfil público",description:"Prepara el espacio donde tus fans podrán conocerte.",status:"Disponible",href:"#creator-profile-section",available:true},
{icon:"▤",title:"Mis publicaciones",description:"Sube fotos y videos, agrega una descripción y administra tu contenido.",status:"Disponible",href:"/publicaciones.html",available:true},
{icon:"✉",title:"Mensajes privados",description:"Conversa directamente con fans y creadores.",status:"Abrir mensajes",href:"#messages-center",available:true},
{icon:"♢",title:"Notificaciones",description:"Mantente al día con los mensajes y avisos.",status:"Ver notificaciones",href:"#notifications-center",available:true},
{icon:"♡",title:"Mis suscriptores",description:"Consulta aquí la comunidad que sigue tu trabajo.",status:"Próximamente"},
{icon:"▥",title:"Ingresos",description:"Consulta pagos confirmados y el estado de tus retiros.",status:"Ver ingresos",href:"#creator-earnings",available:true},
{icon:"🛠",title:"Soporte técnico",description:"Contacta con nuestro equipo y consulta tus solicitudes.",status:"Abrir soporte",href:"#support-center",available:true}
];
function setAvatar(url){var box=$("account-avatar");if(!box)return;box.textContent="";box.style.backgroundImage=url?"url("+JSON.stringify(url)+")":"";box.style.backgroundSize="cover";box.style.backgroundPosition="center";}
function uploadProfilePhoto(file){var msg=$("profile-photo-message");if(!file)return;if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>5*1024*1024){msg.textContent="Elige JPG, PNG o WEBP de máximo 5 MB.";return;}msg.textContent="Preparando foto...";fetch("/api/posts/profile-upload-ticket",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({contentType:file.type,size:file.size})}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo preparar la foto.");return d;});}).then(function(ticket){msg.textContent="Subiendo foto...";return fetch(ticket.uploadUrl,{method:"PUT",credentials:"same-origin",headers:{"Content-Type":file.type},body:file}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo subir la foto.");return ticket;});});}).then(function(ticket){return fetch("/api/posts/profile/confirm",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({uploadToken:ticket.uploadToken})}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo guardar la foto.");return d;});});}).then(function(d){setAvatar(d.avatar_url+"?v="+Date.now());msg.textContent=d.message;}).catch(function(e){msg.textContent=e.message;});}
$("profile-photo-input").addEventListener("change",function(e){uploadProfilePhoto(e.target.files&&e.target.files[0]);e.target.value="";});
function loadCreatorProfile(){var section=$("creator-profile-section");section.hidden=false;fetch("/api/auth/creator/profile",{credentials:"same-origin"}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo cargar el perfil.");return d;});}).then(function(d){$("creator-display-name").value=d.profile.display_name||"";$("creator-username").value=d.profile.username||"";
$("creator-bio").value=d.profile.bio||"";
var coverPreview=$("creator-cover-preview");if(coverPreview&&d.profile.cover_url)coverPreview.style.backgroundImage="url("+JSON.stringify(d.profile.cover_url+"?v="+Date.now())+")";
var link=$("creator-public-link");link.href="/creador.html?u="+encodeURIComponent(d.profile.username);link.hidden=false;}).catch(function(e){$("creator-profile-message").textContent=e.message;});}

function uploadCreatorCover(){
 var input=$("creator-cover-input"),file=input&&input.files&&input.files[0],msg=$("creator-cover-message"),button=$("creator-cover-upload");
 if(!file){msg.textContent="Selecciona una imagen para la portada.";return;}
 if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>5*1024*1024){msg.textContent="Usa JPG, PNG o WEBP de máximo 5 MB.";return;}
 button.disabled=true;msg.textContent="Preparando portada...";
 fetch("/api/posts/cover-upload-ticket",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({contentType:file.type,size:file.size})}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo preparar la portada.");return d;});}).then(function(ticket){
  msg.textContent="Subiendo portada...";
  return fetch(ticket.uploadUrl,{method:"PUT",credentials:"same-origin",headers:{"Content-Type":file.type},body:file}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo subir la portada.");return ticket;});});
 }).then(function(ticket){
  return fetch("/api/posts/cover/confirm",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({uploadToken:ticket.uploadToken})}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo guardar la portada.");return d;});});
 }).then(function(d){var preview=$("creator-cover-preview");preview.style.backgroundImage="url("+JSON.stringify(d.cover_url+"?v="+Date.now())+")";msg.textContent=d.message;input.value="";}).catch(function(e){msg.textContent=e.message;}).finally(function(){button.disabled=false;});
}
$("creator-cover-upload").addEventListener("click",uploadCreatorCover);
$("creator-profile-form").addEventListener("submit",function(e){e.preventDefault();var msg=$("creator-profile-message"),button=e.currentTarget.querySelector("button[type=submit]");button.disabled=true;msg.textContent="Guardando...";fetch("/api/auth/creator/profile",{method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({display_name:$("creator-display-name").value,username:$("creator-username").value,bio:$("creator-bio").value})}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo guardar.");return d;});}).then(function(d){msg.textContent=d.message;var link=$("creator-public-link");link.href="/creador.html?u="+encodeURIComponent(d.profile.username);link.hidden=false;}).catch(function(e){msg.textContent=e.message;}).finally(function(){button.disabled=false;});});
function renderCards(cards){var container=$("dashboard-cards");container.textContent="";cards.forEach(function(card){var item=document.createElement(card.href?"a":"article");item.className="dashboard-tile"+(card.available?" available":"");if(card.href)item.href=card.href;var icon=document.createElement("span");icon.className="tile-icon";icon.setAttribute("aria-hidden","true");icon.textContent=card.icon;var title=document.createElement("h3");title.textContent=card.title;var description=document.createElement("p");description.textContent=card.description;var status=document.createElement("span");status.className="tile-status";status.textContent=card.status;item.append(icon,title,description,status);
if(card.action==="applyCreator"){
var form=document.createElement("form");form.className="creator-application-form";
var province=document.createElement("select");province.required=true;province.setAttribute("aria-label","Provincia");
["","Distrito Nacional","Santo Domingo","Santiago","La Altagracia","Puerto Plata","San Cristóbal","La Vega","Duarte","San Pedro de Macorís","Azua","Barahona","Peravia","Monseñor Nouel","Espaillat","La Romana","Monte Cristi","Samaná","María Trinidad Sánchez","Hermanas Mirabal","Valverde","Sánchez Ramírez","Monte Plata","San Juan","El Seibo","Hato Mayor","Dajabón","Bahoruco","Independencia","Pedernales","Elías Piña","San José de Ocoa"].forEach(function(name){var o=document.createElement("option");o.value=name;o.textContent=name||"Selecciona tu provincia";province.appendChild(o);});
var municipality=document.createElement("input");municipality.required=true;municipality.maxLength=80;municipality.placeholder="Municipio";
var confirmLabel=document.createElement("label");var confirm=document.createElement("input");confirm.type="checkbox";confirm.required=true;confirmLabel.append(confirm,document.createTextNode(" Confirmo que resido en República Dominicana."));
var send=document.createElement("button");send.type="submit";send.className="button small";send.textContent="Enviar solicitud";
var status=document.createElement("p");status.className="application-status";
form.append(province,municipality,confirmLabel,send,status);
form.addEventListener("submit",function(e){e.preventDefault();send.disabled=true;status.textContent="Enviando solicitud...";fetch("/api/auth/creator/apply",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({province:province.value,municipality:municipality.value,residencyConfirmed:confirm.checked})}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo enviar.");return d;});}).then(function(d){status.textContent=d.message;send.textContent="Solicitud enviada";}).catch(function(err){status.textContent=err.message;send.disabled=false;});});
item.appendChild(form);
fetch("/api/auth/creator/application",{credentials:"same-origin"}).then(function(r){return r.ok?r.json():null;}).then(function(d){if(d&&d.application){status.textContent=d.application.status==="pending"?"Tu solicitud está pendiente de revisión.":d.application.status==="rejected"?"Tu solicitud fue rechazada. Puedes volver a enviarla.":"";if(d.application.status==="pending")send.disabled=true;}}).catch(function(){});
}
container.appendChild(item);});}

var categoryLabels={account:"Mi cuenta",login:"Inicio de sesión",profile:"Perfil y foto",posts:"Publicaciones",payments:"Pagos y suscripciones",security:"Seguridad",other:"Otro problema"};
var statusLabels={open:"Abierta",in_progress:"En revisión",answered:"Respondida",resolved:"Resuelta",closed:"Cerrada"};


function loadCreatorEarnings(){
 var section=$("creator-earnings"),status=$("earnings-status"),grid=$("earnings-summary");
 if(!section||!status||!grid)return;
 section.hidden=false;status.textContent="Consultando movimientos confirmados...";
 fetch("/api/auth/creator/earnings",{credentials:"same-origin"}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudieron cargar los ingresos.");return d;});}).then(function(d){
  grid.textContent="";
  function money(cents,currency){return new Intl.NumberFormat("es-DO",{style:"currency",currency:currency||"USD"}).format((Number(cents)||0)/100);}
  function add(label,value,description){var card=document.createElement("article");card.className="earnings-card";var h=document.createElement("strong");h.textContent=value;var p=document.createElement("span");p.textContent=label;var small=document.createElement("small");small.textContent=description;card.append(h,p,small);grid.append(card);}
  if(!d.transactions.length)add("Ganancias confirmadas","—","Aún no hay pagos confirmados.");
  d.transactions.forEach(function(x){add("Ganancias del creador",money(x.earnedCents,x.currency),x.paymentCount+" pago(s) confirmado(s)");});
  add("Suscriptores activos",String(d.activeSubscribers),"Suscripciones registradas como activas");
  if(!d.payouts.length)add("Retiros","—","Todavía no hay solicitudes de retiro.");
  d.payouts.forEach(function(x){add("Retiros pendientes",money(x.pendingCents,x.currency),"Pagado: "+money(x.paidCents,x.currency));});
  status.textContent=d.note;
 }).catch(function(e){status.textContent=e.message;});
}

function loadFavoriteCreators(){
 var section=$("favorite-creators"),grid=$("favorite-creators-grid"),status=$("favorite-list-status");
 if(!section||!grid||!status)return;section.hidden=false;status.textContent="Cargando favoritos...";
 fetch("/api/auth/favorites",{credentials:"same-origin"}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudieron cargar tus favoritos.");return d;});}).then(function(d){
  var items=d.favorites||[];grid.textContent="";
  if(!items.length){status.textContent="Todavía no guardaste creadores. Explora y toca «Guardar creador» en tus perfiles preferidos.";return;}
  status.textContent=items.length+" creador"+(items.length===1?" favorito":"es favoritos");
  items.forEach(function(item){
   var card=document.createElement("article");card.className="favorite-creator-card";
   var avatar=document.createElement("div");avatar.className="favorite-creator-avatar";
   if(item.avatar_url){avatar.style.backgroundImage="url("+JSON.stringify(item.avatar_url)+")";avatar.textContent="";}else avatar.textContent=(item.display_name||"WF").trim().slice(0,2).toUpperCase();
   var info=document.createElement("div");info.className="favorite-creator-info";
   var name=document.createElement("h3");name.textContent=item.display_name;
   var handle=document.createElement("p");handle.textContent="@"+item.username;
   var bio=document.createElement("p");bio.textContent=item.bio||"Creador de WORLDFANSX";
   var link=document.createElement("a");link.href="/creador.html?u="+encodeURIComponent(item.username);link.className="button small";link.textContent="Ver perfil";
   var remove=document.createElement("button");remove.type="button";remove.className="favorite-remove";remove.textContent="Quitar de favoritos";
   remove.addEventListener("click",function(){remove.disabled=true;fetch("/api/auth/favorites/"+encodeURIComponent(item.username),{method:"DELETE",credentials:"same-origin"}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo quitar.");return d;});}).then(loadFavoriteCreators).catch(function(e){status.textContent=e.message;remove.disabled=false;});});
   info.append(name,handle,bio,link,remove);card.append(avatar,info);grid.appendChild(card);
  });
 }).catch(function(e){status.textContent=e.message;});
}
function loadSupportTickets(){
 var list=$("support-ticket-list"),status=$("support-list-status");if(!list||!status)return;
 status.textContent="Cargando solicitudes...";
 fetch("/api/auth/support/tickets",{credentials:"same-origin"}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudieron cargar tus solicitudes.");return d;});}).then(function(d){
  list.textContent="";var tickets=d.tickets||[];
  if(!tickets.length){status.textContent="Todavía no has enviado solicitudes.";return;}
  status.textContent=tickets.length+" solicitud"+(tickets.length===1?"":"es");
  tickets.forEach(function(t){
   var card=document.createElement("article");card.className="support-ticket";
   var top=document.createElement("div");top.className="support-ticket-top";
   var title=document.createElement("h4");title.textContent=t.subject;
   var badge=document.createElement("span");badge.className="support-ticket-status status-"+t.status;badge.textContent=statusLabels[t.status]||"En proceso";
   top.append(title,badge);
   var meta=document.createElement("p");meta.className="support-ticket-meta";meta.textContent=(categoryLabels[t.category]||"Soporte")+" · "+new Date(t.created_at).toLocaleString();
   var message=document.createElement("p");message.className="support-ticket-message";message.textContent=t.message;
   card.append(top,meta,message);
   if(t.staff_reply){var reply=document.createElement("div");reply.className="support-ticket-reply";var label=document.createElement("strong");label.textContent="Respuesta del equipo";var body=document.createElement("p");body.textContent=t.staff_reply;reply.append(label,body);card.append(reply);}
   list.append(card);
  });
 }).catch(function(e){status.textContent=e.message;});
}
$("support-form").addEventListener("submit",function(e){
 e.preventDefault();var button=$("support-submit"),status=$("support-form-status");button.disabled=true;status.textContent="Enviando solicitud...";
 fetch("/api/auth/support/tickets",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({category:$("support-category").value,subject:$("support-subject").value,message:$("support-message").value})}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo enviar la solicitud.");return d;});}).then(function(d){status.textContent=d.message;$("support-form").reset();loadSupportTickets();}).catch(function(err){status.textContent=err.message;}).finally(function(){button.disabled=false;});
});


var activeConversationId=null;
function setNavUnread(ids,count){
 var value=count>99?"99+":count>0?String(count):"";
 ids.forEach(function(id){var node=$(id);if(node){node.textContent=value;node.hidden=!value;}});
}
function loadConversations(){
 var list=$("conversation-list"),status=$("conversation-status");if(!list||!status)return;
 status.textContent="Cargando conversaciones...";
 fetch("/api/auth/messages/conversations",{credentials:"same-origin"}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudieron cargar los mensajes.");return d;});}).then(function(d){
  list.textContent="";var items=d.conversations||[];var unread=items.reduce(function(total,item){return total+Number(item.unread_count||0);},0);setNavUnread(["desktop-message-badge","mobile-message-badge"],unread);
  if(!items.length){status.textContent="Todavía no tienes conversaciones. Escribe el usuario de un fan o creador para iniciar una.";return;}
  status.textContent=items.length+" conversación"+(items.length===1?"":"es");
  items.forEach(function(item){
   var button=document.createElement("button");button.type="button";button.className="conversation-item";button.textContent=(item.display_name||item.other_email||"Usuario")+(item.username?" · @"+item.username:"")+" — "+(item.last_message||"Sin mensajes");
   if(Number(item.unread_count)>0){var badge=document.createElement("span");badge.className="message-unread";badge.textContent=String(item.unread_count);button.appendChild(badge);}
   button.addEventListener("click",function(){var recipientName=item.username||(item.other_email||"").split("@")[0];$("message-username").value=recipientName;openConversation(item.id,item.display_name||item.other_email);});list.appendChild(button);
  });
 }).catch(function(e){status.textContent=e.message;});
}
function openConversation(id,name){
 activeConversationId=id;var status=$("message-thread-status"),thread=$("message-thread");status.textContent="Cargando conversación con "+name+"...";thread.textContent="";
 fetch("/api/auth/messages/"+encodeURIComponent(id),{credentials:"same-origin"}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo abrir la conversación.");return d;});}).then(function(d){
  thread.textContent="";var items=d.messages||[];
  if(!items.length){status.textContent="Aún no hay mensajes.";return;}
  status.textContent="Conversación con "+name;
  items.forEach(function(m){var bubble=document.createElement("article");bubble.className="message-bubble"+(window.__worldfansxUserId===m.sender_id?" own":"");var body=document.createElement("p");body.textContent=m.body;var meta=document.createElement("small");meta.textContent=m.sender_name+" · "+new Date(m.created_at).toLocaleString();bubble.append(body,meta);thread.appendChild(bubble);});
  thread.scrollTop=thread.scrollHeight;loadConversations();loadNotifications();
 }).catch(function(e){status.textContent=e.message;});
}
function loadNotifications(){
 var list=$("notification-list"),status=$("notification-status");if(!list||!status)return;
 fetch("/api/auth/notifications",{credentials:"same-origin"}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudieron cargar las notificaciones.");return d;});}).then(function(d){
  list.textContent="";var items=d.notifications||[],count=Number(d.unreadCount)||0;setNavUnread(["desktop-notification-badge","mobile-notification-badge"],count);
  $("notification-unread-count").textContent=count?"("+count+" sin leer)":"";
  if(!items.length){status.textContent="Todavía no tienes notificaciones.";return;}
  status.textContent=items.length+" notificación"+(items.length===1?"":"es");
  items.forEach(function(item){
   var card=document.createElement("article");card.className="notification-item"+(item.read_at?"":" unread");
   var title=document.createElement("strong");title.textContent=item.title;
   var body=document.createElement("p");body.textContent=item.body;
   var meta=document.createElement("small");meta.textContent=new Date(item.created_at).toLocaleString();
   card.append(title,body,meta);
   if(item.target_url && item.target_url.charAt(0)==="/" && item.target_url.charAt(1)!=="/"){var open=document.createElement("a");open.href=item.target_url;open.className="notification-open";open.textContent="Abrir";card.append(open);}
   if(!item.read_at){var mark=document.createElement("button");mark.type="button";mark.className="notification-mark";mark.textContent="Marcar como leída";mark.addEventListener("click",function(){mark.disabled=true;fetch("/api/auth/notifications/"+encodeURIComponent(item.id)+"/read",{method:"PATCH",credentials:"same-origin"}).then(function(r){if(!r.ok)throw new Error("No se pudo actualizar.");loadNotifications();}).catch(function(e){mark.disabled=false;status.textContent=e.message;});});card.append(mark);}
   list.appendChild(card);
  });
 }).catch(function(e){status.textContent=e.message;});
}
$("direct-message-form").addEventListener("submit",function(e){
 e.preventDefault();var button=$("direct-message-send"),status=$("direct-message-status");button.disabled=true;status.textContent="Enviando...";
 fetch("/api/auth/messages",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:$("message-username").value,body:$("direct-message-body").value})}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo enviar el mensaje.");return d;});}).then(function(d){status.textContent=d.notice;$("direct-message-body").value="";loadConversations();loadNotifications();openConversation(d.conversationId,"tu contacto");}).catch(function(err){status.textContent=err.message;}).finally(function(){button.disabled=false;});
});

fetch("/api/auth/me",{credentials:"same-origin"}).then(function(r){if(!r.ok){window.location.replace("/#iniciar-sesion");throw new Error("No hay una sesión activa.");}return r.json();}).then(function(d){var user=d.user;if(!user){window.location.replace("/#iniciar-sesion");return;}if(user.role==="admin"){window.location.replace("/admin.html");return;}var creator=user.role==="creator";$("account-email").textContent=user.email;if(user.avatar_url)setAvatar(user.avatar_url);$("account-role").textContent=creator?"CREADOR":"FAN";$("account-status").textContent=user.status==="active"?"Activa":user.status;$("welcome-title").innerHTML=creator?"Bienvenido, <em>creador.</em>":"Bienvenido a <em>tu espacio.</em>";$("welcome-description").textContent=creator?"Este es el punto de partida para construir y administrar tu presencia en WORLDFANSX.":"Aquí tienes tu espacio para descubrir creadores y seguir las comunidades que te gustan.";$("panel-title").textContent=creator?"Herramientas para tu comunidad":"Tu experiencia como fan";$("account-message").textContent="Tu cuenta está activa. ¡Qué bueno tenerte aquí!";window.__worldfansxUserId=user.id;renderCards(creator?creatorCards:fanCards);loadConversations();loadNotifications();if(creator){loadCreatorProfile();loadCreatorEarnings();}else loadFavoriteCreators();loadSupportTickets();}).catch(function(e){if(e.message!=="No hay una sesión activa.")$("account-message").textContent="No se pudo cargar tu cuenta. Vuelve a iniciar sesión.";});
$("logout-button").addEventListener("click",function(){fetch("/api/auth/logout",{method:"POST",credentials:"same-origin"}).finally(function(){window.location.assign("/#iniciar-sesion");});});
window.setInterval(function(){if(!document.hidden){loadConversations();loadNotifications();}},45000);
document.addEventListener("visibilitychange",function(){if(!document.hidden){loadConversations();loadNotifications();}});
})();