// npx tsx scripts/tests/dj-tools29.test.ts
// No provider credentials, HTTP service or playback. Every network operation is intercepted.
import assert from 'node:assert/strict';
import test from 'node:test';
import {aiDjAgentFeature,AI_DJ_AGENT_TOOLS as T} from '../../src/services/ai-dj/agent';
import {aiDjQueueGoal} from '../../src/services/ai-dj/queueGoal';
import {toolProgress,unresolvedReply,pendingReadCaption} from '../../src/components/screens/djActivityStatus';
import {startTool,finishTool,closeActivity,newTurnActivity} from '../../src/components/screens/djTurnActivity';
import {publicTurnReceipt,pendingSearchReceipt} from '../../src/services/ai-dj/localActivityReceipt';
import {createCustomOpenAiCompatibleAdapter} from '../../src/services/ai/providers/customOpenAiCompatible';

const sample=(n=3)=>({status:'ok',tracks:Array.from({length:n},(_,i)=>({id:'t'+(i+1)}))});
const ready={accepted:true,proposalId:'local',trackCount:3};
test('Rejected attempt remains inspectable; later verified results decide the summary, not unrelated successes',()=>{
  let t=newTurnActivity();
  t=finishTool(t,T.search,true);
  t=finishTool(startTool(t,T.search),T.search,false,sample());
  assert.equal(toolProgress(t).search,3);
  assert.equal(pendingReadCaption(t,true),'Đã tìm thấy 3 bài');
  assert.deepEqual(pendingSearchReceipt(t),t);
  assert.equal(toolProgress(t).unresolved,undefined);
  assert.equal(unresolvedReply(t,true),undefined);
  t=finishTool(startTool(t,T.propose),T.propose,false,{accepted:false});
  assert.equal(toolProgress(t).unresolved?.ordinal,3);
  t=finishTool(startTool(t,T.propose),T.propose,false,ready);
  assert.deepEqual([...toolProgress(publicTurnReceipt(t)!).repaired],[3,1]);
  assert.equal(toolProgress(t).draft,3);
  assert.equal(pendingSearchReceipt(t),undefined);
  t=finishTool(t,T.remember,true);
  t=finishTool(startTool(t,T.search),T.search,false,sample());
  assert.equal(toolProgress(t).unresolved?.ordinal,5);
  assert.equal(publicTurnReceipt(t),undefined);
  const last=finishTool(newTurnActivity(),T.remember,true);
  assert.match(unresolvedReply(last,true)!,/chưa lưu ghi chú/);
  assert.equal(toolProgress(closeActivity(startTool(t,T.queue))).unresolved?.phase,'unconfirmed');
});
test('An explicit read-only request is not a stalled playlist goal',()=>{
  for(const s of ['Tra danh mục: night jazz. Chỉ tra cứu thôi, không tạo danh sách.',
    'You can find songs, but without creating a playlist.','Tìm bài jazz, không cần lập playlist.'])
    assert.equal(aiDjQueueGoal(s),undefined,s);
  assert.equal(aiDjQueueGoal('Soạn 5 bài jazz.')?.target,5);
});
const request={message:'night jazz',history:[],context:{appLanguage:'vi' as const,sources:['itunes' as const],queueLength:0,allowSuggestion:true}};
const call=(id:string,name:string,args:unknown)=>({callId:id,toolId:name,args});
const batch=(...calls:ReturnType<typeof call>[])=>({status:'tool_calls',calls});
const reply={status:'completed',output:{reply:'Đây nhé.',searched:false,toolCallCount:0}};
const search=call('one',T.search,{queries:['night jazz']});
const offer=call('one',T.propose,{trackIds:['t1','t2','t3'],note:''});
async function roundTrip(script:unknown[],message=request.message){
  const wire:any[]=[],host:string[]=[],blocked:string[]=[];
  const clock=new AbortController();
  const output=await aiDjAgentFeature.run({...request,message},{
    requestId:'turn-id',signal:clock.signal,
    async generate(req:unknown){wire.push(structuredClone(req));return script.shift();},
    reportBlockedTool(id:string){blocked.push(id);},
    async executeTool(name:string){
      host.push(name);
      if(name===T.search)return sample();
      if(name===T.propose)return ready;
      if(name===T.remember)return {status:'handled_on_device'};
      throw new Error('unregistered action');
    }
  } as any);
  return {wire,host,blocked,output};
}
test('The same id in distinct batches is legal; exact retransmissions or reordered keys do not repeat a local proposal',async()=>{
  const {wire,host,blocked}=await roundTrip([batch(search),batch(offer),
    batch(call('new-id',T.propose,{note:'',trackIds:['t1','t2','t3']})),reply]);
  assert.deepEqual(host,[T.search,T.propose]);
  assert.deepEqual(blocked,[]);
  const results=wire.at(-1).messages.filter((m:any)=>m.role==='tool');
  assert.deepEqual(results.map((r:any)=>r.toolCallId),['one','one','new-id']);
  assert.equal(results[1].content,results[2].content);
  assert.equal(wire.at(-1).tools,undefined);
  // A new request must have its own receipts.
  assert.deepEqual((await roundTrip([batch(search),batch(offer),reply])).host,[T.search,T.propose]);
});
test('An explicit goal can still propose a draft after a repeated search',async()=>{
  const {host,wire,output}=await roundTrip([batch(search),batch(search),batch(offer),reply],'Soạn 3 bài night jazz.');
  assert.ok(wire[2].tools.includes(T.propose));
  assert.deepEqual(host,[T.search,T.propose]);
  assert.equal(output.goalStatus,'ready');
  assert.equal(output.goalCount,3);
});
test('A duplicate model memory request gets one neutral local receipt per id, never two host writes',async()=>{
  const op={action:'offer',quote:'night jazz',continueTask:true};
  const {host,wire}=await roundTrip([batch(call('left',T.remember,op),call('right',T.remember,op)),reply]);
  assert.deepEqual(host,[T.remember]);
  const results=wire.at(-1).messages.filter((m:any)=>m.role==='tool');
  assert.deepEqual(results.map((r:any)=>r.toolCallId),['left','right']);
  assert.equal(results[0].content,results[1].content);
  assert.equal(JSON.parse(results[0].content).result.status,'handled_on_device');
});

