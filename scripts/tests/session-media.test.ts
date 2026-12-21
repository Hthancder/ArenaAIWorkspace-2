import test from 'node:test';
import assert from 'node:assert/strict';
import type {AudioPlayer} from 'expo-audio';
import {prepareMedia,sessionSource,withinRequest} from '../../src/services/playback/sessionMedia';
import {createSessionTransfer,type Transfer} from '../../src/services/playback/sessionTransfer';
import type {Track,ResolvedStream} from '../../src/types/music';

const track:Track={id:'sc-22',title:'Song',artist:'Artist',durationSec:240,artworkUrl:'',source:'soundcloud'};
const stream:ResolvedStream={url:'file:///offline.wav',source:'offline',isOffline:true,sourceLabel:'',qualityLabel:'',codec:'',diagnostics:[]};
function player(){
  return {muted:false,volume:1,playing:false,isLoaded:true,duration:240,currentTime:0,
    currentStatus:{isBuffering:false,playbackState:'readyToPlay'},removed:0,
    play(){assert.ok(this.muted);assert.equal(this.volume,0);this.playing=true},
    pause(){this.playing=false},remove(){this.removed++},
    async seekTo(seconds:number){this.currentTime=seconds}};
}
test('pick only exact enabled sources, never search from private or stale identities',()=>{
  assert.equal(sessionSource(track,undefined,true,{soundcloud:true}),'soundcloud');
  assert.equal(sessionSource(track,undefined,true,{soundcloud:false}),undefined);
  assert.equal(sessionSource(track,undefined,false,{soundcloud:true}),undefined);
  assert.equal(sessionSource({...track,id:'lf:mix.wav'},undefined,true,{soundcloud:true}),undefined);
  assert.equal(sessionSource({...track,savedAlbumAt:30},undefined,true,{soundcloud:true}),undefined);
  assert.equal(sessionSource({...track,exactAppleRecording:true},'file:///old',true,{}),undefined);
  assert.equal(sessionSource(track,'https://invalid.example/download',true,{soundcloud:true}),undefined);
  assert.equal(sessionSource(track,'file:///offline.wav',false,{}),'device');
  assert.equal(sessionSource({...track,source:'itunes'},undefined,true,{itunes:true}),undefined);
  assert.equal(sessionSource({...track,source:'bandcamp',id:'bc-1'},undefined,true,{bandcamp:true}),'bandcamp');
  assert.equal(sessionSource({...track,source:'zing',id:'zing-1'},undefined,true,{zing:true}),'zing');
});
test('native stand-in: seek muted before arm, detect later interruption, release only once',async()=>{
  const p=player(),ctrl=new AbortController();
  const m=await prepareMedia(stream,157,false,ctrl.signal,()=>p as unknown as AudioPlayer);
  if(typeof m==='string')assert.fail(m);
  assert.equal(p.currentTime,157);assert.equal(p.playing,false);
  assert.equal(await m.arm(ctrl.signal),undefined);assert.ok(m.ready());
  p.pause();assert.ok(!m.ready());
  m.dispose();m.dispose();assert.equal(p.removed,1);
});
test('native stand-in: no substitution on invalid duration, failed decoder or lost command',async()=>{
  for(const mode of ['short','failed','abort']){
    const p=player(),ctrl=new AbortController();
    if(mode==='short')p.duration=150;
    if(mode==='failed')p.currentStatus.playbackState='failed';
    if(mode==='abort'){p.isLoaded=false;queueMicrotask(()=>ctrl.abort())}
    const result=await prepareMedia(stream,157,false,ctrl.signal,()=>p as unknown as AudioPlayer);
    assert.equal(result,mode==='short'?'range':mode==='abort'?'cancelled':'damaged');
    assert.equal(p.removed,1);assert.equal(p.playing,false);
  }
});
test('live source has no seek and does not require finite duration',async()=>{
  const p=player(),ctrl=new AbortController();
  p.duration=Infinity;
  p.seekTo=async()=>assert.fail('live seek');
  const m=await prepareMedia(stream,30,true,ctrl.signal,()=>p as unknown as AudioPlayer);
  if(typeof m==='string')assert.fail(m);
  assert.equal(await m.arm(ctrl.signal),undefined);
  m.dispose();
});
test('late source after cancellation cannot start a player',async()=>{
  const ctrl=new AbortController();
  let done!:(v:number)=>void;
  const result=withinRequest(new Promise<number>(resolve=>{done=resolve}),ctrl.signal);
  ctrl.abort();done(3);assert.equal(await result,undefined);
});
test('deny, stop or revoked destination during arm blocks publication and B checkpoint',async()=>{
  for(const mode of ['deny','stop','deleted']){
    const phases:string[]=[];
    let valid=true;
    const ctrl=new AbortController();
    const b:Transfer={id:'b',play:true,remember:true,signal:ctrl.signal,valid:()=>valid,
      check:()=>undefined,stage:()=>{},probe:async()=>undefined,verify:async()=>{},
      checkpoint:async phase=>{phases.push(phase);return true},
      arm:async()=>{if(mode==='stop')ctrl.abort();if(mode==='deleted')valid=false;
        return mode==='deny'?'unavailable':undefined},
      publish:()=>assert.fail('unexpected publication')};
    assert.equal(await createSessionTransfer().run(b),mode==='stop'?'cancelled':mode==='deleted'?'changed':'unavailable');
    assert.deepEqual(phases,['prepared']);
  }
});
test('recheck physical shelf when the candidate is ready, before durable ownership changes',async()=>{
  let removed=false;
  const phases:string[]=[];
  const request:Transfer={id:'B',remember:true,signal:new AbortController().signal,play:true,stage:()=>{},
    valid:()=>true,check:()=>undefined,verify:async()=>{if(removed)throw Error('stale')},
    probe:async()=>undefined,arm:async()=>{removed=true;return undefined},
    checkpoint:async phase=>{phases.push(phase);return true},publish:()=>assert.fail('deleted session')};
  await assert.rejects(createSessionTransfer().run(request),/stale/);
  assert.deepEqual(phases,['prepared']);
});
