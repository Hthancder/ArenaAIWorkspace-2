// Interactive recipe stages only. No notes, chat, existing playlists or device playback state
// are accepted by these APIs. The caller checkpoints the result of each successful stage.
import type { Track } from '../../types/music';
import {validMixOccasion,type MixCriteria,type MixPublicTrack} from './mixWorkspace';

const VIBES=new Set(['jazz','acoustic','ambient','classical','electronic','soul']);
export type MixGuard=()=>Promise<void>;
function fail(reason:string):never {throw new Error(reason);}
function criteriaOnly(input:MixCriteria):MixCriteria{
  if(!input||!VIBES.has(input.vibe)||!Number.isInteger(input.count)||input.count<3||input.count>8)fail('mix_invalid_criteria');
  if(input.minutes!==undefined&&![10,15,20,30].includes(input.minutes))fail('mix_invalid_criteria');
  if(input.occasion!==undefined&&!validMixOccasion(input.occasion))fail('mix_invalid_criteria');
  return {vibe:input.vibe,count:input.count,...(input.minutes?{minutes:input.minutes}:{}),...(input.occasion?{occasion:input.occasion}:{})};
}
function label(raw:unknown):string|undefined {
  if(typeof raw!=='string'||raw.length>160||/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(raw))return;
  // Labels only: never treat a filesystem path, credential, URL or address as a display label.
  if(/(?:[a-z][a-z0-9+.-]*:\/\/|(?:^|\s)[~/]\/|(?:^|\s)\/[a-z0-9]|[a-z]:\\|\\\\|www\.|[\w.%-]+@[\w.-]+\.[a-z]{2,}|\b(?:bearer\s|sk-[\w-]{8,}))/i.test(raw))return;
  const s=raw.normalize('NFC').trim().replace(/\s+/g,' ');
  return s&&s.length<=100?s:undefined;
}
const validId=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const validTime=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>0&&v<=86400;
function onlyRow(row:MixPublicTrack):MixPublicTrack {
  if(!row||!validId(row.id)||!label(row.title)||!label(row.artist)||(row.durationSec!==undefined&&!validTime(row.durationSec)))fail('mix_invalid_track');
  return {id:row.id,title:label(row.title)!,artist:label(row.artist)!,...(row.durationSec?{durationSec:row.durationSec}:{})};
}
function extract(raw:any):MixPublicTrack|undefined {
  if(!raw||raw.wrapperType!=='track'||raw.kind!=='song'||!validId(raw.trackId))return;
  const title=label(raw.trackName),artist=label(raw.artistName); if(!title||!artist)return;
  const d=typeof raw.trackTimeMillis==='number'?Math.round(raw.trackTimeMillis/1000):0;
  return {id:raw.trackId,title,artist,...(validTime(d)?{durationSec:d}:{}),...(previewUrl(raw.previewUrl)?{hasSample:true}:{})};
}
async function checkpoint(signal:AbortSignal,guard:MixGuard){
  if(signal.aborted)fail('mix_aborted');await guard();if(signal.aborted)fail('mix_aborted');
}
async function apple(url:string,signal:AbortSignal,guard:MixGuard):Promise<unknown[]>{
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
export async function collectMixRecipe(criteria:MixCriteria,signal:AbortSignal,guard:MixGuard):Promise<MixPublicTrack[]>{
  const c=criteriaOnly(criteria);
  const rows=await apple('https://itunes.apple.com/search?term='+c.vibe+'&entity=song&media=music&country=VN&limit=24',signal,guard);
  const seen=new Set<number>(),result:MixPublicTrack[]=[];
  for(const raw of rows){const t=extract(raw);if(!t||seen.has(t.id))continue;seen.add(t.id);result.push(t);if(result.length===24)break;}
  return result;
}
function boundedRows(rows:readonly MixPublicTrack[],limit=24):MixPublicTrack[]{
  if(!Array.isArray(rows)||!rows.length||rows.length>limit)fail('mix_invalid_tracks');
  const out=rows.map(onlyRow);if(new Set(out.map(r=>r.id)).size!==out.length)fail('mix_duplicate_track');return out;
}
export function mixRankPayload(criteria:MixCriteria,rows:readonly MixPublicTrack[]){
  const c=criteriaOnly(criteria),safe=boundedRows(rows);
  if(safe.length<c.count)fail('mix_insufficient_candidates');
  return {...c,tracks:safe.map((t,i)=>({position:i+1,title:t.title,artist:t.artist,...(t.durationSec?{durationSec:t.durationSec}:{})}))};
}
export function chosenMixIds(output:unknown,count:number,rows:readonly MixPublicTrack[]):number[]{
  const value=output as {positions?:unknown};
  if(!value||typeof value!=='object'||Object.keys(value).length!==1||!Array.isArray(value.positions)||value.positions.length!==count||
    new Set(value.positions).size!==count||value.positions.some(p=>!Number.isInteger(p)||p<1||p>rows.length))fail('mix_invalid_ranking');
  return value.positions.map(p=>rows[p-1].id);
}
/** Depth <=8, at most C(24,8)=735471 bounded subsets. Fixed criteria: avoid missing
 * durations first, then minimize known-duration variance; exact ties retain rank. */
export function finalizeMixDuration(rows:readonly MixPublicTrack[],ranked:readonly number[],minutes?:number):number[]{
  if(!minutes)return [...ranked];
  const wanted=ranked.length;
  const ids=[...ranked,...rows.filter(t=>!ranked.includes(t.id)).map(t=>t.id)];
  const durations=ids.map(id=>rows.find(t=>t.id===id)?.durationSec??0);
  let best:number[]=[],unknowns=Infinity,difference=Infinity;
  const stack:number[]=[];
  function visit(start:number,seconds:number,missing:number){
    if(stack.length===wanted){
      const gap=Math.abs(minutes!*60-seconds);
      if(missing<unknowns||missing===unknowns&&gap<difference){best=[...stack];unknowns=missing;difference=gap;}
      return;
    }
    for(let i=start;i<=ids.length-(wanted-stack.length);i++){
      const unknown=missing+(durations[i]?0:1);if(unknown>unknowns)continue;
      stack.push(ids[i]);visit(i+1,seconds+durations[i],unknown);stack.pop();
      if(unknowns===0&&difference===0)return;
    }
  }
  visit(0,0,0);return best;
}
export async function checkMixRecipeGrant(recipient?:string,stamp?:string){
  const runtime:typeof import('../ai/appRuntime')=require('../ai/appRuntime');return runtime.currentMixRecipeGrant(recipient,stamp);
}
export async function rankMixRecipe(criteria:MixCriteria,rows:readonly MixPublicTrack[],recipient:string,stamp:string,signal:AbortSignal,guard:MixGuard):Promise<number[]>{
  const safe=boundedRows(rows),payload=mixRankPayload(criteria,safe);
  const runtime:typeof import('../ai/appRuntime')=require('../ai/appRuntime');
  const answer=await runtime.sendMixRecipeRank(criteria,safe,recipient,stamp,signal,guard);
  await checkpoint(signal,guard);return finalizeMixDuration(safe,chosenMixIds(answer,payload.count,safe),payload.minutes);
}
export function previewUrl(raw:unknown):string|undefined {
  if(typeof raw!=='string'||raw.length>2000)return;
  try{const u=new URL(raw);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&
    /(?:^|\.)(?:itunes\.apple\.com|mzstatic\.com)$/.test(u.hostname)&&/\.(m4a|aac|mp3)$/i.test(u.pathname))return u.href;}catch{}
}
/** One reviewed public identity failed before any library mutation. The UI must resolve
 * display text from its still-authorized current job, never from an error/persisted note. */
