const $=s=>document.querySelector(s);
const modal=$("#accessModal"), form=$("#phoneAccessForm");
let accessMode="login";
let currentUser=null;
function showToast(message){const toast=$("#toast");toast.textContent=message;toast.classList.add("show");setTimeout(()=>toast.classList.remove("show"),3500);}
function openModal(mode="login"){accessMode=mode;$("#usernameField").hidden=mode!=="register";$("#accountUsername").required=mode==="register";$("#accountEmail").required=mode==="register";$("#modalTitle").textContent=mode==="register"?"Crear cuenta TIMROYAL":"Iniciar sesión";$("#modalIntro").textContent=mode==="register"?"Crea tu cuenta con nombre de usuario, correo, país, teléfono y contraseña. No se necesita SMS para esta prueba.":"Entra con el país, teléfono y contraseña de tu cuenta.";$("#accessSubmit").textContent=mode==="register"?"Crear cuenta":"Entrar a TIMROYAL";$("#modeSwitch").textContent=mode==="register"?"Ya tengo una cuenta · Iniciar sesión":"¿No tienes cuenta? · Registrarse";$("#accountPassword").setAttribute("autocomplete",mode==="register"?"new-password":"current-password");$("#phoneFeedback").textContent="El número no se verifica por SMS en esta fase. No uses una contraseña que tengas en otros servicios.";modal.classList.remove("hidden");}
function closeModal(){modal.classList.add("hidden");}
$("#loginBtn").addEventListener("click",()=>openModal("login"));
$("#registerBtn").addEventListener("click",()=>openModal("register"));
$("#closeModal").addEventListener("click",closeModal);
$("#modeSwitch").addEventListener("click",()=>openModal(accessMode==="register"?"login":"register"));
modal.addEventListener("click",e=>{if(e.target===modal)closeModal();});
function renderUser(user){
 currentUser=user;
 const actions=$(".head-actions");
 if(user){
  actions.innerHTML='<span class="outline" id="signedInLabel">@'+(user.username||user.phone)+'</span><button class="primary" id="logoutBtn">Cerrar sesión</button>';
  $("#logoutBtn").addEventListener("click",logout);
  const wallet=$(".wallet-panel");if(wallet){const greeting=wallet.querySelector(".wallet-greeting");if(greeting)greeting.textContent="Sesión iniciada: @"+(user.username||user.phone);}
 } else {
  actions.innerHTML='<button class="outline" id="loginBtn">♟ Iniciar Sesión</button><button class="primary" id="registerBtn">♟ Registrarse</button>';
  $("#loginBtn").addEventListener("click",()=>openModal("login"));
  $("#registerBtn").addEventListener("click",()=>openModal("register"));
 }
}
async function logout(){
 const r=await fetch("/api/logout",{method:"POST",credentials:"same-origin"});
 if(r.ok){renderUser(null);showToast("Sesión cerrada.");}
}
form.addEventListener("submit",async e=>{
 e.preventDefault();
 const country=$("#countryCode").selectedOptions[0],digits=$("#phoneNumber").value.trim().replace(/\D/g,""),password=$("#accountPassword").value,username=$("#accountUsername").value.trim(),email=$("#accountEmail").value.trim().toLowerCase(),feedback=$("#phoneFeedback");
 if(digits.length<6||digits.length>15){feedback.textContent="Revisa el número. Debe tener entre 6 y 15 dígitos.";return;}
 if(password.length<8){feedback.textContent="La contraseña debe tener al menos 8 caracteres.";return;}
 if(accessMode==="register"&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)){feedback.textContent="Introduce un correo electrónico válido.";return;}
 if(accessMode==="register"&&!/^[A-Za-z0-9_]{3,20}$/.test(username)){feedback.textContent="El nombre de usuario debe tener entre 3 y 20 caracteres: letras, números o guion bajo.";return;}
 const submit=$("#accessSubmit");submit.disabled=true;submit.textContent="Conectando…";
 try{
  const response=await fetch(accessMode==="register"?"/api/register":"/api/login",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",body:JSON.stringify({countryCode:country.dataset.country,dialCode:country.value,phone:digits,password,username,email})});
  const data=await response.json();
  if(!response.ok){feedback.textContent=data.error||"No se pudo completar el acceso.";return;}
  renderUser(data.user);form.reset();$("#usernameField").hidden=true;$("#accountUsername").required=false;$("#accountEmail").required=false;closeModal();showToast(accessMode==="register"?"Cuenta creada. Ya puedes entrar.":"Sesión iniciada correctamente.");
 }catch{feedback.textContent="No se pudo conectar. Comprueba tu conexión e inténtalo otra vez.";}
 finally{submit.disabled=false;submit.textContent=accessMode==="register"?"Crear cuenta":"Entrar a TIMROYAL";}
});
fetch("/api/me",{credentials:"same-origin"}).then(r=>r.json()).then(data=>{if(data.authenticated)renderUser(data.user);}).catch(()=>{});

