import assert from 'node:assert/strict';
import test from 'node:test';
import {SleepClock,formatSleepLeft} from '../../src/services/audio/sleepClock';
import {
  assignSlot,canUseCover,changes,copyField,coverRecognizer,deckOrder,decodeControls,defaultControls as defaults,
  lowerBy,mergeControls,normalizeOrder,originalPositions,placeTool,tools,withPriority,
  type Tool,type Toolbar,
} from '../../src/services/ui/handedness';

const bar=defaults.toolbar;
test('B1 normalize before filtering, stable v71 defaults and explicit hand priority',()=>{
  assert.deepEqual(deckOrder(bar),tools);
  assert.deepEqual(deckOrder(bar,true),['lyrics','queue','sleep','audioLab']);
  assert.deepEqual(normalizeOrder(['queue','queue','?','lyrics']),['queue','lyrics','audioLab','sleep']);
  assert.deepEqual(deckOrder(withPriority(bar,'right')),['lyrics','audioLab','sleep','queue']);
  assert.deepEqual(deckOrder(withPriority(bar,'left')),['queue','lyrics','audioLab','sleep']);
  for(const hand of ['left','right'] as const)for(const item of tools){
    const next=withPriority(bar,hand,item);
    assert.equal(deckOrder(next)[hand==='left'?0:3],item);
    assert.deepEqual(deckOrder(next).filter(t=>t!==item),tools.filter(t=>t!==item));
  }
  assert.equal(decodeControls(null).revision,0);
  assert.throws(()=>decodeControls('{"version":99}'));
  const bad=decodeControls(JSON.stringify({...defaults,toolbar:{...bar,order:['queue','queue',null,'lyrics']},
    slots:['unknown','next','next','remove','like'],double:'download',hold:'delete'}));
  assert.deepEqual(deckOrder(bad.toolbar),['queue','lyrics','audioLab','sleep']);
  assert.deepEqual(bad.slots,[null,'next',null,null]);
  assert.equal(bad.double,'none');assert.equal(bad.hold,'none');
});
test('B1–B2 every toolbar permutation and minimal mask preserves logical order and independent toggles',()=>{
  let cases=0;
  function visit(order:Tool[]){
    if(order.length<4){for(const tool of tools)if(!order.includes(tool))visit([...order,tool]);return;}
    const next:Toolbar={...bar,order,custom:true};
    for(let mask=0;mask<16;mask++){
      const keep=(k:Tool)=>!!(mask&(1<<tools.indexOf(k)));
      assert.deepEqual(deckOrder(next,true,keep),order.filter(keep));
      assert.deepEqual(deckOrder(next),order);cases++;
    }
  }
  visit([]);assert.equal(cases,384);
  assert.deepEqual(placeTool(bar,0,3).order,['queue','audioLab','sleep','lyrics']);
  assert.deepEqual(placeTool(bar,0,3,true).order,['sleep','queue','audioLab','lyrics']);
  assert.equal(placeTool(bar,0,-1),bar);
  const low={...bar,lower:true};
  assert.equal(lowerBy(low,true,844,1,56,20),24);
  assert.equal(lowerBy(low,true,844,1,34,34),0);
  assert.equal(lowerBy(low,false,390,1,34,0),0);
  assert.equal(lowerBy(low,true,568,1,16,0),0);
  assert.equal(lowerBy(low,true,844,1.5,16,0),0);
});
test('B3 no action on movement, cancellation or conflicting covers; only one action per sequence',()=>{
  const g=coverRecognizer();
  g.start(10,30,0);assert.equal(g.end(10,30,30),undefined);
  g.start(10,30,130);assert.equal(g.end(10,30,310),'double');
  assert.equal(g.end(10,30,320),undefined);
  g.start(10,30,400);g.move(21,30);assert.equal(g.end(10,30,980),undefined);
  g.start(10,30,1000);assert.equal(g.end(10,30,1450),'hold');
  g.start(10,30,1500);g.cancel();assert.equal(g.end(10,30,2100),undefined);
  for(const style of ['FLAGSHIP','TURNTABLE','POSTER','LIQUID'])assert.equal(canUseCover(style),true);
  for(const style of ['CINEMATIC','GALLERY','IPOD','BEDSIDE','TYPOGRAPHY'])assert.equal(canUseCover(style),false);
  assert.deepEqual(assignSlot(defaults.slots,3,'like'),['last','download','next','like']);
  assert.deepEqual(assignSlot(defaults.slots,1,null),['like',null,'next','last']);
});
test('B3 sorted and filtered duplicate occurrences resolve to original positions',()=>{
  const x={id:'x'},y={id:'y'},other={id:'x'};
  assert.deepEqual(originalPositions([y,x,other,x],[x,other,x]),[1,2,3]);
  assert.deepEqual(originalPositions([y,x,other],[other,y,x]),[2,0,1]);
});
test('B4 toolbar editing does not own, restart or replace the independent sleep clock',()=>{
  let ticks=0;
  SleepClock.set(90);
  const off=SleepClock.subscribe(()=>{ticks++;});
  try{
    const b=placeTool(withPriority(bar,'right'),2,0);
    assert.equal(deckOrder(b,true,k=>k!=='sleep').includes('sleep'),false);
    assert.equal(ticks,0);
    for(let t=89;t>=80;t--)SleepClock.set(t);
    assert.equal(deckOrder(b,true)[0],'sleep');
    assert.equal(formatSleepLeft(SleepClock.get()!),'1:20');
    assert.equal(ticks,10);
  }finally{off();SleepClock.set(null);}
});
test('B5 reset one group without wiping another, refuse stale conflicting edits',()=>{
  const before={...defaults,revision:10,toolbar:withPriority(bar,'right')};
  const now={...before,revision:11,slots:assignSlot(defaults.slots,0,'next'),double:'queue' as const};
  const wanted={...before,toolbar:bar};
  const merged=mergeControls(before,wanted,now);
  assert.equal(merged.next.revision,12);
  assert.deepEqual(merged.conflicts,[]);
  assert.deepEqual(changes(now,merged.next),['toolbar']);
  assert.deepEqual(decodeControls(JSON.stringify(merged.next)),merged.next);
  assert.deepEqual(mergeControls(before,wanted,{...now,toolbar:withPriority(bar,'left')}).conflicts,['toolbar']);
});

