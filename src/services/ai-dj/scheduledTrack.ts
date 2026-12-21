import {sha256Hex} from '../crypto/sha2';
import type {Track} from '../../types/music';

/** No URI, path, stream cache, playlist identity or playback authority crosses the
 * schedule boundary. A named selection is never resolved by searching its title. */
export const playbackResults=['started','startedInterrupted','busy','changed','missing','blocked','failed','uncertain',
  'offline','unavailable','foreground','otherAudio','noOutput','signalUnavailable','interrupted'] as const;
export type SchedulePlayResult=(typeof playbackResults)[number];
export type PlayIssue=Exclude<SchedulePlayResult,'started'|'startedInterrupted'>;
export type PublicSongService='audius'|'zing'|'soundcloud'|'bandcamp'|'innertube';
type SongLocation='download'|'local'|PublicSongService;
export interface ScheduleRecording {
  id:string;stamp:string;source:SongLocation;title:string;artist:string;album?:string;duration?:number;
}
/** Ephemeral review hints for these freshly resolved objects. Not an
 * authority, stamp field, saved schedule field or model/tool argument. */
type RecordingDisplay={year?:number;copy?:number};
const recordingDisplays=new WeakMap<ScheduleRecording,RecordingDisplay>();
export const scheduleRecordingDisplay=(pick:ScheduleRecording)=>recordingDisplays.get(pick);
export function selectedScheduleRecording(pick:ScheduleRecording,copy?:number):ScheduleRecording {
  const hint=recordingDisplays.get(pick);
  if(copy===undefined)return pick;
  const selected={...pick};
  recordingDisplays.set(selected,{year:hint?.year,copy});
  return selected;
}
export interface ExactSource {
  pick:ScheduleRecording;
  track:Track;
  /** Local path is held only in the foreground owner, not persisted in a rule. */
  uri?:string;
  current:()=>boolean;
}
export type PlayStatus='ready'|PlayIssue;
const services:Record<PublicSongService,RegExp>={
  innertube:/^yt-[a-zA-Z0-9_-]{11}$/,audius:/^audius-[a-zA-Z0-9_-]{1,64}$/,zing:/^zing-[a-zA-Z0-9]{6,12}$/,soundcloud:/^sc-\d{1,24}$/,bandcamp:/^bc-\d{1,24}-\d{1,24}$/,
};
const bounded=(s:unknown,max=240):s is string=>typeof s==='string'&&!!s.trim()&&s===s.trim()&&s.length<=max&&
   !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|(?:file:|content:|data:|blob:|https?:\/\/)/iu.test(s);
const own=(v:object,k:string)=>Object.prototype.hasOwnProperty.call(v,k);
const publicId=(source:string,id:string):source is PublicSongService=>own(services,source)&&services[source as PublicSongService].test(id);
const signature=(p:Omit<ScheduleRecording,'stamp'>,version:string)=>sha256Hex(JSON.stringify([
  'schedule-recording-1',p.source,p.id,p.title,p.artist,p.album??'',p.duration??0,version]));
export function validScheduleRecording(value:unknown):value is ScheduleRecording {
  if(!value||typeof value!=='object'||Array.isArray(value)||
    Object.keys(value).some(k=>!['id','stamp','source','title','artist','album','duration'].includes(k)))return false;
  const p=value as ScheduleRecording;
  if(!bounded(p.id,80)||!bounded(p.title)||!bounded(p.artist)||!bounded(p.source,12)||
     (p.album!==undefined&&!bounded(p.album))||
     (p.duration!==undefined&&(!Number.isInteger(p.duration)||p.duration<1||p.duration>86400))||
     typeof p.stamp!=='string'||!/^[0-9a-f]{64}$/.test(p.stamp))return false;
  return p.source==='download'||p.source==='local'?/^device-[0-9a-f]{64}$/.test(p.id):
      publicId(p.source,p.id)&&signature(p,'')===p.stamp;
}
/** Version for a download includes the store's audio generation and size. Local
 * files use the owner's identity, size and file modification timestamp instead. */
