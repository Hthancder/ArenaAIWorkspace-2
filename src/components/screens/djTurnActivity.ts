// Narrow public status contract. Never stringify provider payloads, arguments or results.
export type DjTurnStep={readonly tool:string;readonly phase:'running'|'done'|'failed'|'blocked'|'unconfirmed';readonly outcome?:'empty'|'partial'|'unavailable'|'unaccepted';readonly count?:number;readonly ordinal:number};
// Queue membership is private. Only a live UI can read this tiny projection via the
// original host step object. Nothing from lookup (including counts) is serialized.
export type LiveQueueLookup={status:'unavailable'|'query_required'}|{status:'ok'|'empty'|'partial';count:number};
const liveQueueLookups=new WeakMap<DjTurnStep,LiveQueueLookup>();
export const liveQueueLookup=(step:DjTurnStep)=>liveQueueLookups.get(step);
function queueLookupSummary(value:unknown):LiveQueueLookup|undefined{
  if(!value||typeof value!=='object'||Array.isArray(value))return;
  const v=value as Record<string,unknown>, {status,matchCount,complete,matches,variableOrder}=v;
  if(status==='unavailable'||status==='query_required')return Object.keys(v).length===1?{status}:undefined;
  if((status!=='ok'&&status!=='empty'&&status!=='partial')||typeof variableOrder!=='boolean'||
    complete!==(status!=='partial')||typeof matchCount!=='number'||!Number.isSafeInteger(matchCount)||
    matchCount<0||matchCount>4096||!Array.isArray(matches)||matches.length!==Math.min(3,matchCount)||
    (status==='empty'&&matchCount!==0)||(status==='ok'&&matchCount===0))return;
  return {status,count:matchCount};
}
export interface DjTurnActivity {readonly total:number;readonly steps:readonly DjTurnStep[];}
export const newTurnActivity=():DjTurnActivity=>({total:0,steps:[]});
export function startTool(log:DjTurnActivity,tool:string):DjTurnActivity {
  const total=log.total+1;
  return {total,steps:[...log.steps,{tool,phase:'running' as const,ordinal:total}].slice(-12)};
}
export function finishTool(log:DjTurnActivity,tool:string,failed:boolean,result?:unknown):DjTurnActivity{
  const idx=log.steps.findIndex(s=>s.tool===tool&&s.phase==='running');
  if(idx<0){
    if(!failed)return log; // ignored: no evidence of dispatch
    const total=log.total+1; // genuine host pre-dispatch rejection, not an executed call
    return {total,steps:[...log.steps,{tool,phase:'blocked' as const,ordinal:total}].slice(-12)};
  }
  const value=result&&typeof result==='object'?result as Record<string,unknown>:{};
  const catalogue=tool==='dj-search-catalogue';
  const status=catalogue || tool==='dj-compare-recordings' && value.status==='unavailable' ? value.status : undefined;
  const outcome=status==='unavailable'||status==='partial'||status==='empty'?status:
    tool==='dj-propose-queue'&&value.accepted===false?'unaccepted':undefined;
  const prepared=tool==='dj-propose-queue' && value.accepted===true && typeof value.trackCount==='number' &&
    Number.isSafeInteger(value.trackCount) && value.trackCount>0 && value.trackCount<=50 ? value.trackCount:undefined;
  const count=failed?undefined:catalogue&&Array.isArray(value.tracks)&&(status==='ok'||status==='partial'||status==='empty')?value.tracks.length:prepared;
  const steps=log.steps.slice();
  steps[idx]={tool,ordinal:steps[idx].ordinal,phase:failed?'failed':'done',...(!failed&&outcome?{outcome}:{}),...(count!==undefined?{count}:{})};
  if(!failed&&tool==='dj-read-queue'){
    const safe=queueLookupSummary(value.lookup);
    if(safe)liveQueueLookups.set(steps[idx],safe);
  }
  return {...log,steps};
}
export function closeActivity(log:DjTurnActivity):DjTurnActivity {
  return {total:log.total,steps:log.steps.map(s=>s.phase==='running'?{...s,phase:'unconfirmed'}:s)};
}
