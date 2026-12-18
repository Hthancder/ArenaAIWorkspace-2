// Drive the actual loadWeb + waitUntilAudible pair. Only the device module
// boundaries and HTMLMediaElement are fakes. No live network or wall-clock wait.
import assert from 'node:assert/strict';
import test from 'node:test';
import {canCountUpcoming} from '../../src/services/playback/queueTiming';
import type {Track} from '../../src/types/music';
const stub=(name:string,exports:unknown)=>{
  const path=require.resolve(name);
  require.cache[path]={id:path,filename:path,loaded:true,exports} as NodeModule;
};
stub('react-native',{Platform:{OS:'web'},AppState:{currentState:'active',addEventListener:()=>({remove(){}})}});
stub('expo-audio',{});
stub('../../modules/holysic-dsp',{HolySicDSP:null});
stub('../../modules/holysic-audio-session',{HolySicAudioSessionModule:null});
const {audioEngine}=require('../../src/services/audio/audioEngine') as typeof import('../../src/services/audio/audioEngine');
let el:HTMLAudioElement;
class LocalAudio extends EventTarget {
  paused=true;currentTime=0;ended=false;seeking=false;readyState=4;duration=120;
  constructor(){super();el=this as unknown as HTMLAudioElement;}
  static reject=false;
  async play(){
    if(LocalAudio.reject)throw new Error('Gesture needed');
    this.paused=false;
  }
  pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}
  removeAttribute(){}
  load(){}
}
Object.assign(globalThis,{window:{},Audio:LocalAudio});
const track={id:'audio64',source:'itunes',durationSec:120,title:'Clip',artist:'Ngân Hà'} as Track;

test('a playing local clock followed by a pause beats the startup watchdog; keep the exact decoder',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  await audioEngine.loadAndPlay('blob:local',track);
  const start=audioEngine.waitUntilAudible(7000);
  el.dispatchEvent(new Event('playing'));el.currentTime=.224;
  audioEngine.pause();t.mock.timers.tick(7200);
  assert.equal(await start,'ok');
  audioEngine.seekTo(63.6);
  assert.equal(el.currentTime,63.6);assert.equal(el.paused,true);
  audioEngine.stop();
});

test('no early success on autoplay rejection, seek, end, no data, error, external source or replacement',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  for(const mode of ['rejected','no-event','static','seek','ended','buffer','failed','remote','replacement','live','offset']){
    LocalAudio.reject=mode==='rejected';
    await audioEngine.loadAndPlay(mode==='remote'?'https://fixture.invalid/audio':'blob:local',
      mode==='live'?{...track,isLive:true}:track,1,undefined,undefined,mode==='offset' ? .4 : 0);
    const start=audioEngine.waitUntilAudible(7000);
    if(!['rejected','no-event'].includes(mode))el.dispatchEvent(new Event('playing'));
    if(mode==='seek')el.dispatchEvent(new Event('seeking'));
    if(!['rejected','static','offset'].includes(mode))el.currentTime=.28;
    if(mode==='ended')Object.assign(el,{ended:true});
    if(mode==='buffer')Object.assign(el,{readyState:1});
    if(mode==='failed')Object.assign(el,{error:{code:3}});
    if(mode==='replacement')audioEngine.stop();
    else audioEngine.pause();
    t.mock.timers.tick(7100);
    assert.equal(await start,mode==='replacement'?'superseded':'timeout',mode);
    audioEngine.stop();
  }
});

test('slow local startup can resume; stale same-title media cannot confirm its replacement',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  await audioEngine.loadAndPlay('blob:studio',track);
  const old=el;
  const stale=audioEngine.waitUntilAudible(7000);
  old.dispatchEvent(new Event('playing'));old.currentTime=.18;
  await audioEngine.loadAndPlay('blob:live',{...track,id:'alternate'});
  const start=audioEngine.waitUntilAudible(7000);
  let result='';
  void start.then(r=>{result=r;});
  old.dispatchEvent(new Event('pause'));
  audioEngine.pause();
  t.mock.timers.tick(5500);
  assert.equal(await stale,'superseded');
  assert.equal(result,'');
  audioEngine.play();
  el.dispatchEvent(new Event('playing'));
  el.currentTime=.219;
  audioEngine.pause();
  t.mock.timers.tick(1700);
  assert.equal(await start,'ok');
  assert.notEqual(el,old);
  audioEngine.stop();
});

test('queue offline availability distinguishes recording and pinned copy, preserves local and synth paths',()=>{
  const first={...track,isrc:'studio',albumId:'release1'};
  const file={track:first,downloadedAt:30,sizeBytes:5000,qualityLabel:'WAV',localUri:'blob:local'};
  const index={[track.id]:file};
  assert.ok(canCountUpcoming(first,false,index));
  assert.ok(canCountUpcoming({...first,savedAlbumAt:30},false,index));
  for(const variant of [{id:'different'},{isrc:'live'},{albumId:'release2'},
    {savedAlbumAt:29},{source:'youtube' as const},{exactAppleRecording:true}]){
    assert.equal(canCountUpcoming({...first,...variant} as Track,false,index),false,JSON.stringify(variant));
  }
  for(const variant of [{id:'lf:demo'},{source:'offline'},{source:'local'},{source:'synth'},{synthPreset:'soft'}]){
    assert.ok(canCountUpcoming({...first,...variant} as Track,false,{}));
  }
  assert.ok(canCountUpcoming(track,true,{}));
});