export function recordingFor(t:Track,source:SongLocation,version=''):ScheduleRecording|undefined {
  if(!t||typeof t.id!=='string'||!t.id||t.id.length>4096||t.isLive||t.synthPreset||
     typeof t.title!=='string'||typeof t.artist!=='string')return;
  const device=source==='local'||source==='download';
  if(device?!version:source!==t.source||!publicId(source,t.id))return;
  if(source==='innertube'&&t.videoId&&t.id!=='yt-'+t.videoId)return;
  const title=t.title.trim(),artist=t.artist.trim(),album=typeof t.album==='string'?t.album.trim():undefined;
  const seconds=!t.durationEstimated&&Number.isFinite(t.durationSec)?Math.round(t.durationSec):0;
  const p={id:device?'device-'+sha256Hex(JSON.stringify([t.id,t.source])):t.id,source,title,artist,
    ...(album?{album}:{}),...(seconds>0?{duration:seconds}:{})};
  const pick={...p,stamp:signature(p,version)};
  if(!validScheduleRecording(pick))return;
  const year=t.releaseYear;
  if(device&&typeof year==='number'&&Number.isInteger(year)&&year>=1000&&year<=9999)
    recordingDisplays.set(pick,{year});
  return pick;
}
const fold=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').replace(/[Đđ]/gu,'d')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function scheduleMatch(query:string){
  const words=fold(query).split(' ').filter(Boolean);
  const bare=words.filter(s=>!['cua','by','ft','feat'].includes(s));
  const terms=bare.length?bare:words;
  return (t:Track)=>{
    if(!t||typeof t.title!=='string'||typeof t.artist!=='string')return false;
    if(!terms.length)return true;
    const full=fold(t.title+' '+t.artist+' '+(t.album??''));
    return terms.every(x=>full.includes(x));
  };
}
export function rankScheduleSongs(items:readonly ScheduleRecording[],query:string){
  const q=fold(query);
  const tokens=q.split(' ').filter(Boolean);
  const bare=tokens.filter(s=>!['cua','by','ft','feat'].includes(s));
  const terms=bare.length?bare:tokens;
  const seen=new Set<string>();
  return items.map((pick,order)=>{
    const title=fold(pick.title),artist=fold(pick.artist);
    const full=title+' '+artist+' '+fold(pick.album??'');
    const rank=!q?1:title===q?0:title+' '+artist===bare.join(' ')?1:title.startsWith(q)?2:
      terms.every(x=>full.includes(x))?3:Infinity;
    return {pick,rank,order};
  }).filter(row=>{
    if(!isFinite(row.rank)||seen.has(row.pick.stamp))return false;
    seen.add(row.pick.stamp);return true;
  }).sort((a,b)=>a.rank-b.rank||a.order-b.order).map(x=>x.pick);
}
export interface ScheduledLibrary {
  reference?:(track:Track)=>ScheduleRecording|undefined;
  local:(query:string)=>Promise<ScheduleRecording[]>;
  sources:()=>PublicSongService[];
  resolve:(pick:ScheduleRecording)=>Promise<ExactSource|PlayIssue>;
  search:(q:string,source:PublicSongService,signal:AbortSignal)=>Promise<ScheduleRecording[]>;
  probe:(resource:ExactSource,signal:AbortSignal)=>Promise<PlayStatus>;
  listen:(resource:ExactSource,signal:AbortSignal,onEnd:(failed:boolean)=>void)=>Promise<void>;
}
let owner:ScheduledLibrary|undefined;
export function registerScheduledLibrary(next:ScheduledLibrary) {
  owner=next;
  return ()=>{if(owner===next)owner=undefined};
}
/** A point-in-time edition hint, never a grant or a title lookup. */
export function scheduleCopy(track:Track|undefined){
  try{return track?owner?.reference?.(track):undefined;}catch{return undefined;}
}
export function sameScheduleEdition(a:Track,b:Track){
  return !!a&&!!b&&a.id===b.id&&a.source===b.source&&a.title===b.title&&a.artist===b.artist&&
    (a.album??'')===(b.album??'')&&a.durationSec===b.durationSec&&a.localIdentity===b.localIdentity&&
    (['isrc','artistId','albumId','videoId','explicit','savedAlbumAt'] as const).every(key=>
      a[key]===undefined||b[key]===undefined||a[key]===b[key]);
}
export function scheduleSources(){return owner?.sources()??[]}
export const sourceTitle=(id:SongLocation,vi:boolean)=>({
  download:vi?'Đã tải':'Downloaded',local:vi?'Tệp trên máy':'Local file',audius:'Audius',zing:'Zing MP3',
  soundcloud:'SoundCloud',bandcamp:'Bandcamp',innertube:'YouTube Music',
})[id];
export async function findScheduleRecordings(query:string):Promise<ScheduleRecording[]>{
  if(!owner)throw Error('Library unavailable');
  return owner.local(query);
}
export async function searchScheduleRecordings(q:string,source:PublicSongService,signal:AbortSignal){
  const current=owner;
  if(!current||!bounded(q,80)||signal.aborted||!current.sources().includes(source))throw Error('Source unavailable');
  const found=await current.search(q,source,signal);
  if(owner!==current||signal.aborted||!current.sources().includes(source))throw Error('Search interrupted');
  return found;
}
export async function resolveScheduleRecording(pick:ScheduleRecording):Promise<ExactSource|PlayIssue>{
  const current=owner;
  if(!validScheduleRecording(pick))return 'changed';
  if(!current)return 'unavailable';
  try{
    const row=await current.resolve(pick);
    if(current!==owner)return 'foreground';
    if(typeof row==='string')return row;
    return row.current()&&row.pick.stamp===pick.stamp?row:'changed';
  }catch{return 'failed'}
}
export async function checkScheduleRecording(pick:ScheduleRecording):Promise<PlayStatus>{
  const result=await resolveScheduleRecording(pick);
  return typeof result==='string'?result:'ready';
}
export async function sampleScheduledRecording(pick:ScheduleRecording,signal:AbortSignal,onEnd:(failed:boolean)=>void){
  const current=owner;
  const row=await resolveScheduleRecording(pick);
  if(!current||current!==owner||signal.aborted||typeof row==='string')throw Error('Recording changed');
  return current.listen(row,signal,onEnd);
}
/** Explicit tap only: resolve the ID and load a silent player; never start it. */
export async function auditionAvailability(pick:ScheduleRecording,signal:AbortSignal):Promise<PlayStatus>{
  try{
    const current=owner;
    const row=await resolveScheduleRecording(pick);
    if(typeof row==='string')return row;
    if(signal.aborted||current!==owner||!current)return 'changed';
    const state=await current.probe(row,signal);
    return signal.aborted||current!==owner||!row.current()?'changed':state;
  }catch{return 'failed'}
}
