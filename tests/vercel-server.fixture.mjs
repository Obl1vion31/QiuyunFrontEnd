/** 将真实 Vercel 输出接入本机隔离测试；端口与数据库由 auth.fixture 提供。 */
import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const runtime=resolve('.vercel/output/functions/_render.func');
const config=JSON.parse(await readFile(resolve(runtime,'.vc-config.json'),'utf8'));
const {default:handler}=await import(pathToFileURL(resolve(runtime,config.handler)).href);
const assets=resolve('.vercel/output/static');
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.ico':'image/x-icon'};
http.createServer(async(req,res)=>{
 try{
  const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname),file=resolve(assets,'.'+(path==='/'?'/index.html':path));
  if(file.startsWith(assets+sep)){
   const info=await stat(file).catch(()=>null);
   if(info?.isFile()){res.setHeader('Content-Type',types[extname(file)]??'application/octet-stream');res.setHeader('Cache-Control','no-store');if(req.method==='HEAD')res.end();else createReadStream(file).pipe(res);return;}
  }
  req.headers['x-forwarded-host']=req.headers.host;req.headers['x-forwarded-proto']='http';
  await handler(req,res);
 }catch(error){console.error(error);if(!res.headersSent)res.writeHead(500);res.end('isolated fixture error');}
}).listen(Number(process.env.PORT),process.env.HOST??'127.0.0.1');
