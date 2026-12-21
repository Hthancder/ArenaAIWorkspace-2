// Process-scoped, interactive work only. Navigating/unmounting a view never starts or stops work.
let active:AbortController|undefined;
const observers=new Set<()=>void>();
function notify(){for(const f of observers)try{f();}catch{/* UI observer */}}
export const mixRunOwner={
 running:()=>!!active,
 stop(){active?.abort();},
 stopIf(signal:AbortSignal){if(active?.signal===signal)active.abort();},
 subscribe(f:()=>void){observers.add(f);return ()=>{observers.delete(f);};},
 async run<T>(operation:(signal:AbortSignal)=>Promise<T>,explicitSignal?:AbortSignal):Promise<T>{
   if(active)throw Error('mix_busy');
   if(explicitSignal?.aborted)throw Error('mix_cancelled');
   const controller=new AbortController();active=controller;
   const stop=()=>controller.abort();explicitSignal?.addEventListener('abort',stop,{once:true});notify();
   try{return await operation(controller.signal);}finally{
     explicitSignal?.removeEventListener('abort',stop);if(active===controller){active=undefined;notify();}
   }
 },
};
