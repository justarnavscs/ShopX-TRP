/* SPDX-License-Identifier: MIT OR Apache-2.0 */
'use strict';
const {app,BrowserWindow,protocol,session}=require('electron');
const {readdir,readFile}=require('node:fs/promises');
const {mkdirSync}=require('node:fs');
const {join,extname}=require('node:path');

// Keep package name, profile directory and local origin stable across native upgrades.
app.setName('ShopX TRP Solo');
if(process.platform==='win32')app.setAppUserModelId('me.arnite.shopx.solo');
if(['no-sandbox','disable-setuid-sandbox','disable-web-security'].some(flag=>app.commandLine.hasSwitch(flag))){
  console.error('ShopX Desktop requires its normal sandbox and web security settings.');
  app.exit(1);
}
const profile=join(app.getPath('appData'),'ShopX TRP Solo');
mkdirSync(profile,{recursive:true,mode:0o700});
app.setPath('userData',profile);

const scheme='shopx-app';
const home=scheme+'://desk/';
const folder=join(__dirname,'dist');
const types=Object.freeze({
  '.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.txt':'text/plain; charset=utf-8',
  '.wasm':'application/wasm','.webmanifest':'application/manifest+json'
});
protocol.registerSchemesAsPrivileged([{scheme,privileges:{standard:true,secure:true,supportFetchAPI:true,allowServiceWorkers:true}}]);

function allowed(u){
  try{
    const q=new URL(u);
    return q.protocol===scheme+':'&&q.hostname==='desk'&&!q.port&&!q.username&&!q.password;
  }catch{return false;}
}
let window;
const ready=app.whenReady().then(async()=>{
  const files=new Map((await readdir(folder,{withFileTypes:true}))
    .filter(f=>f.isFile()&&Object.hasOwn(types,extname(f.name)))
    .map(f=>['/'+f.name,{path:join(folder,f.name),type:types[extname(f.name)]}]));
  files.set('/',files.get('/index.html'));
  await protocol.handle(scheme,async request=>{
    if(!allowed(request.url))return new Response(null,{status:404});
    if(request.method!=='GET'&&request.method!=='HEAD')return new Response(null,{status:405});
    const file=files.get(new URL(request.url).pathname);
    if(!file)return new Response(null,{status:404});
    try{
      const bytes=await readFile(file.path);
      return new Response(request.method==='HEAD'?null:bytes,{headers:{
        'Content-Type':file.type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'
      }});
    }catch{return new Response(null,{status:500});}
  });
  session.defaultSession.setPermissionCheckHandler(()=>false);
  session.defaultSession.setPermissionRequestHandler((_contents,_permission,respond)=>respond(false));
  await createWindow();
});
async function createWindow(){
  window=new BrowserWindow({
    width:1280,height:840,minWidth:380,minHeight:560,autoHideMenuBar:true,
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,devTools:false,webviewTag:false}
  });
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',(event,url)=>{if(!allowed(url))event.preventDefault();});
  window.webContents.on('will-redirect',(event,url)=>{if(!allowed(url))event.preventDefault();});
  window.webContents.on('will-attach-webview',event=>event.preventDefault());
  window.once('closed',()=>{window=undefined;});
  await window.loadURL(home);
}
ready.catch(error=>{console.error(error);app.exit(1);});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
app.on('activate',()=>{if(!window)ready.then(()=>{if(!window)return createWindow();}).catch(error=>{console.error(error);app.exit(1);});});
