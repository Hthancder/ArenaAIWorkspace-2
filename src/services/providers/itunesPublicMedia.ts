// The same bounded public catalogue request and host-limited preview URL validator are
// used by mix recipes and recovered recordings. No credentials or title search fallback.
import type {Track} from '../../types/music';
type Guard=()=>Promise<void>;
function fail(reason:string):never{throw Error(reason);}
async function checkpoint(signal:AbortSignal,guard:Guard){
  if(signal.aborted)fail('mix_aborted');await guard();if(signal.aborted)fail('mix_aborted');
}
export async function readAppleRows(url:string,signal:AbortSignal,guard:Guard):Promise<unknown[]>{
  await checkpoint(signal,guard);
  const ctrl=new AbortController(),stop=()=>ctrl.abort();
  signal.addEventListener('abort',stop,{once:true});const timeout=setTimeout(stop,12000);
  try{
    const res=await fetch(url,{signal:ctrl.signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!res.ok||Number(res.headers.get('content-length'))>512000)fail('mix_catalogue_unavailable');
    const max=512000;let body='';
    if(res.body&&typeof res.body.getReader==='function'&&typeof TextDecoder!=='undefined'){
      const reader=res.body.getReader(),decoder=new TextDecoder();let size=0;
      try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
        if(size>max){await reader.cancel();fail('mix_catalogue_oversize');}body+=decoder.decode(value,{stream:true});}body+=decoder.decode();}
      finally{reader.releaseLock();}
    }else{body=await res.text();if(body.length>max)fail('mix_catalogue_oversize');}
    const data=JSON.parse(body);if(!Array.isArray(data?.results))fail('mix_catalogue_unavailable');
    await checkpoint(signal,guard);return data.results.slice(0,48);
  }finally{clearTimeout(timeout);signal.removeEventListener('abort',stop);}
}
export function previewUrl(raw:unknown):string|undefined {
  if(typeof raw!=='string'||raw.length>2000)return;
  try{const u=new URL(raw);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&
    /(?:^|\.)(?:itunes\.apple\.com|mzstatic\.com)$/.test(u.hostname)&&/\.(m4a|aac|mp3)$/i.test(u.pathname))return u.href;}catch{}
}

export async function restoredAppleSample(t:Track,signal:AbortSignal,guard:Guard=async()=>{}):Promise<string|undefined>{
  const id=t.source==='itunes'&&/^itunes-([1-9]\d{0,15})$/.exec(t.id)?.[1];
  if(!id||!Number.isSafeInteger(Number(id)))return;
  const rows=await readAppleRows('https://itunes.apple.com/lookup?id='+id+'&entity=song&country=VN',signal,guard);
  const matches=rows.filter((r:any)=>r?.trackId===Number(id)&&r.wrapperType==='track'&&r.kind==='song');
  if(matches.length!==1)return;
  const r=matches[0] as Record<string,unknown>;
  if(r.trackName!==t.title||r.artistName!==t.artist||(t.album&&r.collectionName!==t.album)||
    (t.albumId&&String(r.collectionId)!==t.albumId)||(t.artistId&&String(r.artistId)!==t.artistId))return;
  if(!t.durationEstimated&&t.durationSec>0&&(typeof r.trackTimeMillis!=='number'||
    Math.max(15,Math.round(r.trackTimeMillis/1000))!==t.durationSec))return;
  if(t.explicit!==undefined&&(t.explicit?r.trackExplicitness!=='explicit':
    !['notExplicit','cleaned-explicit','cleaned-explicit-content'].includes(String(r.trackExplicitness))))return;
  return previewUrl(r.previewUrl);
}
