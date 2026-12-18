const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeCustomProviderConfig:config,createCustomOpenAiCompatibleAdapter:adapter}=require('../../src/services/ai/providers/customOpenAiCompatible.ts');
const {parseGenerationDraft:parse,generationDraft:draft,generationFor,updateGeneration,
  EFFORTS,VERBOSITIES,effectiveOutputTokens}=require('../../src/services/ai/providers/generationProfiles.ts');
const {describeAiDjFailure,toAiServiceError}=require('../../src/services/ai/runtime/errors.ts');
const {chatRouteMatches}=require('../../src/services/ai-dj/chatRunOwner.ts');
const chat='chat_completions',resp='responses';
const owner={baseUrl:'https://api.invalid/v1',modelId:'model-A',apiFormat:chat};
const old={...owner,label:'Test',modelMode:'manual',allowInsecureHttp:false,models:[{id:'model-B'}]};
const preset=(apiFormat,options,extra={})=>config({...old,apiFormat,...extra,
  generation:updateGeneration(undefined,{...owner,apiFormat},options)});
const request={schemaId:'ai-dj-agent-output',schemaVersion:1,temperature:.2,maxOutputBytes:16000,maxOutputTokens:1024,
  messages:[{role:'user',content:'Hello'}],dataCategories:['prompt'],responseSchema:{type:'object'},
  tools:[{id:'dj-read-queue',description:'Queue',inputSchema:{type:'object'}}]};
