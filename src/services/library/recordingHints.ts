import type {Track} from '../../types/music';
import {foldDeviceText} from '../search/deviceSearch';
import {recordingLength,recordingYear} from '../playback/queueLabels';
import {editionKey} from '../playback/recordingIdentity';

export function recordingFacts(t:Track) {
  return [recordingYear(t),recordingLength(t)].filter(Boolean).join(' · ');
}

// Use the unfiltered shelf for stable labels across sorts and searches.
// Repeated listening events for one ID are one recording, not a new edition.
export function recordingHints(rows:readonly Track[],query='',options?:{
  keyOf?:(track:Track)=>string;compact?:boolean;
}){
  const keyOf=options?.keyOf??((track:Track)=>track.id);
  const groups=new Map<string,Track[]>();
  const seen=new Set<string>();
  const hints=new Map<string,string>();
  const technical=/(?:^|\s)(?:\d{4}|\d{1,3}:\d{2}(?::\d{2})?)(?:\s|$)/.test(query);
  for(const t of rows){
    const id=keyOf(t);
    if(seen.has(id))continue;
    seen.add(id);
    const key=JSON.stringify([foldDeviceText(t.title),foldDeviceText(t.artist)]);
    const group=groups.get(key);
    if(group)group.push(t);
    else groups.set(key,[t]);
  }
  for(const group of groups.values()){
    if(group.length===1&&!technical)continue;
    const albums=new Set(group.map(t=>foldDeviceText(t.album??'')));
    const ties=new Map<string,string[]>();
    const uniqueLengths=options?.compact?new Set(group.map(recordingLength)).size:0;
    for(const t of group){
      const id=keyOf(t), album=albums.size>1?t.album:'';
      const year=recordingYear(t);
      // Small playlist rows need just the distinguishing facts. Avoid
      // repeating a release year that's already visible in the album title.
      const hasYear=year&&foldDeviceText(album??'').split(/\D+/).includes(year);
      const label=(options?.compact?
        [!hasYear?year:'',album,(technical||uniqueLengths>1||!year&&!album)?recordingLength(t):'']:
        [recordingFacts(t),album]).filter(Boolean).join(' · ');
      const key=foldDeviceText(label);
      const ids=ties.get(key);
      if(ids)ids.push(id);
      else ties.set(key,[id]);
      if(label)hints.set(id,label);
    }
    for(const ids of ties.values()){
      if(ids.length<2)continue;
      ids.sort().forEach((id,i)=>hints.set(id,['#'+(i+1),hints.get(id)].filter(Boolean).join(' · ')));
    }
  }
  return hints;
}

/** The smallest *actual* distinction for the active recording. No badge on
 * an ordinary one-version queue and no invented label for identical tags. */
export function nowPlayingEdition(track:Track,queue:readonly Track[]):string{
  const title=foldDeviceText(track.title),own=editionKey(track);
  const peers=queue.filter(t=>foldDeviceText(t.title)===title&&editionKey(t)!==own);
  if(!peers.length)return '';
  for(const read of [recordingYear,(t:Track)=>t.album??'',(t:Track)=>t.artist,recordingLength]){
    const label=read(track),folded=foldDeviceText(label);
    if(folded&&peers.every(t=>foldDeviceText(read(t))!==folded))return label;
  }
  return '';
}
