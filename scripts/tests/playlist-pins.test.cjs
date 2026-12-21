const test=require('node:test'),assert=require('node:assert/strict');
const {pinChoices,repairPin}=require('../../src/services/home/playlistPins.ts');
const {normalizeHome}=require('../../src/services/home/homeLayout.ts');
const pl=(id,name='Đêm')=>({id,name,tracks:[]});
const old='playlist:old',next='playlist:new';
const layout=normalizeHome({doors:['local',old,'liked']});
test('same-name replacement requires an explicit choice, including below four pins',()=>{
  const out=repairPin(layout,1,old,next,[pl('new')]);
  assert.deepEqual(out.doors,['local',next,'liked']);
  assert.equal(layout.doors[1],old);
  assert.equal(out.sourceLabels,undefined);
});
test('restored original or stale slot blocks repair and removal',()=>{
  for(const action of [next,null]){
    assert.equal(repairPin(layout,1,old,action,[pl('old','New title'),pl('new')]),null);
    assert.equal(repairPin(layout,0,old,action,[pl('new')]),null);
  }
});
test('removed, duplicate or already pinned target cannot replace',()=>{
  for(const rows of [[],[pl('new'),pl('new')]])assert.equal(repairPin(layout,1,old,next,rows),null);
  assert.equal(repairPin({...layout,doors:[next,old]},1,old,next,[pl('new')]),null);
});
test('removal keeps surrounding shortcuts',()=>{
  assert.deepEqual(repairPin(layout,1,old,null,[]).doors,['local','liked']);
});
test('duplicate names disambiguated, conflicting IDs hidden',()=>{
  const items=pinChoices([pl('1'),pl('2'),pl('3'),pl('3')],true);
  assert.equal(items.size,2);
  assert.notEqual(items.get('playlist:1'),items.get('playlist:2'));
});
