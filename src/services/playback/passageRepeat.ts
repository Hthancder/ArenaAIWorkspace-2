import type {Passage} from './listeningPassage';

export type Sample={
  time:number|null;
  rate:number;
  playing:boolean;
  buffering:boolean;
};
export type Decision='stop'|'wait'|'repeat'|number;

// Only the media clock can decide that B has been reached. A timeout wakes the
// observer, it does not itself authorise a seek. Ignore transitional reports
// until the engine has actually landed back inside the selected range.
export function passageDecision({start,end}:Passage,s:Sample,landed:boolean):Decision {
  if(s.buffering)return 'wait';
  if(!s.playing)return landed?'stop':'wait';
  if(s.time===null||!Number.isFinite(s.time)||s.rate<=0||!Number.isFinite(s.rate))return 'wait';
  if(!landed&&(s.time<start-.2||s.time>=end))return 'wait';
  if(s.time<start-.3||s.time>end+1)return 'stop';
  if(s.time>=end-.009)return 'repeat';
  return Math.max(18,Math.round(1000*(end-s.time)/s.rate));
}

/** One observer, only while the listener is in the loop view. Every command
 * is tied to an exact playback generation and the transport's command epoch.
 * Never drive the queue, write a new session or create another play event. */
export function repeatPassage(range:Passage,host:{
  owner:()=>string|undefined;
  sample:()=>Sample;
  rewind:(seconds:number)=>void;
  subscribe:(tick:()=>void,retire:()=>void,owns:()=>boolean)=>()=>void;
  done:(error:boolean)=>void;
}){
  let owner=host.owner(),active=true,landed=false,seeking=false;
  let wake:ReturnType<typeof setTimeout>|undefined;
  let detach:undefined|(()=>void);
  let deadline=0;
  const clear=()=>{clearTimeout(wake);wake=undefined;deadline=0};
  const stop=(notify=false,error=false)=>{
    if(!active)return;
    active=false;
    clear();detach?.();
    if(notify)host.done(error);
  };
  const valid=()=>active&&owner!==undefined&&host.owner()===owner;
  const guard=()=>{
    clear();
    wake=setTimeout(()=>stop(true,valid()),4500);
  };
  const tick=()=>{
    if(!active||seeking)return;
    if(!valid()){stop(true);return;}
    const sample=host.sample();
    const action=passageDecision(range,sample,landed);
    if(action==='stop'){stop(true);return;}
    if(action==='wait'){
      if(landed)clear();
      return;
    }
    if(action==='repeat'){
      landed=false;
      guard();
      seeking=true;
      try {host.rewind(range.start);owner=host.owner();}
      finally {seeking=false;}
      return;
    }
    if(!landed){
      landed=true;
      clear();
    }
    // Correct drift or speed changes, but keep a good deadline across normal
    // engine updates instead of ticking JS at frame rate.
    const when=Date.now()+action;
    if(deadline&&Math.abs(deadline-when)<35)return;
    clear();deadline=when;
    wake=setTimeout(()=>{deadline=0;wake=undefined;tick()},action);
  };
  guard();
  detach=host.subscribe(tick,()=>stop(true),valid);
  tick();
  return ()=>stop();
}

// Do not start an ordinary crossfade inside the listener's active A–B
// selection. This fence does not modify their repeat or crossfade settings.
let activeWindow:(()=>boolean)|undefined;
export const repeatingPassage=()=>!!activeWindow?.();
export function holdPassage(valid:()=>boolean){
  activeWindow=valid;
  return ()=>{if(activeWindow===valid)activeWindow=undefined};
}
