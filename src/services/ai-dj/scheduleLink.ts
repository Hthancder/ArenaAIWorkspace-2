import {newMusicPlan,type MusicSchedulePlan} from './musicSchedule';
import type {Track} from '../../types/music';
import type {ScheduleJob} from './scheduleJob';
import {validScheduleRecording,type ScheduleRecording} from './scheduledTrack';

/**
 * A local preview, bound to the *specific* job object sent to the editor.
 * Nothing may be serialized on a model call, schedule, template or history.
 * An edit replaces the job, so typing the same title can't reattach the hint.
 */
export type SongLink={origin:'current'|'last'|'picked';position?:number;pick?:ScheduleRecording};
const links=new WeakMap<ScheduleJob,SongLink>();
export function linkScheduleSong(plan:MusicSchedulePlan,link:SongLink){
  if(plan.job?.kind==='play'&&!plan.recording&&!plan.playApproved){
    const pick=validScheduleRecording(link.pick)?link.pick:undefined;
    links.set(plan.job,{...link,pick});
  }
  return plan;
}
export const linkedScheduleSong=(job:ScheduleJob)=>links.get(job);

/** No network, no inferred time of day and no playback. Every local entry
 * offers the same editable 30-minute countdown and explicit save action. */
export function planForPickedSong(vi:boolean,pick?:ScheduleRecording,label?:string){
  const query=label?.replace(/[\x00-\x1f\x7f]+/g,' ').slice(0,80).replace(/[\uD800-\uDBFF]$/,'').trim();
  return linkScheduleSong({...newMusicPlan(),timing:'once',limit:1,time:'',delayMinutes:30,
    job:{kind:'play',instruction:vi?'Phát bản thu đã chọn':'Play the chosen recording',
         ...(query?{query}:{})}},{origin:'picked',pick});
}

// UIKit context menus close before presenting the modal. The fresh *object*
// deliberately cannot affect a subsequent tap on this track or a second menu.
const menuLinks=new WeakMap<Track,MusicSchedulePlan>();
export function scheduleMenuTrack(t:Track,pick:ScheduleRecording,vi:boolean){
  const row={...t};
  menuLinks.set(row,planForPickedSong(vi,pick));return row;
}
export const linkedMenuPlan=(t:Track|null)=>t?menuLinks.get(t):undefined;
