// Synthetic wire, real app adapter. Never contact a provider.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createCustomOpenAiCompatibleAdapter}=require('../../src/services/ai/providers/customOpenAiCompatible');

const CC='chat_completions', RESP='responses', OPENAI='https://api.openai.com/v1';
const tool={id:'dj-search-catalogue',description:'Find a recording',inputSchema:{
  type:'object',properties:{queries:{type:'array',items:{type:'string'}},limit:{type:'integer',minimum:1}},
  required:['queries'],additionalProperties:false}};
const request={schemaId:'ai-dj-agent-output',schemaVersion:1,messages:[{role:'user',content:'jazz'}],
  tools:[tool],toolChoice:'auto',responseSchema:{type:'object'},dataCategories:['prompt'],maxOutputBytes:8000};
const fixture={type:'function_call',id:'fc_1',call_id:'call_1',name:tool.id,arguments:'{"queries":["Huế"]}'};
const result={status:'tool_calls',calls:[{callId:fixture.call_id,toolId:tool.id,args:{queries:['Huế']}}]};
const frame=x=>'data: '+JSON.stringify(x)+'\n\n';
const done='data: [DONE]\n\n';
const chunk=(id,delta,finish_reason=null)=>frame({id,choices:[{index:0,delta,finish_reason}]});
const args=(text,head=false)=>({tool_calls:[{index:0,...(head?{type:'function',id:fixture.call_id}:{}),
  function:{...(head?{name:tool.id}:{}),arguments:text}}]});
const chat=chunk('chat-a',args(fixture.arguments,true))+chunk('chat-a',{},'tool_calls');
const completed=(items=[fixture],extra={})=>frame({type:'response.completed',response:{id:'resp_a',status:'completed',output:items,...extra}});
const added=(argumentsText='',extra={})=>frame({type:'response.output_item.added',output_index:0,item:{...fixture,arguments:argumentsText},...extra});
const part=(delta,extra={})=>frame({type:'response.function_call_arguments.delta',output_index:0,item_id:fixture.id,delta,...extra});
async function send(apiFormat,payload,extra={},req=request){
  let packet,cancelled=0;
  const {hold,...config}=extra;
  const adapter=createCustomOpenAiCompatibleAdapter({load:async()=>({baseUrl:'https://example.invalid/v1',apiFormat,
    label:'test',models:[{id:'fixture'}],modelId:'fixture',modelMode:'manual',customHeaderNames:[],...config})},
    {getApiKey:async()=>undefined},async(_url,init)=>{
      packet=JSON.parse(init.body);
      if (typeof payload!=='string')return Response.json(payload);
      const stream=new ReadableStream({
        start(c){
          // Chunks may split a Vietnamese grapheme, field name or event delimiter.
          const bytes=new TextEncoder().encode(payload);
          for(let i=0;i<bytes.length;i+=hold?bytes.length:13)c.enqueue(bytes.slice(i,i+(hold?bytes.length:13)));
          if(!hold)c.close();
          else setTimeout(()=>{if(!cancelled)c.error(Error('late reset'));},100);
        },cancel(){cancelled++;}
      });
      return new Response(stream,{headers:{'content-type':'text/event-stream'}});
    });
  const reply=await adapter.generate(req,{signal:new AbortController().signal,requestId:'r',attempt:1,
    deadlineAt:performance.now()+2000,onStreamEvent:()=>{},beforeTransfer:async()=>{}});
  return {reply,packet,cancelled};
}

test('CC: reject mixed completions before dispatch, including a different final ID',async()=>{
  const first=chunk('chat-a',args('{"queries":[',true)), last=chunk('chat-b',args('"Huế"]}'));
  for(const raw of [first+last+chunk('chat-a',{},'tool_calls'),
    chunk('chat-a',args(fixture.arguments,true))+chunk('chat-b',{},'tool_calls'),
    chat+chunk('chat-a',{refusal:'refused'},'content_filter')])
    await assert.rejects(send(CC,raw+done),{code:'invalid_response'});
  const usage=frame({id:'chat-a',usage:{completion_tokens:12},choices:[]});
  assert.deepEqual((await send(CC,chat+usage+done)).reply,result);
  assert.deepEqual((await send(CC,first+chunk(undefined,args('"Huế"]}'),'tool_calls')+done)).reply,result);
});

test('Responses: argument prefixes and complete snapshots agree or fail closed',async()=>{
  assert.deepEqual((await send(RESP,added('{"queries":')+part('["Huế"]}')+completed())).reply,result);
  assert.deepEqual((await send(RESP,added(fixture.arguments)+completed())).reply,result);
  assert.deepEqual((await send(RESP,completed())).reply,result);
  for(const raw of [added('{"queries":["Hue"]}')+completed(),
    added('',{response_id:'resp_wrong'})+completed(),
    frame({type:'response.in_progress',response:{id:'resp_wrong'}})+completed(),
    part(fixture.arguments,{response_id:'resp_wrong'})+completed(),
    completed([fixture,{...fixture,call_id:'call_2'}])])
    await assert.rejects(send(RESP,raw),{code:'invalid_response'});
});

