// Device-only data for ONE exact unfinished catalogue goal. Never pass this object to a
// provider, use it to recover a write, or treat a stored model message as a checkpoint.
import type {Track} from '../../types/music';
import {sha256Hex} from '../crypto/sha2';
import {AI_DJ_CATALOG_SOURCES,type AiDjCatalogSource} from './catalogSearch';
import type {DjPartialGoal} from './partialGoal';
import {aiDjQueueGoal,selectAiDjGoalTracks} from './queueGoal';

interface KeptRecording {
  readonly id:string; readonly title:string; readonly artist:string; readonly durationSec:number;
  readonly album?:string; readonly albumId?:string; readonly artistId?:string; readonly genre?:string;
  readonly releaseYear?:number; readonly isrc?:string; readonly estimated?:true; readonly explicit?:boolean;
}
export interface DjGoalCheckpoint {
  readonly version:1;
  readonly requestIndex:number; readonly target:number;
  readonly sources:readonly AiDjCatalogSource[]; readonly rows:readonly KeptRecording[];
  /** Detect wrong owner/request/authority, changed grant scope and accidental corruption;
   * this is not a secret or an authentication mechanism for an untrusted device. */
  readonly stamp:string;
}
interface CurrentGoal {
  sessionId:string; requestIndex:number; request:string; authority:string;
  sources:readonly string[]; blocked:(t:Track)=>boolean;
}
const rec=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exactKeys=(x:Record<string,unknown>,keys:readonly string[])=>Object.keys(x).every(k=>keys.includes(k));
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const digits=(x:unknown):x is string=>typeof x==='string'&&/^[1-9]\d{0,18}$/.test(x);
const textHazards=/(?:[a-z][a-z0-9+.-]*:\/\/|(?:^|[\s(])(?:[A-Z]:[\\/]|~?\/|\\\\)|www\.|[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]|-----BEGIN|\bBearer\s+|\bsk-[A-Za-z0-9_-]{12,}|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i;
const label=(x:unknown):x is string=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=160&&!textHazards.test(x);
const sessionId=(x:unknown):x is string=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,40}$/.test(x);
const safeSources=(x:unknown):AiDjCatalogSource[]|undefined=>{
  if(!Array.isArray(x)||!x.length||x.length>AI_DJ_CATALOG_SOURCES.length||
    x.some(s=>!AI_DJ_CATALOG_SOURCES.includes(s))||new Set(x).size!==x.length||!x.includes('itunes'))return;
  return AI_DJ_CATALOG_SOURCES.filter(s=>x.includes(s));
};
// Exact recording/artist IDs and verified credits are required for deduplication across attempts.
// Never store a generic Track object: it may contain a device path, tokenized URL or private source.
function checkedRow(v:unknown):KeptRecording|undefined{
  if(!rec(v)||!exactKeys(v,['id','title','artist','durationSec','album','albumId','artistId','genre','releaseYear','isrc','estimated','explicit'])||
    !digits(v.id)||!label(v.title)||!label(v.artist)||!integer(v.durationSec,0,86400)||
    (v.album!==undefined&&!label(v.album))||(v.genre!==undefined&&!label(v.genre))||
    (v.albumId!==undefined&&!digits(v.albumId))||(v.artistId!==undefined&&!digits(v.artistId))||
    (v.releaseYear!==undefined&&!integer(v.releaseYear,1,9999))||
    (v.isrc!==undefined&&(typeof v.isrc!=='string'||!/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(v.isrc)))||
    (v.estimated!==undefined&&v.estimated!==true)||(v.explicit!==undefined&&typeof v.explicit!=='boolean'))return;
  // Canonical key order makes stamps independent of JSON property ordering.
  return {id:v.id,title:v.title,artist:v.artist,durationSec:v.durationSec,
    ...(v.album!==undefined?{album:v.album}:{}),...(v.albumId!==undefined?{albumId:v.albumId}:{}),
    ...(v.artistId!==undefined?{artistId:v.artistId}:{}),...(v.genre!==undefined?{genre:v.genre}:{}),
    ...(v.releaseYear!==undefined?{releaseYear:v.releaseYear}:{}),...(v.isrc!==undefined?{isrc:v.isrc}:{}),
    ...(v.estimated===true?{estimated:true}:{}),...(v.explicit!==undefined?{explicit:v.explicit}:{})};
}
function project(t:Track){
  if(!t||typeof t!=='object'||t.source!=='itunes'||typeof t.id!=='string'||!/^itunes-[1-9]\d{0,18}$/.test(t.id)||t.isLive||
    (t.isrc!==undefined&&typeof t.isrc!=='string')||
    (t.artists!==undefined&&(!Array.isArray(t.artists)||t.artists.length!==1||t.artists[0]!==t.artist)))return;
  return checkedRow({id:t.id.slice(7),title:t.title,artist:t.artist,durationSec:t.durationSec,
    album:t.album,albumId:t.albumId,artistId:t.artistId,genre:t.genre,releaseYear:t.releaseYear,
    isrc:t.isrc?.toUpperCase().replace(/-/g,''),estimated:t.durationEstimated===true?true:undefined,explicit:t.explicit});
}
// Test individual public candidates before offering an edit to a recoverable draft.
export const isRetainableDjRecording=(row:Track):boolean=>!!project(row);
function track(r:KeptRecording):Track{
  const {id,estimated,...credit}=r;
  return {...credit,id:'itunes-'+id,source:'itunes',exactAppleRecording:true,artists:[r.artist],artworkUrl:'',
    ...(estimated?{durationEstimated:true}:{})};
}
function validBinding(id:string,request:string,authority:string){
  return sessionId(id)&&typeof request==='string'&&request.length>0&&request.length<=2000&&
    typeof authority==='string'&&authority.length>0&&authority.length<=16384;
}
function stamp(id:string,request:string,authority:string,c:Omit<DjGoalCheckpoint,'stamp'>){
  return sha256Hex(JSON.stringify(['holysic:public-goal:1',id,c.requestIndex,request,authority,c.target,c.sources,c.rows]));
}

/** Safe for a shape-only storage decoder. It does not authorize display or a provider turn. */
export function decodeDjGoalCheckpoint(raw:unknown):DjGoalCheckpoint|undefined{
  if(!rec(raw)||!exactKeys(raw,['version','requestIndex','target','sources','rows','stamp'])||
    raw.version!==1||!integer(raw.requestIndex,0,Number.MAX_SAFE_INTEGER)||!integer(raw.target,1,999)||
    typeof raw.stamp!=='string'||!/^[0-9a-f]{64}$/.test(raw.stamp)||
    !Array.isArray(raw.rows)||!raw.rows.length||raw.rows.length>40||raw.rows.length>raw.target)return;
  const sources=safeSources(raw.sources);if(!sources)return;
  const rows:KeptRecording[]=[];const ids=new Set<string>();
  for(const input of raw.rows){const r=checkedRow(input);if(!r||ids.has(r.id))return;ids.add(r.id);rows.push(r);}
  return {version:1,requestIndex:raw.requestIndex,target:raw.target,sources,rows,stamp:raw.stamp};
}

/** Only call with a host-minted, standalone public ticket from a completed tool result.
 * Supplied session/index must be the original request location, not the latest “find more” label. */
export function encodeDjGoalCheckpoint(ticket:DjPartialGoal,owner:string,requestIndex:number):DjGoalCheckpoint|undefined{
  if(!ticket||!validBinding(owner,ticket.request,ticket.authority)||!integer(requestIndex,0,Number.MAX_SAFE_INTEGER))return;
  const goal=aiDjQueueGoal(ticket.request),sources=safeSources(ticket.sources),p=ticket.proposal;
  if(!goal?.exact||goal.target!==ticket.target||!sources||!p||p.timedMix||p.libraryRecipient||p.libraryTrackIds?.length||
    p.libraryTrackOrigins?.length||!Array.isArray(p.tracks)||!p.tracks.length||p.tracks.length>40||p.tracks.length>goal.target)return;
  const rows:KeptRecording[]=[];
  for(const t of p.tracks){const r=project(t);if(!r)return;rows.push(r);}
  if(selectAiDjGoalTracks(goal,rows.map(track)).length!==rows.length)return;
  const c={version:1 as const,requestIndex,target:goal.target,sources,rows};
  return {...c,stamp:stamp(owner,ticket.request,ticket.authority,c)};
}

/** No fetch, no write, never implicitly starts a run. The caller must also check the current
 * canonical transcript (CAS) and active agent/route grant, retire a withdrawn ticket, and
 * distinguish a stopped/canceled or uncertain mutation from a repeatable public search. */
export function restoreDjGoalCheckpoint(raw:unknown,now:CurrentGoal):DjPartialGoal|undefined{
  if(!validBinding(now.sessionId,now.request,now.authority))return;
  const c=decodeDjGoalCheckpoint(raw),sources=safeSources(now.sources),goal=aiDjQueueGoal(now.request);
  if(!c||!sources||c.requestIndex!==now.requestIndex||!goal?.exact||c.target!==goal.target||
    c.sources.length!==sources.length||c.sources.some((s,i)=>s!==sources[i])||
    c.stamp!==stamp(now.sessionId,now.request,now.authority,c))return;
  const tracks=c.rows.map(track);
  try{if(tracks.some(now.blocked)||selectAiDjGoalTracks(goal,tracks).length!==tracks.length)return;}catch{return;}
  return {request:now.request,target:c.target,authority:now.authority,sources,
    proposal:{proposalId:'restored-'+c.stamp.slice(0,24),tracks}};
}
