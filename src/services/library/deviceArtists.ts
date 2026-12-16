import type {CollectionTarget} from '../../context/HolySicContext';
import type {Track} from '../../types/music';
import {deviceArtwork,privateDeviceTrack} from '../audio/devicePlayback';
import {samePinnedCopy,type DownloadIndex} from '../download/downloadRecord';
import {savedAlbums} from '../home/savedAlbum';
import {foldDeviceText,type IndexedDeviceTrack} from '../search/deviceSearch';

export type DeviceArtist = {
  key:string; name:string; works:Track[]; jacket:Track; latest:number;
};

// Search softly; group conservatively. A name, even one with identical
// diacritics, is never proof that we have a particular catalogue artist.
export const catalogArtistKey=(id:string)=>JSON.stringify(['itunes','id',id]);
const clean=(s:string)=>typeof s==='string'?s.normalize('NFC').replace(/\s+/g,' ').trim():'';
export function creditKey(t:Track,name=clean(t.artist||'')) {
  if(t.artistId&&t.source==='itunes')return catalogArtistKey(t.artistId);
  return t.artistId?JSON.stringify([t.source,'id',t.artistId]):JSON.stringify([t.source,'credit',name.toLowerCase()]);
}

// The native menu and the in-app sheet must land on the same collection.
// No private file credit should be implicitly sent to an online catalogue.
export function recordLink(t:Track,kind:'artist'|'album',online:boolean):CollectionTarget {
  if(!online||privateDeviceTrack(t)||t.savedAlbumAt!==undefined){
    const artistKey=creditKey(t);
    if(kind==='album'&&t.albumId)return {kind:'offline',artistKey,albumId:t.albumId,name:t.album};
    return {kind:'offline',artistKey,name:t.artist};
  }
  if(kind==='album'&&t.albumId)return {kind:'album',id:t.albumId};
  return {kind:'artist',id:t.artistId||t.artist,name:t.artist};
}

export function artistMatches(artist:DeviceArtist,q:string) {
  const hay=foldDeviceText(artist.name);
  return foldDeviceText(q).split(' ').every(word=>hay.includes(word));
}

export function deviceArtists(rows:readonly IndexedDeviceTrack[],downloads:DownloadIndex,blocked:(t:Track)=>boolean) {
  const artists=new Map<string,DeviceArtist>();
  const seen=new Set<string>();
  for(const row of rows) {
    const t=row.track;
    const name=clean(t.artist);
    if(!name || t.isLive || t.exactAppleRecording || blocked(t) || seen.has(t.id))continue;
    const m=row.origin==='download'?downloads[t.id]:undefined;
    const track={...t,artworkUrl:deviceArtwork(t,m?.artworkLocalUri)};
    if(row.origin==='download') {
      if(!m)continue;
      track.savedAlbumAt=m.downloadedAt;
      if(!samePinnedCopy(track,m))continue;
    } else if(!privateDeviceTrack(track))continue;
    delete track.streamUrl;
    delete track.synthPreset;
    seen.add(t.id);
    const key=creditKey(t,name);
    const artist=artists.get(key)??{key,name,works:[] as Track[],jacket:track,latest:0};
    artist.works.push(track);
    if(!artist.jacket.artworkUrl&&track.artworkUrl)artist.jacket=track;
    artist.latest=Math.max(artist.latest,m?.downloadedAt??0);
    artists.set(key,artist);
  }
  return [...artists.values()].sort((a,b)=>b.works.length-a.works.length || b.latest-a.latest || a.name.localeCompare(b.name));
}

// Re-use the album reader's disc / track validation. A compilation only
// lists this credit's own copies here, not unrelated guest performances.
export function albumsOf(artist:DeviceArtist|undefined,downloads:DownloadIndex) {
  if(!artist)return [];
  const own:DownloadIndex=Object.create(null);
  for(const t of artist.works)if(t.savedAlbumAt!==undefined&&samePinnedCopy(t,downloads[t.id]))own[t.id]=downloads[t.id];
  return savedAlbums(own,()=>false);
}
