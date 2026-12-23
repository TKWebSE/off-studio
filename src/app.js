import * as C from './core.js';
import {StudioAudio} from './audio.js';
const root=document.querySelector('#app'),toast=document.querySelector('#toast'),audio=new StudioAudio();
const prefix='offstudio.v1.';
const K={settings:prefix+'settings',records:prefix+'records',active:prefix+'active',last:prefix+'last',metro:prefix+'metro'};
let storageFailed=false;
function say(s){toast.textContent=s;toast.style.display='block';clearTimeout(say.timer);say.timer=setTimeout(()=>toast.style.display='none',3500);}
function read(key,fallback){try{const x=localStorage.getItem(key);return x===null?fallback:JSON.parse(x);}catch{storageFailed=true;return fallback;}}
function write(key,value){try{if(storageFailed)throw new Error();localStorage.setItem(key,JSON.stringify(value));return true;}catch{say('端末への保存ができません。既存データを保持しています。設定をご確認ください。');return false;}}
const DEFAULT={jp:true,mascot:true,motion:true,volume:.4,offset:0};
const rawConfig=read(K.settings,{});const config={...DEFAULT};for(const k of ['jp','mascot','motion'])if(typeof rawConfig?.[k]==='boolean')config[k]=rawConfig[k];
config.volume=Number.isFinite(rawConfig?.volume)?Math.max(0,Math.min(1,rawConfig.volume)):.4;
config.offset=Number.isFinite(rawConfig?.offset)?Math.max(-300,Math.min(300,rawConfig.offset)):0;audio.setVolume(config.volume);
const names={home:'ホーム',metro:'メトロノーム',piano:'ピアノ',guitar:'ギター',sight:'譜面',ear:'ソルフェージュ',drums:'ドラム',review:'ふり返り',dictionary:'辞典',settings:'設定'};
const menus={metro:'metronome',piano:'piano',guitar:'guitar',sight:'sight-reading',ear:'ear-training',drums:'drums'};
const MENU_LABELS={piano:['コード','アルペジオ','曲練'],guitar:['クロマチック','スケール','コードチェンジ','曲練'],drums:['8ビート','ハーフタイム','曲練']};
const ESC=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const showTime=ms=>{const s=Math.max(0,Math.floor(ms/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const showMinutes=ms=>ms===0?'—':ms<60000?Math.floor(ms/1000)+'秒':Math.round(ms/60000)+'分';
const keyName=n=>C.note(n,config.jp);
function records(){const r=read(K.records,[]);if(!Array.isArray(r)||r.some(v=>!C.validRecord(v))){storageFailed=true;say('記録データの形式を確認できません。元データは保持し、書込みを停止しました。');}return Array.isArray(r)?r.filter(C.validRecord):[];}
// Recording ownership is a browser-wide exclusive Web Lock, held for the
// lifetime of an active session; it is not based on an expiring timer or tab ID.
const LOCK_RECORDING=prefix+'recording',LOCK_RECORDS=prefix+'records-write';
const locks=()=>navigator.locks;
async function addRecords(rows){
 if(!locks()){say('記録保存にはWeb Locks対応ブラウザ（HTTPSまたはlocalhost）が必要です。');return false;}
 try{return await locks().request(LOCK_RECORDS,()=>write(K.records,C.mergeRecords(records(),rows)));}
 catch(e){say('記録を保存できませんでした。再試行してください。');return false;}
}
let pendingOutcome=[],flushing=null;
function pendingOutcomes(){const el=document.querySelector('#pendingOutcomes');if(el){el.hidden=pendingOutcome.length===0;el.querySelector('span').textContent='未保存の回答・判定：'+pendingOutcome.length+'件';}}
async function flushOutcome(){if(flushing)return flushing;if(!pendingOutcome.length)return true;const rows=[...pendingOutcome];flushing=(async()=>{if(!await addRecords(rows))return false;const saved=new Set(rows.map(r=>r.id));pendingOutcome=pendingOutcome.filter(r=>!saved.has(r.id));return true;})();try{return await flushing;}finally{flushing=null;pendingOutcomes();if(pendingOutcome.length&&rows.every(r=>!pendingOutcome.includes(r)))void flushOutcome();}}
function queueOutcome(row){pendingOutcome.push(row);pendingOutcomes();void flushOutcome();}
window.addEventListener('beforeunload',e=>{if(pendingOutcome.length){e.preventDefault();e.returnValue='';}});
const uuid=()=>globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2);
let active=null,releaseRecording=null,starting=false,stopping=null;
let elapsed=0;
function activeLabel(){return screen==='metro'?'metro/'+metroInstrument+'/'+metroMenu:screen;}
function updateTimer(){const el=document.querySelector('#timerText');if(el)el.textContent=showTime(elapsed+(active?Math.max(0,Date.now()-active.start):0));const b=document.querySelector('#toggleTimer');if(b){b.textContent=active?'記録を終了':'記録開始';b.disabled=starting||!!stopping;}}
async function finalize(session,end){
 if(!session||!Number.isFinite(session.start)||!Number.isFinite(end))return false;
 const rows=C.splitSession(session.start,end).map((r,i)=>({...r,id:session.id+'-'+i,domain:session.domain,bpm:session.bpm||null,bpmHistory:session.bpmHistory||[]}));
 return rows.length===0||await addRecords(rows);
}
function pendingInfo(){
 const box=document.querySelector('#pendingRecord');
 if(!box)return;
 const old=read(K.active,null);box.hidden=old===null||!!active;
 if(old!==null&&!active){box.querySelector('span').textContent=C.validPending(old)?'未終了の記録：'+domainName(old.domain)+'（別タブで記録中、または復元待ち）':'未終了データの形式を確認できません。元データを保持しています。';}
}
async function recover(){
 if(!locks()){say('Web Locks対応ブラウザで開いてください。');return;}
 if(active){say('記録中です。先に終了してください。');return;}
 try{await locks().request(LOCK_RECORDING,{ifAvailable:true},async lock=>{
   if(!lock){say('別のタブで記録中です。そのタブで終了してください。');return;}
   const old=read(K.active,null);if(old===null){say('復元する記録はありません。');return;}
   if(!C.validPending(old)){say('未終了の記録を確認できません。データは削除していません。');return;}
   if(await finalize(old,old.checkpoint)&&write(K.active,null))say('最後に保存された時点までの記録を復元しました。');
 });}catch{say('記録の復元に失敗しました。データは保持されています。');}
 pendingInfo();if(screen==='home'||screen==='review')render();
}
async function startTimer(){
 if(active||starting||stopping)return;
 if(!locks()){say('記録にはWeb Locks対応ブラウザ（HTTPSまたはlocalhost）が必要です。');return;}
 starting=true;updateTimer();const domain=activeLabel(),nowScreen=screen;
 try{
  await new Promise((ready,reject)=>{
   locks().request(LOCK_RECORDING,{ifAvailable:true},async lock=>{
    if(!lock){say('別のタブで記録中です。そのタブで終了してください。');ready();return;}
    if(screen!==nowScreen||activeLabel()!==domain){ready();return;}
    if(read(K.active,null)!==null){say('未終了の記録があります。復元ボタンで確認してください。');pendingInfo();ready();return;}
    const now=Date.now(),bpm=screen==='metro'?metroPref().bpm:null;
    const session={id:uuid(),start:now,checkpoint:now,domain,bpm,bpmHistory:bpm?[{at:now,bpm}]:[]};
    if(!write(K.active,session)){ready();return;}
    active=session;
    await new Promise(release=>{releaseRecording=release;ready();});
   }).catch(reject);
  });
 }catch{say('記録を開始できませんでした。');}
 finally{starting=false;updateTimer();pendingInfo();}
}
async function stopTimer(){
 if(stopping)return stopping;
 if(!active)return true;
 const session=active,end=Math.max(session.start,Date.now());
 stopping=(async()=>{
  session.checkpoint=end;
  if(!write(K.active,session)||!await finalize(session,end))return false;
  elapsed+=end-session.start;active=null;
  const cleared=write(K.active,null);releaseRecording?.();releaseRecording=null;
  if(!cleared)say('記録は保存済みですが終了状態が残っています。復元で整理してください。');
  return true;
 })();updateTimer();
 try{return await stopping;}finally{stopping=null;updateTimer();pendingInfo();}
}
function checkpoint(){
 if(!active||stopping)return;
 const current=read(K.active,null);
 if(current?.id!==active.id){
  // A legacy/external write interrupted ownership; preserve in-memory session
  // and retry explicit stop rather than silently discarding elapsed time.
  say('記録の保存状態が変化しました。記録を終了して保存してください。');return;
 }
 active.checkpoint=Math.max(active.checkpoint,active.start,Date.now());write(K.active,active);
}
setInterval(updateTimer,250);setInterval(checkpoint,3000);
document.addEventListener('visibilitychange',()=>{if(document.hidden)checkpoint();});
window.addEventListener('pagehide',()=>{checkpoint();});
let screen='home',last=read(K.last,'metro'),metroInstrument='guitar',metroMenu='クロマチック';
const rawMetro=read(K.metro,{});const metroData={};for(const instrument of Object.keys(MENU_LABELS)){const v=rawMetro?.[instrument];if(!v||typeof v!=='object'||Array.isArray(v))continue;const menus={};for(const m of MENU_LABELS[instrument])if(Number.isInteger(v.menus?.[m])&&v.menus[m]>=30&&v.menus[m]<=300)menus[m]=v.menus[m];const sound=['click','8beat','half'].includes(v.sound)?v.sound:'click';metroData[instrument]={bpm:Number.isInteger(v.bpm)&&v.bpm>=30&&v.bpm<=300?v.bpm:80,beats:sound==='click'&&[2,3,4,6].includes(v.beats)?v.beats:4,sound,menus,lastMenu:MENU_LABELS[instrument].includes(v.lastMenu)?v.lastMenu:MENU_LABELS[instrument][0]};}const lastMetro=rawMetro?.lastInstrument;if(MENU_LABELS[lastMetro]){metroInstrument=lastMetro;metroMenu=MENU_LABELS[lastMetro].includes(metroData[lastMetro]?.lastMenu)?metroData[lastMetro].lastMenu:MENU_LABELS[lastMetro][0];}let metroRunning=false,metroGen=0,demoRunning=false,taps=[],q=null,questionTimer=null,drumSession=null,drumResult=null,drumPlayGen=0;
const PRAC=['metro','piano','guitar','sight','ear','drums'];
let pianoRoot=0,pianoChord='major',pianoArp=false,guitarRoot=9,guitarShape='E',guitarDegrees=true,dictRoot=0,dictType='major',drumBpm=80,drumType='all',drumVariant='8beat',drumBars=2;
let quizClef='treble',quizRange='staff',quizLimit=0;
const metroDefaults={bpm:80,beats:4,sound:'click',menus:{}};
function metroPref(){if(!metroData[metroInstrument])metroData[metroInstrument]={...metroDefaults,menus:{}};return metroData[metroInstrument];}
function saveMetro(){write(K.metro,metroData);}
function audioError(e){say(e?.message||'音声を再生できませんでした。');}
function stopAudio(){audio.stop();drumPlayGen++;metroGen++;metroRunning=false;demoRunning=false;drumSession=null;}
function resetQuiz(){clearTimeout(questionTimer);q=null;}
let routing=false;
async function navigate(target,focus=true,internal=false){
  if(!names[target])target='home';
  if(routing)return;
  if(active){routing=true;const okay=await stopTimer();routing=false;if(!okay)return;}
  stopAudio();resetQuiz();elapsed=0;drumResult=null;screen=target;
  if(PRAC.includes(target)){last=target;write(K.last,target);}
  if(!internal&&location.hash!=='#'+target)history.replaceState(null,'','#'+target);
  render();if(focus){root.focus({preventScroll:true});window.scrollTo(0,0);}
}
window.addEventListener('hashchange',()=>navigate(location.hash.slice(1),true,true));
window.addEventListener('storage',e=>{if(e.key===K.active)pendingInfo();});
function mascot(path,cls='mascot'){return config.mascot?'<img class="'+cls+'" src="assets/hoshiguga/'+path+'.png" alt="">':'';}
function heading(title,desc,domain=screen,practice=PRAC.includes(screen)){
 return '<section class="hero panel"><div><div class="eyebrow">OFF STUDIO / '+ESC(domain.toUpperCase())+'</div><h1>'+title+'</h1><p class="muted">'+desc+'</p>'+(practice?'<div class="row"><span class="timer" id="timerText">0:00</span><button id="toggleTimer">'+(active?'記録を終了':'記録開始')+'</button></div>':'')+'</div>'+mascot('menus/'+(menus[domain]||'metronome'))+'</section>';
}
function option(value,label,current){return '<option value="'+ESC(value)+'"'+(String(value)===String(current)?' selected':'')+'>'+ESC(label)+'</option>';}
function select(id,label,values,current){return '<label class="field"><span>'+label+'</span><select id="'+id+'">'+values.map(v=>option(v[0],v[1],current)).join('')+'</select></label>';}
function rootSelect(id,current){return select(id,'ルート',C.NOTES.map((v,i)=>[i,v]),current);}
function typeSelect(id,current){return select(id,'コード',Object.keys(C.CHORDS).map(t=>[t,({major:'メジャー',minor:'マイナー',dominant7:'7',minor7:'m7',major7:'M7'})[t]]),current);}
function number(id,label,min,max,value){return '<label class="field"><span>'+label+'</span><input id="'+id+'" type="number" min="'+min+'" max="'+max+'" value="'+value+'" inputmode="numeric"></label>';}
function bind(id,event,fn){document.querySelector('#'+id)?.addEventListener(event,fn);}
function change(id,fn){bind(id,'change',e=>fn(e.target.value));}
function click(id,fn){bind(id,'click',fn);}
function clamp(n,min,max,fallback){return Number.isFinite(+n)&&String(n).trim()!==''?Math.max(min,Math.min(max,Math.round(+n))):fallback;}
function weekData(){return C.totals(records());}
function render(){
 document.querySelectorAll('[data-nav]').forEach(b=>{const target=PRAC.includes(screen)&&screen!=='metro'?'home':screen;b.classList.toggle('on',b.dataset.nav===target);b.setAttribute('aria-current',b.dataset.nav===target?'page':'false');});
 if(screen==='home')home();else if(screen==='metro')metro();else if(screen==='piano')piano();else if(screen==='guitar')guitar();else if(screen==='sight'||screen==='ear')quiz();else if(screen==='drums')drums();else if(screen==='review')review();else if(screen==='dictionary')dictionary();else settings();
 root.insertAdjacentHTML('afterbegin','<aside class="panel warning" id="pendingRecord" hidden><div class="row spread"><span></span><button id="recoverRecord">最後の保存まで復元</button></div></aside>');root.insertAdjacentHTML('afterbegin','<aside class="panel warning" id="pendingOutcomes" hidden><div class="row spread"><span></span><button id="retryOutcomes">再保存</button></div></aside>');click('retryOutcomes',()=>flushOutcome());pendingOutcomes();click('recoverRecord',()=>recover());click('toggleTimer',()=>active?stopTimer():startTimer());updateTimer();pendingInfo();
}
function home(){
 const data=weekData(),total=Object.values(data.days).reduce((s,n)=>s+n,0);
 const cards=[['piano','コードと鍵盤'],['guitar','CAGED・指板'],['sight','五線譜を読む'],['ear','耳で音を当てる'],['drums','リズムを叩く']];
 root.innerHTML='<section class="panel hero"><div><div class="eyebrow">YOUR PRACTICE ROOM</div><h1>今日も、音を楽しもう。</h1><p class="muted">最近7日間の練習　<strong>'+showMinutes(total)+'</strong></p><button class="primary" id="resume">前回の続き '+ESC(names[PRAC.includes(last)?last:'metro'])+' →</button></div>'+mascot('reactions/welcome')+'</section><h2>楽器・実技</h2><div class="grid">'+cards.map(([id,sub])=>'<button class="menu-card" data-open="'+id+'"><div><strong>'+names[id]+'</strong><small>'+sub+'</small><small>7日間 '+showMinutes(data.domains[id]?.ms||0)+'</small></div>'+mascot('menus/'+menus[id],'')+'</button>').join('')+'<button class="menu-card" data-open="metro"><div><strong>メトロノーム</strong><small>毎日の基礎練習</small></div>'+mascot('menus/metronome','')+'</button></div><section class="panel"><h2>練習を、続けやすく。</h2><p class="muted">ログイン不要。データはこの端末だけに保存されます。各画面の「記録開始」で練習時間を測れます。</p></section>';
 click('resume',()=>navigate(PRAC.includes(last)?last:'metro'));root.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>navigate(b.dataset.open));
}
function metro(){
 const p=metroPref(),prev=p.menus?.[metroMenu];
 root.innerHTML=heading('メトロノーム','楽器ごとのBPM・音色・練習メニューを記憶します。')+'<section class="panel"><div class="row">'+select('instrument','楽器',[['guitar','ギター'],['piano','ピアノ'],['drums','ドラム']],metroInstrument)+select('menu','練習メニュー',MENU_LABELS[metroInstrument].map(v=>[v,v]),metroMenu)+'</div><p class="hint">このメニューの前回BPM：'+(prev||'未記録')+'</p><div class="center"><div class="tempo" id="tempo">'+p.bpm+'</div><span class="eyebrow">BEATS PER MINUTE</span><div class="beats">'+Array.from({length:p.beats},()=>'<i class="beat"></i>').join('')+'</div><div class="row" style="justify-content:center"><button id="minus">−</button>'+number('bpm','BPM',30,300,p.bpm)+'<button id="plus">＋</button><button id="tap">TAP</button></div></div><div class="row">'+select('beats','拍子（クリック）',[[2,'2/4'],[3,'3/4'],[4,'4/4'],[6,'6/4']],p.beats)+select('sound','音', [['click','クリック'],['8beat','ドラム 8ビート'],['half','ドラム ハーフタイム']],p.sound)+'</div><p class="hint">ドラムは4拍固定。音は開始ボタンを押した時だけ再生。</p><button class="primary" id="playMetro" style="width:100%;margin-top:12px">'+(metroRunning?'■ 停止':'▶ 再生')+'</button></section>';
 // Playback owns a generation so an old asynchronous resume cannot affect a new screen.
 if(p.sound!=='click')document.querySelector('#beats').disabled=true;
 async function scheduleMetro(){
  const gen=++metroGen;metroRunning=true;render();
  try{await audio.metronome({...metroPref(),onBeat:i=>{if(gen===metroGen&&screen==='metro')root.querySelectorAll('.beat').forEach((b,j)=>b.classList.toggle('on',i===j));}});}
  catch(e){if(gen===metroGen&&screen==='metro'){metroRunning=false;render();audioError(e);}}
 }
 const changed=()=>{saveMetro();if(metroRunning)void scheduleMetro();else render();};
 change('instrument',async v=>{if(!MENU_LABELS[v])return;if(active&&!await stopTimer()){render();return;}stopAudio();metroInstrument=v;metroData.lastInstrument=v;metroMenu=metroPref().lastMenu||MENU_LABELS[v][0];elapsed=0;taps=[];saveMetro();render();});
 change('menu',async v=>{if(!MENU_LABELS[metroInstrument].includes(v))return;if(active&&!await stopTimer()){render();return;}stopAudio();metroMenu=v;elapsed=0;p.lastMenu=v;saveMetro();render();});
 function setBpm(v){
  const bpm=clamp(v,30,300,p.bpm);if(bpm===p.bpm){render();return;}
  p.bpm=bpm;
  if(active){active.bpm=bpm;active.bpmHistory||=[];active.bpmHistory.push({at:Date.now(),bpm});checkpoint();}
  if(active||metroRunning){p.menus||={};p.menus[metroMenu]=bpm;}
  changed();
 }
 change('bpm',setBpm);click('minus',()=>setBpm(p.bpm-1));click('plus',()=>setBpm(p.bpm+1));
 click('tap',()=>{const now=performance.now();if(taps.length && now-taps.at(-1)>3000)taps=[];taps.push(now);taps=taps.slice(-6);const bpm=C.bpmFromTaps(taps);if(bpm)setBpm(bpm);say(bpm?'TAP '+bpm+' BPM':'もう一度タップ');});
 change('beats',v=>{if(p.sound!=='click')return;p.beats=[2,3,4,6].includes(+v)?+v:4;changed();});change('sound',v=>{if(!['click','8beat','half'].includes(v))return;p.sound=v;if(v!=='click')p.beats=4;changed();});
 click('playMetro',()=>{if(metroRunning){audio.stop();metroGen++;metroRunning=false;render();return;}p.menus||={};p.menus[metroMenu]=p.bpm;saveMetro();void scheduleMetro();});
}
function pianoKeys(mark=[],arp=false,base=60){
 const white=[];const black=[];let wi=0;
 for(let midi=base;midi<=base+24;midi++){const pc=C.mod(midi);const isBlack=[1,3,6,8,10].includes(pc);const highlight=mark.includes(midi);const n=mark.indexOf(midi);let label='<span class="keylabel">'+keyName(midi)+'</span>'+(highlight&&arp?'<span class="num">'+(n+1)+'</span>':'');const el='<button class="pkey '+(isBlack?'black ':'')+(highlight?'highlight':'')+'" data-midi="'+midi+'" aria-label="'+C.note(midi)+' '+(Math.floor(midi/12)-1)+'" '+(isBlack?'style="left:calc('+wi+' * (100% / 15) - 2.75%)"':'')+'>'+label+'</button>';if(isBlack)black.push(el);else {white.push(el);wi++;}}
 return '<div class="scroll"><div class="keys">'+white.join('')+black.join('')+'</div></div>';
}
function bindKeys(){root.querySelectorAll('[data-midi]').forEach(b=>b.onclick=async()=>{try{await audio.playNotes([+b.dataset.midi]);}catch(e){audioError(e);}});}
function piano(){
 const notes=C.chordMidi(pianoRoot,pianoChord,pianoArp);
 root.innerHTML=heading('ピアノ','コードを、鍵盤で見て・聴いて覚える。')+'<section class="panel"><div class="row">'+rootSelect('root',pianoRoot)+typeSelect('chord',pianoChord)+'</div><h2 style="margin-top:14px">'+C.NOTES[pianoRoot]+C.CHORD_LABEL[pianoChord]+'</h2><div class="row"><button id="harmony" class="'+(!pianoArp?'on':'')+'">和音</button><button id="arp" class="'+(pianoArp?'on':'')+'">アルペジオ</button><button class="primary" id="playChord">▶ お手本</button></div>'+pianoKeys(notes,pianoArp)+'<p class="hint">構成音：'+notes.map(keyName).join(' → ')+'</p></section>';
 change('root',v=>{pianoRoot=+v;render();});change('chord',v=>{pianoChord=v;render();});click('harmony',()=>{pianoArp=false;render();});click('arp',()=>{pianoArp=true;render();});click('playChord',()=>audio.playNotes(notes,pianoArp).catch(audioError));bindKeys();
}
function fretboard(rootPc,shape,degrees){
 return '<div class="scroll"><div class="fretboard"><div></div>'+Array.from({length:25},(_,i)=>'<span class="fg-head">'+i+'</span>').join('')+C.guitarScale(rootPc,shape).map((row,i)=>'<span class="fg-head">'+C.note(C.GUITAR[i])+'</span>'+row.map(f=>'<div class="fret"><i class="'+(!f.degree?'empty':f.active?'active':'')+' '+(f.degree==='R'?'root':['♭3','5'].includes(f.degree)?'chord':'')+'">'+(f.degree?(degrees?f.degree:C.note(f.midi)):'')+'</i></div>').join('')).join('')+'</div></div>';
}
function guitar(){
 const [a,b]=C.shapeRange(guitarRoot,guitarShape);
 root.innerHTML=heading('ギター','マイナー・ペンタトニックの位置を指板全体で確認。')+'<section class="panel"><div class="row">'+rootSelect('root',guitarRoot)+'<button id="rootDown">−半音</button><button id="rootUp">＋半音</button></div><p class="hint">CAGED：'+guitarShape+' 型の目安 '+a+'〜'+b+'フレット</p><div class="row">'+C.SHAPES.map(x=>'<button data-shape="'+x+'" class="'+(x===guitarShape?'on':'')+'">'+x+'</button>').join('')+'<button id="degree">'+(guitarDegrees?'度数を表示中':'音名を表示中')+'</button></div>'+fretboard(guitarRoot,guitarShape,guitarDegrees)+'<p class="hint">金＝ルート、緑＝♭3・5、青＝4・♭7。選択ポジションを強調。横にスクロールできます。</p></section>';
 change('root',v=>{guitarRoot=+v;render();});click('rootDown',()=>{guitarRoot=C.mod(guitarRoot-1);render();});click('rootUp',()=>{guitarRoot=C.mod(guitarRoot+1);render();});click('degree',()=>{guitarDegrees=!guitarDegrees;render();});root.querySelectorAll('[data-shape]').forEach(b=>b.onclick=()=>{guitarShape=b.dataset.shape;render();});
}
function quiz(){
 const ear=screen==='ear';
 if(!q)q={total:0,correct:0,wrong:[],target:null,answered:false,finished:false,pool:null};
 if(q.target===null&&!q.finished)nextQuestion(false);
 const qx=q,done=q.finished;
 let content=done?'<h2>結果 '+q.correct+' / '+q.total+'</h2><p class="muted">苦手：'+(q.wrong.length?[...new Set(q.wrong.map(x=>keyName(x.midi)))].join('・'):'なし')+'</p><div class="row"><button id="again" class="primary">もう一度</button><button id="weak" '+(!q.wrong.length?'disabled':'')+'>苦手な音だけ</button><button id="quizHome">ホーム</button></div>':(ear?'<div class="center"><button class="primary" id="listen">▶ 問題音を聴く</button> <button id="reference">基準のド</button></div><p class="hint">問題音を聴いてから答えてください。</p>':staff(q.target.clef,q.target.position))+'<div class="choices">'+(ear?C.NOTES.map((_,i)=>i):[0,2,4,5,7,9,11]).map(i=>'<button data-answer="'+i+'" '+(q.answered||(ear&&!q.heard)?'disabled':'')+'>'+keyName(i)+'</button>').join('')+'</div><div class="quiz-answer" aria-live="polite">'+(q.answered?'正解：'+keyName(q.target.midi)+'　'+(q.lastCorrect?'○ 正解！':'× もう一度'):'')+'</div>'+(q.answered?'<div class="quiz-result">'+mascot('reactions/'+(q.lastCorrect?'celebrate':'encourage'),'')+'<div class="row"><button id="correctSound">▶ 正解の音</button><button id="toPiano">鍵盤で確認</button><button id="toGuitar">指板で確認</button></div></div>':'')+'<p class="hint">現在 '+q.total+' / 10 問　'+q.correct+' 正解 '+(quizLimit?'・制限 '+quizLimit+'秒':'')+'</p><button class="primary" id="quizNext" '+(!q.answered?'disabled':'')+'>'+(q.total>=10?'結果を見る':'次の問題')+'</button>';
 root.innerHTML=heading(names[screen],ear?'聴いた単音の音名を当てます。':'音符を見て、音名を素早く答える練習。')+'<section class="panel">'+(!ear?'<div class="row">'+select('clef','出題',[['treble','ト音記号'],['bass','ヘ音記号'],['mix','まぜる']],quizClef)+select('range','範囲',[['staff','五線の中'],['ledger','加線を含む']],quizRange)+select('limit','制限時間',[[0,'なし'],[5,'5秒'],[10,'10秒'],[20,'20秒']],quizLimit)+'</div>':'<p class="hint">音域 C4〜B4 ／ 半音を含む</p>')+content+'</section>';
 const restart=()=>{resetQuiz();render();};change('clef',v=>{quizClef=v;restart();});change('range',v=>{quizRange=v;restart();});change('limit',v=>{quizLimit=+v;restart();});
 if(done){click('again',restart);click('weak',()=>{const pool=[...qx.wrong];resetQuiz();q={total:0,correct:0,wrong:[],target:null,answered:false,finished:false,pool};render();});click('quizHome',()=>navigate('home'));return;}
 if(ear){click('listen',()=>{const current=q;audio.playNotes([q.target.midi]).then(()=>{if(q===current){q.heard=true;render();}}).catch(audioError);});click('reference',()=>audio.playNotes([60]).catch(audioError));}
 root.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>answer(+b.dataset.answer));
 click('quizNext',()=>{if(!q.answered)return;if(q.total>=10){q.finished=true;render();}else nextQuestion(true);});
 click('correctSound',()=>audio.playNotes([q.target.midi]).catch(audioError));click('toPiano',()=>{pianoRoot=C.mod(q.target.midi);navigate('piano');});click('toGuitar',()=>{guitarRoot=C.mod(q.target.midi);navigate('guitar');});
}
function nextQuestion(doRender){
 if(!q)return;clearTimeout(questionTimer);const ear=screen==='ear';let target;
 if(q.pool?.length)target=q.pool[Math.floor(Math.random()*q.pool.length)];
 else if(ear)target={midi:60+Math.floor(Math.random()*12)};
 else{const clef=quizClef==='mix'?(Math.random()<.5?'treble':'bass'):quizClef;const position=quizRange==='ledger'?-2+Math.floor(Math.random()*13):Math.floor(Math.random()*9);target={clef,position,midi:C.sightMidi(clef,position)};}
 q.target=target;q.answered=false;q.heard=false;if(quizLimit&&!ear)questionTimer=setTimeout(()=>answer(null),quizLimit*1000);if(doRender)render();
}
function answer(n){
 if(!q||q.answered)return;clearTimeout(questionTimer);q.answered=true;q.lastCorrect=n===C.mod(q.target.midi);q.total++;if(q.lastCorrect)q.correct++;else q.wrong.push(q.target);
 const row={id:uuid(),date:C.dayKey(Date.now()),domain:screen,ms:0,correct:+q.lastCorrect,count:1,midi:q.target.midi};render();queueOutcome(row);
}
function staff(clef,pos){
 // bottom staff line y=140; each diatonic step 9px. Ledger lines on even positions.
 const y=140-pos*9;let l='';for(let i=0;i<5;i++)l+='<line x1="28" x2="396" y1="'+(140-i*18)+'" y2="'+(140-i*18)+'"/>';
 for(let p=-2;p>=pos;p-=2)l+='<line x1="194" x2="250" y1="'+(140-p*9)+'" y2="'+(140-p*9)+'"/>';
 for(let p=10;p<=pos;p+=2)l+='<line x1="194" x2="250" y1="'+(140-p*9)+'" y2="'+(140-p*9)+'"/>';
 return '<svg class="staff" viewBox="0 0 424 200" role="img" aria-label="'+(clef==='treble'?'ト音記号':'ヘ音記号')+'の音符"><g stroke="#182838" stroke-width="2">'+l+'</g><text x="30" y="139" font-size="86" fill="#182838">'+(clef==='treble'?'𝄞':'𝄢')+'</text><ellipse cx="220" cy="'+y+'" rx="12" ry="7" transform="rotate(-15 220 '+y+')" fill="#172838"/><line x1="'+(pos<4?231:209)+'" x2="'+(pos<4?231:209)+'" y1="'+y+'" y2="'+(y+(pos<4?-37:37))+'" stroke="#182838" stroke-width="2.5"/></svg>';
}
function drums(){
 const pads=[['crash','クラッシュ'],['ht','ハイタム'],['lt','ロータム'],['ride','ライド'],['hh','ハイハット'],['sn','スネア'],['floor','フロアタム'],['kick','キック']];
 root.innerHTML=heading('ドラム','8ビートを聴いて、叩いて、タイミングを確かめる。')+'<section class="panel"><div class="row">'+number('drumBpm','BPM',40,180,drumBpm)+select('drumType','練習パッド',[['all','全部'],['hh','ハイハットのみ'],['sn','スネアのみ'],['kick','キックのみ']],drumType)+select('drumVariant','パターン',[['8beat','8ビート'],['half','ハーフタイム']],drumVariant)+select('drumBars','小節',[[1,'1小節'],[2,'2小節']],drumBars)+'</div><div class="row" style="margin:12px 0"><button id="demo">'+(demoRunning?'■ お手本停止':'▶ お手本ループ')+'</button><button id="beginDrum" class="primary">'+(drumSession?'■ 中断':'叩いて判定')+'</button></div><p id="drumStatus" role="status">'+(drumSession?'開始音に合わせて叩く（終了までの入力のみ判定）':demoRunning?'お手本ループ中。練習パッドを変えても拍は継続します。':'パッドをタップすると音が鳴ります。')+'</p><div class="pads">'+pads.map(([id,label])=>'<button type="button" data-pad="'+id+'">'+label+'</button>').join('')+'</div><p class="hint">判定目安 ±110ms（テンポに応じて狭める）、良好 ±45ms。遅延補正 '+config.offset+'ms。実機の出力・タッチ遅延により数値が変わります。</p></section>'+(drumResult?drumResultHtml(drumResult):'');
 function abortDrum(gen){if(gen!==drumPlayGen||screen!=='drums')return;stopAudio();render();say('音声が停止したため、判定を中断しました。');}
 function startDemo(){
  stopAudio();const gen=++drumPlayGen;demoRunning=true;render();
  audio.loopPattern({bpm:drumBpm,getType:()=>drumType,getVariant:()=>drumVariant,onAbort:()=>abortDrum(gen)}).catch(e=>{if(gen!==drumPlayGen||screen!=='drums')return;stopAudio();render();audioError(e);});
 }
 if(drumSession)for(const id of ['drumBpm','drumType','drumVariant','drumBars','demo'])document.querySelector('#'+id).disabled=true;
 change('drumBpm',v=>{if(drumSession)return;drumBpm=clamp(v,40,180,drumBpm);drumResult=null;if(demoRunning)startDemo();else render();});
 change('drumType',v=>{if(drumSession)return;drumType=v;drumResult=null;render();});
 change('drumVariant',v=>{if(drumSession)return;drumVariant=v;drumResult=null;render();});
 change('drumBars',v=>{if(drumSession)return;drumBars=+v;drumResult=null;render();});
 click('demo',()=>{if(demoRunning){stopAudio();render();}else startDemo();});
 click('beginDrum',()=>{
  if(drumSession){stopAudio();render();return;}
  stopAudio();let gen=++drumPlayGen;drumResult=null;
  const bpm=drumBpm,bars=drumBars,type=drumType,variant=drumVariant,offset=config.offset;
  const session={start:null,hits:[],duration:bars*8*30000/bpm};drumSession=session;render();
  const live=()=>gen===drumPlayGen&&screen==='drums'&&drumSession===session;
  audio.playPattern({bpm,bars,type,variant,...C.rhythmWindow(offset),onStart:t=>{if(live())session.start=t;},
    onAbort:()=>abortDrum(gen),onFinish:()=>{
      if(!live())return;
      const exp=C.expectedHits(bpm,bars,type,variant);drumResult=C.scoreHits(exp,session.hits,offset,Math.min(110,Math.floor(15000/bpm)));
      queueOutcome({id:uuid(),date:C.dayKey(Date.now()),domain:'drums',ms:0,correct:drumResult.good,count:exp.length,bpm});drumSession=null;render();
    }
  }).catch(e=>{if(!live())return;stopAudio();render();audioError(e);});
 });
 root.querySelectorAll('[data-pad]').forEach(b=>{
  const tap=()=>{
   const pad=b.dataset.pad,session=drumSession,gen=drumPlayGen;
   if(session){if(session.start===null||!audio.ctx||audio.ctx.state!=='running')return;const time=(audio.ctx.currentTime-session.start)*1000;
     audio.drum(pad,audio.ctx.currentTime);if(C.hitInWindow(time,session.duration,config.offset))session.hits.push({pad,time});return;}
   audio.unlock().then(c=>{if(screen==='drums'&&gen===drumPlayGen&&c.state==='running')audio.drum(pad,c.currentTime);}).catch(e=>{if(screen==='drums'&&gen===drumPlayGen)audioError(e);});
  };
  b.addEventListener('pointerdown',e=>{e.preventDefault();tap();});b.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)tap();}});
 });
}
function drumResultHtml(r){const early=r.rows.filter(x=>x.status==='early').length,late=r.rows.filter(x=>x.status==='late').length,miss=r.rows.filter(x=>x.status==='miss').length;
 return '<section class="panel"><h2>判定結果</h2><div class="row"><span class="tag">良好 '+r.good+'</span><span class="tag">早い '+early+'</span><span class="tag">遅い '+late+'</span><span class="tag">抜け '+miss+'</span><span class="tag">余分 '+r.extras+'</span></div><p>'+ (miss?'まずBPMを10下げ、一種類のパッドから。':early>late?'早くなりがちです。クリックを聴いてから叩きましょう。':late>early?'遅れがちです。BPMを下げて確認しましょう。':'良い調子です。もう一度練習しましょう。')+'</p><div class="sheet"><table><thead><tr><th>時刻</th><th>パッド</th><th>結果</th></tr></thead><tbody>'+r.rows.map(x=>'<tr><td>'+Math.round(x.time)+'ms</td><td>'+({hh:'HH',sn:'SN',kick:'KICK'})[x.pad]+'</td><td>'+(x.error===null?'抜け':(x.error>0?'+':'')+Math.round(x.error)+'ms')+'</td></tr>').join('')+'</tbody></table></div></section>';
}
function domainName(v){if(typeof v!=='string')return '不明な記録';const [d,a,b]=v.split('/');return d==='metro'?'メトロノーム / '+(names[a]||a)+' / '+(b||''):(names[d]||d);}
function review(){
 const t=weekData(),max=Math.max(1,...Object.values(t.days)),total=Object.values(t.days).reduce((s,n)=>s+n,0);
 root.innerHTML=heading('ふり返り','日本時間、午前4時区切りの最近7日間。','review',false)+'<section class="panel"><div class="row spread"><h2>練習時間</h2><strong>'+showMinutes(total)+'</strong></div><div class="bar-chart">'+Object.entries(t.days).map(([d,ms])=>'<div class="bar-wrap"><span>'+showMinutes(ms)+'</span><div class="bar" style="height:'+Math.round(ms/max*75)+'%"></div><span>'+d.slice(5)+'</span></div>').join('')+'</div><p class="hint">— は練習時間の記録なし。問題への回答だけでも正答率は記録されます。</p></section><section class="panel"><h2>練習別</h2><ul class="list">'+(Object.keys(t.domains).length?Object.entries(t.domains).map(([d,v])=>'<li><span>'+ESC(domainName(d))+'</span><span>'+showMinutes(v.ms)+(v.count?' / '+ESC(Math.round(v.correct/v.count*100))+'% ('+ESC(v.correct)+'/'+ESC(v.count)+')':'')+'</span></li>').join(''):'<li>まだ記録がありません。</li>')+'</ul></section><section class="panel"><h2>最近の記録</h2><ul class="list">'+records().slice(-12).reverse().map(r=>'<li><span>'+ESC(r.date)+' '+ESC(domainName(r.domain||''))+'</span><span>'+showMinutes(r.ms)+(r.count?' '+ESC(r.correct)+'/'+ESC(r.count):'')+'</span></li>').join('')+'</ul></section>';
}
function dictionary(){
 const chord=C.chordMidi(dictRoot,dictType),voicing=C.guitarVoicing(dictRoot,dictType);
 root.innerHTML=heading('辞典','鍵盤とギターのコードの構成音を引く。','dictionary',false)+'<section class="panel"><div class="row">'+rootSelect('root',dictRoot)+typeSelect('chord',dictType)+'</div><h2 style="margin-top:14px">'+C.NOTES[dictRoot]+C.CHORD_LABEL[dictType]+'</h2><p class="hint">構成音：'+chord.map(keyName).join('・')+'</p><button class="primary" id="playChord">▶ コードを聴く</button>'+pianoKeys(chord)+'</section><section class="panel"><h2>ギター（E型移動フォーム）</h2><ul class="list">'+voicing.map((f,i)=>'<li><span>'+ (6-i)+'弦 '+C.note(C.GUITAR[5-i])+'</span><span>'+f+'フレット '+C.note(C.GUITAR[5-i]+f)+'</span></li>').join('')+'</ul></section>';
 change('root',v=>{dictRoot=+v;render();});change('chord',v=>{dictType=v;render();});click('playChord',()=>audio.playNotes(chord).catch(audioError));bindKeys();
}
function settings(){
 root.innerHTML=heading('設定','この端末だけの設定。','settings',false)+'<section class="panel"><label class="setting-line">ドレミ表記<input id="jp" type="checkbox" '+(config.jp?'checked':'')+'></label><label class="setting-line">星ぐがちゃんの応援<input id="mascot" type="checkbox" '+(config.mascot?'checked':'')+'></label><label class="setting-line">音量<input id="volume" type="range" min="0" max="100" value="'+Math.round(config.volume*100)+'"></label><div class="setting-line">'+number('offset','ドラム遅延補正（ms）',-300,300,config.offset)+'</div><p class="hint">遅延値は入力時刻から差し引きます。実機で調整してください。初回は静止画のみ。</p></section><section class="panel"><h2>データ</h2><p class="hint">記録のバックアップをJSONで書き出せます。復元・端末同期は今後の対応。ブラウザのデータ削除にはご注意ください。</p><button id="export">JSON書き出し</button></section>';
 const save=()=>write(K.settings,config);bind('jp','change',e=>{config.jp=e.target.checked;save();});bind('mascot','change',e=>{config.mascot=e.target.checked;save();});bind('volume','input',e=>{config.volume=+e.target.value/100;audio.setVolume(config.volume);save();});change('offset',v=>{config.offset=clamp(v,-300,300,0);save();render();});
 click('export',()=>{const blob=new Blob([JSON.stringify({version:1,settings:config,records:records(),unsaved:pendingOutcome,metro:metroData},null,2)],{type:'application/json'});const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download='off-studio-'+C.dayKey(Date.now())+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);});
}
document.querySelector('#settings').onclick=()=>navigate('settings');document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>navigate(b.dataset.nav));document.querySelector('.brand').onclick=e=>{e.preventDefault();navigate('home');};
navigate(location.hash.slice(1)||'home',false,true);
if('serviceWorker'in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>say('オフライン準備に失敗しました。'));
