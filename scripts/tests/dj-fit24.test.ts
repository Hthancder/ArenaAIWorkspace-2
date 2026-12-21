// Synthetic recording metadata only: the subject under test is the actual
// registered tool and its selection handoff, not generated text.
import assert from 'node:assert/strict';
import test from 'node:test';
import type {Track} from '../../src/types/music';
import {fitSelection,fitArgs,fitResults,fittedPins,fitStepText,fitReply,type FitRequest} from '../../src/services/ai-dj/fitSelection';
import {createAiDjAgentToolRegistry} from '../../src/services/ai-dj/agentTools';
import {resolveAiDjConfirmedTracks} from '../../src/services/ai-dj/confirmProposal';
import {startTool,finishTool,fitStep,newTurnActivity} from '../../src/components/screens/djTurnActivity';
import {publicTurnReceipt} from '../../src/services/ai-dj/localActivityReceipt';
import {AI_DJ_AGENT_TOOLS as T} from '../../src/services/ai-dj/agent';

const song=(i:number,sec=120,artist=i):Track=>({id:'itunes-'+(400+i),source:'itunes',title:'Track '+i,
  artist:'Artist '+artist,artistId:String(100+artist),album:'Edition '+i,durationSec:sec,artworkUrl:'https://private.invalid/cover'});
const map=(rows:readonly Track[])=>new Map(rows.map((t,i)=>['t'+(i+1),t]));
const range:FitRequest={trackIds:['t1','t2','t3','t4'],count:3,minSeconds:540,maxSeconds:540,distinctArtists:true,pins:[{id:'t3',position:3}]};
const pool=[song(1,200),song(2,145,1),song(3,210),song(4,130)];
const verified=fitSelection(range,map(pool));
const runCtx={signal:new AbortController().signal} as any;

