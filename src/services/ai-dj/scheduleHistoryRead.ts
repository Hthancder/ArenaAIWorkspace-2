import type { Track } from '../../types/music';
import { isBlacklisted } from '../library/libraryTools';
import { scheduleReadyAlert, scheduleSourceTracks, SCHEDULE_DRAFT_TTL, type MusicSchedule } from './musicSchedule';
import { readMusicSchedules, readScheduleMusic, readScheduleBlacklist } from './musicScheduleStore';
import { musicSchedulingEnabled } from './useMusicScheduleRunner';
import type { ScheduleHistoryRef } from './scheduleHistory';

export async function readDjReadyTap(id: string, blocked: (track: Track)=>boolean) {
  const row = (await readMusicSchedules()).find(item=>scheduleReadyAlert(item)?.id===id);
  if (!row?.receipt) return;
  const {at} = row.receipt;
  const event = [...(row.history ?? [])].reverse().find(item=>item.at===at && item.state==='ready');
  const ref = {id:row.id, anchor:row.anchor, at, checkedAt:event?.checkedAt};
  if (await readScheduleHistoryDraft(ref,blocked)) return ref;
}

export async function readScheduleHistoryDraft(ref: ScheduleHistoryRef, blocked: (track: Track) => boolean) {
  const receiptOf = (row: MusicSchedule | undefined) => {
    const receipt = row?.receipt;
    if (!row || row.id !== ref.id || row.anchor !== ref.anchor || row.paused || receipt?.state !== 'ready' ||
      receipt.at !== ref.at || !receipt.trackIds.length || Date.now() >= receipt.at + SCHEDULE_DRAFT_TTL) return;
    if (row.history && !row.history.some(event => event.state === 'ready' &&
      event.at === ref.at && event.checkedAt === ref.checkedAt)) return;
    return receipt;
  };
  if (!await musicSchedulingEnabled()) return;
  const latest = async () => (await readMusicSchedules()).find(row => row.id === ref.id);
  const row = await latest();
  const receipt = receiptOf(row);
  if (!row || !receipt) return;
  const music = await readScheduleMusic(!row.source,!!row.source);
  const source = scheduleSourceTracks(row,music.liked,music.playlists);
  const tracks = receipt.trackIds.map(id => source?.find(track => track.id === id));
  const blacklist = await readScheduleBlacklist();
  const currentReceipt = receiptOf(await latest());
  if (!currentReceipt || (currentReceipt.trackIds.length !== receipt.trackIds.length ||
    currentReceipt.trackIds.some((id,index) => id !== receipt.trackIds[index])) ||
    !await musicSchedulingEnabled() || !tracks.every((track): track is Track =>
      !!track && !blocked(track) && !isBlacklisted(track,blacklist))) return;
  return tracks;
}
