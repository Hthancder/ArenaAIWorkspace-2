import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Track, DownloadedTrackMeta} from '../../src/types/music';
import {createDurable,BAK} from '../../src/services/storage/durable';
import {createAiDurableStore} from '../../src/services/ai/contracts/durableAdapter';
import {AiSettingsRepository,AI_SETTINGS_STORAGE_KEY as K} from '../../src/services/ai/settings/settingsRepository';
import {quiet,listeningAuthority,listeningPolicy} from '../../src/services/ai-dj/listeningPolicy';
import {listeningStreak,nearTail,ordinary,rankNext,chooseVerified,onDeviceTrack,type FilePick} from '../../src/services/ai-dj/listeningSelection';
import {samePinnedCopy} from '../../src/services/download/downloadRecord';
import {devicePlaybackOnly} from '../../src/services/audio/devicePlayback';

const track=(id:string,p:Partial<Track>={}):Track=>({id,title:id,artist:'Lam '+id,album:'First',durationSec:120,
  source:'itunes',artworkUrl:'https://art.invalid/song',streamUrl:'https://never.invalid/play',...p});
const current=track('main',{artist:'Dương',album:'Mưa',genre:'Jazz',isrc:'AB-XXX-1234567'});
const defaultPolicy={...quiet,enabled:true,revision:5};
const prefs={version:1,masterEnabled:true,enabledFeatureIds:['ai-dj'],listeningDj:defaultPolicy};
const file=(track:Track):FilePick=>({track,download:{track,localUri:'blob:local',sizeBytes:4321,
  downloadedAt:123,qualityLabel:'AAC'}});
const scene={current,queue:[current,track('queued')],now:1_765_000_000_000,liked:[],history:[],
  blocked:(t:Track)=>t.id==='blocked',disabled:(t:Track)=>t.source==='innertube',recent:new Set(['dismissed'])};
const yes=()=>true;
const run=(files:FilePick[])=>rankNext({...scene,files},yes);

test('only explicit foreground DJ opt-in; broken rows never start a session',()=>{
  assert.deepEqual(listeningAuthority(prefs),{policy:defaultPolicy,allowed:true});
  for(const bad of [undefined,null,{...prefs,masterEnabled:false},{...prefs,version:0},{...prefs,enabledFeatureIds:['ai-dj-agent']}])
    assert.equal(listeningAuthority(bad).policy.enabled,false);
  for(const bad of [null,[],{enabled:true},{...defaultPolicy,interval:1},{...defaultPolicy,revision:0},
    {...defaultPolicy,pauseUntil:NaN},{...defaultPolicy,history:'yes'},{...defaultPolicy,enabled:1}])
    assert.equal(listeningPolicy(bad),quiet);
});

test('primary revision owns opt-in and snooze; stale generic writes, corrupt backups, reset',async()=>{
  const storage=new Map([[K,JSON.stringify({...prefs,consents:[],remoteDataCategories:[]})]]);
  const store=createAiDurableStore(createDurable({getItem:async k=>storage.get(k)??null,
    setItem:async(k,v)=>{storage.set(k,v);},removeItem:async k=>{storage.delete(k);}}));
  const make=()=>new AiSettingsRepository(store,{featureIds:new Set(['ai-dj']),providerIds:new Set(),modelsForProvider:()=>new Set()});
  const first=make(),second=make();
  const cached=await first.load();
  const next=await second.setListeningDj({enabled:false},5);
  assert.equal(next.revision,6);
  await assert.rejects(first.setListeningDj({pauseUntil:999},5));
  await assert.rejects(first.setListeningDj({interval:7 as 5},6));
  const saved=await first.save(cached);
  assert.deepEqual(saved.listeningDj,next);
  assert.deepEqual(saved.remoteDataCategories,[]);
  assert.deepEqual(saved.consents,[]);
  await second.setListeningDj({enabled:true,interval:5,history:true,pauseUntil:123456789},6);
  assert.equal((await first.load()).listeningDj?.pauseUntil,123456789);
  await first.reset();assert.equal((await second.load()).listeningDj,undefined);
  await first.save(cached);assert.equal((await first.load()).listeningDj,undefined);
  storage.set(BAK(K),JSON.stringify(cached));storage.set(K,'broken');
  await assert.rejects(second.setListeningDj({enabled:true},5));
  assert.equal(storage.get(K),'broken');
});

test('real elapsed playback, not a jump, system stall or speed setting',()=>{
  const clock=listeningStreak();
  assert.equal(clock.sample(0,0,1).heard,0);
  for(let i=1;i<=12;i++)assert.equal(clock.sample(i/4,i*250,1).heard,i/4);
  assert.deepEqual(clock.sample(69,3250,1),{heard:0,jump:true});
  assert.deepEqual(clock.sample(70,3750,2),{heard:.5,jump:false});
  assert.deepEqual(clock.sample(72,7750,1),{heard:0,jump:true});
  assert.deepEqual(clock.sample(26,8000,1),{heard:0,jump:true});
  clock.reset();assert.equal(clock.sample(26,16000,1).heard,0);
  assert.equal(clock.sample(26,18000,1).heard,0);
});

