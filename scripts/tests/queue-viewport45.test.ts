import test from 'node:test';
import assert from 'node:assert/strict';
import {browseOffset,queueEdge} from '../../src/services/playback/queueViewport';

test('the exact occurrence is offscreen only if neither edge overlaps the viewport',()=>{
  assert.equal(queueEdge(9,60,590,180),undefined); // 10 px still visible
  assert.equal(queueEdge(9,60,600,180),'up');
  assert.equal(queueEdge(9,60,360,180),'down');
  assert.equal(queueEdge(9,60,361,180),undefined); // 1 px enters
  assert.equal(queueEdge(9,60,0,0),undefined);
});

test('rotation and large text preserve fractional browse position of the same queue only',()=>{
  const song={id:'same'};
  const queue=[song,{id:'b'},song];
  const view={queue,row:1.37};
  assert.equal(browseOffset(view,queue,60),1.37*60);
  assert.equal(browseOffset(view,queue,94),1.37*94);
  assert.equal(browseOffset(view,[...queue],94),undefined);
  assert.equal(browseOffset({...view,row:NaN},queue,94),undefined);
  assert.equal(browseOffset({...view,row:-1},queue,94),undefined);
});
