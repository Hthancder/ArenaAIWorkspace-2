import test from 'node:test';
import assert from 'node:assert/strict';
import {CollectionLayout} from '../../src/hooks/useCollectionViewport';

test('the end is addressable before 620 cells have individually measured',()=>{
  const rows=new CollectionLayout(620,64);
  assert.deepEqual(rows.frame(619),{index:619,length:64,offset:39616});
  assert.equal(rows.measureHeader(360),true);
  for(let i=0;i<8;i++)assert.equal(rows.measure(i,60),true);
  assert.equal(rows.measure(101,108),true);
  assert.equal(rows.measure(619,80),true);
  rows.rebuild();
  assert.deepEqual(rows.frame(101),{index:101,length:108,offset:6420});
  assert.deepEqual(rows.frame(619),{index:619,length:80,offset:37548});
});
test('fractional geometry, zero/NaN and repeated subpixel layout reports are bounded',()=>{
  const rows=new CollectionLayout(26,62);
  assert.equal(rows.measure(-1,90),false);
  assert.equal(rows.measure(26,90),false);
  assert.equal(rows.measure(4,NaN),false);
  assert.equal(rows.measure(4,0),false);
  assert.equal(rows.measureHeader(-1),false);
  assert.equal(rows.measure(4,77.25),true);
  assert.equal(rows.measure(4,77.5),false);
  assert.equal(rows.measureHeader(115.5),true);
  rows.rebuild();
  assert.deepEqual(rows.frame(5),{index:5,length:62,offset:440.75});
});

test('a refreshed long list starts with the real header already measured in the previous filter',()=>{
  const rows=new CollectionLayout(620,60,382.5);
  assert.deepEqual(rows.frame(600),{index:600,length:60,offset:36382.5});
});
