// Pure musical calculations and session bookkeeping shared by all screens.
export const DAY = 86400000;
export const JST = 9 * 3600000;
export const NOTES = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
export const SOL = ['ド','ド♯','レ','レ♯','ミ','ファ','ファ♯','ソ','ソ♯','ラ','ラ♯','シ'];
export const mod = (n,d=12) => ((n%d)+d)%d;
export function note(n, japanese=false) { return (japanese?SOL:NOTES)[mod(n)]; }
export const freq = midi => 440 * 2 ** ((midi-69)/12);
export function dayKey(t) { return new Date(t+JST-4*3600000).toISOString().slice(0,10); }
export function splitSession(start,end) {
  if (!Number.isFinite(start)||!Number.isFinite(end)||end<=start) return [];
  const result=[];
  for(let s=start;s<end;){
    const boundary=(Math.floor((s+JST-4*3600000)/DAY)+1)*DAY-JST+4*3600000;
    const e=Math.min(end,boundary);
    result.push({date:dayKey(s),start:s,end:e,ms:e-s}); s=e;
  }
  return result;
}
export function weekKeys(now=Date.now()) { return Array.from({length:7},(_,i)=>dayKey(now-(6-i)*DAY)); }
export function totals(records,keys=weekKeys()) {
  const days=Object.fromEntries(keys.map(k=>[k,0])), domains=Object.create(null);
  for(const r of records) if(Object.hasOwn(days,r.date)){
    days[r.date]+=r.ms || 0;
    const d=domains[r.domain] ||= {ms:0,correct:0,count:0};
    d.ms+=r.ms||0; d.correct+=r.correct||0; d.count+=r.count||0;
  }
  return {days,domains};
}
export const CHORDS={major:[0,4,7],minor:[0,3,7],dominant7:[0,4,7,10],minor7:[0,3,7,10],major7:[0,4,7,11]};
export const CHORD_LABEL={major:'',minor:'m',dominant7:'7',minor7:'m7',major7:'M7'};
export function chordMidi(root,type,arp=false) {
  const base=60+mod(root);
  return [...CHORDS[type],...(arp?[12]:[])].map(n=>base+n);
}
export const GUITAR=[64,59,55,50,45,40];
export const SHAPES=['C','A','G','E','D'];
const SHAPE_RANGES=[[0,4],[2,5],[5,8],[7,11],[10,14]];
export function shapeRange(root,shape) {
  const [a,b]=SHAPE_RANGES[SHAPES.indexOf(shape)]||SHAPE_RANGES[0];
  let start=a+mod(root), end=b+mod(root);
  if(start>=12){start-=12;end-=12;}
  return [start,end];
}
export function guitarScale(root,shape,strings=GUITAR,frets=24){
  const range=shapeRange(root,shape);
  const degrees={0:'R',3:'♭3',5:'4',7:'5',10:'♭7'};
  return strings.map((midi,i)=>Array.from({length:frets+1},(_,f)=>{
    const interval=mod(midi+f-root);
    return {string:i+1,fret:f,midi:midi+f,degree:degrees[interval]||null,active:f>=range[0]&&f<=range[1]};
  }));
}
export const CLEF_MIDI={treble:[64,65,67,69,71,72,74,76,77],bass:[43,45,47,48,50,52,53,55,57]};
export function sightMidi(clef,position) {
  const low=clef==='bass'?43:64; const m=CLEF_MIDI[clef];
  if(position>=0&&position<m.length) return m[position];
  // diatonic steps including ledger positions
  const natural=[0,2,4,5,7,9,11], base=clef==='bass'?4:2;
  const degree=base+position;
  return low-natural[base]+natural[mod(degree,7)]+12*Math.floor(degree/7);
}
export function bpmFromTaps(taps) {
  if(taps.length<2)return null;
  const diffs=taps.slice(1).map((t,i)=>t-taps[i]);
  if(diffs.some(d=>d<150||d>3000))return null;
  return Math.min(300,Math.max(30,Math.round(60000/(diffs.reduce((s,x)=>s+x,0)/diffs.length))));
}
export function rhythmPattern(type='all',variant='8beat') {
 const events=[]; for(let i=0;i<8;i++){
  if(type==='all'||type==='hh') events.push({pad:'hh',step:i});
  if((type==='all'||type==='sn')&&(variant==='half'?i===4:i===2||i===6))events.push({pad:'sn',step:i});
  if((type==='all'||type==='kick')&&(i===0||i===4))events.push({pad:'kick',step:i});
 } return events;
}
export function expectedHits(bpm,bars=2,type='all',variant='8beat'){
 const stepMs=30000/bpm;
 return Array.from({length:bars},(_,b)=>rhythmPattern(type,variant).map(e=>({pad:e.pad,time:(b*8+e.step)*stepMs}))).flat().sort((a,b)=>a.time-b.time);
}
export function scoreHits(expected,hits,offset=0,tolerance=110){
 const used=new Set(), adjusted=hits.map((h,i)=>({...h,time:h.time-offset,i}));
 const rows=expected.map(e=>{
  const options=adjusted.filter(h=>h.pad===e.pad&&!used.has(h.i)&&Math.abs(h.time-e.time)<=tolerance).sort((a,b)=>Math.abs(a.time-e.time)-Math.abs(b.time-e.time));
  if(!options.length)return {...e,error:null,status:'miss'};
  const h=options[0];used.add(h.i);const error=h.time-e.time;
  return {...e,error,status:Math.abs(error)<=45?'good':error<0?'early':'late'};
 });
 return {rows,extras:adjusted.filter(h=>!used.has(h.i)).length,matched:used.size,good:rows.filter(r=>r.status==='good').length};
}
export function guitarVoicing(root,type){
 // Movable E-shape barre chords; order low E to high E.
 const f=mod(root-4), base={major:[0,2,2,1,0,0],minor:[0,2,2,0,0,0],dominant7:[0,2,0,1,0,0],minor7:[0,2,0,0,0,0],major7:[0,2,1,1,0,0]}[type];
 return base.map(n=>n+f);
}

// Call under one exclusive record-store transaction. Existing row IDs are never overwritten.
export function mergeRecords(previous,rows){const ids=new Set(previous.map(r=>r.id));const next=[...previous];for(const r of rows){if(!ids.has(r.id)){ids.add(r.id);next.push(r);}}return next;}
export function validPending(old){return !!(old&&typeof old.id==='string'&&validDomain(old.domain)&&Number.isFinite(old.start)&&Number.isFinite(old.checkpoint)&&old.checkpoint>=old.start);}

export function validDomain(v){return ['piano','guitar','sight','ear','drums'].includes(v)||typeof v==='string'&&/^metro\/(guitar|piano|drums)\/(クロマチック|スケール|コードチェンジ|曲練|コード|アルペジオ|8ビート|ハーフタイム)$/.test(v);}
export function validRecord(r){return !!(r&&typeof r.id==='string'&&typeof r.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&validDomain(r.domain)&&Number.isFinite(r.ms)&&r.ms>=0&&((r.count===undefined&&r.correct===undefined)||(Number.isSafeInteger(r.count)&&r.count>=0&&Number.isSafeInteger(r.correct)&&r.correct>=0&&r.correct<=r.count)));}
export function hitInWindow(time,duration,offset=0){return Number.isFinite(time)&&Number.isFinite(duration)&&Number.isFinite(offset)&&time-offset>=0&&time-offset<duration;}
export function rhythmWindow(offset=0){return {leadMs:Math.max(170,100-offset),finishPaddingMs:120+Math.max(0,offset)};}
