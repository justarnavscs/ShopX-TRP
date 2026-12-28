/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,saveProduct,createBill,receivePayment,balances,validateBackup,outstanding} from '../dist/core.mjs';
import {migrate,erpAction,validateErp,report} from '../dist/erp.mjs';
import {sealBackup,unsealBackup} from '../dist/drive.mjs';

test('encrypted populated company round-trip reconciles books, stock and open balances',async()=>{
  const company=migrate(blank('Synthetic QA company'));
  const product=saveProduct(company,{name:'Tea',sku:'QA-TEA',price:'100',cost:'50',tax:'5',stock:'10',reorder:'3'});
  const bill=createBill(company,[{id:product.id,quantity:3}],{method:'On account',customer:'Synthetic buyer'});
  receivePayment(company,bill.id,{amount:'105',method:'Cash'});
  erpAction(company,{owner:true,permissions:[]},'sale-return',{id:bill.id,items:[{id:product.id,qty:'1'}],method:'Cash',reason:'Synthetic return'});
  assert.equal(product.stock,8);
  assert.equal(outstanding(bill),10500);
  const before=balances(company);
  const financial=report(company);
  const passphrase='Synthetic fixture recovery passphrase';
  const ciphertext=await sealBackup(company,passphrase);
  assert.equal(ciphertext.includes(company.store.name),false);
  const recovered=validateErp(validateBackup(migrate(await unsealBackup(ciphertext,passphrase))));
  assert.deepEqual(recovered,company);
  assert.deepEqual(balances(recovered),before);
  assert.deepEqual(report(recovered),financial);
  assert.equal(recovered.products[0].stock,8);
  assert.equal(outstanding(recovered.invoices[0]),10500);
  await assert.rejects(unsealBackup(ciphertext,'Synthetic wrong passphrase'),/incorrect/);
});
