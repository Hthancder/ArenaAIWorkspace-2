// Narrow public status contract. Never stringify provider payloads, arguments or results.
import {djWebHref,djWebReason,djWebSources,type DjWebReason,type DjWebSource} from '../../services/ai-dj/djWebSources';
import {fitStepText,fitResults} from '../../services/ai-dj/fitSelection';
export type DjTurnStep={readonly tool:string;readonly phase:'running'|'done'|'failed'|'blocked'|'unconfirmed';readonly outcome?:'empty'|'partial'|'unavailable'|'unaccepted';readonly count?:number;readonly ordinal:number;readonly sourceRetry?:true};
// Queue membership is private. Only a live UI can read this tiny projection via the
// original host step object. Nothing from lookup (including counts) is serialized.
export type LiveQueueLookup={status:'unavailable'|'query_required'|'cursor_required'|'scope_limit'}|{status:'ok'|'empty'|'partial';count:number};
const liveQueueLookups=new WeakMap<DjTurnStep,LiveQueueLookup>();
export const liveQueueLookup=(step:DjTurnStep)=>liveQueueLookups.get(step);
// A live trace may identify the kind of evidence used, not the lyric or track
// metadata. Never serialize even counts from a private listening window.
type MusicStep={kind:'window';observed?:{days:number;returned:number};order:'recent'|'frequent'|'duration';seconds?:number;period?:{start:string;end:string};plays:number;recordings:number;partial:boolean}|
  {kind:'recording';source:'listening'|'liked'|'playlist';lyrics:'private'|'excerpt'|'missing'|'unused'}|
  {kind:'saved';count:number;partial?:boolean;reason?:'name_required'|'ambiguous'|'not_found'|'unavailable'};
