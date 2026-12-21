// Exercise real registered schemas and the complete outbound adapter, without a network connection.
// npx tsx scripts/tests/ai-dj-protocol29.test.ts
import assert from 'node:assert/strict';
import { AI_DJ_AGENT_TOOLS as tools, aiDjAgentOutputSchema } from '../../src/services/ai-dj/agent';
import { createAiDjAgentToolRegistry } from '../../src/services/ai-dj/agentTools';
import { createCustomOpenAiCompatibleAdapter, normalizeCustomProviderConfig } from '../../src/services/ai/providers/customOpenAiCompatible';
import type { NormalizedGenerationRequest } from '../../src/services/ai/contracts/types';

const { registry } = createAiDjAgentToolRegistry({
  search: async () => [], nowPlaying: async () => undefined,
  resolve: () => [], offer: async () => undefined,
});
const registered = registry.listIds().map(id => {
  const t = registry.get(id)!;
  return { id, description: t.description, inputSchema: t.argsSchema.jsonSchema! };
});
const request: NormalizedGenerationRequest = {
  schemaId: aiDjAgentOutputSchema.id, schemaVersion: aiDjAgentOutputSchema.version,
  responseSchema: aiDjAgentOutputSchema.jsonSchema!,
  messages: [{ role: 'user', content: 'A fixture for checking the tool contract' }],
  dataCategories: ['prompt'], maxOutputBytes: 4096, toolChoice: 'auto', tools: registered,
};
const unchanged = JSON.stringify(request);

function assertClosed(node: any, path: string) {
  if (node.type === 'object' || node.properties) {
    assert.equal(node.additionalProperties, false, path);
    assert.deepEqual([...(node.required ?? [])].sort(), Object.keys(node.properties).sort(), path);
    for (const [name, value] of Object.entries(node.properties)) assertClosed(value, path + '.' + name);
  }
  if (node.items) assertClosed(node.items, path + '[]');
  for (const alt of node.anyOf ?? []) assertClosed(alt, path + '/anyOf');
}

function nullable(node: any): boolean {
  if (node.anyOf) return node.anyOf.some(nullable);
  const types = Array.isArray(node.type) ? node.type : [node.type];
  return types.includes('null') && (!node.enum || node.enum.includes(null));
}

const write = {action:'save_requested',category:'personal_preference',requestEvidence:'Hãy nhớ',
  quote:'anh thích màu xanh da trời',continueTask:false};
const read = {topic:'personal_preference',continueTask:false};
const nulls = {subject:null,horizon:null,replaces:null};
const cases = [
  {id:tools.remember, input:{...write,...nulls}, expected: write},
  {id:tools.remember, input:write, expected: write},
  {id:tools.personalNotes, input:{...read,phrase:null}, expected: read},
  {id:tools.personalNotes, input:{topic:null,phrase:'xanh da trời',continueTask:false},
    expected:{phrase:'xanh da trời',continueTask:false}},
  // A null is not positive evidence. Nor may the adapter discard unknown keys as a repair.
  {id:tools.remember, input:{...write,...nulls,requestEvidence:null}},
  {id:tools.remember, input:{...write,...nulls,quote:null}},
  {id:tools.remember, input:{...write,...nulls,unrelated:null}},
  {id:tools.personalNotes, input:{topic:null,phrase:null,continueTask:false}},
  {id:tools.search, input:{queries:null}},
  {id:tools.search, input:{queries:['jazz'],unrelated:null}},
];

