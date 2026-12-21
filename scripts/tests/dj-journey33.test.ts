import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Track} from '../../src/types/music';
import {prepareJourney,closeJourney,previewJourney,manualQueueChange,retireFuture,journeyStep,type JourneyFrame}
  from '../../src/services/playback/djJourney';
import {entry,origin} from '../../src/services/playback/playerLook';

const recording=(id:string,album='Bản gốc'):Track=>({
  id,artist:'An Nhiên',title:'Đường về',album,source:'itunes',durationSec:135,artworkUrl:'',
});
const copy=(id:string,at=30)=>({...recording(id),savedAlbumAt:at});
const first=entry(recording('one'),'playlist-one'),twice=entry(recording('one'),'playlist-two');
const rows=[recording('past'),recording('head'),recording('a'),first,twice,recording('b')];
const start:JourneyFrame={queue:rows,queueIndex:1};
const ids=(q:readonly Track[])=>q.map(t=>t.id);
function set(before=start,tracks=[copy('b'),copy('x'),copy('one')]){
  const frame=prepareJourney({queue:before.queue,index:before.queueIndex,tracks,journey:before.journey,token:3,end:'return',guard:()=>true},'id');
  assert.ok(frame?.journey);
  return frame;
}
test('One temporary splice preserves queue entries and never touches the head',()=>{
  const frame=set(),j=frame.journey!;
  assert.deepEqual(ids(frame.queue),['past','head','b','x','one','a','one']);
  assert.equal(frame.queue[1],rows[1]);
  assert.equal(frame.queue[2].savedAlbumAt,30);
  assert.deepEqual(origin(frame.queue[4]),origin(first));
  assert.equal(frame.queue[6],twice);
  assert.equal(j.borrowed,2);
  assert.equal(j.total,3);
  assert.equal(j.played,0);
  assert.deepEqual(previewJourney(rows,1,[copy('b'),copy('x'),copy('one')]),{borrowed:2,tail:[rows[2],twice]});
  assert.equal(JSON.stringify(j).includes('seats'),false);
  assert.deepEqual(retireFuture(frame.queue,j),rows);
  assert.deepEqual(closeJourney(frame,'stopped').queue,rows);
});
test('Edit after the first entry: preserve on-air identity, pins and original occurrence order',()=>{
  const old=journeyStep(set(),2,'finish',false);
  const next=set(old,[copy('one'),copy('extra')]);
  assert.equal(next.queue[2],old.queue[2]);
  assert.equal(next.queue[3],old.queue[4]);
  assert.deepEqual(ids(next.queue),['past','head','b','one','extra','a','one']);
  assert.equal(next.journey?.played,1);
  assert.deepEqual(ids(next.journey!.remaining),['one','extra']);
  const stop=closeJourney(next,'stopped');
  assert.equal(stop.queue[2],old.queue[2]);
  assert.equal(stop.queueIndex,2);
  assert.deepEqual(ids(stop.queue),['past','head','b','a','one','one']);
  assert.equal(stop.queue[4],first);
  assert.equal(stop.queue[5],twice);
  assert.deepEqual(stop.queue,retireFuture(next.queue,next.journey));
  assert.equal(stop.journeyEnd?.reason,'stopped');
  assert.equal(closeJourney(next,'disabled').journeyEnd,undefined);
  assert.equal(closeJourney(next,'offline').journeyEnd,undefined);
});
test('One intentional skip, one failure, then finish: no implicit dislike for missing or late items',()=>{
  let f=journeyStep(set(),2,'skip',true);
  assert.deepEqual(f.journey?.skips,[]); // the old head is not in the set
  f=journeyStep(f,3,'skip',true);
  assert.deepEqual(f.journey?.skips,[0]);
  f=journeyStep(f,4,'error',true);
  assert.deepEqual(f.journey?.failed,[1]);
  f=journeyStep(f,5,'skip',false);
  assert.equal(f.journey,undefined);
  assert.equal(f.journeyEnd?.reason,'finished');
  assert.deepEqual(f.journeyEnd?.skips,[0]);
  assert.deepEqual(f.journeyEnd?.failed,[1]);
  assert.equal(f.queue[5],rows[2]);
  assert.equal(f.queueIndex,5);
});
test('A missing future is reported as such; restore all when none of the set could start',()=>{
  const f=set();
  const skips=journeyStep(f,4,'finish',false);
  assert.deepEqual(skips.journey?.failed,[0,1]);
  assert.equal(skips.journey?.played,3);
  assert.deepEqual(skips.journey?.remaining,[]);
  const unavailable=journeyStep(f,undefined,'finish',false);
  assert.equal(unavailable.journeyEnd?.reason,'unavailable');
  assert.deepEqual(unavailable.journeyEnd?.failed,[0,1,2]);
  assert.deepEqual(unavailable.queue,rows);
  assert.equal(unavailable.queueIndex,1);
});
test('A plain append survives a stop. An explicit reorder or a deletion outranks the old lease',()=>{
  const f=set(),extra=recording('added');
  const appended=manualQueueChange(f,[...f.queue,extra]);
  assert.equal(appended.journey?.id,f.journey?.id);
  assert.deepEqual(closeJourney(appended,'offline').queue,[...rows,extra]);
  const moved=[...f.queue.slice(0,2),...f.queue.slice(3)];
  const change=manualQueueChange(f,moved);
  assert.equal(change.journey,undefined);
  assert.equal(change.journeyEnd?.reason,'changed');
  assert.equal(change.queue,moved);
  assert.equal(closeJourney(change,'stopped'),change);
});
test('Only exact versions may borrow, and new drafts cannot reuse the head or spent rows',()=>{
  const versions=[recording('head'),recording('x','Live'),copy('x',31),copy('x',30)];
  const exact=previewJourney(versions,0,[copy('x',30)]);
  assert.deepEqual(exact,{borrowed:1,tail:versions.slice(1,3)});
  for(const bad of [[],[copy('head')],[copy('one'),copy('one')],Array.from({length:9},(_,i)=>copy('x'+i))])
    assert.equal(previewJourney(rows,1,bad),undefined);
  const f=journeyStep(set(),2,'finish',false);
  assert.equal(previewJourney(f.queue,2,[copy('b')],f.journey),undefined);
  assert.equal(previewJourney(f.queue,2,[copy('head')],f.journey),undefined);
  assert.equal(previewJourney(f.queue,3,[copy('extra')],f.journey),undefined);
  assert.equal(previewJourney(f.queue,2,[copy('extra')],JSON.parse(JSON.stringify(f.journey))),undefined);
  assert.equal(previewJourney(f.queue,2,Array.from({length:8},(_,i)=>copy('x'+i)),f.journey),undefined);
});
test('Every interrupted prefix preserves original nonselected occurrence identity and visit sequence',()=>{
  const pool=['a','b','one','x','y','z'];
  let n=0;
  for(const a of pool)for(const b of pool)for(const c of pool){
    if(new Set([a,b,c]).size<3)continue;
    let f=set(start,[copy(a),copy(b),copy(c)]);
    let original=rows.slice(2);
    for(let i=0;i<=3;i++){
      const stop=closeJourney(f,'stopped');
      assert.deepEqual(stop.queue,[...f.queue.slice(0,2+i),...original]);
      assert.ok(original.every((t,j)=>stop.queue[j+2+i]===t));
      if(i<3){
        f=journeyStep(f,2+i,'finish',false);
        const at=original.findIndex(t=>t.id===f.queue[f.queueIndex].id);
        if(at>=0)original.splice(at,1);
      }
      n++;
    }
  }
  assert.equal(n,480);
});

