/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import assert from 'node:assert/strict';
import {constants} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {access,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {isAbsolute,join} from 'node:path';
import {_electron} from 'playwright';

// Only run on a disposable Linux desktop/VM with package already installed.
// Start the actual release entry point, never use Electron from node_modules.
const [kind,exe,expectedOrigin,version]=process.argv.slice(2);
assert.equal(process.platform,'linux','The Linux gate needs a Linux desktop');
assert.notEqual(process.getuid?.(),0,'Run the application as a non-root desktop user');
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
let app;
async function open() {
  app=await _electron.launch({executablePath:exe,args:[],env,cwd:scratch,chromiumSandbox:true,timeout:20000});
  const page=await app.firstWindow({timeout:15000});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>pageErrors.push(e.message));
  const external=[];
  await page.route(/^https?:\/\//,async route=>{external.push(route.request().url());await route.abort();});
  await page.getByRole('heading',{name:'Working desk',exact:true}).waitFor();
  await page.getByText('Ready offline',{exact:true}).waitFor();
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
  assert.match(await second.page.locator('#content').innerText(),/SX-00001/);
  assert.deepEqual(second.external,[]);
  assert.deepEqual(pageErrors,[]);
  console.log(`Native Solo ${kind}: offline checkout (₹25.00), stock (3 → 2) and receipt persist after restart`);
} finally {
  try { await app?.close(); } finally { await rm(scratch,{recursive:true,force:true}); }
}
