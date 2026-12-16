import type {RuntimeSchema} from '../ai/contracts/types';
import {isPlainRecord} from '../ai/contracts/validation';
import {resolveScheduleDelay,nextReviewedOccurrence,validMusicPlan,withinMusicSchedule,type MusicSchedule,type MusicSchedulePlan} from './musicSchedule';

// The DJ cannot send IDs, sources, grants, notifications or execution state.
export interface ScheduleEditIntent {
 evidence:string;time:string;shiftMinutes:number;intervalMinutes:number;
 goal:'unchanged'|'five_tracks'|'minutes_15'|'minutes_30';limit?:number;remainingRuns?:number;
}
const keys=['evidence','time','shiftMinutes','intervalMinutes','goal','limit','remainingRuns'];
const int=(n:unknown,lo:number,hi:number):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=lo&&n<=hi;
export const scheduleEditSchema:RuntimeSchema<ScheduleEditIntent>={
 id:'dj-schedule-edit-args',version:1,jsonSchema:{type:'object',additionalProperties:false,required:[...keys],properties:{
  evidence:{type:'string',minLength:1,maxLength:500,description:'Exact wording of requested changes this turn, never a past instruction.'},
  time:{type:['string','null'],description:'24-hour HH:MM in the existing zone, or null. Never guess ambiguous AM/PM.'},
  shiftMinutes:{type:['integer','null'],minimum:-720,maximum:720,description:'Signed shift, positive=later. Excludes time and intervalMinutes.'},
  intervalMinutes:{type:['integer','null'],minimum:0,maximum:1440,description:'Spacing of an existing interval: 15–1440 minutes, not draft duration.'},
  limit:{type:['integer','null'],minimum:0,maximum:14,description:'Total runs including those already used. Do not combine with remainingRuns.'},
  remainingRuns:{type:['integer','null'],minimum:0,maximum:14,description:'Only future runs, e.g. just once more = 1. Do not combine with limit.'},
  goal:{type:['string','null'],enum:['unchanged','five_tracks','minutes_15','minutes_30',null],description:'Listening duration or track count, only if asked.'}
 }},parse(raw){
  const failure={ok:false as const,issues:[{path:'$',code:'invalid_value' as const,message:'Unsupported schedule change; clarify time or total vs remaining runs.'}]};
  if(!isPlainRecord(raw)||Object.keys(raw).some(k=>!keys.includes(k)))return failure;
  const {evidence}=raw;
  const time=raw.time??'',shiftMinutes=raw.shiftMinutes??0,intervalMinutes=raw.intervalMinutes??0,
        goal=raw.goal??'unchanged',limit=raw.limit??0,remainingRuns=raw.remainingRuns??0;
  if(typeof evidence!=='string'||!evidence.trim()||evidence.length>500||/[\u0000-\u001f]/u.test(evidence)||
    typeof time!=='string'||(time!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))||
    !int(shiftMinutes,-720,720)||!int(intervalMinutes,0,1440)||(intervalMinutes!==0&&intervalMinutes<15)||
    !int(limit,0,14)||!int(remainingRuns,0,14)||(!!limit&&!!remainingRuns)||
    typeof goal!=='string'||!['unchanged','five_tracks','minutes_15','minutes_30'].includes(goal)||
    Number(!!time)+Number(!!shiftMinutes)+Number(!!intervalMinutes)>1||
    (!time&&!shiftMinutes&&!intervalMinutes&&goal==='unchanged'&&!limit&&!remainingRuns))return failure;
  return {ok:true,value:{evidence:evidence.trim(),time,shiftMinutes,intervalMinutes,goal:goal as ScheduleEditIntent['goal'],
    ...(limit?{limit}:{}),...(remainingRuns?{remainingRuns}:{})}};
 }};
