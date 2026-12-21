import {activeSchedule,SCHEDULE_STORAGE_LIMIT,SCHEDULE_EVENT_LIMIT,SCHEDULE_RULE_LIMIT} from './scheduleRuns';
import {validImportedTemplate} from './portableSchedule';
import {markForgotten} from './portableFence';
import {AI_SETTINGS_STORAGE_KEY} from '../ai/settings/settingsRepository';
import {matchesDraftProof} from './scheduleProjection';
import { aiAvailableNow, aiOnlineEpoch, sameAiConnection } from '../net/aiAvailability';
import type { Playlist, Track } from '../../types/music';
import { PLAYLIST_KEY } from '../storage/playlistMutations';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { djReadyAlertsSupported, djRemindersSupported, syncDjNotifications } from '../notify/djScheduleReminders';
import type { Blacklist } from '../library/libraryTools';
import { scheduleReadyAlert, scheduleSourceTracks, validMusicPlan, type MusicSchedule,type ScheduleReceipt } from './musicSchedule';

export const MUSIC_SCHEDULE_KEY = '@holysic/ai/music_schedules_v1';
const LOCK = 'holysic.music-schedules.v1';
let serial: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();
export const watchMusicSchedules = (callback: () => void) => {
  // appRuntime imports this store even for non-UI handlers. Do not load the
  // platform-specific listening observer until a screen subscribes.
  const {watchErasure}=require('../storage/listeningAccess') as typeof import('../storage/listeningAccess');
  const off=watchErasure(callback);
  listeners.add(callback);
  const fromStorage = (event: StorageEvent) => { if (!event.key || event.key === MUSIC_SCHEDULE_KEY) callback(); };
  if (typeof window !== 'undefined' && typeof document !== 'undefined') window.addEventListener('storage', fromStorage);
  return () => {
    off();listeners.delete(callback);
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
  const epoch = aiOnlineEpoch();
  const candidates = aiAvailableNow() && djReadyAlertsSupported() ? rows.filter(row=>scheduleReadyAlert(row)) : [];
  let ready: MusicSchedule[] = [];
  if (candidates.length) {
    try {
      const {isBlacklisted} = require('../library/libraryTools') as typeof import('../library/libraryTools');
      const music = await readScheduleMusic(candidates.some(row=>!row.source),candidates.some(row=>!!row.source));
      const blacklist = await readScheduleBlacklist();
      ready = candidates.filter(row=>{
        const source = scheduleSourceTracks(row,music.liked,music.playlists);
        const members=row.receipt?.trackIds.map(id=>source?.find(track=>track.id===id && !isBlacklisted(track,blacklist)));
        return !!members && members.every((t):t is Track=>!!t) && matchesDraftProof(row,members);
      });
    } catch {
      // Revoked/unreadable sources cannot keep a result notification active.
    }
  }
  return sameAiConnection(epoch) ? syncDjNotifications(rows,ready,previous) : syncDjNotifications([],[],[]);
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

const timestamp=(n:number)=>Number.isFinite(n)&&Math.abs(n)<8.64e15;
import {playbackResults} from './scheduledTrack';
const playStates:readonly string[]=['pending',...playbackResults];
function validHistoryEvent(value: unknown,zones:Set<string>) {
  const event = value as NonNullable<MusicSchedule['history']>[number] | null;
  if (event?.plan!==undefined) {
    const p=event.plan;
    if (!p || (p.version!==undefined&&(!Number.isSafeInteger(p.version)||p.version<1)) ||
        (p.source!==undefined&&!['history','private','playlist','likes','recording'].includes(p.source)) ||
        (p.sourceRevision!==undefined&&!timestamp(p.sourceRevision)) ||
        (p.count!==undefined&&(!Number.isSafeInteger(p.count)||p.count<1||p.count>50)) ||
        (p.interval!==undefined&&(!Number.isSafeInteger(p.interval)||p.interval<15||p.interval>1440)) ||
        (p.kind!==undefined && !['mix','recap','compare','note','play'].includes(p.kind)) || !['once','daily','weekly','interval'].includes(p.timing) || !['five',15,30].includes(p.goal) ||
        typeof p.zone!=='string' || !p.zone || p.zone.length>100) return false;
    if (!zones.has(p.zone)) {
      try { new Intl.DateTimeFormat('en',{timeZone:p.zone}); } catch { return false; }
      zones.add(p.zone);
    }
  }
  return !!event && timestamp(event.at) && timestamp(event.checkedAt) &&
    (event.archived===undefined||event.archived===true) && (event.imported===undefined||event.imported===true) &&
    ['ready','empty','missed','source_changed','skipped','playback'].includes(event.state) &&
    (event.state==='playback'?event.plan?.kind==='play'&&!!event.playback&&playStates.includes(event.playback)&&!event.imported:event.playback===undefined) &&
    (event.state==='skipped' ? event.skippedFor!==undefined&&timestamp(event.skippedFor)&&event.skippedFor>event.at:
      event.skippedFor===undefined) &&
    (event.recoveredFrom===undefined || ((event.state==='ready'||event.state==='playback') && Number.isFinite(event.recoveredFrom) && event.recoveredFrom<event.at));
}

function validReceipt(row:MusicSchedule,receipt:ScheduleReceipt) {
  if(!receipt||!timestamp(receipt.at)||!['ready','missed','source_changed','empty','playback'].includes(receipt.state)||
    (receipt.state==='playback'?row.job?.kind!=='play'||!receipt.playback||!playStates.includes(receipt.playback)||
      receipt.readyNotice!==undefined||receipt.draftStamp!==undefined||receipt.saveState!==undefined||
      !row.history?.some(e=>e.at===receipt.at&&e.state==='playback'&&e.playback===receipt.playback):receipt.playback!==undefined)||
    (receipt.saveState!==undefined&&!['saved','pending'].includes(receipt.saveState))||
    (receipt.recoveredFrom!==undefined&&(!timestamp(receipt.recoveredFrom)||receipt.recoveredFrom>=receipt.at))||
    !Array.isArray(receipt.trackIds)||receipt.trackIds.length>50||receipt.trackIds.some(id=>typeof id!=='string')||
    (receipt.trackIds.length && (receipt.state!=='ready'||(row.job && row.job.kind!=='mix')||
      (row.job?.kind==='mix'&&!receipt.draftStamp)))||
    (receipt.draftStamp!==undefined&&!/^[0-9a-f]{64}$/.test(receipt.draftStamp)))return false;
  const proof=receipt.result;
  return proof===undefined || !!(proof && receipt.state==='ready' && row.job &&
    ['note','compare','recap'].includes(row.job.kind) && row.job.kind===proof.kind &&
    !receipt.trackIds.length && timestamp(proof.asOf) && proof.asOf>=receipt.at && proof.asOf<=receipt.at+600000 &&
    /^[0-9a-f]{64}$/.test(proof.stamp));
}

function validCollection(rows:unknown):rows is MusicSchedule[] {
  const zones=new Set<string>();
  if(!Array.isArray(rows)||rows.length>SCHEDULE_STORAGE_LIMIT||new Set(rows.map(r=>r?.id)).size!==rows.length)return false;
  return rows.every((row:MusicSchedule)=>!!row && row.delayMinutes===undefined && (row.importedTemplate===undefined ? validMusicPlan(row):validImportedTemplate(row)) &&
    (row.job?.kind!=='play'||row.playApproved===true&&row.runs>=0&&row.runs<=row.limit&&
      (row.nextAt===null||row.nextAt>row.anchor && row.nextAt<=row.expires && row.history?.every(e=>e.at!==row.nextAt)!==false)) &&
    typeof row.id==='string'&&!!row.id&&Number.isSafeInteger(row.rev)&&Number.isSafeInteger(row.runs) &&
    (row.planVersion===undefined||Number.isSafeInteger(row.planVersion)&&row.planVersion>0) &&
    (row.manualOffer==null||timestamp(row.manualOffer)) &&
    timestamp(row.anchor)&&timestamp(row.expires)&&typeof row.paused==='boolean' && (row.nextAt===null||timestamp(row.nextAt)) &&
    (row.history===undefined || (Array.isArray(row.history)&&row.history.length<=SCHEDULE_EVENT_LIMIT &&
      row.history.every(event=>validHistoryEvent(event,zones)))) &&
    (row.receipt===undefined||validReceipt(row,row.receipt)) &&
    (row.runOutputs===undefined || (Array.isArray(row.runOutputs)&&row.runOutputs.length<=SCHEDULE_EVENT_LIMIT &&
      row.runOutputs.every(o=>validReceipt(row,o)&&!o.readyNotice&&o.at!==row.receipt?.at&&
        row.history?.some(e=>e.at===o.at&&e.state==='ready'&&!e.imported)) &&
      new Set(row.runOutputs.map(o=>o.at)).size===row.runOutputs.length))) &&
    rows.filter(activeSchedule).length<=SCHEDULE_RULE_LIMIT;
}

export async function readMusicSchedules(): Promise<MusicSchedule[]> {
  const raw=await AsyncStorage.getItem(MUSIC_SCHEDULE_KEY);
  if(raw===null)return [];
  const rows:unknown=JSON.parse(raw);
  if(!validCollection(rows))throw Error('Invalid schedule storage');
  return rows;
}

/** Local transfer is not permission to sync notification state or start a
 * timer. Batch guard and readback live under the normal schedule Web Lock. */
export function appendPausedMusicSchedules(templates:readonly MusicSchedule[],
  guard:(rows:readonly MusicSchedule[])=>void|Promise<void>):Promise<MusicSchedule[]>{
  return scheduleLock(async()=>{
    const rows=await readMusicSchedules();
    if(!templates.length)return rows;
    const next=[...rows,...templates];
    if(!templates.every(validImportedTemplate)||!validCollection(next))throw Error('Invalid schedule templates');
    await guard(rows);
    if(typeof document!=='undefined'&&typeof window!=='undefined'&&
       JSON.stringify(JSON.parse(window.localStorage.getItem(MUSIC_SCHEDULE_KEY)??'[]'))!==JSON.stringify(rows))
      throw Error('Schedule changed');
    const json=JSON.stringify(next);
    await AsyncStorage.setItem(MUSIC_SCHEDULE_KEY,json);
    if(await AsyncStorage.getItem(MUSIC_SCHEDULE_KEY)!==json)throw Error('Template write not confirmed');
    listeners.forEach(listener=>listener());
    return next;
  });
}

export function transactMusicSchedules(
  change: (rows: MusicSchedule[]) => Promise<MusicSchedule[]> | MusicSchedule[],
  onRemindersSynced?: (synced: boolean) => void,
  assertBeforeWrite?:()=>void,
) {
  const epoch = aiOnlineEpoch();
  const check = () => {
    if (!sameAiConnection(epoch)) throw new Error('Schedule connection changed');
    if(typeof document!=='undefined' && typeof window!=='undefined'){
      const settings=JSON.parse(window.localStorage.getItem(AI_SETTINGS_STORAGE_KEY)??'null');
      if(!settings?.masterEnabled || !settings.enabledFeatureIds?.includes('ai-dj'))throw Error('Schedule disabled');
    }
  };
  // Capture before waiting on a Web Lock, not after a possible reconnect.
  return commitScheduleChange(async rows=>{ check(); return change(rows); },onRemindersSynced,()=>{
    check();
    assertBeforeWrite?.();
  });
}

// Privacy actions (pause everything or erase) must still work without a connection.
function commitScheduleChange(
  change:(rows:MusicSchedule[])=>Promise<MusicSchedule[]> | MusicSchedule[],
  onRemindersSynced?:(synced:boolean)=>void,
  assertBeforeWrite?:()=>void,
) {
  const apply = async () => {
    const rows = await readMusicSchedules();
    const next = await change(rows);
    if (next !== rows) {
      if(!validCollection(next))throw Error('Invalid schedule update');
      const deleted=rows.filter(row=>!next.some(r=>r.id===row.id)).map(row=>row.id);
      if(deleted.length){
        assertBeforeWrite?.();
        await markForgotten('schedules',deleted);
      }
      assertBeforeWrite?.();
      if(typeof document!=='undefined'&&typeof window!=='undefined'&&
         JSON.stringify(JSON.parse(window.localStorage.getItem(MUSIC_SCHEDULE_KEY)??'[]'))!==JSON.stringify(rows))
        throw Error('Schedule changed');
      const serialized=JSON.stringify(next);
      await AsyncStorage.setItem(MUSIC_SCHEDULE_KEY, serialized);
      if(await AsyncStorage.getItem(MUSIC_SCHEDULE_KEY)!==serialized)throw Error('Schedule write not confirmed');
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
  const epoch = aiOnlineEpoch();
  const cancel = !aiAvailableNow();
  return scheduleLock(async () => {
    if (cancel || !sameAiConnection(epoch)) return syncDjNotifications([],[],[]);
    const rows = await readMusicSchedules().catch(() => []);
    return syncScheduleNotifications(rows,rows);
  });
}

export const pauseMusicSchedules = () => commitScheduleChange(rows =>
  rows.some(row => !!row.receipt||!!row.runOutputs?.length||(!row.paused && row.nextAt !== null))
    ? rows.map(row => row.importedTemplate ? row : {...row, paused:row.nextAt!==null||row.paused,
      receipt:undefined,runOutputs:undefined,manualOffer:null,rev:row.rev+1}) : rows
);

export const clearMusicSchedules = () => scheduleLock(async () => {
  const ids=(await readMusicSchedules().catch(()=>[])).map(row=>row.id);
  if(ids.length)await markForgotten('schedules',ids);
  await AsyncStorage.removeItem(MUSIC_SCHEDULE_KEY);
  await syncScheduleNotifications([],[]);
  listeners.forEach(listener => listener());
});
