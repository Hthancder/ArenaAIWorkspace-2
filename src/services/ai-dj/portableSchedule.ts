import {validMusicPlan,type MusicSchedule,type MusicScheduleEvent,type MusicSchedulePlan} from './musicSchedule';
import {describeScheduleJob,scheduleJobIssue,usesTracks} from './scheduleJob';
import {observedEvents,SCHEDULE_EVENT_LIMIT,SCHEDULE_HISTORY_TTL} from './scheduleRuns';

type SourceKind=NonNullable<MusicSchedule['importedTemplate']>;
type PortableStamp=Pick<MusicScheduleEvent,'at'|'checkedAt'|'state'|'recoveredFrom'|'skippedFor'|'archived'|'plan'>;
export type PortableSchedule={
  plan:Omit<MusicSchedulePlan,'readyAlertLanguage'|'reminderLanguage'|'source'>;
  sourceKind:SourceKind;
  history:PortableStamp[];
};

const record=(o:unknown):o is Record<string,unknown>=>!!o && !Array.isArray(o) && typeof o==='object' &&
  (Object.getPrototypeOf(o)===Object.prototype || Object.getPrototypeOf(o)===null);
const known=(o:unknown,names:string[])=>record(o)&&Object.keys(o).every(k=>names.includes(k));
const validTime=(time:unknown)=>typeof time==='number'&&Number.isSafeInteger(time)&&time>0&&time<8.64e15;
const civilZone=(zone:unknown)=>{
  if(typeof zone!=='string'||!zone||zone.length>100)return false;
  try{new Intl.DateTimeFormat('en',{timeZone:zone});return true;}catch{return false;}
};
const stampKeys=['at','checkedAt','state','recoveredFrom','skippedFor','archived','plan'];
const planKeys=['job','timing','date','time','zone','goal','limit','interval','weekdays','endDate'];
function validStamp(event:PortableStamp){
  const p=event?.plan;
  return known(event,stampKeys) && validTime(event.at)&&validTime(event.checkedAt)&&
    event.checkedAt>=event.at && ['ready','empty','source_changed','missed','skipped'].includes(event.state) &&
    (event.state==='skipped'?event.skippedFor!==undefined&&validTime(event.skippedFor)&&event.skippedFor>event.at:event.skippedFor===undefined) &&
    (event.archived===undefined||event.archived===true) &&
    (event.recoveredFrom===undefined||event.state==='ready'&&validTime(event.recoveredFrom)&&event.recoveredFrom<event.at) &&
    (p===undefined || (known(p,['timing','goal','zone','kind','version'])&&civilZone(p.zone)&&
      (p.version===undefined||Number.isSafeInteger(p.version)&&p.version>0)&&
      (p.kind===undefined||['mix','recap','compare','note'].includes(p.kind)) &&
      ['once','daily','weekly','interval'].includes(p.timing)&&['five',15,30].includes(p.goal)));
}

function validPlan(plan:MusicSchedulePlan,kind:SourceKind){
  if(!known(plan,planKeys)||!validMusicPlan({...plan,job:undefined})||typeof plan.time!=='string'||
    (plan.timing==='interval'&&!/^(?:|(?:[01]\d|2[0-3]):[0-5]\d)$/.test(plan.time)))return false;
  const job=plan.job;
  if(job!==undefined && (!record(job) || job.kind==='play'|| 'historyApproved' in job || scheduleJobIssue(job,false,true)))return false;
  return usesTracks(job)?(kind==='likes'||kind==='playlist'):kind===(job?.kind==='recap'?'history':'private');
}

export function parsePortableSchedule(raw:unknown):PortableSchedule|undefined{
  if(!known(raw,['plan','sourceKind','history']))return;
  const value=raw as PortableSchedule;
  if(!validPlan(value.plan,value.sourceKind)||!Array.isArray(value.history)||value.history.length>SCHEDULE_EVENT_LIMIT||
     !value.history.every(validStamp)||new Set(value.history.map(e=>e.at)).size!==value.history.length)return;
  return value;
}

/** A template is editable text only. No source ID, approval, provider,
 * reminder, raw result, saved playlist, revision ticket or execution handle. */
