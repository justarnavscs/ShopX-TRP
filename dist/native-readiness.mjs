/* SPDX-License-Identifier: MIT OR Apache-2.0 */
// Electron serves these files from its installed package, independently of the
// HTTP service-worker cache. Never accept another origin as a native package.
const home='shopx-app://desk/';
const assets=['./','./app.mjs','./core.mjs','./paper-receipt.mjs','./local.mjs','./domain.mjs','./erp.mjs','./drive.mjs','./khata.mjs','./books.mjs','./books-ui.mjs','./styles.css',
  './branding.mjs','./android-backup.mjs','./counter.mjs','./counter-ui.mjs','./scan-camera.mjs','./scan-decoder.mjs','./zxing-counter.mjs','./zxing-counter-LICENSE.txt',
  './shopx-money.wasm','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./MIT.txt','./Apache-2.0.txt','./native-readiness.mjs','./sw.js'];
const mime={
  mjs:/^(text|application)\/(java|ecma)script(?:;|$)/i,
  js:/^(text|application)\/(java|ecma)script(?:;|$)/i,
  css:/^text\/css(?:;|$)/i,svg:/^image\/svg\+xml(?:;|$)/i,png:/^image\/png(?:;|$)/i,
  wasm:/^application\/wasm(?:;|$)/i,webmanifest:/^application\/manifest\+json(?:;|$)/i,txt:/^text\/plain(?:;|$)/i
};
export function nativeDesktop(location){
  return location.protocol==='shopx-app:'&&location.hostname==='desk'&&!location.port&&!location.username&&!location.password;
}
export async function verifyNativeReadiness({location,secure,fetchAsset,probeStorage}){
  if(!nativeDesktop(location)||!secure)throw new Error('Native package origin unavailable.');
  const signal=AbortSignal.timeout(30_000);
  const checks=await Promise.allSettled(assets.map(async path=>{
    const url=new URL(path,home);
    const response=await fetchAsset(url,{cache:'no-store',credentials:'omit',redirect:'error',signal});
    const type=response.headers.get('content-type')||'';
    const expected=path==='./'?/^text\/html(?:;|$)/i:mime[path.split('.').at(-1)];
    if(response.status!==200||response.type!=='basic'||!expected.test(type))throw new Error('Missing or invalid bundled asset: '+path);
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(!bytes.length)throw new Error('Empty bundled asset: '+path);
    if(path==='./'&&!new TextDecoder().decode(bytes).includes('id="company-picker"'))throw new Error('Invalid bundled app shell.');
    if(path.endsWith('.wasm')&&!WebAssembly.validate(bytes))throw new Error('Invalid bundled accounting engine.');
  }));
  if(checks.some(check=>check.status==='rejected'))throw new Error('Installed app assets could not be verified.');
  await probeStorage();
}
