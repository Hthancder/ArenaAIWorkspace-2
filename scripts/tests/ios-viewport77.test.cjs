const {test}=require('node:test');
const assert=require('node:assert/strict');
const {visibleFrame,queueGeometry}=require('../../src/services/ui/iosViewport.ts');
const phone={width:393,height:852,top:59,bottom:34,left:0,right:0,keyboard:0};
test('UIKit guide at rest and Home inset are never subtracted twice',()=>{
  for (const keyboard of [0,34,34.5])assert.deepEqual(visibleFrame({...phone,keyboard}),{width:393,height:759,overlap:0});
  assert.deepEqual(visibleFrame({...phone,keyboard:346}),{width:393,height:447,overlap:346});
});
test('Sheet-local insets and rotation supersede the presenting window',()=>{
  const sheet={width:360,height:510,top:0,bottom:20,left:0,right:0,keyboard:295};
  assert.equal(visibleFrame(sheet).height,215);
  const wide={width:844,height:390,top:0,bottom:21,left:47,right:47,keyboard:210};
  const visible=visibleFrame(wide);
  assert.deepEqual(visible,{width:750,height:180,overlap:210});
  const q=queueGeometry(wide.width,wide.height,wide,visible.overlap,1);
  assert.ok(q.inline&&!q.transport&&q.editing);
  assert.equal(q.room,174);
  assert.equal(queueGeometry(phone.width,phone.height,phone,0,1).editing,false);
});
test('Reject transient zero, inverted and invalid native frames',()=>{
  for(const change of [{width:0},{height:0},{top:900},{bottom:NaN},{left:-1},{right:393},{keyboard:Infinity},{keyboard:800}])
    assert.equal(visibleFrame({...phone,...change}),undefined);
});
test('A short keyboard viewport gives its transport space to results and grows back',()=>{
  const se={top:20,bottom:0,left:0,right:0};
  const small=queueGeometry(320,568,se,253,1);
  assert.equal(small.room,295);
  assert.ok(!small.inline&&!small.transport);
  assert.ok(queueGeometry(393,852,phone,346,1).transport);
  assert.equal(queueGeometry(393,852,phone,346,1).bottom,346);
});
