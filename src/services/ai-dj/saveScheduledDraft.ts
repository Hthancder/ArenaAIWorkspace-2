import { isBlacklisted } from '../library/libraryTools';
import type { Track } from '../../types/music';
import { playlistOwner } from '../storage/playlistOwner';
import { scheduleSourceTracks, SCHEDULE_DRAFT_TTL, type MusicSchedule } from './musicSchedule';
import { readScheduleBlacklist, readScheduleMusic, transactMusicSchedules } from './musicScheduleStore';

export async function saveScheduledDraft(
  expected: MusicSchedule,
  allowed: () => Promise<boolean>,
  blocked: (track:Track) => boolean,
) {
  const receipt = expected.receipt;
  if (receipt?.state!=='ready' || receipt.saveState==='saved') return;
  const fresh = () => Date.now() < receipt.at + SCHEDULE_DRAFT_TTL;
  const id = 'pl-dj-schedule-' + expected.id + '-' + receipt.at;
  const matches = (row:MusicSchedule) => row.id===expected.id && row.receipt?.at===receipt.at &&
    row.receipt.state==='ready';
  // Write the claim before touching the library. A pending claim after an interruption can
  // only reconcile the same playlist ID; it cannot create another effect.
  if (!receipt.saveState) await transactMusicSchedules(async rows => {
    if (!await allowed() || !fresh() || !rows.some(row=>matches(row) && row.rev===expected.rev && !row.paused &&
        !row.receipt?.saveState)) throw new Error('Draft changed');
    return rows.map(row=>matches(row) ? {...row,rev:row.rev+1,receipt:{...receipt,saveState:'pending'}} : row);
  });

  await transactMusicSchedules(async rows => {
    const live = rows.find(matches);
    if (!live || live.paused || live.receipt?.saveState!=='pending' || !await allowed()) throw new Error('Draft changed');
    const saved = await playlistOwner.mutate(async playlists => {
      if (!await allowed() || !fresh()) throw new Error('Schedule disabled or draft expired');
      if (playlists.some(item=>item.id===id)) return playlists;
      if (receipt.saveState==='pending') throw new Error('Could not confirm the previous write');
      const music = await readScheduleMusic(!live.source,false);
      const source = scheduleSourceTracks(live,music.liked,playlists);
      const blacklist = await readScheduleBlacklist();
      const tracks = receipt.trackIds.map(trackId=>source?.find(track=>track.id===trackId && !blocked(track) && !isBlacklisted(track,blacklist)));
      if (!tracks.length || tracks.some(track=>!track) || !await allowed() || !fresh()) throw new Error('Source changed');
      const eligible = tracks as Track[];
      const now = Date.now();
      const date = new Intl.DateTimeFormat('en-CA',{dateStyle:'medium',timeZone:live.zone}).format(receipt.at);
      return [{id,name:'DJ · '+date,trackIds:receipt.trackIds,tracks:eligible,
        coverUrl:eligible[0].artworkUrl,coverTint:'#10B981',createdAt:now,updatedAt:now},...playlists];
    });
    if (!saved) throw new Error('Playlist not confirmed');
    return rows.map(row=>row===live ? {...row,rev:row.rev+1,receipt:{...receipt,saveState:'saved'}} : row);
  });
}