const scheduleDrafts=new WeakSet<DjTurnStep>();
export const scheduleDrafted=(step:DjTurnStep)=>scheduleDrafts.has(step);
// Only the on-screen summary survives this call; never retain handles, album
// names or pin identities as tool-log fields.
const fitSteps=new WeakMap<DjTurnStep,{vi:string;en:string}>();
export const fitStep=(step:DjTurnStep,vi:boolean)=>fitSteps.get(step)?.[vi?'vi':'en'];
const musicSteps=new WeakMap<DjTurnStep,MusicStep>();
export const musicStep=(step:DjTurnStep)=>musicSteps.get(step);
function captureMusicStep(step:DjTurnStep,v:Record<string,unknown>){
  const count=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
  if(step.tool==='dj-listening-patterns'&&(v.order==='recent'||v.order==='frequent'||v.order==='duration')&&
    count(v.plays,2000)&&count(v.recordings,v.plays)&&['ok','empty','partial'].includes(String(v.status))){
    const day=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x);
    const days=v.activeDays,total=v.plays;
    const observed=count(days,Math.min(v.plays,90))&&days&&Array.isArray(v.songs)&&
      v.songs.length===Math.min(v.recordings,8)&&v.songs.every(s=>s&&count(s.daysSeen,days)&&count(s.plays,total)&&s.daysSeen<=s.plays)?
      {days,returned:v.songs.filter(s=>s.daysSeen>1).length}:undefined;
    musicSteps.set(step,{kind:'window',...(observed?{observed}:{}),order:v.order,plays:v.plays,recordings:v.recordings,partial:v.status==='partial',
      ...(v.order==='duration'&&day(v.start)&&day(v.end)&&v.start<=v.end?{period:{start:v.start,end:v.end}}:{}),
      ...(v.order==='duration'&&count(v.listenedSeconds,2000*86400)?{seconds:v.listenedSeconds}:{})});
  }else if(step.tool==='dj-song-details'&&v.status==='ok'&&(v.origin==='listening'||v.origin==='liked'||v.origin==='playlist')){
    const l=v.lyrics as {status?:unknown;excerpt?:unknown}|undefined;
    musicSteps.set(step,{kind:'recording',source:v.origin,lyrics:!l?'unused':l.status==='private'?'private':
      l.status==='saved'&&typeof l.excerpt==='string'?'excerpt':'missing'});
  }else if(step.tool==='dj-find-saved-tracks'&&Array.isArray(v.tracks)&&v.tracks.length<=12){
    const status=v.status;
    musicSteps.set(step,{kind:'saved',count:v.tracks.length,...(status==='partial'?{partial:true}:{}),
      ...(status==='ambiguous'||status==='name_required'||status==='not_found'||status==='unavailable'?{reason:status}:{})});
  }else if(step.tool==='dj-propose-schedule'&&v.status==='handled_on_device'){
    scheduleDrafts.add(step);
  }
}
// Web citations are view-only handles. A transcript, a provider, or a JSON
// round trip cannot make a URL clickable. Revocation also expires an open row.
const webDetails=new WeakMap<DjTurnStep,{sources:readonly DjWebSource[];reason?:DjWebReason}>();
export const webTool=(id:string)=>id==='dj-web-search'||id==='dj-web-read';
export const stepSources=(step:DjTurnStep)=>webDetails.get(step)?.sources.filter(source=>!!djWebHref(source))??[];
export const stepWebReason=(step:DjTurnStep,vi:boolean)=>djWebReason(webDetails.get(step),vi);
function queueLookupSummary(value:unknown):LiveQueueLookup|undefined{
  if(!value||typeof value!=='object'||Array.isArray(value))return;
  const v=value as Record<string,unknown>, {status,matchCount,complete,matches,variableOrder}=v;
  if(status==='unavailable'||status==='query_required'||status==='cursor_required'||status==='scope_limit')
    return Object.keys(v).length===1?{status}:undefined;
  const page=typeof v.afterPosition==='number'&&Number.isSafeInteger(v.afterPosition)&&v.afterPosition>0&&v.afterPosition<4096;
  if((status!=='ok'&&status!=='empty'&&status!=='partial')||typeof variableOrder!=='boolean'||
    complete!==(status!=='partial')||typeof matchCount!=='number'||!Number.isSafeInteger(matchCount)||
    matchCount<0||matchCount>4096||!Array.isArray(matches)||matches.length>Math.min(3,matchCount)||
    (matches.length<Math.min(3,matchCount)&&(!matches.length||!page&&v.limited!==true))||
    (status==='empty'&&matchCount!==0)||(status==='ok'&&matchCount===0))return;
  return {status,count:matchCount};
}
export interface DjTurnActivity {readonly total:number;readonly steps:readonly DjTurnStep[];}
export const newTurnActivity=():DjTurnActivity=>({total:0,steps:[]});
export function startTool(log:DjTurnActivity,tool:string):DjTurnActivity {
  const total=log.total+1;
  return {total,steps:[...log.steps,{tool,phase:'running' as const,ordinal:total}].slice(-12)};
}
export function finishTool(log:DjTurnActivity,tool:string,failed:boolean,result?:unknown,sourceRetry=false):DjTurnActivity{
  const idx=log.steps.findIndex(s=>s.tool===tool&&s.phase==='running');
  if(idx<0){
    if(!failed)return log; // ignored: no evidence of dispatch
    const total=log.total+1; // genuine host pre-dispatch rejection, not an executed call
    return {total,steps:[...log.steps,{tool,phase:'blocked' as const,ordinal:total}].slice(-12)};
  }
  const value=result&&typeof result==='object'?result as Record<string,unknown>:{};
  const catalogue=tool==='dj-search-catalogue';
  const unavailable=value.status==='unavailable' ||
    tool==='dj-read-queue' && queueLookupSummary(value.lookup)?.status==='unavailable';
  const status=unavailable?'unavailable':catalogue?value.status:undefined;
  const fit=tool==='dj-fit-selection'?fitResults.parse(value):undefined;
  // A checked but empty combination is a discovery, not a failed write.
  const outcome=fit?.ok&&(fit.value.status==='no_fit'||fit.value.status==='metadata')?'empty':
    fit&&(!fit.ok||fit.value.status!=='matched')?'unaccepted':status==='unavailable'||status==='partial'||status==='empty'?status:
    tool==='dj-propose-queue'&&value.accepted===false?'unaccepted':undefined;
  const prepared=tool==='dj-propose-queue' && value.accepted===true && typeof value.trackCount==='number' &&
    Number.isSafeInteger(value.trackCount) && value.trackCount>0 && value.trackCount<=50 ? value.trackCount:undefined;
  const count=failed?undefined:catalogue&&Array.isArray(value.tracks)&&(status==='ok'||status==='partial'||status==='empty')?value.tracks.length:prepared;
  const steps=log.steps.slice();
  steps[idx]={tool,ordinal:steps[idx].ordinal,phase:failed?'failed':'done',
    ...(catalogue&&sourceRetry?{sourceRetry:true as const}:{}),...(!failed&&outcome?{outcome}:{}),...(count!==undefined?{count}:{})};
  if(!failed&&fit?.ok)fitSteps.set(steps[idx],{vi:fitStepText(fit.value,true),en:fitStepText(fit.value,false)});
  if(!failed)captureMusicStep(steps[idx],value);
  if(!failed&&tool==='dj-read-queue'){
    const safe=queueLookupSummary(value.lookup);
    if(safe)liveQueueLookups.set(steps[idx],safe);
  }
  if(!failed&&webTool(tool)){
    const sources=djWebSources(value);
    const reason=djWebReason(value,true)?value.reason as DjWebReason:undefined;
    steps[idx]={...steps[idx],...(sources.length?{count:sources.length}:{
      outcome:value.status==='empty'?'empty':'unavailable',
    })};
    webDetails.set(steps[idx],{sources,reason});
  }
  return {...log,steps};
}
export function closeActivity(log:DjTurnActivity):DjTurnActivity {
  return {total:log.total,steps:log.steps.map(s=>s.phase==='running'?{...s,phase:'unconfirmed'}:s)};
}
