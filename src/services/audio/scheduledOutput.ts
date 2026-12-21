import type {HolySicAudioSessionNative} from '../../../modules/holysic-audio-session';
import type {StagedMedia} from '../playback/sessionMedia';
import type {PlayIssue} from '../ai-dj/scheduledTrack';
import type {EngineStatus} from './audioEngine';

type Bridge=HolySicAudioSessionNative|null;
export type ScheduleOutputGuard={
  check:()=>PlayIssue|undefined;
  attach:(media:StagedMedia)=>PlayIssue|undefined;
};

// Same-origin *HolySic* players only. A shared lock carries no track data,
// releases on unmount/crash and never delays a manual Play. An automatic
// handoff probes for exclusive availability without waiting or stealing it.
// Unlike a heartbeat the answer isn't stale after a suspended timer.
const outputSlot='holysic.active-player.v1';
export function holdPlaybackOutput(){
  if(typeof window==='undefined'||typeof document==='undefined'||typeof navigator==='undefined'||!navigator.locks?.request)return;
  let release:(()=>void)|undefined;
  function retire(){release?.();release=undefined}
  function claim(){
    if(release)return;
    const stop=new Promise<void>(resolve=>{release=resolve});
    void navigator.locks.request(outputSlot,{mode:'shared'},()=>stop).catch(retire);
  }
  claim();
  window.addEventListener('pagehide',retire);
  window.addEventListener('pageshow',claim);
  return ()=>{
    window.removeEventListener('pagehide',retire);
    window.removeEventListener('pageshow',claim);
    retire();
  };
}
export async function peerPlaybackIssue():Promise<PlayIssue|undefined>{
  if(typeof window==='undefined'||typeof document==='undefined')return;
  try{
    if(!navigator.locks?.request)return 'signalUnavailable';
    // A paused set also owns its handoff. Playback in that document
    // may be silent, so do not claim to have heard another audio stream.
    return await navigator.locks.request(outputSlot,{ifAvailable:true},lock=>lock?undefined:'busy' as const);
  }catch{return 'signalUnavailable'}
}

/** The browser has no cross-app audio-session signal. Protect players in the
 * same document as well as the app's own detached engine/sample controls. */
function documentBusy(){
  if(typeof document==='undefined')return false;
  return Array.from(document.querySelectorAll<HTMLMediaElement>('audio,video')).some(
    el=>!el.paused&&!el.ended&&!el.muted&&el.volume>0);
}

/** Capability is different from transient audio activity. Saving a future
 * rule is fine while a podcast is playing or the speaker is muted. */
export function supportsScheduledOutput(platform:string,bridge:Bridge) {
  return platform==='web'||(platform==='ios'&&typeof bridge?.scheduledAudioState==='function'&&
    typeof bridge.claimScheduledAudio==='function'&&typeof bridge.releaseScheduledAudio==='function'&&
    typeof bridge.addListener==='function');
}

/** A generation is scoped to one attempt. A call/route loss that starts AND
 * finishes during a lookup still revokes it. An old native build fails closed. */
export function scheduledOutputGuard(platform:string,bridge:Bridge,webBusy=documentBusy):ScheduleOutputGuard {
  let generation:number|undefined;
  const inspect=():PlayIssue|undefined=>{
    if(platform==='web')return webBusy()?'otherAudio':undefined;
    if(!supportsScheduledOutput(platform,bridge)||!bridge?.scheduledAudioState)return 'signalUnavailable';
    const s=bridge.scheduledAudioState();
    if(!s||!Number.isSafeInteger(s.generation)||s.generation<0||typeof s.interrupted!=='boolean'||
       typeof s.other!=='boolean'||typeof s.secondary!=='boolean'||typeof s.hasOutput!=='boolean'||
       !Number.isFinite(s.volume)||s.volume<0||s.volume>1)return 'signalUnavailable';
    if(s.other||s.secondary)return 'otherAudio';
    if(s.interrupted||generation!==undefined&&generation!==s.generation)return 'interrupted';
    if(!s.hasOutput||s.volume<=0)return 'noOutput';
    generation=s.generation;
  };
  let issue:PlayIssue|undefined;
  const check=()=>{
    if(!issue)try{issue=inspect()}catch{issue='signalUnavailable'}
    return issue;
  };
  return {check,attach(media){
    const refused=check();
    if(refused)return refused;
    if(platform==='web'){
      if(!media.web||!media.web.muted||media.web.volume!==0)return 'unavailable';
      media.timedTicket='web';
      return;
    }
    if(!media.native||generation===undefined)return 'signalUnavailable';
    try{
      const id=bridge!.claimScheduledAudio!(media.native,generation);
      if(typeof id!=='string'||!id)return check()??'interrupted';
      const last=check();
      if(last){bridge!.releaseScheduledAudio!(media.native,false);return last}
      media.timedTicket=id;
    }catch{return 'signalUnavailable'}
  }};
}

/** Confirm observed, unmuted progress AFTER the handoff. A staged item's
 * elapsed time isn't proof of output, and a manual pause isn't an interruption.
 * Uses the engine's existing events; no polling timer after acknowledgement. */
export function watchScheduledSound(media:StagedMedia,bridge:Bridge,signal:AbortSignal,interrupted:()=>void) {
  let accepted=false,closed=false,subscription:{remove():void}|undefined;
  const player=media.native??media.web;
  const baseline=player?.currentTime??0;
  let settle!:(value:boolean)=>void;
  const started=new Promise<boolean>(resolve=>{settle=resolve});
  const timer=setTimeout(expire,6000);
  function expire(){
    if(closed)return;
    // If the publish acknowledgement never arrives, a delayed decoder
    // must not start itself after the UI already reported uncertainty.
    if(!accepted)try{player?.pause()}catch{/* superseded: no new player access */}
    close();
  }
  function close(){
    if(closed)return;
    closed=true;
    clearTimeout(timer);
    signal.removeEventListener('abort',expire);
    subscription?.remove();
    if(!accepted)settle(false);
  }
  function lost(){
    if(closed)return;
    close();
    if(accepted)interrupted();
  }
  function status(st:EngineStatus){
    if(closed)return;
    if(st.error){lost();return}
    if(st.didJustFinish){close();return}
    if(accepted||!st.isPlaying||st.isBuffering||!player)return;
    try{
      if(player.muted||!(player.volume>0)||!(player.currentTime-baseline>0.2))return;
      if(media.native){
        const s=bridge?.scheduledAudioState?.();
        if(!s||s.interrupted||!s.hasOutput||s.volume<=0||!media.native.playing)return;
      }else if(media.web?.paused||media.web?.ended||media.web?.seeking)return;
      accepted=true;
      settle(true);
      clearTimeout(timer);
    }catch{expire()}
  }
  if(signal.aborted||!player||!media.timedTicket)expire();
  else {
    signal.addEventListener('abort',expire);
    if(media.native)try{
      if(!bridge)expire();
      else subscription=bridge.addListener('onScheduledAudioLoss',event=>{
        if(event.ticket===media.timedTicket)lost();
      });
    }catch{expire()}
  }
  return {close,status,started};
}