test('Responses: no dispatch when terminal metadata contradicts completed status',async()=>{
  for(const detail of [{reason:'content_filter'},{reason:'unknown'}]){
    const raw={status:'completed',incomplete_details:detail,output:[fixture]};
    for(const payload of [raw,completed(raw.output,raw)])assert.notEqual((await send(RESP,payload)).reply.status,'tool_calls');
  }
});

test('A complete wire boundary plus a trailing partial heartbeat does not stall until timeout',async()=>{
  for(const [api,wire] of [[CC,chat+done],[RESP,completed()]]){
    const {reply,cancelled}=await send(api,wire+':ping',{hold:true});
    assert.deepEqual(reply,result);
    assert.equal(cancelled,1);
  }
});

test('Official Responses explicitly opts out of normalization in compact mode; gateways remain compact',async()=>{
  for(const baseUrl of [OPENAI,'https://relay.invalid/v1']){
    const {packet}=await send(RESP,completed(),{compactTools:true,baseUrl});
    assert.equal(packet.tools[0].strict,baseUrl===OPENAI?false:undefined);
    assert.deepEqual(packet.tools[0].parameters.required,['queries']);
    const req={...request,messages:[...request.messages,{role:'assistant',content:'',toolCalls:[
      {toolId:tool.id,callId:fixture.call_id,arguments:fixture.arguments}]},
      {role:'tool',toolCallId:fixture.call_id,name:tool.id,content:'{"tracks":[]}'}]};
    const answer=await send(CC,chat+done,{baseUrl},req);
    const message=answer.packet.messages.at(-1);
    assert.equal(message.name,baseUrl===OPENAI?undefined:tool.id);
    assert.equal(message.tool_call_id,fixture.call_id);
  }
});

test('Responses: complete object arguments on compatible relays cannot evade frame checks',async()=>{
  const obj={queries:['Huế']};
  const item=(args,status='completed')=>frame({type:'response.output_item.done',output_index:0,item:{...fixture,status,arguments:args}});
  const final=completed([{...fixture,arguments:obj}]);
  assert.deepEqual((await send(RESP,added(obj)+item(obj)+final)).reply,result);
  for(const prefix of [item({queries:['different']}),item(obj,'incomplete'),
      frame({type:'response.function_call_arguments.done',item_id:'fc_1',output_index:0,arguments:{queries:['different']}})])
    await assert.rejects(send(RESP,prefix+final),{code:'invalid_response'});
});

test('CC rejects simultaneous legacy and current call envelopes, never guessing the intended action',async()=>{
  const fn={name:tool.id,arguments:fixture.arguments};
  const message={role:'assistant',tool_calls:[{id:fixture.call_id,type:'function',function:fn}],function_call:fn};
  await assert.rejects(send(CC,{choices:[{finish_reason:'tool_calls',message}]}),{code:'invalid_response'});
});

test('Both APIs: a result answers one current call; missing, duplicate, or mislabelled results never leave the device',async()=>{
  const batch={role:'assistant',content:'',toolCalls:[{toolId:tool.id,callId:'a',arguments:'{}'}]};
  const output={role:'tool',name:tool.id,toolCallId:'a',content:'{}'};
  for(const apiFormat of [CC,RESP]){
    let posts=0;
    const adapter=createCustomOpenAiCompatibleAdapter({load:async()=>({baseUrl:'https://example.invalid/v1',apiFormat,
      models:[{id:'fixture'}],modelId:'fixture',customHeaderNames:[]})},{getApiKey:async()=>undefined},
      async()=>{posts++;return new Response(apiFormat===CC?chat+done:completed());});
    const replay=(...tail)=>adapter.generate({...request,messages:[...request.messages,...tail]},
      {signal:new AbortController().signal,requestId:'r',attempt:1,deadlineAt:performance.now()+2000});
    for(const invalid of [[batch],[output],[batch,output,output],[batch,{...output,name:'dj-suggest-memory'}],
      [batch,{...output,toolCallId:'b'}],[batch,{role:'user',content:'next'},output],
      [{...batch,toolCalls:[...batch.toolCalls,...batch.toolCalls]},output]])
      await assert.rejects(replay(...invalid));
    assert.equal(posts,0);
    assert.deepEqual(await replay(batch,output,batch,output),result);
    assert.equal(posts,1);
  }
});

test('Explicit no-tools never advertises or accepts an action; a required call cannot be replaced by prose',async()=>{
  const ok='{"reply":"ordinary","searched":false,"toolCallCount":0}';
  for(const api of [CC,RESP]){
    const noTools={...request,toolChoice:'none'}, text=api===CC?chunk('chat-a',{content:ok},'stop')+done:
      completed([{type:'message',content:[{type:'output_text',text:ok}]}]);
    const {packet}=await send(api,text,{},noTools);
    assert.equal(packet.tools,undefined);
    await assert.rejects(send(api,api===CC?chat+done:completed(),{},noTools));
    await assert.rejects(send(api,text,{},{...request,toolChoice:'required'}));
  }
});
