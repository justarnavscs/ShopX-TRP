/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import assert from 'node:assert/strict';
import {test,before,after} from 'node:test';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {createDesk} from '../../serve.mjs';
import {chromium,webkit,firefox} from 'playwright';

const engine=process.env.BROWSER||'chromium';
const type={chromium,webkit,firefox}[engine];
const server=createDesk();
let origin;
before(async()=>{
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  origin='http://127.0.0.1:'+server.address().port+'/';
});
after(()=>server.close());
const launch=()=>type.launch({executablePath:process.env.BROWSER_PATH||undefined,headless:true});
const fit=async page=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
for(const width of [390,1366])test(engine+' '+width+': offline checkout, receipt rolls, stock and encrypted restore',async t=>{
 const browser=await launch();
 t.after(()=>browser.close());
 const mobile=width<760;
 const page=await browser.newPage({viewport:{width,height:844},isMobile:mobile&&engine!=='firefox',hasTouch:mobile});
 page.setDefaultTimeout(18000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.print=()=>{window.__shopxPrintWidth=document.body.dataset.shopxRoll;window.__shopxPrintPaper=document.body.dataset.shopxPaper;};});
 await page.goto(origin);
 await page.getByText('Ready offline',{exact:true}).waitFor();
 await fit(page);
 if(mobile){
   await page.locator('#menu').click();
   assert.equal(await page.locator('#close-menu').evaluate(e=>e===document.activeElement),true);
   await page.keyboard.press('Escape');
   assert.equal(await page.locator('#menu').getAttribute('aria-expanded'),'false');
 }
 await page.context().setOffline(true);
 await page.goto(origin+'index.html?source=installed#pos');
 await page.getByRole('button',{name:'Scan items',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Barcode or SKU').fill('001234');
 await dialog.getByRole('button',{name:'Add to bill',exact:true}).click();
 await dialog.getByRole('button',{name:'Add this product',exact:true}).click();
 await dialog.getByLabel('Product name').fill('Test Soap');
 assert.equal(await dialog.getByLabel('Barcode',{exact:false}).inputValue(),'001234');
 await dialog.getByLabel('Category').fill('Personal care');
 await dialog.getByLabel('Unit price').fill('25');
 await dialog.getByLabel('Opening stock').fill('3');
 await dialog.getByLabel('Product photo').setInputFiles(resolve('dist/icon-192.png'));
 await dialog.getByRole('button',{name:'Add product',exact:true}).click();
 await dialog.getByRole('heading',{name:'Scan items'}).waitFor();
 await dialog.getByRole('button',{name:'Add to bill',exact:true}).click();
 await dialog.getByRole('button',{name:'Add one Test Soap',exact:true}).click();
 assert.match(await dialog.locator('[data-scan-total]').textContent(),/2 units.*₹50\.00/);
 await dialog.getByRole('button',{name:'Done scanning',exact:true}).click();
 await page.getByRole('button',{name:'Personal care',exact:true}).click();
 const thumb=page.locator('.counter-photo');
 assert.match(await thumb.getAttribute('src'),/^data:image\/jpeg;base64,/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 if(mobile){
   const checkout=page.locator('form[data-form=bill]');
   await checkout.getByLabel('Payment method').selectOption('Split');
   await checkout.getByLabel('Cash (₹)').fill('12.34');
   await checkout.getByLabel('Card (₹)').fill('37.65');
   assert.match(await checkout.locator('[data-split-summary]').textContent(),/Remaining ₹0[.]01/);
   await checkout.getByRole('button',{name:'Issue receipt',exact:true}).click();
   await checkout.getByText(/Split payments must equal/).waitFor();
   await checkout.getByLabel('Bank transfer (₹)').fill('0.01');
   await fit(page);
 }
 await page.getByRole('button',{name:'Issue receipt',exact:true}).click();
 if(mobile)await dialog.getByRole('cell',{name:'Bank transfer',exact:true}).waitFor();
 await dialog.getByRole('button',{name:'Print 58 mm',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.__shopxPrintWidth),'58');
 await page.emulateMedia({media:'print'});
 assert.equal(await dialog.locator('.counter-roll').isVisible(),true);
 await page.emulateMedia({media:'screen'});
 await dialog.getByRole('button',{name:'Print 80 mm',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.__shopxPrintWidth),'80');
 for(const paper of ['A4','A5']){
   await dialog.getByRole('button',{name:'Print '+paper,exact:true}).click();
   assert.equal(await page.evaluate(()=>window.__shopxPrintPaper),paper.toLowerCase());
   assert.equal(await page.evaluate(()=>window.__shopxPrintWidth),undefined);
   await page.emulateMedia({media:'print'});
   assert.equal(await dialog.locator('.paper-receipt').isVisible(),true);
   assert.equal(await dialog.locator('.counter-roll').isVisible(),false);
   assert.match(await dialog.locator('.paper-receipt').innerText(),/Test Soap[\s\S]*₹50\.00/);
    if (engine==='chromium' && !mobile) {
      const pdf=await page.pdf({preferCSSPageSize:true});
      const box=pdf.toString('latin1').match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/);
      const [w,h]=paper==='A4'?[595,842]:[420,595];
      assert.ok(box&&Math.abs(Number(box[1])-w)<2&&Math.abs(Number(box[2])-h)<2,'Wrong PDF paper size for '+paper);
    }
   await page.emulateMedia({media:'screen'});
 }
 await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 assert.equal(await page.evaluate(()=>document.body.dataset.shopxPaper),undefined);
 assert.deepEqual(errors,[]);
 await page.reload();
 await page.getByText('001234 · 1 in stock',{exact:true}).waitFor();
 await fit(page);
 await page.evaluate(()=>location.hash='settings');
 await page.getByRole('button',{name:'Encrypted backup',exact:true}).click();
 const pass='synthetic local secret';
 await dialog.getByLabel('Backup passphrase').fill(pass);
 await dialog.getByLabel('Confirm passphrase').fill(pass);
 const download=page.waitForEvent('download');
 await dialog.getByRole('button',{name:'Download encrypted backup'}).click();
 const file=await download;
 await page.locator('input[name=backup]').setInputFiles(await file.path());
 await page.getByRole('button',{name:'Review backup'}).click();
 await dialog.getByLabel('Backup passphrase').fill('wrong synthetic secret');
 await dialog.getByRole('button',{name:'Review encrypted backup'}).click();
 await dialog.getByText(/passphrase is incorrect/).waitFor();
 await dialog.getByLabel('Backup passphrase').fill(pass);
 await dialog.getByRole('button',{name:'Review encrypted backup'}).click();
 await dialog.getByText(/1 product · 1 receipt/).waitFor();
 await dialog.getByRole('button',{name:'Import this backup'}).click();
 await page.getByText('Backup restored as a separate company.').waitFor();
 if(mobile)await page.locator('#menu').click();
 await page.locator('#company-picker').click();
 assert.equal(await dialog.locator('[data-action="company-switch"]').count(),2);
 assert.deepEqual(errors,[]);
});
test(engine+': blocked browser storage can be retried without a fake store',async t=>{
 const browser=await launch();
 t.after(()=>browser.close());
 const page=await (await browser.newContext()).newPage();
 page.setDefaultTimeout(7000);
 await page.addInitScript(()=>{
   const db=window.indexedDB;
   Object.defineProperty(window,'indexedDB',{configurable:true,get(){throw new DOMException('Denied','SecurityError');}});
   window.allowStorage=()=>Object.defineProperty(window,'indexedDB',{value:db,configurable:true});
 });
 await page.goto(origin);
 await page.getByRole('alert').filter({hasText:'blocked local storage'}).waitFor();
 assert.equal(await page.locator('#quick-sale').isVisible(),false);
 await page.evaluate(()=>window.allowStorage());
 await page.getByRole('button',{name:'Try again'}).click();
 await page.locator('#quick-sale').waitFor();
});
test('Chromium: incomplete releases are rejected; valid releases download on reconnect and wait', {skip:engine!=='chromium'},async t=>{
 const {readFile}=await import('node:fs/promises');
 const {createServer}=await import('node:http');
 const script=await readFile(new URL('../../dist/sw.js',import.meta.url),'utf8');
 const serve=server.listeners('request')[0];
 let stage='first';
 const activated=Promise.withResolvers();
 const host=createServer((req,res)=>{
   if(req.url==='/activation-test'){activated.resolve();res.writeHead(204);res.end();return;}
   if(req.url==='/sw.js'){
     res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});
     const probe=stage==='next'?"\nself.addEventListener('activate',e=>e.waitUntil(fetch('/activation-test')));":"";
     res.end(script.replace(/const version='[^']+';/,"const version='"+stage+"';")+probe);
   }else if(stage==='incomplete'&&req.url==='/core.mjs'){
     res.writeHead(200,{'Content-Type':'text/html'});
     res.end('<html>Unrelated sign in</html>');
   }else serve(req,res);
 });
 host.listen(0,'127.0.0.1');
 await once(host,'listening');
 const url='http://127.0.0.1:'+host.address().port+'/';
 const browser=await launch();t.after(async()=>{await browser.close();host.close();});
 const page=await (await browser.newContext()).newPage();
 page.setDefaultTimeout(18000);
 await page.goto(url);
 await page.getByText('Ready offline').waitFor();
 await page.evaluate(async()=>{await caches.open('another-app');});
 async function update(){
   return page.evaluate(async()=>{
     const reg=await navigator.serviceWorker.ready;
     return new Promise((resolve,reject)=>{
       const timer=setTimeout(()=>reject(new Error('Worker transition timed out')),7000);
       reg.addEventListener('updatefound',()=>{
         const worker=reg.installing;
         worker.addEventListener('statechange',()=>{
           if(['installed','redundant'].includes(worker.state)){clearTimeout(timer);resolve(worker.state);}
         });
       },{once:true});
       reg.update().catch(reject);
     });
   });
 }
 stage='incomplete';
 assert.equal(await update(),'redundant');
 await page.context().setOffline(true);
 await page.reload();
 await page.locator('#quick-sale').waitFor();
 const offlineKeys=await page.evaluate(async()=>{
   // Navigation can trigger one more browser-level install attempt. It must
   // retire its staging cache after failure, while the earlier version works.
   const until=performance.now()+5000;
   for(;;){
     const keys=(await caches.keys()).sort();
     if(!keys.includes('shopx-desk:/:incomplete')||performance.now()>=until)return keys;
     await new Promise(resolve=>setTimeout(resolve,50));
   }
 });
 assert.deepEqual(offlineKeys,['another-app','shopx-desk:/:first']);
 stage='next';
 await page.evaluate(()=>{window.shopxOpenShiftMarker='unchanged';});
 await page.context().setOffline(false);
 await page.getByText(/Update ready/).waitFor();
 assert.equal(await page.evaluate(()=>window.shopxOpenShiftMarker),'unchanged','an online update must not reload this window');
 await page.locator('#quick-sale').waitFor();
 const next=await page.context().newPage();next.setDefaultTimeout(7000);
 await page.close();
 // Wait until the last controlled tab has actually been released before
 // navigating again; immediately opening a client can keep the old worker alive.
 const timeout=setTimeout(()=>activated.reject(new Error('New release did not activate')),10000);
 try {await activated.promise;} finally {clearTimeout(timeout);}
 await next.goto(url);
 await next.getByText('Ready offline').waitFor();
 await next.waitForFunction(async()=>!(await caches.keys()).includes('shopx-desk:/:first'));
 assert.deepEqual(await next.evaluate(async()=>[...(await caches.keys())].sort()),['another-app','shopx-desk:/:next']);
});


