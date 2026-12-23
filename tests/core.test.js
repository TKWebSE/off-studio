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
