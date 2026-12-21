import {Platform} from 'react-native';
import {createAudioPlayer} from 'expo-audio';
import {audioEngine} from './audioEngine';
import {holdPlaybackOutput,peerPlaybackIssue} from './scheduledOutput';
import {pairForeground,pairOutputStamp} from './pairBoundary';
import {HolySicAudioSessionModule as bridge} from '../../../modules/holysic-audio-session';

export type Transport={pause:()=>void;resume:()=>void;seek:(position:number)=>void;stop:()=>void};
type Frame=(seconds:number,paused:boolean)=>void;
export type PairEnd = 'ended'|'busy'|'error'|'stop'|'output-changed'|'left'|'interrupted';
type End=(reason:PairEnd)=>void;

// This room isn't the queue. Borrow silence *before* rendering, so a later
// transport command always wins. Never pause or resume the original by proxy.
export function borrowPair(signal:AbortSignal,valid:()=>boolean,end:End){
  const guard=audioEngine.scheduledOutputGuard();
  const output=pairOutputStamp();
  let closed=false,release:(()=>void)|null=null,hold:(()=>void)|undefined;
  let teardown:(()=>void)|undefined,deadline:ReturnType<typeof setTimeout>|undefined;
  const finish=(why:Parameters<End>[0])=>{
    if(closed)return;
    closed=true;
    clearTimeout(deadline);
    signal.removeEventListener('abort',stop);
    try{teardown?.()}catch{/* An interrupted player may have disposed its native resource. */}finally{release?.();hold?.();end(why)}
  };
  const stop=()=>finish('stop');
  const error=()=>finish('error');
  const issue=():PairEnd|undefined=>{
    if(!pairForeground())return 'left';
    if(!valid())return 'interrupted';
    const denied=guard.check();
    if(denied==='interrupted')return output!==pairOutputStamp()?'output-changed':'interrupted';
    if(denied)return 'busy';
  };
  const ready=()=>{
    if(closed||signal.aborted)return false;
    const denied=issue();
    if(!denied)return true;
    finish(denied);return false;
  };
  if(closed||signal.aborted||issue())return;
  release=audioEngine.borrowSilence(()=>finish('interrupted'));
  if(!release)return;
  signal.addEventListener('abort',stop,{once:true});
  const play=async(uri:string,volume:number,frame:Frame):Promise<Transport|undefined>=>{
    if(Platform.OS==='web'&&await peerPlaybackIssue()==='busy'){finish('busy');return}
    if(!ready())return;
    if(volume<=0){finish('busy');return}
    hold=holdPlaybackOutput();
    deadline=setTimeout(error,11000); // startup only, never a mix clock
    let paused=false,began=false;
    const progress=(time:number)=>{
      if(closed)return;
      if(!pairForeground())return finish('left');
      if(!valid())return finish('interrupted');
      if(time>0||paused){began=true;clearTimeout(deadline)}
      frame(time,paused);
    };
    if(Platform.OS==='web'){
      const media=new Audio();
      teardown=()=>{
        media.onpause=media.ontimeupdate=media.onended=media.onerror=null;
        media.muted=true;
        media.pause();media.removeAttribute('src');media.load();
      };
      media.volume=volume;media.src=uri;
      media.onerror=error;
      media.onended=()=>finish('ended');
      media.onpause=()=>{if(!paused&&!media.ended)stop()};
      media.ontimeupdate=()=>progress(media.currentTime);
      const resume=()=>{
        if(!ready())return;
        paused=false;void media.play().catch(error);
      };
      resume();
      return {
        pause(){paused=true;media.pause();progress(media.currentTime)},
        resume,stop,seek(time){if(!closed)media.currentTime=time},
      };
    }
    const generation=bridge?.scheduledAudioState?.().generation;
    if(!bridge?.armSilentPair||generation===undefined){finish('busy');return}
    const p=createAudioPlayer({uri},{updateInterval:175,downloadFirst:false});
    let sub:{remove():void}|undefined,loss:{remove():void}|undefined;
    teardown=()=>{
      sub?.remove();loss?.remove();
      try{p.muted=true;p.pause()}finally{
        try{bridge?.releaseScheduledAudio?.(p,false)}finally{p.remove()}
      }
    };
    p.muted=true;p.volume=0;
    const ticket=bridge.armSilentPair(p,generation);
    if(!ticket){finish(issue()??'busy');return}
    if(!ready())return;
    loss=bridge.addListener('onScheduledAudioLoss',event=>{
      if(event.ticket===ticket)finish(event.reason==='output'?'output-changed':
        event.reason==='foreground'?'left':'interrupted');
    });
    p.volume=volume;
    sub=p.addListener('playbackStatusUpdate',state=>{
      if(!ready())return;
      if(state.didJustFinish)return finish('ended');
      if(state.mediaServicesDidReset||state.playbackState==='failed')return error();
      if(!paused&&began&&!state.playing&&!state.isBuffering&&state.timeControlStatus==='paused')return stop();
      if(state.playing||paused)progress(state.currentTime);
    });
    const resume=()=>{
      if(!ready())return;
      paused=false;p.play();
    };
    resume();
    return {
      pause(){if(!closed){paused=true;p.pause();progress(p.currentTime)}},
      resume,stop,seek(time){if(!closed)p.seekTo(time).catch(error)},
    };
  };
  return {play,stop};
}