test(engine+' mobile: app name and vector icon are local preferences, separate from the receipt profile',async t=>{
 const browser=await launch();
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 page.setDefaultTimeout(18000);
 await page.goto(origin+'#settings');
 await page.getByText('Ready offline',{exact:true}).waitFor();
 const name=page.getByLabel('App display name');
 const icon=page.getByLabel('App icon',{exact:true});
 const store=page.getByLabel('Store name',{exact:true});
 const storeName=await store.inputValue();
 const defaultPath=await page.locator('#brand-symbol path').getAttribute('d');
 const label='Ranchi & Co. <Counter>';
 await name.fill(label);
 await icon.selectOption('basket');
 await page.getByRole('button',{name:'Save app branding'}).click();
 assert.equal(await page.title(),'Settings · '+label);
 assert.equal(await page.locator('#brand-name').textContent(),label);
 assert.notEqual(await page.locator('#brand-symbol path').getAttribute('d'),defaultPath);
 assert.equal(await store.inputValue(),storeName);
 await fit(page);
 await page.context().setOffline(true);
 await page.reload();
 await name.waitFor();
 assert.equal(await name.inputValue(),label);
 assert.equal(await icon.inputValue(),'basket');
 await page.getByRole('button',{name:'Reset app branding'}).click();
 assert.equal(await name.inputValue(),'ShopX TRP');
 assert.equal(await page.locator('#brand-symbol path').getAttribute('d'),defaultPath);
 assert.equal(await store.inputValue(),storeName);
});

