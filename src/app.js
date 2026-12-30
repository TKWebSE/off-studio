import * as C from './core.js';
import {StudioAudio} from './audio.js';
const root=document.querySelector('#app'),toast=document.querySelector('#toast'),audio=new StudioAudio();
const prefix='offstudio.v1.';
const K={settings:prefix+'settings',records:prefix+'records',active:prefix+'active',last:prefix+'last',metro:prefix+'metro',state:prefix+'state'};
let storageFailed=false;
function say(s){toast.textContent=s;toast.style.display='block';clearTimeout(say.timer);say.timer=setTimeout(()=>toast.style.display='none',3500);}
function read(key,fallback){try{const x=localStorage.getItem(key);return x===null?fallback:JSON.parse(x);}catch{storageFailed=true;return fallback;}}
function write(key,value){try{if(storageFailed)throw new Error();localStorage.setItem(key,JSON.stringify(value));return true;}catch{say('端末への保存ができません。既存データを保持しています。設定をご確認ください。');return false;}}
const DEFAULT={jp:true,mascot:true,motion:true,lefty:false,volume:.4};
const OUTPUTS={speaker:'内蔵スピーカー',wired:'有線イヤホン',bluetooth:'Bluetooth'};
const rawConfig=read(K.settings,{});const config={...DEFAULT};for(const k of ['jp','mascot','motion','lefty'])if(typeof rawConfig?.[k]==='boolean')config[k]=rawConfig[k];
config.volume=Number.isFinite(rawConfig?.volume)?Math.max(0,Math.min(1,rawConfig.volume)):.4;
const clampOffset=v=>Math.max(-300,Math.min(300,Math.round(v)));
// Latency offsets are kept per audio output; v0.1 had a single value, which becomes the speaker value.
config.output=Object.hasOwn(OUTPUTS,rawConfig?.output)?rawConfig.output:'speaker';config.offsets={};config.calibrated={};
for(const o of Object.keys(OUTPUTS)){const v=rawConfig?.offsets?.[o];config.offsets[o]=Number.isFinite(v)?clampOffset(v):o==='speaker'&&Number.isFinite(rawConfig?.offset)?clampOffset(rawConfig.offset):0;config.calibrated[o]=rawConfig?.calibrated?.[o]===true;}
Object.defineProperty(config,'offset',{get(){return config.offsets[config.output];},enumerable:false});
audio.setVolume(config.volume);
const names={home:'ホーム',metro:'メトロノーム',piano:'ピアノ',guitar:'ギター',sight:'譜面',ear:'ソルフェージュ',drums:'ドラム',review:'ふり返り',dictionary:'辞典',settings:'設定',result:'練習の結果',calibrate:'遅延補正'};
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
function updateTimer(){const el=document.querySelector('#timerText');if(el)el.textContent=showTime(elapsed+(active?Math.max(0,Date.now()-active.start):0));const b=document.querySelector('#toggleTimer');if(b){b.classList.toggle('paused',!active);b.setAttribute('aria-label',active?'記録中。タップで一時停止':'一時停止中。タップで再開');b.disabled=starting||!!stopping;const d=b.querySelector('.dot');if(d)d.textContent=active?'●':'Ⅱ';}}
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
    const old=read(K.active,null);
    if(old!==null){if(C.validPending(old)&&await finalize(old,old.checkpoint)&&write(K.active,null))say('前回の記録を最後の保存時点まで復元しました。');else{say('未終了の記録を確認できません。データは保持しています。');pendingInfo();ready();return;}}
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
// Practice time is recorded automatically on practice screens (Issue #7):
// - pauses when the screen is hidden (screen off / app switch) unless sound is playing, and resumes on return
// - pauses after 30 min with no touch and no sound; any touch resumes
// - the chip pauses/resumes by hand; a hand pause holds until the screen changes
let lastActivity=Date.now(),userPaused=false,idlePaused=false,hiddenStop=false;
const soundPlaying=()=>metroRunning||demoRunning||!!drumSession||!!cal;
function autoStart(){if(PRAC.includes(screen)&&!userPaused&&!idlePaused&&!document.hidden&&!active&&!starting&&!stopping)void startTimer();}
for(const ev of ['pointerdown','keydown'])document.addEventListener(ev,e=>{lastActivity=Date.now();if(idlePaused&&!e.target.closest?.('#toggleTimer')){idlePaused=false;autoStart();}},true);
setInterval(()=>{if(soundPlaying())lastActivity=Date.now();if(active&&!stopping&&C.shouldIdlePause(lastActivity,Date.now(),soundPlaying())){idlePaused=true;void stopTimer().then(()=>say('30分間、操作も音もなかったので記録を一時停止しました。画面に触れると再開します。'));}},10000);
document.addEventListener('visibilitychange',()=>{if(document.hidden){checkpoint();if(active&&!soundPlaying()){hiddenStop=true;void stopTimer();}}else if(hiddenStop){hiddenStop=false;lastActivity=Date.now();autoStart();}});
window.addEventListener('pagehide',()=>{checkpoint();});
let screen='home',last=read(K.last,'metro'),metroInstrument='guitar',metroMenu='クロマチック';
const rawMetro=read(K.metro,{});const metroData={};for(const instrument of Object.keys(MENU_LABELS)){const v=rawMetro?.[instrument];if(!v||typeof v!=='object'||Array.isArray(v))continue;const menus={};for(const m of MENU_LABELS[instrument])if(Number.isInteger(v.menus?.[m])&&v.menus[m]>=30&&v.menus[m]<=300)menus[m]=v.menus[m];const sound=['click','8beat','half'].includes(v.sound)?v.sound:'click';metroData[instrument]={bpm:Number.isInteger(v.bpm)&&v.bpm>=30&&v.bpm<=300?v.bpm:80,beats:sound==='click'&&[2,3,4,6].includes(v.beats)?v.beats:4,sound,menus,lastMenu:MENU_LABELS[instrument].includes(v.lastMenu)?v.lastMenu:MENU_LABELS[instrument][0],countIn:[0,1,2].includes(v.countIn)?v.countIn:0,ramp:{every:[0,2,4,8].includes(v.ramp?.every)?v.ramp.every:0,step:[2,5,10].includes(v.ramp?.step)?v.ramp.step:5,max:Number.isInteger(v.ramp?.max)&&v.ramp.max>=30&&v.ramp.max<=300?v.ramp.max:160}};}const lastMetro=rawMetro?.lastInstrument;if(MENU_LABELS[lastMetro]){metroInstrument=lastMetro;metroMenu=MENU_LABELS[lastMetro].includes(metroData[lastMetro]?.lastMenu)?metroData[lastMetro].lastMenu:MENU_LABELS[lastMetro][0];}let metroRunning=false,metroGen=0,demoRunning=false,taps=[],q=null,questionTimer=null,drumSession=null,drumResult=null,drumPlayGen=0;
const PRAC=['metro','piano','guitar','sight','ear','drums'];
let pianoRoot=0,pianoChord='major',pianoArp=false,guitarRoot=9,guitarShape='E',guitarDegrees=true,dictRoot=0,dictType='major',drumBpm=80,drumType='all',drumVariant='8beat',drumBars=2;
let guitarWindow=0,guitarTone='acoustic',pianoMode='learn',pianoQuizType='note',guitarMode='learn',pianoTone='piano',pianoVertical=true,guitarVertical=true,quizClef='treble',quizRange='staff',quizLimit=0,quizAcc='none',earRange='mid',earWave='triangle',earReplays=0,earAutoRef=false;
let cal=null,calResult=null,lastResult=null;
// 「前回の続き」: per-screen choices are restored on launch. Nothing plays until a button is pressed.
const GUITAR_TONES={acoustic:'アコギ',nylon:'ナイロン弦',clean:'エレキ（クリーン）',drive:'エレキ（歪み）',guitar:'シンセ'};
// In landscape the screen is already wide, so the keyboard is always horizontal there.
const portrait=matchMedia('(orientation: portrait)');portrait.addEventListener?.('change',()=>{if(['piano','guitar'].includes(screen)||screen==='drums'&&!drumSession)render();});
const PIANO_TONES={piano:'ピアノ',epiano:'エレピ',organ:'オルガン',synth:'シンセ',soft:'やわらか'};
const slots = ['custom1','custom2','custom3'];
const beatKey = slot => prefix+'beat.'+slot;
const beats = new Map();
for (const slot of slots) {
  const grid = read(beatKey(slot),null);
  if (C.validGrid(grid)) beats.set(slot,grid);
}
const selectedBeat = () => beats.get(drumVariant) ?? drumVariant;
function judgeHint(){
  const windows=C.padWindows(drumBpm,drumType,selectedBeat());
  const narrow=DRUM_ROWS.filter(([pad])=>windows[pad]<45);
  return narrow.length ? 'OKは最大±45ms。'+narrow.map(([pad,label])=>label+'は約±'+windows[pad].toFixed(1)+'ms').join('、')+'。' : '±45ms以内がOK。';
}
function beatLabels(size) {
  return [1,2,3,4].flatMap(n=>size===16?[n,'e','&','a']:[n,'&']);
}
function editBeat() {
  const dialog = document.createElement('dialog');
  dialog.className = 'beat-editor';
  dialog.setAttribute('aria-labelledby','beat-title');
  const parts = [['hh','ハイハット'],['sn','スネア'],['kick','キック']];
  let grid = Array(C.stepsPerBar(selectedBeat())).fill(0);
  for (const {pad,step} of C.rhythmPattern('all',selectedBeat())) {
    grid[step] |= 1 << parts.findIndex(([id])=>id===pad);
  }
  const target = beats.has(drumVariant) ? drumVariant : slots.find(s=>!beats.has(s)) || slots[0];
  dialog.innerHTML = '<h2 id="beat-title">パターンを作る</h2><div class="resolution">'+
    '<button id="grid8">8ステップ</button><button id="grid16">16ステップ</button></div>'+
    '<p>4/4・1小節　数字は拍の頭、& は裏拍</p><div id="beatRows"></div>'+
    '<div class="row">'+select('beatSlot','保存先',slots.map((s,i)=>[s,'自作 '+(i+1)+(beats.has(s)?'（保存済み）':'（空き）')]),target)+
    '<button id="clearBeat">全てオフ</button></div><p role="status"></p>'+
    '<div class="row"><button id="cancelBeat">キャンセル</button><button class="primary" id="saveBeat">保存して使う</button></div>'+
    (beats.has(drumVariant)?'<button id="deleteBeat">編集中の自作 '+(slots.indexOf(drumVariant)+1)+' を削除</button>':'');
  root.append(dialog);
  const status = dialog.querySelector('[role=status]');
  const rows = dialog.querySelector('#beatRows');
  function drawGrid() {
    const labels = beatLabels(grid.length);
    for (const size of [8,16]) {
      const button = dialog.querySelector('#grid'+size);
      button.setAttribute('aria-pressed',String(size===grid.length));
      button.onclick = () => {
        if(size===grid.length)return;
        if(size===8 && grid.some((v,i)=>i%2 && v) &&
          !confirm('8ステップでは e・a の音が編集画面から消えます。保存済みの内容は上書きするまで変わりません。切り替えますか？'))return;
        grid = size===16 ? grid.flatMap(v=>[v,0]) : grid.filter((_,i)=>i%2===0);
        drawGrid();
      };
    }
    rows.innerHTML = parts.map(([,label])=>'<fieldset><legend>'+label+'</legend><div>'+
      labels.map((mark,j)=>'<button aria-label="'+label+' '+(1+Math.floor(j*4/grid.length))+'拍目 '+(typeof mark==='number'?'表':mark)+'">'+mark+'</button>').join('')+
      '</div></fieldset>').join('');
    rows.querySelectorAll('button').forEach((button,n)=>button.onclick=()=>{
      grid[n%grid.length] ^= 1<<Math.floor(n/grid.length);
      update();
    });
    update();
  }
  function update() {
    rows.querySelectorAll('button').forEach((button,n)=>{
      const on=grid[n%grid.length] & (1<<Math.floor(n/grid.length));
      button.setAttribute('aria-pressed',String(!!on));
    });
    const valid=C.validGrid(grid);
    dialog.querySelector('#saveBeat').disabled = !valid;
    status.textContent = valid ? 'この端末に保存します。' : '1つ以上のマスをオンにしてください。';
  }
  click('clearBeat',()=>{grid.fill(0);update();});
  click('cancelBeat',()=>dialog.close());
  const source=drumVariant;
  if(beats.has(source))click('deleteBeat',()=>{
    if(!confirm('自作 '+(slots.indexOf(source)+1)+' を削除し、編集を終了しますか？ 過去の判定記録は残ります。'))return;
    try {
      localStorage.removeItem(beatKey(source));
    } catch {
      status.textContent='削除できませんでした。端末の設定を確認してください。';
      return;
    }
    beats.delete(source);
    drumVariant='8beat';
    drumType='all';
    drumResult=null;
    dialog.close();
    render();
  });
  click('saveBeat',()=>{
    const slot = dialog.querySelector('#beatSlot').value;
    if (!slots.includes(slot) || !C.validGrid(grid)) return;
    if (beats.has(slot) && !confirm('自作 '+(slots.indexOf(slot)+1)+' を上書きしますか？')) return;
    if (!write(beatKey(slot),grid)) {
      status.textContent='保存できませんでした。端末の空き容量を確認してください。';
      return;
    }
    beats.set(slot,grid);
    drumVariant=slot;
    drumType='all';
    drumResult=null;
    dialog.close();
    render();
  });
  dialog.onclose=()=>dialog.remove();
  drawGrid();
  dialog.showModal();
}

