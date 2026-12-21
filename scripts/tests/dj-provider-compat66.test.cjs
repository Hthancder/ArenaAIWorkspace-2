// Exercise the actual Miu registry, orchestrator, provider and agent with a fake HTTP boundary.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {AiOrchestrator}=require('../../src/services/ai/runtime/orchestrator');
const {AiFeatureRegistry}=require('../../src/services/ai/registry/featureRegistry');
const {createCustomOpenAiCompatibleAdapter}=require('../../src/services/ai/providers/customOpenAiCompatible');
const {aiDjAgentFeature,AI_DJ_AGENT_TOOLS:T}=require('../../src/services/ai-dj/agent');
const {createAiDjAgentToolRegistry}=require('../../src/services/ai-dj/agentTools');
const question='Waltz nhịp 3/4 có mấy phách?', answer='Có ba phách trong một ô nhịp.';
const rejected=(param='tools',code='unsupported_parameter',status=400)=>Response.json({
  error:{code,param,message:'PRIVATE_ERROR_BODY'}},{status});
const message=(api,reply=answer)=>Response.json(api==='responses'?
  {id:'resp_x',status:'completed',output:[{type:'message',content:[{type:'output_text',text:reply}]}]}:
  {choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:reply}}]});
const search=api=>{
  const fn={name:T.search,arguments:'{"queries":["waltz"]}'};
  return Response.json(api==='responses'?{id:'resp_z',status:'completed',output:[
    {type:'function_call',id:'fc_z',call_id:'call_x',...fn}]}:
  {choices:[{index:0,finish_reason:'tool_calls',message:{role:'assistant',tool_calls:[
    {id:'call_x',type:'function',function:fn}]}}]});
};

function scenario(apiFormat,respond,overrides={}){
  const posts=[],grants=[],routes=[],events=[],controller=new AbortController();
  let reads=0,denied=false;
  const config={apiFormat,baseUrl:'https://app.test/v1',customHeaderNames:[],label:'test',
    modelId:'fixture',modelMode:'manual',models:[{id:'fixture'}],...overrides.config};
  const provider=createCustomOpenAiCompatibleAdapter({load:async()=>config},{getApiKey:async()=>undefined},
    async(url,init)=>{
      const body=JSON.parse(init.body);
      posts.push({url,body});
      if (posts.length===1 && overrides.revoke) denied=true;
      if (posts.length===1 && overrides.stop) controller.abort();
      if (posts.length===1 && overrides.redirect) config.baseUrl='https://other.test/v1';
      return respond(posts.length,body);
    });
  const {registry}=createAiDjAgentToolRegistry({search:async()=>{reads++;return [];},
    resolve:()=>[],offer:async()=>undefined,nowPlaying:async()=>undefined});
  const features=new AiFeatureRegistry();
  features.register(aiDjAgentFeature);features.seal();
  const runtime=new AiOrchestrator({features,providers:{get:()=>provider,supportsModel:()=>true},tools:registry,policy:{
    resolveConfiguration:async()=>({masterEnabled:true,featureEnabled:true,providerId:provider.id,modelId:'fixture'}),
    authorizeFeature:async()=>{},authorizeTransfer:async({categories})=>{grants.push(categories);}
  }});
  const run=()=>runtime.run({featureId:aiDjAgentFeature.id,signal:controller.signal,
    input:{message:question,history:[{role:'user',content:'OLD_PRIVATE'},{role:'assistant',content:'OLD_PRIVATE_2'}],
      context:{appLanguage:'vi',queueLength:0,sources:['itunes']},...overrides.input},
    assertCurrent:async route=>{if(route)routes.push(route);if(denied)throw Error('stale');},
    onStreamEvent:e=>events.push(e)});
  return {run,posts,grants,routes,events,reads:()=>reads};
}

