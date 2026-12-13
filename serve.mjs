/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {extname} from 'node:path';
const root=new URL('./dist/',import.meta.url);
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.wasm':'application/wasm','.txt':'text/plain; charset=utf-8'};
const assets=new Set((await readdir(root,{withFileTypes:true})).filter(f=>f.isFile()&&Object.hasOwn(types,extname(f.name))).map(f=>'/'+f.name));
export function createDesk() {
  return createServer(async (req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Permissions-Policy','camera=(self), microphone=(), geolocation=()');
    res.setHeader('Cache-Control','no-cache');
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{Allow:'GET, HEAD'});res.end();return;}
    let path=req.url.split('?')[0];
    if(path==='/')path='/index.html';
    if(!assets.has(path)){res.writeHead(404);res.end();return;}
    try {
      const bytes=await readFile(new URL(path.slice(1),root));
      res.writeHead(200,{'Content-Type':types[extname(path)],'Content-Length':bytes.length});
      res.end(req.method==='HEAD'?undefined:bytes);
    } catch {res.writeHead(500);res.end();}
  });
}
if(import.meta.main) {
  const port=Number(process.env.PORT||8000);
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('PORT must be 1 to 65535.');
  createDesk().listen(port,'127.0.0.1',()=>console.log('ShopX TRP: http://127.0.0.1:'+port+'/ (this computer only)'));
}
