import type {DownloadedTrackMeta, Track} from '../../types/music';
import {deviceMediaUri} from '../audio/devicePlayback';
import {recordingTagsConflict} from '../playback/recordingIdentity';
import type {TagMeta} from '../local/tagReader';

export type DownloadIndex = Record<string, DownloadedTrackMeta>;
export const DOWNLOAD_KEY = '@holysic/downloads_v1';
export const MAX_ART_BYTES = 8 * 1024 * 1024;
export const legacyName = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '_');
export const isCopy = (id: unknown): id is string =>
  typeof id === 'string' && /^hs2-[a-z0-9]{6,14}-[a-z0-9]{1,10}-[a-z0-9]{8,22}$/.test(id);
let serial = 0;
// A fresh file per transaction, not a slug of the track id. A late failure can only
// release its own copy, never one already in use by a newer download or a sibling tab.
export const newCopy = () => 'hs2-' + Date.now().toString(36) + '-' + (++serial).toString(36)
  + '-' + (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).padEnd(16,'0').slice(0,16);

/** Modern file lengths were recorded after the final write. Older shared
 * layouts may have inherited estimates, so only exact generations attest size. */
export function wrongAudioLength(m:DownloadedTrackMeta,actual:number):boolean {
  return !!m.audioCopy && Number.isSafeInteger(m.sizeBytes) && m.sizeBytes>0 && m.sizeBytes!==actual;
}

export function repairDownloadMetadata(old:DownloadedTrackMeta,next:DownloadedTrackMeta):DownloadedTrackMeta|undefined {
  if(!old.audioCopy||!next.audioCopy||old.audioCopy===next.audioCopy||
      old.track.id!==next.track.id||old.track.source!==next.track.source||recordingTagsConflict(old.track,next.track))return;
  return {...next,folder:old.folder,artworkCopy:old.artworkCopy,artworkLocalUri:old.artworkLocalUri,
    artworkBytes:old.artworkBytes,withLyrics:old.withLyrics||next.withLyrics,withMv:old.withMv||next.withMv};
}

export function sameAudio(a?:DownloadedTrackMeta,b?:DownloadedTrackMeta) {
  return !!a && !!b && a.track.id === b.track.id && a.track.source === b.track.source &&
    a.downloadedAt === b.downloadedAt && a.audioCopy === b.audioCopy &&
    (a.audioCopy !== undefined || a.localUri.startsWith('blob:') && b.localUri.startsWith('blob:') ||
      a.localUri === b.localUri);
}
// A delayed confirmation must never convert an old visible copy back to an ID
// and thereby target its replacement. Return the live metadata for the same file.
export function currentDownloadCopies(current: DownloadIndex, ids: readonly string[],
  expected?: readonly DownloadedTrackMeta[], insideFolder?: string): DownloadedTrackMeta[] | null {
  const keys = [...new Set(ids)];
  if (!expected) return keys.map(id => current[id]).filter(m => !!m?.track);
  const copies = new Map(expected.map(m => [m.track.id, m]));
  if (keys.length !== copies.size) return null;
  const rows: DownloadedTrackMeta[] = [];
  for (const id of keys) {
    const live = current[id];
    if (!sameAudio(live, copies.get(id)) || (insideFolder !== undefined && live.folder !== insideFolder)) return null;
    rows.push(live);
  }
  return rows;
}

export function matchingDownload(t:Track, downloads:DownloadIndex) {
  const d=downloads[t.id];
  if(!d?.track || d.track.id!==t.id || t.exactAppleRecording ||
      t.source!==d.track.source && t.source!=='offline' ||
      t.savedAlbumAt!==undefined&&t.savedAlbumAt!==d.downloadedAt ||
      t.isrc&&d.track.isrc&&t.isrc!==d.track.isrc ||
      t.albumId&&d.track.albumId&&t.albumId!==d.track.albumId)return;
  return d;
}

// A backdrop/folder/metadata refresh does not invalidate decoded audio.
// Actual file ownership still changes on deletion, replacement or rebase.
export function sameQueueAudio(tracks:readonly Track[],before:DownloadIndex,after:DownloadIndex){
  if(before===after)return true;
  return tracks.every(t=>{
    const a=matchingDownload(t,before),b=matchingDownload(t,after);
    return a===b||(!!a&&!!b&&sameAudio(a,b)&&a.localUri===b.localUri&&a.sizeBytes===b.sizeBytes&&
      !!a.ambiguousLegacy===!!b.ambiguousLegacy);
  });
}

// A pinned DJ download, like a downloaded album, must never fall back
// to a remote match. A fresh download of the same ID is a new choice.
export function samePinnedCopy(t:Track,m?:DownloadedTrackMeta):boolean {
  return !!m && !m.ambiguousLegacy && !t.exactAppleRecording && !t.isLive &&
    t.id===m.track.id && t.source===m.track.source && t.albumId===m.track.albumId &&
    (!t.isrc||t.isrc===m.track.isrc) && t.savedAlbumAt===m.downloadedAt &&
    Number.isFinite(m.downloadedAt) && m.downloadedAt>0 && m.sizeBytes>0 && deviceMediaUri(m.localUri);
}