test('Chromium: a Drive restore must be reviewed before it can create a company',{skip:engine!=='chromium'},async t=>{
 const {sealBackup}=await import('../../dist/drive.mjs');
 const {blank}=await import('../../dist/core.mjs');
 const snapshot=blank();
 snapshot.store.name='Synthetic Drive company';
 const pass='private fixture backup passphrase';
 const encrypted=await sealBackup(snapshot,pass);
 let remoteRevision='first';
 const browser=await launch();
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1024,height:850}});
 page.setDefaultTimeout(18000);
 // All Google responses are mocked. No real Google account or upload is used.
 await page.addInitScript(()=>localStorage.setItem('shopx-drive-client-id','mockid.apps.googleusercontent.com'));
 await page.route('https://accounts.google.com/gsi/client',route=>route.fulfill({
   contentType:'text/javascript',
   body:'globalThis.google={accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:opts=>({requestAccessToken:()=>opts.callback({access_token:"synthetic-fixture",expires_in:3600})})}}};'
 }));
 await page.route('https://www.googleapis.com/drive/v3/files**',route=>{
   const headers={'access-control-allow-origin':new URL(origin).origin,'access-control-allow-headers':'authorization','access-control-allow-methods':'GET, OPTIONS'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   const u=new URL(route.request().url());
   const body=u.searchParams.get('alt')==='media'?encrypted:JSON.stringify(
     u.pathname.endsWith('/mock-file')?{id:'mock-file',headRevisionId:remoteRevision,trashed:false,appProperties:{shopx:'shopx-trp-encrypted-v1'}}:
     u.searchParams.get('pageToken')==='older'?
     {files:[{id:'mock-file',headRevisionId:remoteRevision,name:'Synthetic encrypted backup',size:'423',createdTime:'2026-01-02T12:00:00Z'}]}:
     {files:[{id:'recent-file',headRevisionId:'recent',name:'Recent copy'}],nextPageToken:'older'});
   return route.fulfill({headers,contentType:'application/json',body});
 });
 await page.goto(origin+'#settings');
 await page.getByRole('heading',{name:'Store profile',exact:true}).waitFor();
 const original=await page.locator('#store-name').textContent();
 const dialog=page.getByRole('dialog');
 await page.getByRole('button',{name:'Plain JSON export',exact:true}).click();
 await dialog.getByRole('heading',{name:'Export unencrypted JSON'}).waitFor();
 await dialog.getByRole('button',{name:'Close dialog'}).click();
 await page.getByRole('button',{name:'Google Drive backups',exact:true}).click();
 await dialog.getByRole('button',{name:'Connect Google Drive',exact:true}).click();
 async function unlock(changeAfterSelection=false){
   await dialog.getByRole('button',{name:'Older backups'}).click();
   await dialog.getByText('423 B',{exact:true}).waitFor();
   await dialog.getByRole('button',{name:'Newer backups'}).click();
   await dialog.getByText('Recent copy',{exact:true}).waitFor();
   await dialog.getByRole('button',{name:'Older backups'}).click();
   await dialog.getByText('Synthetic encrypted backup',{exact:true}).waitFor();
   await dialog.getByRole('button',{name:'Restore',exact:true}).click();
   if(changeAfterSelection)remoteRevision='second';
   await dialog.getByLabel('Backup passphrase').fill(pass);
   await dialog.getByRole('button',{name:'Review encrypted backup',exact:true}).click();
   if(changeAfterSelection){
     await dialog.getByText('This Drive backup changed. Reopen Drive history and select the copy again.').waitFor();
     assert.equal(await dialog.getByRole('button',{name:'Import this backup'}).count(),0);
     assert.equal(await page.locator('#store-name').textContent(),original);
     return;
   }
   await dialog.getByRole('heading',{name:'Confirm workspace import'}).waitFor();
   await dialog.getByText(/Synthetic Drive company/).waitFor();
   assert.equal(await page.locator('#store-name').textContent(),original);
 }
 await unlock(true);
 await dialog.getByRole('button',{name:'Close dialog'}).click();
 await page.locator('#company-picker').click();
 assert.equal(await dialog.locator('[data-action="company-switch"]').count(),1);
 await dialog.getByRole('button',{name:'Close dialog'}).click();
 await page.getByRole('button',{name:'Google Drive backups',exact:true}).click();
 await unlock();
 await dialog.getByRole('button',{name:'Import this backup'}).click();
 await page.getByText('Backup restored as a separate company.').waitFor();
 assert.equal(await page.locator('#store-name').textContent(),'Synthetic Drive company');
});

