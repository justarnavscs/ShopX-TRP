/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {BRAND_ICONS,DEFAULT_BRANDING,validateBranding,restoreBranding,brandingIconFile} from '../dist/branding.mjs';

test('branding trims names, accepts named vectors only and recovers from damaged preferences',()=>{
  const name='रांची & Co. <Counter>';
  assert.deepEqual(validateBranding('  '+name+' ','basket'),{name,icon:'basket'});
  assert.deepEqual(restoreBranding(JSON.stringify({name,icon:'basket'})),{name,icon:'basket'});
  for(const invalid of ['','x'.repeat(41),'North\nDesk','North\u202eDesk'])assert.throws(()=>validateBranding(invalid,'tag'));
  assert.throws(()=>validateBranding(name,'constructor'));
  for(const raw of [null,'{bad','null','{"name":"Counter","icon":"invalid"}','x'.repeat(513)])assert.deepEqual(restoreBranding(raw),DEFAULT_BRANDING);
  const graphics=Object.keys(BRAND_ICONS).map(brandingIconFile);
  assert.equal(new Set(graphics).size,graphics.length);
  assert.equal(brandingIconFile('bad'),brandingIconFile(DEFAULT_BRANDING.icon));
});
