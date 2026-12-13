/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {createDesk} from '../serve.mjs';
const server=createDesk();
server.listen(0,'127.0.0.1');
await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH});
try{
  const page=await browser.newPage({userAgent:'Mozilla/5.0 ShopXSoloFilePreview/1',viewport:{width:390,height:844}});
  page.setDefaultTimeout(10_000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    window.__simulate='cancel';
    window.__calls=[];
    window.addEventListener('load',()=>{
      const pair=new MessageChannel();
      pair.port1.onmessage=({data})=>{
        const msg=JSON.parse(data);
        window.__calls.push(msg);
        if(window.__simulate==='cancel')return pair.port1.postMessage(JSON.stringify({id:msg.id,status:'cancelled'}));
        if(msg.kind==='save')window.__backup=msg.payload;
        const reply={id:msg.id,status:'ok',...(msg.kind==='open'?{payload:window.__backup}:{})};
        pair.port1.postMessage(JSON.stringify(reply));
      };
      window.postMessage('shopx-solo-encrypted-file-v1',location.origin,[pair.port2]);
    });
  });
  await page.goto(base+'#settings');
  await page.getByRole('button',{name:'Open encrypted backup'}).click();
  assert.equal(await page.getByLabel('Backup passphrase').count(),0);
  assert.equal(await page.getByRole('button',{name:'Google Drive backups'}).count(),0);
  const dialog=page.getByRole('dialog');
  await page.getByRole('button',{name:'Save encrypted backup'}).click();
  const pass='synthetic local test passphrase';
  await dialog.getByLabel('Backup passphrase').fill(pass);
  await dialog.getByLabel('Confirm passphrase').fill(pass);
  await page.evaluate(()=>window.__simulate='ok');
  await dialog.getByRole('button',{name:'Choose save location'}).click();
  await page.getByText('Encrypted file written to your selected location.',{exact:false}).waitFor();
  const captured=await page.evaluate(()=>({seen:window.__calls,stored:window.__backup}));
  assert(!captured.stored.includes(pass)); assert(!captured.stored.includes('"store"'));
  assert(!JSON.stringify(captured.seen).includes(pass));
  assert.deepEqual(Object.keys(JSON.parse(captured.stored)).sort(),['data','format','iv','salt']);
  assert.equal(JSON.parse(captured.stored).format,'shopx-drive-backup-v1');
  await page.getByRole('button',{name:'Open encrypted backup'}).click();
  await dialog.getByLabel('Backup passphrase').fill('wrong synthetic password');
  await dialog.getByRole('button',{name:'Review encrypted backup'}).click();
  await dialog.getByText(/passphrase is incorrect/).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Import this backup'}).count(),0);
  await dialog.getByLabel('Backup passphrase').fill(pass);
  await dialog.getByRole('button',{name:'Review encrypted backup'}).click();
  await dialog.getByText(/This opens as a new company/).waitFor();
  await dialog.getByRole('button',{name:'Import this backup'}).click();
  await page.getByText('Backup restored as a separate company.').waitFor();
  await page.locator('#menu').click();
  await page.locator('#company-picker').click();
  assert.equal(await dialog.locator('[data-action="company-switch"]').count(),2);
  assert.deepEqual(errors,[]);
  console.log('PASS Chromium web integration: cancel, ciphertext-only save, open, wrong password, review, import separate company; simulated Android port.');
}finally{await browser.close();server.close();}
