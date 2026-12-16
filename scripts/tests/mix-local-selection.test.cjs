// Real store + workbench. Only external boundaries are faked; even a remote attempt fails the test.
const A=require('node:assert/strict'),M=require('node:module');const load=M._load,values=new Map();
let writes=0,remote=0,full=false,right='mix-v1:1:2:3',blocked=false,noRead=false,beforeEligible;
const kv={getItem:async k=>values.get(k)??null,setItem:async(k,v)=>{if(full)throw Error('disk full');writes++;values.set(k,v)},removeItem:async k=>values.delete(k)};
const recipient='https://studio.invalid/v1',stamp=right,criteria={vibe:'jazz',count:3,minutes:15};
const rows=[1,2,3,4,5].map(id=>({id,title:'Tune '+id,artist:'Band',durationSec:200}));let owned;
M._load=function(id,...rest){
 if(id==='@react-native-async-storage/async-storage')return kv;
 if(id==='./mixWorkspaceStore'&&owned)return {mixWorkspaceStore:owned};
 if(id==='./mixRecipeEngine')return {checkMixRecipeGrant:async(r,s)=>{if(r!==recipient||s!==right)throw Error('grant denied');return {recipient:r,stamp:s}},
   ...Object.fromEntries(['collectMixRecipe','rankMixRecipe','resolveMixRecipeTracks'].map(n=>[n,()=>{remote++;throw Error('unexpected remote call')}]))};
 if(id==='./mixLibrary')return {eligibleMixRows:async rs=>{await beforeEligible?.();if(noRead)throw Error('storage locked');return blocked?rs.slice(1):rs},
   insertMixPlaylistOnce:()=>{throw Error('unexpected playlist write')}};
 return load.call(this,id,...rest);
};
let sequence=0,now=1700000000000;
const options={now:()=>now,token:()=>('t'+(++sequence))};
const {createMixWorkspaceStore,MIX_WORKSPACE_KEY}=require('../../src/services/ai-dj/mixWorkspaceStore.ts');owned=createMixWorkspaceStore(kv,options);
const other=createMixWorkspaceStore(kv,options),{mixWorkbench:w}=require('../../src/services/ai-dj/mixWorkbench.ts');M._load=load;
(async()=>{
 const recipe=await owned.pin('Local name',criteria),start=await owned.start(criteria,recipient,stamp),lease=await owned.claim(start.id,start.revision,recipient,stamp);
 await A.rejects(w.select(start,[1,2,3]));const collecting=await owned.collected(lease,rows);await A.rejects(w.select(collecting,[1,2,3]));const stopped=await owned.release(collecting);
 const rejectsUnchanged=async(job,ids)=>{const old=values.get(MIX_WORKSPACE_KEY),n=writes;await A.rejects(w.select(job,ids));A.equal(writes,n);A.equal(values.get(MIX_WORKSPACE_KEY),old)};
 for(const ids of [[1,2],[1,1,2],[1,2,999],[1,2,3,4]])await rejectsUnchanged(stopped,ids);
 await rejectsUnchanged({...stopped,recipient:'https://wrong.invalid'},[1,2,3]);await rejectsUnchanged({...stopped,grantStamp:'mix-v1:1:2:4'},[1,2,3]);
 blocked=true;await rejectsUnchanged(stopped,[2,3,4]);blocked=false;noRead=true;await rejectsUnchanged(stopped,[1,2,3]);noRead=false;
 full=true;await rejectsUnchanged(stopped,[1,2,3]);full=false;
 beforeEligible=async()=>{right='mix-v1:1:2:4'};await rejectsUnchanged(stopped,[1,2,3]);right=stamp;beforeEligible=undefined;
 const before=writes,r=await w.select(stopped,[5,2,4]);A.equal(r.stage,'ready');A.deepEqual(r.chosenIds,[5,2,4]);A.equal(writes,before+1);
 A.deepEqual(r.criteria,criteria);A.deepEqual(r.candidates,rows);A.equal(r.expiresAt,stopped.expiresAt);A.deepEqual((await other.read()).recipes,[recipe]);
 await rejectsUnchanged(stopped,[2,4,5]);const adjust=await w.select(r,[3,2,1]);A.deepEqual((await other.read()).job.chosenIds,[3,2,1]);A.notEqual(adjust.revision,r.revision);
 const pair=await Promise.allSettled([w.select(adjust,[5,3,2]),other.select(adjust,[2,1,3],async()=>()=>{})]);
 A.equal(pair.filter(outcome=>outcome.status==='fulfilled').length,1);const otherWinner=(await other.read()).job;
 await rejectsUnchanged(adjust,[5,3,2]);
 const held=await other.claimReady(otherWinner);await rejectsUnchanged(held,[1,2,3]);const idle=await other.release(held);
 let release,entered;const entry=new Promise(r=>entered=r),gate=new Promise(r=>release=r);beforeEligible=async()=>{entered();await gate};
 const pending=w.select(idle,[4,5,1]);await entry;await A.rejects(w.select(idle,[1,2,3]));w.stop();release();await A.rejects(pending);A.deepEqual((await other.read()).job,JSON.parse(JSON.stringify(idle)));
 // The Web final fence reads the same local keys synchronously even when storage events are delayed.
 const previousNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{request:async(_name,fn)=>fn()}}});
 global.window={localStorage:{getItem:k=>values.get(k)??null}};global.document={};
 beforeEligible=async()=>{values.set('@holysic/preferences_v1','changed-in-another-tab')};
 await rejectsUnchanged(idle,[5,3,2]);beforeEligible=undefined;window.localStorage.getItem=()=>{throw Error('storage inaccessible')};
 await rejectsUnchanged(idle,[5,3,2]);delete global.window;delete global.document;
 if(previousNavigator)Object.defineProperty(globalThis,'navigator',previousNavigator);else delete global.navigator;
 beforeEligible=async()=>{now=idle.expiresAt};await rejectsUnchanged(idle,[1,2,3]);A.equal(remote,0);
 console.log('PASS: manual recovery + ready revision persisted in exact order, no network/library action; invalid count/IDs, checked rights, block/read/quota failure, active/other-tab/stale leases, abort and expiry retain original.');
})().catch(e=>{console.error(e);process.exitCode=1});
