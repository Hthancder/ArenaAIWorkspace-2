import {AudioIntegrity} from './audioIntegrity';
import { Directory, File, Paths } from 'expo-file-system';
import { Image as NativeImage, Platform } from 'react-native';
import {toByteArray} from 'base64-js';
import type {DownloadedTrackMeta} from '../../types/music';
import {readTags, type TagMeta} from '../local/tagReader';
import {rebaseDocumentUri} from '../library/libraryTools';
import {WEB_OFFLINE_ART_CACHE,webOfflineArtworkKey} from '../storage/webOfflineArtwork';
import {WEB_OFFLINE_AUDIO_CACHE,webOfflineAudioKey} from '../storage/webOfflineAudio';
import {
  type DownloadIndex, isCopy, legacyName, MAX_ART_BYTES, newCopy, rasterType, safeCoverUrl,
  sameAudio, withFileDetails, wrongAudioLength,
} from './downloadRecord';

const web=Platform.OS==='web';
const dir=()=>new Directory(Paths.document,'holysic-offline');
export const audioKey=(m:DownloadedTrackMeta)=>webOfflineAudioKey(m.track.id,m.audioCopy);
const artKey=(m:DownloadedTrackMeta)=>webOfflineArtworkKey(m.track.id,m.artworkCopy);
const pending=new Set<string>();
let retained:Set<string>|undefined;
const keep=(m:DownloadedTrackMeta)=>[m.localUri,m.artworkLocalUri].filter((u):u is string=>!!u);

// A cache clean (including "unfinished downloads") may race a just-finished
// transfer before React has painted, or before its record has been committed.
export function rememberFiles(rows:DownloadIndex) {
  if(!web)retained=new Set(Object.values(rows).flatMap(keep).map(rebaseDocumentUri));
}
export function downloadingFile(uri:string) {
  pending.add(uri);pending.add(uri+'.part');
  return ()=>{pending.delete(uri);pending.delete(uri+'.part')};
}
export function protectedDownload(uri:string) {
  return !retained || retained.has(uri) || pending.has(uri);
}

export const validUri=(uri:string,copy:string|undefined,id:string,art:boolean)=>{
  if(!uri.startsWith('file:///')||copy!==undefined&&!isCopy(copy))return false;
  const prefix=dir().uri.replace(/\/?$/,'/')+(copy??legacyName(id));
  if(!uri.startsWith(prefix))return false;
  const suffix=uri.slice(prefix.length);
  return art?/^\.artwork\.(?:jpg|jpeg|webp|gif|png|avif)$/.test(suffix):
    /^\.(?:flac|m4a|mp3|aac|mp4|wav)$/.test(suffix);
};

async function readDetails(m:DownloadedTrackMeta):Promise<TagMeta>{
  // Read slices from the exact downloaded bytes; no artist/title lookup, no audio re-fetch.
  if(web){
    const response=await (await window.caches.open(WEB_OFFLINE_AUDIO_CACHE)).match(audioKey(m));
    if(!response?.ok)throw Error('missing download');
    const blob=await response.blob();
    if(!blob.size)throw Error('empty download');
    return readTags({size:blob.size,read:async(offset,n)=>
      new Uint8Array(await blob.slice(offset,offset+n).arrayBuffer())},'download');
  }
  if(!validUri(m.localUri,m.audioCopy,m.track.id,false))throw Error('foreign download');
  const file=new File(m.localUri);
  const h=file.open();
  try{
    const size=h.size??file.size;
    return await readTags({size,read:async(offset,n)=>{
      if(offset<0||offset>=size||n<=0)return new Uint8Array();
      h.offset=offset;
      return h.readBytes(Math.min(n,size-offset));
    }},file.name);
  }finally{h.close()}
}

async function imageReady(uri:string):Promise<boolean>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const decoded=async()=>{
      if(!web){
        const size=await NativeImage.getSize(uri);
        return size.width>0&&size.height>0&&size.width*size.height<=32000000;
      }
      const image=new Image();
      image.src=uri;
      await image.decode();
      return image.naturalWidth>0&&image.naturalHeight>0&&image.naturalWidth*image.naturalHeight<=32000000;
    };
    return await Promise.race([decoded(),new Promise<boolean>(r=>{timer=setTimeout(()=>r(false),5000)})]);
  }catch{return false}
  finally{clearTimeout(timer)}
}
/** A known cover can be deferred during an outage. Only temporary failures enter
 * the reconnect queue; an absent, oversized or permanently invalid image does not. */
