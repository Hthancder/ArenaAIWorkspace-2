import { djWebFetch } from './djWebFetch';
import {publicMusicSites,projectArticles,webPhrase,readWebJson,type Article} from './djWebResearch';
import { invalidateDjWebSources,registerDjWebSources,type DjWebReason,type DjWebReceipt } from './djWebSources';

// This grant is deliberately not part of the saved DJ prompt or catalogue grants.
// The key is local to a running app/tab and never becomes tool input, history or state on disk.
type Recipient = { readonly baseUrl:string; readonly apiFormat:string; readonly modelId?:string };
type Grant = { readonly mode:'search'|'read'; readonly recipient:string; readonly signal:AbortSignal };
type Request = { readonly query:string; readonly read:boolean; decide(yes:boolean):void };
let session: { grant: Grant; key:string; controller: AbortController } | undefined;
let pending: Request | undefined;
const listeners = new Set<() => void>();
export function subscribeDjWebRequest(fn:()=>void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
function changed(){ for(const notify of listeners)notify(); }
export function currentDjWebRequest(){ return pending; }
export function currentDjWebMode(){ return session?.grant.mode; }
function recipient(config: Recipient){ return JSON.stringify([config.baseUrl,config.apiFormat,config.modelId]); }
export function djWebGrant(config:Recipient|undefined){
  return config && session?.grant.recipient===recipient(config) ? session.grant : undefined;
}
export function disableDjWeb(){
  const previous=session;
  session=undefined;
  previous?.controller.abort();
  pending?.decide(false);
  invalidateDjWebSources();
  changed();
}
export function validDjWebKey(key:string){ return /^tvly-[a-zA-Z0-9_-]{8,150}$/.test(key.trim()); }
export function enableDjWeb(config:Recipient,key:string,read:boolean){
  if(!validDjWebKey(key)||!config.modelId||!config.baseUrl.startsWith('https://'))return false;
  disableDjWeb();
  const controller = new AbortController();
  session={controller,key:key.trim(),grant:Object.freeze({mode:read?'read':'search',recipient:recipient(config),signal:controller.signal})};
  changed();
  return true;
}
function confirmDjWeb(grant:Grant,query:string,signal:AbortSignal):Promise<boolean>{
  if(pending||session?.grant!==grant||signal.aborted)return Promise.resolve(false);
  return new Promise(resolve=>{
    const stop=()=>request.decide(false);
    const timer=setTimeout(stop,45_000);
    const request: Request={query,read:grant.mode==='read',decide(yes){
      if(pending!==request)return;
      pending=undefined;
      clearTimeout(timer);
      signal.removeEventListener('abort',stop);
      grant.signal.removeEventListener('abort',stop);
      resolve(yes&&session?.grant===grant&&!signal.aborted);
      changed();
    }};
    pending=request;
    signal.addEventListener('abort',stop);
    grant.signal.addEventListener('abort',stop);
    changed();
  });
}
// The only authenticated transport path: two fixed paths, never a URL,
// headers, body, credentials or redirects chosen by the model.
function sendDjWeb(grant:Grant,operation:'search'|'extract',term:string,signal:AbortSignal){
  if(!session || session.grant!==grant || signal.aborted || (operation==='extract'&&grant.mode!=='read'))throw Error('Revoked');
  const search=operation==='search';
  return djWebFetch(search?'https://api.tavily.com/search':'https://api.tavily.com/extract',{
    method:'POST',signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.key},
    body:JSON.stringify(search ? {query:term,search_depth:'basic',topic:'general',max_results:4,include_domains:publicMusicSites,
      include_images:false,include_answer:false,include_raw_content:false,auto_parameters:false} :
      {urls:[term],format:'text',extract_depth:'basic',include_images:false,timeout:10}),
  });
}
if(typeof window!=='undefined' && typeof window.addEventListener==='function'){
  window.addEventListener('storage',event=>{
    if(session && (event.key===null||/@holysic\/ai\/(?:settings|custom_provider)_v1$/.test(event.key)))disableDjWeb();
  });
}

const empty=(reason?:DjWebReason):DjWebReceipt=>reason?{status:'unavailable',sources:[],reason}:{status:'empty',sources:[]};
export function createDjWebRun(grant:Grant,message:string,assertCurrent:()=>Promise<void>){
  let searched=false,read=false,approved=false;
  let results:Article[]=[];
  return {
    get active(){return searched;},
    async execute(kind:'search'|'read',value:string,signal:AbortSignal):Promise<DjWebReceipt>{
      const search=kind==='search';
      if(search ? searched : read||grant.mode!=='read'||!approved)return empty('limits');
      if(search)searched=true; else read=true;
      const selected=search?undefined:results.find(a=>a.source.id===value);
      const term=search?webPhrase(value,message):selected?.url;
      if(!term)return empty('invalid');
      const stillCurrent=async()=>{
        if(signal.aborted||grant.signal.aborted)throw {code:'cancelled'};
        await assertCurrent();
        if(signal.aborted||grant.signal.aborted)throw {code:'cancelled'};
      };
      await stillCurrent();
      if(search){
        if(!await confirmDjWeb(grant,term,signal))return empty('denied');
        approved=true;
      }
      // A dialog may have been open while the provider or consent changed.
      await stillCurrent();
      if(typeof navigator!=='undefined'&&navigator.onLine===false)return empty('offline');
      const controller=new AbortController();
      const stop=()=>controller.abort();
      const timer=setTimeout(stop,15_000);
      grant.signal.addEventListener('abort',stop);
      signal.addEventListener('abort',stop);
      let rows:Article[];
      try{
        const response=await sendDjWeb(grant,search?'search':'extract',term,controller.signal);
        if(!response.ok){
          void response.body?.cancel().catch(()=>{});
          return empty([401,403].includes(response.status)?'key':[429,432,433].includes(response.status)?'quota':'unreachable');
        }
        rows=projectArticles(await readWebJson(response),selected);
      }catch(e){
        if(signal.aborted||grant.signal.aborted)throw {code:'cancelled'};
        const reason=(e as Error)?.message;
        const expired=controller.signal.aborted;
        stop(); // cancel an unread, oversized or malformed body too
        return empty(expired?'timeout':reason==='oversize'||reason==='invalid'?reason:'unreachable');
      }finally{
        clearTimeout(timer);
        grant.signal.removeEventListener('abort',stop);
        signal.removeEventListener('abort',stop);
      }
      await stillCurrent();
      if(controller.signal.aborted)return empty('timeout');
      if(!search&&!rows.length)return empty('invalid');
      if(search)results=rows;
      return registerDjWebSources(rows);
    },
  };
}
