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
// Pads to practise: 'all', or one or more of hh / sn / kick joined with '+' (e.g. 'hh+sn').
export const DRUM_TYPES=['all','hh','sn','kick','hh+sn','hh+kick','sn+kick'];
// One mask per subdivision. Bits 0, 1 and 2 represent hi-hat, snare and kick.
export function validGrid(grid) {
 return Array.isArray(grid) && [8,16].includes(grid.length) && Array.from(grid).every(n=>Number.isInteger(n)&&n>=0&&n<=7) && grid.some(Boolean);
}
export function stepsPerBar(variant) {
 return validGrid(variant) ? variant.length : 8;
}
export function rhythmPattern(type='all',variant='8beat') {
 const parts=type==='all'?['hh','sn','kick']:String(type).split('+'),has=p=>parts.includes(p);
 if(validGrid(variant)) return variant.flatMap((mask,step)=>
   ['hh','sn','kick'].flatMap((pad,i)=>has(pad)&&(mask & (1<<i))?[{pad,step}]:[]));
 const events=[]; for(let i=0;i<8;i++){
  if(has('hh')) events.push({pad:'hh',step:i});
  if(has('sn')&&(variant==='half'?i===4:i===2||i===6))events.push({pad:'sn',step:i});
  if(has('kick')&&(i===0||i===4))events.push({pad:'kick',step:i});
 } return events;
}
export function expectedHits(bpm,bars=2,type='all',variant='8beat'){
 const steps=stepsPerBar(variant), stepMs=240000/(steps*bpm);
 return Array.from({length:bars},(_,b)=>rhythmPattern(type,variant).map(e=>({pad:e.pad,time:(b*steps+e.step)*stepMs}))).flat().sort((a,b)=>a.time-b.time);
}
// Include the gap across the bar line even in single-bar practice.
export function padWindows(bpm,type,variant){
 const size=stepsPerBar(variant), pattern=rhythmPattern(type,variant);
 const windows={};
 for(const pad of ['hh','sn','kick']){
   const steps=pattern.filter(e=>e.pad===pad).map(e=>e.step);
   if(!steps.length)continue;
   const gaps=steps.map((step,i)=>(steps[i+1]??steps[0]+size)-step);
   windows[pad]=Math.min(110,120000*Math.min(...gaps)/(size*bpm));
 }
 return windows;
}
// Preserve callers that supply a single tolerance. Shared midpoints go to
// the earlier available note, with epsilon only for floating-point roundoff.
function inRange(delta,pad,tolerance){
 const limit=typeof tolerance==='number'?tolerance:tolerance[pad];
 return Math.abs(delta)<=limit+1e-8;
}
export function scoreHits(expected,hits,offset=0,tolerance=110){
 const used=new Set(), adjusted=hits.map((h,i)=>({...h,time:h.time-offset,i}));
 const rows=expected.map(e=>{
  const options=adjusted.filter(h=>h.pad===e.pad&&!used.has(h.i)&&inRange(h.time-e.time,e.pad,tolerance)).sort((a,b)=>Math.abs(a.time-e.time)-Math.abs(b.time-e.time));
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
// A real calendar day in YYYY-MM-DD (rejects 2026-13-45 and 2026-02-30).
export function validDate(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&(t=>Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v)(Date.parse(v+'T00:00:00Z'));}
// One stored row is at most one practice day: splitSession cuts sessions at 04:00 JST.
export function validRecord(r){return !!(r&&typeof r.id==='string'&&r.id.length>0&&r.id.length<=128&&validDate(r.date)&&validDomain(r.domain)&&Number.isFinite(r.ms)&&r.ms>=0&&r.ms<=DAY&&((r.count===undefined&&r.correct===undefined)||(Number.isSafeInteger(r.count)&&r.count>=0&&Number.isSafeInteger(r.correct)&&r.correct>=0&&r.correct<=r.count)));}
export function hitInWindow(time,duration,offset=0){return Number.isFinite(time)&&Number.isFinite(duration)&&Number.isFinite(offset)&&time-offset>=0&&time-offset<duration;}
export function rhythmWindow(offset=0){return {leadMs:Math.max(170,100-offset),finishPaddingMs:120+Math.max(0,offset)};}

// ---- Issue #7 additions ----------------------------------------------------
// Practice-time rules: a session pauses itself after this long with no input and no sound.
export const IDLE_LIMIT_MS = 30 * 60000;
export function shouldIdlePause(lastActivity, now, playing, limit = IDLE_LIMIT_MS) {
 return !playing && Number.isFinite(lastActivity) && now - lastActivity >= limit;
}
// Latency calibration: pair each tap with the nearest click and take the median error.
// Returns null when fewer than `min` taps land within `window` ms of a click.
export function calibrationOffset(clicks, taps, window = 250, min = 5) {
 const errors = [];
 for (const t of taps) {
  let best = null;
  for (const c of clicks) if (best === null || Math.abs(t - c) < Math.abs(t - best)) best = c;
  if (best !== null && Math.abs(t - best) <= window) errors.push(t - best);
 }
 if (errors.length < min) return null;
 errors.sort((a, b) => a - b);
 const mid = errors.length >> 1;
 const median = errors.length % 2 ? errors[mid] : (errors[mid - 1] + errors[mid]) / 2;
 const spread = errors[errors.length - 1] - errors[0];
 return { offset: Math.round(median), count: errors.length, spread: Math.round(spread) };
}
// Restore never deletes or overwrites: only valid rows with unseen IDs are added.
export function importRecords(existing, incoming) {
 const list = Array.isArray(incoming) ? incoming : [];
 const valid = list.filter(validRecord), invalid = list.length - valid.length;
 const merged = mergeRecords(existing, valid);
 const added = merged.length - existing.length;
 return { records: merged, added, duplicates: valid.length - added, invalid };
}
// Gradual tempo-up: after every `every` bars add `step` BPM, never past `max`.
export function rampBpm(start, barsDone, every, step, max) {
 if (!every || !step) return start;
 const top = Math.max(start, Math.min(300, max));
 return Math.min(top, start + Math.floor(barsDone / every) * step);
}
// Sight-reading with accidentals: -1 flat, 0 natural, +1 sharp.
export function sightTarget(clef, position, accidental = 0) {
 return { clef, position, accidental, midi: sightMidi(clef, position) + accidental };
}
// Weak spots from saved answers within the last `days` practice days.
export function analyze(records, now = Date.now(), days = 30) {
 const since = dayKey(now - (days - 1) * DAY), today = dayKey(now);
 const wrong = { sight: {}, ear: {} }, drums = { early: 0, late: 0, miss: 0, extras: 0, good: 0 }, metro = {};
 for (const r of records) {
  if (r.date < since || r.date > today) continue;
  if ((r.domain === 'sight' || r.domain === 'ear') && r.count === 1 && r.correct === 0 && Number.isInteger(r.midi)) {
   const pc = mod(r.midi); wrong[r.domain][pc] = (wrong[r.domain][pc] || 0) + 1;
  }
  if (r.domain === 'drums' && r.count) for (const k of Object.keys(drums)) if (Number.isInteger(r[k])) drums[k] += r[k];
  if (typeof r.domain === 'string' && r.domain.startsWith('metro/') && Array.isArray(r.bpmHistory)) {
   const m = metro[r.domain] ||= { max: 0, last: 0 };
   for (const h of r.bpmHistory) if (Number.isFinite(h?.bpm)) { m.max = Math.max(m.max, h.bpm); m.last = h.bpm; }
  }
 }
 const top = o => Object.entries(o).map(([pc, n]) => ({ pc: +pc, n })).sort((a, b) => b.n - a.n || a.pc - b.pc).slice(0, 5);
 return { sight: top(wrong.sight), ear: top(wrong.ear), drums, metro };
}
// Judges one hit the moment it lands: nearest unused expected hit on the same pad within the tolerance.
// `used` is a Set of expected indices already taken; it is updated.
export function liveJudge(expected,used,pad,time,offset=0,tolerance=110){
 const t=time-offset;let best=-1;
 expected.forEach((e,i)=>{if(e.pad===pad&&!used.has(i)&&inRange(t-e.time,pad,tolerance)&&(best<0||Math.abs(t-e.time)<Math.abs(t-expected[best].time)-1e-8))best=i;});
 if(best<0)return {status:'extra',error:null,index:-1};
 used.add(best);const error=t-expected[best].time;
 return {status:Math.abs(error)<=45?'good':error<0?'early':'late',error,index:best};
}
export function dailyPlan(items, day, menus) {
  const rows = Array.isArray(items) ? items.filter(item =>
    item && typeof item.instrument === 'string' &&
    Object.hasOwn(menus, item.instrument) && menus[item.instrument].includes(item.menu) &&
    Number.isInteger(item.minutes) && item.minutes >= 1 && item.minutes <= 180
  ).map(({instrument, menu, minutes, done}) =>
    ({instrument, menu, minutes, done: done === day ? day : null})) : [];
  return {rows, next: rows.findIndex(row => !row.done)};
}
