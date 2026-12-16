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
    try{
      if(!await current())return 'changed';
      const peer=await peerPlaybackIssue()??ready();
      if(peer)return peer;
      let owner=await resolveScheduleRecording(pick);
      if(owner==='failed'&&!ready()&&await current()&&!ready())owner=await resolveScheduleRecording(pick);
      if(typeof owner==='string')return ready()??owner;
      const pre=ready();
      if(pre)return pre;
      const stream=await player.stream(owner,signal);
      if(!stream||stream.isPreview)return ready()??'unavailable';
      if(!await current()||!owner.current())return 'changed';
      const before=ready();
      if(before)return before;
      // A current Workbench audition or active player wins. On a new user
      // intent immediately cancel this preparation without disturbing them.
      release=player.borrow(()=>controller.abort());
      if(!release)return 'busy';
      // Deadline cancellation must release silence even if a later storage
      // recheck is stuck. A late result still cannot enter publish().
      signal.addEventListener('abort',()=>{release?.();release=null;if(!published)media?.dispose()},{once:true});
      const result=await player.stage(stream,owner.track,signal);
      if(typeof result==='string')return ready()??'unavailable';
      media=result;
      if(!owner.current()||!await current())return 'changed';
      let guard=await peerPlaybackIssue()??ready();
      if(guard)return guard;
      const error=await media.arm(signal,()=>!ready());
      if(error)return ready()??'unavailable';
      // Compare the primary copy/generation again after every slow step.
      const last=await resolveScheduleRecording(pick);
      if(typeof last==='string')return last;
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
      release();release=null;
      published=true;
      player.publish(owner.track,media);
      // Deliberately no retry beyond the publishing boundary, even on timeout.
      return await player.audible(media,signal,onLoss)?'started':'uncertain';
    }catch{return published?'uncertain':ready()??'failed'}
    finally{release?.();if(!published)media?.dispose()}
  };
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([run(),new Promise<SchedulePlayResult>(resolve=>{
      timer=setTimeout(()=>{controller.abort();resolve(published?'uncertain':'failed')},30000);
    })]);
  }finally{if(timer)clearTimeout(timer)}
}
