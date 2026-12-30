import http from "node:http";
import {readFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const mime={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".svg":"image/svg+xml"};
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,"http://localhost");
 if(url.pathname==="/api/health"){res.writeHead(200,{"content-type":"application/json","cache-control":"no-store"});return res.end(JSON.stringify({ok:true,brand:"TIMROYAL",wagering:"disabled",mode:"prelaunch"}));}
 if(url.pathname.startsWith("/api/")){res.writeHead(503,{"content-type":"application/json","cache-control":"no-store"});return res.end(JSON.stringify({error:"Las cuentas, billeteras, depósitos, retiros y apuestas están deshabilitados durante la preparación legal y técnica."}));}
 let pathname=decodeURIComponent(url.pathname);if(pathname==="/")pathname="/index.html";
 const base=path.resolve(root,"public"),file=path.resolve(base,"."+pathname);
 if(!file.startsWith(base+path.sep)){res.writeHead(403);return res.end("Prohibido");}
 try{const data=await readFile(file);res.writeHead(200,{"content-type":mime[path.extname(file)]||"application/octet-stream","x-content-type-options":"nosniff","referrer-policy":"strict-origin-when-cross-origin"});res.end(data);}catch{res.writeHead(404,{"content-type":"text/plain; charset=utf-8"});res.end("No encontrado");}
});
server.listen(process.env.PORT||3000,"0.0.0.0",()=>console.log("TIMROYAL pre-lanzamiento listo"));
