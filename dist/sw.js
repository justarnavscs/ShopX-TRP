/* SPDX-License-Identifier: MIT OR Apache-2.0 */
const prefix='shopx-desk-';
const key=prefix+'4';
const files=['./','./app.mjs','./core.mjs','./local.mjs','./domain.mjs','./erp.mjs','./drive.mjs','./books.mjs','./books-ui.mjs','./counter.mjs','./scan-camera.mjs','./scan-decoder.mjs','./styles.css',
  './shopx-money.wasm','./manifest.webmanifest','./icon-192.png','./icon-512.png','./MIT.txt','./Apache-2.0.txt'];
const entry=new URL('./',self.location.href).href;
const index=new URL('./index.html',self.location.href).href;
const decoder=new URL('./vendor/zxing-0.21.3.min.js',self.location.href).href;
const allowed=new Set(files.map(path=>new URL(path,self.location.href).href));
self.addEventListener('install',e=>e.waitUntil(caches.open(key).then(cache=>cache.addAll(files))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(
  keys.filter(name=>name.startsWith(prefix)&&name!==key).map(name=>caches.delete(name))
))));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET') return;
  const url=new URL(e.request.url);
  url.hash='';
  const href=url.href;
  if(href===decoder) {
    e.respondWith(caches.open(key).then(async cache=>{
      const cached=await cache.match(e.request);
      if (cached) return cached;
      const response=await fetch(e.request);
      if (response.ok) await cache.put(e.request,response.clone()).catch(()=>{});
      return response;
    }));
    return;
  }
  const shell=e.request.mode==='navigate'&&(href===entry||href===index);
  if(!shell&&!allowed.has(href)) return;
  e.respondWith(fetch(e.request).catch(async ()=>await (await caches.open(key)).match(shell?entry:href)||Response.error()));
});
