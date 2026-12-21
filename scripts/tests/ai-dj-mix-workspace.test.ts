// Actual local store and schema, with a checked device KV and a deterministic clock.
import assert from 'node:assert/strict';
import { createMixWorkspaceStore,MIX_WORKSPACE_KEY,type MixKv } from '../../src/services/ai-dj/mixWorkspaceStore';
import {decodeMixWorkspace,MIX_JOB_TTL_MS,MIX_LEASE_MS,MIX_MAX_RECIPES,type MixCriteria,type MixJob} from '../../src/services/ai-dj/mixWorkspace';
const recipient='https://dj.invalid/v1',stamp='mix-v1:1700:1701:1702',criteria:MixCriteria={vibe:'jazz',count:3,minutes:15};
const rows=[1,2,3,4].map(id=>({id,title:'Track '+id,artist:'Artist',durationSec:220}));
const fixture=()=>{
 const raw=new Map<string,string>();let n=0,clock=1710000000000,failWrite=false,failRead=false,failRemove=false;
 const kv:MixKv={async getItem(k){if(failRead)throw Error('locked');return raw.get(k)??null;},
  async setItem(k,v){if(failWrite)throw Error('full');raw.set(k,v);},async removeItem(k){if(failRemove)throw Error('locked');raw.delete(k);}};
 const make=(w=true)=>createMixWorkspaceStore(kv,{now:()=>clock,token:()=>('x'+(++n)),writable:()=>w});
 const store=make();const start=()=>store.start(criteria,recipient,stamp);
 const lease=async()=>{const j=await start();return store.claim(j.id,j.revision,recipient,stamp);};
 const ready=async()=>{const l=await lease();const c=await store.collected(l,rows);return store.ranked(c,[3,1,2]);};
 return {raw,store,make,start,lease,ready,advance:(dt:number)=>clock+=dt,fail:(type:'read'|'write'|'remove',v:boolean)=>{
  if(type==='read')failRead=v;else if(type==='write')failWrite=v;else failRemove=v;
 }};
};
let passes=0;async function test(n:string,fn:()=>Promise<void>){await fn();passes++;console.log('✓ '+n);}
async function main(){
 await test('local pin/edit/delete by revision; stale edits, bad names and unknown enum/fields never alter other presets',async()=>{
  const f=fixture();const a=await f.store.pin('Private local label',criteria),b=await f.store.pin('Second',{vibe:'soul',count:8});
  const edit=await f.store.edit(a.id,a.revision,'Changed',{...criteria,minutes:30});assert.equal(edit.id,a.id);
  await assert.rejects(f.store.deleteRecipe(a.id,a.revision));await assert.rejects(f.store.pin('x',{...criteria,minutes:999} as any));
  await assert.rejects(f.store.pin('x',{...criteria,prompt:'hidden'} as any));await assert.rejects(f.store.pin('sk-thisisasecretvalue',criteria));
  await assert.rejects(f.store.start(criteria,recipient,stamp,{id:a.id,revision:a.revision}));
  await f.store.deleteRecipe(a.id,edit.revision);await assert.rejects(f.store.start(criteria,recipient,stamp,edit));
  assert.deepEqual((await f.make().read()).recipes,[b]);const oneOff=await f.store.start(criteria,recipient,stamp,b);
  assert.equal(oneOff.criteria.count,3);assert.ok(!JSON.stringify(oneOff).includes('Second'));await f.store.discard(oneOff.id,oneOff.revision);
  await Promise.all(Array.from({length:MIX_MAX_RECIPES-1},(_,i)=>f.store.pin('p'+i,criteria)));
  await assert.rejects(f.store.pin('too many',criteria));
 });
 await test('optional occasion survives local recipe and draft restart, can be removed; arbitrary strings never reach disk',async()=>{
  const f=fixture();const chosen={...criteria,occasion:'unwind' as const};
  const pinned=await f.store.pin('A local title',chosen);const j=await f.store.start(chosen,recipient,stamp,pinned);
  const hydrated=await f.make().read();assert.deepEqual(hydrated.recipes[0].criteria,chosen);assert.deepEqual(hydrated.job?.criteria,chosen);
  const raw=f.raw.get(MIX_WORKSPACE_KEY);for(const occasion of ['my private note',null,{},42])await assert.rejects(f.store.edit(pinned.id,pinned.revision,pinned.name,{...criteria,occasion} as any));
  assert.equal(f.raw.get(MIX_WORKSPACE_KEY),raw);await f.store.discard(j.id,j.revision);
  await f.store.edit(pinned.id,pinned.revision,pinned.name,criteria);assert.ok(!('occasion' in (await f.make().read()).recipes[0].criteria));
 });
 await test('active exclusive lease rejects stale or newly-refreshed concurrent claims; checkpoint rotates; explicit failure release only',async()=>{
  const f=fixture();const j=await f.start(),second=f.make();const [a,b]=await Promise.allSettled([f.store.claim(j.id,j.revision,recipient),second.claim(j.id,j.revision,recipient)]);
  assert.equal([a,b].filter(x=>x.status==='fulfilled').length,1);const held=(await second.read()).job!;
  await assert.rejects(second.claim(held.id,held.revision,recipient));await f.store.assertCurrent(held);
  const c=await f.store.collected(held,rows);await assert.rejects(f.store.assertCurrent(held));assert.equal(c.stage,'ranking');
  const idle=await f.store.release(c);await assert.rejects(f.store.assertCurrent(c));const resumed=await second.claim(idle.id,idle.revision,recipient,stamp);
  assert.deepEqual(resumed.candidates,rows);await assert.rejects(f.store.collected(resumed,rows));await assert.rejects(f.store.ranked(resumed,[1,2]));
  const r=await second.ranked(resumed,[4,1,3]);assert.equal(r.busyUntil,undefined);assert.deepEqual((await f.make().read()).job?.chosenIds,[4,1,3]);
 });
 await test('wrong recipient, grant, stage or private/foreign/overlarge candidates never reach disk; strict bound, omitted name',async()=>{
  const f=fixture();const j=await f.start();await assert.rejects(f.store.claim(j.id,j.revision,'https://other.invalid',stamp));
  await assert.rejects(f.store.claim(j.id,j.revision,recipient,stamp+'0'));const l=await f.store.claim(j.id,j.revision,recipient,stamp);
  const bad=[{...rows[0],url:'https://media.invalid/hidden'},{...rows[0],id:'file:///secret'},
   {...rows[0],title:'/Users/me/music.mp3'},{...rows[0],artist:'user@example.org'},{...rows[0],durationSec:-1}];
  for(const row of bad)await assert.rejects(f.store.collected(l,[row,...rows.slice(1)] as any));
  await assert.rejects(f.store.collected(l,rows.slice(0,2)));await assert.rejects(f.store.collected(l,[...rows,rows[0]]));
  await assert.rejects(f.store.collected(l,Array.from({length:25},(_,i)=>({...rows[0],id:i+1}))));
  assert.deepEqual((await f.store.read()).job?.candidates,[]);const c=await f.store.collected(l,rows);
  for(const ids of [[1,1,2],[1,2,99],[1,2,3,4]])await assert.rejects(f.store.ranked(c,ids));
  await assert.rejects(f.store.discard(c.id,l.revision));assert.ok(!f.raw.get(MIX_WORKSPACE_KEY)?.includes('https://media'));
 });
 await test('TTL and crashed lease expire; stale writer cannot resurrect expired, discarded, revoked or erased job',async()=>{
  const f=fixture();const l=await f.lease();f.advance(MIX_LEASE_MS+1);await assert.rejects(f.store.assertCurrent(l));
  const again=await f.store.claim(l.id,l.revision,recipient);await assert.rejects(f.store.collected(l,rows));
  await f.store.discard(again.id,again.revision);await assert.rejects(f.store.collected(again,rows));
  const a=await f.lease();await f.store.invalidateJob();await assert.rejects(f.store.collected(a,rows));
  const b=await f.lease();const pinned=await f.store.pin('keep preset',criteria);
  f.advance(MIX_JOB_TTL_MS);assert.equal((await f.make().read()).job,undefined);await assert.rejects(f.store.collected(b,rows));
  assert.equal((await f.make().read()).recipes[0].id,pinned.id);
  const d=await f.lease();await f.store.clearAll();await assert.rejects(f.store.collected(d,rows));assert.equal(f.raw.size,0);
 });
 await test('full/locked/unsupported stores neither clear nor claim falsely; read-only never repairs or migrates',async()=>{
  const f=fixture();const j=await f.start();const before=f.raw.get(MIX_WORKSPACE_KEY);f.fail('write',true);
  await assert.rejects(f.store.claim(j.id,j.revision,recipient));await assert.rejects(f.store.invalidateJob());assert.equal(f.raw.get(MIX_WORKSPACE_KEY),before);
  f.fail('read',true);await assert.rejects(f.store.read());f.fail('read',false);f.fail('remove',true);await assert.rejects(f.store.clearAll());
  const ro=f.make(false);assert.equal((await ro.read()).job?.id,j.id);await assert.rejects(ro.claim(j.id,j.revision,recipient));
  f.raw.set(MIX_WORKSPACE_KEY,'{"version":99,"rawPrompt":"private"}');await assert.rejects(f.store.read());assert.ok(f.raw.get(MIX_WORKSPACE_KEY)?.includes('private'));
  f.fail('remove',false);await ro.clearAll();await ro.invalidateJob();assert.equal(f.raw.size,0);
 });
 await test('accept inserts durable saving disposition before music; known no-write recovers; ambiguous/crash never replays',async()=>{
  const f=fixture(),ready=await f.ready();let effects=0;f.fail('write',true);
  await assert.rejects(f.store.accept(ready,async()=>{effects++;return true;}));assert.equal(effects,0);f.fail('write',false);
  await assert.rejects(f.store.accept(ready,async()=>false));const retry=(await f.store.read()).job!;assert.equal(retry.stage,'ready');
  await assert.rejects(f.store.accept(retry,async(id,canonical)=>{assert.equal(id,retry.id);assert.equal(canonical.stage,'saving');effects++;throw Error('crash after apply');}));
  const restarting=f.make();const uncertain=(await restarting.read()).job!;assert.equal(uncertain.stage,'saving');
  await assert.rejects(restarting.claim(uncertain.id,uncertain.revision,recipient));await assert.rejects(restarting.accept(uncertain,async()=>{effects++;return true;}));
  assert.equal(effects,1);await restarting.discard(uncertain.id,uncertain.revision);assert.equal((await f.store.read()).job,undefined);
 });
 await test('successful music save then failed cleanup (even if playlist later deleted) cannot replay or be consumed by second tab',async()=>{
  const f=fixture(),ready=await f.ready();let effects=0;
  await assert.rejects(f.store.accept(ready,async()=>{effects++;f.fail('write',true);return true;}));
  f.fail('write',false);const s=(await f.make().read()).job!;assert.equal(s.stage,'saving');
  await assert.rejects(f.store.accept(s,async()=>{effects++;return true;}));assert.equal(effects,1);await f.store.discard(s.id,s.revision);
  const r=await f.ready();const requests=await Promise.allSettled([f.store.accept(r,async()=>{effects++;return true;}),f.make().accept(r,async()=>{effects++;return true;})]);
  assert.equal(requests.filter(x=>x.status==='fulfilled').length,1);assert.equal(effects,2);assert.equal((await f.make().read()).job,undefined);
 });
 await test('strict hydration rejects masquerading stages, invalid grant stamps, private extras and unreasonable dates',async()=>{
   const f=fixture();const j=await f.ready();
   const malformed:Partial<MixJob>[]=[{grantStamp:'token'},{createdAt:j.expiresAt+1},{expiresAt:j.createdAt+MIX_JOB_TTL_MS+1},{candidates:[]},{chosenIds:[1,99,3]}];
   for(const change of malformed)assert.throws(()=>decodeMixWorkspace(JSON.stringify({version:1,recipes:[],job:{...j,...change}})));
   assert.throws(()=>decodeMixWorkspace(JSON.stringify({version:1,recipes:[],job:{...j,prompt:'private'}})));
   assert.throws(()=>decodeMixWorkspace(JSON.stringify({version:1,recipes:[],job:{...j,recipient:'https://user:password@example.org/v1'}})));
 });
 console.log(passes+'/'+passes+' passed');
}
main().catch(e=>{console.error(e);process.exitCode=1});