test('only zero/one upcoming near a real track, never in the fade window',()=>{
  assert.equal(nearTail(0,1,11,120,0),true);
  assert.equal(nearTail(2,4,14,120,10),true);
  for(const bad of [[0,3,10,120,0],[1,1,10,120,0],[0,1,105,120,12],[1,2,114,120,0],
    [0,1,20,NaN,1],[0,1,-1,111,0],[-1,1,2,46,1]])assert.equal(nearTail(...bad as [number,number,number,number,number]),false);
  for(const row of [undefined,null,track('radio',{isLive:true}),track('synth',{synthPreset:'x'}),track('catalog',{exactAppleRecording:true})])
    assert.equal(ordinary(row),false);
});

test('exact queue IDs, duplicate spelling, ISRC, blocked, disabled and unsafe sources never pass',async()=>{
  const first=track('match',{artist:'Dương',album:'Mưa',genre:'Jazz'});
  const files=[current,track('alias',{artist:'Duong',title:'main'}),track('dup',{isrc:'abxxx1234567'}),
    track('blocked'),track('queued'),track('no',{source:'innertube'}),track('radio',{isLive:true}),
    track('dismissed'),track('flagged',{explicit:true}),first,track('B',{genre:'Jazz'}),track('C')].map(t=>file(t));
  files.push({track:track('lf:gap',{source:'local'})});
  const broken=file(track('empty'));broken.download!.sizeBytes=0;files.push(broken);
  const ambiguous=file(track('bad'));ambiguous.download!.ambiguousLegacy=true;files.push(ambiguous);
  const ranked=await run(files);
  assert.deepEqual(ranked.map(p=>[p.track.id,p.source]),[['match','album'],['B','mix'],['C','library']]);
  assert.equal(ranked[0].track,first);
  const row=onDeviceTrack(ranked[0]);
  assert.equal(row.artworkUrl,'');assert.equal(row.streamUrl,undefined);
  assert.equal(first.streamUrl,'https://never.invalid/play');
  assert.ok(devicePlaybackOnly(row,true));
  assert.ok(samePinnedCopy(row,ranked[0].download));
  assert.ok(!samePinnedCopy(row,undefined));
  for(const change of [{downloadedAt:124},{sizeBytes:0},{ambiguousLegacy:true},{track:{...row,source:'audius'}}])
    assert.ok(!samePinnedCopy(row,{...ranked[0].download,...change} as DownloadedTrackMeta));
});

test('device-only exact local picks, choose a variety, skip a missing file, stop after 9 probes',async()=>{
  const rows=Array.from({length:16},(_,i)=>file(track('x'+i,{artist:'Dương',album:'Mưa'})));
  rows.push(file(track('B',{artist:'Nắng'})),{track:track('lf:C',{source:'local',artist:'C',localIdentity:'proper-local-id'})});
  const ranked=await run(rows);
  const chosen=await chooseVerified(ranked,async p=>p!==ranked[0],yes);
  assert.equal(chosen.length,3);assert.equal(new Set(chosen.map(p=>p.artist)).size,3);
  assert.equal(chosen.some(p=>p.track.source==='local'),true);
  let calls=0;
  const empty=await chooseVerified(ranked,async()=>{calls++;throw Error('gone');},yes);
  assert.equal(calls,9);assert.deepEqual(empty,[]);
});

test('only opted-in evidence from real recent full plays affects ranking',async()=>{
  const a=track('a',{artist:'Dương',album:'Mưa'}),b=track('b'),c=track('c',{genre:'Jazz'});
  const files=[a,b,c].map(t=>file(t));
  assert.equal((await run(files))[0].track,a);
  const event={id:'e',track:a,playbackKind:'full' as const,listenedSec:60,playedAt:scene.now-60_000};
  const result=await rankNext({...scene,files,liked:[b],history:[event,
    {...event,id:'preview',track:c,playbackKind:'preview'},
    {...event,id:'old1',track:b,playedAt:scene.now-7*86400000},
    {...event,id:'old2',track:b,playedAt:scene.now-6*86400000}]},yes);
  assert.deepEqual(result.map(p=>p.track.id),['b','c']);
});

test('bounded working set, cooperative cancellation during ranking and a late file proof',async()=>{
  const files=Array.from({length:5000},(_,i)=>file(track('i'+i)));
  let yields=0;
  const ranked=await rankNext({...scene,files},yes,async()=>{yields++;});
  assert.equal(ranked.length,32);assert.ok(yields>=50);
  let active=true;
  assert.deepEqual(await rankNext({...scene,files},()=>active,async()=>{active=false;}),[]);
  active=true;
  assert.deepEqual(await chooseVerified(ranked,async()=>{active=false;return true;},()=>active),[]);
});
