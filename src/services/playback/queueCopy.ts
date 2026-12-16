// The queue and Jukebox must agree on the exact local recording and occurrence.
// No network resolver is reachable through this lookup.
import {Platform} from 'react-native';
import type {Track} from '../../types/music';
import type {JourneySource} from './djJourney';
import {DOWNLOAD_KEY,sameAudio,samePinnedCopy,type DownloadIndex} from '../download/downloadRecord';
import {sameScheduleEdition} from '../ai-dj/scheduledTrack';
import {sameLocalFile} from '../local/moveIdentity';
import {LocalLibrary,isLocalTrack} from '../local/localLibrary';
import {privateDeviceTrack} from '../audio/devicePlayback';
import {MIDI_EXT} from '../audio/formatSniff';
const web=Platform.OS==='web';
type LocalFiles=ReturnType<typeof LocalLibrary.getState>['files'];
const localById=new WeakMap<LocalFiles,Map<string,LocalFiles[number]>>();
export function local(t:Track){
  const state=LocalLibrary.getState();
  if(!state.ready||state.scanning||state.error||!isLocalTrack(t))return;
  let files=localById.get(state.files);
  if(!files){
    files=new Map(state.files.map(f=>[f.track.id,f]));localById.set(state.files,files);
  }
  const f=files.get(t.id);
  if(f&&f.size>0&&!MIDI_EXT.test(f.name)&&sameLocalFile(t,f.track)&&sameScheduleEdition(t,f.track))return f.track;
}

/** Only the very same app-owned copy. A missed verification is never a
 * reason to request a similarly named track from an online catalogue. */
export function journeyCopy(t:Track,downloads:DownloadIndex):Track|undefined{
  if(!t?.id||t.isLive||t.synthPreset||t.exactAppleRecording||t.source==='synth'||t.source==='radio')return;
  if(isLocalTrack(t))return local(t);
  const row=downloads[t.id];
  if(samePinnedCopy(t,row)&&sameScheduleEdition(t,row.track))return row.track;
}
export function stored(t:Track,downloads:DownloadIndex,raw:DownloadIndex){
  const row=raw?.[t.id];
  return !!row?.track&&sameAudio(downloads[t.id],row)&&samePinnedCopy(t,row)&&sameScheduleEdition(t,row.track);
}
// Queue mode leaves the listener's ordinary stream choice untouched. It
// cannot turn a pinned, local or offline occurrence into a network source.
export const queuedStream=(t:Track,source:JourneySource)=>source==='queue'&&!!t.id&&!t.isLive&&
  !t.synthPreset&&t.source!=='synth'&&t.source!=='radio'&&!t.exactAppleRecording&&
  t.savedAlbumAt===undefined&&!privateDeviceTrack(t);
export function currentJourneySource(t:Track,downloads:DownloadIndex,source:JourneySource='device'){
  try{
    if(queuedStream(t,source))return true;
    return !!journeyCopy(t,downloads)&&(!web||isLocalTrack(t)||
      stored(t,downloads,JSON.parse(localStorage.getItem(DOWNLOAD_KEY)??'{}')));
  }catch{return false}
}
