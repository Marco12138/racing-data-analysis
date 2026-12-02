// Opt-in development preview. Serve one explicitly supplied pack, never a media directory.
import http from "node:http";
import { createReadStream, statSync, writeFileSync } from "node:fs";
import config from "../next.config.ts";
import next from "next";
const [file,rawPort="3158"]=process.argv.slice(2), port=Number(rawPort), host="127.0.0.1";
if(!file?.endsWith(".wheel.json")||!Number.isInteger(port)||port<1024||port>65535)throw Error("Expected local .wheel.json and port");
const bytes=statSync(file).size;
if(bytes>60*1024*1024)throw Error("Pack exceeds preview limit");
process.env.NEXT_TELEMETRY_DISABLED="1";
writeFileSync("tmp/wheel-tsconfig.json",JSON.stringify({extends:"../tsconfig.json",include:["../app/**/*.ts","../app/**/*.tsx","../frontend/**/*.ts","../frontend/**/*.tsx"]}));
const app=next({dev:true,hostname:host,port,webpack:true,conf:{...config,distDir:"tmp/wheel-next",typescript:{tsconfigPath:"tmp/wheel-tsconfig.json"}}});
await app.prepare();
const handler=app.getRequestHandler(), hostPort=host+":"+port;
const server=http.createServer((req,res)=>{
  if(req.headers.host!==hostPort){res.writeHead(403).end();return;}
  if(req.url?.split("?")[0]==="/__wheel_local/study.json"){
    if((req.method!=="GET"&&req.method!=="HEAD") || (req.headers.origin&&req.headers.origin!=="http://"+hostPort) ||
        req.headers["sec-fetch-site"]==="cross-site"){res.writeHead(403).end();return;}
    const size=statSync(file).size;
    if(size>60*1024*1024){res.writeHead(413).end();return;}
    res.writeHead(200,{"Content-Type":"application/json","Content-Length":size,"Cache-Control":"no-store",
      "Cross-Origin-Resource-Policy":"same-origin","X-Content-Type-Options":"nosniff"});
    if(req.method==="HEAD"){res.end();return;}
    const stream=createReadStream(file);stream.on("error",()=>res.destroy());res.on("close",()=>stream.destroy());stream.pipe(res);return;
  }
  handler(req,res);
});
const upgrade=app.getUpgradeHandler();server.on("upgrade",(req,socket,head)=>{
  if(req.headers.host!==hostPort){socket.destroy();return;}upgrade(req,socket,head);
});
server.listen(port,host,()=>console.log("Local review: http://"+hostPort+"/video-coach?wheel=local"));