const depositModal=$("#depositModal"),depositForm=$("#depositForm");
function money(cents){return "$"+(Number(cents||0)/100).toFixed(2);}
function readReceipt(){const file=$("#depositReceipt")?.files?.[0];if(!file)return Promise.resolve(null);if(file.size>3*1024*1024)return Promise.reject(new Error("El comprobante no puede superar 3 MB."));return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error("No se pudo leer el comprobante."));reader.readAsDataURL(file);});}
async function loadWallet(){
 if(!currentUser)return;
 try{
  const r=await fetch("/api/wallet",{credentials:"same-origin"});if(!r.ok)return;const d=await r.json();
  const strong=$(".wallet-balance strong");if(strong)strong.innerHTML=money(d.wallet.balance_cents)+' <span>USD</span>';
  const note=$(".wallet-balance p");if(note)note.textContent="Las solicitudes se revisan manualmente. El saldo solo cambia cuando el ingreso real se verifica y la solicitud se confirma.";
  const list=$("#walletRequests");if(list)list.innerHTML=(d.requests||[]).map(x=>'<div class="wallet-request"><span>Solicitud #'+x.id+' · '+money(x.amount_cents)+'</span><b>'+({pending:"Pendiente de revisión",approved:"Aprobada",rejected:"Rechazada"}[x.status]||x.status)+'</b></div>').join("");
 }catch{}
}
$("#requestDepositBtn")?.addEventListener("click",()=>{if(!currentUser){openModal("login");showToast("Inicia sesión para solicitar una recarga.");return;}depositModal.classList.remove("hidden");});
$("#closeDeposit")?.addEventListener("click",()=>depositModal.classList.add("hidden"));
depositModal?.addEventListener("click",e=>{if(e.target===depositModal)depositModal.classList.add("hidden");});
depositForm?.addEventListener("submit",async e=>{
 e.preventDefault();if(!currentUser){showToast("Inicia sesión primero.");return;}
 const btn=$("#depositSubmit"),feedback=$("#depositFeedback");btn.disabled=true;btn.textContent="Enviando…";
 try{
  const r=await fetch("/api/deposits",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",body:JSON.stringify({amount:$("#depositAmount").value,bank:$("#depositBank").value,senderName:$("#senderName").value,reference:$("#transferReference").value,receiptData:await readReceipt(),receiptName:$("#depositReceipt").files[0]?.name||""})});
  const d=await r.json();if(!r.ok){feedback.textContent=d.error||"No se pudo enviar.";return;}
  feedback.textContent=d.message;depositForm.reset();await loadWallet();showToast("Solicitud enviada.");
 }catch(err){feedback.textContent=err.message||"No se pudo conectar. Inténtalo de nuevo.";}
 finally{btn.disabled=false;btn.textContent="Enviar solicitud";}
});
const baseRenderUser=renderUser;
renderUser=function(user){baseRenderUser(user);if(user)loadWallet();};
