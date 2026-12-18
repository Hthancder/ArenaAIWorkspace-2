// Exercise the actual sample driver and primary-engine ownership gate. Only OS media,
// RN foreground and DSP are fakes. No live network, device, user collection or clock seeks.
import assert from 'node:assert/strict';
import test from 'node:test';
const patch=(id:string,exports:unknown)=>{const path=require.resolve(id);require.cache[path]={id:path,filename:path,loaded:true,exports} as NodeModule;};
const os={OS:'web'},app={currentState:'active',addEventListener:()=>({remove(){}})};
patch('react-native',{AppState:app,Platform:os});patch('../../modules/holysic-dsp',{HolySicDSP:null});
const remote = new Set<(e:{action:'prev'|'next'})=>void>();
const enabled:boolean[]=[];
patch('../../modules/holysic-audio-session',{HolySicAudioSessionModule:{
  addListener(_event:string,handler:(e:{action:'prev'|'next'})=>void){remote.add(handler);return {remove:()=>remote.delete(handler)}},
  async setTrackCommands(on:boolean){enabled.push(on)}
}});
const urls:string[]=[],events:string[]=[];
let nListener:((state:any)=>void)|undefined;
let nativeInstance:any;
patch('expo-audio',{createAudioPlayer:({uri}:{uri:string})=>{urls.push(uri);
  nativeInstance={volume:0,play(){events.push('native play');},pause(){events.push('native pause');},
    remove(){events.push('native release');},addListener(_:string,cb:(v:any)=>void){nListener=cb;return {remove(){events.push('remove listener');}};}};
  return nativeInstance;}});
const {audioEngine}=require('../../src/services/audio/audioEngine') as typeof import('../../src/services/audio/audioEngine');
const {mixSampleAudio}=require('../../src/services/audio/mixSampleAudio') as typeof import('../../src/services/audio/mixSampleAudio');
const engine=audioEngine as any;
const sample='https://audio-ssl.itunes.apple.com/trial.m4a';
let el:any,stall=false;
class FakeAudio{
  src='';crossOrigin='';preload='';volume=0;paused=true;ended=false;
  onplaying:(()=>void)|null=null;onended:(()=>void)|null=null;onpause:(()=>void)|null=null;onerror:(()=>void)|null=null;
  constructor(){el=this;}
  play(){urls.push(this.src);events.push('sample play');this.paused=false;if(!stall)this.onplaying?.();return stall?new Promise<void>(()=>{}):Promise.resolve();}
  pause(){events.push('sample pause');this.paused=true;this.onpause?.();}
  removeAttribute(){this.src='';}load(){events.push('unload');}
}
(globalThis as any).Audio=FakeAudio;
const tick=()=>new Promise<void>(r=>setImmediate(r));
const opts=(recheck:()=>Promise<void>=async()=>{})=>({signal:new AbortController().signal,recheck});
const play=(onEnd:(v:string)=>void=()=>{},args=opts())=>mixSampleAudio.play(sample,onEnd,args);
const clear=()=>{mixSampleAudio.stop();engine.nativePlayer=null;engine.webAudio=null;engine.fadeHold=null;engine.startTimer=null;
  urls.length=events.length=0;nListener=undefined;os.OS='web';app.currentState='active';stall=false;};