test(engine+': rejected encrypted restore preserves the active IndexedDB company and roster after reload',async t=>{
  const browser=await launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.goto(origin);
  await page.getByText('Ready offline',{exact:true}).waitFor();
  const before=await page.evaluate(async()=>{
    const {localRequest}=await import('./local.mjs');
    return localRequest('/workspace');
  });
  const failure=await page.evaluate(async()=>{
    const {importCompany}=await import('./local.mjs');
    const {blank,saveProduct,createBill}=await import('./core.mjs');
    const {migrate}=await import('./erp.mjs');
    const {sealBackup,unsealBackup}=await import('./drive.mjs');
    const s=migrate(blank('Invalid synthetic import'));
    const p=saveProduct(s,{sku:'C',name:'Cup',stock:'3',price:'22',cost:'9',tax:'0',reorder:'1'});
    createBill(s,[{id:p.id,quantity:1}],{method:'Cash'});
    s.journal=[];
    const pass='synthetic browser test';
    const decoded=await unsealBackup(await sealBackup(s,pass),pass);
    try{await importCompany(decoded);return 'accepted';}catch(e){return e.message;}
  });
  assert.match(failure,/reconcile/);
  await page.reload();
  const after=await page.evaluate(async()=>{
    const {localRequest}=await import('./local.mjs');
    return localRequest('/workspace');
  });
  assert.deepEqual(after,before);
});

