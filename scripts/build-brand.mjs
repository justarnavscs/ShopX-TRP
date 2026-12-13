/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import {readFile,writeFile} from 'node:fs/promises';
import {Resvg} from '@resvg/resvg-js';
import {brandingIconFile,DEFAULT_BRANDING} from '../dist/branding.mjs';

const dist=new URL('../dist/',import.meta.url);
const svg=brandingIconFile(DEFAULT_BRANDING.icon);
const outputs=[['icon.svg',Buffer.from(svg)],...[192,512].map(width=>[
  'icon-'+width+'.png',
  new Resvg(svg,{fitTo:{mode:'width',value:width},font:{loadSystemFonts:false}}).render().asPng()
])];
for(const [name,expected] of outputs){
  const path=new URL(name,dist);
  if(process.argv.includes('--check')){
    if(!expected.equals(await readFile(path)))throw new Error('App icon is out of date: '+name+'. Run npm run build:release.');
  }else await writeFile(path,expected);
}