export function portablePlan(row:MusicSchedule):PortableSchedule['plan']{
  const {timing,date,zone,goal,limit,interval,weekdays,endDate}=row;
  const plan:PortableSchedule['plan']={timing,date,time:timing==='interval'?'':row.time,zone,goal,limit,interval};
  if(weekdays)plan.weekdays=[...weekdays];
  if(endDate)plan.endDate=endDate;
  if(row.job){
    const {historyApproved:_,...job}=row.job;
    plan.job=job;
  }
  return plan;
}

export function projectPortableSchedule(row:MusicSchedule,now=Date.now()):PortableSchedule|undefined{
  // A device-bound recording and its playback approval are never portable.
  if(row.job?.kind==='play')return;
  const sourceKind=row.importedTemplate??(row.source?'playlist':
    row.job?.kind==='recap'?'history':row.job?.kind==='note'?'private':'likes');
  const history=observedEvents(row).filter(e=>e.plan?.kind!=='play'&&e.state!=='playback'&&e.checkedAt>=now-SCHEDULE_HISTORY_TTL&&e.checkedAt<=now)
    .slice(-SCHEDULE_EVENT_LIMIT).map(({at,checkedAt,state,plan,recoveredFrom,archived,skippedFor})=>({
      at,checkedAt,state,...(skippedFor?{skippedFor}:{}),...(archived?{archived}:{}),...(recoveredFrom!==undefined?{recoveredFrom}:{}),
      ...(plan?{plan:{timing:plan.timing,zone:plan.zone,goal:plan.goal,
        ...(plan.kind?{kind:plan.kind}:{}),...(plan.version?{version:plan.version}:{})}}:{}),
    }));
  return parsePortableSchedule({plan:portablePlan(row),sourceKind,history});
}

export function restorePortableSchedule(raw:PortableSchedule,now=Date.now()):MusicSchedule|undefined{
  const data=parsePortableSchedule(raw);
  if(!data||!validTime(now)||data.history.some(e=>e.checkedAt>now))return;
  const history:MusicScheduleEvent[]=data.history.filter(e=>e.checkedAt>=now-SCHEDULE_HISTORY_TTL)
    .map(e=>({...e,imported:true}));
  // Never calculate the next occurrence until a real review in the editor.
  return {...data.plan,id:'template-'+now+'-'+Math.random().toString(36).slice(2),rev:1,anchor:now,
    expires:now+SCHEDULE_HISTORY_TTL,nextAt:null,paused:true,runs:0,manualOffer:null,
    importedTemplate:data.sourceKind,history};
}

export function validImportedTemplate(row:MusicSchedule){
  if(!row.importedTemplate||!row.paused||row.runs!==0||row.nextAt!==null||row.manualOffer!==null||
    row.recording||row.playApproved!==undefined||row.source||row.receipt||row.reminderLanguage||row.readyAlertLanguage||row.runOutputs||
    row.job?.historyApproved!==undefined||!row.history?.every(e=>e.imported===true))return false;
  return validPlan(portablePlan(row),row.importedTemplate);
}

export function describePortableSchedule(value:PortableSchedule,vi:boolean):string{
  const {plan,history,sourceKind}=value;
  const t=(a:string,b:string)=>vi?a:b;
  const name=plan.job ? describeScheduleJob(plan.job,vi) :
    plan.goal==='five'?t('5 bài','5 tracks'):plan.goal+t(' phút',' min');
  const when=plan.timing==='interval'?t('Mỗi ','Every ')+plan.interval+t(' phút',' min'):
    [plan.timing==='once'?plan.date:plan.timing==='daily'?t('Hằng ngày','Daily'):t('Hằng tuần','Weekly'),plan.time].join(' ');
  const source=sourceKind==='playlist'?t('Chọn lại playlist','Reselect playlist'):
    sourceKind==='history'?t('Cần duyệt lại lịch sử nghe','Listening permission required'):
    sourceKind==='likes'?t('Chọn lại nguồn nhạc','Reselect music source'):t('Chỉ trên máy','Local only');
  return [name+' · '+when+' · '+plan.zone,plan.job?.instruction,
    t('Tạm dừng · ','Paused · ')+source+' · '+history.length+t(' mốc, không có kết quả',' stamps, no results')].filter(Boolean).join('\n');
}
