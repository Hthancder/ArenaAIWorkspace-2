// Native adapter and engine boundary tests. A fake Expo bridge is not iPhone validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import type {HolySicAudioSessionNative,ScheduledAudioState} from '../../modules/holysic-audio-session';
import {watchScheduledSound,scheduledOutputGuard,supportsScheduledOutput} from '../../src/services/audio/scheduledOutput';
import {playScheduledRecording,bindScheduleOutput,type ScheduleOutput} from '../../src/services/ai-dj/schedulePlayback';
import {recordingFor,registerScheduledLibrary,type ScheduledLibrary} from '../../src/services/ai-dj/scheduledTrack';
import type {StagedMedia} from '../../src/services/playback/sessionMedia';
import type {Track} from '../../src/types/music';
const track:Track={id:'fixture',title:'Entry',artist:'Alias',album:'Live',source:'local',durationSec:66,artworkUrl:''};
const pick=recordingFor(track,'local','opaque')!;
const stream={url:'blob:fixture',source:'offline' as const,sourceLabel:'device',codec:'wav',qualityLabel:'wav',diagnostics:[]};
const progress={isPlaying:true,isBuffering:false,currentTimeSec:1,durationSec:60,didJustFinish:false,error:null};
function native(){
  const state:ScheduledAudioState={generation:7,interrupted:false,volume:0.3,other:false,secondary:false,hasOutput:true};
  let observer:((e:{ticket:string})=>void)|undefined;
  const stats={releases:0,attachments:0,paused:0};
  const bridge={scheduledAudioState:()=>({...state}),
    claimScheduledAudio:()=>{stats.attachments++;return 'owned'},
    releaseScheduledAudio:()=>{stats.releases++},
    addListener:(event:string,fn:typeof observer)=>{
      assert.equal(event,'onScheduledAudioLoss');observer=fn;return {remove(){observer=undefined}};
    }} as unknown as HolySicAudioSessionNative;
  const item={muted:false,volume:.2,currentTime:.78,playing:true,pause(){stats.paused++;item.playing=false}};
  return {state,bridge,item,stats,interrupt:(ticket='owned')=>observer?.({ticket}),
    media:{native:item,stream,timedTicket:'owned'} as unknown as StagedMedia};
}
test('No native check means no non-mixable timed activation. Other audio, missing route, volume and generations are distinct.',()=>{
  assert(!supportsScheduledOutput('ios',null));assert(supportsScheduledOutput('web',null));
  assert.equal(scheduledOutputGuard('ios',null).check(),'signalUnavailable');
  const {bridge,state}=native();
  assert.equal(scheduledOutputGuard('ios',{...bridge,scheduledAudioState:()=>{throw Error()}}).check(),'signalUnavailable');
  for(const [change,code] of [
    [{other:true},'otherAudio'],[{secondary:true},'otherAudio'],[{volume:0},'noOutput'],
    [{volume:NaN},'signalUnavailable'],[{hasOutput:false},'noOutput'],[{interrupted:true},'interrupted'],
    [{generation:-5},'signalUnavailable'],[{interrupted:null},'signalUnavailable'],
  ] as const){
    const {bridge,state}=native();Object.assign(state,change);
    assert(supportsScheduledOutput('ios',bridge));
    assert.equal(scheduledOutputGuard('ios',bridge).check(),code);
  }
  const gate=scheduledOutputGuard('ios',bridge);
  assert.equal(gate.check(),undefined);
  state.generation+=2;
  assert.equal(gate.check(),'interrupted');
  assert.equal(scheduledOutputGuard('ios',bridge).check(),undefined);
  assert.equal(scheduledOutputGuard('web',null,()=>true).check(),'otherAudio');
});
test('guard runs before loading, before muted Expo activation and when handing off, including interruption while reading',async()=>{
  for(const phase of ['podcast','primary','resolver','prepare','arming','final','handoff','ok']){
    const {bridge,state,item,stats}=native();
    const trace:string[]=[];
    if(phase==='podcast')state.other=true;
    if(phase==='primary')state.secondary=true;
    if(phase==='handoff')bridge.claimScheduledAudio=()=>{state.generation++;return 'owned'};
    const library:ScheduledLibrary={
      local:async()=>[pick],sources:()=>[],search:async()=>[],listen:async()=>{},probe:async()=>'ready',
      resolve:async()=>{
        if(!trace.length&&phase==='resolver')state.generation+=2;
        trace.push('read');
        return {pick,track,current:()=>true};
      }
    };
    const player:ScheduleOutput={
      guard:()=>scheduledOutputGuard('ios',bridge),state:()=>undefined,capture:()=>()=>true,borrow:()=>()=>{},
      stream:async()=>{trace.push('stream');return stream},
      stage:async()=>{
        trace.push('stage');
        if(phase==='prepare')state.other=true;
        return {stream,native:item as unknown as StagedMedia['native'],dispose(){trace.push('disposed')},ready:()=>true,
          async arm(_signal,allow){
            if(phase==='arming')state.secondary=true;
            if(!allow?.())return 'cancelled';
            trace.push('activation');
            if(phase==='final')state.generation++;
          }};
      },
      publish(){trace.push('published')},audible:async()=>true,
    };
    const unregister=registerScheduledLibrary(library),close=bindScheduleOutput(player);
    try{
      const outcome=await playScheduledRecording(pick,async()=>true);
      assert.equal(outcome,phase==='ok'?'started':['podcast','primary','prepare','arming'].includes(phase)?'otherAudio':'interrupted',phase);
      if(phase==='podcast'||phase==='primary')assert.deepEqual(trace,[]);
      assert.equal(trace.includes('activation'),['final','handoff','ok'].includes(phase));
      assert.equal(trace.includes('published'),phase==='ok');
      if(phase==='handoff')assert.equal(stats.releases,1);
      if(trace.includes('stage')&&phase!=='ok')assert(trace.includes('disposed'));
    }finally{unregister();close()}
  }
});
test('unmuted media progression after adoption, not staged elapsed time, is the acknowledgement',async()=>{
  for(const mode of ['early','mute','zero','late','other-owner','manual','ended','error','aborted']){
    const {bridge,media,item,state,interrupt,stats}=native();
    const controller=new AbortController();
    let losses=0;
    const observed=watchScheduledSound(media,bridge,controller.signal,()=>losses++);
    observed.status(progress); // The muted preflight already advanced to 0.78s.
    if(mode==='early'){interrupt();assert(!await observed.started);assert.equal(losses,0);continue}
    item.currentTime+=0.3;
    if(mode==='mute')item.muted=true;
    if(mode==='zero')state.volume=0;
    if(mode==='aborted')controller.abort();
    observed.status(progress);
    if(mode==='mute'||mode==='zero'||mode==='aborted'){
      interrupt();
      assert(!await observed.started);
      assert.equal(stats.paused,mode==='aborted'?1:0);assert.equal(losses,0);continue;
    }
    assert(await observed.started);
    if(mode==='other-owner')interrupt('another-ticket');
    if(mode==='late')interrupt();
    if(mode==='error')observed.status({...progress,error:'failed'});
    if(mode==='ended')observed.status({...progress,didJustFinish:true});
    if(mode==='manual')observed.close();
    assert.equal(losses,+(mode==='late'||mode==='error'));
    observed.close();interrupt();
    assert.equal(losses,+(mode==='late'||mode==='error'));
  }
});
test('iOS source contract stays observational except for one scheduled AVPlayer; no global mixing or volume changes',()=>{
  const source=readFileSync('modules/holysic-audio-session/ios/ScheduledAudioGuard.swift','utf8');
  for(const key of ['secondaryAudioShouldBeSilencedHint','isOtherAudioPlaying','interruptionNotification',
    'oldDeviceUnavailable','mediaServicesWereLostNotification','willResignActiveNotification',
    'guard owner === player','player.isMuted = true','player.pause()','player.volume == 0','generation == expected'])assert(source.includes(key),key);
  assert(!/setActive\(|setCategory\(|\.play\(|\.uid\b|\.portName\b|\.outputVolume\s*=/.test(source));
});
