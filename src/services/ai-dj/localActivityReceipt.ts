// Safe replay of the public part of a *completed* Chat turn. Never store a raw
// summary, tool arguments, recording IDs, or any tool data that can name a private source.
type Outcome='partial'|'empty'|'unavailable'|'unaccepted';
export interface SavedDjActivity {
  readonly total:number;
  readonly steps:readonly {tool:string;phase:'done'|'failed'|'blocked';ordinal:number;outcome?:Outcome;count?:number;sourceRetry?:true}[];
}
const publicTools=new Set(['dj-search-catalogue','dj-inspect-selection','dj-fit-selection','dj-compare-recordings','dj-propose-queue']);
const outcomes=new Set<unknown>(['partial','empty','unavailable','unaccepted']);
export function publicTurnReceipt(value:unknown):SavedDjActivity|undefined{
  if(!value||typeof value!=='object'||Array.isArray(value))return;
  const {total,steps}=value as {total?:unknown;steps?:unknown};
  if(!Array.isArray(steps)||!steps.length||steps.length>12||total!==steps.length)return;
  const result:SavedDjActivity['steps'][number][]=[];
  for(const [i,s] of steps.entries()){
    if(!s||typeof s!=='object'||!publicTools.has(s.tool)||!['done','failed','blocked'].includes(s.phase)||s.ordinal!==i+1)return;
    const publicCount=s.tool==='dj-search-catalogue'?s.count>=0&&s.count<=100:s.tool==='dj-propose-queue'&&s.outcome===undefined&&s.count>0&&s.count<=50;
    const count=publicCount&&s.phase==='done'&&Number.isSafeInteger(s.count)?s.count:undefined;
    result.push({tool:s.tool,phase:s.phase,ordinal:i+1,
      ...(s.tool==='dj-search-catalogue'&&s.sourceRetry===true&&s.phase!=='blocked'?{sourceRetry:true as const}:{}),
      ...(s.phase==='done'&&outcomes.has(s.outcome)?{outcome:s.outcome as Outcome}:{}),...(count!==undefined?{count}:{})});
  }
  return {total:result.length,steps:result};
}

/** An unconfirmed handoff can retain counts of verified public reads, not a playable
 * selection, the query, a task instruction, or a claim that the model answered. */
export function pendingSearchReceipt(value:unknown,reviewed=false):SavedDjActivity|undefined {
  const log=publicTurnReceipt(value);
  if(!log)return;
  const last=log.steps[log.steps.length-1];
  // A verified preview is not a write. Only preserve counts when EVERY
  // preceding step is a completed public lookup. No handles survive reload.
  if(reviewed&&last.tool==='dj-propose-queue'){
    if(last.phase!=='done'||!last.count||last.outcome!==undefined)return;
    let available=0;
    for(const step of log.steps.slice(0,-1)){
      if(step.tool!=='dj-search-catalogue'||step.phase!=='done'||step.count===undefined||
        step.outcome==='unaccepted'||step.outcome==='unavailable'||step.outcome==='empty'&&step.count>0)return;
      available+=step.count;
    }
    return available>=last.count?log:undefined;
  }
  if(!log.steps.every(s=>s.tool==='dj-search-catalogue'))return;
  // If a fresh search succeeded, an earlier unsuccessful attempt does not
  // invalidate its counts. Do not manufacture a receipt from an error alone.
  return last.phase==='done' && last.count!==undefined &&
    last.outcome!=='unaccepted' && last.outcome!=='unavailable' ? log : undefined;
}