for(const api of ['chat_completions','responses']){
  test(api+': fresh ordinary prompt survives explicit tools rejection with prompt-only fallback scoped to one turn',async()=>{
    const s=scenario(api,i=>i===1?rejected():message(api));
    const {value}=await s.run();
    assert.equal(value.reply,answer);assert.equal(value.toolCallCount,0);
    assert.equal(s.posts.length,2);assert.equal(s.routes.length,2);assert.equal(s.grants.length,2);
    const [first,next]=s.posts;
    assert.equal(first.url,next.url);assert.equal(first.body.model,next.body.model);
    assert.ok(first.body.tools.length>0);assert.match(JSON.stringify(first.body),/OLD_PRIVATE/);
    assert.doesNotMatch(JSON.stringify(next.body),/OLD_PRIVATE|PRIVATE_ERROR_BODY|dj-search-catalogue/);
    for(const k of ['tools','tool_choice','parallel_tool_calls','text','response_format'])assert.equal(next.body[k],undefined);
    const messages=next.body.messages??next.body.input;
    assert.equal(messages.length,2);assert.equal(messages[0].role,'system');
    assert.deepEqual(messages[1],{role:'user',content:question});
    assert.deepEqual(s.grants[1],['prompt']);assert.equal(s.reads(),0);
    await s.run();
    assert.ok(s.posts[2].body.tools.length>0); // no permanent capability downgrade
  });

  test(api+': compact fallback keeps the registered tools and preserves call correlation on the next turn',async()=>{
    const s=scenario(api,i=>i===1?rejected('parallel_tool_calls','unknown_parameter',422):i===2?search(api):message(api));
    const {value}=await s.run();
    assert.equal(value.reply,answer);assert.equal(s.reads(),1);assert.equal(s.posts.length,3);
    const [initial,retry,answerPost]=s.posts.map(p=>p.body);
    assert.equal(initial.parallel_tool_calls,false);
    const names=b=>b.tools.map(t=>(t.function??t).name);
    assert.deepEqual(names(initial),names(retry));
    for(const b of [retry,answerPost]){
      assert.equal(b.parallel_tool_calls,undefined);assert.equal(b.response_format,undefined);
      assert.equal(b.text,undefined);assert.doesNotMatch(JSON.stringify(b),/PRIVATE_ERROR_BODY/);
    }
    const last=(answerPost.messages??answerPost.input).at(-1);
    assert.equal(last.tool_call_id??last.call_id,'call_x');
  });

  test(api+': no retry on generic errors, ambiguous rejection, changed destination, revoked consent or Stop',async()=>{
    for(const [fail,overrides] of [
      [()=>rejected('tools','invalid_function_parameters')],[()=>rejected('tools','unsupported_parameter',401)],
      [()=>rejected('tools','unsupported_parameter',500)],[()=>rejected('tools','unsupported_parameter',200)],
      [()=>rejected('unknown')],[()=>rejected('tools[99].strict')],[()=>rejected('temperature')],
      [()=>rejected(),{redirect:true}],[()=>rejected(),{revoke:true}],[()=>rejected(),{stop:true}],
      [()=>rejected(),{input:{message:'Xếp cho mình 4 bài để học'}}],
      [()=>rejected('parallel_tool_calls'),{config:{compactTools:true}}]
    ]){
      const s=scenario(api,fail,overrides);
      await assert.rejects(s.run(),e=>!JSON.stringify(e).includes('PRIVATE_ERROR_BODY'));
      assert.equal(s.posts.length,1,JSON.stringify(overrides));assert.equal(s.reads(),0);
    }
  });

  test(api+': reply-only mode is not app authority, cannot execute an undeclared tool or loop',async()=>{
    for(const bad of [()=>rejected(),()=>search(api)]){
      const s=scenario(api,i=>i===1?rejected():bad());
      await assert.rejects(s.run());assert.equal(s.posts.length,2);assert.equal(s.reads(),0);
    }
    const fake=scenario(api,i=>i===1?rejected():message(api,'Miu đã lưu ghi chú vào bộ nhớ.'));
    await assert.rejects(fake.run(),{code:'provider_request_rejected',validationPath:'tools'});
    assert.equal(fake.reads(),0);assert.equal(fake.posts.length,2);
  });

  test(api+': a 400 after a completed tool is never replayed or demoted to text',async()=>{
    const s=scenario(api,i=>i===1?search(api):rejected());
    await s.run().catch(()=>{});
    assert.equal(s.posts.length,2);assert.equal(s.reads(),1);
    assert.match(JSON.stringify(s.posts[1]),/call_x/);
  });
}

for (const api of ['chat_completions','responses']) {
  test(api+': bare numeric answers and honest explanations remain ordinary conversation',async()=>{
    for (const text of ['3','0','-2.5','Miu không thể tra web ở lượt này.',
      'Để phát nhạc, hãy chạm nút Phát.','The phrase “I just searched the web” is past tense.',
      'Ví dụ: “Miu đã lưu ghi chú” là một lời xác nhận.','You can check the queue in Player.']){
      const s=scenario(api,i=>i===1?rejected():message(api,text));
      assert.equal((await s.run()).value.reply,text);
      assert.equal(s.posts.length,2);
    }
  });

  test(api+': a degraded answer cannot report a lookup, playback, or smuggle a function envelope',async()=>{
    for (const text of ['Miu vừa tìm trong thư viện của bạn.','Mình đã tra trên web.','I just searched the web.',
      'I checked your queue.','Miu đã tạm dừng nhạc.','I have paused playback.',
      '{"reply":"OK","tool_calls":[]}', '{"reply":"OK","function_call":{"name":"dj-suggest-memory"}}',
      '{"reply":"{\\"tool_calls\\":[]}"}','[{"reply":"not a response"}]']){
      const s=scenario(api,i=>i===1?rejected():message(api,text));
      await assert.rejects(s.run());
      assert.equal(s.posts.length,2);assert.equal(s.reads(),0);
      assert.ok(!s.events.some(e=>e.type==='text_delta'||e.type==='tool_started'));
    }
  });

  test(api+': conflicting or unfinished error envelopes do not authorize a new POST',async()=>{
    const error={code:'unsupported_parameter',param:'tools'};
    for (const unsafe of [
      ()=>Response.json({error,choices:[]},{status:400}),
      ()=>Response.json({error:{...error,type:'authentication_error'}},{status:400}),
      ()=>Response.json({error:{...error,status:403}},{status:422}),
      ()=>Response.json({error:{...error,param:'tools[00]'+(api==='responses'?'':'.function')+'.strict'}},{status:400}),
      ()=>new Response(new ReadableStream({
        start(c){c.enqueue(new TextEncoder().encode(JSON.stringify({error})));}
      }),{status:400,headers:{'content-type':'application/json'}})
    ]){
      const s=scenario(api,i=>i===1?unsafe():message(api));
      await assert.rejects(s.run());assert.equal(s.posts.length,1);
    }
  });
}
