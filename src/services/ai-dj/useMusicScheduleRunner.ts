import {readScheduleInputs} from './scheduleInputs';
import {buildScheduleOutput} from './scheduleProjection';
import {playScheduledRecording} from './schedulePlayback';
import {checkScheduleRecording,type SchedulePlayResult} from './scheduledTrack';
import {claimReadyAlerts, claimManualPlayback, eligibleMusicOccurrence, finishSchedulePlayback, recordPlaybackLoss, runDueMusicSchedules, scheduleNeedsUpdate, type MusicSchedule} from './musicSchedule';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { aiSettingsRepository } from '../ai/appRuntime';
import type { Playlist, Track } from '../../types/music';
import { reconcileMusicScheduleNotifications, readMusicSchedules, transactMusicSchedules, watchMusicSchedules } from './musicScheduleStore';
import { beginDjWork, isDjWorkActive, endDjWork } from '../notify/djScheduleReminders';
import { aiAvailableNow, aiOnlineEpoch, observeAiAvailability, sameAiConnection } from '../net/aiAvailability';

export async function musicSchedulingEnabled() {
  if (!aiAvailableNow()) return false;
  const epoch = aiOnlineEpoch();
  const settings = await aiSettingsRepository.load(true);
  return sameAiConnection(epoch) && settings.masterEnabled && settings.enabledFeatureIds.includes('ai-dj');
}

function activeWindow(){
  return aiAvailableNow() && AppState.currentState==='active' && (Platform.OS!=='web'||!document.hidden);
}

// Check the selected recording twice only on a transient source read failure.
// No provider token, transport mutation or calendar write is retried.
export async function confirmScheduleTrack(pick:NonNullable<MusicSchedule['recording']>){
  const check=()=>checkScheduleRecording(pick).catch(()=>'failed' as const);
  const result=await check();
  return result==='failed' && activeWindow() ? check() : result;
}

async function dispatchReservedPlayback(claim:MusicSchedule,eligible:()=>boolean){
  const checked=claim.history?.find(e=>e.at===claim.receipt?.at)?.checkedAt;
  const active=()=>checked!==undefined && Date.now()>=checked && Date.now()-checked<45000 && eligible() && activeWindow();
  const current=async()=>{
    if(!active()||!await musicSchedulingEnabled())return false;
    const live=(await readMusicSchedules()).find(row=>row.id===claim.id);
    return !!live && !live.paused && !live.importedTemplate && !!live.playApproved && !!live.recording &&
      live.receipt?.playback==='pending' && JSON.stringify(live)===JSON.stringify(claim) && active();
  };
  let status:SchedulePlayResult='foreground';
  let dispatched=false;
  let interrupted=false,committed=false;
  const recordLoss=async()=>{
    await transactMusicSchedules(async rows=>{
      const i=rows.findIndex(row=>row.id===claim.id);
      if(i<0 || !await musicSchedulingEnabled())return rows;
      const update=recordPlaybackLoss(rows[i],claim);
      return update===rows[i]?rows:rows.map((row,index)=>index===i?update:row);
    });
  };
  const onLoss=()=>{
    interrupted=true;
    if(committed)void recordLoss().catch(()=>undefined);
  };
  try{
    if(claim.recording && await current()){
      // Take the output generation before inspecting the selected file.
      // Resolving an exact source may itself span a system interruption.
      dispatched=true;
      status=await playScheduledRecording(claim.recording,current,onLoss);
    }
  }catch{status=dispatched?'uncertain':'failed';}
  // If a process dies, a later visit ages the claim into 'uncertain'.
  // A rollback would let another visible tab start the same song again.
  await transactMusicSchedules(rows=>{
    const i=rows.findIndex(row=>row.id===claim.id);
    if(i===-1)return rows;
    const done=finishSchedulePlayback(rows[i],claim,status);
    return done===rows[i]?rows:rows.map((item,index)=>index===i?done:item);
  });
  // Loss can race the first storage receipt. Only the exact acknowledged
  // occurrence may transition, even when the write finishes later.
  committed=true;
  if(interrupted && status==='started')await recordLoss();
  return status;
}

/** Recovery is a fresh listener gesture. The persisted ticket is fenced by
 * the exact row revision; even a double-tap across two tabs spends it once. */
export async function retryScheduledPlayback(expected:MusicSchedule,isCurrent:()=>boolean){
  const epoch=aiOnlineEpoch();
  const active=()=>isCurrent()&&sameAiConnection(epoch)&&activeWindow();
  const rows=await transactMusicSchedules(async rows=>{
    if(!active()||!await musicSchedulingEnabled())throw Error('Closed');
    const i=rows.findIndex(row=>row.id===expected.id);
    if(i<0||JSON.stringify(rows[i])!==JSON.stringify(expected))throw Error('Schedule changed');
    const updated=claimManualPlayback(rows[i],Date.now());
    return rows.map((item,index)=>index===i?updated:item);
  },undefined,()=>{if(!active())throw Error('Dismissed');});
  return dispatchReservedPlayback(rows.find(row=>row.id===expected.id)!,active);
}