test('strict schema rejects hidden actions, stale syntax, duplicate handles, conflicting pins and invalid times',()=>{
  const yes=fitArgs.parse(range);
  assert(yes.ok);
  for(const override of [{save:true},{pins:null},{count:0},{count:1.5},{count:41},{distinctArtists:'true'},
    {minSeconds:-1},{maxSeconds:539},{maxSeconds:Number.POSITIVE_INFINITY},{trackIds:['t0']},{trackIds:['h1']},
    {trackIds:['t1','t1']},{trackIds:['itunes-444']},{trackIds:['position-1']},{trackIds:['t1\u0000']},
    {pins:[{id:'t1',position:3,hidden:'title'}]},{pins:[{id:'t99',position:1}]},{pins:[{id:'t1',position:4}]},
    {pins:[{id:'t2',position:1},{id:'t2',position:3}]},{pins:[{id:'t1',position:1},{id:'t2',position:1}]}]){
    assert.equal(fitArgs.parse({...range,...override}).ok,false,JSON.stringify(override));
  }
  const fresh=fitResults.parse({...verified,raw:pool});
  assert(fresh.ok);assert.deepEqual(fresh.value,verified);
  assert(!fitResults.parse({...verified,positions:[2,2]}).ok);
  assert(!fitResults.parse({...verified,trackIds:['file:///a']}).ok);
});
test('joint fit is deterministic, respects reranking and holds a requested final edition',()=>{
  assert.deepEqual(verified,{status:'matched',trackIds:['t1','t4','t3'],positions:[3],seconds:540,distinctArtists:true});
  const reverse=fitSelection({...range,trackIds:[...range.trackIds].reverse()},map(pool));
  assert.deepEqual(reverse,{...verified,trackIds:['t4','t1','t3']});
  const swap=fitSelection({...range,pins:[{id:'t3',position:1},{id:'t1',position:2}]},map(pool));
  assert.deepEqual(swap,{...verified,trackIds:['t3','t1','t4'],positions:[1,2]});
  assert.match(fitReply(swap,true,false),/9:00/);
  assert.doesNotMatch(fitReply(swap,false,false),/Prepared/);
  assert.equal(fitSelection(range,map(pool),{target:4,exact:true,explicitCount:true}).status,'changed');
});
test('duplicate identity/ISRC, unknown credits, estimates and live streams cannot be smuggled in',()=>{
  for(const patch of [{isLive:true},{durationEstimated:true},{durationSec:0},{durationSec:NaN},{artistId:undefined},{artistId:pool[0].artistId}]){
    const rows=map(pool);rows.set('t4',{...pool[3],...patch});
    assert.notEqual(fitSelection(range,rows).status,'matched',JSON.stringify(patch));
  }
  const isrc='USZ992100001';
  const rows=map(pool);rows.set('t1',{...pool[0],isrc});rows.set('t4',{...pool[3],isrc});
  assert.equal(fitSelection(range,rows).status,'no_fit');
  rows.set('t3',{...pool[2],durationEstimated:true});
  assert.equal(fitSelection(range,rows).status,'pinned');
  rows.delete('t1');assert.equal(fitSelection(range,rows).status,'unavailable');
});
test('a bounded unresolved search is reported as incomplete, not an impossible playlist',()=>{
  const many=map(Array.from({length:40},(_,i)=>song(i,i%2?122:120)));
  const r=fitSelection({...range,pins:[],count:20,minSeconds:2421,maxSeconds:2421,trackIds:[...many.keys()]},many);
  assert.equal(r.status,'limited');assert.match(fitStepText(r,false),/incomplete/);
});
test('combination search agrees with an exhaustive reference on 150 small pools',()=>{
  let seed=24;
  const rand=(n:number)=>{seed=seed*16807%2147483647;return seed%n;};
  for(let j=0;j<150;j++){
    const rows=Array.from({length:8},(_,i)=>song(i,100+rand(50),rand(5)));
    const count=2+rand(4),min=100*count+rand(count*50),max=min+rand(21),pin=rand(8);
    const ids=rows.map((_,i)=>'t'+(i+1));
    const fit=fitSelection({trackIds:ids,pins:[{id:ids[pin],position:1}],count,minSeconds:min,maxSeconds:max,distinctArtists:true},map(rows));
    let found=false;
    for(let bits=1;bits<256;bits++){
      const selection=rows.filter((_,i)=>bits&(1<<i));
      if(selection.length!==count||!selection.includes(rows[pin])||new Set(selection.map(t=>t.artistId)).size!==count)continue;
      const sum=selection.reduce((a,b)=>a+b.durationSec,0);
      if(sum>=min&&sum<=max){found=true;break;}
    }
    assert.equal(fit.status==='matched',found);
    if(fit.status==='matched'){
      assert.equal(fit.trackIds.length,count);assert.equal(fit.trackIds[0],ids[pin]);
      const got=fit.trackIds.map(id=>rows[ids.indexOf(id)]);
      assert.equal(new Set(got.map(t=>t.artistId)).size,count);
      assert.equal(fit.seconds,got.reduce((a,b)=>a+b.durationSec,0));assert(fit.seconds>=min&&fit.seconds<=max);
    }
  }
});

