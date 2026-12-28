import test from 'node:test';
import assert from 'node:assert/strict';
import {validGrid,rhythmPattern,expectedHits,scoreHits} from '../src/core.js';

test('8-step grid preserves simultaneous hits, filtering and repeats',()=>{
  const grid=[5,0,2,0,0,0,0,1];
  assert.ok(validGrid(grid));
  assert.deepEqual(rhythmPattern('hh+kick',grid),[
    {pad:'hh',step:0},{pad:'kick',step:0},{pad:'hh',step:7}
  ]);
  const hits=expectedHits(120,2,'all',grid);
  assert.deepEqual(hits.map(h=>h.time),[0,0,500,1750,2000,2000,2500,3750]);
  assert.equal(scoreHits(hits,hits).good,8);
  assert.deepEqual(rhythmPattern('sn',[1,0,0,0,0,0,0,0]),[]);
});

test('invalid saved grids cannot become selectable patterns',()=>{
  for(const value of [null,{},[],[1],Array(8).fill(0),Array(9).fill(1),
    ...[-1,8,1.2,'1',null].map(v=>[1,0,0,0,0,0,0,v])])
    assert.equal(validGrid(value),false);
});

import {StudioAudio} from '../src/audio.js';

test('sixteenth notes preserve beat positions and separate adjacent hits at 180 BPM',()=>{
  const eight=[5,0,2,0,0,0,0,1];
  const grid=eight.flatMap(mask=>[mask,0]);
  assert.deepEqual(expectedHits(120,2,'all',grid),expectedHits(120,2,'all',eight));
  grid[15]=1;
  const hits=expectedHits(180,2,'hh',grid);
  assert.equal(hits.length,6);
  assert.ok(Math.abs(hits[2].time-1250)<1e-8);
  assert.equal(scoreHits(hits,hits.slice(1),0,41).good,5);
  assert.equal(scoreHits(hits,hits.filter((_,i)=>i!==1),0,41).rows[1].status,'miss');
});

test('4/4 guide clicks and scheduled drums match scoring over two bars',async()=>{
  for(const size of [8,16])for(const bpm of [80,120,180]){
    const variant=Array(size).fill(1);
    variant[size-1]=7;
    const audio=new StudioAudio();
    audio.unlock=async()=>({currentTime:0,state:'running'});
    const clicks=[],drums=[],steps=[];
    audio.at=(t,fn)=>fn();
    audio.tone=(_,t)=>clicks.push(t);
    audio.drum=(pad,t)=>drums.push({pad,t});
    let start;
    const args={variant,bpm,bars:2,onStart:t=>{start=t;}};
    try {
      await audio.playPattern({...args,onStep:i=>steps.push(i)});
      assert.equal(steps.length,size*2);
      assert.equal(clicks.length,12);
      clicks.forEach((t,i)=>assert.ok(Math.abs(t-start-(i-4)*60/bpm)<1e-8));
      await audio.playPattern({...args,guide:'pattern'});
      const expected=expectedHits(bpm,2,'all',variant);
      assert.equal(drums.length,expected.length);
      drums.forEach(({pad,t},i)=>{
        assert.equal(pad,expected[i].pad);
        assert.ok(Math.abs((t-start)*1000-expected[i].time)<1e-7);
      });
    } finally {audio.stop();}
  }
});

import {padWindows, liveJudge} from '../src/core.js';

test('empty sixteenths do not change matching at 180 BPM',()=>{
  const eight=[5,1,3,1,5,1,3,1];
  const sixteen=eight.flatMap(mask=>[mask,0]);
  const play=grid=>{
    const windows=padWindows(180,'all',grid);
    const exp=expectedHits(180,2,'all',grid);
    const used=new Set();
    const hits=exp.map(({pad,time},i)=>({pad,time:time+25+(i%2?-1:1)*(pad==='hh'?70:105)}));
    const live=hits.map(h=>liveJudge(exp,used,h.pad,h.time,25,windows).status);
    const result=scoreHits(exp,hits,25,windows);
    assert.deepEqual(live,result.rows.map(r=>r.status));
    assert.deepEqual(live,hits.map((_,i)=>i%2?'early':'late'));
    return result;
  };
  assert.deepEqual(play(eight),play(sixteen));
});

test('shortest cyclic interval applies only to the same pad, including a midpoint',()=>{
  const grid=[1,0,0,0,2,0,0,0,4,0,0,0,2,0,0,1];
  const windows=padWindows(180,'all',grid);
  assert.deepEqual(windows,{hh:1000/24,sn:110,kick:110});
  const exp=expectedHits(180,2,'hh',grid);
  const mid=(exp[1].time+exp[2].time)/2;
  for(const [time,index] of [[mid,1],[mid+0.01,2]]){
    assert.equal(liveJudge(exp,new Set(),'hh',time,0,windows).index,index);
    const result=scoreHits(exp,[{pad:'hh',time}],0,windows);
    assert.equal(result.good,1);
    assert.equal(result.rows[index].status,'good');
  }
  assert.equal(liveJudge(exp,new Set(),'hh',42,0,windows).status,'extra');
  assert.equal(liveJudge([{pad:'sn',time:500}],new Set(),'sn',390,0,windows).status,'early');
  assert.equal(liveJudge([{pad:'sn',time:500}],new Set(),'sn',611,0,windows).status,'extra');
});
