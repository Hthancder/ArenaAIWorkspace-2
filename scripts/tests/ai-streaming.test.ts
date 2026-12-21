// Streaming, tool correlation and mid-run resilience.
//   npx tsx scripts/tests/ai-streaming.test.ts
//
// Three things broke here in practice, and all three looked like "the AI is stuck":
//   1. tool results were sent without `tool_call_id`, and the assistant's `tool_calls` were never
//      replayed — providers reject or ignore that, and the model loses its own thread;
//   2. the streamed deltas are the JSON envelope, so the chat showed `{"reply":"` instead of words;
//   3. one failed tool call killed the whole run instead of answering the call.
//
// These tests exercise the provider stream parser with real SSE text, so they fail on the wire
// format rather than on a mock of it.

import assert from 'node:assert/strict';
import { createCustomOpenAiCompatibleAdapter } from '../../src/services/ai/providers/customOpenAiCompatible';
import { interruptedDjPair } from '../../src/services/ai-dj/sessions';
import { streamedReplyText, aiDjAgentActivity, aiDjAgentInputSchema } from '../../src/services/ai-dj/agent';
import { chatPlayerAction } from '../../src/services/ai-dj/chatPlayerAction';

const pass: string[] = [];
const fail: string[] = [];
const pending: { name: string; run: () => void | Promise<void> }[] = [];
const test = (name: string, run: () => void | Promise<void>) => pending.push({ name, run });

const CONFIG = {
  label: 'test',
  baseUrl: 'https://api.example.com/v1',
  apiFormat: 'chat_completions' as const,
  customHeaderNames: [],
  modelId: 'test-model',
  modelMode: 'manual' as const,
  allowInsecureHttp: false,
  models: [{ id: 'test-model', label: 'test-model' }],
};

function adapterWith(body: string, contentType = 'text/event-stream') {
  const fetchImpl = (async () => new Response(body, { status: 200, headers: { 'content-type': contentType } })) as unknown as typeof fetch;
  return createCustomOpenAiCompatibleAdapter(
    { load: async () => CONFIG },
    { getApiKey: async () => 'k' },
    fetchImpl
  );
}

const generateArgs = {
  requestId: 'req-1' as never,
  featureId: 'ai-dj-agent' as never,
  deadlineAt: Date.now() + 30_000,
  modelId: 'test-model',
  maxOutputBytes: 8_000,
  attempt: 1,
};

test('only opt-in Chat emits a bounded public Responses summary; no raw/private/foreign item or repeat request',async()=>{
  const field=(type:string,props:Record<string,unknown>)=>'event: '+type+'\ndata: '+JSON.stringify({type,...props})+'\n\n';
  const base={item_id:'item-1',output_index:0,summary_index:0}, secret='DO_NOT_SHOW_PRIVATE_REASONING';
  const done=field('response.completed',{response:{id:'resp-1',status:'completed',output:[{type:'message',content:[{type:'output_text',text:'{"reply":"music"}'}]}]}});
  for (const mode of ['on','off','foreign-schema','rejected'] as const){
    const events:any[]=[],requests:any[]=[];
    const content=field('response.created',{response:{id:'resp-1'}})+field('response.output_item.added',{output_index:0,item:{type:'reasoning',id:'item-1',encrypted_content:secret}})+
      field('response.reasoning_summary_text.delta',{...base,delta:secret})+ // no registered part
      field('response.reasoning_summary_part.added',{...base,part:{type:'summary_text',text:''}})+
      field('response.reasoning_text.delta',{...base,delta:secret})+
      field('response.reasoning_summary_text.delta',{...base,item_id:'wrong',delta:secret})+
      field('response.reasoning_summary_text.delta',{...base,response_id:'wrong',delta:secret})+
      field('response.reasoning_summary_text.delta',{...base,delta:'Compare two recordings.'})+
      field('response.reasoning_summary_text.delta',{...base,delta:'a'.repeat(2100)})+
      field('response.reasoning_summary_part.done',{...base,part:{type:'summary_text'}})+
      field('response.reasoning_summary_text.delta',{...base,delta:secret})+done;
    const adapter=createCustomOpenAiCompatibleAdapter({load:async()=>({...CONFIG,apiFormat:'responses' as const,...(mode!=='off'?{requestPublicSummary:true as const}:{})})},{getApiKey:async()=>'fixture'},
      (async(_u:unknown,init:RequestInit)=>{requests.push(JSON.parse(String(init.body)));return mode==='rejected'?new Response('{}',{status:400}):new Response(content,{status:200,headers:{'content-type':'text/event-stream'}});}) as never);
    const call=adapter.generate({schemaId:mode==='foreign-schema'?'other':'ai-dj-agent-output',schemaVersion:1,responseSchema:{type:'object'},messages:[{role:'user',content:'music'}],dataCategories:['prompt'],maxOutputBytes:8000},
      {...generateArgs,signal:new AbortController().signal,onStreamEvent:e=>events.push(e)});
    if(mode==='rejected')await assert.rejects(call);else assert.deepEqual((await call as any).output,{reply:'music'});
    assert.equal(requests.length,1);assert.equal(requests[0].reasoning?.summary,mode==='on'||mode==='rejected'?'auto':undefined);
    const result=events.filter(e=>e.type==='public_summary_delta').map(e=>e.delta).join('');
    assert.equal(result,mode==='on'?('Compare two recordings.'+'a'.repeat(2100)).slice(0,1600):'');
    assert.ok(!JSON.stringify(events).includes(secret));assert.ok(!JSON.stringify(requests).includes(secret));
  }
});

