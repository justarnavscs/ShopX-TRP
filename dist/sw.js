/* SPDX-License-Identifier: MIT OR Apache-2.0 */
// Never put company data, queries, exports or third-party responses in this cache.
const scope=new URL('./',self.location.href);
const prefix='shopx-desk:'+scope.pathname+':';
const version='3f112012ccb2e8fb819f1701';
const key=prefix+version;
const files=['./','./app.mjs','./core.mjs','./paper-receipt.mjs','./local.mjs','./domain.mjs','./erp.mjs','./drive.mjs','./khata.mjs','./books.mjs','./books-ui.mjs','./styles.css',
  './branding.mjs','./android-backup.mjs','./counter.mjs','./counter-ui.mjs','./scan-camera.mjs','./scan-decoder.mjs','./zxing-counter.mjs','./zxing-counter-LICENSE.txt',
  './shopx-money.wasm','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./MIT.txt','./Apache-2.0.txt','./native-readiness.mjs'];
const allowed=new Set(files.map(path=>new URL(path,scope).href));
async function install() {
  // A new cache has its own release fingerprint. Never retire the last working
  // version until all required resources have arrived and old tabs have closed.
  const cache=await caches.open(key);
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),45_000);
  try {
    // Consume every response as it arrives. Holding all bodies open until the
    // last fetch starts can stall an upgrade on HTTP/1 connections.
    const entries=await Promise.allSettled([...allowed].map(async url=>{
      const response=await fetch(url,{cache:'reload',redirect:'error',credentials:'omit',signal:abort.signal});
      const type=response.headers.get('content-type')||'';
      if(response.status!==200||response.type!=='basic'||response.headers.get('vary')==='*')throw new Error('Asset unavailable');
      if(url===scope.href){
        if(!type.startsWith('text/html')||!(await response.clone().text()).includes('id="company-picker"'))throw new Error('Wrong app shell');
      } else if(type.startsWith('text/html')||(url.endsWith('.mjs')&&!/(java|ecma)script/.test(type))||
                (url.endsWith('.css')&&!type.startsWith('text/css'))||(url.endsWith('.svg')&&!type.startsWith('image/svg+xml')))throw new Error('Wrong asset type');
      await cache.put(url,response);
    }));
    if(entries.some(result=>result.status==='rejected')){
      await caches.delete(key);
      throw new Error('The offline release is incomplete');
    }
  } finally {clearTimeout(timer);}
}
self.addEventListener('install',e=>e.waitUntil(install()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const name of await caches.keys()){
    if((name.startsWith(prefix)&&name!==key)||(scope.pathname==='/'&&/^shopx-desk-[123]$/.test(name)))await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  if(url.origin!==scope.origin)return;
  const home=e.request.mode==='navigate'&&(url.pathname===scope.pathname||url.pathname===scope.pathname+'index.html');
  const target=home?scope.href:url.href;
  if(!allowed.has(target))return;
  e.respondWith((async()=>{
    const hit=await caches.match(target,{cacheName:key,ignoreVary:true}).catch(()=>null);
    return hit||fetch(e.request);
  })());
});