const STATE_RULES={pianoRoot:v=>Number.isInteger(v)&&v>=0&&v<12,pianoChord:v=>Object.hasOwn(C.CHORDS,v),pianoArp:v=>typeof v==='boolean',pianoVertical:v=>typeof v==='boolean',pianoTone:v=>Object.hasOwn(PIANO_TONES,v),pianoMode:v=>['learn','quiz'].includes(v),guitarTone:v=>Object.hasOwn(GUITAR_TONES,v),guitarWindow:v=>[0,12].includes(v),pianoQuizType:v=>['note','chord'].includes(v),guitarMode:v=>['learn','quiz'].includes(v),guitarVertical:v=>typeof v==='boolean',guitarRoot:v=>Number.isInteger(v)&&v>=0&&v<12,guitarShape:v=>C.SHAPES.includes(v),guitarDegrees:v=>typeof v==='boolean',dictRoot:v=>Number.isInteger(v)&&v>=0&&v<12,dictType:v=>Object.hasOwn(C.CHORDS,v),drumBpm:v=>Number.isInteger(v)&&v>=40&&v<=180,drumType:v=>C.DRUM_TYPES.includes(v),drumVariant:v=>['8beat','half'].includes(v)||beats.has(v),drumBars:v=>[1,2].includes(v),quizClef:v=>['treble','bass','mix'].includes(v),quizRange:v=>['staff','ledger'].includes(v),quizLimit:v=>[0,5,10,20].includes(v),quizAcc:v=>['none','with'].includes(v),earRange:v=>['mid','wide'].includes(v),earWave:v=>['triangle','sine','square'].includes(v),earReplays:v=>[0,1,3].includes(v),earAutoRef:v=>typeof v==='boolean'};
function stateNow(){return {pianoRoot,pianoChord,pianoArp,pianoVertical,pianoTone,pianoMode,pianoQuizType,guitarMode,guitarTone,guitarWindow,guitarVertical,guitarRoot,guitarShape,guitarDegrees,dictRoot,dictType,drumBpm,drumType,drumVariant,drumBars,quizClef,quizRange,quizLimit,quizAcc,earRange,earWave,earReplays,earAutoRef};}
{const saved=read(K.state,{}),ok={};for(const [k,rule] of Object.entries(STATE_RULES))if(rule(saved?.[k]))ok[k]=saved[k];
 ({pianoRoot=pianoRoot,pianoChord=pianoChord,pianoArp=pianoArp,pianoVertical=pianoVertical,pianoTone=pianoTone,pianoMode=pianoMode,pianoQuizType=pianoQuizType,guitarMode=guitarMode,guitarTone=guitarTone,guitarWindow=guitarWindow,guitarVertical=guitarVertical,guitarRoot=guitarRoot,guitarShape=guitarShape,guitarDegrees=guitarDegrees,dictRoot=dictRoot,dictType=dictType,drumBpm=drumBpm,drumType=drumType,drumVariant=drumVariant,drumBars=drumBars,quizClef=quizClef,quizRange=quizRange,quizLimit=quizLimit,quizAcc=quizAcc,earRange=earRange,earWave=earWave,earReplays=earReplays,earAutoRef=earAutoRef}=ok);}
let savedState=JSON.stringify(stateNow());
function saveState(){const now=JSON.stringify(stateNow());if(now!==savedState&&write(K.state,stateNow()))savedState=now;}
const metroDefaults={bpm:80,beats:4,sound:'click',menus:{},countIn:0,ramp:{every:0,step:5,max:160}};
function metroPref(){if(!metroData[metroInstrument])metroData[metroInstrument]={...metroDefaults,menus:{},ramp:{...metroDefaults.ramp}};return metroData[metroInstrument];}
function saveMetro(){write(K.metro,metroData);}
function audioError(e){say(e?.message||'音声を再生できませんでした。');}
function stopAudio(){audio.stop();drumPlayGen++;metroGen++;metroRunning=false;demoRunning=false;drumSession=null;drumLive=null;}
function resetQuiz(){clearTimeout(questionTimer);q=null;}
let routing=false;
async function navigate(target,focus=true,internal=false){
  if(!names[target])target='home';
  if(routing)return;
  if(active){routing=true;const okay=await stopTimer();routing=false;if(!okay)return;}
  stopAudio();resetQuiz();pq=null;gq=null;elapsed=0;drumResult=null;cal=null;calResult=null;screen=target;userPaused=false;idlePaused=false;lastActivity=Date.now();
  if(PRAC.includes(target)){last=target;write(K.last,target);}
  if(!internal&&location.hash!=='#'+target)history.pushState(null,'','#'+target);
  render();if(focus){root.focus({preventScroll:true});window.scrollTo(0,0);}
  autoStart();
}
window.addEventListener('hashchange',()=>navigate(location.hash.slice(1),true,true));
// Android app: the back gesture goes to the previous screen; from home it leaves the app.
const nativeApp=window.Capacitor?.Plugins?.App;
nativeApp?.addListener?.('backButton',({canGoBack})=>{
 if(document.querySelector('.judge'))document.querySelector('.judge').remove();
 if(screen==='home')nativeApp.exitApp();else if(canGoBack)history.back();else navigate('home');
});
window.addEventListener('storage',e=>{if(e.key===K.active)pendingInfo();});
function mascot(path,cls='mascot'){return config.mascot?'<img class="'+cls+'" src="assets/hoshiguga/'+path+'.png" alt="">':'';}
// Slim title bar for every screen except home (the large banner with the character is home only).
// desc and art are kept in the signature for callers but no longer shown.
function heading(title,desc,domain=screen,practice=PRAC.includes(screen),art='menus/'+(menus[domain]||'metronome'),extra=''){
 return '<section class="topbar">'+(LAND.includes(screen)?'<button id="backHome" class="icon" aria-label="ホームへ">⌂</button>':'')+'<h1>'+mascot(art,'bar-mascot')+'<span>'+title+'</span></h1>'+extra+(practice?'<div class="topbar-actions"><button id="toggleTimer" class="chip"><span class="dot">●</span> <span class="timer" id="timerText">0:00</span></button><button id="finishPractice">練習を終える</button></div>':'')+'</section>';
}
async function finishPractice(){
 const from=screen,domain=activeLabel();if(active&&!await stopTimer())return;
 const quizDone=q&&q.total?{correct:q.correct,total:q.total}:null,drum=drumResult?{good:drumResult.good,count:drumResult.rows.length}:null;
 lastResult={from,domain,ms:elapsed,quiz:quizDone,drum,bpm:from==='metro'?metroPref().bpm:from==='drums'?drumBpm:null};
 await navigate('result');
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
// Instrument screens are landscape screens. In portrait the whole page is turned 90°
// (turn the phone to the right to read it); in landscape it shows as is.
const LAND=['piano','guitar','drums'];
function setStage(){
 const land=LAND.includes(screen),turned=land&&portrait.matches,b=document.body,d=document.documentElement.style;
 b.classList.toggle('stage',land);b.classList.toggle('stage-turned',turned);
 d.setProperty('--W',(turned?innerHeight:innerWidth)+'px');d.setProperty('--H',(turned?innerWidth:innerHeight)+'px');
}
addEventListener('resize',setStage);
// Instruments are held, not long-pressed: stop the browser's long-press (selection highlight, menu, vibration)
// on keys, frets and pads. Sound is driven by pointer events, which still fire.
const PLAYABLE='.pkey,.fret,.drum,.calpad';
document.addEventListener('touchstart',e=>{if(e.target.closest?.(PLAYABLE))e.preventDefault();},{passive:false});
document.addEventListener('contextmenu',e=>{if(e.target.closest?.(PLAYABLE)||document.body.classList.contains('stage'))e.preventDefault();});
document.addEventListener('selectstart',e=>{if(e.target.closest?.(PLAYABLE)||document.body.classList.contains('stage'))e.preventDefault();});
// Big right/wrong feedback shown over the screen for a moment (all quizzes).
function judgeFlash(ok,detail=''){
 document.querySelector('.judge')?.remove();
 const el=document.createElement('div');el.className='judge '+(ok?'ok':'ng');el.setAttribute('aria-hidden','true');
 el.innerHTML='<div class="judge-card">'+(config.mascot?'<img src="assets/hoshiguga/reactions/'+(ok?'celebrate':'encourage')+'.png" alt="">':'')+'<div class="judge-mark">'+(ok?'⭕':'❌')+'</div><b>'+(ok?'正解！':'ざんねん…')+'</b>'+(detail?'<small>'+ESC(detail)+'</small>':'')+'</div>';
 document.body.appendChild(el);setTimeout(()=>el.remove(),ok?1100:1500);
}
function render(){
 setStage();
 document.querySelectorAll('[data-nav]').forEach(b=>{const target=PRAC.includes(screen)&&screen!=='metro'?'home':screen;b.classList.toggle('on',b.dataset.nav===target);b.setAttribute('aria-current',b.dataset.nav===target?'page':'false');});
 if(screen==='home')home();else if(screen==='metro')metro();else if(screen==='piano')piano();else if(screen==='guitar')guitar();else if(screen==='sight'||screen==='ear')quiz();else if(screen==='drums')drums();else if(screen==='review')review();else if(screen==='dictionary')dictionary();else if(screen==='result')result();else if(screen==='calibrate')calibrate();else settings();
 root.insertAdjacentHTML('afterbegin','<aside class="panel warning" id="pendingRecord" hidden><div class="row spread"><span></span><button id="recoverRecord">最後の保存まで復元</button></div></aside>');root.insertAdjacentHTML('afterbegin','<aside class="panel warning" id="pendingOutcomes" hidden><div class="row spread"><span></span><button id="retryOutcomes">再保存</button></div></aside>');click('retryOutcomes',()=>flushOutcome());pendingOutcomes();click('recoverRecord',()=>recover());click('backHome',()=>navigate('home'));click('toggleTimer',()=>{if(active){userPaused=true;void stopTimer();}else{userPaused=false;idlePaused=false;void startTimer();}});click('finishPractice',()=>finishPractice());updateTimer();pendingInfo();saveState();
}
function resumeDetail(s){return s==='metro'?names[metroInstrument]+'・'+metroMenu+'・'+metroPref().bpm+' BPM':s==='piano'?C.NOTES[pianoRoot]+C.CHORD_LABEL[pianoChord]+(pianoArp?'・アルペジオ':''):s==='guitar'?C.NOTES[guitarRoot]+'・'+guitarShape+'型':s==='sight'?({treble:'ト音',bass:'ヘ音',mix:'まぜる'})[quizClef]:s==='drums'?drumBpm+' BPM':'';}
const routineKey = prefix+'routine';
let routineDay;
function mountRoutine() {
  const panel = document.createElement('section');
  panel.className = 'panel routine';
  root.querySelector('.home-hero').after(panel);
  const instruments = ['guitar','piano','drums'].map(key => [key,names[key]]);
  const choices = key => MENU_LABELS[key].map(v => [v,v]);
  panel.innerHTML = '<div class="row"><h2>今日やること</h2><strong id="plan-count"></strong></div>'+
    '<div id="plan-list"></div><details><summary>＋ 練習を追加</summary><form class="row">'+
    select('plan-instrument','楽器',instruments,'guitar')+
    select('plan-menu','練習メニュー',choices('guitar'),'クロマチック')+
    '<label class="field">目安（分）<input type="number" required min="1" max="180" value="10"></label>'+
    '<button class="primary">登録</button></form></details>'+
    '<small class="muted">毎日 午前4時（日本時間）に完了チェックをリセット</small>';
  const list = panel.querySelector('#plan-list');
  const details = panel.querySelector('details');
  const instrument = panel.querySelector('#plan-instrument');
  const menu = panel.querySelector('#plan-menu');
  instrument.onchange = () => menu.replaceChildren(...choices(instrument.value).map(([v])=>new Option(v,v)));
  const today = () => C.dayKey(Date.now());
  function current() {
    return C.dailyPlan(read(routineKey,[]), today(), MENU_LABELS);
  }
  function save(rows) {
    if (!write(routineKey,rows)) return false;
    draw();
    return true;
  }
  function draw() {
    routineDay = today();
    const {rows,next} = current();
    const completed = rows.filter(r=>r.done).length;
    panel.querySelector('#plan-count').textContent = rows.length ? completed+' / '+rows.length+' 完了' : '';
    list.innerHTML = (!rows.length ? '<p>毎日続けたい練習を登録しよう。</p>' :
      next < 0 ? '<p>今日の練習はすべて完了！</p>' : '') + rows.map((r,i)=>{
      const label = names[r.instrument]+'・'+r.menu+' '+r.minutes+'分';
      return '<div class="plan-item"><label><input type="checkbox" '+(r.done?'checked':'')+'>'+
        '<span>'+(i===next?'<small>次にやること</small>':'')+label+'</span></label>'+
        '<button aria-label="'+label+'を始める">始める</button><button aria-label="'+label+'を削除">削除</button></div>';
    }).join('');
    list.querySelectorAll('.plan-item').forEach((el,i)=>{
      const item = rows[i];
      const box = el.querySelector('input');
      const [start,remove] = el.querySelectorAll('button');
      box.onchange = () => {
        if (routineDay !== today()) return draw();
        item.done = box.checked ? today() : null;
        if (!save(rows)) draw();
        list.querySelectorAll('input')[i]?.focus({preventScroll:true});
      };
      start.onclick = () => {
        metroInstrument = metroData.lastInstrument = item.instrument;
        metroMenu = metroPref().lastMenu = item.menu;
        taps = [];
        saveMetro();
        navigate('metro');
      };
      remove.onclick = () => {
        if (confirm(names[item.instrument]+'・'+item.menu+'を毎日の予定から削除しますか？ 練習記録は残ります。'))
          save(rows.filter((_,index)=>index!==i));
      };
    });
  }
  details.open = !current().rows.length;
  panel.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const minutes = panel.querySelector('input[type=number]').valueAsNumber;
    if (save([...current().rows,{instrument:instrument.value,menu:menu.value,minutes,done:null}]))
      details.open = false;
  };
  panel.refreshPlan = draw;
  draw();
}
function refreshPlanDay() {
  if (screen==='home' && routineDay!==C.dayKey(Date.now())) root.querySelector('.routine')?.refreshPlan();
}
setInterval(refreshPlanDay,1000);
document.addEventListener('visibilitychange',refreshPlanDay);
window.addEventListener('storage',e=>{
  if (e.key===routineKey) root.querySelector('.routine')?.refreshPlan();
});

