const $=s=>document.querySelector(s);
const modal=$("#accessModal");
function openModal(){modal.classList.remove("hidden");}
function closeModal(){modal.classList.add("hidden");}
function showToast(message){const toast=$("#toast");toast.textContent=message;toast.classList.add("show");setTimeout(()=>toast.classList.remove("show"),3500);}
$("#loginBtn").addEventListener("click",openModal);
$("#registerBtn").addEventListener("click",openModal);
$("#closeModal").addEventListener("click",closeModal);
modal.addEventListener("click",e=>{if(e.target===modal)closeModal();});
const form=$("#phoneAccessForm");
form.addEventListener("submit",e=>{
 e.preventDefault();
 const country=$("#countryCode").selectedOptions[0];
 const digits=$("#phoneNumber").value.trim().replace(/\D/g,"");
 const feedback=$("#phoneFeedback");
 if(digits.length<6||digits.length>15){feedback.textContent="Revisa el número. Debe tener entre 6 y 15 dígitos.";return;}
 feedback.textContent="Acceso de vista previa habilitado para "+country.textContent+". No se envió SMS ni se creó una cuenta verificada.";
 closeModal();
 showToast("Entraste al modo de vista previa de TIMROYAL. Las cuentas y apuestas siguen desactivadas.");
});
