/** Per-mounted-chat presentation. A recovery checkpoint can only read already-published text. */
export function chatStreamPresentation(schedule=(f:()=>void)=>setTimeout(f,75),cancel=(h:ReturnType<typeof setTimeout>)=>clearTimeout(h)){
 let raw='',published='',checkpoint='',version=0,timer:ReturnType<typeof setTimeout>|undefined,visible=true;
 const subscribers=new Set<()=>void>();
 const notify=(text:string)=>{if(text===published)return;published=text;subscribers.forEach(f=>f());};
 const fence=()=>{++version;if(timer!==undefined)cancel(timer);timer=undefined;};
 const tick=()=>{if(!visible||timer!==undefined||raw===published)return;const v=version;
   timer=schedule(()=>{if(v!==version)return;timer=undefined;if(visible){checkpoint=raw;notify(raw);}});};
 return {
   subscribe:(f:()=>void)=>{subscribers.add(f);return ()=>{subscribers.delete(f);};},get:()=>published,
   append(chunk:string){if(!chunk||raw.length>=32768)return;raw+=chunk.slice(0,32768-raw.length);tick();},
   checkpoint:()=>checkpoint,
   clear(){fence();raw='';checkpoint='';notify('');},
   show(on:boolean){if(on===visible)return;fence();visible=on;if(on)tick();else notify('');},
 };
}
