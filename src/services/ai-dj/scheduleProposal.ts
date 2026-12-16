import type {RuntimeSchema} from '../ai/contracts/types';
import {isPlainRecord} from '../ai/contracts/validation';
import {musicCalendarDate,newMusicPlan,scheduleTimingHints,type MusicSchedulePlan,type MusicTiming} from './musicSchedule';
import {foldTerm,privatePrompt,scheduleJobIssue,type ScheduleJob,type ScheduleKind} from './scheduleJob';

/** The model interprets only this request; it cannot name a source, grant
 * history, write a schedule, select a remote tool or supply a subsequent prompt. */
export interface ScheduleProposal {
  evidence:string;
  kind:ScheduleKind;
  query:string;
  exclude:string;
  versus:string;
  count:number;
  days:number;
  order:''|'recent'|'frequent'|'duration';
  timing:MusicTiming;
  time:string;
  date:string;
  interval:number;
  limit:number;
  delayMinutes?:number;
  /** Foreground-only, untrusted hints. Not fields of a job or execution grant. */
  reference?:'current'|'last';
  position?:number;
}
const str={type:['string','null'],maxLength:80};
const fields={
  evidence:{type:'string',minLength:1,maxLength:500,description:'Exact current request, including time.'},
  kind:{type:'string',enum:['mix','recap','compare','note','play']},
  reference:{type:['string','null'],enum:['current','last',null],description:'play only. current = track at the start of this request. last = numbered row of latest live mix or single search. Do not supply an ID or a title.'},
  position:{type:['integer','null'],minimum:1,maximum:40,description:'1-based index required for last only. Use null otherwise.'},
  query:str,exclude:str,versus:str,
  count:{type:['integer','null'],minimum:0,maximum:50,description:'Tracks per mix or recap, not repetitions.'},
  days:{type:['integer','null'],minimum:0,maximum:90},
  order:{type:['string','null'],enum:['','recent','frequent','duration',null]},
  timing:{type:'string',enum:['once','daily','weekly','interval']},
  time:{type:['string','null'],description:'HH:MM civil time. Null with delayMinutes or interval.'},
  date:{type:['string','null'],description:'tomorrow, exact YYYY-MM-DD, or null.'},
  delayMinutes:{type:['integer','null'],minimum:0,maximum:43200,description:'After saving: 1–43200 minutes, once only. In 30 minutes = 30, not a repeat interval.'},
  interval:{type:['integer','null'],minimum:0,maximum:1440,description:'Every N minutes (15–1440), timing interval only.'},
  limit:{type:['integer','null'],minimum:1,maximum:14,description:'Total runs including first. Once = 1. Not a retry budget.'},
};
const keys=Object.keys(fields);
const fail=()=>({ok:false as const,issues:[{path:'$',code:'invalid_value' as const,message:'Incomplete schedule. Clarify task and timing.'}]});
const bounded=(n:unknown,a:number,b:number):n is number=>typeof n==='number' && Number.isInteger(n) && n>=a && n<=b;

