import assert from 'node:assert/strict';
import {queueStartAction, type QueueStartResult} from '../../src/services/playback/queueStartOwnership';

const attempt=(result:QueueStartResult,token:number,queueOwned=true)=>
  queueStartAction(result,token,result==='missing-local'?token:token+1,queueOwned);
const chain=['B','C','D'];
const outcomes:QueueStartResult[]=['missing-local','failed','started'];
let token=12;
const tried:string[]=[];
for(let i=0;i<chain.length;){
  tried.push(chain[i]);
  const action=attempt(outcomes[i],token);
  if(action==='started')break;
  assert.equal(action,'retry',chain[i]);
  if(outcomes[i]!=='missing-local')token++;
  i++;
}
assert.deepEqual(tried,['B','C','D'],'failed B and C must advance through the same queue to D');
assert.equal(attempt('missing-local',token,false),'ignore','replacement queue owns no old retry');
assert.equal(queueStartAction('superseded',token,token+1,true),'ignore');
console.log('PASS A → B(missing file) → C(decoder failure) → D(started); replaced queue and superseded results are ignored.');
