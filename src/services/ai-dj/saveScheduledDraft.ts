import {outputAt,setRunOutput} from './scheduleRuns';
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
  at=expected.receipt?.at,
): Promise<'saved' | 'not_applied' | 'unknown'> {
  if(at===undefined||expected.importedTemplate)return 'unknown';
  const handle=(row:MusicSchedule)=>outputAt(row,at);
  const receipt=handle(expected);
  const zone=expected.history?.find(e=>e.at===at && !e.imported)?.plan?.zone??expected.zone;
  if (receipt?.state!=='ready' || receipt.saveState==='saved' || !receipt.trackIds.length) return 'unknown';
  const checking = receipt.saveState==='pending';
  const fresh = () => Date.now() < receipt.at + SCHEDULE_DRAFT_TTL;
  const id = 'pl-dj-schedule-' + expected.id + '-' + receipt.at;
  const sameIds = (ids:readonly string[]) => ids.length===receipt.trackIds.length &&
    ids.every((trackId,i)=>trackId===receipt.trackIds[i]);
  const matches = (row:MusicSchedule) => row.id===expected.id && row.anchor===expected.anchor &&
    row.source?.playlistId===expected.source?.playlistId && row.source?.updatedAt===expected.source?.updatedAt &&
    !row.importedTemplate && handle(row)?.state==='ready' && handle(row)?.draftStamp===receipt.draftStamp &&
    sameIds(handle(row)!.trackIds);
  const confirmsPlaylist = (playlists:Playlist[]) => playlists.some(item=>item.id===id && !item.isSystem &&
    item.createdAt>=receipt.at && Array.isArray(item.trackIds) && sameIds(item.trackIds) &&
    Array.isArray(item.tracks) && sameIds(item.tracks.map(t=>t?.id)));
  // Write the claim before touching the library. A pending claim after an interruption can
  // only reconcile the same playlist ID; it cannot create another effect.
  if (!checking) await transactMusicSchedules(async rows => {
    if (!await allowed() || !fresh() || rows.filter(matches).length!==1 || !rows.some(row=>matches(row) && row.rev===expected.rev && !row.paused &&
        !handle(row)?.saveState)) throw new Error('Draft changed');
    return rows.map(row=>matches(row) ? setRunOutput(row,{...receipt,saveState:'pending'}) : row);
  });

  const finalRows = await transactMusicSchedules(async rows => {
    const live = rows.find(matches);
    if (!live || rows.filter(matches).length!==1 || live.rev!==expected.rev+(checking ? 0 : 1) ||
        live.paused || handle(live)?.saveState!=='pending' || !await allowed()) throw new Error('Draft changed');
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
      if(!matchesDraftProof({...live,receipt},eligible))throw Error('Recording changed');
      const now = Date.now();
      const date = new Intl.DateTimeFormat('en-CA',{dateStyle:'medium',timeZone:zone}).format(receipt.at);
      return [{id,name:'DJ · '+date,trackIds:receipt.trackIds,tracks:eligible,
        coverUrl:eligible[0].artworkUrl,coverTint:'#10B981',createdAt:now,updatedAt:now},...playlists];
    },confirmsPlaylist);
    // A failed write with an unchanged primary is safe to unlock for an *explicit* retry.
    // Absence on a later check proves nothing about a previous attempt. Never replay it.
    if (taken || result==='unknown' || (checking && result!=='applied')) return rows;
    return rows.map(row=>row===live ? setRunOutput(row,{
      ...receipt,saveState:result==='applied' ? 'saved' : undefined,
    }) : row);
  });
  const owner=finalRows.find(matches);
  const resolved=owner&&handle(owner);
  if (!resolved || resolved.saveState==='pending') return 'unknown';
  return resolved.saveState==='saved' ? 'saved' : 'not_applied';
}
