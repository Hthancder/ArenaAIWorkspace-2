import type {RuntimeSchema} from '../ai/contracts/types';
import {isPlainRecord} from '../ai/contracts/validation';
import {nextMusicOccurrence,validMusicPlan,withinMusicSchedule,type MusicSchedule,type MusicSchedulePlan} from './musicSchedule';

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
 if(!row||row.nextAt===null||row.runs>=row.limit||row.expires<=now||(!row.paused&&row.nextAt<=now)||
   Object.keys(changes).some(k=>!['time','interval','goal'].includes(k))||
   (changes.time!==undefined&&row.timing==='interval')||(changes.interval!==undefined&&row.timing!=='interval'))return;
 const delta:ScheduleChange={};
 if(changes.time!==undefined&&changes.time!==row.time)delta.time=changes.time;
 if(changes.interval!==undefined&&changes.interval!==row.interval)delta.interval=changes.interval;
 if(changes.goal!==undefined&&changes.goal!==row.goal)delta.goal=changes.goal;
 if(!Object.keys(delta).length)return;
 const plan={...row,...delta}; if(!validMusicPlan(plan))return;
 const timeChanged=delta.time!==undefined||delta.interval!==undefined;
 const nextAt=timeChanged||row.paused?nextMusicOccurrence(plan,row.anchor,now):row.nextAt;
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
 return rows.map(r=>r===row?{...r,...current.changes,nextAt:current.nextAt,rev:r.rev+1}:r);
}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** Shallow time/duration edits in the advanced manual form use exactly the same preserving transaction. */
export const sameScheduleTopology=(a:MusicSchedulePlan,b:MusicSchedulePlan)=>
 (['timing','date','weekdays','endDate','limit','source','zone','reminderLanguage','readyAlertLanguage'] as const).every(k=>same(a[k],b[k]));
