import type {RuntimeSchema} from '../ai/contracts/types';
import {isPlainRecord} from '../ai/contracts/validation';
import {nextReviewedOccurrence,validMusicPlan,withinMusicSchedule,type MusicSchedule,type MusicSchedulePlan} from './musicSchedule';

/** Only future wall-clock time, interval or draft length. Never accept IDs, grants, source names, notification settings or writes from the model. */
export interface ScheduleEditIntent {evidence:string;time:string;shiftMinutes:number;intervalMinutes:number;goal:'unchanged'|'five_tracks'|'minutes_15'|'minutes_30'}
const keys=['evidence','time','shiftMinutes','intervalMinutes','goal'] as const;
export const scheduleEditSchema:RuntimeSchema<ScheduleEditIntent>={
 id:'dj-schedule-edit-args',version:1,jsonSchema:{type:'object',additionalProperties:false,required:[...keys],properties:{
  evidence:{type:'string',minLength:1,maxLength:500,description:'Exact listener wording specifying changes this turn. No prior message or invented instruction.'},
  time:{type:'string',description:'New 24-hour HH:MM wall time in the existing schedule time zone, or empty. Never guess ambiguous AM/PM.'},
  shiftMinutes:{type:'integer',minimum:-720,maximum:720,description:'Signed change in minutes (positive=later), zero if not requested. Do not combine with time or intervalMinutes.'},
  intervalMinutes:{type:'integer',minimum:0,maximum:1440,description:'For an existing interval schedule only. New spacing 15 to 1440 minutes, or zero; not draft duration.'},
  goal:{type:'string',enum:['unchanged','five_tracks','minutes_15','minutes_30'],description:'Change listening duration or track count only if explicitly requested.'}
 }},parse(v){
  if(!isPlainRecord(v)||Object.keys(v).length!==keys.length||keys.some(k=>!(k in v))||
    typeof v.evidence!=='string'||!v.evidence.trim()||v.evidence.length>500||/[\u0000-\u001f]/u.test(v.evidence)||
    typeof v.time!=='string'||(v.time!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time))||
    typeof v.shiftMinutes!=='number'||!Number.isInteger(v.shiftMinutes)||Math.abs(v.shiftMinutes)>720||
    typeof v.intervalMinutes!=='number'||!Number.isInteger(v.intervalMinutes)||(v.intervalMinutes!==0&&(v.intervalMinutes<15||v.intervalMinutes>1440))||
    !['unchanged','five_tracks','minutes_15','minutes_30'].includes(String(v.goal))||
    Number(!!v.time)+Number(!!v.shiftMinutes)+Number(!!v.intervalMinutes)>1||
    (!v.time&&!v.shiftMinutes&&!v.intervalMinutes&&v.goal==='unchanged'))
    return {ok:false,issues:[{path:'$',code:'invalid_value',message:'Unsupported schedule change; ask for clarification.'}]};
  return {ok:true,value:{evidence:v.evidence.trim(),time:v.time,shiftMinutes:v.shiftMinutes,intervalMinutes:v.intervalMinutes,goal:v.goal as ScheduleEditIntent['goal']}};
 }};