test('A queue-only set is a permutation of actual references; never a replacement or a network URL injection',()=>{
  const queue=[...rows,recording('extra')];
  const select=(tracks:Track[])=>prepareJourney({
    queue,index:1,tracks,source:'queue',token:1,end:'stop',guard:()=>true,
  },'queue');
  const base=select([twice,rows[2],rows[5]])!;
  assert.equal(base.journey?.source,'queue');
  assert.equal(base.queue[2],twice);
  assert.equal(base.queue[5],first);
  assert.equal(base.journey?.borrowed,3);
  assert.deepEqual(retireFuture(base.queue,base.journey),queue);
  assert.equal(select([{...twice}]),undefined);
  assert.equal(select([{...twice,streamUrl:'https://not-queued.invalid/'}]),undefined);
  assert.equal(select([rows[0]]),undefined);
  assert.equal(select([twice,first]),undefined);
  const moved=journeyStep(base,2,'finish',false);
  const redraft=prepareJourney({source:'queue',journey:moved.journey,queue:moved.queue,index:2,token:2,
    end:'return',tracks:[queue[6],rows[2]],guard:()=>true},'other')!;
  assert.equal(redraft.queue[2],twice);
  assert.equal(redraft.queue[3],queue[6]);
  assert.equal(redraft.queue[4],rows[2]);
  assert.equal(redraft.queue[5],first);
  assert.equal(redraft.journey?.id,'queue');
  assert.deepEqual(closeJourney(redraft,'offline').queue,[rows[0],rows[1],twice,rows[2],first,rows[5],queue[6]]);
  assert.equal(previewJourney(base.queue,1,[rows[2]],base.journey,'device'),undefined);
  assert.equal(previewJourney(moved.queue,2,[twice],moved.journey,'queue'),undefined);
  assert.equal(previewJourney(moved.queue,2,[first],moved.journey,'queue'),undefined);
});

test('A decoder still waiting for audio cannot confer a listened-to receipt on an ended set',()=>{
  const first=journeyStep(set(),2,'finish',false);
  const stopped=closeJourney(first,'stopped',false);
  assert.equal(stopped.queueIndex,first.queueIndex);
  assert.equal(stopped.queue[2],first.queue[2]);
  assert.equal(stopped.journeyEnd?.played,0);
  const next=journeyStep(first,3,'finish',false);
  assert.equal(closeJourney(next,'stopped',false).journeyEnd?.played,1);
  assert.equal(closeJourney(next,'stopped',true).journeyEnd?.played,2);
});
