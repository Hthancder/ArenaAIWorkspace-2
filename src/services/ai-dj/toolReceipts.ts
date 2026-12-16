import type { NormalizedToolCall } from '../ai/contracts/types';

// Scoped to a single live DJ turn, never an account, conversation or reload.
// A relay may reuse an id on the next round. Identity includes the command
// AND the validated input; rejected calls never acquire a success receipt.
function stable(v:unknown):unknown {
  if(Array.isArray(v))return v.map(stable);
  if(v&&typeof v==='object')return Object.fromEntries(
    Object.keys(v).sort().map(k=>[k,stable((v as Record<string,unknown>)[k])]));
  return v;
}
const repeatSensitive=new Set([
  'dj-search-catalogue','dj-suggest-memory','dj-recall-personal-notes',
  'dj-propose-queue','dj-recall-listening-day',
]);
function signature(call:NormalizedToolCall){
  return JSON.stringify([call.toolId,repeatSensitive.has(call.toolId)?'':call.callId,stable(call.args)]);
}

export class ToolReceipts {
  private readonly log=new Map<string,{args:string;content:string}>();
  read(call:NormalizedToolCall){return this.log.get(signature(call));}
  record(call:NormalizedToolCall,args:string,content:string){
    // Only cache the exact validated projection already in this turn's
    // messages. Web evidence and failed/unaccepted proposals are not reusable.
    if(call.toolId==='dj-web-search'||call.toolId==='dj-web-read')return;
    this.log.set(signature(call),{args,content});
  }
}
