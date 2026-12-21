// Real application entry point, receipt repository, tool registry, provider adapter and projection.
// Only device storage, keychain and an offline transport are substituted.
import assert from 'node:assert/strict';
import type { Track, ListeningEvent } from '../../src/types/music';
import type { AiDjAgentInputV1 } from '../../src/services/ai-dj/agent';
import type { AiDjAgentToolHost } from '../../src/services/ai-dj/agentTools';
import { recallAiDjListeningDay } from '../../src/services/ai-dj/listeningRecall';

function standIn(path: string, exports: unknown) {
  const id=require.resolve(path);
  require.cache[id]={ id,filename:id,loaded:true,exports } as NodeModule;
}
const store=new Map<string,unknown>();
// The recipe workspace uses raw checked, non-backed-up local storage for per-stage CAS.
const mixKv=new Map<string,string>();
standIn('@react-native-async-storage/async-storage',{getItem:async(k:string)=>mixKv.get(k)??null,
  setItem:async(k:string,v:string)=>{mixKv.set(k,v);},removeItem:async(k:string)=>{mixKv.delete(k);}});
standIn('../../src/services/storage/store',{appDurable:{
  async read(key:string,opts:{fallback:unknown;validate(v:unknown):boolean}) {
    const value=store.get(key);
    return store.has(key) && opts.validate(value) ? {value:structuredClone(value),source:'stored'} : {value:opts.fallback,source:'empty'};
  },
  async writeChecked(k:string,v:unknown){store.set(k,structuredClone(v));return true;},
  async removeChecked(k:string){store.delete(k);return true;}, async remove(k:string){store.delete(k);},
}});
standIn('../../src/services/ai/providers/secureApiKeyStore',{aiApiKeyStore:{
  get:async()=>undefined, getCustomHeaders:async()=>[], clear:async()=>{}, setCustomHeaders:async()=>{},
}});

type Body={tools?:{function:{name:string}}[];messages:{role:string;content:string|null}[]};
const bodies:Body[]=[];
let steps:((body:Body)=>unknown)[]=[];
const RECALL='dj-recall-listening-day', SEARCH='dj-search-catalogue';
const call=(name:string,args:unknown)=>()=>({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'c'+bodies.length,type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]});
const answer=()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({reply:'Answered',searched:false,toolCallCount:0})}}]});
globalThis.fetch=async(url,init)=>{
  assert.equal(String(url),'https://recall.invalid/v1/chat/completions');
  const body:Body=JSON.parse(String(init?.body));bodies.push(body);
  const next=steps.shift();assert.ok(next,'unexpected extra network call');
  try { return Response.json(await next(body)); } catch (error) { console.error('Mock transport expectation failed:', error); throw error; }
};
require('../../src/services/net/aiAvailability').publishAiConnection(true);
const app:typeof import('../../src/services/ai/appRuntime')=require('../../src/services/ai/appRuntime');
const toolsVisible=(b:Body)=>b.tools?.some(t=>t.function.name===RECALL)??false;
const evidence=(b:Body)=>JSON.parse(b.messages.filter(m=>m.role==='tool').at(-1)!.content!);
const now=new Date(2026,11,9,12).getTime(), start=new Date(2026,11,8,8).getTime();
const history:ListeningEvent[]=Array.from({length:14},(_,i)=>{
  const track:Track={id:'file:///private/recall/track-'+i,title:'Personal track '+i,artist:'Offline Artist',
    source:'local',artworkUrl:'file:///private/cover',streamUrl:'file:///private/audio',durationSec:160};
  return {id:'device-event-'+i,track,playedAt:start+i*60_000,listenedSec:153};
}).reverse();
const input:AiDjAgentInputV1={message:'What did I actually listen to last Tuesday?',history:[],context:{appLanguage:'en',sources:['itunes']}};
const opts={...input,context:{...input.context,shareRecall:true}};
let requestText=input.message;
let reads=0, externalSearches=0, onRead:(()=>Promise<void>)|undefined;
const host:AiDjAgentToolHost={
  async search(){externalSearches++;return [];}, async nowPlaying(){return undefined;}, resolve(){return [];},async offer(){return undefined;},
  async listeningDay(){
    reads++; const result=recallAiDjListeningDay(requestText,history,()=>false,now);
    if(onRead)await onRead(); return result;
  },
};
const run=(v:AiDjAgentInputV1=input)=>{requestText=v.message;return app.runAiDjAgentTurn(v,host);};
function reset(...script:typeof steps){steps=script;reads=0;externalSearches=0;bodies.length=0;onRead=undefined;}
async function refusalOrReply(p:ReturnType<typeof run>){try{await p;}catch(e){assert.ok(['policy_rejected','consent_required','cancelled'].includes((e as {code:string}).code),String(e));}}
let count=0;
async function t(title:string,fn:()=>Promise<void>){await fn();++count;console.log('✓ '+title);}

