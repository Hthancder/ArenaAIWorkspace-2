import type {Track} from '../../types/music';
import type {DownloadIndex} from '../download/downloadRecord';
import {downloadPlaybackTrack} from '../download/downloadGroups';
import {devicePlaybackOnly} from '../audio/devicePlayback';
import {shuffledTracks} from '../library/listeningQueue';

// Keep a local artist out of the catalogue request, including a download
// explicitly pinned to this device. No implicit handoff of file metadata.
export function mixQuery(current:Track|null|undefined, seed?:string) {
  return seed || (current?.artist && !devicePlaybackOnly(current,true)
    ? current.artist + ' chill hits' : 'V-Pop Lo-Fi R&B hits');
}

export function savedMixPool(downloads:DownloadIndex, blocked:(t:Track)=>boolean) {
  const rows:Track[]=[];
  for(const [id,d] of Object.entries(downloads)){
    if(id!==d.track.id || blocked(d.track))continue;
    const t=downloadPlaybackTrack(d);
    if(t)rows.push(t);
  }
  return rows;
}

export function mixOrder(rows:readonly Track[], current?:Track|null) {
  const order=shuffledTracks(rows);
  // Avoid restarting the current recording as the first song of a new mix.
  if(current && order.length>1 && order[0].id===current.id && order[0].source===current.source){
    const i=order.findIndex(t=>t.id!==current.id||t.source!==current.source);
    if(i>0)[order[0],order[i]]=[order[i],order[0]];
  }
  return order;
}
