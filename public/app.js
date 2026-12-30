const $=s=>document.querySelector(s);
const modal=$("#accessModal");
function openModal(){modal.classList.remove("hidden");}
function closeModal(){modal.classList.add("hidden");}
$("#loginBtn").addEventListener("click",openModal);
$("#registerBtn").addEventListener("click",openModal);
$("#closeModal").addEventListener("click",closeModal);
$("#demoContinue").addEventListener("click",closeModal);
modal.addEventListener("click",e=>{if(e.target===modal)closeModal();});
