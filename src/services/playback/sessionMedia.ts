import type {AudioPlayer} from 'expo-audio';
import type {ResolvedStream, Track} from '../../types/music';
import {deviceMediaUri,devicePlaybackOnly} from '../audio/devicePlayback';
import type {Outcome} from './sessionTransfer';

// Only ID-based resolvers can be used for immediate playback. Never run a title
// search, silently substitute a preview, or send a local filename to a provider.
export function sessionSource(track:Track,uri:string|undefined,online:boolean,enabled:Partial<Record<string,boolean>>){
  if(track.exactAppleRecording)return;
  if(uri)return deviceMediaUri(uri)?'device':undefined;
  if(devicePlaybackOnly(track,online))return;
  if(track.source==='radio'&&track.isLive&&/^https?:\/\//i.test(track.streamUrl??''))return 'radio';
  if(!enabled[track.source])return;
  if(track.source==='soundcloud'&&track.id.startsWith('sc-')||
     track.source==='bandcamp'&&track.id.startsWith('bc-')||
     track.source==='zing'&&track.id.startsWith('zing-'))return track.source;
}

export interface StagedMedia {
  stream:ResolvedStream;
  native?:AudioPlayer;
  web?:HTMLAudioElement;
  /** Ephemeral; set only on a locally approved, guarded timed handoff. */
  timedTicket?:string;
  arm:(signal:AbortSignal,allowStart?:()=>boolean)=>Promise<Outcome|undefined>;
  ready:()=>boolean;
  dispose:()=>void;
}

// Do not attach the candidate to the audio engine, lock screen, DSP or play log
// until the store has accepted the switch. An abandoned candidate owns no output.
export async function prepareMedia(stream:ResolvedStream,offset:number,live:boolean,signal:AbortSignal,
    makeNative?:()=>AudioPlayer):Promise<StagedMedia|Outcome>{
  if(signal.aborted)return 'cancelled';
  let native:AudioPlayer|undefined,web:HTMLAudioElement|undefined,disposed=false;
  function dispose(){
    if(disposed)return;
    disposed=true;
    try { native?.pause(); } catch {}
    try { native?.remove(); } catch {}
    if(web){
      web.pause();
      web.removeAttribute('src');
      web.load();
    }
  }
  const position=()=>native?.currentTime??web?.currentTime??0;
  const loaded=()=>native?native.isLoaded:!!web&&web.readyState>=2&&!web.seeking;
  const started=()=>native?native.playing&&!native.currentStatus.isBuffering:!!web&&!web.paused&&!web.ended;
  const ready=()=>!disposed&&loaded()&&started()&&(live||Math.abs(position()-offset)<1);
  function wait(test:()=>boolean,abort:AbortSignal,ms:number,operation?:()=>Promise<void>){
    return new Promise<void>((resolve,reject)=>{
      let done=false,complete=!operation;
      const timer=setTimeout(()=>finish(false),ms);
      const interval=setInterval(check,35);
      const cancel=()=>finish(false);
      function finish(ok:boolean){
        if(done)return;
        done=true;
        clearInterval(interval);clearTimeout(timer);
        abort.removeEventListener('abort',cancel);
        if(ok)resolve();else reject(Error('media'));
      }
      function check(){
        if(done)return;
        try{
          if(abort.aborted||disposed||web?.error||native?.currentStatus.playbackState==='failed')return finish(false);
          if(complete&&test())finish(true);
        }catch{finish(false)}
      }
      abort.addEventListener('abort',cancel);
      check();
      if(!done&&operation){
        try{operation().then(()=>{complete=true;check()},cancel)}catch{cancel()}
      }
    });
  }
  try{
    if(makeNative){
      native=makeNative();
      native.muted=true;
      native.volume=0;
    }else{
      web=new Audio();
      web.muted=true;web.volume=0;
      if(stream.url.startsWith('blob:'))web.crossOrigin='anonymous';
      web.preload='auto';
      web.src=stream.url;
      web.load();
    }
    await wait(loaded,signal,10000);
    const duration=native?.duration??web?.duration??0;
    if(!live&&offset>0){
      if(!Number.isFinite(duration)||offset>=duration){dispose();return 'range'}
      await wait(()=>loaded()&&Math.abs(position()-offset)<.4,signal,5000,async()=>{
        if(native)await native.seekTo(offset,0,0);
        else if(web)web.currentTime=offset;
      });
    }
    return {stream,native,web,ready,dispose,async arm(abort,allowStart){
      if(abort.aborted||disposed)return 'cancelled';
      try{
        await wait(ready,abort,4500,async()=>{
          // Expo activates the non-mixable session even for a muted item.
          // No await or staging work between this check and the play call.
          if(allowStart && !allowStart())throw Error('Schedule interrupted');
          if(native)native.play();
          else await web!.play();
        });
      }catch{return abort.aborted?'cancelled':'unavailable'}
    }};
  }catch{
    dispose();
    return signal.aborted?'cancelled':stream.isOffline?'damaged':'unavailable';
  }
}

// A late network response can never create a player after cancellation.
export function withinRequest<T>(work:Promise<T>,signal:AbortSignal,ms=12000):Promise<T|undefined>{
  return new Promise(resolve=>{
    const cancel=()=>finish(undefined);
    const timer=setTimeout(cancel,ms);
    function finish(value:T|undefined){
      clearTimeout(timer);signal.removeEventListener('abort',cancel);resolve(value);
    }
    signal.addEventListener('abort',cancel);
    if(signal.aborted)cancel();
    work.then(finish,cancel);
  });
}
