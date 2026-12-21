import type { Track } from '../../types/music';
import {readScheduleInputs} from './scheduleInputs';
import {buildScheduleOutput} from './scheduleProjection';
import { recoverableMissedAt, recoverMissedSchedule, type MusicSchedule } from './musicSchedule';
import { transactMusicSchedules } from './musicScheduleStore';
import { musicSchedulingEnabled } from './useMusicScheduleRunner';

export async function recoverScheduledDraft(expected:MusicSchedule,isCurrent:()=>boolean,blocked:(track:Track)=>boolean) {
  let recovered:MusicSchedule|undefined;
  const rows=await transactMusicSchedules(async rows=>{
    const live=rows.find(row=>row.id===expected.id && row.anchor===expected.anchor && row.rev===expected.rev);
    if(!live || recoverableMissedAt(live,Date.now())===undefined || !isCurrent() || !await musicSchedulingEnabled())
      throw Error('Schedule changed');
    const data=(await readScheduleInputs([live],blocked))(live);
    if(!await musicSchedulingEnabled() || !isCurrent())throw Error('Schedule disabled');
    const now=Date.now();
    const output=data && buildScheduleOutput(live,data,now);
    if(!output)return rows;
    const draft=recoverMissedSchedule(live,now,output);
    recovered=draft;
    return draft ? rows.map(row=>row===live?draft:row) : rows;
  },undefined,()=>{
    if(!isCurrent())throw Error('Schedule closed');
  });
  return {rows,recovered};
}