test('OpenAI recovery reads one completed snapshot and never reissues generation',async()=>{
  const responses = {...CONFIG,baseUrl:'https://api.openai.com/v1',apiFormat:'responses' as const};
  const sse = 'event: response.created\ndata: {"response":{"id":"resp_fixture"}}\n\n' +
    'event: response.output_text.delta\ndata: {"delta":"started"}\n\n';
  for (const kind of ['text','wrong_id','tool','revoked'] as const) {
    const seen: string[]=[];
    let permitted = true;
    const adapter=createCustomOpenAiCompatibleAdapter({load:async()=>responses},{getApiKey:async()=> 'fixture'},
      (async (url:unknown, options:RequestInit)=>{
        seen.push(options.method+' '+String(url));
        assert.equal(options.redirect,'error');
        if (options.method==='POST') return new Response(sse,{headers:{'Content-Type':'text/event-stream'}});
        assert.equal(options.body,undefined);
        if (kind==='revoked') permitted=false;
        return Response.json({id:kind==='wrong_id'?'resp_other':'resp_fixture',status:'completed',
          output:kind==='tool'?[{type:'function_call',call_id:'call_1',name:'dj-search-catalogue',arguments:'{}'}]
            :[{type:'message',content:[{type:'output_text',text:'{"reply":"Recovered exactly"}'}]}]});
      }) as typeof fetch);
    const run=adapter.generate(generationRequest(),{...generateArgs,signal:new AbortController().signal,onStreamEvent:()=>{},beforeTransfer:async()=>{
      if (!permitted) throw Object.assign(new Error('revoked'),{code:'cancelled'});
    }});
    if(kind==='text') assert.deepEqual(await run,{status:'completed',output:{reply:'Recovered exactly'}});
    else await assert.rejects(run,{code:kind==='revoked'?'cancelled':'incomplete_response'});
    assert.deepEqual(seen,['POST https://api.openai.com/v1/responses','GET https://api.openai.com/v1/responses/resp_fixture']);
  }
});

test('removed session requests no longer open a player pane',()=>{
  assert.equal(chatPlayerAction('So sánh bản thu 15 phút'),undefined);
  assert.equal(chatPlayerAction('Soạn 15 phút sau bài này'),undefined);
  assert.equal(chatPlayerAction('So sánh bài thứ hai ở màn khác'),undefined);
});

