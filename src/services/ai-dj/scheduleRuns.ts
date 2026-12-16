import type {MusicSchedule, MusicScheduleEvent, ScheduleReceipt} from './musicSchedule';
import type {ScheduleHistoryRef} from './scheduleHistory';

/**
 * A run is a dated local observation, never a chat turn. The schedule, its
 * ledger and live result handles share one lock + one storage write. There is
 * no second copy of a prompt, a listening event or a rendered report.
 *
 * receipt remains the single Home/notification pointer for older clients.
 * When another occurrence takes its place, its handle moves to runOutputs.
 * Handles are worthless without a matching live event AND verified sources.
 */
export const SCHEDULE_DRAFT_TTL = 86_400_000;
export const SCHEDULE_HISTORY_TTL = 30 * SCHEDULE_DRAFT_TTL;
export const SCHEDULE_EVENT_LIMIT = 14;
export const SCHEDULE_RULE_LIMIT = 7;
export const SCHEDULE_STORAGE_LIMIT = 35;
export const activeSchedule = (row:MusicSchedule) => !!row.importedTemplate || row.nextAt !== null;
export const canAddSchedule = (rows:readonly MusicSchedule[]) =>
  rows.length < SCHEDULE_STORAGE_LIMIT && rows.filter(activeSchedule).length < SCHEDULE_RULE_LIMIT;

export const runRef = (row:MusicSchedule,event:MusicScheduleEvent):ScheduleHistoryRef =>
  ({id:row.id,anchor:row.anchor,at:event.at,checkedAt:event.checkedAt});
export const sameRun = (a:ScheduleHistoryRef|undefined,b:ScheduleHistoryRef) =>
  !!a && a.id===b.id && a.anchor===b.anchor && a.at===b.at && a.checkedAt===b.checkedAt;
export const runKey = (ref:ScheduleHistoryRef) => JSON.stringify([ref.id,ref.anchor,ref.at,ref.checkedAt]);

export function findRun(row:MusicSchedule,ref:ScheduleHistoryRef) {
  if(row.id!==ref.id || row.anchor!==ref.anchor)return;
  return row.history?.find(event=>event.at===ref.at && event.checkedAt===ref.checkedAt);
}

export function outputAt(row:MusicSchedule,at:number) {
  return row.receipt?.at===at ? row.receipt : row.runOutputs?.find(o=>o.at===at);
}

export function currentOutput(row:MusicSchedule|undefined,ref:ScheduleHistoryRef,now=Date.now()){
  if(!row || row.id!==ref.id || row.anchor!==ref.anchor || row.paused || row.importedTemplate ||
      ref.at>now || ref.at+SCHEDULE_DRAFT_TTL<=now)return;
  const event=findRun(row,ref);
  if(row.history && (event?.state!=='ready'||event.imported))return;
  const output=outputAt(row,ref.at);
  if(output?.state==='ready' && (output.trackIds.length || output.result))return output;
}

/** Replace in place; an older save/revocation must never replace a newer
 * Home card. Archive handles intentionally never contain a ready alert. */
export function setRunOutput(row:MusicSchedule,receipt:ScheduleReceipt):MusicSchedule {
  if(row.receipt?.at===receipt.at)return {...row,rev:row.rev+1,receipt};
  if(!row.runOutputs?.some(o=>o.at===receipt.at))throw Error('Run no longer exists');
  return {...row,rev:row.rev+1,runOutputs:row.runOutputs.map(o=>o.at===receipt.at?receipt:o)};
}

export function retainOutputs(row:MusicSchedule,history:MusicScheduleEvent[],next:ScheduleReceipt|undefined,now:number){
  const candidates=row.runOutputs??[];
  const moved=row.receipt && row.receipt.at!==next?.at && row.receipt.state==='ready'
    ? [...candidates,{...row.receipt,readyNotice:undefined}] : candidates;
  const retained=moved.filter(o=>o.at!==next?.at && o.at+SCHEDULE_DRAFT_TTL>now &&
    history.some(e=>!e.imported&&e.state==='ready'&&e.at===o.at));
  return retained.length ? retained : undefined;
}

export function observedEvents(row:MusicSchedule):MusicScheduleEvent[] {
  // v1 installations may have received a draft before run history existed.
  if(row.history)return row.history;
  const r=row.receipt;
  return r ? [{at:r.at,checkedAt:r.at,state:r.state,recoveredFrom:r.recoveredFrom,...(r.playback?{playback:r.playback}:{})}] : [];
}

export type RunChange='archive'|'restore'|'delete';
export function changeScheduleRun(row:MusicSchedule,ref:ScheduleHistoryRef,op:RunChange,now:number):MusicSchedule {
  const events=observedEvents(row);
  const exact=row.id===ref.id && row.anchor===ref.anchor &&
    events.find(e=>e.at===ref.at && (row.history ? e.checkedAt===ref.checkedAt : ref.checkedAt===undefined));
  if(!exact || exact.checkedAt<now-SCHEDULE_HISTORY_TTL || (op!=='delete' && !!exact.archived===(op==='archive')))
    throw Error('Run changed');
  const history=op==='delete'?events.filter(e=>e!==exact):
    events.map(e=>e===exact ? {...e,archived:op==='archive'?true as const:undefined} : e);
  // No promotion of an older receipt, new notification, or implicit retry.
  const receipt=row.receipt?.at===exact.at?undefined:row.receipt;
  const runOutputs=retainOutputs(row,history,receipt,now);
  const latest=events.filter(e=>e.state!=='skipped').at(-1);
  const offer=row.manualOffer===undefined&&row.receipt&&latest?.state==='missed'?latest.at:row.manualOffer;
  return {...row,rev:row.rev+1,receipt,history,runOutputs,
    manualOffer:latest===exact&&op==='delete'?null:offer};
}

/** User-reviewed handoff only. Do not include an ID, path, URL, private
 * recipe or unbounded tool output. Never cut a track/Unicode pair mid-line. */
export function scheduleDiscussion(
  vi:boolean,when:string,summary:string,lines:readonly string[],
) {
  const clean=(value:string)=>value.replace(/[\p{Cc}\p{Cf}]/gu,' ').replace(/\s+/g,' ').trim();
  const heading=(vi?'Cùng mình xem lại kết quả lúc ':'Let’s review the result from ')+clean(when)+':';
  const body=[heading];
  const parts=[...summary.split('\n'),...lines].map(clean).filter(Boolean);
  for(const part of parts){
    if(/(?:https?|file|content|data):|[a-z][a-z0-9+.-]*:\/\/|(?:^|\s)(?:[a-z]:[\\/]|\\\\|\/[^/\s]+\/|www\.)/iu.test(part))continue;
    if(body.join('\n').length+1+part.length>496)break;
    body.push(part);
  }
  if(body.length===1)return;
  if(body.length-1<parts.length)body.push('…');
  return body.join('\n');
}