const frame=(v:unknown)=>'data: '+JSON.stringify(v)+'\n\n';
const terminal=frame({choices:[{index:0,delta:{},finish_reason:'tool_calls'}]});
const end='data: [DONE]\n\n';
const stream=(seq:number,index:number,id:string,name:string,part:string)=>frame({
  sequence_number:seq,choices:[{index:0,delta:{tool_calls:[{index,id,type:'function',function:{name,arguments:part}}]}}]});
async function simulate(apiFormat:'responses'|'chat_completions',body:string,hold=false,compact=false){
  const modelId='test',config={apiFormat,label:'test',modelMode:'manual' as const,modelId,models:[{id:modelId,label:modelId}],baseUrl:'https://fixture.invalid/v1',allowInsecureHttp:false,customHeaderNames:[],...(compact?{compactTools:true as const}:{})};
  let posts=0,cancelled=0;let outgoing:any;
  const adapter=createCustomOpenAiCompatibleAdapter({load:async()=>config},{getApiKey:async()=>undefined},
    (async(_url:unknown,init:any)=>{
      outgoing=JSON.parse(init.body);++posts;
      const data=hold?new ReadableStream<Uint8Array>({start(c){c.enqueue(new TextEncoder().encode(body));},cancel(){++cancelled;}}):body;
      return new Response(data,{headers:{'Content-Type':'text/event-stream'}});
    }) as typeof fetch);
  const result=await adapter.generate({messages:[{role:'user',content:'jazz'}],schemaId:'ai-dj-agent-output',schemaVersion:1,
    dataCategories:['prompt'],responseSchema:{type:'object'},maxOutputBytes:4000} as any,
    {requestId:'same',attempt:1,deadlineAt:performance.now()+5000,signal:new AbortController().signal,onStreamEvent:()=>{}} as any);
  assert.equal(posts,1);if(hold)assert.equal(cancelled,1);return {result,outgoing};
}
test('Interleaved SSE with repeated headers, sequence re-delivery, and a socket kept open after DONE',async()=>{
  const second=stream(1,1,'b',T.search,'{"queries":[');
  const first=stream(2,0,'a',T.nowPlaying,'{}');
  const {result}=await simulate('chat_completions',second+first+second+stream(3,1,'b',T.search,'"blues"]}')+terminal+end,true);
  assert.deepEqual(result,batch(call('a',T.nowPlaying,{}),call('b',T.search,{queries:['blues']})));
  const sentence=(n:number)=>frame({sequence_number:n,choices:[{delta:{content:'ha'}}]});
  const text=await simulate('chat_completions',sentence(1)+sentence(2)+frame({choices:[{delta:{},finish_reason:'stop'}]})+end);
  assert.equal((text.result as any).output.reply,'haha');
});
test('Missing/ambiguous indexes, conflicted packets, duplicate ids and nonterminals never authorize calls',async()=>{
  const a=stream(1,0,'same',T.search,'{"queries":');
  for(const raw of [
    a+stream(2,0,'changed',T.search,'["ok"]}'),
    a+stream(1,0,'same',T.search,'["ok"]}'),
    stream(2,0,'x',T.search,'{}')+stream(3,1,'x',T.nowPlaying,'{}'),
    stream(1,-1,'x',T.search,'{}'),stream(1,1,'x',T.search,'{}'),
    stream(1,0,'invalid id',T.search,'{}')])
    await assert.rejects(simulate('chat_completions',raw+terminal+end),{code:'invalid_response'});
  await assert.rejects(simulate('chat_completions',stream(1,0,'x',T.nowPlaying,'{}')+end),{code:'incomplete_response'});
});
test('Responses verifies terminal identity and arguments. Item completion alone is insufficient.',async()=>{
  const command={type:'function_call',id:'fc_1',name:T.search,call_id:'c',arguments:'{"queries":["blues"]}'};
  const delta=frame({type:'response.function_call_arguments.delta',sequence_number:3,item_id:'fc_1',output_index:0,delta:command.arguments});
  const args=frame({type:'response.function_call_arguments.done',sequence_number:4,item_id:'fc_1',output_index:0,arguments:command.arguments});
  const finish=(v:unknown)=>frame({type:'response.completed',response:{status:'completed',output:[v]}});
  const events=frame({type:'response.output_item.added',sequence_number:1,output_index:0,item:{...command,arguments:''}})+delta+delta+args;
  assert.deepEqual((await simulate('responses',events+finish(command),true)).result,batch(call('c',T.search,{queries:['blues']})));
  for(const modified of [{call_id:'other'},{name:T.remember},{id:'fc_other'},{arguments:'{}'}])
    await assert.rejects(simulate('responses',events+finish({...command,...modified})),{code:'invalid_response'});
  await assert.rejects(simulate('responses',events+end),{code:'incomplete_response'});
});
test('A compact gateway must stay compact on the forced final prose-only request',async()=>{
  const chat=await simulate('chat_completions',frame({choices:[{delta:{content:'Chào'},finish_reason:'stop'}]})+end,false,true);
  assert.equal(chat.outgoing.response_format,undefined);
  const resp=await simulate('responses',frame({type:'response.completed',response:{status:'completed',output_text:'Chào'}}),false,true);
  assert.equal(resp.outgoing.text,undefined);
});
