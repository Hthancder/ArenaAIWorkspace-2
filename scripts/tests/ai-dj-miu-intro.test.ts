import test from 'node:test';
import assert from 'node:assert/strict';
import {firstTake,introBrief,introSample,validIntroRecord} from '../../src/services/ai/miuIntro';
import {activeRole,blankRoles,editDjRoles,roleKey,validRoleStyle} from '../../src/services/ai-dj/roles';

test('setup offers a local, reversible music example; appearance is never a personality label',()=>{
  const old={playerStyle:'TYPOGRAPHY',startTab:'home',profileName:'private',notes:['private'],theme:'private',history:'private'};
  assert.deepEqual(firstTake(true,old),{focus:'lyrics',rhythm:'short',vi:true});
  assert.equal(firstTake(false,{...old,playerStyle:'LIQUID',startTab:'search'}).focus,'discover');
  assert.equal(firstTake(true,{...old,playerStyle:'LIQUID'}).focus,'song');
  const samples=new Set<string>(),briefs=new Set<string>();
  for(const focus of ['song','album','lyrics','discover'] as const){
    for(const rhythm of ['short','story'] as const){
      for(const vi of [true,false]){
        const take={...old,focus,rhythm,vi};
        samples.add(introSample(take));briefs.add(introBrief(take));
      }
    }
  }
  assert.equal(samples.size,16);assert.equal(briefs.size,16);
  for(const line of [...samples,...briefs]){
    assert.ok(validRoleStyle(line));assert.doesNotMatch(line,/private|TYPOGRAPHY/);
  }
});

test('checkpoints reject additional fields, recipient injection, secret drafts and unknown states',()=>{
  const wrap=(body:unknown)=>({version:1,scope:'0'.repeat(64),revision:roleKey(),body});
  const base={...firstTake(false,{}),stage:'pending'};
  for(const stage of ['sample','consent','pending','local'])assert.ok(validIntroRecord(wrap({...base,stage})));
  const ready={...base,stage:'ready',style:'Tell me about the recording.'};
  const accepted={stage:'accepted',focus:'song',role:roleKey(),roleVersion:roleKey(),previous:roleKey(),voice:'short'};
  for(const allowed of [ready,accepted,{stage:'dismissed'}])assert.ok(validIntroRecord(wrap(allowed)));
  for(const bad of [null,{stage:'dismissed',name:'raw'},{...base,style:'extra'},{...base,focus:'portrait'},
    {...base,rhythm:'?user'},{...base,stage:['pending']},{...base,recipient:'other'},{...ready,style:'api_key=hidden'},
    {...accepted,previous:accepted.role},{...accepted,roleVersion:null},{...accepted,voice:'temperament'}]){
    assert.equal(validIntroRecord(wrap(bad)),false);
  }
  assert.equal(validIntroRecord({...wrap(ready),headers:{}}),false);
  assert.equal(validIntroRecord({...wrap(ready),version:2}),false);
});

test('undo only the current Miu default; retained roles, explicit neutral and endpoint isolation survive',()=>{
  const old=editDjRoles(blankRoles,{type:'save',value:{name:'DJ',style:'Use short replies.'},recipient:'music',asDefault:true});
  const next=editDjRoles(old,{type:'save',value:{name:'With Miu',style:introBrief(firstTake(false,{}))},recipient:'music',asDefault:true});
  const id=next.defaultId!;
  assert.equal(activeRole(next,'standard','music')?.id,id);
  assert.equal(activeRole(next,'neutral','music'),undefined);
  assert.equal(activeRole(next,undefined,'other'),undefined);
  assert.equal(activeRole(next,old.defaultId,'music')?.id,old.defaultId);
  for(const previous of [id,roleKey()])assert.throws(()=>editDjRoles(next,{type:'undoIntro',id,previous}));
  assert.throws(()=>editDjRoles(next,{type:'undoIntro',id:old.defaultId!}));
  const undo=editDjRoles(next,{type:'undoIntro',id,previous:old.defaultId});
  assert.deepEqual(undo.roles,old.roles);assert.equal(undo.defaultId,old.defaultId);
  assert.notEqual(undo.revision,next.revision);
});
