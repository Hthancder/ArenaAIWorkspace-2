import assert from 'node:assert/strict';
import test from 'node:test';
import {fileBindings,newIdentity,prepareMoves,recoverMoves,sameLocalFile,validMoves,emptyMoves,type Move} from '../../src/services/local/moveIdentity';
import {archive,capture,decodeShelf,fresh,inspect,keepOutgoing,pinSaved,replace,restored,stageRotation,type Capture,type Shelf} from '../../src/services/playback/savedSessions';
import {entry,origin} from '../../src/services/playback/playerLook';
import {createSessionTransfer,type Transfer} from '../../src/services/playback/sessionTransfer';
import {makeGate} from '../../src/services/spaces/gate';

const sample={source:'itunes' as const,id:'x',title:'X',artist:'Test',durationSec:240,artworkUrl:''};
const a:Capture={queue:[entry(sample,'P'),entry({...sample,id:'y'}),entry(sample,'Q'),entry({...sample,id:'z'})],
  index:2,positionSec:157,paused:true,shuffle:true,repeat:'ONE',stopAfterQueue:false};

test('F4 filter before window, report every skipped row and retain exact Q occurrence',()=>{
  const queue=Array.from({length:1000},(_,i)=>entry(i<90||i===597?{...sample,source:'synth' as const}:sample,i===600?'Q':'P'));
  const check=inspect(queue,600),saved=capture({...a,queue,index:600},'Mix');
  assert.deepEqual(check,{start:549,end:850,omitted:91,outside:609,count:300,blocked:false});
  assert.equal(saved.index,50);assert.equal(saved.cursor,origin(queue[600])?.key);
  assert.equal(saved.queue[saved.index]._playerRow?.playlist,'Q');
  assert.equal(inspect(queue,597).blocked,true);
  assert.throws(()=>capture({...a,queue,index:597},'Unsafe'));
  const almost=[...queue.slice(98,398),entry({...sample,source:'synth' as const})];
  assert.equal(inspect(almost,10).omitted,1);
  assert.throws(()=>keepOutgoing({...fresh,autoKeep:true},{...a,queue:almost,index:10},undefined,true),/review/);
});
function full():Shelf{
  let b:Shelf={...fresh,revision:4,autoKeep:true};
  for(const [i,name] of ['B','C','D'].entries()){
    b=replace(b,{...capture(a,name),automatic:true,updated:i});
  }
  return b;
}
const names=(b:Shelf)=>b.items.map(s=>s.name);
test('F5 stop process at every durable point: pending keeps C; only a matching owner can retire it',async()=>{
  for(const phase of ['stage','commit','complete','other']){
    const original=full();
    let disk=JSON.stringify(original),proof:string|undefined;
    const reboot=()=>archive(async()=>disk,async v=>{disk=JSON.stringify(v);return true},async()=>proof);
    const db=reboot(),book=await db.load();
    const {item,next}=keepOutgoing(book,a,undefined,true,book.items[2].id);
    const tx=await db.stage(book,next,item);
    assert.deepEqual(names(JSON.parse(disk)),['D','C','B']);
    if(phase==='commit'||phase==='complete')proof=tx.ticket;
    else if(phase==='other')proof='not-this-transfer';
    if(phase==='complete')await tx.settle(true);
    const again=await reboot().load();
    const committed=proof===tx.ticket;
    assert.deepEqual(names(again),committed?['X','D','B']:['D','C','B']);
    if(committed){
      assert.equal(again.items[0].positionSec,157);
      assert.equal(again.items[0].cursor,origin(a.queue[2])?.key);
      assert.equal(again.items[0].queue[2]._playerRow?.playlist,'Q');
    }
    assert.deepEqual(await reboot().load(),again);
    assert.equal(again.revision,book.revision+Number(committed));
    assert.ok(!('pendingRotation' in JSON.parse(disk)));
  }
});
test('F7 reject a stale compensation over a newer pin or an attempted manual retirement',async()=>{
  let disk=JSON.stringify(full());
  const db=archive(async()=>disk,async v=>{disk=JSON.stringify(v);return true});
  const book=await db.load(),{item,next}=keepOutgoing(book,a,undefined,true,book.items[2].id);
  const tx=await db.stage(book,next,item);
  const edited={...pinSaved(book,book.items[1]),revision:book.revision+1};
  disk=JSON.stringify(edited);
  await assert.rejects(tx.settle(false),/stale/);
  assert.ok(decodeShelf(disk).items[0].pinned);
  assert.throws(()=>stageRotation(edited,{...next,items:[item,...edited.items.slice(1)]},item,'attempt'));
});
test('F2/F6/F7 real shelf and transfer: silent preparation, disk/stop failures do not evict C or publish',async()=>{
  for(const mode of ['normal','disk','stop','timer','deleted']){
    let disk=JSON.stringify(full()),receipt:string|undefined;
    const db=archive(async()=>disk,async v=>{disk=JSON.stringify(v);return true},async()=>receipt);
    const book=await db.load(),{item,next}=keepOutgoing(book,a,undefined,true,book.items[2].id);
    let issue:'timer'|'cancelled'|undefined,visible='A',events=0;
    const transfer=createSessionTransfer();
    const outcome=await transfer.run({
      id:'B',stage(){},signal:new AbortController().signal,remember:true,automatic:true,
      valid:()=>true,check:()=>issue,probe:async()=>undefined,verify:async()=>db.checked(book),
      keep:async()=>{
        const op=await db.stage(book,next,item);
        return {ticket:op.ticket,settle:async ok=>{await op.settle(ok)}};
      },
      checkpoint:async(phase,ticket)=>{
        if(phase==='committed'){
          if(mode==='disk')return false;
          receipt=ticket;
          if(mode==='stop')issue='cancelled';
          if(mode==='timer')issue='timer';
          if(mode==='deleted')disk=JSON.stringify({...book,revision:5,items:book.items.slice(0,-1)});
        }else receipt=undefined;
        return true;
      },
      publish:()=>{visible='B';events++},
    });
    assert.equal(visible,mode==='normal'?'B':'A');
    assert.equal(events,Number(mode==='normal'));
    assert.equal(outcome,mode==='normal'?'opened':mode==='stop'?'cancelled':mode==='deleted'?'uncertain':mode);
    assert.deepEqual(names(await db.load()),mode==='normal'?['X','D','B']:mode==='deleted'?['D','C']:['D','C','B']);
  }
});
test('F3/G5 newest waiting choice inherits only an actual publication; deferred color follows the final owner',async()=>{
  for(const mode of ['opened','failed','edited']){
    const tx=createSessionTransfer();
    let start!:()=>void,release!:()=>void;
    const started=new Promise<void>(r=>start=r),ready=new Promise<void>(r=>release=r);
    let owner='A',epoch=0;
    const paints:string[]=[],events:string[]=[];
    const gate=makeGate(()=>paints.push(owner));
    const finishEdit=gate.hold(),finishSwitch=gate.hold();
    gate.request();
    function request(id:string):Transfer{
      let expected=owner;const stamp=epoch;
      return {id,signal:new AbortController().signal,remember:true,stage(){},valid:()=>true,
        inherit(){if(stamp===epoch)expected=owner},
        check:()=>owner===expected&&stamp===epoch?undefined:'changed',
        probe:async()=>undefined,verify:async()=>{},
        async checkpoint(phase){
          if(id==='B'&&phase==='committed'){start();await ready;if(mode==='failed')return false}
          return true;
        },
        publish(){owner=id;events.push(id);gate.request()},
      };
    }
    const first=tx.run(request('B'));await started;
    const second=tx.run(request('C')),last=tx.run(request('D'));assert.equal(await second,'cancelled');
    finishEdit();assert.deepEqual(paints,[]);
    if(mode==='edited')epoch++;
    release();
    await Promise.all([first,last]);finishSwitch();
    assert.deepEqual(events,mode==='opened'?['B','D']:mode==='failed'?['D']:[]);
    assert.deepEqual(paints,mode==='edited'?['A']:['D']);
  }
});

