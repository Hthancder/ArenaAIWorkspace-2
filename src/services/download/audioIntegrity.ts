import type {DownloadedTrackMeta,Track} from '../../types/music';
import {sessionSource} from '../playback/sessionMedia';
import {sameAudio} from './downloadRecord';
import {recordingTagsConflict} from '../playback/recordingIdentity';

// A view of the latest local scan, not a second persisted download index.
// These entries are receipts for repair only and cannot appear as playable.
let damaged:readonly DownloadedTrackMeta[]=[];
let turn=0;
const listeners=new Set<()=>void>();
export const AudioIntegrity={
  begin:()=>++turn,
  publish(owner:number,rows:DownloadedTrackMeta[]){
    if(owner!==turn)return;
    damaged=rows.sort((a,b)=>b.downloadedAt-a.downloadedAt);
    listeners.forEach(notify=>notify());
  },
  clear(verifiedOld:DownloadedTrackMeta){
    const next=damaged.filter(row=>!sameAudio(row,verifiedOld));
    if(next.length===damaged.length)return;
    damaged=next;
    listeners.forEach(notify=>notify());
  },
  entries:()=>damaged,
  find:(id:string)=>damaged.find(m=>m.track.id===id),
  subscribe(notify:()=>void){
    listeners.add(notify);
    return ()=>{listeners.delete(notify);};
  },
};

/** The repair path uses an ID-based provider or its existing direct source.
 * A title/artist search is not permission to substitute another recording. */
export function audioRepairSource(track:Track,enabled:Partial<Record<string,boolean>>,expected?:DownloadedTrackMeta){
  if(expected&&(expected.track.id!==track.id||expected.track.source!==track.source||recordingTagsConflict(expected.track,track)))return;
  if(track.source==='audius'&&enabled.audius!==false&&/^https?:\/\//i.test(track.streamUrl??''))return 'audius';
  const source=sessionSource(track,undefined,true,enabled);
  if(source==='zing'||source==='soundcloud'||source==='bandcamp')return source;
}

export const repairSourceUnavailable=(vi:boolean)=>vi
  ?'Chưa có nguồn đúng bản thu để tải lại.':'No exact recording source is available to download again.';