import {sanitizePlaylists,sanitizeLiked} from '../../src/services/storage/sanitize';
import {uniqueAdditions} from '../../src/services/library/playlistEditIntent';
test('B3 boot keeps verified playlist duplicates, not corrupt duplicates, likes or new duplicates',()=>{
  const x={id:'x',title:'X',artist:'A',source:'itunes' as const,durationSec:60,artworkUrl:''},y={...x,id:'y'};
  const p={id:'P',name:'List',createdAt:1,updatedAt:1,tracks:[x,y,x],trackIds:['x','y','x']};
  assert.deepEqual(sanitizePlaylists([p]),{value:[p],fixed:[]});
  assert.deepEqual(sanitizePlaylists([{...p,trackIds:['x','?']}]).value[0].trackIds,['x','y']);
  assert.deepEqual(sanitizeLiked(p.tracks).value,[x,y]);
  assert.deepEqual(uniqueAdditions(p.trackIds,[x,y]),[]);
});

test('B5 handle independent reach updates and resolve each conflicting control separately',()=>{
  const base={...defaults,revision:10,toolbar:{...bar,future:'keep'}};
  const fromOther={...base,revision:11,toolbar:{...base.toolbar,lower:true}};
  const wanted={...base,toolbar:withPriority(bar,'right')};
  const {conflicts,next}=mergeControls(base,wanted,fromOther);
  assert.deepEqual(conflicts,[]);
  assert.deepEqual(next.toolbar,{...wanted.toolbar,lower:true,future:'keep'});
  assert.equal(next.revision,12);
  const other={...fromOther,toolbar:withPriority(fromOther.toolbar,'left'),double:'like' as const};
  const mine={...wanted,double:'lyrics' as const};
  assert.deepEqual(mergeControls(base,mine,other).conflicts,['toolbar','double']);
  const merged=mergeControls(base,copyField(mine,other,'double'),other).next;
  assert.equal(merged.double,'like');
  assert.equal(merged.toolbar.hand,'right');
  assert.equal(merged.toolbar.lower,true);
  assert.equal(merged.revision,12);
});
