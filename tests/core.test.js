import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core.js';
test('JST 4:00 day boundary',()=>{
 assert.equal(C.dayKey(Date.parse('2026-12-24T03:59:59+09:00')),'2026-12-23');
 assert.equal(C.dayKey(Date.parse('2026-12-24T04:00:00+09:00')),'2026-12-24');
});
test('splits session and preserves all elapsed milliseconds',()=>{
 const r=C.splitSession(Date.parse('2026-12-24T03:59:00+09:00'),Date.parse('2026-12-24T04:02:00+09:00'));
 assert.deepEqual(r.map(x=>[x.date,x.ms]),[['2026-12-23',60000],['2026-12-24',120000]]);
 assert.deepEqual(C.splitSession(2,1),[]);
});
test('weekly totals by domain and date',()=>{
 const d=C.totals([{date:'2026-12-23',domain:'piano',ms:1000,correct:2,count:3},{date:'2026-12-23',domain:'piano',ms:2000,correct:1,count:1},{date:'2026-12-22',domain:'piano',ms:999}],['2026-12-23']);
 assert.equal(d.days['2026-12-23'],3000);assert.deepEqual(d.domains.piano,{ms:3000,correct:3,count:4});
});
test('piano chords and arpeggio',()=>{assert.deepEqual(C.chordMidi(0,'major',true),[60,64,67,72]);assert.deepEqual(C.chordMidi(9,'minor'),[69,72,76]);});
test('staff treble and bass differ in second space',()=>{assert.equal(C.sightMidi('treble',3),69);assert.equal(C.sightMidi('bass',3),48);assert.equal(C.sightMidi('treble',-2),60);});
test('TAP rejects invalid sequence and calculates 120 BPM',()=>{assert.equal(C.bpmFromTaps([0,500,1000,1500]),120);assert.equal(C.bpmFromTaps([0,100]),null);});
test('CAGED note locations transpose and keep six strings',()=>{assert.equal(C.guitarScale(9,'E').length,6);assert.equal(C.guitarScale(9,'E')[0][5].degree,'R');assert.equal(C.guitarScale(0,'E')[0][8].degree,'R');});
test('movable guitar E chord voicing',()=>{assert.deepEqual(C.guitarVoicing(4,'minor'),[0,2,2,0,0,0]);});
test('8 beat includes simultaneous kick and hi-hat',()=>{const e=C.expectedHits(80,1,'all');assert.equal(e.length,12);assert.equal(e.filter(x=>x.time===0).length,2);});
test('drum matching applies offset, does not double count, tracks extras and misses',()=>{
 const e=C.expectedHits(80,1,'all'),r=C.scoreHits(e,e.map(x=>({...x,time:x.time+30})),30,110);
 assert.equal(r.good,12);assert.equal(r.extras,0);
 const m=C.scoreHits([{pad:'hh',time:0},{pad:'hh',time:375}],[{pad:'hh',time:25},{pad:'sn',time:1}],0,110);
 assert.equal(m.good,1);assert.equal(m.extras,1);assert.equal(m.rows[1].status,'miss');
 const b=C.scoreHits([{pad:'hh',time:0},{pad:'hh',time:100}],[{pad:'hh',time:50}],0,110);
 assert.equal(b.matched,1);assert.equal(b.rows.filter(x=>x.status==='miss').length,1);
});

test('record append is idempotent and adds unique IDs only',()=>{const prev=[{id:'a'}];assert.deepEqual(C.mergeRecords(prev,[{id:'a'},{id:'b'},{id:'b'}]),[{id:'a'},{id:'b'}]);assert.equal(prev.length,1);});
test('pending record validates time and domain',()=>{assert.equal(C.validPending({id:'x',start:1,checkpoint:2,domain:'metro/guitar/クロマチック'}),true);assert.equal(C.validPending({id:'x',start:3,checkpoint:2,domain:'piano'}),false);assert.equal(C.validPending({id:'x',start:1,checkpoint:2,domain:'__proto__'}),false);});
test('record schema rejects invalid domains and counts',()=>{const valid={id:'a',date:'2026-12-24',domain:'piano',ms:0,correct:1,count:1};assert.equal(C.validRecord(valid),true);assert.equal(C.validRecord({...valid,domain:'__proto__'}),false);assert.equal(C.validRecord({...valid,count:0}),false);});
test('hits before start, at or after end are excluded',()=>{assert.equal(C.hitInWindow(-1,100),false);assert.equal(C.hitInWindow(0,100),true);assert.equal(C.hitInWindow(99.99,100),true);assert.equal(C.hitInWindow(100,100),false);});

test('rejects partial quiz result and HTML-like correct counts',()=>{const base={id:'a',date:'2026-12-24',domain:'sight',ms:0};assert.equal(C.validRecord(base),true);for(const correct of ['<img src=x onerror=alert(1)>',1,null])assert.equal(C.validRecord({...base,correct}),false);assert.equal(C.validRecord({...base,count:1}),false);assert.equal(C.validRecord({...base,correct:1,count:1}),true);});

test('timing compensation extends raw input window and audio finish',()=>{const expected=C.expectedHits(180,1,'all');const last=expected.at(-1).time;const duration=8*30000/180;assert.equal(C.hitInWindow(last+300,duration,300),true);assert.equal(C.hitInWindow(299,duration,300),false);assert.equal(C.hitInWindow(-300,duration,-300),true);assert.deepEqual(C.rhythmWindow(300),{leadMs:170,finishPaddingMs:420});assert.deepEqual(C.rhythmWindow(-300),{leadMs:400,finishPaddingMs:120});const r=C.scoreHits(expected,expected.map(x=>({...x,time:x.time+300})),300,83);assert.equal(r.good,expected.length);});

