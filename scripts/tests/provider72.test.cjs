const test=require('node:test'), assert=require('node:assert/strict');
const {normalizeCustomProviderConfig,createCustomOpenAiCompatibleAdapter}=require('../../src/services/ai/providers/customOpenAiCompatible.ts');
const {scheduleEditSchema}=require('../../src/services/ai-dj/scheduleEdit.ts');
const {chatRouteMatches}=require('../../src/services/ai-dj/chatRunOwner.ts');
const base={label:'fixture',modelId:'local',modelMode:'manual',baseUrl:'https://test.invalid/v1',allowInsecureHttp:false};
const tool={id:'dj-propose-schedule-edit',description:'review',inputSchema:scheduleEditSchema.jsonSchema};
const request={schemaId:'ai-dj-agent-output',schemaVersion:1,responseSchema:{type:'object'},temperature:0.35,
  messages:[{role:'user',content:'Move by 20 minutes'}],maxOutputBytes:8192,tools:[tool]};
const args={evidence:'Move by 20 minutes',time:'',shiftMinutes:20,intervalMinutes:0,goal:'unchanged'};
function send(config,fetch,req=request,beforeTransfer){
  return createCustomOpenAiCompatibleAdapter({load:async()=>normalizeCustomProviderConfig({...base,...config})},
    {getApiKey:async()=>undefined},fetch).generate(req,{requestId:'fixture',deadlineAt:performance.now()+15000,
      signal:new AbortController().signal,onStreamEvent(){},beforeTransfer});
}
for(const apiFormat of ['chat_completions','responses']){
  const responses=apiFormat==='responses';
  for(const compatibilityMode of [false,true])for(const streamingEnabled of [undefined,false,true])for(const compactTools of [false,true]){
    test([apiFormat,'compat',compatibilityMode,'stream',String(streamingEnabled),'compact',compactTools].join(' '),async()=>{
      const packets=[];
      const conf={apiFormat,streamingEnabled,compatibilityMode,compactTools,requestPublicSummary:true};
      const call={name:tool.id,arguments:JSON.stringify(args)};
      const result=await send(conf,async(url,init)=>{
        packets.push(JSON.parse(init.body));
        return Response.json(responses?{status:'completed',output:[{type:'function_call',call_id:'a',...call}]}:
          {choices:[{finish_reason:'tool_calls',message:{role:'assistant',tool_calls:[{type:'function',id:'a',function:call}]}}]});
      });
      assert.equal(packets.length,1);
      const b=packets[0],fn=responses?b.tools[0]:b.tools[0].function;
      const stream=streamingEnabled??!compatibilityMode;
      assert.equal(b.stream,stream||undefined);
      assert.equal(!!b.reasoning,stream&&responses);
      assert.equal(b.temperature,compatibilityMode?undefined:0.35);
      assert.equal(b.parallel_tool_calls,compactTools?undefined:false);
      assert.equal(!!(b.text||b.response_format),!compactTools);
      assert.equal(fn.strict,compactTools?undefined:true);
      assert.equal(fn.parameters.properties.shiftMinutes.minimum,compactTools?undefined:-720);
      assert.deepEqual(fn.parameters.required,tool.inputSchema.required);
      assert.equal(fn.name,tool.id);
      assert.deepEqual(result.calls,[{toolId:tool.id,callId:'a',args}]);
      assert.equal(scheduleEditSchema.parse({...args,shiftMinutes:721}).ok,false);
      assert.equal(tool.inputSchema.properties.shiftMinutes.minimum,-720);
    });
  }
  test(apiFormat+' compact follow-up retains tool result and final text',async()=>{
    let packet;
    const reply=await send({apiFormat,compactTools:true,streamingEnabled:false},async(url,init)=>{
      packet=JSON.parse(init.body);
      return Response.json(responses?{status:'completed',output:[{type:'message',content:[{type:'output_text',text:'Đã tạo bản xem trước.'}]}]}:
        {choices:[{finish_reason:'stop',message:{role:'assistant',content:'Đã tạo bản xem trước.'}}]});
    },{...request,messages:[...request.messages,{role:'assistant',content:'',toolCalls:[{callId:'a',toolId:tool.id,arguments:JSON.stringify(args)}]},
      {role:'tool',toolCallId:'a',name:tool.id,content:'{"status":"handled_on_device"}'}]});
    assert.equal(reply.output.reply,'Đã tạo bản xem trước.');
    assert.equal(responses?packet.input.at(-1).call_id:packet.messages.at(-1).tool_call_id,'a');
  });
}
test('stale settings do not reach the provider',async()=>{
  for(const change of [{streamingEnabled:false},{compactTools:true}]){
    let calls=0;
    await assert.rejects(send(change,async()=>{calls++},request,async route=>{
      if(!chatRouteMatches(route,normalizeCustomProviderConfig(base)))throw Error('changed');
    }));
    assert.equal(calls,0);
  }
});
test('compact mode does not replay a failed POST or leak the response',async()=>{
  for(const status of [0,502]){
    let count=0;
    await assert.rejects(send({compactTools:true},async()=>{
      count++;
      if(!status)throw new TypeError('private');
      return new Response('private',{status});
    }),e=>e.code===(status?'provider_error':'transport_error')&&e.providerStatus===(status||undefined)&&!JSON.stringify(e).includes('private'));
    assert.equal(count,1);
  }
});
