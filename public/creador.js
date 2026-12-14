(function(){
var params=new URLSearchParams(window.location.search),username=params.get("u"),error=document.getElementById("creator-error"),grid=document.getElementById("public-posts-grid");
function shareProfile(){var status=document.getElementById("creator-share-status"),url=window.location.href,title=document.getElementById("creator-name").textContent+" · WORLDFANSX";if(navigator.share){navigator.share({title:title,url:url}).then(function(){status.textContent="Perfil compartido."}).catch(function(e){if(e.name!=="AbortError")status.textContent="No se pudo compartir el perfil.";});return;}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(url).then(function(){status.textContent="Enlace copiado. ¡Compártelo con tus fans!";}).catch(function(){status.textContent="Copia este enlace desde la barra del navegador: "+url;});return;}status.textContent="Copia este enlace desde la barra del navegador: "+url;}
document.getElementById("creator-share").addEventListener("click",shareProfile);
var favoriteButton=document.getElementById("creator-favorite"),favoriteStatus=document.getElementById("creator-favorite-status"),isFavorite=false,canFavorite=false;
async function syncFavorite(){
  try{
    var me=await fetch("/api/auth/me",{credentials:"same-origin"});
    if(!me.ok){favoriteButton.hidden=false;favoriteButton.textContent="♡ Guardar creador";return;}
    var md=await me.json();
    if(!md.user||md.user.role!=="fan")return;
    canFavorite=true;favoriteButton.hidden=false;
    var r=await fetch("/api/auth/favorites",{credentials:"same-origin"});
    if(!r.ok)throw new Error("No se pudo consultar tu lista.");
    var d=await r.json();isFavorite=(d.favorites||[]).some(function(x){return x.username===username;});
    favoriteButton.textContent=isFavorite?"♥ Guardado":"♡ Guardar creador";
  }catch(e){favoriteStatus.textContent=e.message;}
}
favoriteButton.addEventListener("click",async function(){
  if(!canFavorite){window.location.href="/#iniciar-sesion";return;}
  favoriteButton.disabled=true;
  try{
    var r=await fetch("/api/auth/favorites/"+encodeURIComponent(username),{method:isFavorite?"DELETE":"POST",credentials:"same-origin"});
    var d=await r.json();if(!r.ok)throw new Error(d.error||"No se pudo actualizar favoritos.");
    isFavorite=!isFavorite;favoriteButton.textContent=isFavorite?"♥ Guardado":"♡ Guardar creador";
    favoriteStatus.textContent=isFavorite?"Este creador está en tus favoritos.":"Se quitó de tus favoritos.";
  }catch(e){favoriteStatus.textContent=e.message;}
  finally{favoriteButton.disabled=false;}
});


async function submitReport(target){
 var reason=window.prompt("Motivo del reporte: contenido inapropiado, acoso, suplantación, spam u otro.");
 if(!reason||!reason.trim())return;
 var details=window.prompt("Cuéntanos brevemente qué ocurrió (opcional).")||"";
 var status=document.getElementById("creator-report-status");status.textContent="Enviando reporte...";
 try{
  var r=await fetch("/api/auth/reports",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.assign({},target,{reason:reason.trim(),details:details.trim()}))});
  var d=await r.json();if(!r.ok)throw new Error(d.error||"No se pudo enviar el reporte.");status.textContent=d.message;
 }catch(e){status.textContent=e.message;}
}
async function enableProfileReport(){
 try{var r=await fetch("/api/auth/me",{credentials:"same-origin"});if(!r.ok)return;var d=await r.json();if(d.user&&d.user.role==="fan"){var b=document.getElementById("creator-report");b.hidden=false;b.addEventListener("click",function(){submitReport({username:username});});}}
 catch(e){}
}
function loadPosts(){fetch("/api/posts/public/"+encodeURIComponent(username),{credentials:"same-origin"}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudieron cargar las publicaciones.");return d;});}).then(function(data){grid.textContent="";document.getElementById("creator-post-count").textContent=String(data.posts.length);if(!data.posts.length){var empty=document.createElement("p");empty.className="public-posts-empty";empty.textContent="Este creador todavía no tiene publicaciones públicas.";grid.appendChild(empty);return;}data.posts.forEach(function(post){var card=document.createElement("article");card.className="public-post-card";var media=document.createElement(post.media_type.indexOf("video/")===0?"video":"img");media.className="public-post-media";media.src=post.media_url;media.alt=post.caption||"Publicación";if(media.tagName==="VIDEO"){media.controls=true;media.playsInline=true;}var caption=document.createElement("p");caption.className="public-post-caption";caption.textContent=post.caption||"";
var report=document.createElement("button");report.type="button";report.className="post-report-button";report.textContent="Reportar";
report.addEventListener("click",function(){submitReport({postId:post.id});});
card.append(media,caption,report);grid.appendChild(card);});}).catch(function(e){grid.textContent=e.message;});}
if(!username){error.textContent="Este enlace no contiene un nombre de usuario.";document.getElementById("creator-name").textContent="Perfil no disponible";grid.textContent="";return;}
fetch("/api/auth/public/"+encodeURIComponent(username),{credentials:"same-origin"}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||"No se pudo cargar el perfil.");return d;});}).then(function(data){var p=data.profile;document.title=p.display_name+" · WORLDFANSX";document.getElementById("creator-name").textContent=p.display_name;document.getElementById("creator-username").textContent="@"+p.username;document.getElementById("creator-bio").textContent=p.bio||"Este creador todavía no ha añadido una biografía.";document.getElementById("creator-avatar").textContent=p.display_name.trim().slice(0,2).toUpperCase();if(p.cover_url)document.querySelector(".public-creator-cover").style.backgroundImage="url("+JSON.stringify(p.cover_url)+")";if(p.avatar_url){var a=document.getElementById("creator-avatar");a.textContent="";a.style.backgroundImage="url("+JSON.stringify(p.avatar_url)+")";a.style.backgroundSize="cover";}loadPosts();syncFavorite();enableProfileReport();}).catch(function(e){document.getElementById("creator-name").textContent="Perfil no disponible";error.textContent=e.message;grid.textContent="";});
})();