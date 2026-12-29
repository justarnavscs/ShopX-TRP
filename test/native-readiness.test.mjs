import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {nativeDesktop,verifyNativeReadiness} from '../dist/native-readiness.mjs';
const location=new URL('shopx-app://desk/');
const types={html:'text/html',mjs:'text/javascript',js:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',wasm:'application/wasm',webmanifest:'application/manifest+json',txt:'text/plain'};
async function asset(url){
  const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
  const bytes=await readFile(new URL('../dist/'+name,import.meta.url));
  return {status:200,type:'basic',headers:new Headers({'content-type':types[name.split('.').at(-1)]}),arrayBuffer:async()=>bytes};
}
test('installed readiness verifies every offline asset and commits a storage probe',async()=>{
  const seen=[];
  let probed=false;
  await verifyNativeReadiness({location,secure:true,fetchAsset:async url=>{seen.push(url.pathname);return asset(url);},probeStorage:async()=>{probed=true;}});
  const sw=await readFile(new URL('../dist/sw.js',import.meta.url),'utf8');
  const listed=sw.match(/const files=\[([^\]]+)\]/)[1].match(/'\.\/[^']*'/g).map(p=>'/'+p.slice(3,-1));
  assert.deepEqual(seen.sort(),[...listed,'/sw.js'].sort());
  assert.equal(probed,true);
});
test('native readiness fails closed for missing assets, wrong MIME, bad WASM or storage failure',async()=>{
  for(const failure of ['missing','mime','empty','wasm','storage']){
    let probed=false;
    await assert.rejects(verifyNativeReadiness({location,secure:true,fetchAsset:async url=>{
      const response=await asset(url);
      if(url.pathname==='/app.mjs'){
        if(failure==='missing')response.status=404;
        if(failure==='mime')response.headers.set('content-type','text/html');
        if(failure==='empty')response.arrayBuffer=async()=>new Uint8Array();
      }
      if(failure==='wasm'&&url.pathname.endsWith('.wasm'))response.arrayBuffer=async()=>new Uint8Array([1,2,3]);
      return response;
    },probeStorage:async()=>{probed=true;if(failure==='storage')throw new Error('Storage blocked');}}));
    assert.equal(probed,failure==='storage');
  }
});
test('normal web and other desktop origins cannot enter native readiness',async()=>{
  for(const origin of ['https://desk/','shopx-app://other/','shopx-app://desk:99/']){
    const location=new URL(origin);
    assert.equal(nativeDesktop(location),false);
    await assert.rejects(verifyNativeReadiness({location,secure:true,fetchAsset:()=>assert.fail('network'),probeStorage:()=>assert.fail('storage')}));
  }
  await assert.rejects(verifyNativeReadiness({location,secure:false,fetchAsset:()=>assert.fail('network'),probeStorage:()=>assert.fail('storage')}));
});
