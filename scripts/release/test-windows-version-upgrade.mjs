/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import assert from 'node:assert/strict';
import {constants} from 'node:fs';
import {access,mkdtemp,readFile,rm,lstat,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {isAbsolute,join,dirname,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {_electron} from 'playwright';

// This must never run on a real shop workstation.
assert.equal(process.platform,'win32');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.SHOPX_DISPOSABLE_WINDOWS_RUNNER,'1');
// A trusted caller supplies exact acquired fixture metadata. Signature trust is checked by the production workflow before this runtime adapter.
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.argv.length,2,'Use SHOPX_QA_PAIR JSON, not positional paths');
const signatureMode=process.env.SHOPX_NATIVE_SIGNATURE_MODE;
if(signatureMode!==undefined){
  assert.equal(signatureMode,'production');
  assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(process.env.GITHUB_REF,'refs/heads/main');
  assert.equal(process.env.GITHUB_ACTOR,'justarnavscs');
}
const childEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/(TOKEN|SECRET|PASSWORD|GITHUB_ENV|GITHUB_OUTPUT|GITHUB_PATH|GITHUB_STEP_SUMMARY|ELECTRON_RUN_AS_NODE|ELECTRON_DISABLE_SANDBOX|NODE_OPTIONS)/i.test(key)));
const exe=resolve(process.env.LOCALAPPDATA,'Programs','ShopX TRP Solo','ShopX-TRP-Solo.exe');
const profilePath=join(process.env.APPDATA,'ShopX TRP Solo');
await assert.rejects(lstat(profilePath),{code:'ENOENT'});
await assert.rejects(lstat(dirname(exe)),{code:'ENOENT'});
const digest=async file=>createHash('sha256').update(await readFile(file)).digest('hex');
function parts(version) {
  assert.match(version,/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/);
  return version.split('.').map(BigInt);
}
function validatePair(pair,expectedSource,expectedVersion) {
  assert.ok(pair && Object.keys(pair).sort().join(',')==='candidate,previous');
  for(const item of [pair.previous,pair.candidate]){
    assert.ok(item && Object.keys(item).sort().join(',')==='file,hash,source,version');
    assert.ok(isAbsolute(item.file) && /\.exe$/i.test(item.file));
    assert.match(item.hash,/^[0-9a-f]{64}$/);
    assert.match(item.source,/^[0-9a-f]{40}$/);
    parts(item.version);
  }
  assert.notEqual(resolve(pair.previous.file).toLowerCase(),resolve(pair.candidate.file).toLowerCase());
  assert.notEqual(pair.previous.hash,pair.candidate.hash);
  assert.notEqual(pair.previous.source,pair.candidate.source);
  assert.equal(pair.candidate.source,expectedSource,'Stale candidate source');
  assert.equal(pair.candidate.version,expectedVersion,'Stale candidate version');
  const a=parts(pair.previous.version),b=parts(pair.candidate.version);
  const i=a.findIndex((n,index)=>n!==b[index]);
  assert.ok(i>=0 && a[i]<b[i],'Candidate version must strictly increase');
}
const pair=JSON.parse(process.env.SHOPX_QA_PAIR);
const expectedSource=process.env.SHOPX_FINAL_SHA;
const expectedVersion=process.env.SHOPX_FINAL_VERSION;
validatePair(pair,expectedSource,expectedVersion);
const clone=()=>structuredClone(pair);
for(const change of [
 p=>{p.candidate.version=p.previous.version;},
 p=>{p.previous.version='999999999.0.0';},
 p=>{p.candidate.source=p.previous.source;},
 p=>{p.candidate.hash=p.previous.hash;},
 p=>{p.candidate.file=p.previous.file;},
 p=>{p.candidate.hash='invalid';},
 p=>{p.previous.version='0.01.0';}
]){
  const invalid=clone(); change(invalid);
  assert.throws(()=>validatePair(invalid,expectedSource,expectedVersion));
}
assert.throws(()=>validatePair(pair,'0'.repeat(40),expectedVersion));
assert.throws(()=>validatePair(pair,expectedSource,'999999999.0.0'));
console.log('PASS QA pair metadata negatives: stale source/version, non-increasing versions, duplicate paths/digests and malformed metadata rejected.');
const {previous,candidate}=pair;
const {version,source:finalSource}=candidate;
const {version:priorVersion,source:priorSource}=previous;
async function verifyBytes(item){
  // Never follow symlinks or special files; inputs are confined to the
  // disposable hosted runner temporary directory, not a user's PC.
  const path=resolve(item.file);
  assert.ok(path.toLowerCase().startsWith(resolve(process.env.RUNNER_TEMP).toLowerCase()+'\\'));
  const actual=await realpath(path);
  assert.equal(actual.toLowerCase(),path.toLowerCase(),'Installer resolved through a junction or alias');
  const stat=await lstat(path);
  assert.ok(stat.isFile()&&!stat.isSymbolicLink());
  assert.equal(await digest(path),item.hash,'Exact installer digest mismatch');
}
await verifyBytes(previous);await verifyBytes(candidate);
await assert.rejects(verifyBytes({...candidate,hash:(candidate.hash[0]==='0'?'1':'0')+candidate.hash.slice(1)}),/digest mismatch/);
console.log('PASS modified expected digest rejected before installation.');
async function assertSource(expected){
  assert.equal((await readFile(join(dirname(exe),'build-info.txt'),'utf8')).split(/\r?\n/)[0],'source='+expected);
}
function install(item){
  const result=spawnSync(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop'; $p=Start-Process -FilePath $env:SHOPX_QA_INSTALL_EXE -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/CURRENTUSER' -Wait -PassThru; exit $p.ExitCode"],
    {env:{...childEnv,SHOPX_QA_INSTALL_EXE:item.file},encoding:'utf8',timeout:120000});
  assert.equal(result.error,undefined);assert.equal(result.status,0,result.stderr);
}
const expectedOrigin='shopx-app://desk';
install(previous);
await verifyBytes(previous);
await access(exe,constants.F_OK);
const scratch=await mkdtemp(join(tmpdir(),'shopx-windows-native-fixture-'));
const env={...childEnv};
for(const key of ['ELECTRON_RUN_AS_NODE','ELECTRON_DISABLE_SANDBOX','NODE_OPTIONS'])delete env[key];
const pageErrors=[];
const readinessFailures=[];
let app;
async function open(expectedVersion=version) {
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
    if(expectedVersion===version) readinessFailures.push('Ready offline not observed on launch '+(readinessFailures.length+1));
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
    switches:['no-sandbox','disable-setuid-sandbox','disable-web-security'].filter(k=>app.commandLine.hasSwitch(k))}));
  assert.equal(runtime.version,expectedVersion,'The desktop process must be the exact release candidate');
  const {switches}=runtime;
  assert.deepEqual(switches,[],'Package disabled the browser sandbox');
  assert.deepEqual(external,[],'The document must not need network resources to start');
  return {page,external};
}
try {
  await assertSource(priorSource);
  const first=await open(priorVersion), page=first.page;
  const profile=await app.evaluate(({app})=>app.getPath('userData'));
  assert.equal(resolve(profile).toLowerCase(),resolve(profilePath).toLowerCase());
  const initial=await page.evaluate(async()=> (await import('./local.mjs')).localRequest('./api/workspace'));
  assert.equal(initial.companies.length,1);
  assert.equal(initial.workspace.invoices.length,0);
  assert.equal(initial.workspace.products.length,0);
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
  const workspace=page=>page.evaluate(async()=> (await import('./local.mjs')).localRequest('./api/workspace'));
  const legacy=await workspace(page);
  assert.equal(legacy.workspace.products[0].stock,2);assert.equal(legacy.workspace.invoices[0].total,2500);
  await app.close();
  app=undefined;

  assert.equal(await digest(candidate.file),candidate.hash);
  install(candidate);
  await assertSource(finalSource);
  const second=await open();
  await second.page.getByRole('link',{name:'Point of sale',exact:true}).first().click();
  await second.page.getByText('870010 · 2 in stock',{exact:true}).waitFor();
  await second.page.getByRole('link',{name:'Overview',exact:true}).click();
  await second.page.getByRole('heading',{name:'Working desk',exact:true}).waitFor();
  await second.page.getByText('SX-00001',{exact:true}).waitFor();
  assert.match(await second.page.locator('#content').innerText(),/SX-00001/);
  assert.deepEqual(second.external,[]);
  assert.deepEqual(await workspace(second.page),legacy,'Original stored accounting and inventory records changed after upgrade');
  console.log(`PASS distinct Windows predecessor upgrade ${priorVersion} -> ${version}; old receipt, stock and journal preserved.`);
  console.log('Predecessor SHA256 '+previous.hash+'; candidate SHA256 '+candidate.hash);
  await second.page.context().setOffline(true);
  assert.equal(await second.page.evaluate(()=>navigator.onLine),false);
  await second.page.getByRole('link',{name:'Point of sale',exact:true}).first().click();
  await second.page.getByRole('button',{name:'Scan items',exact:true}).click();
  const secondDialog=second.page.getByRole('dialog');
  await secondDialog.getByLabel('Barcode or SKU').fill('870010');
  await secondDialog.getByRole('button',{name:'Add to bill',exact:true}).click();
  await secondDialog.getByRole('button',{name:'Done scanning',exact:true}).click();
  await second.page.getByRole('button',{name:'Issue receipt',exact:true}).click();
  await secondDialog.getByRole('heading',{name:/^Receipt SX-/}).waitFor();
  assert.match(await secondDialog.innerText(),/₹25\.00/);
  await app.close();app=undefined;
  const reopened=await open();
  const original=await workspace(reopened.page);
  assert.equal(original.workspace.products[0].stock,1);
  assert.equal(original.workspace.invoices.length,2);
  assert.deepEqual(original.workspace.invoices.find(row=>row.id===legacy.workspace.invoices[0].id),legacy.workspace.invoices[0]);
  for(const entry of legacy.workspace.journal) assert.ok(original.workspace.journal.some(row=>JSON.stringify(row)===JSON.stringify(entry)));
  console.log('PASS fresh post-upgrade sale, historical receipt and journals intact, stock decremented once and restart preserved.');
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
  await reopened.page.getByRole('link',{name:'Settings',exact:true}).click();
  await reopened.page.getByRole('button',{name:'Encrypted backup',exact:true}).click();
  const exportDialog=reopened.page.getByRole('dialog');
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

  // Use the actual installed Windows profile; restore only into a separate company.
  // A separate Windows user / clean-device qualification remains a distinct gate.
  const third=await open();
  const before=await workspace(third.page);
  assert.equal(before.companies.length,1);
  assert.equal(before.workspace.invoices.length,2);
  assert.deepEqual(before,original);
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
  await importDialog.getByText(/1 product · 2 receipts/).waitFor();
  await importDialog.getByRole('button',{name:'Import this backup'}).click();
  await third.page.getByText('Backup restored as a separate company.').waitFor();
  const restored=await workspace(third.page);
  // Backup JSON canonically represents signed zero as zero. Compare every
  // serialized field (including journal/stock values), with the documented
  // destination revision and member reset only.
  // Historical moves lacked productId; restore resolves their unique SKU to the stable product identity.
  const normalized=original.workspace.stockLog.map(move=>{
    if(move.productId)return move;
    assert.equal(move.sku,original.workspace.products[0].sku);
    return {...move,productId:original.workspace.products[0].id};
  });
  assert.deepEqual(restored.workspace,JSON.parse(JSON.stringify({...original.workspace,stockLog:normalized,rev:0,members:[]})));
  assert.equal(restored.companies.length,2);
  assert.notEqual(restored.company.id,before.company.id);
  assert.deepEqual(reopened.external,[]);
  assert.deepEqual(third.external,[]);
  await app.close();app=undefined;
  const fourth=await open();
  await fourth.page.locator('#company-picker').click();
  await fourth.page.getByRole('dialog').getByRole('button',{name:original.workspace.store.name+' · restored',exact:true}).click();
  // Both companies contain receipt SX-00001. Wait for the exact asynchronous
  // company switch, not a receipt label that is already visible in the source.
  await fourth.page.waitForFunction(async id=>
    (await (await import('./local.mjs')).localRequest('./api/workspace')).company.id===id,restored.company.id);
  await fourth.page.getByText('SX-00001',{exact:true}).waitFor();
  const afterRestart=await workspace(fourth.page);
  assert.equal(afterRestart.company.id,restored.company.id);
  assert.deepEqual(afterRestart.workspace,restored.workspace);
  await fourth.page.getByRole('dialog').waitFor({state:'hidden'});
  await fourth.page.locator('#company-picker').click();
  await fourth.page.getByRole('dialog').getByRole('button',{name:before.companies.find(c=>c.id===before.company.id).name,exact:true}).click();
  await fourth.page.waitForFunction(async id=>
    (await (await import('./local.mjs')).localRequest('./api/workspace')).company.id===id,before.company.id);
  assert.deepEqual((await workspace(fourth.page)).workspace,original.workspace);
  assert.deepEqual(fourth.external,[]);
  console.log('Installed encrypted export and separate-company restore: wrong passphrase rejected; exact records, journal, stock and receipt preserved after restart.');
  assert.deepEqual(pageErrors,[]);
  console.log('Synthetic installed offline checkout/restart assertions passed; readiness misses: '+readinessFailures.length);
  assert.deepEqual(readinessFailures,[],'Native offline readiness is required even if checkout and restart persist');
  await verifyBytes(previous);await verifyBytes(candidate);
  console.log('PASS exact predecessor/candidate installer bytes unchanged through recovery and restart.');
  console.log(`Native Solo Windows: offline checkout (₹25.00), stock (3 → 2 → 1) and receipt persist after restart`);
} finally {
  try { await app?.close(); } finally { await rm(scratch,{recursive:true,force:true}); }
}