export const editEvidenceMatches=(message:string,op:ScheduleEditIntent)=>message.normalize('NFC').includes(op.evidence.normalize('NFC'));
export type ScheduleChange = Partial<Pick<MusicSchedulePlan,'time'|'interval'|'goal'|'limit'>>;
export interface ExpectedSchedule {readonly id:string;readonly rev:number;readonly anchor:number;readonly stamp:string}
export const scheduleStamp=(row:MusicSchedule)=>JSON.stringify(row);

/** Capture what was visible at review time. Never reconstruct authority
 * from a new row carrying the old ID after a tab/storage refresh. */
export const captureScheduleReview=(row:MusicSchedule):ExpectedSchedule=>
 ({id:row.id,rev:row.rev,anchor:row.anchor,stamp:scheduleStamp(row)});
export const sameScheduleReview=(row:MusicSchedule|undefined,target:ExpectedSchedule):boolean=>
 !!row&&row.id===target.id&&row.rev===target.rev&&row.anchor===target.anchor&&scheduleStamp(row)===target.stamp;
/** Do not include future/unknown stored fields in an edit, or let it create a second row. */
export interface ScheduleEditPreview {target:ExpectedSchedule;changes:ScheduleChange;nextAt:number}
export function previewScheduleChange(row:MusicSchedule,changes:ScheduleChange,now=Date.now()):ScheduleEditPreview|undefined {
 if(!row||(row.job && changes.goal!==undefined)||row.nextAt===null||row.runs>=row.limit||row.expires<=now||(!row.paused&&row.nextAt<=now)||
   Object.keys(changes).some(k=>!['time','interval','goal','limit'].includes(k))||
   (changes.time!==undefined&&row.timing==='interval')||(changes.interval!==undefined&&row.timing!=='interval'))return;
 const delta:ScheduleChange={};
 if(changes.time!==undefined&&changes.time!==row.time)delta.time=changes.time;
 if(changes.interval!==undefined&&changes.interval!==row.interval)delta.interval=changes.interval;
 if(changes.goal!==undefined&&changes.goal!==row.goal)delta.goal=changes.goal;
 if(changes.limit!==undefined&&changes.limit!==row.limit){
   if(row.timing==='once'||changes.limit<=row.runs)return;
   delta.limit=changes.limit;
 }
 if(!Object.keys(delta).length)return;
 const plan={...row,...delta}; if(!validMusicPlan(plan))return;
 const nextAt=nextReviewedOccurrence(row,plan,now);
 if(nextAt===null||!withinMusicSchedule(plan,row.expires,nextAt))return;
 return {target:captureScheduleReview(row),changes:delta,nextAt};
}
export function previewScheduleIntent(row:MusicSchedule,op:ScheduleEditIntent,now=Date.now()){
 const parsed=scheduleEditSchema.parse(op);
 if(!parsed.ok)return;
 op=parsed.value;
 let time=op.time||undefined;
 if(op.shiftMinutes){if(row.timing==='interval')return;const [h,m]=row.time.split(':').map(Number),n=h*60+m+op.shiftMinutes;
  if(n<0||n>=1440)return;time=String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
 const limit=op.remainingRuns?row.runs+op.remainingRuns:op.limit;
 return previewScheduleChange(row,{...(limit?{limit}:{}),...(time?{time}:{}),...(op.intervalMinutes?{interval:op.intervalMinutes}:{}),
    ...(op.goal==='unchanged'?{}:{goal:op.goal==='five_tracks'?'five':op.goal==='minutes_15'?15:30})},now);
}
export function applySchedulePreview(rows:MusicSchedule[],preview:ScheduleEditPreview,now=Date.now()){
 const matches=rows.filter(row=>row.id===preview.target.id);
 if(matches.length!==1||!sameScheduleReview(matches[0],preview.target))throw Error('Changed schedule');
 const row=matches[0],current=previewScheduleChange(row,preview.changes,now);
 if(!current||current.nextAt!==preview.nextAt)throw Error('Changed occurrence');
 return rows.map(r=>r===row?{...r,...current.changes,nextAt:current.nextAt,rev:r.rev+1,planVersion:(r.planVersion??1)+1,manualOffer:null}:r);
}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** Shallow time/duration edits in the advanced manual form use exactly the same preserving transaction. */
export const sameScheduleTopology=(a:MusicSchedulePlan,b:MusicSchedulePlan)=>
 (['job','recording','timing','delayMinutes','date','weekdays','endDate','limit','source','zone','reminderLanguage','readyAlertLanguage'] as const).every(k=>same(a[k],b[k]));

// Property order and invisible undefined editor fields cannot defeat duplicate detection.
export function sameScheduleJob(a:MusicSchedulePlan,b:MusicSchedulePlan){
  const key=({job}:MusicSchedulePlan)=>job && [job.kind,job.instruction.trim(),job.query?.trim(),
    job.exclude?.trim(),job.count,job.days,job.versus?.trim(),job.order,job.historyApproved];
  return same(key(a),key(b)) && a.recording?.id===b.recording?.id && a.recording?.stamp===b.recording?.stamp;
}

export const sameScheduleSource = (a:MusicSchedulePlan,b:MusicSchedulePlan) =>
  sameScheduleJob(a,b) &&
  a.source?.playlistId===b.source?.playlistId && a.source?.updatedAt===b.source?.updatedAt;

/** A manual edit is not another grant of runs. In particular, changing a date,
 * source or reminder must never reactivate a paused or completed schedule. */
export function reviseMusicSchedule(row:MusicSchedule, plan:MusicSchedulePlan, now:number):MusicSchedule|undefined {
  if (!validMusicPlan(plan) || row.nextAt===null || row.expires<=now || (!row.paused && row.nextAt<=now) ||
      row.runs>=row.limit || plan.limit<=row.runs) return;
  const delayed=resolveScheduleDelay(plan,now);
  const nextAt=delayed?.at??nextReviewedOccurrence(row,plan,now);
  if(delayed)plan=delayed.plan;
  if (nextAt===null || !withinMusicSchedule(plan,row.expires,nextAt)) return;
  // Read only editable fields; the actual plan in the form can be a spread
  // of an older row. Never copy a receipt, id, counters or flags from it.
  const {time,timing,date,zone,interval,goal,limit,weekdays,endDate,reminderLanguage,readyAlertLanguage,source,recording,playApproved}=plan;
  // A whitespace-only edit or a reordered JSON object is not a new job;
  // preserve the exact witness that a still-valid result was generated for.
  const job=sameScheduleJob(row,plan)?row.job:plan.job;
  const keep = sameScheduleSource(row,plan);
  if (!keep && (row.receipt?.saveState==='pending'||row.runOutputs?.some(r=>r.saveState==='pending'))) return;
  return {
    ...row,job,time,timing,date,zone,interval,goal,limit,weekdays,endDate,reminderLanguage,readyAlertLanguage,source,recording,playApproved,
    nextAt,rev:row.rev+1,planVersion:(row.planVersion??1)+1,manualOffer:null,
    receipt:keep ? row.receipt : undefined,runOutputs:keep ? row.runOutputs:undefined,
  };
}

/** Reject the same approved creation twice (e.g. two windows with one draft).
 * Different listening goals or sources are intentionally separate schedules. */
export function matchingMusicSchedule(rows:readonly MusicSchedule[],plan:MusicSchedulePlan,nextAt:number) {
  const days = (p:MusicSchedulePlan) => p.timing==='weekly'
    ? [...(p.weekdays??[new Date(p.date+'T00:00:00Z').getUTCDay()])].sort().join(',') : '';
  return rows.find(row=>row.nextAt!==null && Math.floor(row.nextAt/60000)===Math.floor(nextAt/60000) &&
    row.timing===plan.timing && row.zone===plan.zone && (!!plan.job || row.goal===plan.goal) && sameScheduleSource(row,plan) &&
    (row.timing==='interval'?row.interval===plan.interval:row.timing==='once'||row.time===plan.time) && days(row)===days(plan) &&
    row.limit===plan.limit && row.endDate===plan.endDate);
}
