import http from "node:http";
import {randomInt,randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const sessions=new Map();
const red=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const symbols=["7️⃣","👑","💎","🍒","🔔"];
const mime={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".svg":"image/svg+xml"};
function json(res,status,data){res.writeHead(status,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(data));}
async function readBody(req){let s="";for await(const c of req){s+=c;if(s.length>4096)throw Error("Solicitud demasiado grande");}return JSON.parse(s||"{}");}
function session(req){const id=(req.headers.cookie||"").match(/tr_session=([a-f0-9-]+)/)?.[1];return id?sessions.get(id):null;}
function createSession(res){const id=randomUUID();const s={credits:1000,createdAt:Date.now(),plays:0};sessions.set(id,s);res.setHeader("set-cookie",`tr_session=${id}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=86400`);return s;}
async function api(req,res,url){
 if(req.method==="GET"&&url==="/api/health")return json(res,200,{ok:true,brand:"TIMROYAL",mode:"demo"});
 if(req.method==="POST"&&url==="/api/session"){const s=createSession(res);return json(res,200,{credits:s.credits,mode:"demo"});}
 if(req.method==="POST"&&url==="/api/logout"){res.setHeader("set-cookie","tr_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");return json(res,200,{ok:true});}
 if(req.method!=="POST")return json(res,405,{error:"Método no permitido"});
 const s=session(req);if(!s)return json(res,401,{error:"Sesión de demostración no encontrada. Recarga la página."});
 let body;try{body=await readBody(req);}catch{return json(res,400,{error:"Solicitud no válida"});}
 if(url==="/api/slots"||url==="/api/roulette"){
  const bet=Number(body.bet??10);if(!Number.isInteger(bet)||bet<1||bet>100||s.credits<bet)return json(res,400,{error:"Apuesta demo no válida o saldo insuficiente."});
  s.credits-=bet;s.plays++;
  if(url==="/api/slots"){
   const reels=Array.from({length:3},()=>symbols[randomInt(symbols.length)]);
   const same=new Set(reels).size;const multiplier=same===1?12:same===2?1.5:0;const win=Math.floor(bet*multiplier);s.credits+=win;
   return json(res,200,{reels,win,credits:s.credits,plays:s.plays});
  }
  const n=randomInt(37),color=n===0?"Verde":red.has(n)?"Rojo":"Negro";
  const hit=body.choice==="Rojo"||body.choice==="Negro"?body.choice===color:body.choice==="Par"||body.choice==="Impar"?n!==0&&(body.choice==="Par"?n%2===0:n%2===1):String(n)===String(body.choice);
  const win=hit?bet*(body.choice==="Rojo"||body.choice==="Negro"?2:body.choice==="Par"||body.choice==="Impar"?2:36):0;s.credits+=win;
  return json(res,200,{number:n,color,win,credits:s.credits,plays:s.plays});
 }
 if(url==="/api/reset"){s.credits=1000;s.plays=0;return json(res,200,{credits:s.credits,plays:0});}
 return json(res,404,{error:"Ruta no encontrada"});
}
http.createServer(async(req,res)=>{
 const url=new URL(req.url,"http://localhost");
 if(url.pathname.startsWith("/api/"))return api(req,res,url.pathname);
 let pathname=decodeURIComponent(url.pathname);if(pathname==="/")pathname="/index.html";
 const file=path.resolve(root,"public", "."+pathname);
 if(!file.startsWith(path.resolve(root,"public")+path.sep))return json(res,403,{error:"Prohibido"});
 try{const data=await readFile(file);res.writeHead(200,{"content-type":mime[path.extname(file)]||"application/octet-stream","x-content-type-options":"nosniff","referrer-policy":"strict-origin-when-cross-origin"});res.end(data);}catch{res.writeHead(404,{"content-type":"text/plain; charset=utf-8"});res.end("No encontrado");}
}).listen(process.env.PORT||3000,"0.0.0.0",()=>console.log("TIMROYAL demo listo en puerto "+(process.env.PORT||3000)));