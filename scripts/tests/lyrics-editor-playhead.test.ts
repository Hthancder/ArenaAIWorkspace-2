import assert from 'node:assert/strict';
import test from 'node:test';
import {indexEditorTimes,editorRowSignal} from '../../src/services/lyrics/editorPlayhead';
import {lrcRowAt,lrcRows} from '../../src/services/lyrics/lrcEdit';
test('indexed playback matches existing source-order rules for exact/duplicate/out-of-order times and backward seeks',()=>{
 const source='[ar:Fixture]\n[00:05.001]Third\nnot timed\n[00:01.50]First\n[00:01.50]Same timestamp last wins\n[00:04.50]Middle\n[00:06.01]Last';
 const rows=lrcRows(source),at=indexEditorTimes(rows);
 for(const atSec of [-1,0,1.49,1.5,1.51,4.5,5.1,6.01,90,2,0])assert.equal(at(atSec).row,lrcRowAt(rows,atSec));
 assert.deepEqual(at(1.5),{row:3,next:4.5});assert.equal(at(8).next,undefined);
 assert.deepEqual(indexEditorTimes([{time:null},{time:null}])(3),{row:-1,next:undefined});
});
test('only prior/new singing rows invalidate, with no notifications for steady playback, including after unsubscribe',()=>{
 const s=editorRowSignal(),hits:number[]=[];const off=[0,1,2,3].map(i=>s.watch(i,()=>hits.push(i)));
 s.set(1);s.set(1);s.set(1);assert.deepEqual(hits,[1]);assert.equal(s.has(1),true);
 s.set(3);assert.deepEqual(hits,[1,1,3]);off[3]();s.set(-1);assert.deepEqual(hits,[1,1,3]);off.forEach(f=>f());
});
test('a long score is read once when indexed and not revisited by playback ticks or paused seeks',()=>{
 let reads=0;const N=2400;
 const rows=Array.from({length:N},(_,i)=>({get time(){reads++;return i%3?i/2:null;}}));
 const seek=indexEditorTimes(rows);const cost=reads;
 for(let i=0;i<20000;i++)seek((i*0.15)%1200);
 assert.equal(reads,cost);assert.ok(cost>=N);assert.equal(seek(0).row,-1);
});
