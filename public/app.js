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
 const password=$("#accountPassword").value;
 const feedback=$("#phoneFeedback");
 if(digits.length<6||digits.length>15){feedback.textContent="Revisa el número. Debe tener entre 6 y 15 dígitos.";return;}
 if(password.length<8){feedback.textContent="La contraseña debe tener al menos 8 caracteres.";return;}
 feedback.textContent="Datos válidos para la vista previa de "+country.textContent+". No se envió SMS, no se guardó la contraseña y todavía no se creó una cuenta.";
 form.reset();
 closeModal();
 showToast("Vista previa abierta. El registro y el inicio de sesión reales aún están en preparación.");
});
