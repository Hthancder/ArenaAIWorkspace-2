const test=require('node:test');
const assert=require('node:assert/strict');
const {advance,readProgress}=require('../../src/components/merge/setupProgress.ts');
test('fresh and unknown cursors always ask for a name first',()=>{
  for(const raw of ['',null,'gone',42])assert.equal(readProgress(raw).index,0);
  assert.equal(advance('','next').setupProgress,'listening');
});
test('quick exit leaves remaining setup available on request',()=>{
  assert.deepEqual(advance('listening','finish'),{onboarded:true,setupProgress:'sources,look,tour'});
});
test('skip retains priority, later resumes the current page, finish cannot loop',()=>{
  let progress=advance('listening','skip').setupProgress;
  progress=advance(progress,'skip').setupProgress;
  assert.equal(advance(progress,'later').setupProgress,'look,listening,sources');
  assert.deepEqual(advance(advance(progress,'next').setupProgress,'next'),{onboarded:true,setupProgress:'listening,sources'});
});
test('back through quick setup, then complete',()=>{
  let progress=advance('sources,look,tour','back').setupProgress;
  assert.equal(readProgress(progress).index,1);
  for(let i=0;i<3;i++)progress=advance(progress,'next').setupProgress;
  assert.deepEqual(advance(progress,'next'),{onboarded:true,setupProgress:''});
});
