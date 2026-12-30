import test from 'node:test';
import assert from 'node:assert/strict';
import {proximityScale} from '../src/proximity.js';
test('Gaussian proximity is bounded, symmetric and falls with distance',()=>{
  assert.ok(Math.abs(proximityScale(0)-1.14)<1e-10);
  assert.equal(proximityScale(-42),proximityScale(42));
  assert.ok(proximityScale(42)>proximityScale(84));
  assert.equal(proximityScale(10000),1);
  assert.equal(proximityScale(NaN),1);
  assert.equal(proximityScale(0,0),1);
});
