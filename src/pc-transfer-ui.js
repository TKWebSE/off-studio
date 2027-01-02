import {ORIGIN,MAX_BYTES,exportSnapshot,parseSnapshot,restoreSnapshot,withTransferLocks} from './pc-transfer.js';
const $=id=>document.getElementById(id), ready=$('ready'), exp=$('export'), file=$('file'), restore=$('restore'), status=$('status');
let pending=null,busy=false;
function buttons(){const disabled=busy||!ready.checked||location.origin!==ORIGIN;exp.disabled=file.disabled=disabled;restore.disabled=disabled||pending===null;}
function report(s){status.textContent=s;}
async function operation(fn){if(busy||!ready.checked||location.origin!==ORIGIN)return;busy=true;buttons();try{await fn();}catch(e){report(e.message||'移行できませんでした。');}finally{busy=false;buttons();}}
ready.addEventListener('change',buttons);
exp.addEventListener('click',()=>operation(async()=>{
 const data=await withTransferLocks(navigator.locks,()=>exportSnapshot(localStorage,location.origin));
 const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='off-studio-pc-transfer.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 report('移行ファイルを書き出しました。旧データは変更していません。');
}));
file.addEventListener('change',()=>{pending=null;buttons();const f=file.files?.[0];if(!f)return;void operation(async()=>{if(f.size>MAX_BYTES)throw Error('ファイルが5MBを超えています。');const text=await f.text();const count=parseSnapshot(text,location.origin).length;pending=text;report(count+'項目を確認しました。復元するにはボタンを押してください。');});});
restore.addEventListener('click',()=>operation(async()=>{
 if(pending===null)return;
 const count=await withTransferLocks(navigator.locks,()=>restoreSnapshot(localStorage,pending,location.origin));pending=null;file.value='';report(count+'項目の保存を確認しました。旧環境は変更していません。このウィンドウを閉じ、新しいOff Studioを起動してください。');
}));
if(location.origin!==ORIGIN)report('PC用の固定URLで開いてください。');buttons();
