// Test through the same app-owned session and schemas as Chat. Never contact a provider.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDjWebRun,currentDjWebRequest,disableDjWeb,djWebGrant,enableDjWeb } from '../../src/services/ai-dj/djWebSession';
import { projectArticles,publicArticleUrl,readWebJson,stripWebLinks,webPhrase } from '../../src/services/ai-dj/djWebResearch';
import { djWebHref,djWebSources } from '../../src/services/ai-dj/djWebSources';
import { djWebTool } from '../../src/services/ai-dj/djWebTools';
import { publicTurnReceipt } from '../../src/services/ai-dj/localActivityReceipt';

const config={baseUrl:'https://dj.invalid/v1',apiFormat:'chat_completions',modelId:'test'};
const key='tvly-test-fake-not-a-key';
const singer='Trịnh Công Sơn';
const prompt='Tra cứu nhạc sĩ '+singer;
const url='https://vi.wikipedia.org/wiki/Trinh_Cong_Son';
const hit={title:singer,url,content:'Nhạc sĩ.'};
const nextTick=()=>new Promise<void>(resolve=>setTimeout(resolve,0));

test('Only a bounded listener phrase can become a research term',()=>{
  assert.equal(webPhrase('Trinh Cong Son',prompt),singer);
  for(const term of ['my unrelated saved note','Trinh secret','ong S','https://example.org','foo@bar','xy 0912345678','tvly-abcd','a'.repeat(101)]){
    assert.equal(webPhrase(term,term==='my unrelated saved note'||term==='Trinh secret'||term==='ong S'?prompt:term),undefined,term);
  }
  const search=djWebTool('dj-web-search','search'),read=djWebTool('dj-web-read','read');
  assert(!search.argsSchema.parse({query:singer,headers:{}}).ok);
  assert(!read.argsSchema.parse({sourceId:'w1',url}).ok);
  assert(!read.argsSchema.parse({sourceId:url}).ok);
  assert(read.argsSchema.parse({sourceId:'w4'}).ok);
  assert(!read.resultSchema.parse({status:'ok',sources:[hit]}).ok);
  assert(!publicTurnReceipt({total:1,steps:[{tool:'dj-web-search',ordinal:1,phase:'done'}]}));
});

test('Projection binds the exact page, strips active markup, rejects private and unknown destinations',()=>{
  for(const bad of ['https://localhost/','https://[::1]/','https://169.254.169.254/','http://bbc.com/news',
    'https://billboard.com.evil.org','https://evil.org@billboard.com','https://billboard.com:8080/private',
    'https://www.billboard.com/oauth/token','https://www.billboard.com/path?foo=1',url+'#private',url+'.pdf',
    'https://music.apple.com/redirect/source','https://music.apple.com/article%0d','https://unlisted.example/topic']){
    assert.equal(publicArticleUrl(bad),undefined,bad);
  }
  const rows=projectArticles({results:[hit,hit,{...hit,url:'https://www.bbc.com/music',title:'<b>x</b>',content:'a'.repeat(4000)}]});
  assert.equal(rows.length,2);assert.equal(rows[1].source.title,'x');assert.equal(rows[1].source.excerpt.length,220);
  assert.deepEqual(projectArticles({results:[{url:'https://www.bbc.com/music',raw_content:'wrong source'}]},rows[0]),[]);
  assert.equal(stripWebLinks('[name](https://untrusted.invalid) https://untrusted.invalid/'), 'name');
});

test('Bound response consumption without relying on a reported content length',async()=>{
  await assert.rejects(readWebJson(Response.json({results:['x'.repeat(513*1024)]})),/oversize/);
  await assert.rejects(readWebJson(new Response('bad html')),/invalid/);
  await assert.rejects(readWebJson(Response.json({}, {headers:{'Content-Length':String(999999)}})),/oversize/);
  assert.deepEqual(await readWebJson(Response.json({results:[hit]})),{results:[hit]});
});

test('Session grant scope, exact one-shot approval, review-only search, verified link revocation',async()=>{
  const original=globalThis.fetch, calls:string[]=[];
  globalThis.fetch=async(input,options)=>{
    calls.push(String(input));const body=JSON.parse(String(options?.body));
    assert.equal(options?.redirect,'error');assert.equal(options.credentials,'omit');
    assert.equal(body.query,singer);assert(body.include_domains.includes('wikipedia.org'));
    return Response.json({results:[hit]});
  };
  try{
    assert(!enableDjWeb({...config,baseUrl:'http://dj.invalid'},key,true));
    assert(!enableDjWeb(config,'',true));
    assert(enableDjWeb(config,key,false));
    assert(!djWebGrant({...config,modelId:'other'}));
    const grant=djWebGrant(config)!;
    const run=createDjWebRun(grant,prompt,async()=>{}), signal=new AbortController().signal;
    const pending=run.execute('search',singer,signal);
    await nextTick();
    const question=currentDjWebRequest()!;
    assert.equal(question.query,singer);assert.equal(question.read,false);assert.equal(calls.length,0);
    question.decide(true);question.decide(true);
    const done=await pending;
    assert.deepEqual(calls,['https://api.tavily.com/search']);
    assert.equal((await run.execute('read','w1',signal)).reason,'limits');
    assert.equal((await run.execute('search',singer,signal)).reason,'limits');
    const [source]=djWebSources(JSON.parse(JSON.stringify(done)));
    assert.equal(djWebHref(source),url);
    assert.equal(djWebHref({...source}),undefined);
    assert.equal(djWebSources({...done,sources:[{...source,title:'Changed'}]}).length,0);
    disableDjWeb();assert(grant.signal.aborted);assert(!djWebHref(source));assert(!djWebSources(done).length);
    assert.equal(calls.length,1);
  }finally{globalThis.fetch=original;disableDjWeb();}
});

test('Cancellation during review, stale approval, and recipient change never issue a request',async()=>{
  const original=globalThis.fetch;let n=0;
  globalThis.fetch=async()=>{n++;throw Error('unexpected')};
  try{
    assert(enableDjWeb(config,key,true));
    const denied=createDjWebRun(djWebGrant(config)!,prompt,async()=>{});
    const first=denied.execute('search',singer,new AbortController().signal);
    await nextTick();const stale=currentDjWebRequest()!;
    disableDjWeb();
    assert.equal((await first).reason,'denied');
    assert(enableDjWeb(config,key,true));
    let allowed=true;
    const run=createDjWebRun(djWebGrant(config)!,prompt,async()=>{if(!allowed)throw Error('grant withdrawn');});
    const next=run.execute('search',singer,new AbortController().signal);
    await nextTick();stale.decide(true);
    assert(currentDjWebRequest());allowed=false;currentDjWebRequest()!.decide(true);
    await assert.rejects(next,/grant withdrawn/);
    assert.equal(n,0);
  }finally{globalThis.fetch=original;disableDjWeb();}
});
