import type { Track } from '../../types/music';
import { isBlacklisted } from '../library/libraryTools';
import { buildScheduleDraft, recoverableMissedAt, recoverMissedSchedule, type MusicSchedule } from './musicSchedule';
import { readScheduleBlacklist, readScheduleMusic, transactMusicSchedules } from './musicScheduleStore';
import { musicSchedulingEnabled } from './useMusicScheduleRunner';

export async function recoverScheduledDraft(expected:MusicSchedule,isCurrent:()=>boolean,blocked:(track:Track)=>boolean) {
  let recovered:MusicSchedule|undefined;
  const rows=await transactMusicSchedules(async rows=>{
    const live=rows.find(row=>row.id===expected.id && row.anchor===expected.anchor && row.rev===expected.rev);
    if(!live || recoverableMissedAt(live,Date.now())===undefined || !isCurrent() || !await musicSchedulingEnabled())
      throw Error('Schedule changed');
    const music=await readScheduleMusic(!live.source,!!live.source);
    const blacklist=await readScheduleBlacklist();
    if(!await musicSchedulingEnabled() || !isCurrent())throw Error('Schedule disabled');
    const ids=buildScheduleDraft(live,music.liked,music.playlists,t=>blocked(t)||isBlacklisted(t,blacklist));
    if(ids===undefined)return rows;
    const draft=recoverMissedSchedule(live,Date.now(),ids);
    recovered=draft;
    return draft ? rows.map(row=>row===live?draft:row) : rows;
  },undefined,()=>{
    if(!isCurrent())throw Error('Schedule closed');
  });
  return {rows,recovered};
}
