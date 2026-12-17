import type { NormalizedGenerationRequest, NormalizedGenerationResponse } from '../contracts/types';
import { makeAiServiceError } from '../runtime/errors';

import {optionalType,type Schema} from '../contracts/strictTool';
export {strictToolParameters} from '../contracts/strictTool';
export function localToolArguments(result:NormalizedGenerationResponse,request:NormalizedGenerationRequest):NormalizedGenerationResponse {
  if(result.status!=='tool_calls')return result;
  return {...result,calls:result.calls.map(call=>{
    if(!/^[A-Za-z0-9_.:-]{1,160}$/.test(call.callId))throw makeAiServiceError('invalid_response');
    if(!call.toolId.startsWith('dj-') || !call.args || typeof call.args!=='object' || Array.isArray(call.args))return call;
    const schema=request.tools?.find(t=>t.id===call.toolId)?.inputSchema;
    if(!schema?.properties || !Array.isArray(schema.required))return call;
    const args={...call.args as Record<string,unknown>};
    for(const k of Object.keys(schema.properties)) {
      if(args[k]===null && !schema.required.includes(k) &&
         optionalType((schema.properties as Record<string,Schema>)[k]?.type))delete args[k];
    }
    return {...call,args};
  })};
}

// A clipped history or a mismatched tool result must not leave the device.
// Some relays reuse IDs in later batches, so track only unanswered calls.
export function assertToolPairs(messages:NormalizedGenerationRequest['messages']) {
  const pending=new Map<string,string>();
  for (const m of messages) {
    if (m.role==='tool') {
      const id=m.toolCallId;
      if (!id || !pending.has(id) || m.toolCalls?.length || (m.name!=null && pending.get(id)!==m.name))
        throw makeAiServiceError('invalid_output');
      pending.delete(id);
      continue;
    }
    if (pending.size || m.toolCallId!=null) throw makeAiServiceError('invalid_output');
    for (const call of m.toolCalls??[]) {
      if (m.role!=='assistant' || !call.callId || !call.toolId || pending.has(call.callId))
        throw makeAiServiceError('invalid_output');
      pending.set(call.callId,call.toolId);
    }
  }
  if (pending.size) throw makeAiServiceError('invalid_output');
}

// JSON object snapshots also occur on compatible relays. Compare them with
// the terminal arguments by value; never interpret a string as an action here.
function frameArguments(value:unknown) {
  const text=typeof value==='string' ? value :
    value && typeof value==='object' && !Array.isArray(value) ? JSON.stringify(value) : undefined;
  if (text==null || text.length>4096) throw makeAiServiceError('invalid_response');
  return text;
}