test(engine+': prior-version encrypted rename imports into a separate company and survives reload',async t=>{
  const browser=await launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.goto(origin);
  await page.getByText('Ready offline',{exact:true}).waitFor();
  const raw=await (await import('node:fs/promises')).readFile(new URL('../fixtures/legacy-rename.json',import.meta.url),'utf8');
  const old=await page.evaluate(async file=>{
    const {unsealBackup}=await import('./drive.mjs');
    const {importCompany}=await import('./local.mjs');
    const data=await unsealBackup(file,'synthetic legacy fixture');
    await importCompany(data);
    return data;
  },raw);
  await page.reload();
  const current=await page.evaluate(async()=> (await import('./local.mjs')).localRequest('/workspace'));
  assert.equal(current.companies.length,2);
  assert.deepEqual(current.workspace,{...old,rev:0,members:[],stockLog:old.stockLog.map(m=>({...m,productId:old.products[0].id}))});
});

test(engine+': folder setup writes a verified version, checks resumed and scheduled changes and stops',async t=>{
  const browser=await launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(18000);
  await page.addInitScript(()=>{
    const timer=window.setInterval.bind(window);
    window.setInterval=(fn,ms,...args)=>{
      if(ms===900000)window.runBackup=fn;
      return timer(fn,ms,...args);
    };
    const now=Date.now.bind(Date);
    let offset=0;
    Date.now=()=>now()+offset;
    window.advanceBackupClock=()=>{offset+=16*60*1000;};
    window.copies=[];
    window.showDirectoryPicker=async()=>({
      async getFileHandle(name,options){
        if(!options?.create)throw new DOMException('missing','NotFoundError');
        let bytes;
        return {
          async createWritable(){return {async write(data){bytes=data;},async close(){window.copies.push(bytes);}};},
          async getFile(){return new Blob([bytes]);}
        };
      }
    });
  });
  await page.goto(origin+'#settings');
  await page.getByRole('button',{name:'Set up folder backups'}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Backup passphrase').fill('synthetic folder pass');
  await dialog.getByLabel('Confirm passphrase').fill('synthetic folder pass');
  await dialog.getByRole('button',{name:'Choose folder and start'}).click();
  await page.getByText(/Verified .*revision 0/).waitFor();
  await page.evaluate(async()=>{
    const {localRequest}=await import('./local.mjs');
    await localRequest('/commands',JSON.stringify({type:'product',key:'a'.repeat(24),rev:0,
      payload:{sku:'UNIT',name:'Cup',stock:'4',price:'5',cost:'3',tax:'0',reorder:'0'}}));
    window.advanceBackupClock();
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.getByText(/Verified .*revision 1/).waitFor();
  assert.equal(await page.evaluate(()=>window.copies.length),2);
  await page.evaluate(async()=>{
    const {localRequest}=await import('./local.mjs');
    await localRequest('/commands',JSON.stringify({type:'product',key:'b'.repeat(24),rev:1,
      payload:{sku:'NEXT',name:'Bowl',stock:'1',price:'7',cost:'3',tax:'0',reorder:'0'}}));
    window.runBackup();
  });
  await page.getByText(/Verified .*revision 2/).waitFor();
  assert.equal(await page.evaluate(()=>window.copies.length),3);
  await page.getByRole('button',{name:'Stop backups'}).click();
  await page.evaluate(()=>{window.advanceBackupClock();window.dispatchEvent(new Event('focus'));window.runBackup();});
  assert.equal(await page.evaluate(()=>window.copies.length),3);
  await page.getByRole('button',{name:'Set up folder backups'}).waitFor();
});


test(engine+' command finder: recent screens and keyboard navigation',async t=>{
  const browser=await launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1366,height:844}});
  await page.goto(origin);
  await page.getByText('Ready offline',{exact:true}).waitFor();
  await page.locator('#navigation a[href="#inventory"]').click();
  await page.locator('#navigation a[href="#overview"]').click();
  await page.locator('#quick-find').click();
  const dialog=page.getByRole('dialog');
  await dialog.getByText('Recently opened',{exact:true}).waitFor();
  await dialog.getByLabel('Screen or record').fill('Inventory');
  await page.keyboard.press('ArrowDown');
  assert.equal(await dialog.getByRole('link',{name:'Inventory',exact:true}).evaluate(e=>e===document.activeElement),true);
  await page.keyboard.press('Enter');
  await page.waitForURL('**/#inventory');
  await fit(page);
});

 test(engine+' keyboard-only journal creation and persisted register',async t=>{
 const browser=await launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1366,height:844}});page.setDefaultTimeout(18000);
 await page.goto(origin);await page.getByText('Ready offline',{exact:true}).waitFor();

  const tabTo=async locator=>{
    await locator.waitFor();
    for(let i=0;i<90;i++){
      if(await locator.evaluate(e=>e===document.activeElement))return;
      await page.keyboard.press('Tab');
    }
    assert.fail('Cannot reach '+locator+' by keyboard');
  };
  const activate=async locator=>{await tabTo(locator);await page.keyboard.press('Enter');};
  const choose=async(locator,label)=>{
    await tabTo(locator);
    await page.keyboard.press('Home');
    for(let i=0;i<100;i++){
      if(await locator.evaluate((e,t)=>e.selectedOptions[0]?.text.trim()===t,label))return;
      await page.keyboard.press('ArrowDown');
    }
    assert.fail('Cannot reach ledger '+label+' by keyboard');
  };
  await activate(page.getByRole('link',{name:'Vouchers',exact:true}));
  await activate(page.getByRole('button',{name:'New voucher',exact:true}));
  const dialog=page.getByRole('dialog');
  const narration=dialog.getByLabel('Narration',{exact:true});
  await tabTo(narration);
  await page.keyboard.type('Keyboard funding fixture');
  const rows=dialog.locator('[data-voucher-line]');
  await choose(rows.nth(0).getByLabel('Ledger',{exact:true}),'Cash');
  await tabTo(rows.nth(0).getByLabel('Amount (₹)',{exact:true}));
  await page.keyboard.type('125.50');
  await choose(rows.nth(1).getByLabel('Ledger',{exact:true}),'Capital');
  await tabTo(rows.nth(1).getByLabel('Amount (₹)',{exact:true}));
  await page.keyboard.type('125.50');
  assert.match(await dialog.locator('#posting-check').innerText(),/125[.]50/);
  await activate(dialog.getByRole('button',{name:'Save voucher',exact:true}));
  await dialog.getByText(/Keyboard funding fixture/).waitFor();
  assert.match(await dialog.innerText(),/Cash[\s\S]*125[.]50[\s\S]*Capital[\s\S]*125[.]50/);
  await page.addInitScript(()=>{});
  await page.evaluate(()=>{window.print=()=>{window.__voucherPrint=true;};});
  await activate(dialog.getByRole('button',{name:'Print / save PDF',exact:true}));
  assert.equal(await page.evaluate(()=>window.__voucherPrint),true);
  await page.emulateMedia({media:'print'});
  assert.equal(await dialog.isVisible(),true);
  assert.match(await dialog.innerText(),/Keyboard funding fixture/);
  await page.emulateMedia({media:'screen'});
  await page.keyboard.press('Escape');
  await page.reload();
  await page.getByText('Keyboard funding fixture',{exact:true}).waitFor();

});
