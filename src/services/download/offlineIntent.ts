// On-device intentions only: never store a resolved URL, headers, body,
// byte offset or file URI. An exact download owner is rebound during boot.
import type {DownloadedTrackMeta, Track} from '../../types/music';
import type {Asset, Parts, Step} from './offlinePlan';
import {isCopy} from './downloadRecord';

export const OFFLINE_INTENT_KEY = '@holysic/offline_intents_v1';
const MAX_RAW = 768_000;
export const INTENT_LIMIT = 500;
const sources = new Set(['innertube','monochrome','jiosaavn','itunes','offline','local','audius',
  'soundcloud','bandcamp','zing','invidious','deezer']);
const partsList: Asset[] = ['audio','cover','lyrics','mv'];
const steps = new Set<Step>(['done','timed','plain','edited','excluded','missing','unreadable','sources',
  'failed','offline','wifi','quality','none','hls','changed','picked','paused','waiting']);
const unfinished = new Set<Step>(['paused','missing','unreadable','sources','failed','offline','wifi','quality','none','hls','picked']);
const interrupted = new Set<Step>(['queued','busy','committing','stopping']);

export interface OfflineIntent {
  track: Track;
  parts: Parts;
  owner?: {copy: string; at: number};
  pendingOwner?: {copy: string; at: number};
  quality: number;
  video?: string | null;
  /** The original row needed a direct URL. Never reconstruct it by title on boot. */
  needsSource?: true;
}

const object = (x: unknown): Record<string, unknown> | undefined =>
  x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : undefined;
const label = (x: unknown, n=180) =>
  typeof x === 'string' && !/\p{Cc}/u.test(x) ? x.slice(0,n) : undefined;
const trackId = (x: unknown) =>
  typeof x === 'string' && x.length>0 && x.length<=240 && !/\p{Cc}|:\/\//u.test(x) &&
    !Object.prototype.hasOwnProperty.call(Object.prototype,x) ? x : undefined;
const id = (x: unknown) => typeof x === 'string' && /^[\w.#:+-]{1,180}$/.test(x) ? x : undefined;
const videoId = (x: unknown) => typeof x === 'string' && /^[\w-]{1,50}$/.test(x) ? x : undefined;
const number = (x: unknown) => typeof x==='number'&&Number.isFinite(x)&&x>=0 ? x : undefined;

function cleanTrack(x: unknown): Track | undefined {
  const t=object(x), key=trackId(t?.id);
  const source=t?.source;
  if(!t||!key||typeof source!=='string'||!sources.has(source)||t.isLive)return;
  return {
    id:key,source:source as Track['source'],
    title:label(t.title) ?? '',artist:label(t.artist) ?? '',artworkUrl:'',
    artists:Array.isArray(t.artists) ? t.artists.slice(0,8).flatMap(a=>label(a)??[]) : undefined,
    album:label(t.album),albumId:id(t.albumId),artistId:id(t.artistId),isrc:id(t.isrc),
    releaseYear:number(t.releaseYear),mvId:videoId(t.mvId),videoId:videoId(t.videoId),
    localIdentity:id(t.localIdentity),durationSec:number(t.durationSec)??0,
    durationEstimated:t.durationEstimated===true||!number(t.durationSec),
    explicit:t.explicit===true?true:t.explicit===false?false:undefined,
    savedAlbumAt:number(t.savedAlbumAt),exactAppleRecording:t.exactAppleRecording===true?true:undefined,
  };
}

export function copyOwner(copy: DownloadedTrackMeta | undefined): OfflineIntent['owner'] {
  // Legacy copies without an opaque generation cannot keep a restartable
  // intent. Their regular Downloads actions remain available.
  return copy && isCopy(copy.audioCopy) && number(copy.downloadedAt)!==undefined
    ? {copy:copy.audioCopy,at:copy.downloadedAt} : undefined;
}
export function sameOwner(a: OfflineIntent['owner'], b: DownloadedTrackMeta | undefined) {
  const live=copyOwner(b);
  return !!a&&!!live&&a.copy===live.copy&&a.at===live.at;
}

export function cleanIntent(value: unknown): OfflineIntent | undefined {
  const raw=object(value),t=cleanTrack(raw?.track);
  if(!raw||!t)return;
  const parts:Parts={}, saved=object(raw.parts), owner=object(raw.owner);
  const at=number(owner?.at), pending=object(raw.pendingOwner), pendingAt=number(pending?.at);
  const quality=number(raw.quality);
  if(!saved||!quality||quality>4320)return;
  for(const a of partsList){
    const s=saved[a] as Step;
    if(interrupted.has(s))parts[a]='paused';
    else if(steps.has(s))parts[a]=s;
  }
  if(!partsList.some(a=>unfinished.has(parts[a]!)))return;
  if(owner&&(!isCopy(owner.copy)||at===undefined))return;
  if(!owner) {
    if(parts.audio && parts.audio==='done') return;
    if(!parts.audio && (parts.cover||parts.lyrics)) return;
  }
  return {
    track:t,parts,quality,owner:owner?{copy:owner.copy as string,at:at!}:undefined,
    pendingOwner:!owner&&parts.audio&&isCopy(pending?.copy)&&pendingAt!==undefined?
      {copy:pending.copy,at:pendingAt}:undefined,
    video:raw.video===null?null:videoId(raw.video),
    needsSource:raw.needsSource===true?true:undefined,
  };
}

export function readIntents(raw: string | null): OfflineIntent[] | undefined {
  if(!raw)return [];
  if(raw.length>MAX_RAW)return;
  try {
    const x=JSON.parse(raw);
    if(x?.version!==1||!Array.isArray(x.intents))return;
    const seen=new Set<string>(), rows:OfflineIntent[]=[];
    for(const value of x.intents.slice(0,INTENT_LIMIT)) {
      const row=cleanIntent(value);
      if(!row||seen.has(row.track.id))continue;
      seen.add(row.track.id);rows.push(row);
    }
    return rows;
  }catch{return;}
}

export function writeIntents(rows: readonly OfflineIntent[]) {
  const intents: OfflineIntent[]=[];
  let bytes=64;
  for(const row of rows){
    bytes+=JSON.stringify(row).length+1;
    if(bytes>MAX_RAW||intents.length===INTENT_LIMIT)break;
    intents.push(row);
  }
  return JSON.stringify({version:1,intents});
}