function generationRequest(extra: Record<string, unknown> = {}) {
  return {
    schemaId: 'ai-dj-agent-output',
    schemaVersion: 1,
    messages: [{ role: 'user' as const, content: 'chào' }],
    dataCategories: ['prompt' as const],
    maxOutputBytes: 8_000,
    responseSchema: { type: 'object', additionalProperties: false, required: ['reply'], properties: { reply: { type: 'string' } } },
    ...extra,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Streaming text: the envelope is not the answer
// ─────────────────────────────────────────────────────────────────────────────

test('the reply is read out of the streamed JSON envelope', () => {
  const deltas = ['{"re', 'ply":', '"Mình gợi ý', ' hai bài', ' này nhé."', ',"searched":true}'];
  let buffer = '';
  const seen: string[] = [];
  for (const delta of deltas) {
    buffer += delta;
    seen.push(streamedReplyText(buffer));
  }
  assert.equal(seen[seen.length - 1], 'Mình gợi ý hai bài này nhé.');
  // and it grows, never shows the wire format
  assert.equal(seen.some((text) => text.includes('{')), false);
});

test('escaped quotes and newlines survive, and a half-arrived escape is not emitted', () => {
  assert.equal(streamedReplyText('{"reply":"Anh nói \\"không\\" à"}'), 'Anh nói "không" à');
  assert.equal(streamedReplyText('{"reply":"dòng 1\\ndòng 2"}'), 'dòng 1\ndòng 2');
  // a lone backslash at the end of the buffer: wait, do not print a replacement
  assert.equal(streamedReplyText('{"reply":"abc\\'), 'abc');
});

test('nothing is shown before the reply key arrives', () => {
  assert.equal(streamedReplyText('{"sea'), '');
  assert.equal(streamedReplyText(''), '');
});

test('only plain assistant prose and a root reply stream, never a nested reply or protocol fragment', () => {
  assert.equal(streamedReplyText('  Phần **điệp khúc**'),'Phần **điệp khúc**');
  assert.equal(streamedReplyText('```json\n{"searched":false,"toolCallCount":0,"reply":"Khúc dạo'),'Khúc dạo');
  assert.equal(streamedReplyText('{"reply":"Nhạc \\ud83c'),'Nhạc ');
  assert.equal(streamedReplyText('{"reply":"Nhạc \\ud83c\\udfb5'),'Nhạc 🎵');
  for (const text of ['{"arguments":{"reply":"not assistant text','[{"reply":"no','<think>private',
    '``','data: {"reply":"no','event: message','draft {"tool_calls":','{"reply":"\\u0fzz','x'.repeat(4001)]) {
    assert.equal(streamedReplyText(text),'');
  }
});

test('write-on is limited to the latest public question and same-route incomplete answer',()=>{
  const q={role:'user' as const,text:'Earlier question'};
  const a={role:'assistant' as const,text:'Incomplete',scopeVersion:1 as const,interrupted:true as const,interruptedRecipient:'provider A'};
  const history=interruptedDjPair([q,a],'provider A');
  assert.equal(history?.length,2);
  assert.equal(interruptedDjPair([q,a],'provider B'),undefined);
  assert.equal(interruptedDjPair([q,a,q],'provider A'),undefined);
  assert.equal(interruptedDjPair([{...q,messageOnly:true},a],'provider A'),undefined);
  assert.equal(interruptedDjPair([q,{...a,privateScopes:['memory']}],'provider A'),undefined);
  const context={appLanguage:'vi',sources:[],continueText:true};
  const input={message:'Viết tiếp',history,context};
  assert.ok(aiDjAgentInputSchema.parse(input).ok);
  for (const bad of [{...context,sources:['itunes']},{...context,allowSuggestion:true},{...context,sharePlayback:true},
    {...context,scheduleEditMode:'offer'},{...context,hasPreviousProposal:true}]) {
    assert.equal(aiDjAgentInputSchema.parse({...input,context:bad}).ok,false);
  }
  assert.equal(aiDjAgentInputSchema.parse({...input,memory:'not part of this turn'}).ok,false);
  assert.equal(aiDjAgentInputSchema.parse({...input,history:[]}).ok,false);
});

test('a writing event still maps to text, so the chat knows to stream', () => {
  const activity = aiDjAgentActivity({ type: 'text_delta', delta: '{"reply":"x' });
  assert.deepEqual(activity, { kind: 'writing', text: '{"reply":"x' });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. SSE parsing: completed answers, tool calls, truncation
// ─────────────────────────────────────────────────────────────────────────────

// All text compatibility is scoped to a successful DJ answer. Test the streaming reader
// and the buffered fallback used by runtimes without a fetch body reader.
function wireRequest(format: 'responses' | 'chat_completions', body: string, buffered = false,
                     overrides: Record<string, unknown> = {}, seen: string[] = []) {
  const adapter = createCustomOpenAiCompatibleAdapter(
    {load: async () => ({...CONFIG, apiFormat: format})}, {getApiKey: async () => undefined},
    (async () => {
      const response = new Response(body, {headers: {'Content-Type': 'text/event-stream'}});
      return buffered ? {ok: true, status: 200, headers: response.headers, text: async () => body} as Response : response;
    }) as typeof fetch,
  );
  return adapter.generate(generationRequest(overrides), {...generateArgs, deadlineAt: performance.now() + 5_000,
    signal: new AbortController().signal, onStreamEvent: event => {
      if (event.type === 'text_delta') seen.push(event.delta);
    }});
}

const frame = (payload: unknown) => 'data: ' + JSON.stringify(payload) + '\n\n';
const terminalMessage = (text: string) => ({
  id:'resp_1', status:'completed',
  output:[{type:'message', role:'assistant', status:'completed', content:[{type:'output_text',text}]}],
});
test('a broken reader is not an endpoint error: accept already completed prose, never a disconnected tool call', async () => {
  for(const mode of ['partial','terminal','refusal','tool','buffered','abort'] as const) {
    let posts=0;
    const events:string[]=[];
    const adapter=createCustomOpenAiCompatibleAdapter({load:async()=>CONFIG},{getApiKey:async()=>undefined},
      (async()=>{
        ++posts;
        const headers=new Headers({'Content-Type':'text/event-stream'});
        const failure=new TypeError('private native transport details');
        if(mode==='buffered'){
          const unavailable=new Response(null,{headers});
          unavailable.text=async()=>{throw failure;};
          return unavailable;
        }
        let sent=false;
        const delta=mode==='tool' ? {tool_calls:[{index:0,id:'one',function:{name:'dj-propose-queue',arguments:'{}'}}]} :
          mode==='refusal' ? {refusal:'refused'} : {content:'Một đoạn nhạc.'};
        const finish_reason=mode==='tool'?'tool_calls':mode==='terminal'?'stop':null;
        return new Response(new ReadableStream<Uint8Array>({pull(c){
          if(sent){c.error(mode==='abort'?new DOMException('stopped','AbortError'):failure);return;}
          c.enqueue(new TextEncoder().encode(frame({choices:[{index:0,delta,finish_reason}]})));
          sent=true;
        }}),{headers});
      }) as typeof fetch);
    const pending=adapter.generate(generationRequest(),{...generateArgs,deadlineAt:performance.now()+5000,
      signal:new AbortController().signal,onStreamEvent:event=>events.push(event.type)});
    if(mode==='terminal')assert.deepEqual(await pending,{status:'completed',output:{reply:'Một đoạn nhạc.',searched:false,toolCallCount:0}});
    else if(mode==='refusal')assert.deepEqual(await pending,{status:'refused'});
    else await assert.rejects(pending,{code:mode==='abort'?'timeout':'incomplete_response'});
    assert.equal(posts,1);
    assert.ok(!events.includes('tool_started'));
  }
});

test('Responses data-only events deliver typed deltas, terminal replies and real calls without a second POST', async () => {
  const content = JSON.stringify({reply:'Hòa âm 🎶'});
  const start = frame({type:'response.created', response:{id:'resp_1'}});
  const delta = 'event: message\n' + frame({type:'response.output_text.delta', delta:content});
  const done = frame({type:'response.completed', response:terminalMessage(content)});
  for (const buffered of [true, false]) {
    const seen: string[] = [];
    const actual = await wireRequest('responses', start+delta+done, buffered, {}, seen);
    assert.deepEqual(actual, {status:'completed', output:{reply:'Hòa âm 🎶'}});
    assert.deepEqual(seen, [content]);
    const tool = {type:'function_call', call_id:'call_1', name:'dj-now-playing', arguments:'{}'};
    assert.deepEqual(await wireRequest('responses', start + frame({type:'response.completed',
      response:{id:'resp_1',status:'completed',output:[tool]}}), buffered), {
      status:'tool_calls', calls:[{callId:'call_1',toolId:'dj-now-playing',args:{}}],
    });
    await assert.rejects(wireRequest('responses', start+delta+'data: [DONE]\n\n', buffered), {code:'incomplete_response'});
    await assert.rejects(wireRequest('responses', start+'event: response.failed\n'+done, buffered));
    await assert.rejects(wireRequest('responses', start+done.replace('resp_1','resp_elsewhere'), buffered));
    await assert.rejects(wireRequest('chat_completions', done, buffered), {code:'provider_format_mismatch'});
    await assert.rejects(wireRequest('responses', frame({choices:[]}), buffered), {code:'provider_format_mismatch'});
  }
});

test('only terminal ordinary DJ prose and a single valid fenced reply may use the text compatibility path', async () => {
  const chat = (text:string) => frame({choices:[{delta:{role:'assistant',content:text},finish_reason:'stop'}]});
  const resp = (text:string) => frame({type:'response.completed', response:terminalMessage(text)});
  const reply = 'Nhịp swing có độ nảy.';
  const fence = '```json\n'+JSON.stringify({reply})+'\n```';
  for (const format of ['chat_completions','responses'] as const) {
    const wire = format === 'responses' ? resp : chat;
    for (const text of [reply, fence]) {
      const body = format === 'responses' ? terminalMessage(text)
        : {choices:[{message:{role:'assistant',content:text},finish_reason:'stop'}]};
      for (const payload of [wire(text),JSON.stringify(body)]) {
        assert.deepEqual(await wireRequest(format,payload),{status:'completed',output:{reply,searched:false,toolCallCount:0}});
      }
      await assert.rejects(wireRequest(format, wire(text), true, {schemaId:'music-intent'}));
      await assert.rejects(wireRequest(format, wire(text), false, {toolChoice:'required'}));
    }
    for (const text of ['{"reply":"cut', '<think>not a reply</think>', 'draft {"tool_calls":', 'x'.repeat(4001)]) {
      await assert.rejects(wireRequest(format,wire(text)), {code:'invalid_response'});
    }
  }
  await assert.rejects(wireRequest('chat_completions',frame({choices:[{delta:{content:reply}}]})+'data: [DONE]\n\n'));
  await assert.rejects(wireRequest('chat_completions',JSON.stringify({choices:[{message:{content:reply}}]})));
  await assert.rejects(wireRequest('responses',JSON.stringify({output_text:reply})));
  await assert.rejects(wireRequest('responses',frame({type:'response.output_item.added',item:{type:'function_call'}})+resp(reply)));
  const primary = {index:0,delta:{content:reply},finish_reason:'stop'};
  await assert.rejects(wireRequest('chat_completions',frame({choices:[primary,primary]})));
  for (const type of ['response.refusal.delta','response.refusal.done']) {
    assert.deepEqual(await wireRequest('responses',frame({type,delta:'no'}) + resp(reply)),{status:'refused'});
  }
});

test('a fetch abort is not numeric DOM code 20; explicit Stop still wins over the timer', async () => {
  for (const stop of [false,true]) {
    const caller = new AbortController();
    const adapter = createCustomOpenAiCompatibleAdapter({load:async()=>CONFIG}, {getApiKey:async()=>undefined},
      (async () => {
        if (stop) caller.abort();
        throw new DOMException('not for display','AbortError');
      }) as typeof fetch);
    await assert.rejects(adapter.generate(generationRequest(), {...generateArgs,signal:caller.signal,
      deadlineAt:performance.now()+5000}), {code: stop ? 'cancelled':'timeout'});
  }
});


test('a normal SSE reply streams deltas and completes', async () => {
  // The envelope is split across deltas exactly as a provider splits it: half-way through a word.
  const sse = [
    'data: {"choices":[{"delta":{"content":"{\\"reply\\":\\"Ch\\u00e0o"}}]}',
    '',
    'data: {"choices":[{"delta":{"content":" b\\u1ea1n\\"}"}}]}',
    '',
    'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
    '',
    'data: [DONE]',
    '',
  ].join('\n');
  const events: any[] = [];
  const adapter = adapterWith(sse);
  const result = await adapter.generate(generationRequest(), { ...generateArgs, onStreamEvent: (e: any) => events.push(e) } as never);
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.status === 'completed' ? result.output : null, { reply: 'Chào bạn' });
  assert.ok(events.filter((e) => e.type === 'text_delta').length >= 2, 'deltas must reach the UI');
});

test('streamed tool calls are assembled with their call IDs', async () => {
  const sse = [
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"dj-search-catalogue","arguments":"{\\"queries\\":"}}]}}]}',
    '',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"[\\"ngọt\\"]}"}}]}}]}',
    '',
    'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
    '',
    'data: [DONE]',
    '',
  ].join('\n');
  const adapter = adapterWith(sse);
  const result = await adapter.generate(generationRequest(), generateArgs as never);
  assert.equal(result.status, 'tool_calls');
  if (result.status === 'tool_calls') {
    assert.equal(result.calls[0].callId, 'call_1', 'the call ID must survive the stream');
    assert.equal(result.calls[0].toolId, 'dj-search-catalogue');
    assert.deepEqual(result.calls[0].args, { queries: ['ngọt'] });
  }
});

