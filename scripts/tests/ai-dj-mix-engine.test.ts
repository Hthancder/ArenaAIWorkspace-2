// All HTTP is intercepted. Real projection, iTunes parser, app config, grant checks and provider adapter.
import assert from 'node:assert/strict';
import test from 'node:test';
import {collectMixRecipe,resolveMixRecipeTracks,MixUnavailableTrackError,mixRankPayload,chosenMixIds,finalizeMixDuration} from '../../src/services/ai-dj/mixRecipeEngine';
import type {MixPublicTrack} from '../../src/services/ai-dj/mixWorkspace';
const signal=new AbortController().signal,guard=async()=>{};
const criteria={vibe:'jazz' as const,count:3};
const rows:MixPublicTrack[]=Array.from({length:5},(_,i)=>({id:910001+i,title:'Track '+i,artist:'Public composer',durationSec:[70,80,90,250,260][i]}));
const raw=(r:MixPublicTrack)=>({wrapperType:'track',kind:'song',trackId:r.id,trackName:r.title,artistName:r.artist,trackTimeMillis:r.durationSec!*1000,previewUrl:'https://audio-ssl.itunes.apple.com/fixture.m4a'});
const ids=rows.map(t=>t.id);
test('whitelist only structured constraints and safe public labels (no IDs or extra properties)',()=>{
 const payload=mixRankPayload({...criteria,name:'Private name'} as any,rows.map(t=>({...t,artworkUrl:'https://private.invalid/foo',privateNote:'secret'})));
 assert.deepEqual(Object.keys(payload).sort(),['count','tracks','vibe']);
 assert.deepEqual(Object.keys(payload.tracks[0]).sort(),['artist','durationSec','position','title']);
 for(const value of ['Private name','private.invalid','secret','910001'])assert.ok(!JSON.stringify(payload).includes(value));
 for(const title of ['file:///notes','/Users/me/secret','someone@example.com','sk-supersecretkey1','\u202eHidden'])assert.throws(()=>mixRankPayload(criteria,[{...rows[0],title},...rows.slice(1)]));
});
test('occasion is a closed optional ranking preference; catalogue receives the identical literal genre URL',async()=>{
 const old=globalThis.fetch,urls:string[]=[];globalThis.fetch=async url=>{urls.push(String(url));return Response.json({results:rows.map(raw)});};
 try{
  await collectMixRecipe(criteria,signal,guard);
  for(const occasion of ['focus','workout','unwind'] as const){
   const c={...criteria,occasion};assert.equal(mixRankPayload(c,rows).occasion,occasion);
   await collectMixRecipe(c,signal,guard);
  }
  assert.equal(urls.length,4);assert.equal(new Set(urls).size,1);assert.equal(new URL(urls[0]).searchParams.get('term'),'jazz');
  for(const occasion of [null,'', 'focus; private words','WORKOUT',{},['unwind']]){
   assert.throws(()=>mixRankPayload({...criteria,occasion} as any,rows));
   await assert.rejects(collectMixRecipe({...criteria,occasion} as any,signal,guard));
  }
  assert.equal(urls.length,4,'invalid enum must never trigger discovery');
 }finally{globalThis.fetch=old;}
});
test('ranking rejects duplicates, floating/out-of-pool positions, extras, too few or surplus, never uses model track ids',()=>{
 for(const value of [[1,1,1],[3,2],[1,2,6],[1,2,3,4],[1,2,2.5],ids.slice(0,3)])assert.throws(()=>chosenMixIds({positions:value},3,rows));
 assert.throws(()=>chosenMixIds({positions:[1,2,3],more:'hello'},3,rows));
 assert.deepEqual(chosenMixIds({positions:[3,2,1]},3,rows),[ids[2],ids[1],ids[0]]);
});
test('minutes are best effort, hard count; known preferred, tie preserves ranking, no missing runtime fabricated',()=>{
 assert.deepEqual(finalizeMixDuration(rows,ids.slice(0,3)),ids.slice(0,3));
 assert.deepEqual(finalizeMixDuration(rows,ids.slice(0,3),10),[ids[2],ids[3],ids[4]]); // 90+250+260 = 600 sec
 const tied=rows.map(r=>({...r,durationSec:200}));assert.deepEqual(finalizeMixDuration(tied,[ids[4],ids[3],ids[0]],10),[ids[4],ids[3],ids[0]]);
 const unknown=tied.map((r,i)=>i<3?({...r,durationSec:undefined}):r);
 assert.deepEqual(finalizeMixDuration(unknown,ids.slice(0,3),10),[ids[0],ids[3],ids[4]]);
});
test('catalogue collection uses only vibe; exact-id lookup rebuilds selected order without discovery and rejects changed/unsafe items',async()=>{
 const old=globalThis.fetch;let response:any[]=[],urls:string[]=[];globalThis.fetch=async(url,init)=>{urls.push(String(url));assert.equal(init?.redirect,'error');assert.equal(init?.credentials,'omit');return Response.json({results:response});};
 try{
  response=[...rows.map(raw),raw(rows[0]),{...raw(rows[1]),trackId:'123'},{...raw(rows[0]),kind:'podcast'},{...raw(rows[0]),trackId:999,trackName:'file:///bad'}];
  assert.deepEqual(await collectMixRecipe({...criteria,name:'private'} as any,signal,guard),rows.map(t=>({...t,hasSample:true})));
  assert.deepEqual([...new URL(urls[0]).searchParams.keys()],['term','entity','media','country','limit']);
  response=[...rows.map(raw)].reverse();const resolved=await resolveMixRecipeTracks(rows.slice(0,3),signal,guard);
  assert.deepEqual(resolved.map(t=>t.id),ids.slice(0,3).map(id=>'itunes-'+id));assert.ok(resolved.every(t=>!!t.streamUrl));
  assert.equal(new URL(urls[1]).pathname,'/lookup');assert.equal(new URL(urls[1]).searchParams.get('id'),ids.slice(0,3).join(','));
  const missing=raw(rows[1]) as any;delete missing.previewUrl;
  response=[raw(rows[0]),missing,raw(rows[2])];
  const someWithoutSample=await resolveMixRecipeTracks(rows.slice(0,3),signal,guard);
  assert.deepEqual(someWithoutSample.map(r=>r.id),ids.slice(0,3).map(id=>'itunes-'+id));assert.ok(!('streamUrl' in someWithoutSample[1]));
  await assert.rejects(resolveMixRecipeTracks([rows[1]],signal,guard,'sample'),(e:unknown)=>e instanceof MixUnavailableTrackError&&e.trackId===rows[1].id);
  for(const patch of [{previewUrl:'https://itunes.apple.com.attacker.invalid/f.m4a'},{artistName:'different'},{trackTimeMillis:9000}]){
    response=[{...raw(rows[0]),...patch},...rows.slice(1).map(raw)];await assert.rejects(resolveMixRecipeTracks(rows.slice(0,3),signal,guard));
  }
  response=[raw(rows[0]),raw(rows[0])];await assert.rejects(resolveMixRecipeTracks(rows.slice(0,1),signal,guard));
  const before=urls.length;await assert.rejects(collectMixRecipe(criteria,signal,async()=>{throw Error('revoked')}));
  assert.equal(urls.length,before);
 }finally{globalThis.fetch=old;}
});
test('real ranking wire carries tool-free public projection and revalidates bound recipient + receipt after async key load',async()=>{
  const db=new Map<string,unknown>(), replace=(path:string,exports:unknown)=>{const id=require.resolve(path);require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule;};
  const endpoint='https://mix-fixture.invalid/v1',cfgKey='@holysic/ai/custom_provider_v1',settingsKey='@holysic/ai/settings_v1';
  const cfg={version:1,baseUrl:endpoint,modelId:'test',modelMode:'manual',apiFormat:'chat_completions',label:'Fixture',allowInsecureHttp:false,models:[],customHeaderNames:[]};
  let keys:()=>void=()=>{};
  replace('../../src/services/storage/store',{appDurable:{async read(k:string,o:any){const v=db.get(k);return {value:v&&o.validate(v)?structuredClone(v):o.fallback,source:'stored'};},async writeChecked(k:string,v:any){db.set(k,v);return true;},async removeChecked(k:string){db.delete(k);return true;}}});
  replace('../../src/services/ai/providers/secureApiKeyStore',{aiApiKeyStore:{get:async()=>{keys();return undefined;},getCustomHeaders:async()=>[]}});
  const provider='custom-openai-compatible',features=['ai-dj','ai-dj-search','ai-dj-agent'],cats=['prompt','catalogue_query','catalogue_result'];
  const settings={version:1,masterEnabled:true,providerProfileId:provider,modelId:'test',enabledFeatureIds:features,remoteDataCategories:cats,
    consents:features.map((featureId,i)=>({featureId,providerId:provider,grantedAt:5000+i,policyVersion:'ai-dj-custom-endpoint-v4',categories:cats.slice(0,i+1)}))};
  db.set(cfgKey,cfg);db.set(settingsKey,settings);
  const old=globalThis.fetch;const wires:any[]=[];
  globalThis.fetch=async(url,init)=>{assert.equal(url,endpoint+'/chat/completions');assert.equal(init?.redirect,'error');wires.push(JSON.parse(String(init?.body)));
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({positions:[3,1,2]})}}]});};
  try{
    require('../../src/services/net/aiAvailability').publishAiConnection(true);
    const runtime:typeof import('../../src/services/ai/appRuntime')=require('../../src/services/ai/appRuntime');
    const grant=await runtime.currentMixRecipeGrant();assert.deepEqual(grant,{recipient:endpoint,stamp:'mix-v1:5000:5001:5002'});
    const send=()=>runtime.sendMixRecipeRank({...criteria,displayName:'NEVER LOCAL RECIPE'} as any,rows.map(r=>({...r,transcript:'NEVER PRIVATE CHAT'})),endpoint,grant.stamp,signal,guard);
    assert.deepEqual(await send(),{positions:[3,1,2]});assert.equal(wires.length,1);
    assert.equal(wires[0].tools,undefined);assert.deepEqual(JSON.parse(wires[0].messages[1].content),mixRankPayload(criteria,rows));
    assert.ok(!JSON.stringify(wires).includes('NEVER'));assert.ok(!JSON.stringify(wires).includes('910001'));
    assert.ok(!wires[0].messages[0].content.includes('occasion'));assert.ok(!('occasion' in JSON.parse(wires[0].messages[1].content)));
    const occ={...criteria,occasion:'focus' as const};const pristine=wires[0].messages[0].content;
    const ranked=await runtime.sendMixRecipeRank(occ,rows,endpoint,grant.stamp,signal,guard);
    assert.deepEqual(chosenMixIds(ranked,criteria.count,rows),[ids[2],ids[0],ids[1]]);
    assert.equal(wires.length,2);assert.deepEqual(JSON.parse(wires[1].messages[1].content),{...mixRankPayload(criteria,rows),occasion:'focus'});
    assert.ok(wires[1].messages[0].content.startsWith(pristine));assert.match(wires[1].messages[0].content,/soft ordering preference/);
    assert.match(wires[1].messages[0].content,/ignore the occasion/);assert.match(wires[1].messages[0].content,/Do not infer audio features/);
    assert.deepEqual(wires[1].response_format,wires[0].response_format);assert.equal(wires[1].tools,undefined);
    keys=()=>db.set(cfgKey,{...cfg,baseUrl:'https://other-fixture.invalid/v1'});await assert.rejects(send());assert.equal(wires.length,2);
    db.set(cfgKey,cfg);keys=()=>db.set(settingsKey,{...settings,consents:settings.consents.map(r=>({...r,grantedAt:r.grantedAt+100}))});
    await assert.rejects(send());assert.equal(wires.length,2);
  }finally{globalThis.fetch=old;}
});
