import {currentOutput,outputAt,setRunOutput} from './scheduleRuns';
import {matchesDraftProof,projectTextJob} from './scheduleProjection';
import {readScheduleInputs} from './scheduleInputs';
import {historyEpoch} from '../storage/listeningAccess';
import {aiOnlineEpoch,sameAiConnection} from '../net/aiAvailability';
import type { Track } from '../../types/music';
import { isBlacklisted } from '../library/libraryTools';
import { scheduleReadyAlert, scheduleSourceTracks, type MusicSchedule,type ScheduleReceipt } from './musicSchedule';
import { readMusicSchedules, readScheduleMusic, readScheduleBlacklist, transactMusicSchedules } from './musicScheduleStore';
import { musicSchedulingEnabled } from './useMusicScheduleRunner';
import type { ScheduleHistoryRef } from './scheduleHistory';

// A read error is not a revocation. Only a confirmed missing/blocked member retires the
// exact receipt. Re-liking that id can feed a later occurrence, never reopen this one.
async function retireWithdrawnReceipt(row:MusicSchedule,receipt:ScheduleReceipt) {
  if (!receipt) return;
  await transactMusicSchedules(async rows=>{
    const current=rows.find(item=>item.id===row.id && item.anchor===row.anchor);
    const live=current&&outputAt(current,receipt.at);
    if (!current || live?.state!=='ready' || live.at!==receipt.at || current.rev!==row.rev || live.result?.stamp!==receipt.result?.stamp ||
        live.trackIds.length!==receipt.trackIds.length || live.trackIds.some((id,i)=>id!==receipt.trackIds[i]) ||
        !await musicSchedulingEnabled()) return rows;
    return rows.map(item=>item===current ? setRunOutput(current,
      {at:live.at,state:'source_changed',trackIds:[],saveState:live.saveState}) : item);
  });
}

export const readCurrentScheduleDraft = (row:MusicSchedule, blocked:(track:Track)=>boolean) => {
  const at=row.receipt?.at;
  if (at==null || row.paused || row.receipt?.state!=='ready') return Promise.resolve(undefined);
  const checkedAt=row.history?.find(event=>event.state==='ready' && event.at===at)?.checkedAt;
  return readScheduleHistoryDraft({id:row.id,anchor:row.anchor,at,checkedAt},blocked);
};

export async function readDjReadyTap(id: string, blocked: (track: Track)=>boolean) {
  const row = (await readMusicSchedules()).find(item=>scheduleReadyAlert(item)?.id===id);
  if (!row?.receipt) return;
  const {at} = row.receipt;
  const event = [...(row.history ?? [])].reverse().find(item=>item.at===at && item.state==='ready');
  const ref = {id:row.id, anchor:row.anchor, at, checkedAt:event?.checkedAt};
  if (await readScheduleHistoryDraft(ref,blocked)) return ref;
}

export async function readScheduleHistoryDraft(ref: ScheduleHistoryRef, blocked: (track: Track) => boolean) {
  const epoch=aiOnlineEpoch();
  const receiptOf=(row:MusicSchedule|undefined)=>currentOutput(row,ref);
  if (!await musicSchedulingEnabled()) return;
  const latest = async () => (await readMusicSchedules()).find(row => row.id === ref.id);
  const row = await latest();
  const receipt = receiptOf(row);
  if (!row || !receipt?.trackIds.length) return;
  const music = await readScheduleMusic(!row.source,!!row.source);
  const source = scheduleSourceTracks(row,music.liked,music.playlists);
  const tracks = receipt.trackIds.map(id => source?.find(track => track.id === id));
  const blacklist = await readScheduleBlacklist();
  const current=await latest();
  const currentReceipt = receiptOf(current);
  if (!sameAiConnection(epoch) || current?.rev!==row.rev)return;
  if (!currentReceipt || (currentReceipt.trackIds.length !== receipt.trackIds.length ||
    currentReceipt.trackIds.some((id,index) => id !== receipt.trackIds[index])) ||
    !await musicSchedulingEnabled()) return;
  if (!tracks.every((track): track is Track => !!track && !isBlacklisted(track,blacklist)) || !matchesDraftProof({...row,receipt},tracks)) {
    await retireWithdrawnReceipt(row,receipt);
    return;
  }
  return !sameAiConnection(epoch)||!currentOutput(row,ref)||tracks.some(blocked) ? undefined : tracks;
}

/** Never trust cached evidence from another tab or an old panel. Look up the
 * receipt, rederive its result, then recheck settings, ledger and erase epoch. */
export async function readScheduleJobResult(ref:ScheduleHistoryRef,blocked:(t:Track)=>boolean,vi:boolean){
  const epoch=aiOnlineEpoch();
  if(!await musicSchedulingEnabled())return;
  const load=async()=>(await readMusicSchedules()).find(r=>r.id===ref.id&&r.anchor===ref.anchor);
  const row=await load(),receipt=currentOutput(row,ref),proof=receipt?.result;
  if(!row||!receipt||!proof)return;
  const data=(await readScheduleInputs([row],blocked))(row);
  if(!data)throw Error('Unavailable result source');
  const projection=projectTextJob(row,data,proof.asOf,vi);
  if(!sameAiConnection(epoch)||!await musicSchedulingEnabled()||JSON.stringify(await load())!==JSON.stringify(row)||
     (data.history && data.history.epoch!==await historyEpoch())||!currentOutput(row,ref)||!sameAiConnection(epoch))return;
  if(projection?.proof.stamp!==proof.stamp){
    await retireWithdrawnReceipt(row,receipt);
    return;
  }
  return projection.view;
}

export async function readCurrentScheduleResult(row:MusicSchedule,blocked:(t:Track)=>boolean,vi:boolean){
  const at=row.receipt?.at;
  if(at===undefined || !row.receipt?.result || row.paused || row.receipt.state!=='ready')return;
  const checkedAt=row.history?.find(e=>e.at===at&&e.state==='ready')?.checkedAt;
  return readScheduleJobResult({id:row.id,anchor:row.anchor,at,checkedAt},blocked,vi);
}