test('F4/F5 interrupted move preserves one logical identity, a same-path decoy never acquires it',async()=>{
  const identity=newIdentity(),decoy=newIdentity(),id='lf:Old.wav';
  const staged:Move={id,identity,from:'Old.wav',to:'New.wav',proof:'original-content',pending:true};
  const move=prepareMoves(emptyMoves,[staged]);
  assert.ok(validMoves(move));
  assert.ok(!validMoves({...move,version:2}));
  assert.throws(()=>prepareMoves(emptyMoves,[{...staged,to:'../outside.wav'}]));
  const recovered=await recoverMoves(move,async p=>p==='Old.wav'?'different-content':'original-content');
  const bind=fileBindings(recovered.book);
  assert.equal(bind('New.wav',identity),id);
  assert.notEqual(bind('Old.wav',decoy),id);
  assert.notEqual(bind('Old.wav',identity),id);
  assert.notEqual(bind('New.wav',decoy),id);
  const second=prepareMoves(recovered.book,[{...staged,from:'New.wav',to:'Final.wav'}]);
  const after=await recoverMoves(second,async p=>p==='Final.wav'?'original-content':undefined);
  assert.equal(after.book.entries.length,1);
  assert.equal(fileBindings(after.book)('Final.wav',identity),id);
  for(const probe of [async()=>undefined,async()=>'original-content']){
    const unavailable=await recoverMoves(move,probe);
    assert.equal(unavailable.resolved.length,0);
    assert.ok(unavailable.book.entries[0].pending);
    assert.notEqual(fileBindings(unavailable.book)('Old.wav',identity),id);
  }
  const restoredOld=await recoverMoves(move,async p=>p==='Old.wav'?'original-content':undefined);
  assert.equal(fileBindings(restoredOld.book)('Old.wav',identity),id);
});
test('F4 unconfirmed re-import and legacy rows cannot authorize a file solely by name',()=>{
  const t={...sample,id:'lf:Chieu.wav',source:'local' as const,localIdentity:newIdentity()},other={...t,localIdentity:newIdentity()};
  const x=capture({...a,queue:[entry(t,'P'),entry(t,'Q')],index:1},'A');
  const shelf=decodeShelf(JSON.stringify(replace(fresh,x)));
  const row=restored(shelf.items[0])[1];
  assert.equal(sameLocalFile(row,t),true);
  assert.equal(sameLocalFile(row,other),false);
  assert.equal(sameLocalFile({...row,localIdentity:undefined},t),false);
  assert.equal(origin(row)?.playlist,'Q');
});
