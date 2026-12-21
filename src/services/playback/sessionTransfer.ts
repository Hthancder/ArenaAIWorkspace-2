import {queueWork} from './queueReplacement';
// Single writer for manual transfers (resume or open paused). The durable resume key always contains
// exactly one complete, bootable snapshot: A while preparing, B once committed.
export type Outcome = 'opened'|'changed'|'unavailable'|'timer'|'cancelled'|'disk'|'uncertain'|'range'|'missing'|'damaged'|'unknownSource';
export type Phase = 'checking'|'saving'|'committing';
export interface Rotation {ticket:string;settle:(committed:boolean)=>Promise<void>}
export interface TransferControls {
  signal: AbortSignal;
  play?:boolean;
  stage: (phase:Phase)=>void;
  valid: ()=>boolean;
  verify: ()=>Promise<void>;
  keep?: ()=>Promise<Rotation|void>;
  // A user confirmation belongs to its original outgoing owner. Only a
  // freshly checked automatic keep can transfer to another linked owner.
  rebase?: (owner:{queue:import('../../types/music').Track[];queueIndex:number;token:number})=>boolean;
  automatic?:boolean;
  accepted?: number[];
  reviewMissing?: (indices:number[])=>void;
}
export interface Transfer extends TransferControls {
  id:string;
  remember:boolean;
  check:()=>Outcome|undefined;
  probe:(signal:AbortSignal)=>Promise<Outcome|undefined>;
  inherit?:()=>void;
  checkpoint:(phase:'prepared'|'committed'|'restored',receipt?:string)=>Promise<boolean>;
  arm?:(signal:AbortSignal)=>Promise<Outcome|undefined>;
  publish:()=>void;
}

export function createSessionTransfer(){
  type Job={request:Transfer;controller:AbortController;promise:Promise<Outcome>;resolve:(o:Outcome)=>void;reject:(e:unknown)=>void};
  let active:Job|undefined, waiting:Job|undefined, exclusive=false;

  async function execute({request:r,controller}:Job):Promise<Outcome>{
    const abort=()=>controller.abort();
    const guard=():Outcome|undefined=>controller.signal.aborted||r.signal.aborted?'cancelled':
      !r.valid()?'changed':r.check();
    r.signal.addEventListener('abort',abort);
    let attempted=false, published=false;
    let rotation:Rotation|void=undefined;
    let release:(()=>void)|undefined;
    async function restore(reason:Outcome):Promise<Outcome>{
      if(attempted){
        try { if(!await r.checkpoint('restored'))return 'uncertain'; }
        catch { return 'uncertain'; }
      }
      return reason;
    }
    try{
      let issue=guard();
      if(issue)return issue;
      release=queueWork.hold();
      r.stage('checking');
      await r.verify();
      issue=guard();
      if(issue)return issue;
      const unavailable=await r.probe(controller.signal).catch(()=>'unavailable' as const);
      issue=guard()||unavailable;
      if(issue)return issue;
      if(r.keep&&!r.automatic){
        r.stage('saving');
        await r.keep();
        issue=guard();
        if(issue)return issue;
      }
      if(r.remember){
        r.stage('saving');
        if(!await r.checkpoint('prepared'))return 'disk';
        issue=guard();
        if(issue)return issue;
      }
      await r.verify();
      issue=guard();
      if(issue)return issue;
      if(r.arm){
        r.stage('checking');
        const problem=await r.arm(controller.signal);
        issue=guard()||problem;
        if(issue)return issue;
        // Media readiness may take seconds. Another window can have removed
        // this exact slot while the decoder was waiting.
        await r.verify();
        issue=guard();
        if(issue)return issue;
      }
      // Never rotate a slot for a source that could not be armed.
      if(r.keep&&r.automatic){
        if(!r.remember)return 'changed';
        r.stage('saving');
        rotation=await r.keep();
        await r.verify();
        issue=guard();
        if(issue)return issue;
      }
      exclusive=true;
      r.stage('committing');
      if(r.remember){
        attempted=true;
        if(!await r.checkpoint('committed',rotation?.ticket))return await restore('disk');
        // The destination can be deleted during the checked write, too.
        await r.verify();
        issue=guard();
        if(issue)return await restore(issue);
      }
      // No async boundary or further selection after the final owner check.
      r.publish();
      published=true;
      return 'opened';
    }catch(error){
      if(attempted)return await restore('disk');
      throw error;
    }finally{
      try { if(rotation)await rotation.settle(published); }
      catch { return 'uncertain' }
      finally{
        release?.();
        r.signal.removeEventListener('abort',abort);
      }
    }
  }
  function begin(job:Job){
    active=job;
    function drain(opened:boolean){
      exclusive=false;
      active=undefined;
      const next=waiting;
      waiting=undefined;
      if(next){
        try{
          if(opened)next.request.inherit?.();
          begin(next);
        }catch(e){next.reject(e)}
      }
    }
    void execute(job).then(result=>{
      drain(result==='opened');
      job.resolve(result);
    },error=>{drain(false);job.reject(error)});
  }
  function run(request:Transfer){
    if(waiting?.request.id===request.id)return waiting.promise;
    if(active?.request.id===request.id&&!active.controller.signal.aborted){
      // Selecting B again during its commit supersedes a queued C, not B.
      waiting?.resolve('cancelled');waiting=undefined;
      return active.promise;
    }
    let resolve!:Job['resolve'],reject!:Job['reject'];
    const promise=new Promise<Outcome>((yes,no)=>{resolve=yes;reject=no});
    const job={request,controller:new AbortController(),promise,resolve,reject};
    if(!active)begin(job);
    else{
      waiting?.resolve('cancelled');
      waiting=job;
      if(!exclusive)active.controller.abort();
    }
    return promise;
  }
  return {run,busy:()=>!!active};
}

// For cached web files, force decoder readiness without using the main player,
// requesting audio focus, attaching to the media session or ever calling play().
export function inspectBlob(uri:string,offset:number,signal:AbortSignal):Promise<Outcome|undefined>{
  if(signal.aborted)return Promise.resolve('cancelled');
  if(!uri.startsWith('blob:')||typeof Audio==='undefined')return Promise.resolve('unavailable');
  return new Promise(resolve=>{
    const el=new Audio();
    const timer=setTimeout(()=>finish('unavailable'),8000);
    const abort=()=>finish('cancelled');
    function finish(result?:Outcome){
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      el.oncanplay=el.onerror=null;
      el.removeAttribute('src');
      el.load();
      resolve(result);
    }
    el.muted=true;
    el.preload='auto';
    el.onerror=()=>finish('damaged');
    el.oncanplay=()=>{
      if(!Number.isFinite(el.duration)||el.duration<=0)return finish('damaged');
      finish(offset>=el.duration?'range':undefined);
    };
    signal.addEventListener('abort',abort);
    el.src=uri;
    el.load();
  });
}

// Skip unbound files/stations in the working copy only, after review of this exact set.
// Remap by occurrence index. Recording IDs can legitimately repeat.
export function reviewRows<T>(source:T[],index:number,unbound:(t:T)=>boolean,accepted?:number[]){
  const missing:number[]=[];
  const rows:T[]=[];
  let cursor=-1;
  source.forEach((t,i)=>{
    if(unbound(t)){missing.push(i);return}
    if(index===i)cursor=rows.length;
    rows.push(t);
  });
  const reviewed=missing.length===0||
    (accepted?.length===missing.length&&missing.every((n,i)=>n===accepted[i]));
  return {missing,rows,cursor,reviewed};
}