function setup(){
  const original=Array.from({length:40},(_,i)=>song(50+i)),offered:(readonly Track[])[]=[];
  let rows=[...pool],resolved=[...original,...pool];
  const {registry}=createAiDjAgentToolRegistry({search:async()=>rows,nowPlaying:async()=>undefined,previousProposal:()=>original,
    resolve:ids=>resolved.filter(t=>ids.includes(t.id)),offer:async choices=>{offered.push(choices);return {tracks:choices,proposalId:'x'};}});
  async function call(id:string,args:unknown){
    const t=registry.get(id)!;
    const parsed=t.argsSchema.parse(args);assert(parsed.ok);
    const out=await t.execute(parsed.value,runCtx);
    const checked=t.resultSchema.parse(out);assert(checked.ok);return checked.value as any;
  }
  return {original,offered,call,registry,set:(input:Track[])=>{rows=input;resolved=[...original,...input];}};
}
test('positions 40, 25, 1 read without sending intermediate titles; no renumbering or retained ambient handles',async()=>{
  const {call,original,registry,offered}=setup();
  const prev=registry.get(T.previous)!;
  for(const bad of [[1,1],[0],[41],[-1],[2.5],[],['1']])assert(!prev.argsSchema.parse({view:'positions',positions:bad}).ok);
  const v=await call(T.previous,{view:'positions',positions:[40,25,1]});
  assert.equal(v.total,40);assert.deepEqual(v.tracks.map((x:any)=>x.position),[40,25,1]);
  assert.deepEqual(v.tracks.map((x:any)=>x.title),[original[39].title,original[24].title,original[0].title]);
  assert(!/itunes-|private[.]invalid|Track 51|Edition/.test(JSON.stringify(v)));
  await call(T.propose,{trackIds:['t1','t2']});assert.deepEqual(offered[0],[original[39],original[24]]);
  assert(!(await setup().call(T.propose,{trackIds:['t1']})).accepted);
});
test('matching is read-only; order/edition, single-offer and stale-row checks precede any handoff',async()=>{
  const {call,offered}=setup();
  await call(T.search,{queries:['jazz']});assert.deepEqual(await call(T.fit,range),verified);
  assert.equal(offered.length,0);
  assert(!(await call(T.propose,{trackIds:['t1','t3','t4']})).accepted);
  assert((await call(T.propose,{trackIds:['t1','t4','t3']})).accepted);
  assert(!(await call(T.propose,{trackIds:['t1','t4','t3']})).accepted);
  assert.equal(offered.length,1);assert.deepEqual(offered[0],[pool[0],pool[3],pool[2]]);
  assert.deepEqual(fittedPins(offered[0]),[2]);assert.equal(fittedPins([...offered[0]]),undefined);
  const t=setup();await t.call(T.search,{queries:['jazz']});await t.call(T.fit,range);
  t.set(pool.map((r,i)=>i===2?{...r,album:'A different version'}:r));
  assert(!(await t.call(T.propose,{trackIds:['t1','t4','t3']})).accepted);assert.equal(t.offered.length,0);
});
test('retry can expand candidates but cannot silently drop a pin or change the time range',async()=>{
  const {call,offered}=setup();
  await call(T.search,{queries:['jazz']});
  const initial={...range,trackIds:range.trackIds.slice(0,3)};
  assert.equal((await call(T.fit,initial)).status,'no_fit');
  assert.equal((await call(T.fit,{...range,pins:[]})).status,'changed');
  assert.equal((await call(T.fit,{...range,maxSeconds:1000})).status,'changed');
  assert(!(await call(T.propose,{trackIds:['t1','t3','t4']})).accepted);
  assert.equal(offered.length,0);assert.deepEqual(await call(T.fit,range),verified);
});
test('a saved recording still needs the same edition, timing and source at confirmation',()=>{
  const original=pool[0],proposal={tracks:[original],libraryTrackOrigins:[{trackId:original.id,collection:'liked' as const}]};
  for(const patch of [{source:'local' as const},{album:'Different'},{durationSec:199},{durationEstimated:true},{artistId:'999'},{localIdentity:'another hidden file'}]){
    const track={...original,...patch};
    const r=resolveAiDjConfirmedTracks(proposal,{allowLibrary:true,likedTracks:[track],playlists:[],isBlocked:()=>false});
    assert.equal(r.omitted,1);assert(!r.tracks.length);
  }
});
test('tool trace preserves successful retry without an alarming failure or serialized private picks',()=>{
  const log=finishTool(startTool(newTurnActivity(),T.fit),T.fit,false,{status:'no_fit'});
  assert.equal(log.steps[0].outcome,'empty');
  const done=finishTool(startTool(log,T.fit),T.fit,false,verified);
  assert.equal(fitStep(done.steps[1],true),'3 bài · 9:00 · giữ 1 vị trí');
  assert.equal(fitStep(JSON.parse(JSON.stringify(done.steps[1])),true),undefined);
  assert(!/positions|540|t[1-4]|seconds/.test(JSON.stringify(publicTurnReceipt(done))));
});