// Match SSE item deltas to the completed envelope; args.done is not permission
// to dispatch a tool. Some relays omit added/delta events altogether, so only
// compare fields we actually received. Do not infer an action from fragments.
export class ResponsesCallFrames {
  private readonly rows=new Set<{
    itemId?:string; index?:number; callId?:string; name?:string; args?:string; initial?:string; partial?:string;
  }>();
  note(event:string, frame:any) {
    const header=event==='response.output_item.added'||event==='response.output_item.done';
    const item=header?frame.item:frame;
    const itemId=header?item.id:item.item_id, index=frame.output_index;
    if (header && item.status!=null && item.status!=='completed' &&
        !(event==='response.output_item.added' && item.status==='in_progress')) throw makeAiServiceError('invalid_response');
    if((itemId!=null && (typeof itemId!=='string'||!itemId||itemId.length>200)) ||
      (index!=null && (!Number.isSafeInteger(index)||index<0)))throw makeAiServiceError('invalid_response');
    const known=[...this.rows].filter(r=>itemId!=null && r.itemId===itemId || index!=null&&r.index===index);
    if(known.length>1)throw makeAiServiceError('invalid_response');
    const row=known[0]??{};
    if(!known.length&&this.rows.size>=32)throw makeAiServiceError('invalid_response');
    if(row.index!=null && index!=null && row.index!==index ||
       row.itemId && itemId && row.itemId!==itemId ||
       row.callId && item.call_id && row.callId!==item.call_id ||
       row.name && item.name && row.name!==item.name)throw makeAiServiceError('invalid_response');
    row.itemId??=itemId;row.index??=index;row.callId??=item.call_id;row.name??=item.name;
    if (event==='response.output_item.added' && item.arguments!=null) {
      // Usually empty; relays may deliver the prefix here or mirror a full
      // snapshot. Never silently discard a different initial argument set.
      const prefix=frameArguments(item.arguments);
      if (row.initial!==undefined && row.initial!==prefix) throw makeAiServiceError('invalid_response');
      row.initial=prefix;
    } else if(event==='response.function_call_arguments.delta') {
      if(typeof frame.delta!=='string'||row.args!==undefined)throw makeAiServiceError('invalid_response');
      row.partial=(row.partial??'')+frame.delta;
      if(row.partial.length>4096)throw makeAiServiceError('invalid_response');
    }else if(item.arguments!==undefined && event!=='response.output_item.added'){
      const snapshot=frameArguments(item.arguments);
      if(row.args!==undefined&&!sameArguments(row.args,snapshot))throw makeAiServiceError('invalid_response');
      row.args=snapshot;
    }
    this.rows.add(row);
    return {index:row.index??[...this.rows].indexOf(row),first:!known.length};
  }
  get size(){return this.rows.size;}
  verify(output:unknown){
    if(!this.rows.size)return;
    if(!Array.isArray(output))throw makeAiServiceError('invalid_response');
    const consumed=new Set<number>();
    for(const row of this.rows){
      const pos=row.index??output.findIndex(item=>item?.type==='function_call'&&
        ((row.itemId&&item.id===row.itemId)||(row.callId&&item.call_id===row.callId)));
      const item=output[pos];
      const fragments=(row.initial??'')+(row.partial??'');
      const mirrored=row.initial && row.partial && sameArguments(row.initial,item?.arguments) && sameArguments(row.partial,item?.arguments);
      if(consumed.has(pos)||item?.type!=='function_call'||(row.callId!=null&&row.callId!==item.call_id)||
          (row.itemId&&item.id&&row.itemId!==item.id)||(row.name&&row.name!==item.name)||
          (row.args!==undefined&&!sameArguments(row.args,item.arguments)) ||
          (fragments && !mirrored && !sameArguments(fragments,item.arguments)))throw makeAiServiceError('invalid_response');
      consumed.add(pos);
    }
  }
}
function sameArguments(a:string,b:unknown){
  if(a===b)return true;
  // Complete frames can differ in whitespace or key order. Never repair JSON.
  const stable=(v:unknown,depth=0):unknown=>{
    if(depth>16)throw makeAiServiceError('invalid_response');
    if(Array.isArray(v))return v.map(x=>stable(x,depth+1));
    if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).sort(([x],[y])=>x<y?-1:x>y?1:0).map(([key,x])=>[key,stable(x,depth+1)]));
    return v;
  };
  try{return JSON.stringify(stable(JSON.parse(a)))===JSON.stringify(stable(typeof b==='string'?JSON.parse(b):b));}catch{return false;}
}

// Only official item references are forwarded, never hidden reasoning,
// encrypted payloads or summaries. Each live signal belongs to one app turn.
// A provider can never ask the app to persist, log or execute an item.
type Run = {id:string;model:string;batches:{calls:string;ids:string[]}[]};
export class ResponseReferences {
  private readonly runs=new WeakMap<AbortSignal,Run>();
  get(signal:AbortSignal|undefined,id:string,model:string,request:NormalizedGenerationRequest) {
    if(!signal||signal.aborted||request.schemaId!=='ai-dj-agent-output'||request.dataCategories?.includes('web_result'))return;
    let run=this.runs.get(signal);
    if(!run||run.id!==id||run.model!==model){
      run={id,model,batches:[]};
      this.runs.set(signal,run);
      signal.addEventListener('abort',()=>this.runs.delete(signal),{once:true});
    }
    const replayed=request.messages.filter(m=>m.role==='assistant'&&m.toolCalls?.length);
    if(replayed.length!==run.batches.length || replayed.some((m,i)=>JSON.stringify(m.toolCalls?.map(c=>[c.callId,c.toolId,c.arguments]))!==run!.batches[i].calls))return;
    const prefix=new Map(replayed.map((m,i)=>[m,run!.batches[i].ids.map(item=>({type:'item_reference',id:item}))]));
    return {
      prefix,
      capture(output:unknown,result:NormalizedGenerationResponse){
        if(result.status!=='tool_calls'||signal.aborted||run!.batches.length>=32)return;
        const ids:string[]=[];
        if(Array.isArray(output))for(const item of output){
          if(item?.type==='reasoning'&&typeof item.id==='string'&&/^rs_[A-Za-z0-9_-]{1,160}$/.test(item.id)&&
            !ids.includes(item.id)&&ids.length<8)ids.push(item.id);
        }
        run!.batches.push({calls:JSON.stringify(result.calls.map(c=>[c.callId,c.toolId,JSON.stringify(c.args??{})])),ids});
      },
    };
  }
}
