import assert from 'node:assert/strict';
import test from 'node:test';
import type {Track,ResolvedStream,DownloadedTrackMeta} from '../../src/types/music';
import {changePassages,emptyBook,moveEdge,passageKey,readPassages,recentPassage,validPassage} from '../../src/services/playback/listeningPassage';
import {passageDecision,repeatPassage} from '../../src/services/playback/passageRepeat';

test('a recent passage uses the captured clock, not a moving preview or negative start',()=>{
  assert.deepEqual(recentPassage(33.8,120),{start:18,end:33});
  assert.deepEqual(recentPassage(7,120),{start:0,end:7});
  const range={start:18,end:33};
  assert.deepEqual(moveEdge(range,'end',10,120),{start:18,end:20});
  assert.deepEqual(moveEdge(range,'start',114,120),{start:31,end:33});
  assert.deepEqual(moveEdge(range,'start',-4,120),{start:0,end:33});
  assert.deepEqual(moveEdge(range,'end',168,120),{start:18,end:120});
  assert.ok(!validPassage({start:-1,end:8},120));
  assert.ok(!validPassage({start:0,end:125},120));
});

test('local moves preserve time marks while replacements and preview audio cannot inherit them',()=>{
  const a={source:'local',id:'lf:Sensitive artist/Track.mp3',localIdentity:'music-copy-abc'} as Track;
  const local={isOffline:true,url:'blob:music'} as ResolvedStream;
  const key=passageKey(a,local,{});
  assert.ok(key&&!key.includes('Sensitive')&&!key.includes('blob:'));
  assert.equal(key,passageKey({...a,title:'A new title'},local,{}));
  assert.notEqual(key,passageKey({...a,localIdentity:'music-copy-bbb'},local,{}));
  assert.equal(passageKey({...a,localIdentity:undefined},local,{}),undefined);
  assert.equal(passageKey(a,{...local,isPreview:true},{}),undefined);
  assert.equal(passageKey(a,{...local,isOffline:false},{}),undefined);
  const b={source:'itunes',id:'itunes-2'} as Track;
  const m={track:b,audioCopy:'hs2-123456-1-1234567890',downloadedAt:2,sizeBytes:30,localUri:local.url} as DownloadedTrackMeta;
  const key2=passageKey(b,local,{[b.id]:m});
  assert.ok(key2&&!key2.includes('blob:'));
  assert.equal(passageKey(b,local,{[b.id]:{...m,localUri:'blob:different'}}),undefined);
  assert.notEqual(key2,passageKey(b,local,{[b.id]:{...m,audioCopy:'hs2-123456-1-2234567890'}}));
});
test('saved ranges sort, deduplicate, delete precisely, and reject a damaged index',()=>{
  const a={start:12,end:27},b={start:8,end:13};
  const saved=changePassages(changePassages(emptyBook,a,true),b,true);
  assert.deepEqual(saved.items,[b,a]);
  assert.equal(changePassages(saved,b,true),saved);
  assert.deepEqual(changePassages(readPassages(JSON.stringify(saved)),a,false),{revision:3,items:[b]});
  assert.throws(()=>readPassages('{"revision":1,"items":[{"start":-2,"end":3}]}'));
  assert.throws(()=>readPassages('{'));
});
test('a stall, pause, missing time or a stale post-seek report never fires a blind rewind',()=>{
  const r={start:5,end:20},s={time:19,rate:1,playing:true,buffering:false};
  assert.equal(passageDecision(r,s,true),1000);
  assert.equal(passageDecision(r,{...s,rate:2},true),500);
  assert.equal(passageDecision(r,{...s,time:20},true),'repeat');
  assert.equal(passageDecision(r,{...s,time:20},false),'wait');
  assert.equal(passageDecision(r,{...s,time:20,buffering:true},true),'wait');
  assert.equal(passageDecision(r,{...s,time:20,playing:false},true),'stop');
  assert.equal(passageDecision(r,{...s,time:null},true),'wait');
  assert.equal(passageDecision(r,{...s,time:35},true),'stop');
});
test('one seek per real crossing, same-title playback handoff retires observer forever',()=>{
  let tick=()=>{},generation=1,restores=0,finished=0,cleared=0,time=10;
  const stop=repeatPassage({start:10,end:15},{
    owner:()=>String(generation),sample:()=>({time,rate:1,playing:true,buffering:false}),
    rewind:at=>{assert.equal(at,10);generation++;restores++},
    subscribe:update=>{tick=update;return ()=>cleared++},done:()=>finished++,
  });
  time=15;tick();tick();assert.equal(restores,1);
  time=10.3;tick();time=15;tick();assert.equal(restores,2);
  time=10;tick();generation++;time=15;tick();tick();stop();
  assert.deepEqual([restores,finished,cleared],[2,1,1]);
});
