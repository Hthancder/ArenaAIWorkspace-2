import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeReview, albumRows, claimChange, confirmed, matches, plan, Review, undoPlan } from '../../src/services/home/homeQueue';
import { DEFAULT_HOME, normalizeHome, pinDoor } from '../../src/services/home/homeLayout';
import type { Track } from '../../src/types/music';
const album=Array.from({length:8},(_,i)=>({source:'itunes',albumId:'512',id:String(i),title:'t'+i} as Track));
const queue=[album[0],album[2],album[2],album[5]];
const review:Review={queue,index:0,token:9,repeat:'OFF',current:queue[0],shuffle:false,online:true};
const all=album.map((_,i)=>i);
for(const dest of ['end','next'] as const)test(dest+' inserts once, undo keeps old duplicates',()=>{
  const op=plan(review,album,all,dest)!;
  const claim=claimChange();
  assert.ok(claim(op,review));assert.ok(!claim(op,review));
  const live={...review,queue:op.after};
  assert.equal(op.at,dest==='next'?1:4);
  assert.equal(op.after.length,12);
  assert.deepEqual(op.after.slice(op.at,op.at+8).map(t=>t.id),album.map(t=>t.id));
  assert.ok(confirmed(op,live));assert.ok(!confirmed(op,review));
  assert.ok(!confirmed(op,{...live,queue:live.queue.slice()}));
  const back=undoPlan(op,live)!;
  assert.equal(back.after.length,4);
  queue.forEach((row,i)=>assert.equal(row,back.after[i]));
  assert.equal(undoPlan(op,{...live,index:1}),null);
  assert.equal(undoPlan(op,{...live,queue:[...op.after].reverse()}),null);
  assert.equal(undoPlan(back,{...live,queue:back.after}),null);
});
test('order, revoked sources, selection and shuffle',()=>{
  assert.deepEqual(plan(review,album,[5,2],'next')?.rows.map(t=>t.id),['2','5']);
  for(const bad of [[],[1,1],[-1],[9]])assert.equal(plan(review,album,bad,'end'),null);
  assert.equal(plan({...review,shuffle:true},album,all,'next'),null);
  assert.equal(plan({...review,online:false},album,all,'end'),null);
  assert.equal(plan({...review,repeat:'ONE'},album,all,'next')?.before.repeat,'ONE');
  assert.equal(albumRows('512',[...album,{...album[1],albumId:'777'}],t=>t.id==='2').length,7);
  assert.ok(!activeReview({...review,current:album[4]}));
});
test('reject changes between preview and write',()=>{
  const op=plan(review,album,[1],'next')!;
  for(const changed of [{index:1},{queue:[...queue]},{token:10},{current:album[3]},{shuffle:true},
    {repeat:'ONE' as const},{revision:'new'},{online:false}]){
    const live={...review,...changed};
    assert.ok(!matches(review,live));
    assert.ok(!claimChange()(op,live));
  }
});
test('stable sources, fifth pin and cleanup after removal',()=>{
  const home=normalizeHome({doors:['album:512','artist:56','playlist:a:b','album:notId','playlist:','radio'],
    sourceLabels:{'album:512':{name:'B',art:'file:///bad'},'artist:56':{name:'A'},'playlist:a:b':{name:'old'}},coverSize:'high'});
  assert.deepEqual(home.doors,['album:512','artist:56','playlist:a:b','radio']);
  assert.deepEqual(home.sourceLabels,{'album:512':{name:'B'},'artist:56':{name:'A'}});
  assert.equal(home.coverSize,'high');
  assert.deepEqual(pinDoor(home,'liked').layout,home);
  const edited=normalizeHome(pinDoor(home,'liked','artist:56').layout);
  assert.equal(edited.sourceLabels?.['artist:56'],undefined);
  assert.equal(edited.doors[1],'liked');
  assert.deepEqual(normalizeHome(DEFAULT_HOME).doors,DEFAULT_HOME.doors);
});
