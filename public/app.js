const $=s=>document.querySelector(s);
let credits=0,plays=0,choice="Rojo",busy=false;
async function api(path,data={}){const r=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",body:JSON.stringify(data)});const d=await r.json();if(!r.ok)throw Error(d.error||"No se pudo completar la operación");return d;}
function render(){ $("#balance").innerHTML=credits.toLocaleString("es-DO")+" <span>créditos</span>";$("#plays").textContent=plays+" partidas"; }
function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2600);}
async function start(){try{const d=await api("/api/session");credits=d.credits;render();}catch(e){toast(e.message);}}
async function play(path,bet,extra,resultEl){if(busy)return;busy=true;resultEl.textContent="Girando…";try{const d=await api(path,{bet,...extra});credits=d.credits;plays=d.plays;render();if(path.includes("slots")){document.querySelectorAll(".reel").forEach((el,i)=>el.textContent=d.reels[i].replaceAll("️⃣",""));resultEl.textContent=d.win?"¡Premio demo! +"+d.win+" créditos":"No hubo premio en esta ronda.";}else{resultEl.textContent="Salió "+d.number+" ("+d.color+"). "+(d.win?"¡Acertaste! +"+d.win+" créditos":"Esta vez no acertaste.");} }catch(e){resultEl.textContent=e.message;}finally{busy=false;}}
$("#spinBtn").addEventListener("click",()=>play("/api/slots",Number($("#slotBet").value),{},$("#slotResult")));
document.querySelectorAll("[data-choice]").forEach(b=>b.addEventListener("click",()=>{choice=b.dataset.choice;document.querySelectorAll("[data-choice]").forEach(x=>x.classList.toggle("selected",x===b));$("#rouletteResult").textContent="Elegiste "+choice+". Pulsa JUGAR AHORA."; }));
$("#rouletteBtn").addEventListener("click",()=>play("/api/roulette",Number($("#rouletteBet").value),{choice},$("#rouletteResult")));
$("#resetBtn").addEventListener("click",async()=>{try{const d=await api("/api/reset");credits=d.credits;plays=0;render();toast("Créditos demo reiniciados.");}catch(e){toast(e.message);}});
const modal=$("#accessModal");function openModal(){modal.classList.remove("hidden");}function closeModal(){modal.classList.add("hidden");}
$("#loginBtn").addEventListener("click",openModal);$("#registerBtn").addEventListener("click",openModal);$("#closeModal").addEventListener("click",closeModal);$("#demoContinue").addEventListener("click",closeModal);modal.addEventListener("click",e=>{if(e.target===modal)closeModal();});
$("#logoutBtn").addEventListener("click",async()=>{try{await api("/api/logout");credits=0;plays=0;render();await start();toast("Sesión demo reiniciada.");}catch(e){toast(e.message);}});
start();