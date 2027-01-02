import {validRecord, validGrid} from './core.js?pc-transfer-v1';

export const ORIGIN = 'http://127.0.0.1:5183';
export const PREFIX = 'offstudio.v1.';
export const KEYS = Object.freeze(['settings','records','active','last','metro','state','routine','beat.custom1','beat.custom2','beat.custom3'].map(k=>PREFIX+k));
export const MAX_BYTES = 5_000_000;
const allowed = new Set(KEYS);
const object = v=>v!==null && typeof v==='object' && !Array.isArray(v);
const size = s=>new TextEncoder().encode(s).length;
function checkJSON(v, depth=0){
 if(depth>24)throw Error('JSONが深すぎます。');
 if(v!==null && typeof v==='object')for(const [k,x] of Object.entries(v)){
  if(['__proto__','constructor','prototype'].includes(k))throw Error('不正なJSONキーです。');
  checkJSON(x,depth+1);
 }
 if(typeof v==='number'&&!Number.isFinite(v))throw Error('不正な数値です。');
}
function validateValue(key, raw){
 if(typeof raw!=='string')throw Error('保存値の形式が不正です。');
 const v=JSON.parse(raw);checkJSON(v);
 const k=key.slice(PREFIX.length);
 if(k==='active'&&v!==null)throw Error('未終了の練習があります。旧環境で復元・終了してから移行してください。');
 if(k==='records'&&(!Array.isArray(v)||!v.every(validRecord)))throw Error('保存されている記録の形式が不正です。');
 if(k.startsWith('beat.')&&!validGrid(v))throw Error('ドラムの保存形式が不正です。');
 if(k==='routine'&&!Array.isArray(v))throw Error('練習ルーティンの保存形式が不正です。');
 if(['settings','state','metro'].includes(k)&&!object(v))throw Error('設定の保存形式が不正です。');
 if(k==='last'&&!['metro','piano','guitar','sight','ear','drums'].includes(v))throw Error('前回の練習の保存形式が不正です。');
}
function appKeys(storage){
 const seen=[];
 for(let i=0;i<storage.length;i++){
  const k=storage.key(i);
  if(typeof k!=='string'||!k.startsWith(PREFIX))continue;
  if(!allowed.has(k))throw Error('未対応のOff Studio保存項目があります。移行は中止しました。');
  seen.push(k);
 }
 return seen;
}
export function exportSnapshot(storage, origin=ORIGIN){
 if(origin!==ORIGIN)throw Error('指定のPC用URLで開いてください。');
 const entries=Object.create(null);
 for(const k of appKeys(storage)){
  const raw=storage.getItem(k);validateValue(k,raw);entries[k]=raw;
 }
 const text=JSON.stringify({format:'offstudio-pc-transfer',version:1,origin,entries});
 if(size(text)>MAX_BYTES)throw Error('バックアップが5MBを超えています。元データは変更していません。');
 return text;
}
export function parseSnapshot(text, origin=ORIGIN){
 if(origin!==ORIGIN||typeof text!=='string'||size(text)>MAX_BYTES)throw Error('URLまたはファイルの大きさが不正です。');
 const data=JSON.parse(text);
 if(!object(data)||data.format!=='offstudio-pc-transfer'||data.version!==1||data.origin!==origin||!object(data.entries)||Object.keys(data).sort().join(',')!=='entries,format,origin,version')throw Error('Off Studio PC移行用のファイルではありません。');
 const entries=Object.entries(data.entries);
 for(const [k,v] of entries){if(!allowed.has(k))throw Error('対象外の保存項目です。');validateValue(k,v);}
 return entries;
}
export function restoreSnapshot(storage,text,origin=ORIGIN){
 const entries=parseSnapshot(text,origin);
 if(appKeys(storage).length)throw Error('移行先に既存データがあります。上書きはできません。');
 // Only new keys are written. On error remove solely keys this operation
 // attempted; the old profile and unrelated origins/keys are never changed.
 const attempted=[];
 try{
  for(const [k,v] of entries){
   if(storage.getItem(k)!==null)throw Error('移行先データが変更されました。');
   attempted.push([k,v]);storage.setItem(k,v);
   if(storage.getItem(k)!==v)throw Error('保存内容が一致しません。');
  }
  for(const [k,v] of entries)if(storage.getItem(k)!==v)throw Error('保存内容が一致しません。');
 }catch(err){
  let rollbackFailed=false;
  for(const [k,v] of attempted.reverse())try{if(storage.getItem(k)===v)storage.removeItem(k);else if(storage.getItem(k)!==null)rollbackFailed=true;if(storage.getItem(k)!==null)rollbackFailed=true;}catch{rollbackFailed=true;}
  if(rollbackFailed)throw Error('移行先で保存が途中まで残った可能性があります。旧データは変更していません。移行先を使用せず、確認してください。');
  throw Error('移行先への保存に失敗しました。元データと移行ファイルはそのままです。');
 }
 return entries.length;
}
export async function withTransferLocks(locks,fn){
 if(!locks)throw Error('Web Locks対応ブラウザで開いてください。');
 return locks.request(PREFIX+'recording',{ifAvailable:true},recording=>{
  if(!recording)throw Error('練習記録中です。すべてのOff Studioウィンドウで終了してください。');
  return locks.request(PREFIX+'records-write',{ifAvailable:true},writing=>{
   if(!writing)throw Error('保存中です。もう一度お試しください。');
   return fn();
  });
 });
}
