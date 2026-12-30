const $=s=>document.querySelector(s);
const modal=$("#accessModal");
function openModal(){modal.classList.remove("hidden");}
function closeModal(){modal.classList.add("hidden");}
$("#loginBtn").addEventListener("click",openModal);
$("#registerBtn").addEventListener("click",openModal);
$("#closeModal").addEventListener("click",closeModal);
modal.addEventListener("click",e=>{if(e.target===modal)closeModal();});
const form=$("#phoneAccessForm");
form.addEventListener("submit",e=>{
 e.preventDefault();
 const country=$("#countryCode").selectedOptions[0];
 const raw=$("#phoneNumber").value.trim();
 const digits=raw.replace(/\\D/g,"");
 const feedback=$("#phoneFeedback");
 if(digits.length<6||digits.length>15){feedback.textContent="Revisa el número. Debe tener entre 6 y 15 dígitos.";return;}
 feedback.textContent="País seleccionado: "+country.textContent+". Número capturado para configurar el acceso. El envío del código SMS aún no está conectado.";
});
