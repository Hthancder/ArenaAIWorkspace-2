import type {RuntimeSchema} from '../ai/contracts/types';
import {isPlainRecord} from '../ai/contracts/validation';
import {musicCalendarDate,newMusicPlan,type MusicSchedulePlan,type MusicTiming} from './musicSchedule';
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
}
const str={type:'string',maxLength:80};
const fields={
  evidence:{type:'string',minLength:1,maxLength:500,description:'Exact current request, including time.'},
  kind:{type:'string',enum:['mix','recap','compare','note']},
  query:str,exclude:str,versus:str,
  count:{type:'integer',minimum:0,maximum:50},
  days:{type:'integer',minimum:0,maximum:90},
  order:{type:'string',enum:['','recent','frequent','duration']},
  timing:{type:'string',enum:['once','daily','weekly','interval']},
  time:{type:'string',description:'HH:MM or empty if unspecified.'},
  date:{type:'string',description:'tomorrow, explicit YYYY-MM-DD, or empty.'},
  interval:{type:'integer',minimum:0,maximum:1440},
  limit:{type:'integer',minimum:1,maximum:14},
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
  parse(v){
    if(!isPlainRecord(v)||typeof v.evidence!=='string'||v.evidence.length>500||Object.keys(v).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(v,k))||
      ![v.evidence,v.query,v.exclude,v.versus,v.order,v.kind,v.timing,v.time,v.date].every(s=>typeof s==='string'&&s===s.trim())||
      !fields.kind.enum.includes(String(v.kind)) || !fields.timing.enum.includes(String(v.timing)) || !fields.order.enum.includes(String(v.order))||
      !bounded(v.count,0,50)||!bounded(v.days,0,90)||!bounded(v.limit,1,14)||!bounded(v.interval,0,1440)||
      (v.timing==='once'&&v.limit!==1)||
      (v.timing==='interval'?(v.interval<15||!!v.date||!!v.time):!!v.interval)||
      (v.time!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/u.test(String(v.time)))||
      (v.date!==''&&v.date!=='tomorrow'&&!/^\d{4}-\d\d-\d\d$/u.test(String(v.date))))return fail();
    const value=v as unknown as ScheduleProposal,job=toJob(value);
    if(scheduleJobIssue({kind:'note',instruction:value.evidence},false)||scheduleJobIssue(job.kind==='recap'?{...job,historyApproved:true}:job,false))return fail();
    return {ok:true,value};
  },
};
/** Ground both the intended operation and all music labels in this turn.
 * The storage object is assembled locally, never by spreading provider data. */
export function scheduleProposalPlan(p:ScheduleProposal,message:string,now=Date.now()):MusicSchedulePlan|undefined{
  if(!scheduleProposalSchema.parse(p).ok || message.trim().normalize('NFC')!==p.evidence.normalize('NFC'))return;
  const text=' '+foldTerm(message)+' ';
  if([p.query,p.exclude,p.versus].some(q=>!!q&&!text.includes(' '+foldTerm(q)+' '))||
     (p.kind==='recap'&&p.query&&!message.normalize('NFC').toLowerCase().includes(p.query.normalize('NFC').toLowerCase()))||
     (p.date && p.date!=='tomorrow' && !message.includes(p.date)))return;
  const seed=newMusicPlan(now);
  const date=p.date==='tomorrow'?musicCalendarDate(now,seed.zone,1):p.date||seed.date;
  return {...seed,job:toJob(p),timing:p.timing,interval:p.interval||60,time:p.time,date,limit:p.limit};
}
