import {selected, type Selection} from './sourceSelection';
import {PLAYABLE_EXT,UNPLAYABLE_EXT} from '../audio/formatSniff';
import type {DownloadedTrackMeta,Track} from '../../types/music';

export const foldDeviceText=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').replace(/\s+/g,' ').trim();
export function deviceQueryMode(raw:string,link:boolean):'bulk'|'tag'|'link'|'device'|'normal'|'empty'{
  const trimmed=raw.trim();if(!trimmed)return 'empty';
  if(raw.split(/[\r\n]+/).filter(x=>x.trim()).length>=2)return 'bulk';
  if(trimmed.startsWith('#'))return 'tag';if(link)return 'link';
  if(/(?:^|\s)(?:[a-z]:[\\/]|~?\/[^\s]|\\\\|(?:file|content|blob):)/i.test(trimmed))return 'device';
  if(/(?:^|\s)\.{1,2}[\\/]|(?:^|\s)[^\s]+[\\/][^\s]+[\\/]/.test(trimmed))return 'device';
  // Use the same audio-format allowlist as the actual importer, including recognized but
  // unplayable files and local lyric companions. Test tokens too (a pasted filename plus a label).
  const mediaToken=trimmed.split(/\s+/).some(word=>{
    const name=word.replace(/[\x22'”’),;]+$/g,'');
    return PLAYABLE_EXT.test(name)||UNPLAYABLE_EXT.test(name)||/\.(?:lrc|m3u8?)$/i.test(name);
  });
  if(mediaToken)return 'device';
  return 'normal'; // punctuation within a single song title is not a delimiter
}
export interface IndexedDeviceTrack {track:Track;origin:'import'|'download';hay:string;uri?:string;isrc?:string}
export function deviceIndex(files:readonly {track:Track;name:string;size:number;path:string}[],downloads:Readonly<Record<string,DownloadedTrackMeta>>,
 verifyDownload:(m:DownloadedTrackMeta)=>boolean,importUri:(path:string)=>string|undefined):IndexedDeviceTrack[]{
  const out:IndexedDeviceTrack[]=[];
  const add=(track:Track,origin:IndexedDeviceTrack['origin'],extra:string,uri?:string)=>{
    const isrc=(track.isrc??'').replace(/-/g,'').toUpperCase();
    out.push({track,origin,hay:foldDeviceText([track.title,track.artist,track.album??'',extra].join(' ')),
      ...(uri?{uri}:{}),...(/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc)?{isrc}:{})});
  };
  for(const f of files)if(f.size>0)add(f.track,'import',f.name,importUri(f.path));
  for(const [id,m] of Object.entries(downloads))if(id===m.track.id&&m.sizeBytes>0&&verifyDownload(m))add(m.track,'download','',m.localUri);
  return out;
}
export function searchDeviceIndex(index:readonly IndexedDeviceTrack[],q:string,filter:Selection<string>,blocked:(t:Track)=>boolean,limit=30){
  const words=foldDeviceText(q).split(' ').filter(Boolean);if(!words.length)return [];
  const ids=new Set<string>(),uris=new Set<string>(),codes=new Set<string>(),rows:IndexedDeviceTrack[]=[];
  for(const r of index){
    if(filter!=='all'&&!selected(filter,r.track.source || '')||blocked(r.track)||!words.every(w=>r.hay.includes(w)))continue;
    const dup=ids.has(r.track.id)||!!r.uri&&uris.has(r.uri)||!!r.isrc&&codes.has(r.isrc);
    ids.add(r.track.id);if(r.uri)uris.add(r.uri);if(r.isrc)codes.add(r.isrc);
    if(!dup){rows.push(r);if(rows.length>=limit)break;}
  }
  return rows;
}

/** A download can also come back from its original catalogue. Prefer the device row
 * without folding another studio/live rendition merely because title and artist match. */
export function remainingCatalogTracks(tracks:readonly Track[],device:readonly IndexedDeviceTrack[]):Track[]{
 const ids=new Set(device.map(r=>r.track.id)),codes=new Set(device.map(r=>r.isrc).filter(Boolean));
 return tracks.filter(t=>{const code=t.isrc?.replace(/-/g,'').toUpperCase();
   if(ids.has(t.id)||code&&codes.has(code))return false;
   ids.add(t.id);if(code&&/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code))codes.add(code);return true;});
}
