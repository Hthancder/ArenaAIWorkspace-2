import test from 'node:test';
import assert from 'node:assert/strict';
import {projectQueue} from '../../src/services/playback/projectQueue';
test('preserve duplicate occurrence when earlier entries excluded',()=>{
 assert.deepEqual(projectQueue(['x','a','b','a','c'],3,t=>t!=='x'),{queue:['a','b','a','c'],index:2,same:true});
});
test('filtered current resets position for first following or preceding remaining track',()=>{
 assert.deepEqual(projectQueue(['a','x','b'],1,t=>t!=='x'),{queue:['a','b'],index:1,same:false});
 assert.deepEqual(projectQueue(['a','x'],1,t=>t!=='x'),{queue:['a'],index:0,same:false});
 assert.deepEqual(projectQueue(['x'],0,t=>t!=='x'),{queue:[],index:0,same:false});
});
test('bounded session retains exact occurrence even when cursor falls outside original prefix',()=>{
 const q=Array.from({length:500},(_,i)=>i); const s=projectQueue(q,350,()=>true,300);
 assert.equal(s.queue.length,300);assert.equal(s.queue[s.index],350);assert.equal(s.same,true);
});
