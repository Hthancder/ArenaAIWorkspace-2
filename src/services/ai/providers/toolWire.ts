import type { NormalizedGenerationRequest, NormalizedGenerationResponse } from '../contracts/types';
import { makeAiServiceError } from '../runtime/errors';

// Strict function calling requires every object property in required. These
// two tools have conditional semantics: an omitted optional string can be
// represented as null, but null never satisfies evidence required by an action.
const nullableFields: ReadonlyMap<string,readonly string[]> = new Map([
  ['dj-recall-personal-notes',['phrase','topic']],
  ['dj-suggest-memory',['category','horizon','subject','replaces','requestEvidence']],
]);
type Schema = Record<string,unknown>;
export function strictToolParameters(id:string, schema:Schema):Schema {
  const keys = nullableFields.get(id);
  if(!keys || !schema.properties || !Array.isArray(schema.required)) return schema;
  const properties={...schema.properties as Record<string,Schema>};
  const required=[...schema.required];
  for(const k of keys) {
    const p=properties[k];
    if(!p || required.includes(k) || p.type!=='string')continue;
    properties[k]={...p,type:['string','null'],...(Array.isArray(p.enum)?{enum:[...p.enum,null]}:{})};
    required.push(k);
  }
  return {...schema,properties,required};
}
export function localToolArguments(result:NormalizedGenerationResponse,request:NormalizedGenerationRequest):NormalizedGenerationResponse {
  if(result.status!=='tool_calls')return result;
  return {...result,calls:result.calls.map(call=>{
    if(!/^[A-Za-z0-9_.:-]{1,160}$/.test(call.callId))throw makeAiServiceError('invalid_response');
    const fields=nullableFields.get(call.toolId);
    if(!fields || !call.args || typeof call.args!=='object' || Array.isArray(call.args))return call;
    const schema=request.tools?.find(t=>t.id===call.toolId)?.inputSchema;
    if(!schema?.properties || !Array.isArray(schema.required))return call;
    const args={...call.args as Record<string,unknown>};
    for(const k of fields) {
      if(args[k]===null && !schema.required.includes(k) &&
         (schema.properties as Record<string,Schema>)[k]?.type==='string')delete args[k];
    }
    return {...call,args};
  })};
}

// Match SSE item deltas to the completed envelope; args.done is not permission
// to dispatch a tool. Some relays omit added/delta events altogether, so only
// compare fields we actually received. Do not infer an action from fragments.
export class ResponsesCallFrames {
  private readonly rows=new Set<{
    itemId?:string; index?:number; callId?:string; name?:string; args?:string; partial?:string;
  }>();
  note(event:string, frame:any) {
    const header=event==='response.output_item.added'||event==='response.output_item.done';
    const item=header?frame.item:frame;
    const itemId=header?item.id:item.item_id, index=frame.output_index;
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
    if(event==='response.function_call_arguments.delta') {
      if(typeof frame.delta!=='string'||row.args!==undefined)throw makeAiServiceError('invalid_response');
      row.partial=(row.partial??'')+frame.delta;
      if(row.partial.length>4096)throw makeAiServiceError('invalid_response');
    }else if(typeof item.arguments==='string'&&event!=='response.output_item.added'){
      if(row.args!==undefined&&!sameArguments(row.args,item.arguments))throw makeAiServiceError('invalid_response');
      row.args=item.arguments;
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
      if(consumed.has(pos)||item?.type!=='function_call'||(row.callId!=null&&row.callId!==item.call_id)||
          (row.itemId&&item.id&&row.itemId!==item.id)||(row.name&&row.name!==item.name)||
          (row.args!==undefined&&!sameArguments(row.args,item.arguments)) ||
          (row.partial && !sameArguments(row.partial,item.arguments)))throw makeAiServiceError('invalid_response');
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
