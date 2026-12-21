import type {Track} from '../../types/music';
import {peerPlaybackIssue,type ScheduleOutputGuard} from '../audio/scheduledOutput';
import type {StagedMedia} from '../playback/sessionMedia';
import {resolveScheduleRecording,type ExactSource,type PlayIssue,type SchedulePlayResult,type ScheduleRecording} from './scheduledTrack';
import type {ResolvedStream} from '../../types/music';

/** Each operation is owned by one mounted player. Silence is borrowed, never
 * stolen from a user command. Stage and arm use zero volume. Publishing is a
 * synchronous compare-and-switch guarded by the scheduler's durable claim. */
export interface ScheduleOutput {
  readonly guard:()=>ScheduleOutputGuard;
  readonly state:()=>PlayIssue|undefined;
  readonly capture:()=>()=>boolean;
  readonly borrow:(interrupt:()=>void)=>(()=>void)|null;
  readonly stream:(source:ExactSource,signal:AbortSignal)=>Promise<ResolvedStream|undefined>;
  readonly stage:(stream:ResolvedStream,track:Track,signal:AbortSignal)=>Promise<StagedMedia|string>;
  readonly publish:(track:Track,media:StagedMedia)=>void;
  readonly audible:(media:StagedMedia,signal:AbortSignal,onLoss:()=>void)=>Promise<boolean>;
}
let active:ScheduleOutput|undefined;
export function bindScheduleOutput(output:ScheduleOutput){
  active=output;return ()=>{if(active===output)active=undefined};
}
export async function playScheduledRecording(pick:ScheduleRecording,current:()=>Promise<boolean>,
    onLoss:()=>void=()=>{}):Promise<SchedulePlayResult>{
  const player=active;
  if(!player)return 'foreground';
  const fence=player.guard();
  const blocked=player.state()??fence.check();
  if(blocked)return blocked;
  const initial=player.capture(),controller=new AbortController(),{signal}=controller;
  let published=false;
  const ready=():PlayIssue|undefined=>active!==player?'foreground':player.state()||fence.check()||
      (!initial()?'busy':signal.aborted?'failed':undefined);
  const run=async():Promise<SchedulePlayResult>=>{
    let media:StagedMedia|undefined,release:(()=>void)|null=null;
    const remote=pick.source!=='download'&&pick.source!=='local';
    const clearStage=()=>{
      release?.();release=null;
      if(!published){media?.dispose();media=undefined;}
    };
    signal.addEventListener('abort',clearStage,{once:true});
    try{
      // Retry only an exact, mute-only preparation. No new occurrence, LLM
      // request, fuzzy catalogue lookup or attempt to play through a preview.
      // First resolve, stream read and pre-load share one retry budget.
      let prepared:ExactSource|undefined;
      let previous:ExactSource|undefined;
      for(let attempt=0;attempt<2;attempt++){
        if(!await current())return ready()??'changed';
        const peer=await peerPlaybackIssue()??ready();
        if(peer)return peer;
        const owner=await resolveScheduleRecording(pick);
        const afterResolve=ready();
        if(afterResolve)return afterResolve;
        if(typeof owner==='string'){
          if(owner==='failed'&&attempt===0)continue;
          return owner;
        }
        if(previous&&(!previous.current()||previous.uri!==owner.uri))return 'changed';
        if(!owner.current()||!await current()||!owner.current())return ready()??'changed';
        const beforeStream=ready();
        if(beforeStream)return beforeStream;
        previous=owner;
        const stream=await player.stream(owner,signal);
        const afterStream=ready();
        if(afterStream)return afterStream;
        if(!stream){
          if(remote&&attempt===0)continue;
          return 'unavailable';
        }
        if(stream.isPreview)return 'unavailable';
        if(!await current()||!owner.current())return ready()??'changed';
        const beforeStage=ready();
        if(beforeStage)return beforeStage;
        // A user audition or Play wins, including during retry. Don't keep
        // borrowing the silent stage after a failed load.
        release=player.borrow(()=>controller.abort());
        if(!release)return 'busy';
        const result=await player.stage(stream,owner.track,signal);
        if(typeof result==='string'){
          clearStage();
          const issue=ready();
          if(issue)return issue;
          if(remote&&result==='unavailable'&&attempt===0)continue;
          return 'unavailable';
        }
        media=result;
        if(ready()||!owner.current()||!await current())return ready()??'changed';
        prepared=owner;
        break;
      }
      if(!prepared||!media)return ready()??'unavailable';
      const owner=prepared;
      let guard=await peerPlaybackIssue()??ready();
      if(guard)return guard;
      // Acquiring the peer lock is an await. Recheck the durable claim
      // before a muted native arm can activate the audio session.
      if(!await current()||!owner.current())return ready()??'changed';
      guard=ready();
      if(guard)return guard;
      const error=await media.arm(signal,()=>!ready()&&owner.current());
      if(error)return ready()??'unavailable';
      // Compare the primary copy/generation again after every slow step.
      const last=await resolveScheduleRecording(pick);
      if(typeof last==='string')return ready()??last;
      const sibling=await peerPlaybackIssue();
      if(sibling)return sibling;
      if(!await current()||!last.current()||!owner.current()||owner.uri!==last.uri)return 'changed';
      guard=ready();
      if(guard)return guard;
      if(!media.ready())return 'unavailable';
      // iOS rechecks session/route at zero gain and transfers only this
      // player to the interruption guard. No await before adoption.
      const denied=fence.attach(media);
      if(denied)return denied;
      release?.();release=null;
      published=true;
      player.publish(owner.track,media);
      // Deliberately no retry beyond the publishing boundary, even on timeout.
      return await player.audible(media,signal,onLoss)?'started':'uncertain';
    }catch{return published?'uncertain':ready()??'failed'}
    finally{signal.removeEventListener('abort',clearStage);clearStage()}
  };
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([run(),new Promise<SchedulePlayResult>(resolve=>{
      timer=setTimeout(()=>{controller.abort();resolve(published?'uncertain':'failed')},30000);
    })]);
  }finally{if(timer)clearTimeout(timer)}
}