test('idle pause only when silent and untouched for the limit',()=>{assert.equal(C.shouldIdlePause(0,C.IDLE_LIMIT_MS,false),true);assert.equal(C.shouldIdlePause(0,C.IDLE_LIMIT_MS,true),false);assert.equal(C.shouldIdlePause(0,C.IDLE_LIMIT_MS-1,false),false);});
test('calibration uses the median of taps near clicks',()=>{const clicks=[0,600,1200,1800,2400,3000];const r=C.calibrationOffset(clicks,[70,650,1290,1860,2470,3500]);assert.equal(r.offset,70);assert.equal(r.count,5);assert.equal(C.calibrationOffset(clicks,[70,650]),null);});
test('import adds only new valid rows and reports the rest',()=>{const a={id:'a',date:'2026-12-24',domain:'piano',ms:1};const r=C.importRecords([a],[a,{...a,id:'b'},{id:'c'}]);assert.equal(r.added,1);assert.equal(r.duplicates,1);assert.equal(r.invalid,1);assert.equal(r.records.length,2);assert.equal(C.importRecords([a],'x').added,0);});
test('tempo ramp steps per bar group and stops at the cap',()=>{assert.equal(C.rampBpm(100,3,4,5,120),100);assert.equal(C.rampBpm(100,4,4,5,120),105);assert.equal(C.rampBpm(100,40,4,5,120),120);assert.equal(C.rampBpm(100,8,0,5,120),100);});
test('accidentals shift the sight-reading answer',()=>{assert.equal(C.sightTarget('treble',3,1).midi,70);assert.equal(C.sightTarget('bass',3,-1).midi,47);});
test('analysis counts wrong notes, drum tendencies and best metronome tempo',()=>{const now=Date.parse('2026-12-24T12:00:00+09:00');const rows=[{date:'2026-12-24',domain:'sight',count:1,correct:0,midi:65},{date:'2026-12-23',domain:'sight',count:1,correct:0,midi:77},{date:'2026-12-24',domain:'sight',count:1,correct:1,midi:60},{date:'2026-12-24',domain:'drums',count:12,correct:8,good:8,early:3,late:1,miss:0,extras:2},{date:'2026-12-24',domain:'metro/guitar/クロマチック',bpmHistory:[{bpm:100},{bpm:120},{bpm:110}]},{date:'2025-01-01',domain:'sight',count:1,correct:0,midi:60}];const a=C.analyze(rows,now);assert.deepEqual(a.sight,[{pc:5,n:2}]);assert.equal(a.drums.early,3);assert.deepEqual(a.metro['metro/guitar/クロマチック'],{max:120,last:110});});
test('live judging takes the nearest same-pad hit once',()=>{const exp=C.expectedHits(120,1,'all','8beat');const used=new Set();assert.equal(C.liveJudge(exp,used,'kick',10).status,'good');assert.equal(C.liveJudge(exp,used,'kick',20).status,'extra');assert.equal(C.liveJudge(exp,used,'sn',500-80).status,'early');assert.equal(C.liveJudge(exp,used,'hh',250+60,0).status,'late');assert.equal(C.liveJudge(exp,used,'crash',0).status,'extra');});
test('drum pad combinations pick only those pads',()=>{const pads=t=>[...new Set(C.rhythmPattern(t).map(e=>e.pad))].sort().join(',');assert.equal(pads('all'),'hh,kick,sn');assert.equal(pads('hh+sn'),'hh,sn');assert.equal(pads('hh+kick'),'hh,kick');assert.equal(pads('sn+kick'),'kick,sn');assert.equal(pads('kick'),'kick');assert.equal(C.expectedHits(120,1,'sn+kick').length,4);});

test('import rejects impossible dates, oversized times and empty IDs',()=>{
 const base={id:'a',date:'2026-12-28',domain:'piano',ms:60000};
 assert.equal(C.validRecord(base),true);
 assert.equal(C.validRecord({...base,ms:C.DAY}),true);
 for(const bad of [{date:'2026-13-45'},{date:'2026-02-30'},{ms:C.DAY+1},{ms:1e15},{id:''},{id:'x'.repeat(129)}])
  assert.equal(C.validRecord({...base,...bad}),false,JSON.stringify(bad));
 const r=C.importRecords([],[{...base,id:'big',ms:1e15},{...base,id:'ok'}]);
 assert.equal(r.added,1);assert.equal(r.invalid,1);
});
test('every row the app writes still passes the stricter check',()=>{
 const rows=C.splitSession(Date.parse('2026-12-30T22:00:00+09:00'),Date.parse('2027-01-02T05:30:00+09:00')).map((r,i)=>({...r,id:'s-'+i,domain:'metro/guitar/クロマチック'}));
 assert.equal(rows.length,4);assert.ok(rows.every(C.validRecord));
});
test('analysis ignores answers dated after today',()=>{
 const now=Date.parse('2026-12-28T12:00:00+09:00');
 const a=C.analyze([{date:'2027-06-01',domain:'sight',count:1,correct:0,midi:61},{date:'2026-12-28',domain:'sight',count:1,correct:0,midi:62}],now);
 assert.deepEqual(a.sight,[{pc:2,n:1}]);
});
