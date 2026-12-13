import {test} from 'node:test';
import assert from 'node:assert/strict';
import {promoteUpcoming,matchesQueueReview} from '../../src/services/playback/promoteUpcoming';
const q=['past','now','duplicate','spacer','duplicate','end'].map((id,i)=>({id,i}));
test('scattered occurrences move in queue order, preserving the earlier duplicate and untouched original',()=>{
  const result=promoteUpcoming(q,1,[5,4]);
  assert.deepEqual(result.map(x=>x.i),[0,1,4,5,2,3]);
  assert.equal(result[2],q[4]);assert.equal(result[4],q[2]);assert.equal(q[2].i,2);
});
test('current/past, stale position, repeated slot or an empty/no-op selection leave the queue alone',()=>{
  for(const positions of [[0],[1],[2,8],[2,2],[2.2],[],[3,2]])assert.equal(promoteUpcoming(q,1,positions),q);
});
test('same length reorder, equal-ID occurrence swap, changed current, playback restart, or shuffle revoke review',()=>{
  const match=(input:typeof q,index=1,token=3,shuffle=false)=>matchesQueueReview(input,index,token,shuffle,q,1,3);
  assert.equal(match(q),true);
  for(const changed of [[...q],[q[0],q[1],q[4],q[3],q[2],q[5]]])assert.equal(match(changed),false);
  assert.equal(match(q,2),false);assert.equal(match(q,1,4),false);assert.equal(match(q,1,3,true),false);
});
