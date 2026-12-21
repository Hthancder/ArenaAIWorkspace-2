import assert from 'node:assert/strict';
import {normalizeSession,createSession,aiDjShareableHistory} from '../../src/services/ai-dj/sessions';
const trace={total:1,steps:[{tool:'dj-search-catalogue',phase:'done',ordinal:1,count:3,query:'DO NOT RETAIN'}],summary:'DO NOT RETAIN'};
const turn={role:'assistant',text:'Two songs.',scopeVersion:1,trace};
const session=normalizeSession({...createSession(),turns:[turn]})!;
assert.deepEqual(session.turns[0].localActivity,{total:1,steps:[{tool:'dj-search-catalogue',phase:'done',ordinal:1,count:3}]});
assert.ok(!JSON.stringify(session).includes('DO NOT RETAIN'));
assert.deepEqual(aiDjShareableHistory(session.turns,undefined),[{role:'assistant',content:'Two songs.'}]);
assert.deepEqual(normalizeSession(session)!.turns[0].localActivity,session.turns[0].localActivity);
for(const change of [{role:'user'},{interrupted:true},{messageOnly:true},{scopeVersion:undefined},
  {privateScopes:['library'],privateRecipient:'a'},{trace:{...trace,steps:[{...trace.steps[0],tool:'dj-suggest-memory'}]}},
  {trace:{...trace,steps:[{...trace.steps[0],phase:'running'}]}},{trace:{total:23,steps:trace.steps}}]){
  const checked=normalizeSession({...createSession(),turns:[{...turn,...change}]})!;
  assert.equal(checked.turns[0]?.localActivity,undefined);
}
console.log('PASS public receipt survives reopening, carries no raw or private details, never enters provider history');

// Explicitly stamped, completed search counts may survive a hard reload between public
// rounds. Raw live traces, tools other than public search, and private contexts may not.
const pending={role:'user',delivery:'unconfirmed',text:'find piano',localActivity:trace};
const cold=normalizeSession({...createSession(),turns:[pending]})!;
assert.deepEqual(cold.turns[0].localActivity,session.turns[0].localActivity);
assert.ok(!JSON.stringify(cold).includes('DO NOT RETAIN'));
assert.deepEqual(aiDjShareableHistory(cold.turns,undefined),[]);
for(const change of [{delivery:undefined},{privateScopes:['library']},{clockRecipient:'x'},{messageOnly:true},
  {trace,localActivity:undefined},...['dj-search-web','dj-web-read','dj-propose-queue','dj-read-queue','dj-suggest-memory']
    .map(tool=>({localActivity:{...trace,steps:[{...trace.steps[0],tool}]}})),
  ...['running','failed','unconfirmed'].map(phase=>({localActivity:{...trace,steps:[{...trace.steps[0],phase}]}}))]){
  assert.equal(normalizeSession({...createSession(),turns:[{...pending,...change}]})!.turns[0].localActivity,undefined);
}
