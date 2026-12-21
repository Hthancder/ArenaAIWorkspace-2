import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionTransfer,reviewRows,type Transfer} from '../../src/services/playback/sessionTransfer';

function gate(){
  let open!:()=>void;
  const ready=new Promise<void>(resolve=>{open=resolve});
  return {open,ready};
}
function fixture(){
  const tx=createSessionTransfer(),events:string[]=[];
  let durable='A',visible='A';
  function request(id='B',options:Partial<Transfer>={}):Transfer{
    return {
      id,remember:true,signal:new AbortController().signal,
      stage:()=>{},verify:async()=>{},valid:()=>true,check:()=>undefined,probe:async()=>undefined,
      checkpoint:async phase=>{
        durable=phase==='committed'?id:visible;
        events.push(phase+' '+durable);
        return true;
      },
      publish:()=>{visible=id;events.push('publish '+id)},
      ...options,
    };
  }
  return {tx,events,request,state:()=>[visible,durable]};
}
test('F5 A until the durable checkpoint, B before first paint, only one publication',async()=>{
  const {tx,request,events,state}=fixture();
  const b=request(),write=b.checkpoint;
  b.checkpoint=async phase=>{
    await write(phase);
    assert.deepEqual(state(),['A',phase==='prepared'?'A':'B']);
    return true;
  };
  assert.equal(await tx.run(b),'opened');
  assert.deepEqual(events,['prepared A','committed B','publish B']);
  assert.equal(tx.busy(),false);
});
test('F5 memory disabled never checkpoints, manual save remains explicit',async()=>{
  const {tx,request,events}=fixture();
  assert.equal(await tx.run(request('B',{remember:false,keep:async()=>{events.push('save A')}})),'opened');
  assert.deepEqual(events,['save A','publish B']);
});
test('F2 unreadable B never saves a manual copy or publishes',async()=>{
  const {tx,request,events}=fixture();
  const result=await tx.run(request('B',{probe:async()=>'damaged',keep:async()=>{events.push('save')}}));
  assert.equal(result,'damaged');assert.deepEqual(events,[]);
});
test('F2/F6 removed shelf or stale owner prevents late source and queue changes',async()=>{
  for(const stage of ['verify','probe','keep','prepared','committed']){
    const {tx,request,state,events}=fixture();
    let valid=true;
    const b=request('B',{valid:()=>valid});
    const revoke=(s:string)=>{if(stage===s)valid=false};
    b.verify=async()=>revoke('verify');
    b.probe=async()=>{revoke('probe');return undefined};
    b.keep=async()=>revoke('keep');
    const write=b.checkpoint;
    b.checkpoint=async phase=>{revoke(phase);return write(phase)};
    assert.equal(await tx.run(b),'changed');
    assert.deepEqual(state(),['A','A']);
    assert.ok(!events.some(e=>e.startsWith('publish')));
  }
});
test('F3/F7 same selection shares work, newer choice aborts the slow probe',async()=>{
  const {tx,request,state,events}=fixture(),started=gate(),finish=gate();
  let cancelled=false;
  const b=request('B',{probe:async signal=>{started.open();await finish.ready;cancelled=signal.aborted;return undefined}});
  const first=tx.run(b);
  assert.equal(tx.run(b),first);
  await started.ready;
  const second=tx.run(request('C'));
  finish.open();
  assert.deepEqual(await Promise.all([first,second]),['cancelled','opened']);
  assert.equal(cancelled,true);assert.deepEqual(state(),['C','C']);
  assert.deepEqual(events,['prepared A','committed C','publish C']);
});
test('F3 only the latest waiting selection runs during exclusive commit',async()=>{
  const {tx,request,events}=fixture(),started=gate(),finish=gate();
  const b=request(),write=b.checkpoint;
  b.checkpoint=async phase=>{if(phase==='committed'){started.open();await finish.ready}return write(phase)};
  const first=tx.run(b);
  await started.ready;
  const middle=tx.run(request('C')),latest=tx.run(request('D'));
  assert.equal(await middle,'cancelled');
  assert.deepEqual(events,['prepared A']);
  finish.open();
  assert.deepEqual(await Promise.all([first,latest]),['opened','opened']);
  assert.deepEqual(events,['prepared A','committed B','publish B','prepared B','committed D','publish D']);
});
test('F3 selecting B again while B owns the writer cancels queued C without duplicating B',async()=>{
  const {tx,request,events}=fixture(),started=gate(),finish=gate();
  const b=request(),write=b.checkpoint;
  b.checkpoint=async phase=>{if(phase==='committed'){started.open();await finish.ready}return write(phase)};
  const first=tx.run(b);
  await started.ready;
  const middle=tx.run(request('C'));
  assert.equal(tx.run(request('B')),first);
  assert.equal(await middle,'cancelled');
  finish.open();
  assert.equal(await first,'opened');
  assert.deepEqual(events,['prepared A','committed B','publish B']);
});
test('F7 timer at final boundary restores A, no publish',async()=>{
  const {tx,request,events,state}=fixture();
  let expired=false;
  const b=request('B',{check:()=>expired?'timer':undefined}),write=b.checkpoint;
  b.checkpoint=async phase=>{if(phase==='committed')expired=true;return write(phase)};
  assert.equal(await tx.run(b),'timer');assert.deepEqual(state(),['A','A']);
  assert.deepEqual(events,['prepared A','committed B','restored A']);
});
test('F7 both storage failures are surfaced, including failed rollback',async()=>{
  for(const fail of ['prepared','committed','restored']){
    const {tx,request,events}=fixture();
    const b=request(),write=b.checkpoint;
    b.checkpoint=async phase=>{
      if(phase===fail)return false;
      await write(phase);
      return !(phase==='committed'&&fail==='restored');
    };
    assert.equal(await tx.run(b),fail==='restored'?'uncertain':'disk');
    assert.ok(!events.includes('publish B'));
  }
});
test('F4 require review of exact missing occurrences, retain selected duplicate',()=>{
  const source=['x','missing','x','y'];
  const plan=(index:number,ok?:number[])=>reviewRows(source,index,t=>t==='missing',ok);
  assert.equal(plan(2).reviewed,false);
  assert.equal(plan(2,[0]).reviewed,false);
  assert.equal(plan(1,[1]).cursor,-1);
  assert.deepEqual(plan(2,[1]),{rows:['x','x','y'],missing:[1],cursor:1,reviewed:true});
  assert.equal(source.length,4);
});
test('Automatic slots rotate after media readiness only, before publication',async()=>{
 const {tx,request,events,state}=fixture();
 const b=request('B',{automatic:true,keep:async()=>{events.push('auto')},arm:async()=>'unavailable'});
 assert.equal(await tx.run(b),'unavailable');
 assert.deepEqual(events,['prepared A']);
 assert.deepEqual(state(),['A','A']);
 events.length=0;
 b.arm=async()=>{events.push('armed');return undefined};
 assert.equal(await tx.run(b),'opened');
 assert.deepEqual(events,['prepared A','armed','auto','committed B','publish B']);
});