async function coverSource(raw:string,online:boolean,signal?:AbortSignal):Promise<Uint8Array|'later'|undefined>{
  if(!raw||signal?.aborted)return;
  if(!web&&/^file:\/\/\//.test(raw)){
    const file=new File(rebaseDocumentUri(raw));
    if(file.size>MAX_ART_BYTES)return;
    return file.bytes();
  }
  if(/^data:image\/(?:png|jpe?g|gif|webp|avif);base64,/i.test(raw)){
    const data=raw.slice(raw.indexOf(',')+1);
    if(Math.floor(data.length*3/4)>MAX_ART_BYTES)return;
    return toByteArray(data);
  }
  const remote=safeCoverUrl(raw);
  const source=web&&raw.startsWith('blob:')?raw:online?remote:undefined;
  if(!source)return remote?'later':undefined;
  const controller=new AbortController();
  const stop=()=>controller.abort();
  signal?.addEventListener('abort',stop);
  const timer=setTimeout(stop,9000);
  try{
    const r=await fetch(source,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok)return r.status===408||r.status===429||r.status>=500?'later':undefined;
    if(r.status===206||Number(r.headers.get('content-length')||0)>MAX_ART_BYTES)return;
    if(!r.body?.getReader){
      const bytes=new Uint8Array(await r.arrayBuffer());
      return bytes.length<=MAX_ART_BYTES?bytes:undefined;
    }
    const reader=r.body.getReader(),chunks:Uint8Array[]=[];
    let size=0;
    try{
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>MAX_ART_BYTES)return;
        chunks.push(value);
      }
    }finally{if(size>MAX_ART_BYTES)await reader.cancel().catch(()=>{})}
    const bytes=new Uint8Array(size);
    let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}
    return bytes;
  }catch{return remote?'later':undefined}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);controller.abort()}
}

type CoverFile={row:DownloadedTrackMeta; release:()=>void};

type Details=CoverFile&{cover:'stored'|'later'|'unavailable'};

export function canRepairCover(m:DownloadedTrackMeta,playing=false){
  // Recover interrupted saves or a lost previously committed cover. Older
  // untouched libraries still offer explicit repair rather than bulk CDN reads.
  return !m.artworkLocalUri && m.detailsPending!==false &&
    (m.detailsPending===true || !!m.artworkCopy || playing);
}
async function writeCover(m:DownloadedTrackMeta,bytes:Uint8Array):Promise<CoverFile|undefined>{
  const mime=rasterType(bytes);
  if(!mime)return;
  const row={...m,artworkCopy:newCopy(),artworkBytes:bytes.length};
  if(web){
    const blob=new Blob([bytes as BlobPart],{type:mime});
    const uri=URL.createObjectURL(blob);
    let ok=false;
    try{
      if(!await imageReady(uri))return;
      const cache=await window.caches.open(WEB_OFFLINE_ART_CACHE);
      await cache.put(artKey(row),new Response(blob,{headers:{'Content-Type':mime}}));
      ok=true;
      return {row:{...row,artworkLocalUri:uri},release:()=>{}};
    }finally{if(!ok)URL.revokeObjectURL(uri)}
  }
  const root=dir();
  if(!root.exists)root.create({intermediates:true,idempotent:true});
  const file=new File(root,row.artworkCopy+'.artwork.'+mime.slice(6).replace('jpeg','jpg'));
  if(file.exists)return;
  const release=downloadingFile(file.uri);
  let ok=false;
  try{
    file.create();
    file.write(bytes);
    if(file.size!==bytes.length||!await imageReady(file.uri))return;
    ok=true;
    return {row:{...row,artworkLocalUri:file.uri},release};
  }finally{
    if(!ok){
      release();
      try{if(file.exists)file.delete()}catch{/* orphan scan */}
    }
  }
}

