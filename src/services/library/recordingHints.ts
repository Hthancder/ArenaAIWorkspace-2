import type {Track} from '../../types/music';
import {foldDeviceText} from '../search/deviceSearch';
import {recordingLength,recordingYear} from '../playback/queueLabels';

export function recordingFacts(t:Track) {
  return [recordingYear(t),recordingLength(t)].filter(Boolean).join(' · ');
}

// Use the unfiltered shelf for stable labels across sorts and searches.
// Repeated listening events for one ID are one recording, not a new edition.
export function recordingHints(rows:readonly Track[],query=''){
  const groups=new Map<string,Track[]>();
  const seen=new Set<string>();
  const hints=new Map<string,string>();
  const technical=/(?:^|\s)(?:\d{4}|\d{1,3}:\d{2}(?::\d{2})?)(?:\s|$)/.test(query);
  for(const t of rows){
    if(seen.has(t.id))continue;
    seen.add(t.id);
    const key=JSON.stringify([foldDeviceText(t.title),foldDeviceText(t.artist)]);
    const group=groups.get(key);
    if(group)group.push(t);
    else groups.set(key,[t]);
  }
  for(const group of groups.values()){
    if(group.length===1&&!technical)continue;
    const albums=new Set(group.map(t=>foldDeviceText(t.album??'')));
    const ties=new Map<string,string[]>();
    for(const t of group){
      const label=[recordingFacts(t),albums.size>1?t.album:''].filter(Boolean).join(' · ');
      const key=foldDeviceText(label);
      const ids=ties.get(key);
      if(ids)ids.push(t.id);
      else ties.set(key,[t.id]);
      if(label)hints.set(t.id,label);
    }
    for(const ids of ties.values()){
      if(ids.length<2)continue;
      ids.sort().forEach((id,i)=>hints.set(id,['#'+(i+1),hints.get(id)].filter(Boolean).join(' · ')));
    }
  }
  return hints;
}