test('a stream that dies before finishing is an error, not a half answer', async () => {
  // no finish_reason, no [DONE]: the connection dropped mid-sentence
  const sse = 'data: {"choices":[{"delta":{"content":"{\\"reply\\":\\"Mình đang"}}]}\n\n';
  const adapter = adapterWith(sse);
  await assert.rejects(
    () => adapter.generate(generationRequest(), generateArgs as never),
    (error: any) => error?.code === 'incomplete_response',
    'a truncated answer must not be presented as complete'
  );
});

test('complete text and tool arguments still need a terminal for the requested choice', async () => {
  const text = { delta: { content: '{"reply":"Đã xong"}' } };
  const tool = { delta: { tool_calls: [{ index: 0, id: 'call_1',
    function: { name: 'dj-read-queue', arguments: '{}' } }] } };
  for (const choice of [text, tool]) {
    const partial = 'data: ' + JSON.stringify({ choices: [{ index: 0, ...choice }] }) + '\n\n';
    const wrongChoice = 'data: {"choices":[{"index":1,"finish_reason":"stop"}]}\n\n';
    const adapter = adapterWith(partial + wrongChoice + 'data: [DONE]\n\n');
    await assert.rejects(() => adapter.generate(generationRequest(), generateArgs as never),
      (error: any) => error?.code === 'incomplete_response');
  }
});

