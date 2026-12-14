// Safe replay of the public part of a *completed* Chat turn. Never store a raw
// summary, tool arguments, recording IDs, or any tool data that can name a private source.
type Outcome='partial'|'empty'|'unavailable'|'unaccepted';
export interface SavedDjActivity {
  readonly total:number;
  readonly steps:readonly {tool:string;phase:'done'|'failed';ordinal:number;outcome?:Outcome;count?:number}[];
}
const publicTools=new Set(['dj-search-catalogue','dj-inspect-selection','dj-fit-selection','dj-compare-recordings','dj-propose-queue']);
const outcomes=new Set<unknown>(['partial','empty','unavailable','unaccepted']);
export function publicTurnReceipt(value:unknown):SavedDjActivity|undefined{
  if(!value||typeof value!=='object'||Array.isArray(value))return;
  const {total,steps}=value as {total?:unknown;steps?:unknown};
  if(!Array.isArray(steps)||!steps.length||steps.length>12||total!==steps.length)return;
  const result:SavedDjActivity['steps'][number][]=[];
  for(const [i,s] of steps.entries()){
    if(!s||typeof s!=='object'||!publicTools.has(s.tool)||!['done','failed'].includes(s.phase)||s.ordinal!==i+1)return;
    const publicCount=s.tool==='dj-search-catalogue'?s.count>=0&&s.count<=100:s.tool==='dj-propose-queue'&&s.outcome===undefined&&s.count>0&&s.count<=50;
    const count=publicCount&&s.phase==='done'&&Number.isSafeInteger(s.count)?s.count:undefined;
    result.push({tool:s.tool,phase:s.phase,ordinal:i+1,...(s.phase==='done'&&outcomes.has(s.outcome)?{outcome:s.outcome as Outcome}:{}),...(count!==undefined?{count}:{})});
  }
  return {total:result.length,steps:result};
}

/** An unconfirmed handoff can retain counts of verified public reads, not a playable
 * selection, the query, a task instruction, or a claim that the model answered. */
export function pendingSearchReceipt(value:unknown):SavedDjActivity|undefined {
  const log=publicTurnReceipt(value);
  return log?.steps.every(step=>step.tool==='dj-search-catalogue' && step.phase==='done' &&
    step.count!==undefined && step.outcome!=='unaccepted' && step.outcome!=='unavailable') ? log : undefined;
}
