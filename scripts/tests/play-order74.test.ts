import test from 'node:test';
import assert from 'node:assert/strict';
import type {Track} from '../../src/types/music';
import {editRows} from '../../src/services/playback/queueRowEdit';
import {entry} from '../../src/services/playback/playerLook';
import {backOne,editedRound,nextRoundSlot,packRound,readRound,reconcileRound,selectSlot,withoutBlocked} from '../../src/services/playback/listeningOrder';
const track=(id:string)=>entry({id,title:'Rain',artist:'A',source:'itunes',durationSec:100} as Track);
const queue=Array.from({length:21},(_,i)=>track(String(i)));
const local=(i:number)=>i>=3&&i<=9;
const all=()=>true;
test('Seven local slots exhaust once, even under a constant random source. Reconnect restores only unheard slots.',()=>{
  for(const n of [0,.4,.95,.999999]){
    let round=reconcileRound(undefined,queue,3,()=>n);
    const heard=new Set([3]);
    for(let k=0;k<6;k++){
      const next=nextRoundSlot(round,local,false);
      assert.ok(local(next)&&!heard.has(next));
      round=selectSlot(round,next,false);
      heard.add(next);
    }
    assert.equal(nextRoundSlot(round,local,false),-1);
    assert.equal(round.pending.length,14);
    assert.ok(round.pending.every(i=>!heard.has(i)));
    assert.ok(nextRoundSlot(round,all,false)>=0);
  }
});
test('Previous follows actual playback and Next replays the same recording, skipping blocked slots',()=>{
  const a=reconcileRound(undefined,queue,3);
  const b=selectSlot(a,8,false),c=selectSlot(b,5,false);
  const back=backOne(c,local)!;
  assert.equal(back.at,8);
  assert.equal(nextRoundSlot(back,local,false),5);
  assert.equal(backOne(c,i=>i!==8)!.at,3);
  assert.equal(backOne(a,all),undefined);
});
test('Repeated IDs, insert-next batches and moving an earlier row do not reshuffle the remaining slots',()=>{
  const a=reconcileRound(undefined,queue,3);
  const b=selectSlot(a,8,false);
  const q=[...queue];q.splice(9,0,track('8'),track('8'));
  const c=reconcileRound(b,q,8);
  assert.deepEqual(c.pending.slice(0,2),[9,10]);
  assert.deepEqual(c.pending.slice(2).map(i=>q[i]),b.pending.map(i=>queue[i]));
  const moved=q.slice();moved.splice(8,0,...moved.splice(3,1));
  const d=editedRound(c,moved,7,3,8);
  assert.equal(nextRoundSlot(d,all,false),8);
  assert.equal(new Set(packRound(d,moved,7)).size,moved.length);
});
test('Blocked rows before and after current preserve its precise occurrence and cursor',()=>{
  const q=[track('1'),track('1'),track('2'),track('1'),track('1')];
  const result=withoutBlocked(q,3,'1');
  assert.equal(result.queueIndex,1);
  assert.equal(result.queue[1],q[3]);
  assert.equal(result.queue.length,2);
  assert.equal(withoutBlocked(q,2,'3').queue,q);
});
test('Repeat all crosses multiple rounds, never repeats the boundary song and can go back across a boundary',()=>{
  let round=reconcileRound(undefined,queue,3);
  for(let cycle=0;cycle<8;cycle++){
    const seen=new Set([round.at]);
    for(let i=1;i<7;i++){
      round=selectSlot(round,nextRoundSlot(round,local,true),true);
      assert.ok(!seen.has(round.at));seen.add(round.at);
    }
    const wrap=selectSlot(round,nextRoundSlot(round,local,true),true);
    assert.notEqual(round.at,wrap.at);
    assert.equal(backOne(wrap,local)?.at,round.at);
    round=wrap;
  }
});
test('Restart uses the exact past and future, discards corrupt or truncated plans',()=>{
  const b=selectSlot(reconcileRound(undefined,queue,3),7,false);
  const order=packRound(b,queue,7);
  const restored=readRound(queue,7,order)!;
  assert.deepEqual(restored.pending,b.pending);
  assert.deepEqual(restored.past,b.past);
  for(const bad of [null,'1',[],queue.map(()=>0),queue.map((_,i)=>i+1),[...order!.slice(1),1.5]])
    assert.equal(readRound(queue,7,bad),undefined);
  assert.equal(readRound(queue.slice(1),6,order),undefined);
  assert.equal(packRound(b,queue,8),undefined);
  assert.equal(packRound(b,[...queue],7),undefined);
});

test('An unpinned move leaves shuffle intact. Play Next can pin a physically adjacent occurrence.',()=>{
  const deck=reconcileRound(undefined,queue,3,()=>.33);
  assert.equal(nextRoundSlot(deck,local,false),8);
  const moved=queue.slice();
  moved.splice(12,0,...moved.splice(4,1));
  const untouched=editedRound(deck,moved,3,4,12);
  assert.deepEqual(untouched.pending.map(i=>moved[i]),deck.pending.map(i=>queue[i]));
  const pinned=editedRound(deck,queue.slice(),3,4,4);
  assert.equal(nextRoundSlot(pinned,local,false),4);
  assert.equal(nextRoundSlot(selectSlot(pinned,4,false),local,false),8);
});

test('Every move and removal preserves each duplicate occurrence, deck and back history',()=>{
  const rows=Array(7).fill(track('same'));
  const order=[4,1,3,6,0,2,5];
  const deck=readRound(rows,3,order)!;
  for(let from=0;from<rows.length;from++){
    for(const to of [undefined,...order]){
      const edit=editRows(rows,3,from,to);
      if(!edit)continue;
      const next=editedRound(deck,edit.queue,edit.index,from,to);
      const slots=editRows(rows.map((_,i)=>i),3,from,to)!;
      const expected=order.filter(i=>i!==from||to!==undefined);
      if(to===edit.index+1){
        expected.splice(expected.indexOf(from),1);
        expected.splice(expected.indexOf(3)+1,0,from);
      }
      assert.deepEqual(packRound(next,edit.queue,edit.index)!.map(i=>slots.queue[i]),expected);
    }
  }
});
