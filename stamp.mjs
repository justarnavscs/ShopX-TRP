/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import {createHash} from 'node:crypto';
import {readFile,writeFile,readdir} from 'node:fs/promises';
const folder=new URL('./dist/',import.meta.url),sw=new URL('sw.js',folder);
const source=await readFile(sw,'utf8');
const hash=createHash('sha256').update(source.replace(/const version='[^']+';/,"const version='';"));
for (const name of (await readdir(folder)).sort()) {
  if(name==='sw.js')continue;
  if(!source.includes("'./"+(name==='index.html'?'':name)+"'"))throw new Error('Review offline asset: '+name);
  hash.update(name+'\0').update(await readFile(new URL(name,folder)));
}
const updated=source.replace(/const version='[^']+';/,"const version='"+hash.digest('hex').slice(0,24)+"';");
if(process.argv.includes('--check')) {
  if(source!==updated)throw new Error('Offline assets changed. Run node stamp.mjs and commit dist/sw.js.');
} else await writeFile(sw,updated);
