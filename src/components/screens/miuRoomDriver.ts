import {useLayoutEffect,useRef,type RefObject} from 'react';
import {Platform,type View} from 'react-native';
import type {DjAction,DjBeat} from '../../services/ai-dj/djCompanion';
import {animateRoomElement,djRoomEase,roomCue,type DeskPose} from './djRoomMotion';

export type MiuBeatSource={
  subscribe:(listener:()=>void)=>()=>void;
  read:()=>DjBeat|undefined;
};
type Root=RefObject<View|null>;
type Part={id:string;transform:(pose:DeskPose,k:number)=>string;opacity?:(pose:DeskPose)=>number};
const px=(x:number)=>Number(x.toFixed(4))+'px';
const xy=(x:number,y:number)=>'translate('+px(x)+','+px(y)+')';
const rotate=(r:number)=>' rotate('+r+'deg)';
const parts:Part[]=[
  {id:'miu-head',transform:(p,k)=>xy(0,p.lift*k)+rotate(p.turn)},
  {id:'miu-room-gaze',transform:(p,k)=>xy(p.gaze*k,0)},
  {id:'miu-room-eyes',transform:p=>'scaleY('+p.eyes+')'},
  {id:'miu-room-disc',transform:p=>'rotate('+p.disk+'deg)'},
  {id:'miu-room-left',transform:(p,k)=>xy(p.leftX*k,p.leftY*k)},
  {id:'miu-room-right',transform:(p,k)=>xy(p.rightX*k,p.rightY*k)},
  {id:'miu-room-prop',transform:(p,k)=>xy(p.propX*k,p.propY*k)+rotate(p.propTurn),opacity:p=>p.lamp},
];
function ownedPart(root:Root,id:string){
  return (root.current as unknown as HTMLElement|null)?.querySelector?.<HTMLElement>('[data-testid="'+id+'"]');
}
function finish(clip:Animation){
  clip.onfinish=()=>clip.cancel();
  return clip;
}
// One finite transform/opacity phrase per real action. No JS style writes
// on web, interpolator graph, frame callback, or retained animation after
// the listener leaves the room. Unsupported browsers keep the still pose.
export function useRoomMiuCue(root:Root,enabled:boolean,keep:boolean,action:DjAction,key:string,unit:number){
  const seen=useRef('');
  useLayoutEffect(()=>{
    if(Platform.OS!=='web'||!enabled)return;
    const old=seen.current;
    seen.current=key;
    if(!keep||key===old||!old&&action!=='preparing')return;
    const cue=roomCue(action);
    if(!cue)return;
    const clips:Animation[]=[];
    for(const part of parts){
      const node=ownedPart(root,part.id);
      if(!node?.animate)continue;
      const frames=cue.frames.map(f=>({
        offset:f.at,transform:part.transform(f.pose,unit),easing:djRoomEase,
      }));
      if(frames.some(f=>f.transform!==frames[0].transform)){
        const motion=animateRoomElement(node,frames,{duration:cue.ms,composite:'add'});
        if(motion)clips.push(finish(motion));
      }
      if(part.opacity){
        const opacity=cue.frames.map(f=>({offset:f.at,opacity:part.opacity!(f.pose),easing:djRoomEase}));
        if(opacity.some(f=>f.opacity!==opacity[0].opacity)){
          const glint=animateRoomElement(node,opacity,{duration:cue.ms});
          if(glint)clips.push(finish(glint));
        }
      }
    }
    return ()=>clips.forEach(clip=>clip.cancel());
  },[root,enabled,keep,action,key,unit]);
}
// The jaw speaks only published, filtered prose. Bursts do not restart a
// clip mid-syllable; a stalled stream, punctuation or teardown parks the mic.
export function useRoomMiuSpeech(root:Root,speaking:boolean,animate:boolean,source?:MiuBeatSource,beat?:DjBeat){
  const last=useRef<{at:number;shape:DjBeat['shape'];time:number}|undefined>(undefined);
  const clip=useRef<Animation|null>(null);
  const wasSpeaking=useRef(false);
  const start=useRef<(beat?:DjBeat)=>void>(()=>{});
  useLayoutEffect(()=>{
    const alreadySpeaking=wasSpeaking.current;
    wasSpeaking.current=speaking;
    if(Platform.OS!=='web'||!speaking||!animate)return;
    const node=ownedPart(root,'miu-jaw');
    if(!node?.animate)return;
    const speak=(next?:DjBeat)=>{
      if(!next?.at||next.shape==='pause')return;
      const now=performance.now(),prior=last.current;
      if(prior&&prior.at===next.at&&prior.shape===next.shape)return;
      if(prior&&now-prior.time<155)return;
      last.current={...next,time:now};
      const width=next.shape==='round'?.71:next.shape==='wide'?1.22:1;
      const power=next.shape==='short'?.65:1;
      clip.current?.cancel();
      const voice=animateRoomElement(node,[
        {offset:0,transform:'scale('+width+',.10)',opacity:0,easing:djRoomEase},
        {offset:.27,transform:'scale('+width+','+(.17+.77*power)+')',opacity:.97,easing:djRoomEase},
        {offset:.61,transform:'scale('+width+','+(.12+.42*power)+')',opacity:.73,easing:djRoomEase},
        {offset:1,transform:'scale('+width+',.10)',opacity:0},
      ],{duration:220});
      clip.current=voice?finish(voice):null;
    };
    start.current=speak;
    const update=()=>speak(source?.read());
    const unsubscribe=source?.subscribe(update);
    // Returning from a hidden tab (or enabling motion) doesn't replay the
    // last published syllable. Only a new visible beat can articulate it.
    if(alreadySpeaking){
      const existing=source?.read()??beat;
      if(existing)last.current={...existing,time:-Infinity};
    }else update();
    return ()=>{
      unsubscribe?.();clip.current?.cancel();clip.current=null;last.current=undefined;
      start.current=()=>{};
    };
  },[root,speaking,animate,source]);
  const at=beat?.at,shape=beat?.shape;
  useLayoutEffect(()=>{if(at&&shape)start.current({at,shape});},[at,shape,speaking,animate]);
}
