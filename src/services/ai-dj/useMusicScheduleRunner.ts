import { claimReadyAlerts, runDueMusicSchedules, scheduleNeedsUpdate, scheduleSourceTracks } from './musicSchedule';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { aiSettingsRepository } from '../ai/appRuntime';
import { buildListeningSession, sessionCandidates } from '../playback/listeningSession';
import type { Playlist, Track } from '../../types/music';
import { reconcileMusicScheduleNotifications, readMusicSchedules, readScheduleMusic, transactMusicSchedules, watchMusicSchedules } from './musicScheduleStore';
import { beginDjWork, isDjWorkActive, endDjWork } from '../notify/djScheduleReminders';

export async function musicSchedulingEnabled() {
  const settings = await aiSettingsRepository.load(true);
  return settings.masterEnabled && settings.enabledFeatureIds.includes('ai-dj');
}

export function useMusicScheduleRunner(blocked: (track: Track) => boolean, liked: readonly Track[], playlists: readonly Playlist[]) {
  const isBlocked = useRef(blocked);
  isBlocked.current = blocked;
  useEffect(() => {
    void reconcileMusicScheduleNotifications()?.catch(() => undefined);
  }, [blocked, liked, playlists]);
  useEffect(() => {
    let alive = true;
    let running = false;
    const foreground = () => alive && AppState.currentState === 'active' &&
      (Platform.OS !== 'web' || !document.hidden);
    const tick = async () => {
      if (!foreground() || running) return;
      running = true;
      let work = false;
      try {
        const now = Date.now();
        const rows = await readMusicSchedules();
        if (!rows.some(row => scheduleNeedsUpdate(row, now))) return;
        await transactMusicSchedules(async latest => {
          if (!foreground() || !await musicSchedulingEnabled()) return latest;
          const now = Date.now();
          const due = latest.filter(row=>!row.paused && row.nextAt!==null && row.nextAt<=now && row.expires>=now);
          if (!due.length) return foreground() ? runDueMusicSchedules(latest,now,()=>[]) : latest;
          if (foreground() && due.some(row=>!!row.readyAlertLanguage)) work = await beginDjWork();
          const music = await readScheduleMusic(due.some(row=>!row.source),due.some(row=>!!row.source));
          if (!alive || !await musicSchedulingEnabled()) return latest;
          const build = (row: (typeof latest)[number]) => {
            const tracks=scheduleSourceTracks(row,music.liked,music.playlists);
            if (!tracks) return undefined;
            return buildListeningSession(sessionCandidates([], tracks, '', track => !isBlocked.current(track)), 'variety', row.goal, new Set())
              .map(item => item.track.id);
          };
          if (foreground()) return runDueMusicSchedules(latest, now, build);
          if (!work || !await isDjWorkActive() || !alive) return latest;
          const optedIn = latest.filter(row=>!!row.readyAlertLanguage);
          const settled = runDueMusicSchedules(optedIn,now,build);
          if (optedIn === settled || !await musicSchedulingEnabled() || !await isDjWorkActive() || !alive) return latest;
          const completed = new Map(claimReadyAlerts(optedIn,settled).map(row=>[row.id,row]));
          return latest.map(row=>completed.get(row.id) ?? row);
        });
      } catch {
        // Leave the persisted occurrence intact on storage failure.
      } finally {
        if (work) await endDjWork();
        running = false;
      }
    };
    const timer = setInterval(() => void tick(), 15000);
    const reconcile = () => {
      if (foreground()) void reconcileMusicScheduleNotifications()?.catch(() => undefined);
    };
    const state = AppState.addEventListener('change', () => { reconcile(); void tick(); });
    const unsubscribe = watchMusicSchedules(() => void tick());
    const settings = aiSettingsRepository.subscribe(() => { reconcile(); void tick(); });
    const visibility = () => void tick();
    if (Platform.OS === 'web') document.addEventListener('visibilitychange', visibility);
    reconcile();
    void tick();
    return () => {
      alive = false;
      clearInterval(timer);
      state.remove();
      unsubscribe();
      settings();
      if (Platform.OS === 'web') document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
}