// Limit concurrent tag decodes and network sidecars even for a 50-track bulk action.
let reading=0;
const waiting:(()=>void)[]=[];
export async function prepareDetails(m:DownloadedTrackMeta,online:()=>boolean,valid:()=>boolean,signal?:AbortSignal):Promise<Details>{
  if(reading>=3)await new Promise<void>(r=>waiting.push(r));
  else ++reading;
  try{
    if(!valid())return {row:m,release:()=>{},cover:'later'};
    let retry=false;
    const tags:TagMeta=await readDetails(m).catch(()=>{retry=true;return {}});
    const row={...m,track:withFileDetails(m.track,tags)};
    const write=(bytes:Uint8Array)=>writeCover(row,bytes).catch(()=>{retry=true;return undefined});
    if(tags.picture?.data&&valid()){
      const saved=await write(tags.picture.data);
      if(saved)return {...saved,cover:'stored'};
    }
    if(valid()){
      const source=await coverSource(row.track.artworkUrl,online(),signal).catch(()=>undefined);
      if(source==='later')retry=true;
      else if(source&&valid()){
        const saved=await write(source);
        if(saved)return {...saved,cover:'stored'};
      }
    }
    return {row,release:()=>{},cover:retry?'later':'unavailable'};
  }finally{
    const next=waiting.shift();
    if(next)next();else --reading;
  }
}

// Local restoration is intentionally independent of connectivity. Never rewrite a
// missing cache entry into a blank index: storage may only be temporarily unavailable.
export async function restoreDownload(m:DownloadedTrackMeta,previous?:DownloadedTrackMeta,
    damaged?:(row:DownloadedTrackMeta)=>void):Promise<DownloadedTrackMeta|undefined>{
  if(m.audioCopy!==undefined&&!isCopy(m.audioCopy))return;
  const same=sameAudio(m,previous);
  let row:DownloadedTrackMeta={...m,artworkLocalUri:undefined,artworkBytes:undefined};
  if(web){
    if(same&&previous)row={...row,localUri:previous.localUri,sizeBytes:previous.sizeBytes};
    else{
      const c=await window.caches.open(WEB_OFFLINE_AUDIO_CACHE);
      const r=await c.match(audioKey(m));if(!r?.ok)return;
      const blob=await r.blob();
      if(wrongAudioLength(m,blob.size)){damaged?.(m);return;}
      if(!blob.size)return;
      row.localUri=URL.createObjectURL(blob);row.sizeBytes=blob.size;
    }
  }else{
    row.localUri=rebaseDocumentUri(row.localUri);
    if(!validUri(row.localUri,row.audioCopy,m.track.id,false))return;
    const f=new File(row.localUri);
    if(!f.exists){damaged?.(m);return;}
    if(wrongAudioLength(m,f.size)){damaged?.(m);return;}
    if(!f.size){damaged?.(m);return;}
    row.sizeBytes=f.size;
  }
  try{
    if(m.artworkCopy!==undefined&&!isCopy(m.artworkCopy))return row;
    if(same&&previous?.artworkLocalUri&&m.artworkCopy===previous.artworkCopy)
      return {...row,artworkLocalUri:previous.artworkLocalUri,artworkBytes:previous.artworkBytes};
    if(web){
      if(m.audioCopy&&!m.artworkCopy)return row;
      const c=await window.caches.open(WEB_OFFLINE_ART_CACHE);
      const response=await c.match(artKey(m));if(!response?.ok)return row;
      const blob=await response.blob();
      if(!blob.size||blob.size>MAX_ART_BYTES||m.artworkBytes&&blob.size!==m.artworkBytes)return row;
      const mime=rasterType(new Uint8Array(await blob.slice(0,12).arrayBuffer()));
      if(!mime)return row;
      const uri=URL.createObjectURL(blob.slice(0,blob.size,mime));
      if(!m.artworkCopy&&!await imageReady(uri)){URL.revokeObjectURL(uri);return row}
      return {...row,artworkLocalUri:uri,artworkBytes:blob.size};
    }
    if(!m.artworkLocalUri)return row;
    const uri=rebaseDocumentUri(m.artworkLocalUri);
    if(!uri.startsWith('file:///')||m.artworkCopy&&!validUri(uri,m.artworkCopy,m.track.id,true))return row;
    const file=new File(uri);
    if(!file.exists||!file.size||file.size>MAX_ART_BYTES||m.artworkBytes&&file.size!==m.artworkBytes)return row;
    // New copies were decoded before commit. Opening every bitmap up front
    // would evict the first tracks from memory before a long library appears.
    if(m.artworkCopy){
      const h=file.open();
      try{if(!rasterType(h.readBytes(12)))return row}finally{h.close()}
    }else if(!await imageReady(uri))return row;
    return {...row,artworkLocalUri:uri,artworkBytes:file.size};
  }catch{return row}
}

