import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyPlan, dayKey} from '../src/core.js';

test('routine resets completion at 04:00 JST without losing order',()=>{
  const before = dayKey(Date.parse('2026-12-31T18:59:59Z'));
  const after = dayKey(Date.parse('2026-12-31T19:00:00Z'));
  const menus = {guitar:['スケール']};
  const row = {instrument:'guitar',menu:'スケール',minutes:10,done:before};
  const items = [row,{...row,done:null}];
  assert.equal(dailyPlan(items,before,menus).next,1);
  assert.equal(dailyPlan(items,after,menus).next,0);
  assert.equal(dailyPlan([row],before,menus).next,-1);
  assert.deepEqual(dailyPlan([null,{...row,instrument:'constructor'},{...row,menu:'?'},...[0,1.5,181].map(minutes=>({...row,minutes}))],before,menus).rows,[]);
});
