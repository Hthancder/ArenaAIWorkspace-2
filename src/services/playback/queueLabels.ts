import {foldDeviceText} from '../search/deviceSearch';
import type {Track} from '../../types/music';

import {recordingYear,recordingLength} from './recordingTime';
export {recordingYear,recordingLength} from './recordingTime';

export type QueueLabel={
  text:string; title:string; duplicate:boolean; sameArtist:boolean; edition:string;
};

/** Match the tags already attached to this occurrence. Never dedupe the
 * queue or infer "live"/"studio" from time, year or recording identity. */
export function queueLabels(queue:readonly Track[]){
  const seen=new Set<string>(),repeated=new Set<string>();
  const versions=new Map<string,number>();
  const copies=new Map<string,{count:number;stats:Map<string,number>}>();
  const rows=queue.map(t=>{
    const title=foldDeviceText(t.title),artist=foldDeviceText(t.artist),album=foldDeviceText(t.album??'');
    const performance=JSON.stringify([title,artist]),identity=JSON.stringify([performance,album]);
    const year=recordingYear(t),duration=recordingLength(t),stats=[year,duration].filter(Boolean).join(' · ');
    if(seen.has(title))repeated.add(title);
    seen.add(title);
    versions.set(performance,(versions.get(performance)??0)+1);
    const group=copies.get(identity)??{count:0,stats:new Map<string,number>()};
    group.count++;group.stats.set(stats,(group.stats.get(stats)??0)+1);
    copies.set(identity,group);
    return {title,performance,group,stats,text:[title,artist,album,year,duration].filter(Boolean).join(' ')};
  });
  const indexed:QueueLabel[]=rows.map(({title,performance,group,stats,text})=>({
    title,text,sameArtist:(versions.get(performance)??0)>1,
    // Keep the ordinal when the visible facts are still identical, or unknown.
    duplicate:group.count>1 && (!stats||group.stats.size<2||(group.stats.get(stats)??0)>1),
    edition:group.stats.size>1?stats:'',
  }));
  return {indexed,repeated};
}