// Never guess from a title, or overwrite the catalogue / listener's spelling.
// Only empty fields are filled from the exact audio that was written.
export function withFileDetails(track:Track,tag:TagMeta):Track {
  const result={...track};
  const short=(s?:string)=>typeof s==='string'?s.trim().slice(0,300):'';
  if(!short(result.title)&&short(tag.title))result.title=short(tag.title);
  if(!short(result.artist)&&short(tag.artist))result.artist=short(tag.artist);
  if(!short(result.album)&&short(tag.album))result.album=short(tag.album);
  if(!short(result.genre)&&short(tag.genre))result.genre=short(tag.genre);
  if(!result.releaseYear&&tag.year&&Number.isInteger(tag.year)&&tag.year>=1000&&tag.year<10000)
    result.releaseYear=tag.year;
  if((result.durationEstimated||!result.durationSec)&&tag.durationSec&&Number.isFinite(tag.durationSec)&&
      tag.durationSec>0&&tag.durationSec<86400) {
    result.durationSec=tag.durationSec;
    delete result.durationEstimated;
  }
  return result;
}

export function downloadedView(track:Track,downloads:DownloadIndex,online:boolean):Track {
  const d=matchingDownload(track,downloads);
  const own=/^(?:data:image|content:|file:)/i.test(track.artworkUrl||'')&&
    track.artworkUrl!==d?.track.artworkUrl&&!(track.artworkUrl||'').includes('/holysic-offline/');
  // Generated paths are evidence of a previous copy, not a custom override
  // or proof this session can decode it. Only the live verified handle wins.
  const stale=(!online&&/^(?:https?:)?\/\//i.test(track.artworkUrl||'')) ||
    (!!d&&/^(?:file:|blob:)/i.test(track.artworkUrl||'')&&!own);
  const artworkUrl=own?track.artworkUrl:d?.artworkLocalUri||(stale?'':track.artworkUrl);
  if(!d)return artworkUrl===track.artworkUrl?track:{...track,artworkUrl};
  const t=d.track;
  return {...track,artworkUrl,title:track.title||t.title,artist:track.artist||t.artist,
    album:track.album||t.album,genre:track.genre||t.genre,releaseYear:track.releaseYear||t.releaseYear,
    ...(track.durationEstimated&&!t.durationEstimated&&t.durationSec>0?
      {durationSec:t.durationSec,durationEstimated:false}:{})};
}

// Whitelist actual raster bytes, not just a Content-Type (some CDNs return a 200 HTML error).
// Component decode or platform getSize validates that the image really is usable.
export function rasterType(bytes:Uint8Array):string|undefined {
  if(bytes.length<12||bytes.length>MAX_ART_BYTES)return;
  const at=(offset:number,label:string)=>Array.from(label).every((c,i)=>bytes[offset+i]===c.charCodeAt(0));
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(bytes[0]===137&&at(1,'PNG\r\n\x1a\n'))return 'image/png';
  if(at(0,'RIFF')&&at(8,'WEBP'))return 'image/webp';
  if(at(0,'GIF87a')||at(0,'GIF89a'))return 'image/gif';
  if(at(4,'ftyp')&&(at(8,'avif')||at(8,'avis')))return 'image/avif';
  return;
}

export function safeCoverUrl(raw?:string):string|undefined{
  let url=typeof raw==='string'?raw.trim():'';
  if(url.startsWith('//'))url='https:'+url;
  if(!/^https?:\/\//i.test(url)||url.length>4096||/[\x00-\x20\\]/.test(url))return;
  try{
    const parsed=new URL(url);
    if(!parsed.hostname||parsed.username||parsed.password)return;
    if(parsed.protocol==='http:'&&/(^|\.)(mzstatic\.com|ytimg\.com|googleusercontent\.com|saavncdn\.com|jiosaavn\.com)$/.test(parsed.hostname))
      url='https:'+url.slice(5);
    return url;
  }catch{return}
}

export type DownloadChange =
  | {kind:'add'; row:DownloadedTrackMeta}
  | {kind:'details'; expected:DownloadedTrackMeta; row:DownloadedTrackMeta}
  | {kind:'remove'; expected:DownloadedTrackMeta; insideFolder?:string}
  | {kind:'folder'; expected:DownloadedTrackMeta; folder?:string; insideFolder?:string};
export function mergeDownloadChanges(current:DownloadIndex,changes:DownloadChange[]):DownloadIndex|null{
  const next={...current};
  for(const c of changes){
    const id=c.kind==='add'?c.row.track.id:c.expected.track.id;
    if(!id||Object.prototype.hasOwnProperty.call(Object.prototype,id))return null;
    const before=next[id];
    if(c.kind==='add'){
      if(before)return null;
      next[id]=c.row;
    }else{
      if(!sameAudio(before,c.expected))return null;
      if(c.kind!=='details'&&c.insideFolder!==undefined&&before.folder!==c.insideFolder)return null;
      if(c.kind==='remove')delete next[id];
      if(c.kind==='folder')next[id]={...before,folder:c.folder};
      if(c.kind==='details'){
        // Folder edits may race a slow cover read; neither should roll back the other.
        if(before.artworkCopy!==c.expected.artworkCopy||before.detailsPending!==c.expected.detailsPending||
           before.track.artworkUrl!==c.expected.track.artworkUrl||
           !sameAudio(before,c.row))return null;
        next[id]={...before,track:c.row.track,detailsPending:c.row.detailsPending,artworkCopy:c.row.artworkCopy,
          artworkLocalUri:c.row.artworkLocalUri,artworkBytes:c.row.artworkBytes};
      }
    }
  }
  return next;
}
