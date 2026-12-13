/* SPDX-License-Identifier: MIT OR Apache-2.0 */
export const androidFileBackup=navigator.userAgent.includes(' ShopXSoloFilePreview/1');
const protocol='shopx-solo-encrypted-file-v1';
const MAX=2_000_000;
let port=null,pending=null,seq=0;
if(androidFileBackup)window.addEventListener('message',event=>{
  if(event.data!==protocol||event.ports.length!==1||port)return;
  port=event.ports[0];
  port.onmessage=event=>{
    let response;
    try {response=JSON.parse(event.data);} catch {return;}
    if(!pending||response.id!==pending.id)return;
    const request=pending;
    pending=null;
    if(response.status==='cancelled')return request.resolve(null);
    if(response.status==='error')return request.reject(new Error(response.error||'Could not use the selected file.'));
    if(response.status==='ok'&&(request.kind==='save'||typeof response.payload==='string'&&response.payload.length<=MAX)){
      return request.resolve(request.kind==='save'?true:response.payload);
    }
    request.reject(new Error('The file picker returned an invalid result.'));
  };
});
export function androidBackup(kind,payload){
  if(!['save','open'].includes(kind))return Promise.reject(new Error('Unknown backup action.'));
  if(!port)return Promise.reject(new Error('The Android backup picker is not ready. Reopen ShopX and try again.'));
  if(pending)return Promise.reject(new Error('Finish the current file picker first.'));
  if(kind==='save'&&(typeof payload!=='string'||payload.length>MAX))return Promise.reject(new Error('This test build supports encrypted files up to 2 MB.'));
  return new Promise((resolve,reject)=>{
    const id=++seq;
    pending={id,kind,resolve,reject};
    try{port.postMessage(JSON.stringify({id,kind,...(kind==='save'?{payload}: {})}));}
    catch{pending=null;reject(new Error('Unable to open the Android file picker.'));}
  });
}
