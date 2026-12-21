import AsyncStorage from '@react-native-async-storage/async-storage';
import {AudioIntegrity} from './audioIntegrity';
import {Platform} from 'react-native';
import {appDurable} from '../storage/store';
import {isPlainObject} from '../storage/durable';
import {sanitizeDownloads} from '../storage/sanitize';
import {audioKey,discardCopy,rememberFiles,restoreDownload,restoreDownloads} from './downloadFiles';
import {DOWNLOAD_KEY,mergeDownloadChanges,repairDownloadMetadata,type DownloadChange,type DownloadIndex,sameAudio,wrongAudioLength} from './downloadRecord';
import {WEB_OFFLINE_AUDIO_CACHE} from '../storage/webOfflineAudio';
import {File} from 'expo-file-system';
import {rebaseDocumentUri} from '../library/libraryTools';
import type {DownloadedTrackMeta} from '../../types/music';

let tail=Promise.resolve();
const web=Platform.OS==='web';
function locked<T>(work:()=>Promise<T>):Promise<T>{
  const run=async()=>{
    if(web&&navigator.locks?.request)return navigator.locks.request('holysic-downloads',work);
    return work();
  };
  const job=tail.then(run);
  tail=job.then(()=>{},()=>{});
  return job;
}
async function primary(){
  const raw=await AsyncStorage.getItem(DOWNLOAD_KEY);
  const parsed=raw===null?{}:JSON.parse(raw);
  if(!isPlainObject(parsed))throw Error('download index not readable');
  const clean=sanitizeDownloads(parsed).value;
  // A moved Documents container cannot count as an edit to a legacy song.
  // Compare and clean up in the current container, never at an obsolete absolute path.
  if(!web)for(const row of Object.values(clean)){
    row.localUri=rebaseDocumentUri(row.localUri);
    if(row.artworkLocalUri)row.artworkLocalUri=rebaseDocumentUri(row.artworkLocalUri);
  }
  return {raw,parsed:clean};
}

export function reloadDownloads(current:()=>DownloadIndex,publish:(rows:DownloadIndex)=>void){
  return locked(async()=>{
    const {parsed}=await primary();
    publish(await restoreDownloads(parsed,current()));
  });
}

// Serialize only the small index operation, never the network transfer. An old
// artwork completion cannot resurrect a deleted track or overwrite a new one.
export function changeDownloads(changes:DownloadChange[],current:()=>DownloadIndex,publish:(rows:DownloadIndex)=>void){
  return locked(async()=>{
    if(!changes.length||appDurable.isGated(DOWNLOAD_KEY)||appDurable.isUnreadable(DOWNLOAD_KEY))return false;
    const {raw,parsed}=await primary();
    const repaired=new Map<string,DownloadedTrackMeta>();
    const replacedDamage:DownloadedTrackMeta[]=[];
    for(const change of changes){
      if(change.kind!=='add')continue;
      const id=change.row.track.id;
      const saved=parsed[id];
      if(!saved)continue;
      // Explicit re-download after a file/cache was lost. Never displace a
      // successful competing download. Ambiguous v1 collisions need a new copy.
      const conflicts=saved.audioCopy?[]:Object.values(parsed).filter(m=>m!==saved&&!m.audioCopy&&
        (web?audioKey(m)===audioKey(saved):m.localUri.toLowerCase()===saved.localUri.toLowerCase()));
      // An ordinary duplicate commit only checks the Cache Storage key,
      // not a possibly large audio body. Re-read bytes only when a local
      // scan already identified this exact generation as incomplete.
      const damaged=sameAudio(AudioIntegrity.find(id),saved);
      let missing:boolean,short=false;
      if(web){
        const response=await (await window.caches.open(WEB_OFFLINE_AUDIO_CACHE)).match(audioKey(saved));
        missing=!response?.ok;
        if(response?.ok&&damaged)short=wrongAudioLength(saved,(await response.blob()).size);
      }else{
        const file=new File(saved.localUri);
        missing=!file.exists;
        short=!missing&&damaged&&wrongAudioLength(saved,file.size);
      }
      if(!conflicts.length&&!saved.ambiguousLegacy&&!missing&&!short)return false;
      if(short){
        const row=repairDownloadMetadata(saved,change.row);
        if(!row)return false;
        repaired.set(id,row);
        replacedDamage.push(saved);
      }
      // Replacing one of a colliding pair cannot make the other trustworthy.
      for(const m of conflicts)parsed[m.track.id]={...m,ambiguousLegacy:true};
      delete parsed[id];
    }
    const next=mergeDownloadChanges(parsed,changes.map(change=>change.kind==='add'&&repaired.has(change.row.track.id)
      ?{...change,row:repaired.get(change.row.track.id)!}:change));
    if(!next)return false;
    if(web&&!navigator.locks?.request){
      // Old webviews: compare-and-publish synchronously, with no await between the two.
      if(window.localStorage.getItem(DOWNLOAD_KEY)!==raw)return false;
      window.localStorage.setItem(DOWNLOAD_KEY,JSON.stringify(next));
    }else if(!await appDurable.writeChecked(DOWNLOAD_KEY,next))return false;
    rememberFiles(next);
    const display={...current()};
    const cleaners:Promise<void>[]=[];
    for(const change of changes){
      if(change.kind==='add'){
        const id=change.row.track.id, fixed=repaired.get(id);
        display[id]=fixed?await restoreDownload(fixed,change.row).catch(()=>undefined)||
          {...fixed,artworkLocalUri:undefined}:change.row;
        continue;
      }
      const id=change.expected.track.id;
      const here=display[id];
      const old=parsed[id];
      const local=sameAudio(here,old)?here:change.expected;
      if(change.kind==='remove'){
        delete display[id];
        cleaners.push(discardCopy({...old,localUri:local.localUri,
          artworkLocalUri:web?local.artworkLocalUri:old.artworkLocalUri},next));
      }else if(change.kind==='details'){
        display[id]={...next[id],localUri:local.localUri};
        if(old.artworkCopy!==next[id].artworkCopy)
          cleaners.push(discardCopy({...old,artworkLocalUri:web?local.artworkLocalUri:old.artworkLocalUri},next,true));
      }else if(here&&sameAudio(here,old))display[id]={...here,folder:change.folder};
    }
    publish(display);
    replacedDamage.forEach(AudioIntegrity.clear);
    await Promise.allSettled(cleaners);
    return true;
  }).catch(()=>false);
}