const reply='{"reply":"Hello","searched":false,"toolCallCount":0}';
const chatReply={choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:reply}}]};
const respReply={status:'completed',output:[{type:'message',content:[{type:'output_text',text:reply}]}]};
async function send(c,fetch,params={},req=request){
  return adapter({load:async()=>c},{getApiKey:async()=>'test-fixture-only'},fetch)
    .generate(req,{signal:new AbortController().signal,deadlineAt:performance.now()+5000,attempt:1,
      requestId:'fixture',onStreamEvent(){},beforeTransfer:async r=>assert.ok(chatRouteMatches(r,c)),...params});
}
test('legacy record, zero vs blank and localized numeric input; no silent rounding',()=>{
  const v1=config({...old,apiFormat:undefined,version:1});
  assert.equal(v1.apiFormat,chat);assert.equal('generation' in v1,false);
  assert.equal(parse(undefined,chat).options,undefined);
  assert.deepEqual(parse({temperature:' ',topP:'0,50',seed:'0',presencePenalty:'-.5',frequencyPenalty:'-2',outputTokens:'16'},chat).options,
    {topP:.5,seed:0,presencePenalty:-.5,frequencyPenalty:-2,outputTokens:16});
  assert.deepEqual(parse({temperature:'0',topP:'1'},resp).options,{temperature:0,topP:1});
  for(const [key,bad] of Object.entries({temperature:['2.000001','2.12345678','-1','--2','1.','NaN','0xff','1e-2','Infinity','1,2.1','0;1'],
      topP:['1.1','-1'],frequencyPenalty:['2.1','-2.1'],seed:['1.5','2147483648','-2147483649'],outputTokens:['15','1e3','16.0','8193']})){
    for(const value of bad)assert.equal(parse({[key]:value},chat).error,key);
  }
  for(const f of [chat,resp])for(const effort of EFFORTS)for(const verbosity of VERBOSITIES){
    const opts={effort,verbosity,temperature:2,topP:.000001,outputTokens:8192,...(f===chat?{seed:-2147483648,completionTokens:true}:{})};
    assert.deepEqual(parse(draft(opts),f).options,opts);
  }
});
test('stored profiles never merge arbitrary fields or Chat-only controls into Responses',()=>{
  for(const bad of [{temperature:null},{temperature:NaN},{topP:Infinity},{topP:'0'},{seed:1.1},{presencePenalty:10},{outputTokens:-1},
    {effort:'super'},{verbosity:true},{completionTokens:'false'},{role:'system'},{tools:[]},{headers:{Authorization:'do-not-use'}},
    {model:'different'},{endpoint:'other'},{extra_body:{stream:false}},{stream:false},{reasoning:{summary:'auto'}}]){
    assert.throws(()=>preset(chat,bad));
  }
  for(const bad of [{frequencyPenalty:0},{presencePenalty:1},{seed:3},{completionTokens:true}])assert.throws(()=>preset(resp,bad));
  const good=preset(chat,{topP:0});
  assert.equal(config({...good,baseUrl:'https://other.invalid/v1'}),undefined);
  assert.equal(config({...good,generation:{...good.generation,profiles:[...good.generation.profiles,...good.generation.profiles]}}),undefined);
  assert.equal(config({...good,generation:{...good.generation,profiles:'not an array'}}),undefined);
  assert.equal(config({...good,generation:null}),undefined);
});
test('same-recipient model and API profiles survive switches; a reset only removes the intended record',()=>{
  const b={...owner,modelId:'model-B'};
  const responses={...owner,apiFormat:resp};
  let generation=updateGeneration(undefined,owner,{temperature:0});
  generation=updateGeneration(generation,b,{effort:'xhigh'});
  generation=updateGeneration(generation,responses,{topP:.9});
  const roundtrip=config(JSON.parse(JSON.stringify({...old,generation})));
  assert.deepEqual(generationFor(roundtrip),{temperature:0});
  assert.deepEqual(generationFor({...roundtrip,...responses}),{topP:.9});
  assert.deepEqual(generationFor({...roundtrip,...b}),{effort:'xhigh'});
  assert.equal(generationFor({...roundtrip,baseUrl:'https://other.invalid/v1'}),undefined);
  const reset=updateGeneration(generation,owner,undefined);
  assert.equal(generationFor({...old,generation:reset}),undefined);
  assert.deepEqual(generationFor({...b,generation:reset}),{effort:'xhigh'});
  assert.equal(updateGeneration(generation,{...owner,baseUrl:'https://new.invalid/v1'},undefined),undefined);
  assert.equal(updateGeneration(generation,{...owner,baseUrl:'https://new.invalid/v1'},{topP:.7}).profiles.length,1);
  assert.ok(Object.isFrozen(generationFor(roundtrip)));
});
for(const f of [chat,resp]) for(const streaming of [false,true]) for(const compact of [false,true]){
  test(f+' actual request, strict local tools; stream='+streaming+', compact='+compact,async()=>{
    const isChat=f===chat;
    const tuning={temperature:0,topP:0,outputTokens:433,effort:'max',verbosity:'low',
      ...(isChat?{frequencyPenalty:-.25,presencePenalty:0,seed:0,completionTokens:true}:{})};
    const config=preset(f,tuning,{streamingEnabled:streaming,requestPublicSummary:true,compactTools:compact});
    let count=0;
    const answer=await send(config,async(url,init)=>{
      count++;
      const b=JSON.parse(init.body);
      assert.equal(url,owner.baseUrl+(isChat?'/chat/completions':'/responses'));
      assert.equal(b.temperature,0);assert.equal(b.top_p,0);
      assert.equal(b[isChat?'max_completion_tokens':'max_output_tokens'],433);
      assert.equal(b.max_tokens,undefined);assert.equal(b.stream,streaming||undefined);
      assert.equal(b.parallel_tool_calls,compact?undefined:false);
      assert.equal((isChat?b.tools[0].function:b.tools[0]).name,'dj-read-queue');
      assert.equal((isChat?b.tools[0].function:b.tools[0]).strict,compact?undefined:true);
      assert.equal(b.model,owner.modelId);
      assert.ok(!/api\.invalid|model-B|test-fixture|generation|customHeader|fingerprint/.test(init.body));
      if(isChat){
        assert.equal(b.frequency_penalty,-.25);assert.equal(b.presence_penalty,0);assert.equal(b.seed,0);
        assert.equal(b.reasoning_effort,'max');assert.equal(b.verbosity,'low');
        assert.equal(!!b.response_format,!compact);assert.equal(b.text,undefined);assert.equal(b.reasoning,undefined);
      } else {
        for(const k of ['max_completion_tokens','seed','frequency_penalty','presence_penalty','reasoning_effort','verbosity'])assert.equal(b[k],undefined);
        assert.deepEqual(b.reasoning,{effort:'max',...(streaming?{summary:'auto'}:{})});
        assert.equal(b.text.verbosity,'low');assert.equal(!!b.text.format,!compact);
      }
      if(!streaming)return Response.json(isChat?chatReply:respReply);
      const frame=isChat?{choices:[{index:0,finish_reason:'stop',delta:{content:reply}}]}:
        {type:'response.completed',response:respReply};
      return new Response('data: '+JSON.stringify(frame)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
    });
    assert.equal(answer.output.reply,'Hello');assert.equal(count,1);
  });
}
for (const f of [chat,resp]){
  test(f+' blank overrides omit optional fields, compatibility and legacy Wording unchanged',async()=>{
    for(const [opts,compat,temp] of [[undefined,false,.2],[undefined,true,undefined],[{},false,undefined],
      [{temperature:1.9},true,1.9],[{topP:.93},false,undefined],[{effort:'high'},false,undefined]]){
      const c=preset(f,opts,{compatibilityMode:compat});
      await send(c,async(_,init)=>{
        const b=JSON.parse(init.body);
        assert.equal(b.temperature,temp);assert.equal(b.top_p,opts?.topP);
        assert.equal(b[f===chat?'max_tokens':'max_output_tokens'],1024);
        assert.equal(b.max_completion_tokens,undefined);
        return Response.json(f===chat?chatReply:respReply);
      });
    }
  });
}
test('answer cap cannot increase context reserve or output-byte budget',async()=>{
  assert.equal(effectiveOutputTokens(16000,256,1400),256);
  assert.equal(effectiveOutputTokens(4000,3000,8192),2000);
  assert.equal(effectiveOutputTokens(64000),8192);
  await send(preset(resp,{outputTokens:2048}),async(_,init)=>{
    assert.equal(JSON.parse(init.body).max_output_tokens,1024);return Response.json(respReply);
  });
});
test('new owner cannot inherit an old profile mid-run and malformed profile never posts',async()=>{
  let count=0;
  const bad={...old,models:[{id:'model-A'}],generation:{baseUrl:owner.baseUrl,profiles:[{...owner,options:{tools:[]}}]}};
  await assert.rejects(send(bad,async()=>count++),e=>e.code==='unsupported');
  const target=preset(chat,{topP:.9});
  await assert.rejects(send(target,async()=>count++,{beforeTransfer:async route=>{
    assert.equal(chatRouteMatches(route,preset(chat,{topP:.8})),false);
    assert.equal(chatRouteMatches(route,preset(chat,undefined)),false);
    throw Error('cancelled');
  }}));
  assert.equal(count,0);
});
test('rejected fields are allowlisted, not replayed, with no body, seed or credential leak',async()=>{
  for(const param of ['temperature','top_p','reasoning.effort','seed','max_completion_tokens','PRIVATE','top_p: PRIVATE',{},null]){
    const error={code:'unsupported_parameter',param,message:'PRIVATE'};
    for(const r of [Response.json({error},{status:400}),Response.json({error},{status:422}),Response.json({error}),
      new Response('event: response.failed\ndata: '+JSON.stringify({response:{error}})+'\n\n')]){
      let count=0;
      await assert.rejects(send(preset(chat,{seed:99}),async()=>{count++;return r;}),e=>{
        const clean=toAiServiceError(e);
        const label=describeAiDjFailure(clean.code,true,clean.providerStatus,clean.validationPath);
        assert.equal(clean.code,'provider_request_rejected');assert.equal(clean.retryable,false);
        assert.equal(clean.validationPath,typeof param==='string'&&!param.includes('PRIVATE')?param:undefined);
        assert.ok(!/PRIVATE|test-fixture/.test(label+JSON.stringify(clean)));
        return true;
      });
      assert.equal(count,1);
    }
  }
});