function toJob(p:ScheduleProposal):ScheduleJob{
  const {kind,evidence:instruction,query,exclude,versus,count,days,order}=p;
  return {kind,instruction:kind==='note'?privatePrompt(instruction):instruction,...(query?{query}:{}),...(exclude?{exclude}:{}),...(versus?{versus}:{}),
    ...(count?{count}:{}),...(days?{days}:{}),...(order?{order}:{})};
}
export const scheduleProposalSchema:RuntimeSchema<ScheduleProposal>={
  id:'dj-create-schedule-proposal',version:1,
  jsonSchema:{type:'object',additionalProperties:false,properties:fields,required:keys},
  parse(raw){
    if(!isPlainRecord(raw)||Object.keys(raw).some(k=>!keys.includes(k)))return fail();
    const v={
      evidence:raw.evidence,kind:raw.kind,timing:raw.timing,
      ...(raw.reference!=null?{reference:raw.reference}:{}),
      ...(raw.position!=null?{position:raw.position}:{}),
      time:raw.time??'',date:raw.date??'',query:raw.query??'',versus:raw.versus??'',exclude:raw.exclude??'',
      days:raw.days??0,count:raw.count??0,order:raw.order??'',delayMinutes:raw.delayMinutes??0,
      interval:raw.interval??0,limit:raw.limit??(raw.timing==='once'?1:0),
    };
    if(v.reference!=null&&(v.kind!=='play'||v.query!==''||!['current','last'].some(x=>x===v.reference)))return fail();
    if(v.reference==='last'?!bounded(v.position,1,40):v.position!=null)return fail();
    if(typeof v.evidence!=='string'||v.evidence.length>500||
      ![v.evidence,v.query,v.exclude,v.versus,v.order,v.kind,v.timing,v.time,v.date].every(s=>typeof s==='string'&&s===s.trim())||
      !fields.kind.enum.includes(String(v.kind)) || !fields.timing.enum.includes(String(v.timing)) || !fields.order.enum.includes(String(v.order))||
      !bounded(v.count,0,50)||!bounded(v.days,0,90)||!bounded(v.limit,1,14)||!bounded(v.interval,0,1440)||!bounded(v.delayMinutes,0,43200)||
      (v.timing==='once'&&v.limit!==1)||
      (v.delayMinutes>0&&(v.timing!=='once'||!!v.interval||!!v.date||!!v.time))||
      (v.timing==='interval'?(v.interval<15||!!v.date||!!v.time):!!v.interval)||
      (v.time!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/u.test(String(v.time)))||
      (v.date!==''&&v.date!=='tomorrow'&&!/^\d{4}-\d\d-\d\d$/u.test(String(v.date))))return fail();
    // One exact playback never means a list, fuzzy fallback or a source grant.
    if(v.kind==='play'&&v.count===1)v.count=0;
    // A legacy interval with a one-run limit is also a countdown, never a repeat.
    if(v.timing==='interval'&&v.limit===1){v.timing='once';v.delayMinutes=v.interval;v.interval=0;}
    const value=v as unknown as ScheduleProposal,job=toJob(value);
    if(scheduleJobIssue({kind:'note',instruction:value.evidence},false)||scheduleJobIssue(job.kind==='recap'?{...job,historyApproved:true}:job,false))return fail();
    return {ok:true,value};
  },
};
/** Ground both the intended operation and all music labels in this turn.
 * The storage object is assembled locally, never by spreading provider data. */
export function scheduleProposalPlan(p:ScheduleProposal,message:string,now=Date.now()):MusicSchedulePlan|undefined{
  const parsed=scheduleProposalSchema.parse(p);
  if(!parsed.ok || message.trim().normalize('NFC')!==parsed.value.evidence.normalize('NFC'))return;
  p=parsed.value;
  const text=' '+foldTerm(message)+' ';
  if([p.query,p.exclude,p.versus].some(q=>!!q&&!text.includes(' '+foldTerm(q)+' '))||
     (p.kind==='recap'&&p.query&&!message.normalize('NFC').toLowerCase().includes(p.query.normalize('NFC').toLowerCase()))||
     (p.date && p.date!=='tomorrow' && !message.includes(p.date)))return;
  // Refuse clear unit/count contradictions even if the provider filled a
  // syntactically valid tool call. Unstructured wording still goes to the
  // model; the listener can inspect or change all timing before saving.
  if(p.kind==='play'&&p.reference){
    // A literal, unambiguous position can veto a mismatched tool argument.
    // This never creates or chooses a song. Respect quoted song names.
    const plain=foldTerm(message.replace(/“[^”]*”|"[^"]*"|‘[^’]*’/gu,' '));
    const positions=new Set(Array.from(plain.matchAll(/\b(?:bai|ban thu|ca khuc|track|song)\s+(?:(?:so|thu|number|no)\s+)?(\d{1,2})\b(?!\s+(?:phut|gio|tieng|minutes?|hours?|am|pm)\b)/gu),m=>Number(m[1])));
    if(positions.size===1&&!plain.match(/\b(?:or|hay|khong phai|not|thay vi)\b/u)&&
        (p.reference!=='last'||!p.position||!positions.has(p.position)))return;
  }
  const hints=scheduleTimingHints(message);
  if(hints.delayMinutes!==undefined && !hints.daily && !hints.weekly && hints.interval===undefined &&
     (hints.delayMinutes!==p.delayMinutes || p.timing!=='once'))return;
  if(hints.interval!==undefined && (p.timing==='interval'?p.interval!==hints.interval:
      !(hints.limit===1 && p.timing==='once' && p.delayMinutes===hints.interval)))return;
  if(hints.limit!==undefined && hints.limit!==p.limit &&
      (hints.interval!==undefined || hints.daily || hints.weekly || hints.delayMinutes!==undefined))return;
  const seed=newMusicPlan(now);
  const date=p.date==='tomorrow'?musicCalendarDate(now,seed.zone,1):p.date||seed.date;
  return {...seed,job:toJob(p),timing:p.timing,interval:p.interval||60,time:p.time,date,limit:p.limit,...(p.delayMinutes?{delayMinutes:p.delayMinutes}:{})};
}