export class MixUnavailableTrackError extends Error {
  constructor(readonly trackId:number){super('mix_unavailable_track');this.name='MixUnavailableTrackError';}
}
export async function resolveMixRecipeTracks(rows:readonly MixPublicTrack[],signal:AbortSignal,guard:MixGuard,
  purpose:'playlist'|'sample'='playlist'):Promise<Track[]>{
  const safe=boundedRows(rows,8);
  const records=await apple('https://itunes.apple.com/lookup?id='+encodeURIComponent(safe.map(t=>t.id).join(','))+'&entity=song&country=VN',signal,guard);
  return safe.map(t=>{
    const matches=records.filter((r:any)=>r?.trackId===t.id&&r?.wrapperType==='track'&&r?.kind==='song');
    if(matches.length!==1)throw new MixUnavailableTrackError(t.id);
    const raw=matches[0] as Record<string,unknown>,found=extract(raw),streamUrl=previewUrl(raw.previewUrl);
    // A catalogue identity and a sample license are different facts. The ordinary music
    // library supports iTunes tracks without streamUrl; the normal player resolves its
    // allowed sources only on a separate Play. Never persist an untrusted supplied URL.
    const noSample=raw.previewUrl===undefined||raw.previewUrl===null||raw.previewUrl==='';
    if(!found||found.title!==t.title||found.artist!==t.artist||found.durationSec!==t.durationSec||
      (!streamUrl&&(purpose==='sample'||!noSample)))throw new MixUnavailableTrackError(t.id);
    return {id:'itunes-'+t.id,title:t.title,artist:t.artist,artists:[t.artist],artworkUrl:'',source:'itunes',durationSec:t.durationSec??0,
      ...(streamUrl?{streamUrl}:{}),...(!t.durationSec?{durationEstimated:true}:{}),...(raw.trackExplicitness==='explicit'?{explicit:true}:{})};
  });
}
