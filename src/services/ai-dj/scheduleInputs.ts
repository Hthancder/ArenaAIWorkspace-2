import AsyncStorage from '@react-native-async-storage/async-storage';
import type {ListeningEvent,Track} from '../../types/music';
import {HISTORY,historyEpoch,listeningLock} from '../storage/listeningAccess';
import {isBlacklisted} from '../library/libraryTools';
import {usesTracks} from './scheduleJob';
import type {MusicSchedule} from './musicSchedule';
import {readScheduleBlacklist,readScheduleMusic} from './musicScheduleStore';
import type {ScheduleInputs} from './scheduleProjection';

async function readPlays(){
  return listeningLock(async()=>{
    const epoch=await historyEpoch();
    const data:unknown=JSON.parse(await AsyncStorage.getItem(HISTORY)??'[]');
    if(!Array.isArray(data)||await historyEpoch()!==epoch)throw Error('History unavailable');
    return {events:data as ListeningEvent[],epoch};
  },true);
}

/** Read each required source once per due batch. No implicit union: a private
 * prompt cannot see a recap's plays and a playlist cannot see the user's likes.
 * A damaged source must not keep an unrelated punctual task from running. */
export async function readScheduleInputs(rows:readonly MusicSchedule[],blocked:(track:Track)=>boolean){
  const tracks=rows.filter(r=>usesTracks(r.job));
  const [liked,playlists,history,policy]=await Promise.all([
    tracks.some(row=>!row.source)?readScheduleMusic(true,false).then(x=>x.liked).catch(()=>undefined):undefined,
    tracks.some(row=>row.source)?readScheduleMusic(false,true).then(x=>x.playlists).catch(()=>undefined):undefined,
    rows.some(r=>r.job?.kind==='recap' && r.job.historyApproved===true)?readPlays().catch(()=>undefined):undefined,
    rows.some(r=>r.job?.kind!=='note'&&r.job?.kind!=='play')?readScheduleBlacklist().then(value=>({value})).catch(()=>undefined):undefined,
  ]);
  return (row:MusicSchedule):ScheduleInputs|undefined=>{
    if(row.job?.kind==='play')return;
    if(row.job?.kind==='note')return {liked:[],playlists:[],blocked:()=>true};
    if(!policy)return;
    const reject=(t:Track)=>blocked(t)||isBlacklisted(t,policy.value);
    if(row.job?.kind==='recap')return row.job.historyApproved && history ? {history,liked:[],playlists:[],blocked:reject}:undefined;
    if(!row.source)return liked?{liked,playlists:[],blocked:reject}:undefined;
    const id=row.source.playlistId;
    return playlists?{liked:[],playlists:playlists.filter(p=>p.id===id),blocked:reject}:undefined;
  };
}
