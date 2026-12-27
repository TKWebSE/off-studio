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
