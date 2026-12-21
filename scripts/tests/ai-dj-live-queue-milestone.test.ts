import assert from 'node:assert/strict';
import {newTurnActivity,startTool,finishTool,liveQueueLookup} from '../../src/components/screens/djTurnActivity';
import {publicTurnReceipt} from '../../src/services/ai-dj/localActivityReceipt';

const item={position:2,track:{title:'PRIVATE_TRACK_MARKER',artist:'PRIVATE_ARTIST'},next:null};
const valid=(status:'ok'|'empty'|'partial',n:number)=>({status,matchCount:n,complete:status!=='partial',variableOrder:false,
  matches:Array(Math.min(3,n)).fill(item)});
function result(lookup:unknown,tool='dj-read-queue',failed=false){
 const r=finishTool(startTool(newTurnActivity(),tool),tool,failed,{tracks:[],lookup});
 const s=r.steps[0];
 assert.equal(publicTurnReceipt(r),undefined);
 assert.equal(JSON.stringify(r).includes('PRIVATE_'),false);
 assert.equal(s.count,undefined);assert.equal(liveQueueLookup({...s}),undefined);
 assert.equal(JSON.stringify(r).includes('matchCount'),false);
 return liveQueueLookup(s);
}
for(const [status,count] of [['ok',1],['ok',2],['ok',4096],['partial',0],['partial',21],['empty',0]] as const){
 assert.deepEqual(result(valid(status,count)),{status,count});
}
for(const status of ['unavailable','query_required']){
 assert.deepEqual(result({status}),{status});
 assert.equal(result({status,matchCount:150}),undefined);
}
for(const invalid of [null,[],{},valid('ok',0),valid('empty',1),valid('ok',4097),{...valid('partial',2),complete:true},
 {...valid('ok',4),matches:[item]},{...valid('ok',1),variableOrder:'off'},{...valid('ok',1),matchCount:NaN}]){
 assert.equal(result(invalid),undefined);
}
assert.equal(result(valid('ok',2),'dj-find-saved-tracks'),undefined);
assert.equal(result(valid('ok',2),'dj-read-queue',true),undefined);
console.log('PASS queue lookup milestone: live object only; exact, zero, lower bound, missing input, unavailable, malformed; no transcript/wire payload.');