export async function restoreDownloads(saved:DownloadIndex,previous?:DownloadIndex){
  const entries=Object.entries(saved);
  const scan=AudioIntegrity.begin();
  const damaged:DownloadedTrackMeta[]=[];
  const restored:DownloadIndex={};
  const legacy=new Set<string>(),ambiguous=new Set<string>();
  for(const [id,m] of entries){
    if(m.audioCopy)continue;
    const key=web?audioKey(m):m.localUri.toLowerCase();
    if(legacy.has(key))ambiguous.add(key);
    legacy.add(key);
  }
  let index=0;
  // Bound simultaneous opens/decodes, notably for large libraries at cold start.
  await Promise.all(Array.from({length:Math.min(6,entries.length)},async()=>{
    while(index<entries.length){
      const [id,m]=entries[index++];
      if(m.track.id!==id||m.ambiguousLegacy||Object.prototype.hasOwnProperty.call(Object.prototype,id))continue;
      if(!m.audioCopy&&ambiguous.has(web?audioKey(m):m.localUri.toLowerCase()))continue;
      const row=await restoreDownload(m,previous?.[id],row=>damaged.push(row)).catch(()=>undefined);
      if(row)restored[id]=row;
    }
  }));
  rememberFiles(saved);
  AudioIntegrity.publish(scan,damaged);
  return restored;
}

export function releaseObjectUrls(m:DownloadedTrackMeta,artOnly=false){
  if(!web)return;
  for(const uri of artOnly?[m.artworkLocalUri]:keep(m)){
    if(uri?.startsWith('blob:'))URL.revokeObjectURL(uri);
  }
}

export async function discardCopy(meta:DownloadedTrackMeta,others:DownloadIndex,artOnly=false){
  for(const art of artOnly?[true]:[true,false]){
    const uri=art?meta.artworkLocalUri:meta.localUri;
    const copy=art?meta.artworkCopy:meta.audioCopy;
    const key=art?artKey:audioKey;
    if(copy!==undefined&&!isCopy(copy)||art&&!copy&&meta.audioCopy&&!uri)continue;
    // Do not delete a pre-R20 shared file, nor a user-supplied cover elsewhere.
    if(Object.values(others).some(m=>web?key(m)===key(meta):
        uri&&[m.artworkLocalUri,m.localUri].some(u=>u&&rebaseDocumentUri(u)===uri)))continue;
    try{
      if(web){
        const c=await window.caches.open(art?WEB_OFFLINE_ART_CACHE:WEB_OFFLINE_AUDIO_CACHE);
        await c.delete(key(meta));
      }else if(uri&&validUri(uri,copy,meta.track.id,art)){
        const f=new File(uri);if(f.exists)f.delete();
      }
    }catch{/* the index remains authoritative if the storage provider is offline */}
  }
  releaseObjectUrls(meta,artOnly);
}

/** Verify only the local copy. A missing or replaced file is not permission to
 * resolve a stream, download artwork, or restart playback. */
export async function verifiedAudioFile(m:DownloadedTrackMeta):Promise<boolean>{
  if(m.ambiguousLegacy||m.audioCopy!==undefined&&!isCopy(m.audioCopy))return false;
  if(web){
    const row=await window.caches.match(audioKey(m),{cacheName:WEB_OFFLINE_AUDIO_CACHE});
    return !!row?.ok && m.sizeBytes>0 && (await row.blob()).size===m.sizeBytes;
  }
  if(!validUri(m.localUri,m.audioCopy,m.track.id,false))return false;
  const f=new File(m.localUri);
  return f.exists&&m.sizeBytes>0&&f.size===m.sizeBytes;
}
