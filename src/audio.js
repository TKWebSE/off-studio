import {freq,stepsPerBar,rhythmPattern,rampBpm} from './core.js';
export class StudioAudio{
 constructor(){ this.ctx=null;this.master=null;this.timer=null;this.active=[];this.generation=0;this.volume=.4;this.onBeat=null;this.uiTimers=[]; }
 async unlock(){
  if(!this.ctx){const C=window.AudioContext||window.webkitAudioContext;if(!C)throw new Error('このブラウザは音声再生に非対応です');this.ctx=new C();this.master=this.ctx.createGain();this.master.gain.value=this.volume;this.master.connect(this.ctx.destination);}
  if(this.ctx.state!=='running')await this.ctx.resume();
  if(this.ctx.state!=='running')throw new Error('音声を開始できませんでした。もう一度お試しください');
  return this.ctx;
 }
 setVolume(v){this.volume=v; if(this.master)this.master.gain.setTargetAtTime(v,this.ctx.currentTime,.02);}
 tone(midi,time,dur=.25,amp=.3,wave='sine'){
  const c=this.ctx,t=Math.max(time,c.currentTime);const o=c.createOscillator(),g=c.createGain();o.type=wave;o.frequency.value=freq(midi);g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(amp,t+.012);g.gain.exponentialRampToValueAtTime(.001,t+dur);o.connect(g);g.connect(this.master);this.track(o,g);o.start(t);o.stop(t+dur+.04);
 }
 track(node,g){this.active.push(node);node.onended=()=>{node.disconnect();g.disconnect();this.active=this.active.filter(n=>n!==node);};}
 drum(pad,time,amp=1){
  const c=this.ctx,t=Math.max(time,c.currentTime);
  const out=(node,g)=>{node.connect(g);g.connect(this.master);};
  if(pad==='kick'||pad==='ht'||pad==='lt'||pad==='floor'){
   // Kick and toms: a pitched body that drops quickly.
   const [f0,f1,d,a]={kick:[145,45,.22,.7],ht:[260,180,.28,.45],lt:[200,135,.32,.45],floor:[140,90,.4,.5]}[pad];
   const o=c.createOscillator(),g=c.createGain();o.frequency.setValueAtTime(f0,t);o.frequency.exponentialRampToValueAtTime(f1,t+d*.7);g.gain.setValueAtTime(a*amp,t);g.gain.exponentialRampToValueAtTime(.001,t+d);out(o,g);this.track(o,g);o.start(t);o.stop(t+d+.03);
   if(pad!=='kick')return;
  }
  if(pad==='kick')return;
  // Snare, hi-hat and cymbals: filtered noise of different lengths.
  const [dur,type,fq,a]={hh:[.065,'highpass',5500,.22],sn:[.16,'highpass',1000,.4],crash:[1.2,'highpass',3500,.28],ride:[.7,'bandpass',6000,.2]}[pad]||[.2,'highpass',1000,.3];
  const buffer=c.createBuffer(1,Math.floor(c.sampleRate*dur),c.sampleRate);const x=buffer.getChannelData(0);for(let i=0;i<x.length;i++)x[i]=Math.random()*2-1;
  const n=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();n.buffer=buffer;f.type=type;f.frequency.value=fq;g.gain.setValueAtTime(a*amp,t);g.gain.exponentialRampToValueAtTime(.001,t+dur);n.connect(f);f.connect(g);g.connect(this.master);this.track(n,g);n.start(t);n.stop(t+dur+.01);
  if(pad==='ride'){const o=c.createOscillator(),og=c.createGain();o.frequency.value=3200;og.gain.setValueAtTime(.05*amp,t);og.gain.exponentialRampToValueAtTime(.001,t+.6);out(o,og);this.track(o,og);o.start(t);o.stop(t+.62);}
 }
 // Runs fn at the audio time t (for lighting pads in step with the sound).
 at(t,fn){const h=setTimeout(()=>{this.uiTimers=this.uiTimers.filter(x=>x!==h);fn();},Math.max(0,(t-this.ctx.currentTime)*1000));this.uiTimers.push(h);}