export function useMusicScheduleRunner(blocked: (track: Track) => boolean, liked: readonly Track[], playlists: readonly Playlist[]) {
  const isBlocked = useRef(blocked);
  isBlocked.current = blocked;
  useEffect(() => {
    if (aiAvailableNow()) void reconcileMusicScheduleNotifications()?.catch(() => undefined);
  }, [blocked, liked, playlists]);
  useEffect(() => {
    let alive = true;
    let running = false;
    let recheck = false;
    const foreground = () => alive && activeWindow();
    let wake:ReturnType<typeof setTimeout>|undefined;
    // Only time continuously spent online in the foreground qualifies. In particular,
    // reopening or reconnecting inside the 10-minute timer grace never runs a missed job.
    let availableSince = foreground() ? Date.now() : undefined;
    let generation = 0;
    const tick = async () => {
      if (!foreground() || availableSince===undefined) return;
      if (running) { recheck = true; return; }
      running = true;
      const epoch = aiOnlineEpoch(), started = availableSince, turn = generation;
      const began=Date.now();
      const current = () => alive && sameAiConnection(epoch) && generation===turn && Date.now()-began<=60000;
      let work = false;
      try {
        const rows = await readMusicSchedules();
        if(!current())return;
        clearTimeout(wake);
        const now=Date.now();
        const first=Math.min(...rows.map(r=>!r.paused&&r.job?.kind==='play'&&r.nextAt!==null&&r.nextAt>now?r.nextAt:Infinity));
        if(first<Infinity)wake=setTimeout(()=>void tick(),Math.min(first-now+5,2147483647));
        if (!rows.some(row => scheduleNeedsUpdate(row, now))) return;
        let claims:MusicSchedule[]=[];
        await transactMusicSchedules(async latest => {
          if (!current() || !foreground() || !await musicSchedulingEnabled() || !current()) return latest;
          const now = Date.now();
          // Do not read likes, playlists or the blocked list to record a miss.
          const due = latest.filter(row=>eligibleMusicOccurrence(row,now,started)!==null);
          if (!due.length) return foreground() ? runDueMusicSchedules(latest,now,()=>[],started) : latest;
          if (!foreground()) return latest;
          if (due.some(row=>!!row.readyAlertLanguage)) work = await beginDjWork();
          if (!current() || (!work && !foreground())) return latest;
          const inputs=await readScheduleInputs(due,track=>isBlocked.current(track));
          if (!current() || !await musicSchedulingEnabled() || !current()) return latest;
          const build = (row: (typeof latest)[number]) => {
            const data=inputs(row);
            try {return data?buildScheduleOutput(row,data,now):null;}
            catch {return null;}
          };
          if (foreground()) {
            const settled=runDueMusicSchedules(latest,now,build,started,true);
            // Only a fresh transition inside THIS transaction confers authority.
            // Seeing a pending marker on reload or from another tab never does.
            claims=settled.filter((row,i)=>row.receipt?.playback==='pending' &&
              latest[i].receipt?.at!==row.receipt.at);
            return settled;
          }
          // iOS may briefly finish an already-started task with explicit alerts;
          // neither a notification permission nor a reconnect starts a background run.
          if (!work || !await isDjWorkActive() || !current()) return latest;
          const optedIn = latest.filter(row=>!!row.readyAlertLanguage);
          const settled = runDueMusicSchedules(optedIn,now,build,started);
          if (optedIn === settled || !await musicSchedulingEnabled() || !await isDjWorkActive() || !current()) return latest;
          const completed = new Map(claimReadyAlerts(optedIn,settled).map(row=>[row.id,row]));
          return latest.map(row=>completed.get(row.id) ?? row);
        },undefined,()=>{
          if (!current() || ((!work||claims.length>0) && !foreground())) throw Error('Schedule interrupted');
        });
        for(const row of claims){
          await dispatchReservedPlayback(row,()=>current() && foreground()).catch(()=>undefined);
        }
      } catch {
        // Leave the persisted occurrence intact on storage failure.
      } finally {
        if (work) await endDjWork();
        running = false;
        if (recheck) { recheck=false; void tick(); }
      }
    };
    const timer = setInterval(() => void tick(), 15000);
    const reconcile = () => {
      if (foreground() || !aiAvailableNow()) void reconcileMusicScheduleNotifications()?.catch(() => undefined);
    };
    const transition = () => {
      if (!foreground()) {
        availableSince=undefined;
        if (!aiAvailableNow()) reconcile();
        return;
      }
      if (availableSince===undefined) { availableSince=Date.now(); generation++; }
      reconcile();
      void tick();
    };
    const online = observeAiAvailability(transition);
    const state = AppState.addEventListener('change', transition);
    const unsubscribe = watchMusicSchedules(() => void tick());
    const settings = aiSettingsRepository.subscribe(() => { reconcile(); void tick(); });
    if (Platform.OS === 'web') document.addEventListener('visibilitychange', transition);
    transition();
    return () => {
      alive = false;
      clearInterval(timer);clearTimeout(wake);
      state.remove();
      online();
      unsubscribe();
      settings();
      if (Platform.OS === 'web') document.removeEventListener('visibilitychange', transition);
    };
  }, []);
}