async function main(){
  await app.saveAiDjProviderConfig({label:'Test',baseUrl:'https://recall.invalid/v1',modelMode:'manual',apiFormat:'chat_completions',
    modelId:'recall',models:[],customHeaderNames:[],allowInsecureHttp:false});
  await app.setAiDjEnabled(true);
  await t('day recall is absent by default; a forged per-turn hint does not grant access',async()=>{
    await app.grantAiDjPromptConsent();
    reset(body=>{assert.equal(toolsVisible(body),false);return answer();});await run();
    reset(call(RECALL,{}),answer);await refusalOrReply(run(opts));
    assert.equal(reads,0);assert.ok(!JSON.stringify(bodies).includes('Personal track'));
  });
  await t('composer taste consent alone never authorizes the chat to read listening history',async()=>{
    const s=await app.grantAiDjPromptConsent({shareListeningTaste:true});
    assert.ok(s.consents.find(r=>r.featureId==='ai-dj')?.categories.includes('listening_history'));
    assert.equal(s.consents.find(r=>r.featureId==='ai-dj-agent')?.categories.includes('listening_history'),false);
    reset(call(RECALL,{}),answer);await refusalOrReply(run(opts));assert.equal(reads,0);
  });
  await t('actual date tool exposes a count and at most 12 chronological compact titles, never raw device objects',async()=>{
    const s=await app.grantAiDjPromptConsent({shareRecall:true});
    assert.ok(s.consents.find(r=>r.featureId==='ai-dj-agent')?.categories.includes('listening_history'));
    assert.equal(s.consents.find(r=>r.featureId==='ai-dj')?.categories.includes('listening_history'),false);
    reset(body=>{assert.equal(toolsVisible(body),true);return call(RECALL,{})();},body=>{
      const report=evidence(body).result;
      assert.equal(report.date,'2026-12-08');assert.equal(report.playCount,14);assert.equal(report.countExact,true);
      assert.equal(report.tracks.length,12);assert.deepEqual(report.tracks.map((x:{title:string})=>x.title),Array.from({length:12},(_,i)=>'Personal track '+i));
      return answer();
    });
    const result=await run(opts);assert.equal(reads,1);assert.ok(result.value.privateScopes?.includes('listening_history'));
    const wire=JSON.stringify(bodies);for(const forbidden of ['file:///','device-event-','playedAt','listenedSec',String(start)]) assert.ok(!wire.includes(forbidden),forbidden);
  });
  await t('a song title or unrelated date mention is not itself a request to read listening history',async()=>{
    await app.grantAiDjPromptConsent({shareRecall:true});
    for(const message of ['What was the weather last Tuesday?','Play Yesterday by the Beatles','Mình muốn nghe jazz hôm nay','Nghe Yesterday của The Beatles','Hôm nay nghe nhạc gì cho vui?','What music was played at the Grammy Awards yesterday?',"Do not read my listening history from yesterday",'Đừng xem lịch sử nghe hôm qua']){
      reset(call(RECALL,{}),answer);
      await refusalOrReply(run({...opts,message}));assert.equal(reads,0,message);
      assert.ok(!JSON.stringify(bodies).includes('Personal track'));
    }
  });
  await t('a model cannot substitute a private date when the person did not name a day',async()=>{
    await app.grantAiDjPromptConsent({shareRecall:true});
    reset(call(RECALL,{date:'2026-12-08'}),answer);
    await refusalOrReply(run({...opts,message:'What did I listen to?'}));
    assert.equal(reads,0);assert.ok(!JSON.stringify(bodies).includes('Personal track'));
  });
  await t('revoking the grant while the host is reading prevents another provider transfer',async()=>{
    await app.grantAiDjPromptConsent({shareRecall:true});
    reset(call(RECALL,{}),answer);onRead=async()=>{await app.revokeAiDjPromptConsent();};
    await refusalOrReply(run(opts));assert.equal(reads,1);assert.equal(bodies.length,1);assert.ok(!JSON.stringify(bodies).includes('Personal track'));
  });
  await t('protected listening recap does not enter a future prompt when sharing is off',async()=>{
    await app.grantAiDjPromptConsent({shareListeningTaste:true});
    reset(answer);
    await run({...input,message:'Find something else',history:[
      {role:'user',content:'What did I hear?'},{role:'assistant',content:'Private recap must not reappear',privateScopes:['listening_history']},
    ]});
    assert.equal(bodies.length,1);assert.ok(!JSON.stringify(bodies).includes('Private recap must not reappear'));
  });
  await t('private listening titles may not be used as unsigned search queries to a separate public catalogue',async()=>{
    await app.grantAiDjPromptConsent({shareRecall:true});
    reset(call(RECALL,{}),body=>{assert.ok(JSON.stringify(evidence(body)).includes('Personal track 0'));return call(SEARCH,{queries:['Personal track 0']})();},answer);
    await run(opts);assert.equal(reads,1);assert.equal(externalSearches,0);
  });
  console.log(count+'/'+count+' passed');
}
main().catch(err=>{console.error(err);process.exitCode=1;});
