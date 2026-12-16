import {markForgotten} from './portableFence';
// Separate local workspace: there are no imports of AI, playback, catalogue clients or chat.
import {onMixStorageEvent} from './mixStorageEvents';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {MIX_JOB_TTL_MS,MIX_LEASE_MS,MIX_MAX_RECIPES,decodeMixWorkspace,mixCandidates,mixCriteria,
 mixFail,mixGrantStamp,mixRecipient,mixRecipeName,mixSelection,type MixCriteria,type MixJob,type MixPublicTrack,
 type MixRecipe,type MixWorkspace} from './mixWorkspace';
export const MIX_WORKSPACE_KEY='@holysic/ai/mix_workspace_v1';
export interface MixKv { getItem(key:string):Promise<string|null>; setItem(key:string,value:string):Promise<void>; removeItem(key:string):Promise<void> }
type Lock = <T>(action:()=>Promise<T>)=>Promise<T>;
let nativeQueue:Promise<unknown>=Promise.resolve();
const web=()=>typeof window!=='undefined'&&typeof document!=='undefined';
const cross=()=> (globalThis.navigator as unknown as {locks?:{request<T>(name:string,action:()=>Promise<T>):Promise<T>}}|undefined)?.locks;
export function mixWorkspaceWritable(){return !web()||!!cross();}
const defaultLock:Lock=action=>{
 if(web()){const l=cross();if(!l)return Promise.reject(new Error('Web Locks unavailable'));return l.request('holysic.ai.mix-workspace.v1',action);}
 const next=nativeQueue.then(action,action);nativeQueue=next.catch(()=>undefined);return next;
};
export function createMixWorkspaceStore(kv:MixKv,options:{now?:()=>number;token?:()=>string;lock?:Lock;writable?:()=>boolean;retire?:(ids:readonly string[])=>Promise<void>}={}){
 const now=options.now??Date.now,lock=options.lock??defaultLock,writable=options.writable??mixWorkspaceWritable;
 const token=options.token??(()=>globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2));
 const listeners=new Set<()=>void>(); const emit=()=>{for(const f of listeners)try{f();}catch{/*observer*/}};
 const readRaw=async()=>{let raw:string|null;try{raw=await kv.getItem(MIX_WORKSPACE_KEY);}catch{return mixFail('storage');}return decodeMixWorkspace(raw);};
 const write=async(s:MixWorkspace)=>{
   const raw=JSON.stringify({version:1,recipes:s.recipes,...(s.job?{job:s.job}:{})});decodeMixWorkspace(raw);
   try{await kv.setItem(MIX_WORKSPACE_KEY,raw);}catch{return mixFail('storage');}
   emit();
 };
 const expired=(j:MixJob)=>now()>=j.expiresAt||now()<j.createdAt;
 const operation=<T>(fn:(s:MixWorkspace)=>Promise<T>)=>{
   if(!writable())return Promise.reject(new Error('Web Locks unavailable'));
   return lock(async()=>{let s=await readRaw();if(s.job && expired(s.job)){s={recipes:s.recipes};await write(s);}return fn(s);});
 };
 const revise=(j:MixJob,patch:Partial<MixJob>)=>({...j,...patch,revision:token()});
 const touch=(job:MixJob)=>Math.min(job.expiresAt,now()+MIX_LEASE_MS);
 const find=(s:MixWorkspace,id:string,revision:string,recipient?:string)=>{
    const j=s.job;if(!j || j.id!==id||j.revision!==revision||(recipient!==undefined&&j.recipient!==recipient))return mixFail('stale');return j;
 };
 const leased=(s:MixWorkspace,lease:MixJob)=>{
    const j=find(s,lease.id,lease.revision,lease.recipient);
    if(j.grantStamp!==lease.grantStamp||!j.busyUntil||j.busyUntil<=now())return mixFail('stale');return j;
 };
 const api={
   async read():Promise<MixWorkspace>{
     if(writable())return operation(async s=>s);
     const s=await readRaw();return s.job&&expired(s.job)?{recipes:s.recipes}:s;
   },
   readRecipes:async()=> (await readRaw()).recipes,
   appendRecipes(base:readonly MixRecipe[],rows:readonly MixRecipe[],guard:()=>void){
      if(!writable())return Promise.reject(new Error('Web Locks unavailable'));
      return lock(async()=>{
        const s=await readRaw();
        if(!rows.length||JSON.stringify(base)!==JSON.stringify(s.recipes))return mixFail('stale');
        if(rows.length+base.length>MIX_MAX_RECIPES)return mixFail('capacity');
        const copies=rows.map(({name,id,criteria})=>({name:mixRecipeName(name),id,criteria:mixCriteria(criteria),revision:token()}));
        guard();
        await write({...s,recipes:[...s.recipes,...copies]});
      });
   },
   pin(name:string,criteria:MixCriteria):Promise<MixRecipe>{return operation(async s=>{
      if(s.recipes.length>=MIX_MAX_RECIPES)return mixFail('capacity');
      const r={id:token(),revision:token(),name:mixRecipeName(name),criteria:mixCriteria(criteria)};
      await write({...s,recipes:[...s.recipes,r]});return r;
   });},
   edit(id:string,revision:string,name:string,criteria:MixCriteria):Promise<MixRecipe>{return operation(async s=>{
      const was=s.recipes.find(r=>r.id===id);if(!was||was.revision!==revision)return mixFail('stale');
      const next={id,name:mixRecipeName(name),criteria:mixCriteria(criteria),revision:token()};
      await write({...s,recipes:s.recipes.map(r=>r.id===id?next:r)});return next;
   });},
   deleteRecipe(id:string,revision:string):Promise<void>{return operation(async s=>{
      if(!s.recipes.some(r=>r.id===id&&r.revision===revision))return mixFail('stale');
      await options.retire?.([id]);
      await write({...s,recipes:s.recipes.filter(r=>r.id!==id)});
   });},
   start(criteria:MixCriteria,recipient:string,grantStamp:string,recipe?:{id:string;revision:string}):Promise<MixJob>{return operation(async s=>{
      if(recipe && !s.recipes.some(r=>r.id===recipe.id&&r.revision===recipe.revision))return mixFail('stale');
      if(s.job)return mixFail('busy');const createdAt=now();const job:MixJob={id:token(),revision:token(),criteria:mixCriteria(criteria),
        recipient:mixRecipient(recipient),grantStamp:mixGrantStamp(grantStamp),createdAt,expiresAt:createdAt+MIX_JOB_TTL_MS,
        stage:'collecting',candidates:[],chosenIds:[]};
      await write({...s,job});return job;
   });},
   claim(id:string,revision:string,recipient:string,grantStamp?:string):Promise<MixJob>{return operation(async s=>{
      const j=find(s,id,revision,recipient);if(grantStamp!==undefined && j.grantStamp!==grantStamp)return mixFail('stale');
      if((j.stage==='ready'||j.stage==='saving')||(j.busyUntil&&j.busyUntil>now()))return mixFail('busy');
      const job=revise(j,{busyUntil:touch(j)});await write({...s,job});return job;
   });},
   claimReady(ready:MixJob):Promise<MixJob>{return operation(async s=>{
      const j=find(s,ready.id,ready.revision,ready.recipient);
      if(j.stage!=='ready'||j.grantStamp!==ready.grantStamp||(j.busyUntil && j.busyUntil>now()))return mixFail('stale');
      const job=revise(j,{busyUntil:touch(j)});await write({...s,job});return job;
   });},
   assertCurrent(lease:MixJob):Promise<void>{return operation(async s=>{leased(s,lease);});},
   collected(lease:MixJob,rows:readonly MixPublicTrack[]):Promise<MixJob>{return operation(async s=>{
      const j=leased(s,lease);if(j.stage!=='collecting')return mixFail('stale');
      const candidates=mixCandidates(rows);if(candidates.length<j.criteria.count)return mixFail('invalid');
      const job=revise(j,{stage:'ranking',candidates,busyUntil:touch(j)});await write({...s,job});return job;
   });},
   /** Local review only. Validate fresh, canonical rows and write once under the same lock;
    * a failed check/write leaves the original stage, revision and selection intact. */
   select(expected:MixJob,ids:readonly number[],authorize:(canonical:MixJob)=>Promise<()=>void>):Promise<MixJob>{
     const ordered=Array.isArray(ids)?[...ids]:[];
     return operation(async s=>{
       const j=find(s,expected.id,expected.revision,expected.recipient);
       if(j.grantStamp!==expected.grantStamp||j.stage!==expected.stage||(j.stage!=='ranking'&&j.stage!=='ready'))return mixFail('stale');
       if(j.busyUntil&&j.busyUntil>now())return mixFail('busy');
       const chosenIds=mixSelection(ordered,j.candidates,j.criteria.count);
       const finalCheck=await authorize(j);
       finalCheck();
       if(expired(j))return mixFail('expired');
       const job=revise(j,{stage:'ready',chosenIds,busyUntil:undefined});
       await write({...s,job});return job;
     });
   },
   ranked(lease:MixJob,ids:readonly number[]):Promise<MixJob>{return operation(async s=>{
      const j=leased(s,lease);if(j.stage!=='ranking')return mixFail('stale');
      const chosenIds=mixSelection(ids,j.candidates,j.criteria.count);
      const job=revise(j,{stage:'ready',chosenIds,busyUntil:undefined});await write({...s,job});return job;
   });},
   release(lease:MixJob):Promise<MixJob>{return operation(async s=>{
      const j=leased(s,lease);const job=revise(j,{busyUntil:undefined});await write({...s,job});return job;
   });},
   discard(id:string,revision:string):Promise<void>{return operation(async s=>{find(s,id,revision);await write({recipes:s.recipes});});},
   async invalidateJob():Promise<void>{
      if(!writable()){if(!(await readRaw()).job)return;return mixFail('unavailable');}
      await operation(async s=>{if(s.job)await write({recipes:s.recipes});});
   },
   // 'false' MUST mean the music owner verified that no write occurred. A thrown exception is
   // ambiguous (e.g. storage committed just before the app died). Never replay it, even if the
   // person subsequently deletes the playlist from their music library.
   accept(ready:MixJob,apply:(jobId:string,canonical:MixJob)=>Promise<boolean>):Promise<void>{return operation(async s=>{
      const j=find(s,ready.id,ready.revision,ready.recipient);if(j.stage!=='ready'||j.grantStamp!==ready.grantStamp||(j.busyUntil && j.busyUntil<=now()))return mixFail('stale');
      const saving=revise(j,{stage:'saving',busyUntil:undefined});await write({...s,job:saving});
      if(expired(saving))return mixFail('expired');
      const applied=await apply(j.id,saving);
      if(applied===false){await write({...s,job:revise(j,{stage:'ready',busyUntil:undefined})});return mixFail('storage');}
      if(applied!==true)return mixFail('storage');
      await write({recipes:s.recipes});
   });},
   async clearAll():Promise<void>{
      const remove=async()=>{
        if(options.retire){
          const old=await readRaw().catch(()=>undefined);
          if(old)await options.retire(old.recipes.map(r=>r.id));
        }
        try{await kv.removeItem(MIX_WORKSPACE_KEY);}catch{return mixFail('storage');}emit();};
      // Unlocked browsers may only remove the entire key (never a read/modify/write).
      if(!writable())await remove();else await lock(remove);
   },
   subscribe(f:()=>void):()=>void{
      listeners.add(f);const handler=(e:StorageEvent)=>{if(e.key===MIX_WORKSPACE_KEY||e.key===null)f();};
      const offExternal=onMixStorageEvent(handler);
      return ()=>{listeners.delete(f);offExternal();};
   },
 };
 return api;
}
export const mixWorkspaceStore=createMixWorkspaceStore(AsyncStorage,{retire:ids=>markForgotten('recipes',ids)});