test('SSE is recognized when the first field spans chunks', async () => {
  const event = JSON.stringify({ choices: [{ delta: { content: '{"reply":"OK"}' } }] });
  const chunks = ['d', 'ata: ' + event + '\n\n',
    'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n'];
  const body = new ReadableStream<Uint8Array>({start(controller) {
    for (const piece of chunks) controller.enqueue(new TextEncoder().encode(piece));
    controller.close();
  }});
  const fetchImpl = (async () => new Response(body)) as typeof fetch;
  const adapter = createCustomOpenAiCompatibleAdapter({load: async () => CONFIG},
    {getApiKey: async () => 'k'}, fetchImpl);
  const result = await adapter.generate(generationRequest(), generateArgs as never);
  assert.equal(result.status, 'completed');
});

test('a provider that answers plain JSON to a stream request still works', async () => {
  // real gateways and proxies do this; treating it as SSE produced invalid_response mid-run
  const body = JSON.stringify({ choices: [{ message: { content: '{"reply":"Ổn"}' }, finish_reason: 'stop' }] });
  const adapter = adapterWith(body, 'application/json');
  const result = await adapter.generate(generationRequest(), { ...generateArgs, onStreamEvent: () => {} } as never);
  assert.equal(result.status, 'completed');
});

test('a JSON body served with the wrong content type is read as JSON, not lost', async () => {
  const body = JSON.stringify({ choices: [{ message: { content: '{"reply":"Ổn"}' }, finish_reason: 'stop' }] });
  const adapter = adapterWith(body, 'text/event-stream');
  const result = await adapter.generate(generationRequest(), { ...generateArgs, onStreamEvent: () => {} } as never);
  assert.equal(result.status, 'completed');
});