import {createQueueWork,queueWork,onQueueReplacement,notifyQueueReplacement} from '../../src/services/playback/queueReplacement';
test('F6 nested session work cannot revive an obsolete DJ decision',()=>{
 const work=createQueueWork(),before=work.ticket();
 let cancelled=0;
 const off=work.subscribe(()=>cancelled++);
 const restore=work.hold(),save=work.hold(),during=work.ticket();
 assert.ok(!before()&&!during());
 restore();restore();
 assert.equal(work.available(),false);
 save();off();
 assert.ok(work.ticket()&&!before()&&!during());
 work.invalidate();
 assert.equal(cancelled,2);
});
test('F6 a failed switch suspends DJ writes without transferring its grant',async()=>{
 const {tx,request}=fixture();
 const old=queueWork.ticket(),probe=gate(),started=gate();
 let changes=0;
 const off=onQueueReplacement(()=>changes++);
 try{
   const switching=tx.run(request('B',{probe:async()=>{started.open();await probe.ready;return 'damaged'}}));
   await started.ready;
   assert.ok(!old()&&!queueWork.available());
   const mid=queueWork.ticket();
   probe.open();
   assert.equal(await switching,'damaged');
   assert.ok(queueWork.ticket()&&!mid()&&!old());
   assert.equal(changes,0);
 }finally{off();probe.open()}
});
test('F6 one replacement for a double-tapped switch, no write across rollback',async()=>{
 const {tx,request}=fixture();
 let changes=0;
 const off=onQueueReplacement(()=>changes++);
 try{
   const old=queueWork.ticket();
   const failed=request('B',{checkpoint:async phase=>phase!=='committed',publish:notifyQueueReplacement});
   assert.equal(await tx.run(failed),'disk');
   assert.equal(changes,0);
   assert.ok(!old()&&queueWork.available());
   const success=request('C',{publish:notifyQueueReplacement});
   assert.deepEqual(await Promise.all([tx.run(success),tx.run(success)]),['opened','opened']);
   assert.equal(changes,1);
   assert.ok(queueWork.ticket()&&!old());
 }finally{off()}
});
