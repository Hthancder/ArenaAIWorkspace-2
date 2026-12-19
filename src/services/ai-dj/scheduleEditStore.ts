import {runAiDjAgentTurn} from '../ai/appRuntime';
import {checkScheduleRecording} from './scheduledTrack';
import {applySchedulePreview,type ScheduleEditIntent,type ScheduleEditPreview} from './scheduleEdit';
import {readScheduleMusic,readMusicSchedules,transactMusicSchedules,MUSIC_SCHEDULE_KEY} from './musicScheduleStore';
import {scheduleSourceTracks,type MusicSchedule} from './musicSchedule';
import {musicSchedulingEnabled} from './useMusicScheduleRunner';
import {PLAYLIST_KEY} from '../storage/playlistMutations';
import {AI_SETTINGS_STORAGE_KEY} from '../ai/settings/settingsRepository';

/** Direct schedule inspector: only typed listener words travel to the selected provider. */
export async function interpretScheduleEdit(message:string,vi:boolean,signal:AbortSignal){
 let result:ScheduleEditIntent|undefined;
 const answer=await runAiDjAgentTurn({message,history:[],context:{appLanguage:vi?'vi':'en',sources:[],scheduleEditMode:'selected'}},{
   search:async()=>{throw Error('No catalogue scope');},nowPlaying:async()=>undefined,resolve:()=>[],offer:async()=>undefined,
   offerScheduleEdit(op,toolSignal){if(signal.aborted||toolSignal.aborted)throw Error('Cancelled');result=op;}
 },signal,{},false);
 return {intent:result,reply:answer.value.reply};
}

export async function saveReviewedSchedule(preview:ScheduleEditPreview,isCurrent:()=>boolean){
 let expected:MusicSchedule|undefined,originalRows:string|undefined;
 let synced=true;
 const check=()=>{
   if(!isCurrent())throw Error('Dismissed');
   if(typeof document!=='undefined'&&typeof window!=='undefined'){
      const settings=JSON.parse(window.localStorage.getItem(AI_SETTINGS_STORAGE_KEY)??'null');
      if(!settings?.masterEnabled||!settings.enabledFeatureIds?.includes('ai-dj')||
        JSON.stringify(JSON.parse(window.localStorage.getItem(MUSIC_SCHEDULE_KEY)??'null'))!==originalRows)throw Error('Schedule or authority changed');
      if(expected?.source){
        const playlists:unknown=JSON.parse(window.localStorage.getItem(PLAYLIST_KEY)??'null');
        if(!Array.isArray(playlists)||playlists.filter(p=>p?.id===expected!.source!.playlistId).length!==1||!scheduleSourceTracks(expected,[],playlists))throw Error('Source changed');
      }
   }
 };
 try{
  const rows=await transactMusicSchedules(async rows=>{
    originalRows=JSON.stringify(rows);
    if(!isCurrent()||!await musicSchedulingEnabled())throw Error('Schedule disabled');
    const live=rows.find(r=>r.id===preview.target.id);
    if(!live||live.source&&!scheduleSourceTracks(live,[],(await readScheduleMusic(false,true)).playlists))throw Error('Source unavailable');
    if(live.job?.kind==='play' && (!live.recording || await checkScheduleRecording(live.recording)!=='ready'))throw Error('Recording unavailable');
    if(!await musicSchedulingEnabled())throw Error('Schedule disabled');
    const next=applySchedulePreview(rows,preview);expected=next.find(r=>r.id===live.id);return next;
  },value=>{synced=value;},check);
  return {rows,synced};
 }catch(err){
  // A failed write acknowledgement is not permission to write twice.
  if(expected&&isCurrent()&&await musicSchedulingEnabled()){
   const rows=await readMusicSchedules(),live=rows.find(r=>r.id===expected!.id);
   if(JSON.stringify(live)===JSON.stringify(expected))return {rows,synced:false};
  }
  throw err;
 }
}
