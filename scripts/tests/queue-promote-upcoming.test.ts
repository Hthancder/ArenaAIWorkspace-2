import {test} from 'node:test';
import assert from 'node:assert/strict';
import {promoteUpcoming,matchesQueueReview,rankUpcoming,selectionOrder,shiftSelected,toggleSelected,type QueueSelection} from '../../src/services/playback/promoteUpcoming';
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

test('switching between a handmade set, original line and tap order keeps all three independent',()=>{
  const selected: QueueSelection = {picks:[5,2,4], order:'queue'};
  assert.deepEqual(selectionOrder(selected),[2,4,5]);
  assert.equal(shiftSelected(selected,2,-1),selected);
  assert.equal(shiftSelected(selected,5,1),selected);
  let edited = shiftSelected(selected,4,-1);
  assert.deepEqual(selectionOrder(edited),[4,2,5]);
  assert.deepEqual(selectionOrder({...edited,order:'picked'}),[5,2,4]);
  assert.deepEqual(selectionOrder({...edited,order:'queue'}),[2,4,5]);
  edited=toggleSelected(toggleSelected(edited,[2]),[3]);
  assert.deepEqual(selectionOrder(edited),[4,5,3]);
  assert.deepEqual(edited.picks,[5,4,3]);
  assert.deepEqual(rankUpcoming(q,1,selectionOrder(edited)).map(x=>x.i),[0,1,4,5,3,2]);
  for(const idx of [5,4,3])edited=toggleSelected(edited,[idx]);
  assert.equal(edited.order,'queue');assert.equal(edited.custom,undefined);
});

test('album results overlap older picks without duplicating or replacing hand-ranked occurrences', () => {
  const selected: QueueSelection = {picks:[5,2], custom:[2,5], order:'custom'};
  const group = [3,4,5];
  const added = toggleSelected(selected, group);
  assert.deepEqual(added.picks,[5,2,3,4]);
  assert.deepEqual(selectionOrder(added),[2,5,3,4]);
  const removed = toggleSelected(added, group);
  assert.deepEqual(removed.picks,[2]);
  assert.deepEqual(selectionOrder(removed),[2]);
});