function home(){
 queueMicrotask(()=>click('settings',()=>navigate('settings')));
 const data=weekData(),total=Object.values(data.days).reduce((s,n)=>s+n,0);
 const cards=[['piano','コードと鍵盤'],['guitar','CAGED・指板'],['sight','五線譜を読む'],['ear','耳で音を当てる'],['drums','リズムを叩く']];
 root.innerHTML='<section class="panel hero home-hero"><button id="settings" class="icon gear" aria-label="設定">⚙</button><div><div class="eyebrow"><img src="assets/icon-192.png" width="36" height="36" alt=""> Off Studio</div><h1>今日も、音を楽しもう。</h1><div class="practice-total"><span>最近7日間の練習</span><strong>'+showMinutes(total)+'</strong><span class="practice-caption">小さな積み重ねを、音に。</span></div><button class="primary" id="resume">前回の続き '+ESC(names[PRAC.includes(last)?last:'metro'])+'<small class="resume-detail">'+ESC(resumeDetail(PRAC.includes(last)?last:'metro'))+'</small> →</button></div>'+mascot('reactions/welcome')+'</section><div class="home-section"><div class="eyebrow">PRACTICE MENU</div><h2>楽器・実技</h2><p class="muted">今日は何を練習する？</p></div><div class="grid practice-grid">'+cards.map(([id,sub])=>'<button class="menu-card" data-open="'+id+'"><div><strong>'+names[id]+'</strong><small>'+sub+'</small><small>7日間 '+showMinutes(data.domains[id]?.ms||0)+'</small></div>'+mascot('menus/'+menus[id],'')+'</button>').join('')+'<button class="menu-card" data-open="metro"><div><strong>メトロノーム</strong><small>毎日の基礎練習</small></div>'+mascot('menus/metronome','')+'</button></div><section class="panel"><h2>練習を、続けやすく。</h2><p class="muted">ログイン不要。データはこの端末だけに保存されます。練習画面を開くと練習時間を自動で記録します（右上の ● をタップで一時停止）。</p></section>';
 mountRoutine();
 click('resume',()=>navigate(PRAC.includes(last)?last:'metro'));root.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>navigate(b.dataset.open));
}
function metro(){
 const p=metroPref(),prev=p.menus?.[metroMenu];
 root.innerHTML=heading('メトロノーム','楽器ごとのBPM・音色・練習メニューを記憶します。')+'<section class="panel metro-panel"><div class="row">'+select('instrument','楽器',[['guitar','ギター'],['piano','ピアノ'],['drums','ドラム']],metroInstrument)+select('menu','練習メニュー',MENU_LABELS[metroInstrument].map(v=>[v,v]),metroMenu)+'</div><p class="hint">このメニューの前回BPM：'+(prev||'未記録')+'</p><div class="center tempo-display"><div class="tempo" id="tempo">'+p.bpm+'</div><span class="eyebrow">BEATS PER MINUTE</span><div class="beats">'+Array.from({length:p.beats},()=>'<i class="beat"></i>').join('')+'</div><div class="row" style="justify-content:center"><button id="minus">−</button>'+number('bpm','BPM',30,300,p.bpm)+'<button id="plus">＋</button><button id="tap">TAP</button></div></div><button class="primary" id="playMetro" style="width:100%;margin-top:12px">'+(metroRunning?'■ 停止':'▶ 再生')+'</button><div class="row">'+select('beats','拍子（クリック）',[[2,'2/4'],[3,'3/4'],[4,'4/4'],[6,'6/4']],p.beats)+select('sound','音', [['click','クリック'],['8beat','ドラム 8ビート'],['half','ドラム ハーフタイム']],p.sound)+'</div><div class="row">'+select('countIn','カウントイン',[[0,'なし'],[1,'1小節'],[2,'2小節']],p.countIn||0)+select('rampEvery','テンポアップ',[[0,'しない'],[2,'2小節ごと'],[4,'4小節ごと'],[8,'8小節ごと']],p.ramp?.every||0)+select('rampStep','上げ幅',[[2,'+2'],[5,'+5'],[10,'+10']],p.ramp?.step||5)+number('rampMax','上限BPM',30,300,p.ramp?.max||160)+'</div><p class="hint">ドラムは4拍固定。音は再生ボタンを押した時だけ鳴ります。テンポアップ中も保存されるのは開始BPMです。</p></section>';
 // Playback owns a generation so an old asynchronous resume cannot affect a new screen.
 if(p.sound!=='click')document.querySelector('#beats').disabled=true;
 async function scheduleMetro(){
  const gen=++metroGen;metroRunning=true;render();
  const pr=metroPref(),ramp=pr.ramp?.every?pr.ramp:null;
  try{await audio.metronome({...pr,ramp,onBeat:(i,counting)=>{if(gen!==metroGen||screen!=='metro')return;root.querySelectorAll('.beat').forEach((b,j)=>{b.classList.toggle('on',i===j);b.classList.toggle('count',counting&&i===j);});if(i===0&&config.motion){const m=root.querySelector('.hero .mascot');if(m){m.classList.remove('bob');void m.offsetWidth;m.classList.add('bob');}}},
   onBpm:bpm=>{if(gen!==metroGen||screen!=='metro')return;const t=root.querySelector('#tempo');if(t)t.textContent=bpm;if(active){active.bpm=bpm;active.bpmHistory||=[];active.bpmHistory.push({at:Date.now(),bpm});checkpoint();}}});}
  catch(e){if(gen===metroGen&&screen==='metro'){metroRunning=false;render();audioError(e);}}
 }
 const changed=()=>{saveMetro();if(metroRunning)void scheduleMetro();else render();};
 change('instrument',async v=>{if(!MENU_LABELS[v])return;if(active&&!await stopTimer()){render();return;}stopAudio();metroInstrument=v;metroData.lastInstrument=v;metroMenu=metroPref().lastMenu||MENU_LABELS[v][0];elapsed=0;taps=[];saveMetro();render();autoStart();});
 change('menu',async v=>{if(!MENU_LABELS[metroInstrument].includes(v))return;if(active&&!await stopTimer()){render();return;}stopAudio();metroMenu=v;elapsed=0;p.lastMenu=v;saveMetro();render();autoStart();});
 function setBpm(v){
  const bpm=clamp(v,30,300,p.bpm);if(bpm===p.bpm){render();return;}
  p.bpm=bpm;
  if(active){active.bpm=bpm;active.bpmHistory||=[];active.bpmHistory.push({at:Date.now(),bpm});checkpoint();}
  if(active||metroRunning){p.menus||={};p.menus[metroMenu]=bpm;}
  changed();
 }
 change('bpm',setBpm);click('minus',()=>setBpm(p.bpm-1));click('plus',()=>setBpm(p.bpm+1));
 click('tap',()=>{const now=performance.now();if(taps.length && now-taps.at(-1)>3000)taps=[];taps.push(now);taps=taps.slice(-6);const bpm=C.bpmFromTaps(taps);if(bpm)setBpm(bpm);say(bpm?'TAP '+bpm+' BPM':'もう一度タップ');});
 change('countIn',v=>{p.countIn=[0,1,2].includes(+v)?+v:0;changed();});change('rampEvery',v=>{p.ramp||={...metroDefaults.ramp};p.ramp.every=[0,2,4,8].includes(+v)?+v:0;changed();});change('rampStep',v=>{p.ramp||={...metroDefaults.ramp};p.ramp.step=[2,5,10].includes(+v)?+v:5;changed();});change('rampMax',v=>{p.ramp||={...metroDefaults.ramp};p.ramp.max=clamp(v,30,300,160);changed();});
 change('beats',v=>{if(p.sound!=='click')return;p.beats=[2,3,4,6].includes(+v)?+v:4;changed();});change('sound',v=>{if(!['click','8beat','half'].includes(v))return;p.sound=v;if(v!=='click')p.beats=4;changed();});
 click('playMetro',()=>{if(metroRunning){audio.stop();metroGen++;metroRunning=false;render();return;}p.menus||={};p.menus[metroMenu]=p.bpm;saveMetro();void scheduleMetro();});
}
// Keyboard from `base` for `octaves` octaves (plus the top C). The piano screens use C3–C6.
function pianoKeys(mark=[],arp=false,base=60,vertical=false,octaves=2){
 const white=[];const black=[];let wi=0;
 for(let midi=base;midi<=base+12*octaves;midi++){const pc=C.mod(midi);const isBlack=[1,3,6,8,10].includes(pc);const highlight=mark.includes(midi);const n=mark.indexOf(midi);let label='<span class="keylabel">'+keyName(midi)+'</span>'+(highlight&&arp?'<span class="num">'+(n+1)+'</span>':'');const el='<button class="pkey '+(isBlack?'black ':'')+(highlight?'highlight':'')+'" data-midi="'+midi+'" data-wave="'+pianoTone+'" aria-label="'+C.note(midi)+' '+(Math.floor(midi/12)-1)+'" '+(isBlack?(vertical?'style="bottom:calc('+wi+' * (100% / var(--w)) - (100% / var(--w)) * .3)"':'style="left:calc('+wi+' * (100% / var(--w)) - (100% / var(--w)) * .41)"'):'')+'>'+label+'</button>';if(isBlack)black.push(el);else {white.push(el);wi++;}}
 const w=' style="--w:'+white.length+'"';
 return vertical?'<div class="keys vertical"'+w+' role="group" aria-label="鍵盤（下が低い音）">'+white.join('')+black.join('')+'</div>':'<div class="scroll"><div class="keys"'+w+'>'+white.join('')+black.join('')+'</div></div>';
}
// Keys sound for as long as they are held (touch, mouse or Space/Enter). Several keys can be held at once.
function bindKeys(){root.querySelectorAll('[data-midi]').forEach(b=>{
 const midi=+b.dataset.midi,held=new Map();
 const down=id=>{if(held.has(id))return;const p=audio.noteOn(midi,b.dataset.wave||'triangle');held.set(id,p);b.classList.add('pressed');p.catch(e=>{held.delete(id);b.classList.remove('pressed');audioError(e);});};
 const up=id=>{const p=held.get(id);if(!p)return;held.delete(id);if(!held.size)b.classList.remove('pressed');p.then(h=>audio.noteOff(h)).catch(()=>{});};
 b.addEventListener('pointerdown',e=>{e.preventDefault();try{b.setPointerCapture(e.pointerId);}catch{}down(e.pointerId);});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(ev,e=>up(e.pointerId));
 b.addEventListener('keydown',e=>{if((e.key===' '||e.key==='Enter')&&!e.repeat){e.preventDefault();down('key');}});
 b.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter')up('key');});
 b.addEventListener('blur',()=>up('key'));
 b.addEventListener('contextmenu',e=>e.preventDefault());
});}
function piano(){
 const top=heading('ピアノ','',undefined,undefined,undefined,modeTabs(pianoMode));if(pianoMode==='quiz'){pianoQuiz(top);return;}
 const notes=C.chordMidi(pianoRoot,pianoChord,pianoArp);
 root.innerHTML=top+'<section class="land-panel" style="--chrome:150px"><div class="land-controls">'+rootSelect('root',pianoRoot)+typeSelect('chord',pianoChord)+select('tone','音色',Object.entries(PIANO_TONES),pianoTone)+'<div class="chordname"><b>'+C.NOTES[pianoRoot]+C.CHORD_LABEL[pianoChord]+'</b><small>'+notes.map(keyName).join('・')+'</small></div><button id="harmony" class="'+(!pianoArp?'on':'')+'">和音</button><button id="arp" class="'+(pianoArp?'on':'')+'">アルペジオ</button><button class="primary" id="playChord">▶ お手本</button></div>'+pianoKeys(notes,pianoArp,48,false,3)+'</section>';
 change('root',v=>{pianoRoot=+v;render();});change('chord',v=>{pianoChord=v;render();});click('harmony',()=>{pianoArp=false;render();});click('arp',()=>{pianoArp=true;render();});click('playChord',()=>audio.playNotes(notes,pianoArp,pianoTone).catch(audioError));change('tone',v=>{if(!Object.hasOwn(PIANO_TONES,v))return;pianoTone=v;render();audio.playNotes([60],false,v).catch(()=>{});});click('keysDir',()=>{pianoVertical=!pianoVertical;render();});bindModeTabs(v=>pianoMode=v);bindKeys();
}
function fretCell(f,stringNo,fret){return '<button type="button" class="fret" data-string="'+stringNo+'" data-fret="'+fret+'" data-midi="'+f.midi+'" data-wave="'+guitarTone+'" aria-label="'+C.note(f.midi)+'、'+stringNo+'弦'+fret+'フレット"><i class="'+(!f.degree?'empty':f.active?'active':'')+' '+(f.degree==='R'?'root':['♭3','5'].includes(f.degree)?'chord':'')+'">'+(f.degree?(guitarDegrees?f.degree:C.note(f.midi)):'')+'</i></button>';}
// Turned board: read it with the phone turned to the right, like a guitar diagram
// (nut on the left, 6th string at the bottom). Left-handed mirrors it (nut on the right).
// On screen: 1st string in the left column, 6th on the right, fret 0 at the bottom; text is rotated.
function fretboardVertical(rootPc,shape,blank=false){
 const rows=blankRows(C.guitarScale(rootPc,shape),blank),order=[0,1,2,3,4,5],marks=[3,5,7,9,12,15,17,19,21,24];
 const frets=Array.from({length:25},(_,j)=>config.lefty?j:24-j);
 const names=order.map(i=>'<span class="fg-head"><b>'+C.note(C.GUITAR[i])+'<small>'+(i+1)+'弦</small></b></span>').join('')+'<span></span>';
 let h='<div class="fretboard vertical'+(config.lefty?' lefty-v':'')+'">'+(config.lefty?names:'');
 for(const j of frets)h+=order.map(i=>fretCell(rows[i][j],i+1,j)).join('')+'<span class="fg-num'+(marks.includes(j)?' mark':'')+'"><b>'+j+'</b></span>';
 return h+(config.lefty?'':names)+'</div>';
}
const blankRows=(rows,blank)=>blank?rows.map(r=>r.map(f=>({...f,degree:null,active:false}))):rows;
// from/to choose the frets shown (the landscape screens show 13 frets at a time so they are big enough to press).
function fretboard(rootPc,shape,degrees,blank=false,from=0,to=24){
 const span=Array.from({length:to-from+1},(_,k)=>from+k),marks=[3,5,7,9,12,15,17,19,21,24];
 return '<div class="scroll"><div class="fretboard'+(config.lefty?' lefty':'')+'" style="--n:'+span.length+'"><div></div>'+span.map(i=>'<span class="fg-head'+(marks.includes(i)?' mark':'')+'">'+i+'</span>').join('')+blankRows(C.guitarScale(rootPc,shape),blank).map((row,i)=>'<span class="fg-head">'+C.note(C.GUITAR[i])+'</span>'+span.map(j=>fretCell(row[j],i+1,j)).join('')).join('')+'</div></div>';
}
function windowBtn(){return '<button id="fretWin">'+(guitarWindow?'12〜24f':'0〜12f')+' ⇄</button>';}
function bindGuitarTone(){click('fretWin',()=>{guitarWindow=guitarWindow?0:12;render();});change('gtone',v=>{if(!Object.hasOwn(GUITAR_TONES,v))return;guitarTone=v;render();audio.noteOn(52,v).then(h=>setTimeout(()=>audio.noteOff(h),700)).catch(()=>{});});}
function guitar(){
 const top=heading('ギター','',undefined,undefined,undefined,modeTabs(guitarMode));if(guitarMode==='quiz'){guitarQuiz(top);return;}
 const [a,b]=C.shapeRange(guitarRoot,guitarShape);
 root.innerHTML=top+'<section class="land-panel guitar-panel" style="--chrome:112px"><div class="land-controls one-row">'+rootSelect('root',guitarRoot)+'<button id="rootDown">−半音</button><button id="rootUp">＋半音</button><span class="caged">CAGED'+C.SHAPES.map(x=>'<button data-shape="'+x+'" class="'+(x===guitarShape?'on':'')+'">'+x+'</button>').join('')+'<small>'+a+'〜'+b+'f</small></span><button id="degree">'+(guitarDegrees?'度数':'音名')+'</button><button id="lefty" class="'+(config.lefty?'on':'')+'">左利き</button>'+select('gtone','音色',Object.entries(GUITAR_TONES),guitarTone)+windowBtn()+'</div>'+fretboard(guitarRoot,guitarShape,guitarDegrees,false,guitarWindow,guitarWindow+12)+'<p class="legend"><i class="root"></i>ルート <i class="chord"></i>♭3・5 <i class="active"></i>4・♭7</p></section>';
 change('root',v=>{guitarRoot=+v;render();});click('rootDown',()=>{guitarRoot=C.mod(guitarRoot-1);render();});click('rootUp',()=>{guitarRoot=C.mod(guitarRoot+1);render();});click('degree',()=>{guitarDegrees=!guitarDegrees;render();});click('lefty',()=>{config.lefty=!config.lefty;write(K.settings,config);render();});click('boardDir',()=>{guitarVertical=!guitarVertical;render();});bindModeTabs(v=>guitarMode=v);bindGuitarTone();bindKeys();root.querySelectorAll('[data-shape]').forEach(b=>b.onclick=()=>{guitarShape=b.dataset.shape;render();});
}
// ---- Piano / guitar quiz modes ---------------------------------------------------------------
// Piano: 単音 = press the named note; コード = press every note of the chord, then check.
// Guitar: press the named note on the given string. 10 questions; each answer is saved like the other quizzes.
let pq=null,gq=null;
function modeTabs(mode){return '<div class="seg"><button id="modeLearn" class="'+(mode==='learn'?'on':'')+'">見て覚える</button><button id="modeQuiz" class="'+(mode==='quiz'?'on':'')+'">クイズ</button></div>';}
function bindModeTabs(set){click('modeLearn',()=>{set('learn');render();});click('modeQuiz',()=>{set('quiz');render();});}
function quizDone(state,again,learn){
 const weak=[...new Set(state.wrong)];
 return '<div class="result-view"><div class="result-stats"><div class="stat"><span>正解</span><strong>'+state.correct+' / '+state.total+'</strong></div><div class="stat"><span>苦手</span><strong style="font-size:1.2rem">'+(weak.length?ESC(weak.join('・')):'なし')+'</strong></div></div><div class="result-actions"><button class="primary big" id="'+again+'">もう一度</button><button class="big" id="'+learn+'">見て覚える</button></div></div>';
}
function quizHeader(state,text){return '<div class="quiz-q"><span class="muted">'+(state.total+1)+' / 10</span><h2>'+text+'</h2></div>';}
function saveQuizAnswer(domain,ok,midi){queueOutcome({id:uuid(),date:C.dayKey(Date.now()),domain,ms:0,correct:+ok,count:1,midi});}
function nextPianoQ(){
 const pc=Math.floor(Math.random()*12),types=Object.keys(C.CHORDS);
 pq.target=pianoQuizType==='chord'?{kind:'chord',root:pc,type:types[Math.floor(Math.random()*types.length)]}:{kind:'note',pc};
 pq.sel=new Set();pq.answered=false;
}
function pianoQuiz(top){
 if(!pq||pq.kind!==pianoQuizType)pq={kind:pianoQuizType,total:0,correct:0,wrong:[],target:null,sel:new Set(),answered:false,finished:false};
 if(!pq.target&&!pq.finished)nextPianoQ();
 const t=pq.target,label=t&&t.kind==='chord'?C.NOTES[t.root]+C.CHORD_LABEL[t.type]:'';
 const controls=select('pqType','出題',[['note','単音'],['chord','コード']],pianoQuizType)+select('tone','音色',Object.entries(PIANO_TONES),pianoTone);
 root.innerHTML=top+'<section class="land-panel" style="--chrome:150px">'+(pq.finished?'<div class="land-controls">'+controls+'</div>'+quizDone(pq,'pqAgain','pqLearn'):'<div class="land-controls">'+controls+quizHeader(pq,t.kind==='note'?'「'+ESC(keyName(t.pc))+'」を押して':ESC(label)+' の音を全部押して')
  +(t.kind==='chord'?'<button id="pqCheck" class="primary">答え合わせ</button><button id="pqClear">選び直す</button>':'')
  +'<p id="pqMsg" class="quiz-msg" role="status"></p><button id="pqNext" class="primary" hidden>次へ ▶</button></div>'+pianoKeys([],false,48,false,3))+'</section>';
 bindModeTabs(v=>pianoMode=v);
 change('pqType',v=>{pianoQuizType=v==='chord'?'chord':'note';pq=null;render();});
 change('tone',v=>{if(!Object.hasOwn(PIANO_TONES,v))return;pianoTone=v;render();});
 click('keysDir',()=>{pianoVertical=!pianoVertical;render();});
 click('pqAgain',()=>{pq=null;render();});click('pqLearn',()=>{pianoMode='learn';pq=null;render();});
 if(pq.finished)return;
 bindKeys();
 const keys=[...root.querySelectorAll('.pkey')],paint=()=>keys.forEach(k=>k.classList.toggle('selected',pq.sel.has(C.mod(+k.dataset.midi))));
 const answerPcs=t.kind==='chord'?new Set(C.chordMidi(t.root,t.type,false).map(x=>C.mod(x))):new Set([t.pc]);
 const finish=ok=>{
  pq.answered=true;pq.total++;if(ok)pq.correct++;else pq.wrong.push(t.kind==='chord'?label:keyName(t.pc));
  saveQuizAnswer('piano',ok,60+(t.kind==='chord'?t.root:t.pc));
  if(ok&&t.kind==='chord')setTimeout(()=>audio.playNotes(C.chordMidi(t.root,t.type,false),false,pianoTone).catch(()=>{}),200);
  keys.forEach(k=>{const pc=C.mod(+k.dataset.midi);k.classList.toggle('answer',answerPcs.has(pc));k.classList.toggle('wrong',pq.sel.has(pc)&&!answerPcs.has(pc));});
  judgeFlash(ok,ok?'':'正解は '+[...answerPcs].map(pc=>keyName(pc)).join('・'));
  const m=root.querySelector('#pqMsg');m.className='quiz-msg '+(ok?'ok':'ng');m.textContent=ok?'正解！':'ざんねん。正解は '+[...answerPcs].map(pc=>keyName(pc)).join('・');
  root.querySelector('#pqNext').hidden=false;for(const id of ['pqCheck','pqClear'])if(root.querySelector('#'+id))root.querySelector('#'+id).disabled=true;
 };
 keys.forEach(k=>k.addEventListener('pointerdown',()=>{if(pq.answered)return;const pc=C.mod(+k.dataset.midi);
  if(t.kind==='note'){pq.sel=new Set([pc]);finish(pc===t.pc);return;}
  if(pq.sel.has(pc))pq.sel.delete(pc);else pq.sel.add(pc);paint();}));
 click('pqClear',()=>{pq.sel=new Set();paint();});
 click('pqCheck',()=>{if(pq.answered||!pq.sel.size)return;finish(pq.sel.size===answerPcs.size&&[...pq.sel].every(pc=>answerPcs.has(pc)));});
 click('pqNext',()=>{if(pq.total>=10)pq.finished=true;else nextPianoQ();render();});
}
function nextGuitarQ(){gq.target={string:Math.floor(Math.random()*6),pc:Math.floor(Math.random()*12)};gq.answered=false;}
function guitarQuiz(top){
 if(!gq)gq={total:0,correct:0,wrong:[],target:null,answered:false,finished:false};
 if(!gq.target&&!gq.finished)nextGuitarQ();
 const t=gq.target,controls=select('gtone','音色',Object.entries(GUITAR_TONES),guitarTone)+'<button id="lefty" class="'+(config.lefty?'on':'')+'">左利き</button>'+windowBtn();
 root.innerHTML=top+'<section class="land-panel guitar-panel" style="--chrome:112px">'+(gq.finished?'<div class="land-controls one-row">'+controls+'</div>'+quizDone(gq,'gqAgain','gqLearn'):'<div class="land-controls one-row">'+quizHeader(gq,(t.string+1)+'弦の「'+ESC(C.note(t.pc))+'」を押さえて')+'<p id="gqMsg" class="quiz-msg" role="status">光っている弦のどこかを押します</p><button id="gqNext" class="primary" hidden>次へ ▶</button>'+controls+'</div>'+fretboard(guitarRoot,guitarShape,guitarDegrees,true,guitarWindow,guitarWindow+12))+'</section>';
 bindModeTabs(v=>guitarMode=v);bindGuitarTone();
 click('lefty',()=>{config.lefty=!config.lefty;write(K.settings,config);render();});click('boardDir',()=>{guitarVertical=!guitarVertical;render();});
 click('gqAgain',()=>{gq=null;render();});click('gqLearn',()=>{guitarMode='learn';gq=null;render();});
 if(gq.finished)return;
 bindKeys();
 const cells=[...root.querySelectorAll('.fret')];cells.forEach(c=>c.classList.toggle('ts',+c.dataset.string===t.string+1));
 cells.forEach(c=>c.addEventListener('pointerdown',()=>{
  if(gq.answered)return;const ok=+c.dataset.string===t.string+1&&C.mod(+c.dataset.midi)===t.pc;
  gq.answered=true;gq.total++;if(ok)gq.correct++;else gq.wrong.push((t.string+1)+'弦'+C.note(t.pc));saveQuizAnswer('guitar',ok,C.GUITAR[t.string]+C.mod(t.pc-C.GUITAR[t.string]));
  cells.forEach(x=>{if(+x.dataset.string===t.string+1&&C.mod(+x.dataset.midi)===t.pc){const i=x.querySelector('i');i.className='active root';i.textContent=C.note(t.pc);}});
  if(!ok)c.classList.add('wrongpick');
  judgeFlash(ok,ok?'':'金色の位置が '+C.note(t.pc));
  const m=root.querySelector('#gqMsg');m.className='quiz-msg '+(ok?'ok':'ng');m.textContent=ok?'正解！':'ざんねん。金色の位置が「'+C.note(t.pc)+'」です';
  root.querySelector('#gqNext').hidden=false;
 }));
 click('gqNext',()=>{if(gq.total>=10)gq.finished=true;else nextGuitarQ();render();});
}
function quiz(){
 const ear=screen==='ear';
 if(!q)q={total:0,correct:0,wrong:[],target:null,answered:false,finished:false,pool:null};
 if(q.target===null&&!q.finished)nextQuestion(false);
 const qx=q,done=q.finished;
 let content=done?'<h2>結果 '+q.correct+' / '+q.total+'</h2><p class="muted">苦手：'+(q.wrong.length?[...new Set(q.wrong.map(x=>keyName(x.midi)))].join('・'):'なし')+'</p><div class="row"><button id="again" class="primary">もう一度</button><button id="weak" '+(!q.wrong.length?'disabled':'')+'>苦手な音だけ</button><button id="quizHome">ホーム</button></div>':(ear?'<div class="center"><button class="primary" id="listen" '+(earReplays&&q.plays>earReplays?'disabled':'')+'>▶ 問題音を聴く</button> <button id="reference">基準のド</button></div><p class="hint">問題音を聴いてから答えてください。'+(earReplays?'　聴き直し 残り'+Math.max(0,earReplays-Math.max(0,q.plays-1))+'回':'')+'</p>':staff(q.target.clef,q.target.position,q.target.accidental||0))+'<div class="center"><button id="replayNote">♪ もう一度</button></div>'+'<div class="choices">'+(ear||quizAcc==='with'?C.NOTES.map((_,i)=>i):[0,2,4,5,7,9,11]).map(i=>'<button data-answer="'+i+'" class="'+(q.answered?(i===C.mod(q.target.midi)?'right':i===q.chosen?'wrongpick':''):'')+'" '+(!q.answered&&ear&&!q.heard?'disabled':'')+'>'+keyName(i)+'</button>').join('')+'</div><div class="quiz-answer" aria-live="polite">'+(q.answered?'正解：'+keyName(q.target.midi)+'　'+(q.lastCorrect?'○ 正解！':'× もう一度'):'')+'</div>'+(q.answered?'<div class="quiz-result">'+mascot('reactions/'+(q.lastCorrect?'celebrate':'encourage'),'')+'<div class="row"><button id="correctSound">▶ 正解の音</button><button id="toPiano">鍵盤で確認</button><button id="toGuitar">指板で確認</button></div></div>':'')+'<p class="hint">現在 '+q.total+' / 10 問　'+q.correct+' 正解 '+(quizLimit?'・制限 '+quizLimit+'秒':'')+'</p><button class="primary" id="quizNext" '+(!q.answered?'disabled':'')+'>'+(q.total>=10?'結果を見る':'次の問題')+'</button>';
 root.innerHTML=heading(names[screen],ear?'聴いた単音の音名を当てます。':'音符を見て、音名を素早く答える練習。')+'<section class="panel">'+(!ear?'<div class="row">'+select('clef','出題',[['treble','ト音記号'],['bass','ヘ音記号'],['mix','まぜる']],quizClef)+select('range','範囲',[['staff','五線の中'],['ledger','加線を含む']],quizRange)+select('limit','制限時間',[[0,'なし'],[5,'5秒'],[10,'10秒'],[20,'20秒']],quizLimit)+select('acc','臨時記号',[['none','なし'],['with','♯・♭を含む']],quizAcc)+'</div>'+(quizAcc==='with'?'<p class="hint">♭は同じ音の♯で答えます（例：E♭ → D♯）。</p>':''):'<div class="row">'+select('earRange','音域',[['mid','C4〜B4'],['wide','C3〜B5']],earRange)+select('earWave','音色',[['triangle','やわらか'],['sine','純音'],['square','はっきり']],earWave)+select('earReplays','聴き直し',[[0,'何度でも'],[1,'1回まで'],[3,'3回まで']],earReplays)+select('earRef','基準のド',[['manual','ボタンで鳴らす'],['auto','毎回先に鳴らす']],earAutoRef?'auto':'manual')+'</div><p class="hint">半音を含む12音から出題。音名（オクターブは問わない）で答えます。</p>')+content+'</section>';
 const restart=()=>{resetQuiz();render();};change('clef',v=>{quizClef=v;restart();});change('range',v=>{quizRange=v;restart();});change('limit',v=>{quizLimit=+v;restart();});change('acc',v=>{quizAcc=v==='with'?'with':'none';restart();});change('earRange',v=>{earRange=v==='wide'?'wide':'mid';restart();});change('earWave',v=>{earWave=['sine','square'].includes(v)?v:'triangle';render();});change('earReplays',v=>{earReplays=[1,3].includes(+v)?+v:0;render();});change('earRef',v=>{earAutoRef=v==='auto';render();});
 if(done){click('again',restart);click('weak',()=>{const pool=[...qx.wrong];resetQuiz();q={total:0,correct:0,wrong:[],target:null,answered:false,finished:false,pool};render();});click('quizHome',()=>navigate('home'));return;}
 if(ear){click('listen',()=>{const current=q;if(earReplays&&q.plays>earReplays)return;q.plays=(q.plays||0)+1;audio.playNotes(earAutoRef?[60,q.target.midi]:[q.target.midi],earAutoRef,earWave).then(()=>{if(q===current){q.heard=true;render();}}).catch(audioError);});click('reference',()=>audio.playNotes([60],false,earWave).catch(audioError));}
 // 譜面: each answer button plays its own note (nearest octave to the question), then answers.
 root.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>{const n=+b.dataset.answer;
  // After answering, the buttons just play their note so the answer can be compared by ear.
  if(q?.answered){let m=q.target.midi-C.mod(q.target.midi)+n;if(m-q.target.midi>6)m-=12;else if(q.target.midi-m>6)m+=12;audio.playNotes([m],false,ear?earWave:'triangle').catch(()=>{});return;}
  if(!ear&&q?.target){let m=q.target.midi-C.mod(q.target.midi)+n;if(m-q.target.midi>6)m-=12;else if(q.target.midi-m>6)m+=12;audio.playNotes([m]).catch(()=>{});}answer(n);});
 click('replayNote',()=>audio.playNotes([q.target.midi]).catch(audioError));
 click('quizNext',()=>{if(!q.answered)return;if(q.total>=10){q.finished=true;render();}else nextQuestion(true);});
 click('correctSound',()=>audio.playNotes([q.target.midi],false,ear?earWave:'triangle').catch(audioError));click('toPiano',()=>{pianoRoot=C.mod(q.target.midi);navigate('piano');});click('toGuitar',()=>{guitarRoot=C.mod(q.target.midi);navigate('guitar');});
}
function nextQuestion(doRender){
 if(!q)return;clearTimeout(questionTimer);const ear=screen==='ear';let target;
 if(q.pool?.length)target=q.pool[Math.floor(Math.random()*q.pool.length)];
 else if(ear)target={midi:(earRange==='wide'?48+Math.floor(Math.random()*36):60+Math.floor(Math.random()*12))};
 else{const clef=quizClef==='mix'?(Math.random()<.5?'treble':'bass'):quizClef;const position=quizRange==='ledger'?-2+Math.floor(Math.random()*13):Math.floor(Math.random()*9);const acc=quizAcc==='with'&&Math.random()<.4?(Math.random()<.5?1:-1):0;target=C.sightTarget(clef,position,acc);}
 q.target=target;q.answered=false;q.heard=false;q.plays=0;if(quizLimit&&!ear)questionTimer=setTimeout(()=>answer(null),quizLimit*1000);if(doRender)render();
 // 譜面: the note sounds once when it appears (replay with 「♪ もう一度」).
 if(!ear)audio.playNotes([target.midi]).catch(()=>{});
}
function answer(n){
 if(!q||q.answered)return;clearTimeout(questionTimer);q.answered=true;q.chosen=n;q.lastCorrect=n===C.mod(q.target.midi);
 judgeFlash(q.lastCorrect,q.lastCorrect?'':'正解は '+keyName(q.target.midi));
 // 正解したら正解の音を鳴らす（譜面はボタン自体がその音を鳴らすので、ソルフェージュだけ）
 if(q.lastCorrect&&screen==='ear')audio.playNotes([q.target.midi],false,earWave).catch(()=>{});q.total++;if(q.lastCorrect)q.correct++;else q.wrong.push(q.target);
 const row={id:uuid(),date:C.dayKey(Date.now()),domain:screen,ms:0,correct:+q.lastCorrect,count:1,midi:q.target.midi};render();queueOutcome(row);
}
function staff(clef,pos,acc=0){
 // bottom staff line y=140; each diatonic step 9px. Ledger lines on even positions.
 const y=140-pos*9;let l='';for(let i=0;i<5;i++)l+='<line x1="28" x2="396" y1="'+(140-i*18)+'" y2="'+(140-i*18)+'"/>';
 for(let p=-2;p>=pos;p-=2)l+='<line x1="194" x2="250" y1="'+(140-p*9)+'" y2="'+(140-p*9)+'"/>';
 for(let p=10;p<=pos;p+=2)l+='<line x1="194" x2="250" y1="'+(140-p*9)+'" y2="'+(140-p*9)+'"/>';
 return '<svg class="staff" viewBox="0 0 424 200" role="img" aria-label="'+(clef==='treble'?'ト音記号':'ヘ音記号')+'の音符'+(acc?(acc>0?'（シャープ）':'（フラット）'):'')+'"><g stroke="#182838" stroke-width="2">'+l+'</g><text x="30" y="139" font-size="86" fill="#182838">'+(clef==='treble'?'𝄞':'𝄢')+'</text>'+(acc?'<text x="186" y="'+(y+9)+'" font-size="30" fill="#182838">'+(acc>0?'♯':'♭')+'</text>':'')+'<ellipse cx="220" cy="'+y+'" rx="12" ry="7" transform="rotate(-15 220 '+y+')" fill="#172838"/><line x1="'+(pos<4?231:209)+'" x2="'+(pos<4?231:209)+'" y1="'+y+'" y2="'+(y+(pos<4?-37:37))+'" stroke="#182838" stroke-width="2.5"/></svg>';
}
// ---- Drums ---------------------------------------------------------------------------------
// Portrait kit seen from the drummer's seat. Positions: centre x/y in % of the kit box, size in % of its width.
// Kit as seen from the drummer's seat on a landscape view: x/y = centre in % of width/height, d = size in % of height.
// In portrait the kit is drawn turned 90° (read it with the phone turned to the right); on a landscape screen it is upright.
const KIT=[['crash','クラッシュ',15,20,44,'cym'],['ht','ハイタム',38,22,30,'tom'],['lt','ロータム',57,22,30,'tom'],['ride','ライド',85,22,48,'cym'],['hh','ハイハット',11,56,38,'cym'],['sn','スネア',31,64,40,'snare'],['floor','フロアタム',79,63,44,'tom'],['kick','キック',55,80,42,'kick']];
const DRUM_ROWS=[['hh','HH'],['sn','SN'],['kick','BD']];
let drumLive=null;
function flashPad(pad,cls,ms=170){const el=root.querySelector('[data-pad="'+pad+'"]');if(!el)return;el.classList.remove(cls);void el.offsetWidth;el.classList.add(cls);clearTimeout(el['_'+cls]);el['_'+cls]=setTimeout(()=>el.classList.remove(cls),ms);}
function markStep(i){const size=C.stepsPerBar(selectedBeat());root.querySelectorAll('.seq [data-step]').forEach(c=>c.classList.toggle('now',+c.dataset.step===i%size));}
function popLabel(pad,text,kind){const el=root.querySelector('[data-pad="'+pad+'"]');if(!el)return;const s=document.createElement('span');s.className='pop '+kind;s.textContent=text;el.appendChild(s);setTimeout(()=>s.remove(),650);}
// Brings the status, pattern and the whole kit into view while playing.
function showKit(){}
function drums(){
 const pattern=C.rhythmPattern(drumType,selectedBeat()),running=!!drumSession;
 const turned=false,steps=beatLabels(C.stepsPerBar(selectedBeat())),has=(pad,i)=>pattern.some(e=>e.pad===pad&&e.step===i);
 const cell=(pad,i)=>'<span data-step="'+i+'" class="seq-cell '+(has(pad,i)?'on '+pad:'')+'"></span>';
 // Turned pattern: steps run bottom→top, HH/SN/BD left→right (reads normally with the phone turned right).
 const seq='<div class="seq'+(steps.length===16?' sixteenths':'')+'" aria-label="パターン"><span></span>'+
   steps.map((n,i)=>'<span class="seq-head" data-step="'+i+'">'+n+'</span>').join('')+
   DRUM_ROWS.map(([pad,label])=>'<span class="seq-label">'+label+'</span>'+steps.map((_,i)=>cell(pad,i)).join('')).join('')+'</div>';
 const kit='<div class="kit'+(turned?' turned':' upright')+'">'+KIT.map(([id,label,x,y,d,kind])=>'<button type="button" class="drum '+kind+(pattern.some(e=>e.pad===id)?' used':'')+(id==='kick'&&config.mascot?' has-art':'')+'" data-pad="'+id+'" style="'+(turned?'left:'+y+'%;top:'+(100-x)+'%;width:'+d+'%':'left:'+x+'%;top:'+y+'%;width:'+(d*.75)+'%')+'" aria-label="'+label+'">'+(id==='kick'&&config.mascot?mascot('menus/drums','kick-art'):'')+'<span class="drum-label">'+label+'</span></button>').join('')+'</div>';
 const status=running?(drumLive?.count?'<span class="count">'+drumLive.count+'</span>':'光ったパッドを叩いて！'):demoRunning?'お手本中：光ったパッドがその音です':'① お手本で聴いて見る → ② 「叩いて判定」';
 const live=drumLive?'<div class="live"><span class="good">OK '+drumLive.good+'</span><span class="early">早い '+drumLive.early+'</span><span class="late">遅い '+drumLive.late+'</span><span class="extra">余分 '+drumLive.extra+'</span></div>':'';
 root.innerHTML=heading('ドラム','お手本で光るパッドを覚えて、同じタイミングで叩く。')+'<section class="land-panel drum-land"><div class="drum-side">'
  +'<div class="drum-controls"><div class="bpm-step"><button id="bpmDown" aria-label="BPMを5下げる">−</button><div><strong id="bpmVal">'+drumBpm+'</strong><small>BPM</small></div><button id="bpmUp" aria-label="BPMを5上げる">＋</button></div>'
  +'<div class="row">'+select('drumVariant','パターン',[['8beat','8ビート'],['half','ハーフタイム'],...slots.flatMap((s,i)=>beats.has(s)?[[s,'自作 '+(i+1)+'・'+beats.get(s).length]]:[])],drumVariant)+select('drumType','叩くパッド',[['all','全部'],['hh','ハイハットだけ'],['sn','スネアだけ'],['kick','キックだけ'],['hh+sn','ハイハット＋スネア'],['hh+kick','ハイハット＋キック'],['sn+kick','ハイハット以外']],drumType)+select('drumBars','長さ',[[1,'1小節'],[2,'2小節']],drumBars)+'</div></div>'
  +'<button style="order:7" id="editBeat" '+(running||demoRunning?'disabled':'')+'>パターンを作る・編集</button>'
  +'<div class="drum-actions"><button id="demo" class="big'+(demoRunning?' on':'')+'">'+(demoRunning?'■ お手本を止める':'▶ お手本')+'</button><button id="beginDrum" class="big primary'+(running?' on':'')+'">'+(running?'■ 中断':'🥁 叩いて判定')+'</button></div>'
  +'<div class="drum-status" id="drumStatus" role="status">'+status+'</div>'+live+seq
  +'<p class="hint">4カウントのあと、光るパッドを叩きます。'+judgeHint()+'遅延補正 '+config.offset+'ms</p>'+(config.calibrated[config.output]?'':'<p class="warning">遅延補正が未計測（早い・遅いは目安）<button id="toCal">計測する</button></p>')+'</div>'+kit+'</section>'+(drumResult?drumResultHtml(drumResult):'');
 click('editBeat',editBeat);
 if(!pattern.length && !running){
   root.querySelector('#beginDrum').disabled=true;
   root.querySelector('#demo').disabled=!demoRunning;
   root.querySelector('#drumStatus').textContent='選択したパッドに音がありません。「全部」に切り替えてください。';
 }
 click('toCal',()=>navigate('calibrate'));
 const onStep=(i,pads)=>{if(screen!=='drums')return;markStep(i);for(const p of pads)flashPad(p,'cue',Math.min(260,120000/(drumBpm*C.stepsPerBar(selectedBeat()))));};
 function abortDrum(gen){if(gen!==drumPlayGen||screen!=='drums')return;stopAudio();drumLive=null;render();say('音声が停止したため、判定を中断しました。');}
 function startDemo(){
  stopAudio();drumLive=null;const gen=++drumPlayGen;demoRunning=true;render();showKit();
  audio.loopPattern({bpm:drumBpm,getType:()=>drumType,getVariant:selectedBeat,onStep,onAbort:()=>abortDrum(gen)}).catch(e=>{if(gen!==drumPlayGen||screen!=='drums')return;stopAudio();render();audioError(e);});
 }
 for(const id of ['drumVariant','drumType','drumBars','bpmDown','bpmUp','demo'])if(running)document.querySelector('#'+id).disabled=true;
 const setBpm=v=>{if(drumSession)return;drumBpm=clamp(v,40,180,drumBpm);drumResult=null;if(demoRunning)startDemo();else render();};
 click('bpmDown',()=>setBpm(drumBpm-5));click('bpmUp',()=>setBpm(drumBpm+5));
 change('drumType',v=>{if(drumSession)return;drumType=v;drumResult=null;render();});
 change('drumVariant',v=>{if(drumSession)return;drumVariant=v;drumResult=null;render();});
 change('drumBars',v=>{if(drumSession)return;drumBars=+v;drumResult=null;render();});
 click('demo',()=>{if(demoRunning){stopAudio();render();}else startDemo();});
 click('beginDrum',()=>{
  if(drumSession){stopAudio();drumLive=null;render();return;}
  stopAudio();let gen=++drumPlayGen;drumResult=null;
  const bpm=drumBpm,bars=drumBars,type=drumType,variant=selectedBeat(),offset=config.offset,tol=C.padWindows(bpm,type,variant);
  const patternLog={variantId:drumVariant,steps:C.stepsPerBar(variant),type,bars,...(Array.isArray(variant)?{grid:[...variant]}:{})};
  const exp=C.expectedHits(bpm,bars,type,variant);
  const session={start:null,hits:[],duration:bars*240000/bpm,exp,used:new Set(),tol};drumSession=session;drumLive={count:4,good:0,early:0,late:0,extra:0};render();showKit();
  const live=()=>gen===drumPlayGen&&screen==='drums'&&drumSession===session;
  audio.playPattern({bpm,bars,type,variant,countIn:4,...C.rhythmWindow(offset),onStart:t=>{if(live())session.start=t;},
    onCount:n=>{if(!live())return;drumLive.count=n;const s=root.querySelector('#drumStatus');if(s)s.innerHTML='<span class="count">'+n+'</span>';},
    onStep:(i,pads)=>{if(!live())return;if(i===0){drumLive.count=0;const s=root.querySelector('#drumStatus');if(s)s.textContent='光ったパッドを叩いて！';}onStep(i,pads);},
    onAbort:()=>abortDrum(gen),onFinish:()=>{
      if(!live())return;
      drumResult=C.scoreHits(exp,session.hits,offset,tol);
      const st=k=>drumResult.rows.filter(x=>x.status===k).length;queueOutcome({id:uuid(),date:C.dayKey(Date.now()),domain:'drums',pattern:patternLog,ms:0,correct:drumResult.good,count:exp.length,bpm,good:drumResult.good,early:st('early'),late:st('late'),miss:st('miss'),extras:drumResult.extras,output:config.output});drumSession=null;drumLive=null;render();
      root.querySelector('.drum-result')?.scrollIntoView({behavior:'smooth',block:'start'});
    }
  }).catch(e=>{if(!live())return;stopAudio();drumLive=null;render();audioError(e);});
 });
 root.querySelectorAll('[data-pad]').forEach(b=>{
  const tap=()=>{
   const pad=b.dataset.pad,session=drumSession,gen=drumPlayGen;flashPad(pad,'hit',140);
   if(session){if(session.start===null||!audio.ctx||audio.ctx.state!=='running')return;const time=(audio.ctx.currentTime-session.start)*1000;
     audio.drum(pad,audio.ctx.currentTime);
     if(C.hitInWindow(time,session.duration,config.offset)){session.hits.push({pad,time});const j=C.liveJudge(session.exp,session.used,pad,time,config.offset,session.tol);
      drumLive[j.status==='extra'?'extra':j.status]++;popLabel(pad,{good:'OK!',early:'早い',late:'遅い',extra:'余分'}[j.status],j.status);
      const l=root.querySelector('.live');if(l)l.innerHTML='<span class="good">OK '+drumLive.good+'</span><span class="early">早い '+drumLive.early+'</span><span class="late">遅い '+drumLive.late+'</span><span class="extra">余分 '+drumLive.extra+'</span>';}
     return;}
   audio.unlock().then(c=>{if(screen==='drums'&&gen===drumPlayGen&&c.state==='running')audio.drum(pad,c.currentTime);}).catch(e=>{if(screen==='drums'&&gen===drumPlayGen)audioError(e);});
  };
  b.addEventListener('pointerdown',e=>{e.preventDefault();tap();});b.addEventListener('contextmenu',e=>e.preventDefault());b.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)tap();}});
 });
}
function drumResultHtml(r){const n=k=>r.rows.filter(x=>x.status===k).length,early=n('early'),late=n('late'),miss=n('miss'),total=r.rows.length,pct=total?Math.round(r.good/total*100):0;
 const label={hh:'HH',sn:'SN',kick:'BD'},bars=r.rows.length?r.rows:[];
 return '<section class="panel drum-result"><h2>判定結果</h2><div class="result-stats"><div class="stat"><span>OK</span><strong>'+r.good+' / '+total+'</strong></div><div class="stat"><span>OK率</span><strong>'+pct+'%</strong></div></div><div class="live big-live"><span class="good">OK '+r.good+'</span><span class="early">早い '+early+'</span><span class="late">遅い '+late+'</span><span class="miss">抜け '+miss+'</span><span class="extra">余分 '+r.extras+'</span></div><p class="advice">'+(miss>total/3?'抜けが多めです。BPMを10下げるか、「叩くパッド」を1つにしてみましょう。':early>late+1?'早くなりがちです。クリックをよく聴いてから叩きましょう。':late>early+1?'遅れがちです。光るより少し前に手を準備しましょう。':pct>=80?'ばっちりです！BPMを5上げてみましょう。':'いい調子です。もう一度！')+'</p>'
 +'<div class="timeline">'+bars.map(x=>'<div class="tl '+x.status+'" title="'+label[x.pad]+'"><b>'+label[x.pad]+'</b><i>'+(x.error===null?'抜け':(x.error>0?'+':'')+Math.round(x.error))+'</i></div>').join('')+'</div><p class="hint">数字はずれ（ms）。＋は遅い、−は早い。</p></section>';
}
function domainName(v){if(typeof v!=='string')return '不明な記録';const [d,a,b]=v.split('/');return d==='metro'?'メトロノーム / '+(names[a]||a)+' / '+(b||''):(names[d]||d);}
function review(){
 const t=weekData(),max=Math.max(1,...Object.values(t.days)),total=Object.values(t.days).reduce((s,n)=>s+n,0);
 const an=C.analyze(records()),weak=list=>list.length?list.map(x=>keyName(x.pc)+'×'+x.n).join('　'):'なし',dr=an.drums,drTotal=dr.early+dr.late+dr.miss+dr.good;
 root.innerHTML=heading('ふり返り','日本時間、午前4時区切りの最近7日間。','review',false,'practice/calendar')+'<section class="panel"><div class="row spread"><h2>練習時間</h2><strong>'+showMinutes(total)+'</strong></div><div class="bar-chart">'+Object.entries(t.days).map(([d,ms])=>'<div class="bar-wrap"><span>'+showMinutes(ms)+'</span><div class="bar" style="height:'+Math.round(ms/max*75)+'%"></div><span>'+d.slice(5)+'</span></div>').join('')+'</div><p class="hint">— は練習時間の記録なし。問題への回答だけでも正答率は記録されます。</p></section><section class="panel"><h2>練習別</h2><ul class="list">'+(Object.keys(t.domains).length?Object.entries(t.domains).map(([d,v])=>'<li><span>'+ESC(domainName(d))+'</span><span>'+showMinutes(v.ms)+(v.count?' / '+ESC(Math.round(v.correct/v.count*100))+'% ('+ESC(v.correct)+'/'+ESC(v.count)+')':'')+'</span></li>').join(''):'<li>まだ記録がありません。</li>')+'</ul></section><section class="panel"><h2>分析（最近30日）</h2><ul class="list"><li><span>譜面で間違えた音</span><span>'+ESC(weak(an.sight))+'</span></li><li><span>ソルフェージュで間違えた音</span><span>'+ESC(weak(an.ear))+'</span></li><li><span>ドラムの傾向</span><span>'+(drTotal?'良好 '+dr.good+'・早い '+dr.early+'・遅い '+dr.late+'・抜け '+dr.miss+'・余分 '+dr.extras:'まだ判定がありません')+'</span></li>'+Object.entries(an.metro).map(([d,m])=>'<li><span>'+ESC(domainName(d))+'</span><span>最高 '+ESC(m.max)+' BPM</span></li>').join('')+'</ul></section><section class="panel"><h2>最近の記録</h2><ul class="list">'+records().slice(-12).reverse().map(r=>'<li><span>'+ESC(r.date)+' '+ESC(domainName(r.domain||''))+'</span><span>'+showMinutes(r.ms)+(r.count?' '+ESC(r.correct)+'/'+ESC(r.count):'')+'</span></li>').join('')+'</ul></section>';
}
function dictionary(){
 const chord=C.chordMidi(dictRoot,dictType),voicing=C.guitarVoicing(dictRoot,dictType);
 root.innerHTML=heading('辞典','鍵盤とギターのコードの構成音を引く。','dictionary',false,'reactions/thinking')+'<section class="panel"><div class="row">'+rootSelect('root',dictRoot)+typeSelect('chord',dictType)+'</div><h2 style="margin-top:14px">'+C.NOTES[dictRoot]+C.CHORD_LABEL[dictType]+'</h2><p class="hint">構成音：'+chord.map(keyName).join('・')+'</p><button class="primary" id="playChord">▶ コードを聴く</button>'+pianoKeys(chord)+'</section><section class="panel"><h2>ギター（E型移動フォーム）</h2><ul class="list">'+voicing.map((f,i)=>'<li><span>'+ (6-i)+'弦 '+C.note(C.GUITAR[5-i])+'</span><span>'+f+'フレット '+C.note(C.GUITAR[5-i]+f)+'</span></li>').join('')+'</ul></section>';
 change('root',v=>{dictRoot=+v;render();});change('chord',v=>{dictType=v;render();});click('playChord',()=>audio.playNotes(chord).catch(audioError));bindKeys();
}
function settings(){
 root.innerHTML=heading('設定','この端末だけの設定。','settings',false)+'<section class="panel"><label class="setting-line">ドレミ表記<input id="jp" type="checkbox" '+(config.jp?'checked':'')+'></label><label class="setting-line">星ぐがちゃんの応援<input id="mascot" type="checkbox" '+(config.mascot?'checked':'')+'></label><label class="setting-line">星ぐがちゃんの動き（メトロノームに合わせる）<input id="motion" type="checkbox" '+(config.motion?'checked':'')+'></label><label class="setting-line">ギターを左利き表示<input id="leftySet" type="checkbox" '+(config.lefty?'checked':'')+'></label><label class="setting-line">音量<input id="volume" type="range" min="0" max="100" value="'+Math.round(config.volume*100)+'"></label><div class="setting-line">'+select('output','音の出力先',Object.entries(OUTPUTS),config.output)+number('offset','遅延補正（ms）',-300,300,config.offset)+'<button id="toCal">計測する</button></div><p class="hint">出力先ごとに保存します（'+(config.calibrated[config.output]?'計測済み':'未計測')+'）。応援をオフにしても正誤・ヒント・記録は残ります。声は今後対応します。</p></section><section class="panel"><h2>データ</h2><p class="hint">記録をJSONで書き出し、別の端末やブラウザで読み込めます。読み込みは記録の追加だけで、今ある記録を消したり上書きしたりしません（同じ記録は重複しません）。設定は読み込みません。</p><div class="row"><button id="export">JSON書き出し</button><label class="filebtn">JSON読み込み<input id="import" type="file" accept="application/json,.json"></label></div></section>';
 const save=()=>write(K.settings,config);bind('jp','change',e=>{config.jp=e.target.checked;save();});bind('motion','change',e=>{config.motion=e.target.checked;save();});bind('leftySet','change',e=>{config.lefty=e.target.checked;save();});change('output',v=>{if(!Object.hasOwn(OUTPUTS,v))return;config.output=v;save();render();});click('toCal',()=>navigate('calibrate'));bind('import','change',e=>{const f=e.target.files?.[0];e.target.value='';void importFile(f);});bind('mascot','change',e=>{config.mascot=e.target.checked;save();});bind('volume','input',e=>{config.volume=+e.target.value/100;audio.setVolume(config.volume);save();});change('offset',v=>{config.offsets[config.output]=clamp(v,-300,300,0);save();render();});
 click('export',()=>{const blob=new Blob([JSON.stringify({version:1,settings:config,records:records(),unsaved:pendingOutcome,state:stateNow(),metro:metroData},null,2)],{type:'application/json'});const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download='off-studio-'+C.dayKey(Date.now())+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);});
}
async function importFile(file){
 if(!file)return;if(file.size>5e6){say('ファイルが大きすぎます（5MBまで）。');return;}
 let data;try{data=JSON.parse(await file.text());}catch{say('JSONとして読めませんでした。記録は変更していません。');return;}
 const incoming=[...(Array.isArray(data)?data:Array.isArray(data?.records)?data.records:[]),...(Array.isArray(data?.unsaved)?data.unsaved:[])];
 if(!incoming.length){say('読み込める記録がありませんでした。記録は変更していません。');return;}
 if(!locks()){say('読み込みにはWeb Locks対応ブラウザが必要です。');return;}
 try{const res=await locks().request(LOCK_RECORDS,()=>{const r=C.importRecords(records(),incoming);if(r.added&&!write(K.records,r.records))return null;return r;});
  if(res)say(res.added+'件を追加しました（重複 '+res.duplicates+'件・形式エラー '+res.invalid+'件はスキップ）。');}
 catch{say('読み込みに失敗しました。記録は変更していません。');}
}
function result(){
 const r=lastResult;
 if(!r){root.innerHTML=heading('練習の結果','表示できる結果がありません。','result',false,'reactions/bow');return;}
 const perfect=r.quiz&&r.quiz.total>=10&&r.quiz.correct===r.quiz.total,art=perfect?'reactions/personal-best':r.ms>=60000||r.quiz||r.drum?'reactions/celebrate':'reactions/bow';
 const lines=[['練習時間',r.ms?showTime(r.ms):'記録なし（一時停止中）']];
 if(r.quiz)lines.push(['正解（'+Math.round(r.quiz.correct/r.quiz.total*100)+'%）',r.quiz.correct+' / '+r.quiz.total]);
 if(r.drum)lines.push(['ドラム判定','良好 '+r.drum.good+' / '+r.drum.count]);
 if(r.bpm)lines.push(['BPM',r.bpm]);
 root.innerHTML=heading(perfect?'全問正解！':'おつかれさま！',ESC(domainName(r.domain))+' の練習','result',false,art)+'<section class="result-view"><div class="result-stats">'+lines.map(([a,b])=>'<div class="stat"><span>'+a+'</span><strong>'+ESC(b)+'</strong></div>').join('')+'</div>'+(!r.quiz&&!r.drum?'<p class="hint">採点のない練習です。時間'+(r.bpm?'とBPM':'')+'を記録しました。</p>':'')+'<div class="result-actions"><button class="primary big" id="again">もう一度</button><button class="big" id="toReview">ふり返り</button><button class="big" id="toHome">ホーム</button></div>'+mascot(art,'result-mascot')+'</section>';
 click('again',()=>navigate(r.from));click('toReview',()=>navigate('review'));click('toHome',()=>navigate('home'));
}
let calMsg='クリックに合わせて「ここを叩く」を16回タップします。';
function calibrate(){
 root.innerHTML=heading('遅延補正','クリックに合わせて「ここを叩く」を16回タップします。','calibrate',false,'practice/conductor')+'<section class="panel"><div class="row">'+select('output','音の出力先',Object.entries(OUTPUTS),config.output)+'</div><p class="hint">現在の補正値：'+config.offset+'ms（'+(config.calibrated[config.output]?'計測済み':'未計測')+'）。出力先を変えたら、その出力先で計測してください。Bluetoothは遅延が大きく揺れやすいため、計測後も判定は目安です。</p><button class="primary" id="calStart">'+(cal?'■ 中止':'▶ 計測を始める')+'</button><button class="calpad" id="calPad" type="button" '+(cal?'':'disabled')+'>ここを叩く</button><p role="status">'+ESC(calMsg)+'</p>'+(calResult?'<div class="panel"><h2>'+calResult.offset+' ms</h2><p class="hint">有効な入力 '+calResult.count+'回・ばらつき '+calResult.spread+'ms</p>'+(calResult.spread>120?'<p class="warning">ばらつきが大きいので、もう一度計測するのがおすすめです。</p>':'')+'<button class="primary" id="calSave">この値を保存</button></div>':'')+'</section>';
 change('output',v=>{if(!Object.hasOwn(OUTPUTS,v)||cal)return;config.output=v;write(K.settings,config);calResult=null;render();});
 click('calStart',()=>{
  if(cal){stopAudio();cal=null;calMsg='中止しました。';render();return;}
  stopAudio();const session={start:null,times:[],taps:[]};cal=session;calResult=null;calMsg='4拍目以降、クリックに合わせて叩いてください。';render();
  audio.clickTrack({bpm:100,count:16,onStart:(t,times)=>{if(cal===session){session.start=t;session.times=times;}},onFinish:()=>{if(cal!==session)return;cal=null;calResult=C.calibrationOffset(session.times,session.taps);calMsg=calResult?'計測できました。':'うまく計測できませんでした（クリックの近くの入力が5回未満）。もう一度お試しください。';render();}}).catch(e=>{cal=null;render();audioError(e);});
 });
 const pad=document.querySelector('#calPad');pad?.addEventListener('pointerdown',e=>{e.preventDefault();if(!cal||cal.start===null||!audio.ctx)return;cal.taps.push((audio.ctx.currentTime-cal.start)*1000);pad.classList.remove('hit');void pad.offsetWidth;pad.classList.add('hit');});
 click('calSave',()=>{if(!calResult)return;config.offsets[config.output]=clampOffset(calResult.offset);config.calibrated[config.output]=true;if(write(K.settings,config))say(OUTPUTS[config.output]+'の補正値を保存しました。');calResult=null;calMsg='';render();});
}
document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>navigate(b.dataset.nav));
navigate(location.hash.slice(1)||'home',false,true);
// The Android app (Capacitor) bundles its files, so it needs no service worker.
if('serviceWorker'in navigator&&location.protocol!=='file:'&&!window.Capacitor?.isNativePlatform?.())navigator.serviceWorker.register('./sw.js').catch(()=>say('オフライン準備に失敗しました。'));
