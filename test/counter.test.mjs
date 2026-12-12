/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {matchCode, scannerPresence, readDraft, writeDraft} from '../dist/counter.mjs';

test('retail codes preserve leading zeros and detect archived or ambiguous imported items',()=>{
  const first={id:'1',sku:'SOAP',barcode:'000123',archived:false};
  const archived={id:'2',sku:'ARCHIVE',barcode:'0099',archived:true};
  const products=[first,archived];
  assert.equal(matchCode(products,' 000123 ').product,first);
  assert.equal(matchCode(products,'soap').product,first);
  assert.equal(matchCode(products,'123').status,'unknown');
  assert.equal(matchCode(products,'0099').status,'archived');
  assert.equal(matchCode([...products,{id:'3',sku:'OTHER',barcode:'SOAP'}],'Soap').status,'ambiguous');
  assert.equal(matchCode(products,'x'.repeat(49)).status,'invalid');
});

test('camera reads a code once until it leaves the view for consecutive samples',()=>{
  const sample=scannerPresence();
  assert.deepEqual(sample(['00012']),['00012']);
  assert.deepEqual(sample(['00012','00012']),[]);
  assert.deepEqual(sample([]),[]);
  assert.deepEqual(sample(['00012']),[]);
  for (let i=0;i<3;i++) assert.deepEqual(sample([]),[]);
  assert.deepEqual(sample(['00012']),['00012']);
  assert.deepEqual(sample(['00033']),['00033']);
});

test('drafts store only checkout details under the associated company',()=>{
  const map=new Map();
  const storage={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};
  const draft={key:'pos-'+'a'.repeat(24),rows:[['b'.repeat(24),1]],fields:{method:'Cash',extra:'discard'},mode:'sale',orderId:''};
  writeDraft(storage,'first',draft);
  assert.equal(readDraft(storage,'second'),null);
  assert.deepEqual(readDraft(storage,'first'),{...draft,fields:{method:'Cash'}});
  writeDraft(storage,'first',null);
  assert.equal(readDraft(storage,'first'),null);
});
