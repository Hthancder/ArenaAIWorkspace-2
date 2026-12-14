import {readScheduleInputs} from './scheduleInputs';
import {buildScheduleOutput} from './scheduleProjection';
import {claimReadyAlerts, eligibleMusicOccurrence, runDueMusicSchedules, scheduleNeedsUpdate } from './musicSchedule';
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
    const foreground = () => alive && aiAvailableNow() && AppState.currentState === 'active' &&
      (Platform.OS !== 'web' || !document.hidden);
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
        if (!current() || !rows.some(row => scheduleNeedsUpdate(row, Date.now()))) return;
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
          if (foreground()) return runDueMusicSchedules(latest, now, build, started);
          // iOS may briefly finish an already-started task with explicit alerts;
          // neither a notification permission nor a reconnect starts a background run.
          if (!work || !await isDjWorkActive() || !current()) return latest;
          const optedIn = latest.filter(row=>!!row.readyAlertLanguage);
          const settled = runDueMusicSchedules(optedIn,now,build,started);
          if (optedIn === settled || !await musicSchedulingEnabled() || !await isDjWorkActive() || !current()) return latest;
          const completed = new Map(claimReadyAlerts(optedIn,settled).map(row=>[row.id,row]));
          return latest.map(row=>completed.get(row.id) ?? row);
        },undefined,()=>{
          if (!current() || (!work && !foreground())) throw Error('Schedule interrupted');
        });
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
      clearInterval(timer);
      state.remove();
      online();
      unsubscribe();
      settings();
      if (Platform.OS === 'web') document.removeEventListener('visibilitychange', transition);
    };
  }, []);
}