export const editEvidenceMatches=(message:string,op:ScheduleEditIntent)=>message.normalize('NFC').includes(op.evidence.normalize('NFC'));
export type ScheduleChange = Partial<Pick<MusicSchedulePlan,'time'|'interval'|'goal'>>;
interface ExpectedSchedule {id:string;rev:number;anchor:number;stamp:string}
export const scheduleStamp=(row:MusicSchedule)=>JSON.stringify(row);
/** Do not include future/unknown stored fields in an edit, or let it create a second row. */
export interface ScheduleEditPreview {target:ExpectedSchedule;changes:ScheduleChange;nextAt:number}
export function previewScheduleChange(row:MusicSchedule,changes:ScheduleChange,now=Date.now()):ScheduleEditPreview|undefined {
 if(!row||(row.job && changes.goal!==undefined)||row.nextAt===null||row.runs>=row.limit||row.expires<=now||(!row.paused&&row.nextAt<=now)||
   Object.keys(changes).some(k=>!['time','interval','goal'].includes(k))||
   (changes.time!==undefined&&row.timing==='interval')||(changes.interval!==undefined&&row.timing!=='interval'))return;
 const delta:ScheduleChange={};
 if(changes.time!==undefined&&changes.time!==row.time)delta.time=changes.time;
 if(changes.interval!==undefined&&changes.interval!==row.interval)delta.interval=changes.interval;
 if(changes.goal!==undefined&&changes.goal!==row.goal)delta.goal=changes.goal;
 if(!Object.keys(delta).length)return;
 const plan={...row,...delta}; if(!validMusicPlan(plan))return;
 const nextAt=nextReviewedOccurrence(row,plan,now);
 if(nextAt===null||!withinMusicSchedule(plan,row.expires,nextAt))return;
 return {target:{id:row.id,rev:row.rev,anchor:row.anchor,stamp:scheduleStamp(row)},changes:delta,nextAt};
}
export function previewScheduleIntent(row:MusicSchedule,op:ScheduleEditIntent,now=Date.now()){
 if(!scheduleEditSchema.parse(op).ok)return;
 let time=op.time||undefined;
 if(op.shiftMinutes){if(row.timing==='interval')return;const [h,m]=row.time.split(':').map(Number),n=h*60+m+op.shiftMinutes;
  if(n<0||n>=1440)return;time=String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
 return previewScheduleChange(row,{...(time?{time}:{}),...(op.intervalMinutes?{interval:op.intervalMinutes}:{}),
    ...(op.goal==='unchanged'?{}:{goal:op.goal==='five_tracks'?'five':op.goal==='minutes_15'?15:30})},now);
}
export function applySchedulePreview(rows:MusicSchedule[],preview:ScheduleEditPreview,now=Date.now()){
 const matches=rows.filter(row=>row.id===preview.target.id);
 if(matches.length!==1||scheduleStamp(matches[0])!==preview.target.stamp)throw Error('Changed schedule');
 const row=matches[0],current=previewScheduleChange(row,preview.changes,now);
 if(!current||current.nextAt!==preview.nextAt)throw Error('Changed occurrence');
 return rows.map(r=>r===row?{...r,...current.changes,nextAt:current.nextAt,rev:r.rev+1,planVersion:(r.planVersion??1)+1,manualOffer:null}:r);
}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** Shallow time/duration edits in the advanced manual form use exactly the same preserving transaction. */
export const sameScheduleTopology=(a:MusicSchedulePlan,b:MusicSchedulePlan)=>
 (['job','timing','date','weekdays','endDate','limit','source','zone','reminderLanguage','readyAlertLanguage'] as const).every(k=>same(a[k],b[k]));

// Property order and invisible undefined editor fields cannot defeat duplicate detection.
export function sameScheduleJob(a:MusicSchedulePlan,b:MusicSchedulePlan){
  const key=({job}:MusicSchedulePlan)=>job && [job.kind,job.instruction.trim(),job.query?.trim(),
    job.exclude?.trim(),job.count,job.days,job.versus?.trim(),job.order,job.historyApproved];
  return same(key(a),key(b));
}

export const sameScheduleSource = (a:MusicSchedulePlan,b:MusicSchedulePlan) =>
  sameScheduleJob(a,b) &&
  a.source?.playlistId===b.source?.playlistId && a.source?.updatedAt===b.source?.updatedAt;

/** A manual edit is not another grant of runs. In particular, changing a date,
 * source or reminder must never reactivate a paused or completed schedule. */
export function reviseMusicSchedule(row:MusicSchedule, plan:MusicSchedulePlan, now:number):MusicSchedule|undefined {
  if (!validMusicPlan(plan) || row.nextAt===null || row.expires<=now || (!row.paused && row.nextAt<=now) ||
      row.runs>=row.limit || plan.limit<=row.runs) return;
  const nextAt=nextReviewedOccurrence(row,plan,now);
  if (nextAt===null || !withinMusicSchedule(plan,row.expires,nextAt)) return;
  // Read only editable fields; the actual plan in the form can be a spread
  // of an older row. Never copy a receipt, id, counters or flags from it.
  const {time,timing,date,zone,interval,goal,limit,weekdays,endDate,reminderLanguage,readyAlertLanguage,source}=plan;
  // A whitespace-only edit or a reordered JSON object is not a new job;
  // preserve the exact witness that a still-valid result was generated for.
  const job=sameScheduleJob(row,plan)?row.job:plan.job;
  const keep = sameScheduleSource(row,plan);
  if (!keep && (row.receipt?.saveState==='pending'||row.runOutputs?.some(r=>r.saveState==='pending'))) return;
  return {
    ...row,job,time,timing,date,zone,interval,goal,limit,weekdays,endDate,reminderLanguage,readyAlertLanguage,source,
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
    (row.timing==='interval'?row.interval===plan.interval:row.time===plan.time) && days(row)===days(plan) &&
    row.limit===plan.limit && row.endDate===plan.endDate);
}
