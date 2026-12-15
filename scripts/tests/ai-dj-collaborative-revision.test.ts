import assert from 'node:assert/strict';
import type {Track} from '../../src/types/music';
import {requestDjDraftRevision,planDjDraftRevision,type DjDraftRevisionArgs} from '../../src/services/ai-dj/draftRevision';
import {aiDjAgentInputSchema} from '../../src/services/ai-dj/agent';
import {aiDjQueueGoal} from '../../src/services/ai-dj/queueGoal';
import type {AiDjCatalogSearchResult} from '../../src/services/ai-dj/catalogSearch';
const row=(id:number,title='Song '+id,artist=id):Track=>({id:'itunes-'+id,source:'itunes',title,artist:'Performer '+artist,artistId:String(artist),artworkUrl:'',durationSec:180});
const original=[row(101,'private-old-101'),row(102),row(103,'private-old-103'),row(104),row(105)],fresh=[row(601),row(602),row(603)];
const [a,b,c,d,e]=original,[v,w,x]=fresh;
assert.deepEqual(planDjDraftRevision(original,[0,2],fresh).tracks,[a,v,c,w,x]);
assert.deepEqual(planDjDraftRevision(original,[0,2],[a,v,v,c]).tracks,[a,v,c,d,e]);
assert.equal(planDjDraftRevision(original,[0,2],[a,v,v,c]).status,'partial');
assert.equal(planDjDraftRevision(original,[0,2],[row(177,'New',101),row(178,'New',104),v],true).changes[0].after,v);
assert.equal(planDjDraftRevision(original,[0,2],[]).status,'no_change');
assert.equal(planDjDraftRevision(original,[0,2],[],false,true).status,'unavailable');
assert.throws(()=>planDjDraftRevision(original,[0,0],fresh));assert.throws(()=>planDjDraftRevision(original,[9],fresh));
assert.deepEqual(planDjDraftRevision([a,b,b,e],[1],[v,w,x]).tracks,[v,b,w,x]);
const isolate={message:'a',history:[],context:{appLanguage:'vi',sources:['itunes'],publicRevision:true}};
assert.ok(aiDjAgentInputSchema.parse(isolate).ok);
for(const mixed of [{...isolate,context:{...isolate.context,scheduleEditMode:'selected'}},{...isolate,memory:'private'},{...isolate,history:[{role:'user',content:'private'}]},
 {...isolate,context:{...isolate.context,sharePlayback:true}}])assert.equal(aiDjAgentInputSchema.parse(mixed).ok,false);
const ac=new AbortController();
let valid=true,lookups=0;const captures:string[]=[];
const result=(tracks:Track[]):AiDjCatalogSearchResult=>({candidates:tracks.map(track=>({track,matches:[{sourceId:'itunes',query:'soft acoustic',rank:0}]})),
  sources:[{sourceId:'itunes',status:'success',resultCount:tracks.length,latencyMs:1}],cancelled:false,timedOut:false});
const args:DjDraftRevisionArgs={proposal:{proposalId:'local-private-id',note:'private note',tracks:original},keepIndices:[0,2],vi:true,
  text:'dịu hơn',sources:['itunes'],signal:ac.signal,validate:async()=>{if(!valid)throw new Error('stale')},isBlocked:()=>false,
  search:async(q,s,_sig,_t,_p,exact)=>{assert.deepEqual(q,['soft acoustic']);assert.deepEqual(s,['itunes']);assert.equal(exact,true);lookups++;return result([v,w,x])}};
type Run=NonNullable<Parameters<typeof requestDjDraftRevision>[1]>;
const run:Run=async (input,host,signal,callbacks,replace)=>{
  assert.equal(replace,false);assert.equal(input.context.publicRevision,true);assert.deepEqual(input.history,[]);assert.equal(input.memory,undefined);
  assert.equal(aiDjQueueGoal(input.message)?.target,3);
  await callbacks?.assertCurrent?.();captures.push(JSON.stringify(input));
  const response=await host.search(['soft acoustic'],signal);assert.ok('tracks' in response);
  response.tracks.forEach((t,i)=>host.onCatalogueDisclosed?.(t,'t'+(1+i)));
  const proposal=await host.offer(host.resolve(response.tracks.map(t=>t.id)));
  return {requestId:'trial',value:{searched:true,reply:'',toolCallCount:2,proposal}};
};
(async()=>{
 const preview=await requestDjDraftRevision(args,run);assert.deepEqual(preview.tracks,[a,v,c,w,x]);assert.equal(lookups,1);
 await requestDjDraftRevision({...args,vi:false},run);assert.equal(lookups,2);
 assert(!captures.some(c=>/private-old|local-private-id|private note|itunes-101/.test(c)));
 assert.deepEqual((await requestDjDraftRevision({...args,text:'  '},run)).changes,[]);assert.equal(lookups,2);
 assert.deepEqual((await requestDjDraftRevision({...args,keepIndices:[0,1,2,3,4]},run)).changes,[]);assert.equal(lookups,2);
 assert.equal((await requestDjDraftRevision(args,async()=>({requestId:'t',value:{reply:'I replaced everything',searched:false,toolCallCount:0,proposal:{proposalId:'forged',tracks:fresh}}}))).status,'no_change');
 await assert.rejects(requestDjDraftRevision(args,async(i,h,s,cb,r)=>{const v=await run(i,h,s,cb,r);valid=false;return v}),/stale/);
 assert.deepEqual(original,[a,b,c,d,e]);
 console.log('PASS collaborative draft: stable protected slots, exact count and editions, unique artists, isolated public revision, no invented tracks, no empty/all-locked dispatch, late stale result rejected.');
})().catch(e=>{console.error(e);process.exit(1)});
