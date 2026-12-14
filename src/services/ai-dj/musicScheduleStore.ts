import type { Playlist, Track } from '../../types/music';
import { PLAYLIST_KEY } from '../storage/playlistMutations';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { djReadyAlertsSupported, djRemindersSupported, syncDjNotifications } from '../notify/djScheduleReminders';
import type { Blacklist } from '../library/libraryTools';
import { scheduleReadyAlert, scheduleSourceTracks, validMusicPlan, type MusicSchedule } from './musicSchedule';

export const MUSIC_SCHEDULE_KEY = '@holysic/ai/music_schedules_v1';
const LOCK = 'holysic.music-schedules.v1';
let serial: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();
export const watchMusicSchedules = (callback: () => void) => {
  listeners.add(callback);
  const fromStorage = (event: StorageEvent) => { if (!event.key || event.key === MUSIC_SCHEDULE_KEY) callback(); };
  if (typeof window !== 'undefined' && typeof document !== 'undefined') window.addEventListener('storage', fromStorage);
  return () => {
    listeners.delete(callback);
    if (typeof window !== 'undefined' && typeof document !== 'undefined') window.removeEventListener('storage', fromStorage);
  };
};

export const SCHEDULE_PREFERENCES_KEY = '@holysic/preferences_v1';

export async function readScheduleBlacklist() {
  const raw = await AsyncStorage.getItem(SCHEDULE_PREFERENCES_KEY);
  const prefs = raw === null ? {} : JSON.parse(raw);
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) throw new Error('Invalid blacklist');
  const blacklist: Blacklist | undefined = prefs.blacklist;
  if (blacklist !== undefined && (!blacklist || !Array.isArray(blacklist.tracks) || !Array.isArray(blacklist.artists) ||
    blacklist.artists.some(artist=>typeof artist !== 'string') ||
    blacklist.tracks.some(track=>!track || typeof track.id !== 'string' ||
      typeof track.title !== 'string' || typeof track.artist !== 'string'))) throw new Error('Invalid blacklist');
  return blacklist;
}

async function syncScheduleNotifications(rows: readonly MusicSchedule[], previous: readonly MusicSchedule[]) {
  const candidates = djReadyAlertsSupported() ? rows.filter(row=>scheduleReadyAlert(row)) : [];
  let ready: MusicSchedule[] = [];
  if (candidates.length) {
    try {
      const {isBlacklisted} = require('../library/libraryTools') as typeof import('../library/libraryTools');
      const music = await readScheduleMusic(candidates.some(row=>!row.source),candidates.some(row=>!!row.source));
      const blacklist = await readScheduleBlacklist();
      ready = candidates.filter(row=>{
        const source = scheduleSourceTracks(row,music.liked,music.playlists);
        return row.receipt?.trackIds.every(id=>source?.some(track=>track.id===id && !isBlacklisted(track,blacklist)));
      });
    } catch {
      // Revoked/unreadable sources cannot keep a result notification active.
    }
  }
  return syncDjNotifications(rows,ready,previous);
}

export async function readScheduleMusic(includeLikes: boolean, includePlaylists: boolean) {
  const read = async (key:string):Promise<unknown> => {
    const raw = await AsyncStorage.getItem(key);
    return raw === null ? [] : JSON.parse(raw);
  };
  const [liked, playlists] = await Promise.all([
    includeLikes ? read('@holysic/liked_tracks_v1') : [],
    includePlaylists ? read(PLAYLIST_KEY) : [],
  ]);
  if (!Array.isArray(liked) || !Array.isArray(playlists) || liked.some(item => !validTrack(item)) ||
      playlists.some(item => !item || typeof item.id!=='string' || !Array.isArray(item.tracks) || item.tracks.some((track:unknown)=>!validTrack(track)))) {
    throw new Error('Invalid music library');
  }
  return {liked: liked as Track[], playlists: playlists as Playlist[]};
}

function validTrack(value:unknown) {
  const track = value as Track | undefined;
  return !!track && typeof track.id==='string' && typeof track.title==='string' && typeof track.artist==='string';
}

function validHistoryEvent(value: unknown) {
  const event = value as NonNullable<MusicSchedule['history']>[number] | null;
  return !!event && Number.isFinite(event.at) && Number.isFinite(event.checkedAt) &&
    ['ready','empty','missed','source_changed'].includes(event.state) &&
    (event.recoveredFrom===undefined || (event.state==='ready' && Number.isFinite(event.recoveredFrom) && event.recoveredFrom<event.at));
}

export async function readMusicSchedules(): Promise<MusicSchedule[]> {
  const raw = await AsyncStorage.getItem(MUSIC_SCHEDULE_KEY);
  if (raw === null) return [];
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length > 7 || rows.some(row => !validMusicPlan(row) ||
    typeof row.id !== 'string' || !Number.isSafeInteger(row.rev) || !Number.isSafeInteger(row.runs) ||
    !Number.isFinite(row.anchor) || !Number.isFinite(row.expires) || typeof row.paused !== 'boolean' ||
    (row.nextAt !== null && !Number.isFinite(row.nextAt)) ||
    (row.history !== undefined && (!Array.isArray(row.history) || row.history.length > 14 ||
      row.history.some((event: unknown) => !validHistoryEvent(event)))) ||
    (row.receipt && (!Number.isFinite(row.receipt.at) ||
      (row.receipt.recoveredFrom!==undefined && (!Number.isFinite(row.receipt.recoveredFrom) || row.receipt.recoveredFrom>=row.receipt.at)) ||
      !Array.isArray(row.receipt.trackIds) ||
      row.receipt.trackIds.length > 50 || row.receipt.trackIds.some((id: unknown) => typeof id !== 'string'))))) {
    throw new Error('Invalid schedule storage');
  }
  return rows;
}

export function transactMusicSchedules(
  change: (rows: MusicSchedule[]) => Promise<MusicSchedule[]> | MusicSchedule[],
  onRemindersSynced?: (synced: boolean) => void,
  assertBeforeWrite?:()=>void,
) {
  const apply = async () => {
    const rows = await readMusicSchedules();
    const next = await change(rows);
    if (next !== rows) {
      assertBeforeWrite?.();
      await AsyncStorage.setItem(MUSIC_SCHEDULE_KEY, JSON.stringify(next));
      const synced = await syncScheduleNotifications(next,rows);
      listeners.forEach(listener => listener());
      onRemindersSynced?.(synced);
    }
    return next;
  };
  return scheduleLock(apply);
}

async function scheduleLock<T>(apply: () => Promise<T>): Promise<T> {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    if (typeof navigator === 'undefined' || !navigator.locks?.request) return Promise.reject(new Error('Schedule lock unavailable'));
    return await navigator.locks.request(LOCK, apply);
  }
  const operation = serial.then(apply, apply);
  serial = operation.catch(() => undefined);
  return operation;
}

export function reconcileMusicScheduleNotifications() {
  if (!djRemindersSupported() && !djReadyAlertsSupported()) return;
  return scheduleLock(async () => {
    const rows = await readMusicSchedules().catch(() => []);
    return syncScheduleNotifications(rows,rows);
  });
}

export const pauseMusicSchedules = () => transactMusicSchedules(rows =>
  rows.some(row => !row.paused && row.nextAt !== null)
    ? rows.map(row => row.nextAt === null || row.paused ? row : {...row, paused:true, receipt:undefined, rev:row.rev+1}) : rows
);

export const clearMusicSchedules = () => scheduleLock(async () => {
  await AsyncStorage.removeItem(MUSIC_SCHEDULE_KEY);
  await syncScheduleNotifications([],[]);
  listeners.forEach(listener => listener());
});
