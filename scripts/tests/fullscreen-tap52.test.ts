import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fullscreenSide, fullscreenTap } from '../../src/services/video/fullscreenTap';

test('centre, focus-generated press coordinates and invalid bounds cannot arm a seek',()=>{
  assert.equal(fullscreenSide(NaN,390),0);assert.equal(fullscreenSide(-1,390),0);
  assert.equal(fullscreenSide(195,390),0);assert.equal(fullscreenSide(401,390),0);
  assert.equal(fullscreenSide(40,390),-1);assert.equal(fullscreenSide(305,390),1);
});
test('same edge chains in one occurrence; opposite edges and changed occurrence reset',()=>{
  const start=fullscreenTap(null,1,4,1000);
  const pair=fullscreenTap(start,1,4,1190);
  assert.equal(pair.count,1);
  assert.equal(fullscreenTap(pair,1,4,1260).count,2);
  assert.equal(fullscreenTap(pair,-1,4,1260).count,0);
  assert.equal(fullscreenTap(pair,1,5,1260).count,0);
  assert.equal(fullscreenTap(pair,1,4,1450).count,0);
  assert.equal(fullscreenTap(pair,1,4,20).count,0);
});