test('no prefetch, isolated ready player / one source, stale event and source are released',async()=>{
  clear();const ended:string[]=[];assert.equal(urls.length,0);
  engine.setVolume(0.4);await play(v=>ended.push(v));assert.equal(el.volume,0.4);assert.equal(el.crossOrigin,'anonymous');assert.equal(el.preload,'none');
  const old=el,late=el.onended;await play(v=>ended.push('second '+v));
  assert.deepEqual(ended,['interrupted']);assert.equal(old.src,'');assert.equal(old.paused,true);assert.equal(el.paused,false);
  late();assert.equal(el.paused,false);el.onended();assert.deepEqual(ended,['interrupted','second ended']);
  assert.equal(el.src,'');assert.equal(engine.hasActiveSource(),false);
});
test('main resolver, delayed start and fade block before URL; main play preempts without pause/seek or autoplay on end',async()=>{
  clear();const old=engine.reservePrimaryOutput(),fresh=engine.reservePrimaryOutput();
  old();await assert.rejects(play(),/primary_active/);fresh();
  engine.startTimer=1;await assert.rejects(play(),/primary_active/);engine.startTimer=null;
  engine.fadeHold={};await assert.rejects(play(),/primary_active/);engine.fadeHold=null;
  const main={paused:true,ended:false,play:async()=>{assert.ok(el.paused);events.push('primary play');},currentTime:42};engine.webAudio=main;
  const phases:string[]=[];await play(v=>phases.push(v));engine.play();
  assert.deepEqual(events,['sample play','sample pause','unload','primary play']);assert.equal(main.currentTime,42);
  assert.deepEqual(phases,['interrupted']);assert.equal(engine.webAudio,main);
  main.paused=false;await assert.rejects(play(),/primary_active/);assert.deepEqual(urls,[sample]);
});
test('revoke, hidden app, async primary claim or abort before authorization -> no media creation or decoder call',async()=>{
  clear();const seen:string[]=[];
  await assert.rejects(play(x=>seen.push(x),opts(async()=>{throw Error('revoked');})),/failed/);assert.deepEqual(seen,['failed']);
  app.currentState='background';await assert.rejects(play(),/interrupted/);app.currentState='active';
  let wake!:()=>void;
  const delayed=()=>new Promise<void>(r=>{wake=r;});
  let first=play(x=>seen.push(x),opts(delayed));const res=engine.reservePrimaryOutput();await assert.rejects(first,/primary_active/);
  res();wake();await tick();
  const controller=new AbortController();first=play(()=>{},{signal:controller.signal,recheck:delayed});controller.abort();await assert.rejects(first,/interrupted/);wake();await tick();
  assert.deepEqual(urls,[]);
});
test('failed and aborted web playback settle once; a late callback cannot revive or dispose a newer sample',async()=>{
  clear();stall=true;const ended:string[]=[];
  let p=play(x=>ended.push(x));await tick();const fail=el.onerror;fail();await assert.rejects(p,/failed/);fail();assert.deepEqual(ended,['failed']);
  const ctl=new AbortController();p=play(x=>ended.push(x),{signal:ctl.signal,recheck:async()=>{}});await tick();const stale=el.onplaying;ctl.abort();await assert.rejects(p,/interrupted/);
  stall=false;await play();stale();assert.equal(el.paused,false);mixSampleAudio.stop();assert.equal(el.src,'');
});
test('native owns only its temporary audio player, respects pause/reset and releases promptly',async()=>{
  clear();os.OS='ios';const primary={playing:true,currentStatus:{playing:true}};engine.nativePlayer=primary;
  await assert.rejects(play(),/primary_active/);primary.playing=false;primary.currentStatus.playing=false;
  const ends:string[]=[];let p=play(x=>ends.push(x));await tick();nListener?.({playing:true,isLoaded:true});await p;
  assert.equal(nativeInstance.volume,0.4);nListener?.({playing:false,timeControlStatus:'paused'});
  assert.deepEqual(events,['native play','remove listener','native pause','native release']);assert.deepEqual(ends,['interrupted']);
  p=play(x=>ends.push(x));await tick();nListener?.({mediaServicesDidReset:true});await assert.rejects(p,/interrupted/);
  p=play(x=>ends.push(x));await tick();nListener?.({playbackState:'failed'});await assert.rejects(p,/failed/);
  assert.deepEqual(ends,['interrupted','interrupted','failed']);assert.equal(engine.nativePlayer,primary);
  clear();
});


test('stalled decoder never leaves loading; long playback is closed at the sample cap',async(t)=>{
  clear();t.mock.timers.enable({apis:['setTimeout']});stall=true;
  const rejected=assert.rejects(play(),/failed/);await tick();t.mock.timers.tick(12000);await rejected;
  assert.equal(el.src,'');stall=false;const reasons:string[]=[];
  await play(x=>reasons.push(x));t.mock.timers.tick(29999);assert.equal(el.paused,false);
  t.mock.timers.tick(1);assert.deepEqual(reasons,['ended']);assert.equal(el.src,'');assert.equal(el.paused,true);clear();
});

test('one remote subscription across replacements, ignore detached player and remove on stop',()=>{
  clear();os.OS='ios';enabled.length=0;
  const seen:string[]=[];
  audioEngine.onRemoteAction(a=>seen.push(a));
  const fire=(action:'prev'|'next')=>remote.forEach(fn=>fn({action}));
  for(let i=0;i<10;i++)engine.trackCommands(true);
  assert.equal(remote.size,1);fire('next');assert.deepEqual(seen,[]);
  engine.nativePlayer={};fire('next');fire('prev');
  assert.deepEqual(seen,['next','prev']);
  engine.nativePlayer=null;audioEngine.stop();
  assert.deepEqual(enabled,[true,false]);assert.equal(remote.size,0);
  clear();
});
