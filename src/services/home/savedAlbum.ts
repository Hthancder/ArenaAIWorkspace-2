import type { AlbumSummary, DownloadedTrackMeta, Track } from '../../types/music';
import { deviceArtwork, deviceMediaUri } from '../audio/devicePlayback';

export type Downloads = Record<string,DownloadedTrackMeta>;
export type SavedAlbum = AlbumSummary & { onDevice:true; tracks:Track[]; ordered:boolean };
const positive=(n:unknown):n is number=>Number.isSafeInteger(n) && Number(n)>0 && Number(n)<10000;

export function albumPosition(item:{trackNumber?:unknown;discNumber?:unknown;discCount?:unknown;trackCount?:unknown}) {
  if (!positive(item.trackNumber) || !positive(item.discNumber)) return undefined;
  return {disc:item.discNumber,number:item.trackNumber,
    ...(item.discCount===1 && item.discNumber===1 && positive(item.trackCount) &&
      item.trackCount>=item.trackNumber ? {total:item.trackCount} : {})};
}

export function sameDownload(t:Track,meta?:DownloadedTrackMeta) {
  return !!meta && t.source==='itunes' && !!t.albumId && !t.isLive && !t.exactAppleRecording &&
    meta.track.id===t.id && meta.track.source===t.source && meta.track.albumId===t.albumId &&
    Number.isFinite(meta.downloadedAt) && meta.downloadedAt>0 && t.savedAlbumAt===meta.downloadedAt &&
    meta.sizeBytes>0 && deviceMediaUri(meta.localUri);
}

/** Only a complete, collision-free set of real positions can claim disc order. */
export function verifiedDiscOrder<T>(rows:readonly T[],track:(row:T)=>Track):T[]|undefined{
  const seen=new Set<string>();
  for(const row of rows){
    const pos=track(row).albumPosition;
    if(!pos||!positive(pos.disc)||!positive(pos.number))return;
    const key=pos.disc+'/'+pos.number;
    if(seen.has(key))return;
    seen.add(key);
  }
  return [...rows].sort((a,b)=>track(a).albumPosition!.disc-track(b).albumPosition!.disc||
    track(a).albumPosition!.number-track(b).albumPosition!.number);
}

// Never infer recording identity from a title, filename or artwork. Only group the download index.
export function savedAlbums(downloads:Downloads,blocked:(t:Track)=>boolean) {
  const grouped=new Map<string,Track[]>();
  for(const [key,meta] of Object.entries(downloads)){
    const t=meta.track;
    if(key!==t.id || t.source!=='itunes' || !t.albumId || !t.album || blocked(t))continue;
    const track:Track={...t,artworkUrl:deviceArtwork(t,meta.artworkLocalUri),savedAlbumAt:meta.downloadedAt};
    if(!sameDownload(track,meta))continue;
    delete track.streamUrl;
    delete track.synthPreset;
    const list=grouped.get(t.albumId)??[];
    list.push(track);
    grouped.set(t.albumId,list);
  }
  const albums:SavedAlbum[]=[];
  for(const [id,rows] of grouped){
    const sorted=verifiedDiscOrder(rows,t=>t);
    const ordered=!!sorted;
    const tracks=sorted??rows;
    const total=tracks[0].albumPosition?.total;
    const known=ordered && positive(total) && total>=tracks.length &&
      tracks.every(t=>t.albumPosition?.total===total && t.albumPosition.number<=total && t.albumPosition.disc===1);
    albums.push({onDevice:true,id,title:tracks[0].album!,artist:tracks[0].artist,ordered,
      artworkUrl:tracks.find(t=>t.artworkUrl)?.artworkUrl??'',tracks,trackCount:known?total:undefined});
  }
  return albums;
}

export async function readableRows(rows:Track[],downloads:Downloads,probe:(uri:string)=>Promise<boolean>,active=()=>true) {
  const valid:Track[]=[];
  for(let i=0;i<rows.length && active();i+=6){
    const batch=rows.slice(i,i+6);
    const results=await Promise.all(batch.map(async t=>{
      const meta=downloads[t.id];
      try{return sameDownload(t,meta) && await probe(meta.localUri);}catch{return false;}
    }));
    if(!active())return [];
    valid.push(...batch.filter((_,j)=>results[j]));
    if(i+6<rows.length)await new Promise(resolve=>setTimeout(resolve,0));
  }
  return valid;
}