async function check(apiFormat: 'responses'|'chat_completions', stream: boolean) {
  const responses = apiFormat === 'responses';
  let index = 0;
  const adapter = createCustomOpenAiCompatibleAdapter({
    load: async () => normalizeCustomProviderConfig({
      label:'Fixture',apiFormat,baseUrl:'https://dj.invalid/v1',allowInsecureHttp:false,
      modelId:'stub',modelMode:'manual',models:[{id:'stub',label:'Stub'}],streamingEnabled:stream,
    }),
  }, {getApiKey:async()=>undefined}, async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    if (!index) {
      assert.equal(body.parallel_tool_calls, false);
      assert.equal(body.tools.length, registered.length);
      assertClosed(responses ? body.text.format.schema : body.response_format.json_schema.schema, 'reply');
      for (const [i, entry] of body.tools.entries()) {
        const f = responses ? entry : entry.function;
        assert.equal(entry.type, 'function');
        assert.equal(f.name, registered[i].id);
        assert.equal(f.strict, true);
        assertClosed(f.parameters, f.name);
        for (const key of f.name === tools.remember ? ['subject','horizon','category','replaces','requestEvidence']
          : f.name === tools.personalNotes ? ['topic','phrase'] : []) {
          assert.ok(nullable(f.parameters.properties[key]), f.name + '.' + key);
        }
      }
    }
    const {id,input} = cases[index++];
    const name = id, args = JSON.stringify(input);
    const item = {type:'function_call',id:'fc_item',call_id:'call_1',name,arguments:args,status:'completed'};
    const response = {id:'resp_ok',status:'completed',output:[item]};
    const tool = {id:'call_1',type:'function',function:{name,arguments:args}};
    if (!stream) {
      const choice = {finish_reason:'tool_calls',message:{role:'assistant',tool_calls:[tool]}};
      return new Response(JSON.stringify(responses ? response : {choices:[choice]}),
        {headers:{'Content-Type':'application/json'}});
    }
    const events = responses ? [
      {type:'response.output_item.added',output_index:0,item:{...item,arguments:'',status:'in_progress'}},
      {type:'response.function_call_arguments.delta',output_index:0,item_id:item.id,delta:args},
      {type:'response.output_item.done',output_index:0,item},
      {type:'response.completed',response},
    ] : [
      {choices:[{index:0,delta:{tool_calls:[{index:0,...tool}]},finish_reason:null}]},
      {choices:[{index:0,delta:{},finish_reason:'tool_calls'}]},
    ];
    return new Response(events.map(x=>'data: '+JSON.stringify(x)+'\n\n').join('')+(responses?'':'data: [DONE]\n\n'),
      {headers:{'Content-Type':'text/event-stream'}});
  });
  for (const test of cases) {
    const result = await adapter.generate(request,{
      requestId:'dj-schema',modelId:'stub',attempt:1,signal:new AbortController().signal,
      deadlineAt:performance.now()+5000,...(stream?{onStreamEvent:()=>{}}:{}),
    });
    assert.equal(result.status, 'tool_calls');
    assert.equal(result.calls.length, 1);
    const call = result.calls[0];
    assert.equal(call.callId, 'call_1');
    assert.equal(call.toolId, test.id);
    const parsed = registry.get(test.id)!.argsSchema.parse(call.args);
    if (test.expected) {
      assert.deepEqual(call.args, test.expected);
      assert.equal(parsed.ok, true);
    } else assert.equal(parsed.ok, false, JSON.stringify(test.input));
    assert.equal(JSON.stringify(request), unchanged, 'adapter modified local request schemas');
  }
  assert.equal(index, cases.length);
  console.log('PASS', apiFormat,stream?'SSE':'JSON',registered.length,'declarations,',index,'argument cases');
}

// The "official" URL is only test input. The injected fetch never opens a socket.
const variants=['same-turn','stream','other-endpoint','no-recheck','new-turn','new-id',
  'new-model','web-isolation','different-call','revoked'] as const;
