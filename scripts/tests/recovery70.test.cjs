const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {createCustomOpenAiCompatibleAdapter,normalizeCustomProviderConfig}=require('../../src/services/ai/providers/customOpenAiCompatible.ts');
const success={choices:[{finish_reason:'stop',message:{role:'assistant',content:'{"reply":"Đêm"}'}}]};
const request={schemaId:'ai-dj-agent-output',schemaVersion:1,responseSchema:{type:'object'},messages:[{role:'user',content:'hi'}],maxOutputBytes:8192,tools:[{id:'dj-read-queue',description:'queue',inputSchema:{type:'object'}}]};
function run(fetch,extra={}){
  const config=normalizeCustomProviderConfig({baseUrl:'https://test.invalid/v1',apiFormat:'chat_completions',modelId:'m',modelMode:'manual',models:[{id:'m',label:'m'}],label:'test',allowInsecureHttp:false,...extra});
  return createCustomOpenAiCompatibleAdapter({load:async()=>config},{getApiKey:async()=>undefined},fetch)
    .generate(request,{deadlineAt:performance.now()+60000,requestId:'test',attempt:1,onStreamEvent(){}});
}
test('partial native decoder uses buffered SSE without locking the response or losing UTF8',async()=>{
  const original=global.TextDecoder;
  const raw='data: '+JSON.stringify({choices:[{index:0,delta:{content:'{"reply":"Đêm"}'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n';
  let locked=false;
  try{
    global.TextDecoder=class {decode(){throw Error('no streaming support')}};
    const result=await run(async()=>({ok:true,headers:{get:()=> 'text/event-stream'},body:{getReader(){locked=true;throw Error('locked')}},text:async()=>raw}));
    assert.equal(result.output.reply,'Đêm');assert.equal(locked,false);
  }finally{global.TextDecoder=original}
});
for(const apiFormat of ['chat_completions','responses'])test('compatibility mode keeps tools and one POST '+apiFormat,async()=>{
  let count=0;
  const result=await run(async(url,init)=>{
    count++;const b=JSON.parse(init.body);
    assert.equal(init.method,'POST');assert.equal(init.headers.Accept,'application/json');
    assert.equal(b.stream,undefined);assert.equal(b.temperature,undefined);assert.equal(b.reasoning,undefined);
    assert.equal(b.tools.length,1);assert.equal(b.parallel_tool_calls,false);
    return Response.json(apiFormat==='responses'?{status:'completed',output:[{type:'message',content:[{type:'output_text',text:'{"reply":"Đêm"}'}]}]}:success);
  },{apiFormat,compatibilityMode:true,requestPublicSummary:true});
  assert.equal(count,1);assert.equal(result.output.reply,'Đêm');
});
test('structured errors classify without echoing raw messages',async()=>{
  for(const [code,expected] of [['context_length_exceeded','context_too_small'],['invalid_api_key','unauthorized'],['rate_limit_exceeded','rate_limited'],['unsupported_parameter','provider_request_rejected']]){
    const error={code,message:'PRIVATE'};
    for(const resp of [Response.json({error}),new Response('event: response.failed\ndata: '+JSON.stringify({response:{error}})+'\n\n')])
      await assert.rejects(run(async()=>resp),e=>e.code===expected&&!JSON.stringify(e).includes('PRIVATE'));
  }
});
test('no response is distinct from HTTP 503',async()=>{
  await assert.rejects(run(async()=>{throw new TypeError('private')}),e=>e.code==='transport_error');
  await assert.rejects(run(async()=>new Response('private',{status:503})),e=>e.code==='provider_error'&&e.providerStatus===503);
});
function bridge(){
  const entries=new Map(),exports={};let fail=true;
  const native={isAvailable:()=>true,remove:k=>entries.delete(k),setString(k,v){if(fail){fail=false;throw Error('write failed')}entries.set(k,v)},reload(){}};
  const code=ts.transpileModule(fs.readFileSync('src/services/widget/nowPlayingWidget.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{exports,require:name=>name==='react-native'?{Platform:{OS:'ios'}}:{HolySicWidgetModule:native},setTimeout,clearTimeout});
  return {entries,api:exports};
}
for(const [fn,key] of [['publishNowPlaying','nowPlaying'],['publishLyrics','lyrics']])test('widget retry same payload after failed write '+key,()=>{
  const {entries,api}=bridge();const v={title:'Test',isPlaying:true};
  api[fn](v);assert.ok(!entries.has(key));api[fn](v);assert.equal(entries.get(key),JSON.stringify(v));
  api[fn](null);assert.ok(!entries.has(key));
});
test('recovery setting reversible without clearing music',()=>{
  const {api,entries}=bridge();
  assert.equal(api.setWidgetSimple(true),false);
  entries.set('nowPlaying','song');assert.ok(api.setWidgetSimple(true));assert.equal(entries.get('widgetSimple'),'1');
  assert.ok(api.setWidgetSimple(false));assert.equal(entries.has('widgetSimple'),false);assert.equal(entries.get('nowPlaying'),'song');
});

test('unclassified packets still send once, but only a public question can offer continuation',async()=>{
  for(const [categories,publicAnswer] of [
    [undefined,false], [[],false], [['catalogue_result'],false],
    [['prompt'],true], [['catalogue_result','prompt'],true],
    [['prompt','listening_history'],false], [['prompt','unknown'],false]
  ]){
    const events=[];let count=0;
    const config=normalizeCustomProviderConfig({baseUrl:'https://test.invalid/v1',apiFormat:'chat_completions',
      modelId:'m',modelMode:'manual',models:[{id:'m',label:'m'}],label:'test',allowInsecureHttp:false});
    const adapter=createCustomOpenAiCompatibleAdapter({load:async()=>config},{getApiKey:async()=>undefined},
      async()=>{count++;return Response.json(success)});
    const result=await adapter.generate({...request,dataCategories:categories},
      {deadlineAt:performance.now()+60000,requestId:'scope',attempt:1,onStreamEvent:e=>events.push(e)});
    assert.equal(result.output.reply,'Đêm');assert.equal(count,1);
    const handoff=events.filter(e=>e.type==='transport_handoff');
    assert.equal(handoff.length,1);
    assert.equal(handoff[0].publicDjRound,publicAnswer?true:undefined);
  }
});
