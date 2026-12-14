// A field filter is not a new source of metadata. Only compare complete, safe
// display labels. Keep accents and edition suffixes ("Sơn" != "Son"); the
// separate free-text saved search can still find words without accents.
import type {Track} from '../../types/music';

export type RecordingFilter={artist?:string;album?:string;title?:string};
export const labelField={type:'string',maxLength:80} as const;
export const validLabel=(s:unknown):s is string=>typeof s==='string'&&
  (s===''||s.length<=80&&!!s.trim()&&!/(?:[a-z][a-z0-9+.-]*:|www\.|[\\/]|[\u0000-\u001f\u007f]|\p{Cf})/iu.test(s));
const key=(s:string)=>s.normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase();

export function recordingFilter(q:RecordingFilter) {
  const title=q.title&&key(q.title),album=q.album&&key(q.album),artist=q.artist&&key(q.artist);
  const exact=(label:unknown,wanted:string)=>validLabel(label)&&key(label)===wanted;
  return (track:Track)=>{
    if(title&&!exact(track.title,title)||album&&!exact(track.album,album))return false;
    if(!artist)return true;
    const credits=Array.isArray(track.artists)&&track.artists[0]?track.artists.slice(0,4):[track.artist];
    return credits.some(name=>exact(name,artist));
  };
}
