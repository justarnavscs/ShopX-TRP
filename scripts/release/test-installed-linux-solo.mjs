/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import assert from 'node:assert/strict';
import {constants,readlinkSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {access,mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {isAbsolute,join} from 'node:path';
import {_electron} from 'playwright';

// Only run on a disposable Linux desktop/VM with package already installed.
// Start the actual release entry point, never use Electron from node_modules.
const [kind,exe,expectedOrigin,version]=process.argv.slice(2);
assert.equal(process.platform,'linux','The Linux gate needs a Linux desktop');
assert.notEqual(process.getuid?.(),0,'Run the application as a non-root desktop user');
if(process.env.SHOPX_HOST_NETNS){
  assert.notEqual(readlinkSync('/proc/self/ns/net'),process.env.SHOPX_HOST_NETNS,'Test must run in a separate network namespace');
  const ip=(...args)=>execFileSync('ip',args,{encoding:'utf8'}).trim();
  const links=ip('-o','link','show').split('\n');
  assert.equal(links.length,1,'Network namespace must contain only loopback');
  assert.match(links[0],/^\d+: lo:/,'Only loopback is permitted');
  assert.equal(ip('-4','route','show','default'),'');
  assert.equal(ip('-6','route','show','default'),'');
  console.log('Cold-start OS network isolation verified as non-root: only loopback, no default routes.');
}
assert.ok(process.env.DISPLAY||process.env.WAYLAND_DISPLAY,'A working desktop session is required');
assert.ok(['deb','appimage'].includes(kind)&&exe&&isAbsolute(exe)&&expectedOrigin&&process.argv.length===6,
  'Usage: node test-installed-linux-solo.mjs deb|appimage /absolute/path/to/launcher shopx-app://desk MAJOR.MINOR.PATCH');
assert.match(version,/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/,'Use the exact stable version');
if(kind==='deb'){
  assert.match(exe,/^\/usr\/bin\/shopx-trp(?:-solo)?$/,'Use the installed desktop launcher');
  const name=exe.slice('/usr/bin/'.length);
  const installed=execFileSync('dpkg-query',['-W','-f','${db:Status-Status}: ${Version}',name],
    {encoding:'utf8'}).trim();
  assert.equal(installed,'installed: '+version,'The installed DEB must match the candidate version');
}
if(kind==='appimage')assert.match(exe,/\.AppImage$/,'Use the direct AppImage entry point, not an extracted directory');
assert.match(expectedOrigin,/^shopx-app:\/\/[a-z][a-z0-9-]*$/,'Use the app’s fixed, non-network origin');
await access(exe,constants.X_OK);
const scratch=await mkdtemp(join(tmpdir(),'shopx-linux-native-fixture-'));
const locations={HOME:join(scratch,'home'),XDG_CONFIG_HOME:join(scratch,'config'),
  XDG_CACHE_HOME:join(scratch,'cache'),XDG_DATA_HOME:join(scratch,'data'),XDG_STATE_HOME:join(scratch,'state')};
await Promise.all(Object.values(locations).map(x=>mkdir(x,{mode:0o700})));
const env={...process.env,...locations};
for(const key of ['APPIMAGE_EXTRACT_AND_RUN','APPIMAGE_EXTRACT','ELECTRON_RUN_AS_NODE','ELECTRON_DISABLE_SANDBOX',
  'SHOPX_PACKAGE_MAIN','SHOPX_DATA','NODE_OPTIONS'])delete env[key];
const pageErrors=[];
const readinessFailures=[];
let app;
async function open() {
  app=await _electron.launch({executablePath:exe,args:[],env,cwd:scratch,chromiumSandbox:true,timeout:20000});
  const page=await app.firstWindow({timeout:15000});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>pageErrors.push(e.message));
  const external=[];
  await page.route(/^https?:\/\//,async route=>{external.push(route.request().url());await route.abort();});
  await page.getByRole('heading',{name:'Working desk',exact:true}).waitFor();
  // If readiness fails, collect bounded diagnostics and attempt the remaining
  // synthetic checkout/restart checks. The original readiness assertion still
  // fails the gate below; diagnostic success can never clear a failed indicator.
  try {
    await page.getByText('Ready offline',{exact:true}).waitFor();
  } catch {
    readinessFailures.push('Ready offline not observed on launch '+(readinessFailures.length+1));
    const probe=await page.evaluate(async()=>{
      const state={secureContext:isSecureContext,protocol:location.protocol,
        label:document.getElementById('offline-status')?.textContent,
        ready:document.getElementById('offline-status')?.dataset.ready,
        hasWorkers:!!navigator.serviceWorker,online:navigator.onLine};
      try {
        const registrations=await Promise.race([navigator.serviceWorker.getRegistrations(),
          new Promise((_,reject)=>setTimeout(()=>reject(new Error('Registration probe timeout')),1500))]);
        state.registrations=registrations.map(r=>({installing:r.installing?.state,
          waiting:r.waiting?.state,active:r.active?.state}));
        state.controller=navigator.serviceWorker.controller?.state??null;
      }catch(e){state.registrationError=String(e);}
      try{state.cacheNames=await Promise.race([caches.keys(),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error('Cache probe timeout')),1500))]);}
      catch(e){state.cacheError=String(e);}
      state.assets=await Promise.all(['./','./sw.js','./app.mjs','./shopx-money.wasm'].map(async path=>{
        try{const r=await fetch(path,{cache:'reload',signal:AbortSignal.timeout(1500)});
          const result={path,status:r.status,type:r.type,contentType:r.headers.get('content-type')};
          await r.body?.cancel();return result;
        }catch(e){return {path,error:String(e)};}
      }));
      // A disposable cache confirms whether this scheme is permitted as a
      // Cache.put request key. Never modify the app's own caches.
      const probeName='shopx-native-qa-disposable';
      try {
        const cache=await caches.open(probeName);
        await cache.put(new URL('./sw.js',location.href).href,new Response('synthetic probe'));
        state.cachePut='accepted';
      }catch(e){state.cachePut=String(e);}
      finally{try{await caches.delete(probeName);}catch{}}
      return state;
    });
    console.log('Native readiness failure diagnostics (synthetic profile): '+JSON.stringify(probe));
  }
  const actual=await page.evaluate(()=>location.protocol+'//'+location.host);
  assert.equal(actual,expectedOrigin,'Must have a fixed application origin, not a localhost server');
  assert.equal(await page.evaluate(()=>typeof require==='undefined'&&typeof process==='undefined'),true,'Node exposed to renderer');
  const runtime=await app.evaluate(({app})=>({version:app.getVersion(),
    switches:['no-sandbox','disable-setuid-sandbox'].filter(k=>app.commandLine.hasSwitch(k))}));
  assert.equal(runtime.version,version,'The desktop process must be the exact release candidate');
  const {switches}=runtime;
  assert.deepEqual(switches,[],'Package disabled the browser sandbox');
  assert.deepEqual(external,[],'The document must not need network resources to start');
  return {page,external};
}
try {
  const first=await open(), page=first.page;
  await page.context().setOffline(true);
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  await page.getByRole('link',{name:'Point of sale',exact:true}).first().click();
  await page.getByRole('button',{name:'Scan items',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Barcode or SKU').fill('870010');
  await dialog.getByRole('button',{name:'Add to bill',exact:true}).click();
  await dialog.getByRole('button',{name:'Add this product',exact:true}).click();
  await dialog.getByLabel('Product name').fill('Native fixture soap');
  await dialog.getByLabel('Unit price').fill('25');
  await dialog.getByLabel('Opening stock').fill('3');
  await dialog.getByRole('button',{name:'Add product',exact:true}).click();
  await dialog.getByRole('heading',{name:'Scan items'}).waitFor();
  await dialog.getByRole('button',{name:'Add to bill',exact:true}).click();
  await dialog.getByRole('button',{name:'Done scanning',exact:true}).click();
  await page.getByRole('button',{name:'Issue receipt',exact:true}).click();
  await dialog.getByRole('heading',{name:/^Receipt SX-/}).waitFor();
  assert.match(await dialog.innerText(),/₹25\.00/);
  assert.deepEqual(first.external,[],'The document sent an unexpected network request');
  await app.close();
  app=undefined;

  const second=await open();
  await second.page.getByRole('link',{name:'Point of sale',exact:true}).first().click();
  await second.page.getByText('870010 · 2 in stock',{exact:true}).waitFor();
  await second.page.getByRole('link',{name:'Overview',exact:true}).click();
  await second.page.getByRole('heading',{name:'Working desk',exact:true}).waitFor();
  await second.page.getByText('SX-00001',{exact:true}).waitFor();
  assert.match(await second.page.locator('#content').innerText(),/SX-00001/);
  assert.deepEqual(second.external,[]);
  const workspace=page=>page.evaluate(async()=> (await import('./local.mjs')).localRequest('./api/workspace'));
  const original=await workspace(second.page);
  assert.equal(original.workspace.products[0].stock,2);
  assert.equal(original.workspace.invoices[0].total,2500);
  const pass='isolated native synthetic recovery';
  const backupPath=join(scratch,'recovery.json');
  // Exercise the installed export UI; only the save-dialog destination is
  // controlled by the harness. Never alter the app's profile or database.
  await app.evaluate(({session},path)=>{
    globalThis.shopxExportResult=new Promise(resolve=>{
      session.defaultSession.once('will-download',(_event,item)=>{
        item.setSavePath(path);
        item.once('done',(_e,state)=>resolve(state));
      });
    });
  },backupPath);
  await second.page.getByRole('link',{name:'Settings',exact:true}).click();
  await second.page.getByRole('button',{name:'Encrypted backup',exact:true}).click();
  const exportDialog=second.page.getByRole('dialog');
  await exportDialog.getByLabel('Backup passphrase').fill(pass);
  await exportDialog.getByLabel('Confirm passphrase').fill(pass);
  await exportDialog.getByRole('button',{name:'Download encrypted backup'}).click();
  assert.equal(await app.evaluate(()=>Promise.race([globalThis.shopxExportResult,
    new Promise(resolve=>setTimeout(()=>resolve('timeout'),15000))])),'completed');
  const sealed=await readFile(backupPath,'utf8');
  const envelope=JSON.parse(sealed);
  assert.equal(envelope.format,'shopx-drive-backup-v1');
  assert.ok(!sealed.includes('Native fixture soap'));
  await app.close();app=undefined;

  // A different HOME and XDG profile directories simulate a clean installation
  // without reusing the source profile or overwriting any existing records.
  const clean=join(scratch,'clean-profile');
  for(const key of Object.keys(locations)){
    env[key]=join(clean,key.toLowerCase());
    await mkdir(env[key],{mode:0o700,recursive:true});
  }
  const third=await open();
  const before=await workspace(third.page);
  assert.equal(before.companies.length,1);
  assert.equal(before.workspace.invoices.length,0);
  await third.page.getByRole('link',{name:'Settings',exact:true}).click();
  await third.page.locator('input[name=backup]').setInputFiles(backupPath);
  await third.page.getByRole('button',{name:'Review backup'}).click();
  const importDialog=third.page.getByRole('dialog');
  await importDialog.getByLabel('Backup passphrase').fill('wrong synthetic recovery');
  await importDialog.getByRole('button',{name:'Review encrypted backup'}).click();
  await importDialog.getByText(/passphrase is incorrect/).waitFor();
  assert.deepEqual(await workspace(third.page),before);
  await importDialog.getByLabel('Backup passphrase').fill(pass);
  await importDialog.getByRole('button',{name:'Review encrypted backup'}).click();
  await importDialog.getByText(/1 product · 1 receipt/).waitFor();
  await importDialog.getByRole('button',{name:'Import this backup'}).click();
  await third.page.getByText('Backup restored as a separate company.').waitFor();
  const restored=await workspace(third.page);
  // Backup JSON canonically represents signed zero as zero. Compare every
  // serialized field (including journal/stock values), with the documented
  // destination revision and member reset only.
  assert.deepEqual(restored.workspace,JSON.parse(JSON.stringify({...original.workspace,rev:0,members:[]})));
  assert.equal(restored.companies.length,2);
  assert.notEqual(restored.company.id,before.company.id);
  assert.deepEqual(third.external,[]);
  await app.close();app=undefined;
  const fourth=await open();
  await fourth.page.locator('#company-picker').click();
  await fourth.page.getByRole('dialog').getByRole('button',{name:original.workspace.store.name+' · restored',exact:true}).click();
  await fourth.page.getByText('SX-00001',{exact:true}).waitFor();
  assert.deepEqual((await workspace(fourth.page)).workspace,restored.workspace);
  assert.deepEqual(fourth.external,[]);
  console.log('Installed encrypted export and clean-profile restore: wrong passphrase rejected; exact records, journal, stock and receipt preserved after restart.');
  assert.deepEqual(pageErrors,[]);
  console.log('Synthetic installed offline checkout/restart assertions passed; readiness misses: '+readinessFailures.length);
  assert.deepEqual(readinessFailures,[],'Native offline readiness is required even if checkout and restart persist');
  console.log(`Native Solo ${kind}: offline checkout (₹25.00), stock (3 → 2) and receipt persist after restart`);
} finally {
  try { await app?.close(); } finally { await rm(scratch,{recursive:true,force:true}); }
}
