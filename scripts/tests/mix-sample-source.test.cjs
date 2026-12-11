// Directly exercise collection marker and actual single-track lookup. Storage and network are
// fixtures; media is NOT tested here. The browser journey drives actual audio separately.
const A=require('node:assert/strict'),M=require('node:module'),oldLoad=M._load;
const key='@holysic/ai/mix_workspace_v1',prefs='@holysic/preferences_v1',values=new Map();
let denied=false,rightsHook=async()=>{},writes=0;
const kv={getItem:async k=>values.get(k)??null,setItem:async()=>{writes++;throw Error('write')},removeItem:async()=>{writes++;throw Error('remove')}};
M._load=function(id,...rest){
 if(id==='@react-native-async-storage/async-storage')return kv;
 if(id==='./mixReadOnlyAccess')return {assertStoredMixAccess:async()=>{await rightsHook();if(denied)throw Error('no grant')}};
 return oldLoad.call(this,id,...rest);
};
const {authorizedMixSample}=require('../../src/services/ai-dj/mixSample.ts');
const {collectMixRecipe,mixRankPayload}=require('../../src/services/ai-dj/mixRecipeEngine.ts');
const {mixPublicTrack}=require('../../src/services/ai-dj/mixWorkspace.ts');M._load=oldLoad;
const oldFetch=global.fetch;
const criteria={vibe:'jazz',count:3},source='https://audio-ssl.itunes.apple.com/example.m4a',
 records=[1,2,3,4].map(id=>({wrapperType:'track',kind:'song',trackId:id,trackName:'Tune '+id,artistName:'Band',trackTimeMillis:123000,
 ...(id===1||id===4?{previewUrl:source}:id===2?{previewUrl:'https://example.invalid/not-apple.m4a'}:{})}));
let results=records,wire=[],duringReply=async()=>{};global.fetch=async(url,init)=>{
  A.equal(init.credentials,'omit');A.equal(init.redirect,'error');wire.push(String(url));await duringReply();return Response.json({results});
};
const sig=()=>new AbortController().signal;
(async()=>{
 const pool=await collectMixRecipe(criteria,sig(),async()=>{});A.deepEqual(pool.map(t=>t.hasSample??false),[true,false,false,true]);
 A.ok(!JSON.stringify(pool).includes('https:'));A.ok(!JSON.stringify(mixRankPayload(criteria,pool)).includes('hasSample'));
 for(const value of ['true',false,null,1])A.throws(()=>mixPublicTrack({...pool[0],hasSample:value}));
 const now=Date.now();const j={id:'draft',revision:'rev1',criteria,recipient:'https://studio.invalid',grantStamp:'mix-v1:1:2:3',createdAt:now-1000,expiresAt:now+300000,stage:'ready',candidates:pool,chosenIds:[1,2,3]};
 const store=job=>values.set(key,JSON.stringify({version:1,recipes:[],job}));store(j);
 const count=()=>wire.length,ask=(expected=j,id=1,signal=sig())=>authorizedMixSample(expected,id,signal);
 const rejectsNoRequest=async work=>{const n=count();await A.rejects(work);A.equal(count(),n)};
 await rejectsNoRequest(()=>ask(j,4));await rejectsNoRequest(()=>ask(j,2));await rejectsNoRequest(()=>ask(j,999));
 await rejectsNoRequest(()=>ask({...j,revision:'old'}));await rejectsNoRequest(()=>ask({...j,candidates:[{...pool[0],artist:'invented'},...pool.slice(1)]}));
 denied=true;await rejectsNoRequest(()=>ask());denied=false;
 const expired={...j,createdAt:now-60000,expiresAt:now-1};store(expired);await rejectsNoRequest(()=>ask(expired));store(j);
 results=[records[0]];const accepted=await ask();A.equal(accepted.url,source);await accepted.recheck();
 A.deepEqual(new URL(wire.at(-1)).searchParams.getAll('id'),['1']);A.equal(count(),2);
 store({...j,revision:'rev2'});await rejectsNoRequest(()=>accepted.recheck());store(j);
 for(const bad of [[{...records[0],trackName:'Rebound'}],[{...records[0],previewUrl:'https://example.invalid/x.mp3'}],[records[0],records[0]],[]]){
    results=bad;await A.rejects(()=>ask());
 }
 results=[records[0]];duringReply=async()=>{denied=true};await A.rejects(()=>ask());denied=false;duringReply=async()=>{};
 const ctl=new AbortController();duringReply=async()=>ctl.abort();await A.rejects(()=>ask(j,1,ctl.signal));duringReply=async()=>{};
 values.set(key,'bad bytes');await rejectsNoRequest(()=>ask());A.equal(values.get(key),'bad bytes');store(j);
 const ranking={...j,stage:'ranking',chosenIds:[]};store(ranking);results=[records[3]];
 A.equal((await ask(ranking,4)).url,source);store({...ranking,busyUntil:now+10000});await rejectsNoRequest(()=>ask(ranking,4));store(j);
 rightsHook=async()=>values.set(prefs,'changed-during-async-native-read');await rejectsNoRequest(()=>ask());rightsHook=async()=>{};values.delete(prefs);
 global.window={localStorage:{getItem:k=>values.get(k)??null}};global.document={};
 rightsHook=async()=>values.set(prefs,'changed-during-await');await rejectsNoRequest(()=>ask());rightsHook=async()=>{};
 A.equal(writes,0);console.log('PASS: explicit marker, redacted rank wire, bound ID/revision/source/recipient, missing/changed/stale/blocked/uncertain refusals, read-only recheck, cancellation.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{global.fetch=oldFetch;delete global.window;delete global.document});
