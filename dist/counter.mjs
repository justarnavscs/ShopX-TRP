/* SPDX-License-Identifier: MIT OR Apache-2.0 */
const checkoutPattern = /^pos-[a-f0-9]{24}$/;
export const validCheckoutKey = value => typeof value === 'string' && checkoutPattern.test(value);
const normalizeCode = value => String(value ?? '').trim().toUpperCase();
export function matchCode(products, raw) {
  const code = String(raw ?? '').trim();
  if (!code || code.length > 48 || /[\x00-\x1f\x7f]/.test(code)) return {status:'invalid'};
  const normalized = normalizeCode(code);
  const matches = products.filter(p => normalized === normalizeCode(p.barcode) || normalized === p.sku);
  if (matches.length > 1) return {status:'ambiguous',code};
  if (!matches.length) return {status:'unknown',code};
  return {status:matches[0].archived?'archived':'found',code,product:matches[0]};
}

// A code becomes eligible again after it has been absent from consecutive samples.
export function scannerPresence(absentSamples = 3) {
  const visible = new Map();
  return values => {
    const current = new Set(values.map(value => String(value ?? '').trim()).filter(Boolean));
    for (const [code,misses] of visible) {
      if (current.has(code)) visible.set(code,0);
      else if (misses+1 >= absentSamples) visible.delete(code);
      else visible.set(code,misses+1);
    }
    const added=[];
    for (const code of current) {
      if (!visible.has(code)) added.push(code);
      visible.set(code,0);
    }
    return added;
  };
}

const draftPrefix = 'shopx.counter.v1.';
const fields = ['customer','method','due','partyId','centre','discountPercent','discountAmount','note'];
const validItem = row => Array.isArray(row) && /^[a-f0-9]{24}$/.test(row[0]) &&
  Number.isInteger(row[1]) && row[1] > 0 && row[1] <= 1_000_000;
const draftFields = data => Object.fromEntries(fields
  .filter(name => typeof data?.[name] === 'string')
  .map(name => [name,data[name].slice(0,240)]));
export function readDraft(storage, company) {
  try {
    const data = JSON.parse(storage.getItem(draftPrefix+company));
    if (!validCheckoutKey(data?.key) || !Array.isArray(data.rows) || !data.rows.every(validItem)) return null;
    return {...data,fields:draftFields(data.fields),mode:data.mode==='order'?'order':'sale',
      orderId:/^ORD-\d{5,12}$/.test(data.orderId)||data.orderId===''?data.orderId:''};
  } catch { return null; }
}
export function writeDraft(storage, company, draft) {
  if (draft) storage.setItem(draftPrefix+company,JSON.stringify({...draft,fields:draftFields(draft.fields)}));
  else storage.removeItem(draftPrefix+company);
}
