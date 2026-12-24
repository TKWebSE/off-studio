import {freq,rhythmPattern,rampBpm} from './core.js';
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
 drum(pad,time){
  const c=this.ctx,t=Math.max(time,c.currentTime);
  if(pad==='kick'){const o=c.createOscillator(),g=c.createGain();o.frequency.setValueAtTime(145,t);o.frequency.exponentialRampToValueAtTime(45,t+.17);g.gain.setValueAtTime(.7,t);g.gain.exponentialRampToValueAtTime(.001,t+.22);o.connect(g);g.connect(this.master);this.track(o,g);o.start(t);o.stop(t+.25);return;}
  const dur=pad==='hh'?.065:pad==='sn'?.15:.20;
  const buffer=c.createBuffer(1,Math.floor(c.sampleRate*dur),c.sampleRate);const x=buffer.getChannelData(0);for(let i=0;i<x.length;i++)x[i]=Math.random()*2-1;
  const n=c.createBufferSource(),f=c.createBiquadFilter(),g=c.createGain();n.buffer=buffer;f.type='highpass';f.frequency.value=pad==='hh'?5500:1000;g.gain.setValueAtTime(pad==='hh'?.22:.4,t);g.gain.exponentialRampToValueAtTime(.001,t+dur);n.connect(f);f.connect(g);g.connect(this.master);this.track(n,g);n.start(t);n.stop(t+dur+.01);
 }
 // Held notes for the keyboard: sounds from press until release (decays to a steady level while held).
 async noteOn(midi,wave='triangle'){
  const c=await this.unlock(),t=c.currentTime;const o=c.createOscillator(),g=c.createGain();
  o.type=wave;o.frequency.value=freq(midi);let out=o;
  if(wave==='sawtooth'){const f=c.createBiquadFilter();f.type='lowpass';f.frequency.setValueAtTime(3200,t);f.frequency.exponentialRampToValueAtTime(900,t+.6);o.connect(f);out=f;}
  const peak=wave==='sawtooth'?.16:.26,hold=wave==='sawtooth'?.03:.12;
  g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(peak,t+.008);g.gain.exponentialRampToValueAtTime(hold,t+(wave==='sawtooth'?2.5:.5));
  out.connect(g);g.connect(this.master);this.track(o,g);o.start(t);
  return {o,g};
 }
 noteOff(h){
  if(!h||h.done||!this.ctx)return;h.done=true;const t=this.ctx.currentTime;
  try{h.g.gain.cancelScheduledValues(t);h.g.gain.setValueAtTime(Math.max(.001,h.g.gain.value),t);h.g.gain.exponentialRampToValueAtTime(.001,t+.12);h.o.stop(t+.15);}catch{}
 }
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
 async playNotes(notes,arp=false,wave='triangle'){this.stop();const id=this.generation,c=await this.unlock();if(id!==this.generation)return;notes.forEach((n,i)=>this.tone(n,c.currentTime+.035+(arp?i*.32:0),arp?.29:.6,(wave==='square'?.12:.24)/Math.sqrt(arp?1:notes.length),wave));}
 async loopPattern({bpm=80,getType,getVariant,onBeat,onAbort}){
  this.stop();const id=this.generation,c=await this.unlock();if(id!==this.generation)return;
  let next=c.currentTime+.10,index=0;const step=30/bpm;
  const tick=()=>{
   if(id!==this.generation)return;
   if(c.state!=='running'){this.stop();onAbort?.();return;}
   if(next<c.currentTime-.05)next=c.currentTime+.03;
   while(next<c.currentTime+.10){const at=next,phase=index%8;
    // Changes are read for each scheduled step; the clock never restarts.
    for(const e of rhythmPattern(getType(),getVariant()))if(e.step===phase)this.drum(e.pad,at);
    next+=step;index++;
   }
  };tick();if(id===this.generation)this.timer=setInterval(tick,25);
 }
 async playPattern({bpm=80,bars=2,type='all',variant='8beat',onFinish,onStart,onAbort,leadMs=170,finishPaddingMs=120}){
  this.stop();const id=this.generation,c=await this.unlock();if(id!==this.generation)return;
  const step=30/bpm,start=c.currentTime+leadMs/1000;onStart?.(start);
  for(let b=0;b<bars;b++)for(const e of rhythmPattern(type,variant))this.drum(e.pad,start+(b*8+e.step)*step);
  const end=start+bars*8*step;
  this.timer=setInterval(()=>{
   if(id!==this.generation)return;
   if(c.state!=='running'){this.stop();onAbort?.();return;}
   // Use the same monotonic audio clock as the scheduled hits.
   if(c.currentTime>=end+finishPaddingMs/1000){clearInterval(this.timer);this.timer=null;onFinish?.();}
  },25);
 }
}
