import {matchesDraftProof} from './scheduleProjection';
import { isBlacklisted } from '../library/libraryTools';
import type { Playlist, Track } from '../../types/music';
import { playlistOwner } from '../storage/playlistOwner';
import { scheduleSourceTracks, SCHEDULE_DRAFT_TTL, type MusicSchedule } from './musicSchedule';
import { readScheduleBlacklist, readScheduleMusic, transactMusicSchedules } from './musicScheduleStore';

export async function saveScheduledDraft(
  expected: MusicSchedule,
  allowed: () => Promise<boolean>,
  blocked: (track:Track) => boolean,
): Promise<'saved' | 'not_applied' | 'unknown'> {
  const receipt = expected.receipt;
  if (receipt?.state!=='ready' || receipt.saveState==='saved' || !receipt.trackIds.length) return 'unknown';
  const checking = receipt.saveState==='pending';
  const fresh = () => Date.now() < receipt.at + SCHEDULE_DRAFT_TTL;
  const id = 'pl-dj-schedule-' + expected.id + '-' + receipt.at;
  const sameIds = (ids:readonly string[]) => ids.length===receipt.trackIds.length &&
    ids.every((trackId,i)=>trackId===receipt.trackIds[i]);
  const matches = (row:MusicSchedule) => row.id===expected.id && row.anchor===expected.anchor &&
    row.source?.playlistId===expected.source?.playlistId && row.source?.updatedAt===expected.source?.updatedAt &&
    row.receipt?.at===receipt.at && row.receipt.state==='ready' && sameIds(row.receipt.trackIds);
  const confirmsPlaylist = (playlists:Playlist[]) => playlists.some(item=>item.id===id && !item.isSystem &&
    item.createdAt>=receipt.at && Array.isArray(item.trackIds) && sameIds(item.trackIds) &&
    Array.isArray(item.tracks) && sameIds(item.tracks.map(t=>t?.id)));
  // Write the claim before touching the library. A pending claim after an interruption can
  // only reconcile the same playlist ID; it cannot create another effect.
  if (!checking) await transactMusicSchedules(async rows => {
    if (!await allowed() || !fresh() || rows.filter(matches).length!==1 || !rows.some(row=>matches(row) && row.rev===expected.rev && !row.paused &&
        !row.receipt?.saveState)) throw new Error('Draft changed');
    return rows.map(row=>matches(row) ? {...row,rev:row.rev+1,receipt:{...receipt,saveState:'pending'}} : row);
  });

  const finalRows = await transactMusicSchedules(async rows => {
    const live = rows.find(matches);
    if (!live || rows.filter(matches).length!==1 || live.rev!==expected.rev+(checking ? 0 : 1) ||
        live.paused || live.receipt?.saveState!=='pending' || !await allowed()) throw new Error('Draft changed');
    let taken = false;
    const result = await playlistOwner.mutateObserved(async playlists => {
      if (!await allowed() || !fresh()) throw new Error('Schedule disabled or draft expired');
      // A check is read-only, including when the user has edited or deleted the playlist.
      if (checking) return playlists;
      if (playlists.some(item=>item.id===id)) { taken = true; return playlists; }
      const music = await readScheduleMusic(!live.source,false);
      const source = scheduleSourceTracks(live,music.liked,playlists);
      const blacklist = await readScheduleBlacklist();
      const tracks = receipt.trackIds.map(trackId=>source?.find(track=>track.id===trackId && !blocked(track) && !isBlacklisted(track,blacklist)));
      if (!tracks.length || tracks.some(track=>!track) || !await allowed() || !fresh()) throw new Error('Source changed');
      const eligible = tracks as Track[];
      if(!matchesDraftProof(live,eligible))throw Error('Recording changed');
      const now = Date.now();
      const date = new Intl.DateTimeFormat('en-CA',{dateStyle:'medium',timeZone:live.zone}).format(receipt.at);
      return [{id,name:'DJ · '+date,trackIds:receipt.trackIds,tracks:eligible,
        coverUrl:eligible[0].artworkUrl,coverTint:'#10B981',createdAt:now,updatedAt:now},...playlists];
    },confirmsPlaylist);
    // A failed write with an unchanged primary is safe to unlock for an *explicit* retry.
    // Absence on a later check proves nothing about a previous attempt. Never replay it.
    if (taken || result==='unknown' || (checking && result!=='applied')) return rows;
    return rows.map(row=>row===live ? {...row,rev:row.rev+1,receipt:{
      ...receipt,saveState:result==='applied' ? 'saved' : undefined,
    }} : row);
  });
  const resolved = finalRows.find(matches)?.receipt;
  if (!resolved || resolved.saveState==='pending') return 'unknown';
  return resolved.saveState==='saved' ? 'saved' : 'not_applied';
}
