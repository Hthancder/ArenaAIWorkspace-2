import test from 'node:test';
import assert from 'node:assert/strict';
import {parkDjDraft,restoreDjDraft,sameDjDraftLease,type DjDraftLease,type TurnSource} from '../../src/services/ai-dj/turnDraft';

const lease:DjDraftLease={authority:'recipient/model/full grant + budget v1',connection:2,sessions:6,notes:4};
const current={id:'one',revision:'same',turns:['original']};
const text='  What about one instrumental album?  ';
const typed={text,lease};
const same=(a:typeof current,b:typeof current)=>JSON.stringify(a)===JSON.stringify(b);

test('a manually typed draft carries the exact restrictive toggles, atomically and without aliased mutable collections',()=>{
  const exclude=new Set<TurnSource>(['notes','player','history']);
  const saved=parkDjDraft(current,text,typed,lease,false,exclude)!;
  assert.deepEqual(saved.omitted,['history','notes','player']);
  exclude.clear();
  const restored=restoreDjDraft(saved,{...current},lease,same);
  assert.equal(restored?.text,text);
  assert.deepEqual(restored?.omitted,['history','notes','player']);
  assert.equal(restored?.messageOnly,false);
  const isolated=parkDjDraft(current,text,typed,lease,true,new Set<TurnSource>(['notes']))!;
  assert.equal(restoreDjDraft(isolated,{...current},lease,same)?.messageOnly,true);
  assert.deepEqual(isolated.omitted,['notes'],'explicit per-source opt-out survives also toggling whole isolation');
});

test('no lease, changed route/grant/budget, disconnect, erase or same-id replacement can revive a parked draft',()=>{
  const draft=parkDjDraft(current,text,typed,lease,true,new Set());
  for(const changed of [
    undefined,{...lease,authority:'other recipient or grant'},
    {...lease,connection:3},{...lease,sessions:7},{...lease,notes:5},
  ]){
    assert.ok(!sameDjDraftLease(lease,changed));
    assert.equal(restoreDjDraft(draft,current,changed,same),undefined);
    assert.equal(parkDjDraft(current,text,typed,changed,true,new Set()),undefined);
  }
  for(const other of [
    {...current,id:'other'},
    {...current,revision:'next'},
    {...current,turns:['changed even under the same revision']},
  ])assert.equal(restoreDjDraft(draft,other,lease,same),undefined);
});

test('only exact manually typed composer text may park; typing before the first settings read requires a freshly checked lease',()=>{
  assert.equal(parkDjDraft(current,text,undefined,lease,false,new Set()),undefined);
  assert.equal(parkDjDraft(current,'programmatically replaced',typed,lease,false,new Set()),undefined);
  assert.equal(parkDjDraft(current,' ',{text:' ',lease},lease,false,new Set()),undefined);
  const long='x'.repeat(2001);
  assert.equal(parkDjDraft(current,long,{text:long,lease},lease,false,new Set()),undefined);
  assert.equal(parkDjDraft(current,text,{text},undefined,false,new Set()),undefined);
  assert.equal(parkDjDraft(current,text,{text},lease,false,new Set())?.text,text);
});
