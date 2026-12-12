/* SPDX-License-Identifier: MIT OR Apache-2.0 */
import {blank,validateBackup,id,requireThat,outstanding} from './core.mjs';
import {execute,publicCheck,candidates,commandReply,AppError} from './domain.mjs';
import {migrate,erpAction,saleParty,validateErp} from './erp.mjs';

import {validCheckoutKey} from './counter.mjs';
import {bookAction,BOOK_ACTIONS,requireCentre} from './books.mjs';
const primary='default-company';
const key='shopx.active-company';
const erpTypes=new Set(['party','purchase','purchase-order','purchase-cancel','supplier-payment','purchase-return','sale-return','voucher','lock']);
const access={owner:true,name:'Local workspace',permissions:[]};
let promise;
let active;
try {active=sessionStorage.getItem(key)||primary;} catch {active=primary;}
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
function storeDb() {
  if (!promise) promise=new Promise((resolve,reject)=>{
    const open=indexedDB.open('ShopX-TRP-Desk',1);
    open.onupgradeneeded=()=>{
      open.result.createObjectStore('companies',{keyPath:'id'});
      open.result.createObjectStore('writes',{keyPath:'id'});
    };
    open.onsuccess=()=>{open.result.onversionchange=()=>open.result.close();resolve(open.result);};
    open.onerror=()=>reject(open.error);
    open.onblocked=()=>reject(new Error('Close other ShopX tabs to finish the local database upgrade.'));
  });
  return promise;
}
async function transaction(mode,fn) {
  const db=await storeDb();
  const tx=db.transaction(['companies','writes'],mode);
  const done=new Promise((resolve,reject)=>{
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(tx.error||new Error('The local operation was cancelled.'));
    tx.onerror=()=>reject(tx.error||new Error('The browser could not save this change.'));
  });
  const stores={companies:tx.objectStore('companies'),writes:tx.objectStore('writes')};
  try {
    const result=await fn(stores);
    await done;
    return result;
  } catch(error) {
    try {tx.abort();} catch {}
    await done.catch(()=>{});
    throw error;
  }
}
const valid = s => {
  validateBackup(s);
  validateErp(s);
  let debits=0n;
  const limit=BigInt(Number.MAX_SAFE_INTEGER);
  for (const j of [...s.journal,...s.plans.filter(p=>p.status==='Open')]) for (const [,debit] of j.lines) debits+=BigInt(debit);
  requireThat(debits<=limit,'The ledger exceeds the supported amount range.');
  return s;
};
function apply(s,type,payload) {
  let next=s,result;
  const auditCount=s.audit.length;
  if (BOOK_ACTIONS.has(type)) result=bookAction(s,access,type,payload);
  else if (erpTypes.has(type)) result=erpAction(s,access,type,payload);
  else if (type==='sale') {
    const {p,due,customer}=saleParty(s,payload);
    const centre=payload.centre||'';
    requireCentre(s,centre);
    const journalSize=s.journal.length;
    const prior=p?s.invoices.filter(b=>!b.voided&&b.partyId===p.id).reduce((n,b)=>n+outstanding(b),0):0;
    const mutation=execute(s,access,{id:'local'},type,{...payload,customer});
    next=mutation.workspace;
    result=mutation.result;
    const bill=next.invoices.find(b=>b.id===result);
    bill.due=due;
    if (p) {
      requireThat(p.creditLimit==null||!outstanding(bill)||prior+outstanding(bill)<=p.creditLimit,
        'Customer credit limit exceeded. Use a paid sale or collect an existing balance first.');
      bill.customer=p.name;
      bill.partyId=p.id;
      bill.party={name:p.name,address:p.address,gstin:p.gstin};
    }
    if(centre)bill.centre=centre;
    if(centre)for(const entry of next.journal.slice(0,next.journal.length-journalSize))entry.centres=entry.lines.map(()=>centre);
  } else {
    const mutation=execute(s,access,{id:'local'},type,payload);
    next=migrate(mutation.workspace);
    result=mutation.result;
  }
  for (const row of next.audit.slice(0,type==='restore'?1:next.audit.length-auditCount)) {
    row.id??=id();
    row.actor??='Local workspace';
  }
  return {next,result};
}
async function workspace() {
  return transaction('readwrite',async ({companies})=>{
    const roster=(await req(companies.getAll())).filter(row=>!row.sample);
    let entry=roster.find(row=>row.id===active)||roster.find(row=>row.id===primary)||roster[0];
    if (!entry) {
      entry={id:id(),name:'My company',sample:false,workspace:migrate(blank('My company'))};
      await req(companies.add(entry));
      roster.push(entry);
    }
    active=entry.id;
    try {sessionStorage.setItem(key,active);} catch {}
    return {workspace:valid(migrate(entry.workspace)),access,
      company:{id:entry.id,sample:entry.sample},
      companies:roster.map(({id,name})=>({id,name}))};
  });
}
export async function pickCompany(selection) {
  const exists=await transaction('readonly',({companies})=>req(companies.getKey(selection)));
  requireThat(exists,'This workspace is unavailable.');
  active=selection;
  try {sessionStorage.setItem(key,active);} catch {}
}
export async function removeCompany(selection, name, revision) {
  requireThat(active===selection,'Review the selected company before deleting it.');
  await transaction('readwrite',async ({companies,writes})=>{
    const entry=await req(companies.get(selection));
    requireThat(entry && entry.name===name && entry.workspace.rev===revision,
      'This company changed. Refresh and review it before deleting.');
    const matches=IDBKeyRange.bound(selection+':',selection+':\uffff');
    const keys=await req(writes.getAllKeys(matches));
    for (const key of keys) await req(writes.delete(key));
    await req(companies.delete(selection));
  });
}
export async function importCompany(snapshot) {
  const company=valid(migrate(structuredClone(snapshot)));
  requireThat(!company.demo&&!company.invoices.some(b=>b.demo),'Choose a backup from a live company.');
  company.rev=0;
  company.members=[];
  const entry={id:id(),name:company.store.name+' · restored',sample:false,workspace:company};
  await transaction('readwrite',({companies})=>req(companies.add(entry)));
  await pickCompany(entry.id);
}
export async function newCompany(name) {
  const title=String(name??'').trim().slice(0,90);
  requireThat(title,'Enter a company name.');
  const entry={id:id(),name:title,sample:false,workspace:migrate(blank(title))};
  await transaction('readwrite',({companies})=>req(companies.add(entry)));
  await pickCompany(entry.id);
}
export async function localRequest(path,body) {
  try {
    if (path.endsWith('/workspace')) return workspace();
    const data=JSON.parse(body);
    if (path.endsWith('/checkout')) {
      requireThat(validCheckoutKey(data.key),'Invalid checkout reference.');
      const company=active;
      return transaction('readonly',async ({companies,writes})=>{
        const write=await req(writes.get(company+':'+data.key));
        const entry=await req(companies.get(company));
        const bill=entry?.workspace.invoices.find(row=>row.id===write?.result);
        return bill ? {result:bill.id,workspace:valid(migrate(entry.workspace))} : {result:null};
      });
    }
    if (path.endsWith('/query')) {
      const current=(await workspace()).workspace;
      switch(data.query) {
        case 'verify': return {result:publicCheck(current,data)};
        case 'bank-candidates': return {result:candidates(current,access,data.id)};
        case 'bank-preview': {
          const {result}=apply(structuredClone(current),'bank-import',{text:data.text});
          return {result:{added:result}};
        }
        case 'whatsapp': return {result:commandReply(current,access,data.command)};
        default: throw new AppError(404,'Unknown workspace query.');
      }
    }
    const company=active;
    const writeKey=company+':'+data.key;
    const checkout=validCheckoutKey(data.key);
    requireThat(!checkout||data.type==='sale','Invalid checkout action.');
    const fingerprintInput=checkout?JSON.stringify(data.payload):body;
    const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(fingerprintInput))),
      n=>n.toString(16).padStart(2,'0')).join('');
    const response=await transaction('readwrite',async ({companies,writes})=>{
      const entry=await req(companies.get(company));
      if (!entry) throw new AppError(409,'Select a workspace before saving.');
      const before=migrate(entry.workspace);
      const previous=await req(writes.get(writeKey));
      if (previous) {
        if (previous.fingerprint!==fingerprint) throw new AppError(409,'This action reference is already in use.');
        return {workspace:before,access,result:previous.result};
      }
      if (before.rev!==data.rev) throw new AppError(409,'This company changed in another tab. Refresh and review before retrying.');
      const {next,result}=apply(before,data.type,data.payload);
      next.rev=data.rev+1;
      valid(next);
      await req(companies.put({...entry,name:next.store.name,workspace:next}));
      // Do not keep duplicate copies of financial records in the retry register.
      await req(writes.put({id:writeKey,fingerprint,result,at:Date.now()}));
      return {workspace:next,access,result};
    });
    return response;
  } catch(error) {
    if (error instanceof AppError) throw error;
    if (error?.name==='QuotaExceededError') throw new AppError(507,'Browser storage is full. Export a backup before freeing space.');
    if (error?.name==='SecurityError'||error?.name==='InvalidStateError') {
      throw new AppError(503,'This browser has blocked local storage. Open ShopX in a regular browser tab.');
    }
    throw new AppError(422,error.message||'The action could not be saved.');
  }
}