 // Held notes for the keyboard: sounds from press until release (decays to a steady level while held).
 // Synth voices. Each returns {oscs,g}; release with noteOff. Names: piano, epiano, organ, synth, soft, guitar.
 // (sawtooth/triangle are accepted as the older names for guitar/soft.)
 voice(midi,t,name='soft',amp=1){
  const c=this.ctx,f=freq(midi),g=c.createGain(),oscs=[];
  const osc=(type,mult,level,detune=0,dest=g)=>{const o=c.createOscillator(),og=c.createGain();o.type=type;o.frequency.value=f*mult;o.detune.value=detune;og.gain.value=level;o.connect(og);og.connect(dest);oscs.push(o);return og;};
  const lp=(from,to,dur)=>{const flt=c.createBiquadFilter();flt.type='lowpass';flt.frequency.setValueAtTime(from,t);flt.frequency.exponentialRampToValueAtTime(to,t+dur);flt.connect(g);return flt;};
  const env=(peak,attack,hold,decay)=>{g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(peak*amp,t+attack);g.gain.exponentialRampToValueAtTime(Math.max(.0001,hold*amp),t+attack+decay);};
  if(name==='sawtooth')name='guitar';if(name==='triangle')name='soft';
  if(['acoustic','nylon','clean','drive'].includes(name)){
   // Plucked string (Karplus-Strong): a noise burst fed back through a short delay that loses highs each pass.
   // Electric strings ring longer and brighter; clean and drive differ only in the amp chain after the string.
   const kind=name==='nylon'?'nylon':name==='acoustic'?'acoustic':'electric',key=kind+midi;this.pluckCache||=new Map();let buf=this.pluckCache.get(key);
   if(!buf){const sr=c.sampleRate,len=Math.floor(sr*(kind==='nylon'?2.2:kind==='electric'?4:3)),N=Math.max(2,Math.round(sr/f)),y=new Float32Array(len);
    const decay={nylon:.994,acoustic:.996,electric:.9985}[kind],bright={nylon:.35,acoustic:.5,electric:.72}[kind];
    // pick near the bridge for electric (thinner, twangier attack)
    const pick=kind==='electric'?Math.max(1,Math.round(N*.13)):0;
    for(let i=0;i<N;i++){const r=Math.random()*2-1;y[i]=r;}
    if(pick)for(let i=N-1;i>=pick;i--)y[i]=y[i]-y[i-pick];
    y[N]=y[0]*decay; // y[-1] does not exist, so the feedback starts one step later
    for(let i=N+1;i<len;i++)y[i]=decay*((1-bright)*(y[i-N]+y[i-N-1])/2+bright*y[i-N]*.999);
    let peak=0;for(let i=0;i<N*4&&i<len;i++)peak=Math.max(peak,Math.abs(y[i]));if(peak>0)for(let i=0;i<len;i++)y[i]/=peak;
    buf=c.createBuffer(1,len,sr);buf.copyToChannel(y,0);this.pluckCache.set(key,buf);}
   const src=c.createBufferSource();src.buffer=buf;oscs.push(src);
   const chain=nodes=>{let n=src;for(const x of nodes){n.connect(x);n=x;}n.connect(g);};
   const flt=(type,fq,q=.7,gain=0)=>{const x=c.createBiquadFilter();x.type=type;x.frequency.value=fq;x.Q.value=q;x.gain.value=gain;return x;};
   if(name==='clean'){
    // Single-coil style clean amp: tight lows, a presence bump, a little compression.
    const comp=c.createDynamicsCompressor();comp.threshold.value=-24;comp.ratio.value=3;
    chain([flt('highpass',110),flt('peaking',2800,1,6),flt('peaking',400,1,-3),flt('lowpass',7000),comp]);g.gain.setValueAtTime(.5*amp,t);
   }else if(name==='drive'){
    // Overdrive: boost into a soft clipper, then a speaker-cabinet-like band limit.
    const pre=c.createGain();pre.gain.value=9;const sh=c.createWaveShaper(),curve=new Float32Array(2048);for(let i=0;i<2048;i++){const x=i/1023.5-1;curve[i]=Math.tanh(2.6*x)*.9;}sh.curve=curve;sh.oversample='4x';
    chain([flt('highpass',140),pre,sh,flt('peaking',750,1,-4),flt('peaking',2200,1.2,3),flt('lowpass',4200),flt('lowpass',5200)]);g.gain.setValueAtTime(.12*amp,t);
   }else{src.connect(g);g.gain.setValueAtTime(.55*amp,t);}
   g.connect(this.master);for(const o of oscs){this.track(o,g);o.start(t);}
   return {oscs,g};
  }
  if(name==='piano'){const fl=lp(Math.min(9000,f*14),Math.max(400,f*2),1.6);osc('triangle',1,.8,0,fl);osc('sine',2,.3,3,fl);osc('sine',1,.5,-4,fl);osc('sine',4,.06,0,fl);env(.32,.004,.008,3.2);}
  else if(name==='epiano'){osc('sine',1,.9);const bell=osc('sine',14,.0);bell.gain.setValueAtTime(.25,t);bell.gain.exponentialRampToValueAtTime(.0001,t+.25);osc('sine',2,.12,2);env(.3,.006,.05,2.2);}
  else if(name==='organ'){osc('sine',1,.6);osc('sine',2,.35);osc('sine',3,.2);osc('sine',4,.12);osc('sine',.5,.25);env(.2,.02,.18,.15);}
  else if(name==='synth'){const fl=lp(2600,1200,.4);osc('sawtooth',1,.5,-7,fl);osc('sawtooth',1,.5,7,fl);osc('square',.5,.25,0,fl);env(.16,.01,.11,.4);}
  else if(name==='guitar'){const fl=lp(3200,900,.6);osc('sawtooth',1,1,0,fl);env(.16,.008,.03,2.5);}
  else{osc('triangle',1,1);env(.26,.012,.12,.5);}
  g.connect(this.master);for(const o of oscs){this.track(o,g);o.start(t);}
  return {oscs,g};
 }
 release(h,t,time=.12){try{h.g.gain.cancelScheduledValues(t);h.g.gain.setValueAtTime(Math.max(.0001,h.g.gain.value),t);h.g.gain.exponentialRampToValueAtTime(.0001,t+time);for(const o of h.oscs)o.stop(t+time+.03);}catch{}}
 // Held notes for the keyboard and fretboard: sound from press until release.
 async noteOn(midi,name='soft'){const c=await this.unlock();return this.voice(midi,c.currentTime,name);}
 noteOff(h){if(!h||h.done||!this.ctx)return;h.done=true;this.release(h,this.ctx.currentTime,h.oscs.length>3?.25:.12);}
 stop(){this.generation++;clearInterval(this.timer);this.timer=null;this.uiTimers.forEach(clearTimeout);this.uiTimers=[];for(const n of [...this.active])try{n.stop();}catch{}this.active=[];}
 // countIn: bars of plain clicks before the pattern. ramp: {every,step,max} raises BPM per bar group.
 async metronome({bpm,beats=4,sound='click',onBeat,countIn=0,ramp=null,onBpm}){
  this.stop();const id=this.generation;const c=await this.unlock();if(id!==this.generation)return;
  const perBeat=sound==='click'?1:2,perBar=sound==='click'?beats:8;
  let next=c.currentTime+.08,index=0,current=bpm;
  const tick=()=>{
   if(id!==this.generation)return;
   if(next<c.currentTime-.05)next=c.currentTime+.03;
   while(next<c.currentTime+.11){
    const i=index,t=next,bar=Math.floor(i/perBar),counting=bar<countIn;
    const bpmNow=counting||!ramp?bpm:rampBpm(bpm,bar-countIn,ramp.every,ramp.step,ramp.max);
    if(bpmNow!==current){current=bpmNow;const h=setTimeout(()=>{if(id===this.generation)onBpm?.(bpmNow);},Math.max(0,(t-c.currentTime)*1000));this.uiTimers.push(h);}
    if(sound==='click'||counting){if(i%perBeat===0)this.tone((i/perBeat)%beats===0?88:76,t,.045,counting?.3:.24,'triangle');}
    else for(const e of rhythmPattern('all',sound==='half'?'half':'8beat'))if(e.step===i%8)this.drum(e.pad,t);
    if(i%perBeat===0){const h=setTimeout(()=>{this.uiTimers=this.uiTimers.filter(x=>x!==h);if(id===this.generation)onBeat?.(Math.floor(i/perBeat)%beats,counting);},Math.max(0,(t-c.currentTime)*1000));this.uiTimers.push(h);}
    next+=60/bpmNow/perBeat;index++;
   }
  };tick();this.timer=setInterval(tick,25);
 }
 // Fixed click track for latency calibration. Click times are on the audio clock (ms from start).
 async clickTrack({bpm=100,count=16,onStart,onFinish}){
  this.stop();const id=this.generation,c=await this.unlock();if(id!==this.generation)return;
  const start=c.currentTime+.4,gap=60/bpm,times=[];
  for(let i=0;i<count;i++){this.tone(i%4===0?88:76,start+i*gap,.05,.3,'triangle');times.push(i*gap*1000);}
  onStart?.(start,times);
  this.timer=setInterval(()=>{if(id!==this.generation)return;if(c.currentTime>=start+count*gap+.3){clearInterval(this.timer);this.timer=null;onFinish?.();}},25);
 }
 async playNotes(notes,arp=false,wave='triangle'){this.stop();const id=this.generation,c=await this.unlock();if(id!==this.generation)return;
  if(['piano','epiano','organ','synth'].includes(wave)){notes.forEach((n,i)=>{const t=c.currentTime+.035+(arp?i*.32:0);this.release(this.voice(n,t,wave,1/Math.sqrt(arp?1:notes.length)),t+(arp?.6:1.1),.3);});return;}
  notes.forEach((n,i)=>this.tone(n,c.currentTime+.035+(arp?i*.32:0),arp?.29:.6,(wave==='square'?.12:.24)/Math.sqrt(arp?1:notes.length),wave));}
 async loopPattern({bpm=80,getType,getVariant,onStep,onAbort}){
  this.stop();const id=this.generation,c=await this.unlock();if(id!==this.generation)return;
  let next=c.currentTime+.10,index=0;const tickLength=15/bpm;
  const tick=()=>{
   if(id!==this.generation)return;
   if(c.state!=='running'){this.stop();onAbort?.();return;}
   if(next<c.currentTime-.05)next=c.currentTime+.03;
   while(next<c.currentTime+.10){const at=next,variant=getVariant(),stride=16/stepsPerBar(variant);
    // Keep a sixteenth-note clock when switching patterns during playback.
    const phase=(index%16)/stride;
    next+=tickLength;index++;
    if(!Number.isInteger(phase))continue;
    // Changes are read for each scheduled step; the clock never restarts.
    const ev=rhythmPattern(getType(),variant).filter(e=>e.step===phase);
    for(const e of ev)this.drum(e.pad,at);
    this.at(at,()=>{if(id===this.generation)onStep?.(phase,ev.map(e=>e.pad));});
   }
  };tick();if(id===this.generation)this.timer=setInterval(tick,25);
 }
 // Judging run: countIn quarter-note clicks, then `bars` bars. guide='click' plays only a soft beat click
 // so the player hears their own hits; onStep lights the pads that should be hit.
 async playPattern({bpm=80,bars=2,type='all',variant='8beat',onFinish,onStart,onAbort,onStep,onCount,countIn=4,guide='click',leadMs=170,finishPaddingMs=120}){
  this.stop();const id=this.generation,c=await this.unlock();if(id!==this.generation)return;
  const steps=stepsPerBar(variant),beat=60/bpm,step=beat*4/steps,start=c.currentTime+.25+countIn*beat+leadMs/1000;onStart?.(start);
  for(let k=0;k<countIn;k++){const t=start-(countIn-k)*beat;this.tone(k===0?88:80,t,.05,.3,'triangle');this.at(t,()=>{if(id===this.generation)onCount?.(countIn-k);});}
  for(let b=0;b<bars;b++)for(let i=0;i<steps;i++){
   const t=start+(b*steps+i)*step,ev=rhythmPattern(type,variant).filter(e=>e.step===i);
   if(guide==='pattern')for(const e of ev)this.drum(e.pad,t,.6);else if(i%(steps/4)===0)this.tone(i===0?88:76,t,.04,.14,'triangle');
   this.at(t,()=>{if(id===this.generation)onStep?.(b*steps+i,ev.map(e=>e.pad));});
  }
  const end=start+bars*4*beat;
  this.timer=setInterval(()=>{
   if(id!==this.generation)return;
   if(c.state!=='running'){this.stop();onAbort?.();return;}
   // Use the same monotonic audio clock as the scheduled hits.
   if(c.currentTime>=end+finishPaddingMs/1000){clearInterval(this.timer);this.timer=null;onFinish?.();}
  },25);
 }
}