test('a plain JSON reply can offer a memory tool only for the completed requested choice', async () => {
  const call = { type:'function', id:'m1', function:{name:'dj-suggest-memory',arguments:'{}'} };
  const message = {tool_calls:[call]};
  for (const choice of [{message}, {message,finish_reason:'stop'}, {message,finish_reason:'tool_calls',index:1},
    {message:{tool_calls:[call,call]},finish_reason:'tool_calls'}]) {
    const ad = adapterWith(JSON.stringify({choices:[choice]}),'application/json');
    await assert.rejects(() => ad.generate(generationRequest(),generateArgs as never));
  }
  const ad = adapterWith(JSON.stringify({choices:[
    {index:1,message:{content:'{"wrong":true}'},finish_reason:'stop'},
    {index:0,message,finish_reason:'tool_calls'},
  ]}),'application/json');
  assert.equal((await ad.generate(generationRequest(),generateArgs as never)).status,'tool_calls');
});

test('Responses JSON never dispatches an unfinished or failed memory tool even when its arguments parse', async () => {
  const call = {type:'function_call',call_id:'m1',name:'dj-suggest-memory',arguments:'{}'};
  const read = (raw:unknown) => createCustomOpenAiCompatibleAdapter(
    {load:async()=>({...CONFIG,apiFormat:'responses' as const})},
    {getApiKey:async()=>undefined},async()=>new Response(JSON.stringify(raw),{headers:{'Content-Type':'application/json'}})
  ).generate(generationRequest(),generateArgs as never);
  for (const status of [undefined,'queued','in_progress','failed','cancelled'])
    await assert.rejects(() => read({status,output:[call]}));
  await assert.rejects(()=>read({status:'completed',output:[{...call,status:'in_progress'}]}));
  await assert.rejects(()=>read({status:'completed',output:[call,call]}));
  assert.equal((await read({status:'completed',output:[call,{type:'message',content:[{type:'refusal',refusal:'no'}]}]})).status,'refused');
  assert.equal((await read({status:'completed',output:[call]})).status,'tool_calls');
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. What goes on the wire: tool correlation
// ─────────────────────────────────────────────────────────────────────────────

test('tool messages carry tool_call_id and the assistant replays its tool_calls', async () => {
  let sent: any;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"reply":"ok"}' }, finish_reason: 'stop' }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  const adapter = createCustomOpenAiCompatibleAdapter({ load: async () => CONFIG }, { getApiKey: async () => 'k' }, fetchImpl);

  await adapter.generate(
    generationRequest({
      messages: [
        { role: 'user', content: 'tìm gì đó' },
        { role: 'assistant', content: '', toolCalls: [{ callId: 'call_1', toolId: 'dj-search-catalogue', arguments: '{"queries":["ngọt"]}' }] },
        { role: 'tool', toolCallId: 'call_1', name: 'dj-search-catalogue', content: '{"tracks":[]}' },
      ],
    }),
    generateArgs as never
  );

  const messages = sent.messages;
  const assistant = messages.find((m: any) => m.role === 'assistant');
  assert.equal(assistant.tool_calls[0].id, 'call_1', 'the model must see the call it made');
  assert.equal(assistant.tool_calls[0].function.name, 'dj-search-catalogue');
  const tool = messages.find((m: any) => m.role === 'tool');
  assert.equal(tool.tool_call_id, 'call_1', 'the result must name the call it answers');
  assert.equal(tool.name, 'dj-search-catalogue');
});

void (async () => {
  for (const t of pending) {
    try {
      await t.run();
      pass.push(t.name);
      console.log(`[OK  ] ${t.name}`);
    } catch (e) {
      fail.push(t.name);
      console.log(`[FAIL] ${t.name}\n        ${e instanceof Error ? e.message : e}`);
    }
  }
  console.log(`\n${pass.length}/${pass.length + fail.length} checks passed`);
  process.exit(fail.length ? 1 : 0);
})();
