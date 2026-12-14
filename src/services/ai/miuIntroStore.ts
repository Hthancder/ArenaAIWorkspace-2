// A checkpoint is not a permission. In particular, pending does NOT authorize
// a retry. One CAS for all tabs; a separate lease spans the one user-paid POST.
import {appDurable} from '../storage/store';
import {onMixStorageEvent} from '../ai-dj/mixStorageEvents';
import {roleKey} from '../ai-dj/roles';
import {validIntroRecord,type IntroBody,type IntroRecord} from './miuIntro';

export const MIU_INTRO_KEY='@holysic/ai/miu_intro_v1';
const transaction='holysic.miu.intro',sendLease=transaction+'.send';
const web=()=>typeof document!=='undefined'&&typeof window!=='undefined';
const listeners=new Set<()=>void>();
let worker:AbortController|undefined;
let serial:Promise<unknown>=Promise.resolve();
export const staleIntro=()=>Object.assign(new Error('Miu intro changed'),{code:'intro_changed'});
const notify=()=>listeners.forEach(fn=>fn());
export function watchMiuIntro(fn:()=>void){
  const stop=onMixStorageEvent(e=>{if(!e.key||e.key===MIU_INTRO_KEY)fn();});
  listeners.add(fn);
  return ()=>{listeners.delete(fn);stop();};
}
export async function readMiuIntro():Promise<IntroRecord|undefined>{
  const r=await appDurable.read<IntroRecord|undefined>(MIU_INTRO_KEY,{fallback:undefined,validate:validIntroRecord,primaryOnly:true});
  if(r.source==='empty')return;
  if(r.source!=='stored'||!validIntroRecord(r.value))throw Error('Cannot read intro');
  return r.value;
}
async function exclusive<T>(fn:()=>Promise<T>,clear=false):Promise<T>{
  if(web()){
    if(typeof globalThis.navigator?.locks?.request==='function')return await navigator.locks.request(transaction,fn);
    if(!clear)throw Error('Cannot lock intro');
  }
  const next=serial.then(fn,fn);
  serial=next.catch(()=>undefined);
  return next;
}
export function introTransaction<T>(expected:string|undefined,fn:(write:(scope:string,body:IntroBody)=>Promise<IntroRecord>)=>Promise<T>){
  return exclusive(async()=>{
    if((await readMiuIntro())?.revision!==expected)throw staleIntro();
    return fn(async(scope,body)=>{
      const record:IntroRecord={version:1,revision:roleKey(),scope,body};
      if(!validIntroRecord(record)||!await appDurable.writeChecked(MIU_INTRO_KEY,record)||
        (await readMiuIntro())?.revision!==record.revision)throw Error('Cannot save intro');
      notify();
      return record;
    });
  });
}
export async function withIntroDelivery<T>(controller:AbortController,fn:()=>Promise<T>):Promise<T>{
  const start=async()=>{
    if(worker||controller.signal.aborted)throw staleIntro();
    worker=controller;
    try{return await fn();}
    finally{worker=undefined;notify();}
  };
  if(!web())return start();
  if(!globalThis.navigator?.locks?.request)return Promise.reject(Error('Cannot lock delivery'));
  return await navigator.locks.request(sendLease,{ifAvailable:true},lock=>{
    if(!lock)throw Object.assign(Error('Miu intro in use'),{code:'intro_active'});
    return start();
  });
}
export async function introSending(){
  if(worker)return true;
  if(!web()||!globalThis.navigator?.locks?.query)return false;
  const list=await navigator.locks.query();
  return !!list.held?.some(lock=>lock.name===sendLease);
}
export async function clearMiuIntro():Promise<void>{
  worker?.abort();
  return exclusive(async()=>{
    for(const suffix of ['::bak','::corrupt','']){
      if(!await appDurable.removeChecked(MIU_INTRO_KEY+suffix))throw Error('Cannot erase intro');
    }
    notify();
  },true);
}