async function referenceCase(variant:typeof variants[number]) {
  const stream = variant==='stream';
  const shouldReplay = stream || variant==='same-turn';
  const sent: any[] = [];
  const adapter = createCustomOpenAiCompatibleAdapter({
    load: async () => normalizeCustomProviderConfig({
      label:'Fixture',apiFormat:'responses',allowInsecureHttp:false,streamingEnabled:stream,
      baseUrl: variant==='other-endpoint'?'https://relay.invalid/v1':'https://api.openai.com/v1',
      modelId:'stub',modelMode:'manual',models:[{id:'stub',label:'Stub'},{id:'next',label:'Next'}],
    }),
  }, {getApiKey:async()=>undefined}, async (_url, init) => {
    sent.push(JSON.parse(String(init?.body)));
    const args = JSON.stringify({queries:['jazz']});
    const text = JSON.stringify({reply:'Fixture',searched:true,toolCallCount:1});
    const output = sent.length===1 ? [
      {id:'rs_fixture',type:'reasoning',summary:[{type:'summary_text',text:'NOT_FOR_REPLAY'}],encrypted_content:'OPAQUE_ONLY'},
      {id:'fc_1',type:'function_call',call_id:'c1',name:tools.search,arguments:args,status:'completed'},
    ] : [{type:'message',role:'assistant',content:[{type:'output_text',text}]}];
    const response={id:'resp_'+sent.length,status:'completed',output};
    return stream ? new Response('data: '+JSON.stringify({type:'response.completed',response})+'\n\n',
        {headers:{'Content-Type':'text/event-stream'}})
      :new Response(JSON.stringify(response),{headers:{'Content-Type':'application/json'}});
  });
  const controller = new AbortController();
  let checked=0;
  const options={
    signal:controller.signal, requestId:'current', attempt:1, modelId:'stub',
    deadlineAt: performance.now()+5000,
    ...(stream?{onStreamEvent:()=>{}}:{}),
    ...(variant==='no-recheck'?{}:{beforeTransfer:async()=>{
      checked++;
      if(variant==='revoked' && checked>1)throw new Error('Revoked by fixture');
    }}),
  };
  const first = await adapter.generate(request,options);
  assert.equal(first.status,'tool_calls');
  const [call]=first.calls;
  assert.ok(!JSON.stringify(first).includes('rs_fixture'));
  assert.ok(!JSON.stringify(first).includes('OPAQUE_ONLY'));
  const next:NormalizedGenerationRequest={
    ...request,dataCategories:variant==='web-isolation'?['web_result']:['prompt','catalogue_result'],
    messages:[...request.messages,
      {role:'assistant',content:'',toolCalls:[{callId:call.callId,toolId:call.toolId,
        arguments:JSON.stringify(variant==='different-call'?{queries:['soul']}:call.args)}]},
      {role:'tool',toolCallId:call.callId,name:call.toolId,content:JSON.stringify({tool:tools.search,result:{tracks:[]}})},
    ],
  };
  const result=adapter.generate(next,{
    ...options,modelId:variant==='new-model'?'next':'stub',
    requestId:variant==='new-id'?'separate':'current',
    signal:variant==='new-turn'?new AbortController().signal:controller.signal,
  });
  if (variant==='revoked') {
    await assert.rejects(result);
    assert.equal(sent.length,1,'revocation did not stop transmission');
  } else {
    assert.equal((await result).status,'completed');
    assert.equal(sent.length,2);
    const input=sent[1].input;
    assert.deepEqual(input.filter((item:any)=>item.type==='item_reference'),
      shouldReplay?[{type:'item_reference',id:'rs_fixture'}]:[],variant);
    if(shouldReplay)assert.deepEqual(input.slice(-3).map((item:any)=>item.type),
      ['item_reference','function_call','function_call_output']);
    assert.ok(!JSON.stringify(sent[1]).includes('OPAQUE_ONLY'));
    assert.ok(!JSON.stringify(sent[1]).includes('NOT_FOR_REPLAY'));
    assert.ok(!JSON.stringify(sent[1]).includes('previous_response_id'));
  }
  controller.abort();
}

async function main() {
  for(const stream of [false,true]) for(const format of ['chat_completions','responses'] as const) {
    await check(format,stream);
  }
  for(const variant of variants)await referenceCase(variant);
  console.log('PASS', variants.length, 'Responses reference-isolation cases');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
