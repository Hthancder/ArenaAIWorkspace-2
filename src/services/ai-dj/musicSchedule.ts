import {validScheduleRecording,type ScheduleRecording,type SchedulePlayResult} from './scheduledTrack';
import {observedEvents,retainOutputs,SCHEDULE_DRAFT_TTL,SCHEDULE_HISTORY_TTL,SCHEDULE_EVENT_LIMIT} from './scheduleRuns';
export {canAddSchedule,SCHEDULE_DRAFT_TTL,SCHEDULE_HISTORY_TTL} from './scheduleRuns';
import {localScheduleJob,scheduleJobIssue,usesTracks,type ScheduleJob,type ScheduleKind} from './scheduleJob';
import type {ScheduleOutput} from './scheduleProjection';
import type { Playlist, Track } from '../../types/music';
import { selectScheduledTracks, scheduleCandidates, type ScheduleGoal } from '../playback/scheduledTrackSelection';

export type MusicTiming = 'once' | 'daily' | 'weekly' | 'interval';
export interface MusicSchedulePlan {
  job?: ScheduleJob;
  /** Bound in local review. Neither field can arrive via a model call or imported template. */
  recording?:ScheduleRecording;
  playApproved?:true;
  timing: MusicTiming;
  time: string;
  date: string;
  zone: string;
  interval: number;
  /** Editor-only: elapsed minutes AFTER approval, not a wall clock or repeat step.
   * Save resolves this to a civil one-off plus an exact nextAt, never a live countdown. */
  delayMinutes?: number;
  goal: ScheduleGoal;
  limit: number;
  weekdays?: number[]; // Sunday = 0. Omitted on older weekly schedules.
  endDate?: string;
  reminderLanguage?: 'vi' | 'en';
  readyAlertLanguage?: 'vi' | 'en';
  source?: { playlistId: string; updatedAt: number };
}
export interface MusicSchedule extends MusicSchedulePlan {
  id: string;
  rev: number;
  anchor: number;
  expires: number;
  nextAt: number | null;
  paused: boolean;
  runs: number;
  /** Version of the reviewed definition; a check, save or pause only advances rev. */
  planVersion?: number;
  /** Imported templates have no authority, source binding, timer or notification. */
  importedTemplate?: 'likes'|'playlist'|'history'|'private';
  receipt?: ScheduleReceipt;
  runOutputs?: ScheduleReceipt[];
  /** null closes catch-up even if a later run is subsequently deleted. */
  manualOffer?: number|null;
  history?: MusicScheduleEvent[];
}

export type ScheduleReceipt = ScheduleOutput & {
  at:number; state:MusicScheduleOutcome; playback?:SchedulePlaybackStatus; saveState?:'pending'|'saved'; readyNotice?:true; recoveredFrom?:number;
};
export type SchedulePlaybackStatus=SchedulePlayResult|'pending';
export const PLAY_CLAIM_TTL=90000;
export type MusicScheduleOutcome = 'ready' | 'empty' | 'missed' | 'source_changed' | 'skipped' | 'playback';
export interface MusicScheduleEvent {
  at: number;
  checkedAt: number;
  state: MusicScheduleOutcome;
  playback?:SchedulePlaybackStatus;
  recoveredFrom?: number;
  skippedFor?: number;
  archived?: true;
  imported?: true;
  /** Optional for old ledgers; new entries retain their own civil clock and goal. */
  plan?: Pick<MusicSchedulePlan,'timing'|'zone'|'goal'> & {
    kind?:ScheduleKind; version?:number; source?:'likes'|'playlist'|'history'|'private'|'recording';
    sourceRevision?:number; count?:number; interval?:number;
  };
}
const historyPlan = ({timing,zone,goal,job,source,planVersion,interval}:MusicSchedule):MusicScheduleEvent['plan'] => ({
  timing,zone,goal,version:planVersion??1,...(timing==='interval'?{interval}:{}),
  ...(job?{kind:job.kind,...(job.count?{count:job.count}:{})}:{}),
  source:job?.kind==='play'?'recording':job?.kind==='note'?'private':job?.kind==='recap'?'history':source?'playlist':'likes',
  ...(source?{sourceRevision:source.updatedAt}:{}),
});

const MINUTE = 60000;
const DAY = 1440 * MINUTE;
const parts = (clock: Intl.DateTimeFormat, time: number) => {
  const fields = Object.fromEntries(clock.formatToParts(time).map(part => [part.type, Number(part.value)]));
  return Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute);
};

const formatter = (zone: string) => new Intl.DateTimeFormat('en-GB', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function nextMusicOccurrence(plan: MusicSchedulePlan, anchor: number, after: number): number | null {
  if (plan.timing==='once' && plan.delayMinutes!==undefined) {
    const at=anchor+plan.delayMinutes*MINUTE;
    return Number.isInteger(plan.delayMinutes)&&plan.delayMinutes>=1&&plan.delayMinutes<=43200&&at>after ? at : null;
  }
  if (plan.timing === 'interval') {
    const step = plan.interval * MINUTE;
    return anchor + Math.max(1, Math.floor((after - anchor) / step) + 1) * step;
  }
  const clock = formatter(plan.zone);
  const start = Date.parse(plan.date + 'T00:00:00Z');
  const [hour, minute] = plan.time.split(':').map(Number);
  const localDay = Math.floor(parts(clock, after) / DAY) * DAY;
  const first = plan.timing === 'once' ? start : Math.max(start, localDay);
  const maxDays = plan.timing === 'once' ? 1 : 15;
  for (let offset = 0; offset < maxDays; offset++) {
    const day = first + offset * DAY;
    if (plan.timing === 'weekly' && (plan.weekdays
      ? !plan.weekdays.includes(new Date(day).getUTCDay())
      : (day - start) % (7 * DAY) !== 0)) continue;
    const target = day + (60 * hour + minute) * MINUTE;
    const possible = [target - DAY, target, target + DAY].map(probe => target - (parts(clock, probe) - probe))
      .filter(at => parts(clock, at) === target);
    const at = Math.min(...possible);
    // Earliest repeated wall-clock minute wins. Skip non-existent minutes on DST transitions.
    if (Number.isFinite(at) && at > after) return at;
  }
  return null;
}

/** Relative drafts do not become anchored until the local listener saves.
 * Keep the exact instant in nextAt incl seconds and repeated DST minutes,
 * while v1 storage/exports continue to carry their ordinary civil fields. */
export function resolveScheduleDelay(plan:MusicSchedulePlan,now:number) {
  if(plan.timing!=='once'||plan.delayMinutes===undefined||!validMusicPlan(plan))return;
  const at=nextMusicOccurrence(plan,now,now);
  if(at===null)return;
  const {delayMinutes:_,...base}=plan;
  const civil=new Date(parts(formatter(plan.zone),at)).toISOString();
  return {plan:{...base,date:civil.slice(0,10),time:civil.slice(11,16)},at};
}

/** A pause, a changed result length or a notification edit is not an
 * instruction to reinstate a deliberately skipped future occurrence. */
export function nextReviewedOccurrence(row:MusicSchedule,plan:MusicSchedulePlan,now:number):number|null{
  if(plan.delayMinutes!==undefined)return nextMusicOccurrence(plan,now,now);
  const cadenceUnchanged=row.timing===plan.timing && (row.timing==='interval'
    ? row.interval===plan.interval
    : row.zone===plan.zone&&row.date===plan.date&&row.time===plan.time&&
      (row.timing!=='weekly'||[...(row.weekdays??[])].sort().join() === [...(plan.weekdays??[])].sort().join()));
  return cadenceUnchanged&&row.nextAt!==null&&row.nextAt>now
    ? row.nextAt : nextMusicOccurrence(plan,row.anchor,now);
}

export function scheduleSourceTracks(plan: MusicSchedulePlan, liked: readonly Track[], playlists: readonly Playlist[]): readonly Track[] | undefined {
  if (!plan.source) return liked;
  const {playlistId,updatedAt} = plan.source;
  return playlists.find(item => item.id===playlistId && item.updatedAt===updatedAt)?.tracks;
}

export function buildScheduleDraft(plan:MusicSchedulePlan,liked:readonly Track[],playlists:readonly Playlist[],blocked:(track:Track)=>boolean) {
  const tracks=scheduleSourceTracks(plan,liked,playlists);
  if(!tracks)return;
  return selectScheduledTracks(scheduleCandidates([],tracks,'',track=>!blocked(track)),'variety',plan.goal,new Set())
    .map(item=>item.track.id);
}

export function recoverableMissedAt(row:MusicSchedule,now:number):number|undefined {
  if(row.job?.kind==='play'||row.paused || row.importedTemplate || row.manualOffer===null || (row.nextAt!==null && row.nextAt<=now))return;
  const latest=observedEvents(row).filter(e=>e.state!=='skipped').at(-1);
  if(!latest || latest.archived || latest.imported || latest.state!=='missed' || !Number.isFinite(latest.at) ||
     latest.at>=now || now>=latest.at+SCHEDULE_DRAFT_TTL)return;
  // R27 only had the Home receipt. A draft at 07:00 and a miss at 08:00
  // are distinct. Absence of a receipt after a source edit is not a grant.
  if(row.manualOffer===undefined ? !row.receipt : row.manualOffer!==latest.at)return;
  return latest.at;
}

/** A manual catch-up has its own timestamp, never consumes a future run. */
export function recoverMissedSchedule(row:MusicSchedule,now:number,built:string[]|ScheduleOutput):MusicSchedule|undefined {
  const output=Array.isArray(built)?{trackIds:built}:built;
  const {trackIds}=output;
  const recoveredFrom=recoverableMissedAt(row,now);
  if(recoveredFrom===undefined || row.history?.some(e=>e.at===now) || (!trackIds.length && !output.result))return;
  const event:MusicScheduleEvent={at:now,checkedAt:now,state:'ready',recoveredFrom,plan:historyPlan(row)};
  const history=[...observedEvents(row),event].slice(-SCHEDULE_EVENT_LIMIT);
  const receipt:ScheduleReceipt={...output,at:now,recoveredFrom,state:'ready',trackIds:trackIds.slice(0,50)};
  return {...row,rev:row.rev+1,receipt,history,manualOffer:null,runOutputs:retainOutputs(row,history,receipt,now)};
}

export function withinMusicSchedule(plan: MusicSchedulePlan, expires: number, at: number) {
  return at <= expires && (!plan.endDate ||
    parts(formatter(plan.zone), at) < Date.parse(plan.endDate + 'T00:00:00Z') + DAY);
}

// Preview the same civil-time, skipped-hour and expiry decisions as the
// runner. A total is a ceiling, not a promise that every slot will fit.
export function forecastMusicRuns(plan:MusicSchedulePlan,anchor:number,first:number,expires:number,used=0) {
  const times:number[]=[];
  const limit=plan.timing==='once'?1:Math.min(14,plan.limit-used);
  let at:number|null=first;
  while(at!==null && times.length<limit && withinMusicSchedule(plan,expires,at)){
    times.push(at);
    if(times.length<limit)at=nextMusicOccurrence(plan,anchor,at);
  }
  return times;
}

/** Skip is a deliberate decision, not a missed run, no catch-up or run
 * credit. A later time edit can target the same civil minute, so the event
 * lives at the decision time and records its intended target separately. */
export function skipNextSchedule(row:MusicSchedule,now:number):MusicSchedule {
  const target=row.nextAt,prior=observedEvents(row);
  if(row.paused||row.importedTemplate||!target||target<=now||!withinMusicSchedule(row,row.expires,target)||
     prior.some(e=>e.at===now))throw Error('No future occurrence');
  const after=nextMusicOccurrence(row,row.anchor,target);
  const nextAt=after!==null&&withinMusicSchedule(row,row.expires,after)?after:null;
  const event:MusicScheduleEvent={at:now,checkedAt:now,state:'skipped',skippedFor:target,plan:historyPlan(row)};
  const history=[...prior,event].slice(-SCHEDULE_EVENT_LIMIT);
  const receipt=history.some(e=>e.at===row.receipt?.at)?row.receipt:undefined;
  return {...row,history,nextAt,receipt,runOutputs:retainOutputs(row,history,receipt,now)};
}

/** Pause/resume must never cause the OS to replay an old ready notification. */
export const suspendSchedule=(row:MusicSchedule):MusicSchedule=>({
  ...row,paused:true,receipt:row.receipt?{...row.receipt,readyNotice:undefined}:undefined,
});

const validInterval = (value:number) => Number.isInteger(value) && value >= 15 && value <= 1440;
const validDate = (value:string) => {
  if (typeof value!=='string'||!/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const day = new Date(value + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0,10) === value;
};

/** A draft may contain an unfinished value while editing. Never let an invisible,
 * inactive field invalidate the new repeat mode, or repair an active field silently. */
export function changeMusicTiming(plan: MusicSchedulePlan, timing: MusicTiming, now: number): MusicSchedulePlan {
  if (timing === plan.timing) return plan;
  let date=plan.date;
  if (timing==='interval' && !validDate(date)) {
    // Interval schedules start at save, not at a partly typed calendar date.
    // A partly typed zone still needs correction before saving.
    try { date=musicCalendarDate(now,plan.zone); }
    catch { date=new Date(now).toISOString().slice(0,10); }
  }
  return {
    ...plan, timing, delayMinutes:undefined,
    weekdays: timing === 'weekly' ? plan.weekdays : undefined,
    interval: timing !== 'interval' && !validInterval(plan.interval) ? 60 : plan.interval,
    date,
    limit: timing === 'once' ? 1 : Number.isInteger(plan.limit)? Math.max(2,plan.limit) : 2,
    endDate: timing === 'once' ? undefined : plan.endDate,
  };
}

/** Use the same field checks for inline guidance and for persisted data. */
export function musicTimingIssue(p: MusicSchedulePlan) {
  if (typeof p.zone !== 'string' || !p.zone || p.zone.length>100) return 'zone';
  try { formatter(p.zone); } catch { return 'zone'; }
  if (!validDate(p.date)) return 'date';
  if(p.delayMinutes!==undefined && (p.timing!=='once' || p.time!=='' || !Number.isInteger(p.delayMinutes) ||
     p.delayMinutes<1 || p.delayMinutes>43200))return 'delay';
  if (p.delayMinutes===undefined && p.timing!=='interval' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)) return 'time';
  if (!validInterval(p.interval)) return 'interval';
  if (p.weekdays!==undefined && (!Array.isArray(p.weekdays) || !p.weekdays.length || p.weekdays.length>7 ||
      new Set(p.weekdays).size!==p.weekdays.length || p.weekdays.some(day=>!Number.isInteger(day) || day<0 || day>6))) return 'weekdays';
  if (!Number.isInteger(p.limit) || p.limit<1 || p.limit>14) return 'limit';
  if (p.endDate!==undefined && (!validDate(p.endDate) || (p.timing!=='interval' && p.endDate<p.date))) return 'end';
}

export function validMusicPlan(p: MusicSchedulePlan): boolean {
  if(!p || (p.job?.kind==='play' ? !validScheduleRecording(p.recording) || (p.playApproved!==undefined&&p.playApproved!==true)
     : p.playApproved!==undefined || p.recording!==undefined))return false;
  if ((p.job!==undefined && (scheduleJobIssue(p.job,false)!==undefined ||
      (!usesTracks(p.job) && !!p.source) || (p.job.kind!=='mix' && (!!p.readyAlertLanguage || !!p.reminderLanguage)))) ||
      (p.reminderLanguage !== undefined && p.reminderLanguage !== 'vi' && p.reminderLanguage !== 'en') ||
      (p.readyAlertLanguage !== undefined && p.readyAlertLanguage !== 'vi' && p.readyAlertLanguage !== 'en') ||
      (p.source !== undefined && (!p.source || typeof p.source.playlistId !== 'string' ||
      !p.source.playlistId || p.source.playlistId.length > 200 || !Number.isFinite(p.source.updatedAt))) ||
      !['once','daily','weekly','interval'].includes(p.timing) || !['five',15,30].includes(p.goal)) return false;
  return !musicTimingIssue(p);
}

/** Local wall-clock calendar day, independent of elapsed 24h or the host's default zone. */
export function musicCalendarDate(now: number, zone: string, offsetDays = 0) {
  return new Date(parts(formatter(zone), now) + offsetDays * DAY).toISOString().slice(0,10);
}

// Keep compound durations together: “sau 1 giờ 30 phút” isn't a
// 60-minute timer followed by a 30-minute mix.
function durationText(input:string) {
  return input.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/giu,'d').toLowerCase()
    .replace(/\b(\d+)\s*(?:gio|tieng|hours?)\s+(?:ruoi|and a half|(?:(?:va|and)\s+)?(\d+)\s*(?:phut|min(?:ute)?s?))\b/gu,
      (_,h,m)=>String(Number(h)*60+Number(m??30))+' phut');
}

/** Only preselect an explicitly supported length. An interval or run limit is not a track goal. */
export function requestedDraftGoal(input: string): MusicSchedulePlan['goal'] | undefined {
  const folded = durationText(input);
  const words = folded
    .replace(/\b(?:sau|in|after)\s+\d+\s*(?:phut|min(?:ute)?s?)\b|\b\d+\s*(?:phut nua|minutes? from now)\b/g,'')
    .replace(/(?:moi|cu|every)\s+\d{1,4}\s*(?:gio|tieng|phut|hours?\b|min(?:utes?)?\b)/g,'');
  const matches = [...words.matchAll(/\b(\d+)\s*[- ]?\s*(phut|min(?:ute)?s?|bai|songs?|tracks?)\b/g)];
  if (matches.length !== 1) return undefined;
  const [,amount,unit] = matches[0];
  const n = Number(amount);
  return /^(?:bai|song|track)/.test(unit) ? (n === 5 ? 'five' : undefined)
    : n===15 || n===30 ? n : undefined;
}

// Shared by the opt-in local editor and a contradiction check on model
// proposals. Never use these hints to execute, invent or grant a task.
export function scheduleTimingHints(input:string) {
  const intent=input.replace(/["“][^"”]*["”]/gu,' ');
  const folded=durationText(intent);
  const durations=[...folded.matchAll(/\b(?:sau|in|after)\s+(\d+)\s*(phut|gio|tieng|min(?:ute)?s?|hours?)\b/gu),
    ...folded.matchAll(/\b(\d+)\s*(phut|gio|tieng|min(?:ute)?s?|hours?)\s+(?:nua|from now)\b/gu)];
  const repeats=[...folded.matchAll(/\b(?:moi|cu|every)\s+(\d+)\s*(phut|gio|tieng|min(?:ute)?s?|hours?)\b/gu)];
  const counts=[...folded.matchAll(/\b(\d+|mot|one)\s*(?:lan|times?|runs?)\b(?!\s+(?:moi|mot|per|every|a)\b)|\bonce\b(?!\s+(?:per|every|each|a)\b)/gu)];
  const minutes=(m:RegExpMatchArray[])=>m.length===1?Number(m[0][1])*(/^(?:gio|tieng|hour)/.test(m[0][2])?60:1):undefined;
  const count=counts.length===1 ? Number(counts[0][1]??1) : undefined;
  const limit=Number.isNaN(count)?1:count;
  const daily=/mỗi ngày|hằng ngày|hàng ngày|\bevery day\b|\bdaily\b/iu.test(intent);
  const weekly=/mỗi tuần|hằng tuần|hàng tuần|\bevery week\b|\bweekly\b/iu.test(intent);
  return {intent,daily,weekly,interval:minutes(repeats),delayMinutes:minutes(durations),limit};
}

export function newMusicPlan(now = Date.now(), input = ''): MusicSchedulePlan {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const {intent,daily,weekly,interval,delayMinutes,limit}=scheduleTimingHints(input);
  const tomorrow = /(?:ngày mai|sáng mai|chiều mai|tối mai|\btomorrow\b|(?:^|\s)mai\s+(?:lúc\s+)?\d{1,2}[:h])/iu.test(intent);
  const date = musicCalendarDate(now,zone,tomorrow?1:0);
  const hour = /(?:^|\s)([01]?\d|2[0-3])(?::|h)([0-5]\d)(?!\d)(?:\s*([ap])\.?m\.?\b)?/i.exec(intent);
  const time = hour && (!hour[3] || (+hour[1]>=1 && +hour[1]<=12))
    ? String(hour[3] ? +hour[1]%12 + (hour[3].toLowerCase()==='p'?12:0) : +hour[1]).padStart(2,'0')+':'+hour[2] : '';
  const goal = requestedDraftGoal(intent) ?? 'five';
  const job=localScheduleJob(input);
  const twoWeeks = /hai tuần|2 tuần|two weeks|14 ngày/iu.test(intent);
  const exactDate = /\b\d{4}-\d\d-\d\d\b/.exec(intent)?.[0];
  const repeating=daily||weekly||interval!==undefined;
  const elapsed=!repeating && !hour && !tomorrow && !exactDate ? delayMinutes : undefined;
  return {
    ...(elapsed!==undefined?{delayMinutes:elapsed}:{}),
    ...(job?{job}:{}),zone, date: exactDate ?? date, goal, limit: repeating ? limit??(daily&&twoWeeks?14:2) : 1, interval:interval??60,
    timing: interval!==undefined ? 'interval' : daily ? 'daily' : weekly ? 'weekly' : 'once',
    time,
  };
}

export const musicScheduleRequest = (text: string) =>
  /^(?:hẹn(?: lịch)?(?=\s|$)(?!\s+gặp(?:\s|$))|lên lịch(?=\s|$)|đặt lịch(?=\s|$)|schedule\b|\d{1,2}:\d{2}\s+(?:mỗi ngày|hằng ngày|hàng ngày|every day|mỗi tuần|hằng tuần|hàng tuần|every week))/iu.test(text.trim());

export function scheduleReminderEntries(rows: readonly MusicSchedule[], now = Date.now()) {
  const upcoming = rows.flatMap(row => {
    if (!row.reminderLanguage || row.paused || row.nextAt === null) return [];
    let at = row.nextAt > now ? row.nextAt : nextMusicOccurrence(row,row.anchor,now);
    const entries: {id: string; at: number; vi: boolean}[] = [];
    for (let run = row.runs; run < row.limit && at !== null && withinMusicSchedule(row,row.expires,at); run++) {
      entries.push({id:'holysic.dj-reminder.'+row.id+'.'+at, at, vi:row.reminderLanguage==='vi'});
      if (row.timing==='once') break;
      at = nextMusicOccurrence(row,row.anchor,at);
    }
    return entries;
  }).sort((a,b)=>a.at-b.at || a.id.localeCompare(b.id));
  return upcoming.filter((entry,index) => index === 0 ||
    Math.floor(entry.at / MINUTE) !== Math.floor(upcoming[index-1].at / MINUTE)).slice(0,14);
}

export function scheduleNeedsUpdate(row: MusicSchedule, now: number) {
  return (!row.paused && row.nextAt !== null && row.nextAt <= now) ||
    !!row.history?.some(e=>e.playback==='pending' && now>=e.checkedAt+PLAY_CLAIM_TTL) ||
    !!row.runOutputs?.some(output=>output.at+SCHEDULE_DRAFT_TTL<=now) ||
    (row.manualOffer!=null&&row.manualOffer+SCHEDULE_DRAFT_TTL<=now) ||
    !!(row.receipt&&row.receipt.at<now-SCHEDULE_HISTORY_TTL) ||
    !!row.history?.some(event => event.checkedAt < now - SCHEDULE_HISTORY_TTL) ||
    !!(row.receipt && (row.receipt.trackIds.length || row.receipt.result || row.receipt.saveState==='pending') && row.receipt.at + SCHEDULE_DRAFT_TTL <= now);
}

export function claimReadyAlerts(previous: readonly MusicSchedule[], next: MusicSchedule[]) {
  return next.map(row => {
    const receipt = row.receipt;
    if (!row.readyAlertLanguage || receipt?.state !== 'ready' || !receipt.trackIds.length ||
      previous.some(old=>old.id === row.id && old.anchor === row.anchor && old.receipt?.at === receipt.at)) return row;
    return {...row, receipt:{...receipt, readyNotice:true as const}};
  });
}

export function scheduleReadyAlert(row: MusicSchedule, now = Date.now()) {
  const receipt = row.receipt;
  if (row.paused || !row.readyAlertLanguage || receipt?.state !== 'ready' || !receipt.readyNotice ||
    !receipt.trackIds.length || now >= receipt.at + SCHEDULE_DRAFT_TTL) return;
  return {id:'holysic.dj-ready.'+row.id+'.'+row.anchor+'.'+receipt.at, vi:row.readyAlertLanguage==='vi'};
}

/**
 * Grace covers an *active* timer delayed by a busy app. A network gap, launch
 * or return to foreground is not permission to run a missed occurrence.
 * A later recurrence may still become eligible on its own original clock.
 */
export function eligibleMusicOccurrence(row: MusicSchedule, now: number, availableSince: number):number | null {
  // The *due instant*, not the next JS tick, must fit the approved horizon.
  if (row.paused || row.nextAt === null || row.nextAt > now || row.runs >= row.limit || now > row.expires+10*MINUTE) return null;
  const earliest = Math.max(now - (row.job?.kind==='play'?MINUTE:10*MINUTE), availableSince);
  const at = row.nextAt >= earliest ? row.nextAt : nextMusicOccurrence(row, row.anchor, earliest - 1);
  return at !== null && at >= earliest && at <= now && withinMusicSchedule(row, row.expires, at) ? at : null;
}

/** Enumerate actual civil occurrences, not synthetic first/last timestamps.
 * The interval path uses arithmetic and binary search, even after a long gap;
 * the calendar path scans at most the retained 30 days (including DST). */
function missedOccurrences(row:MusicSchedule,until:number,now:number) {
  const first=row.nextAt!;
  const last=Math.min(row.expires,until);
  const from=Math.max(first,now-SCHEDULE_HISTORY_TTL);
  if(last<from)return [];
  if(row.timing==='once')return first>=from?[first]:[];
  if(row.timing==='interval'){
    const step=row.interval*MINUTE;
    let lo=0,hi=Math.floor((last-first)/step);
    if(row.endDate)while(lo<hi){
      const mid=Math.ceil((lo+hi)/2);
      if(withinMusicSchedule(row,row.expires,first+mid*step))lo=mid;
      else hi=mid-1;
    }
    const end=first+hi*step;
    if(!withinMusicSchedule(row,row.expires,end))return [];
    const list:number[]=[];
    for(let at=end;at>=from&&list.length<SCHEDULE_EVENT_LIMIT;at-=step)list.unshift(at);
    return list;
  }
  const list:number[]=[];
  let at:number|null=first>=from?first:nextMusicOccurrence(row,row.anchor,from-1);
  while(at!==null && at<=last && withinMusicSchedule(row,row.expires,at)){
    list.push(at);
    at=nextMusicOccurrence(row,row.anchor,at);
  }
  return list.slice(-SCHEDULE_EVENT_LIMIT);
}

export function runDueMusicSchedules(rows: MusicSchedule[], now: number,
  build: (schedule: MusicSchedule) => string[] | ScheduleOutput | undefined | null, availableSince = -Infinity, claimPlayback=false) {
  let changed = false;
  const next = rows.map(row => {
    if (!scheduleNeedsUpdate(row, now)) return row;
    // A crash after reserving transport is ambiguous. Never infer that
    // replay is safe from a missing acknowledgement, including across tabs.
    if(row.history?.some(e=>e.playback==='pending'&&now>=e.checkedAt+PLAY_CLAIM_TTL)){
      const history=row.history.map(e=>e.playback==='pending'&&now>=e.checkedAt+PLAY_CLAIM_TTL
        ? {...e,playback:'uncertain' as const}:e);
      row={...row,history,receipt:row.receipt?.playback==='pending'&&history.some(
        e=>e.at===row.receipt?.at&&e.playback==='uncertain')?{...row.receipt,playback:'uncertain'}:row.receipt};
      changed=true;
    }
    const cutoff = now - SCHEDULE_HISTORY_TTL;
    const history = observedEvents(row).filter(event => event.checkedAt >= cutoff);
    const receipt=row.receipt && row.receipt.at<cutoff ? undefined :
      row.receipt && row.receipt.at+SCHEDULE_DRAFT_TTL<=now ?
        {...row.receipt,trackIds:[],result:undefined,draftStamp:undefined,readyNotice:undefined,
          saveState:row.receipt.saveState==='saved'?'saved' as const:undefined} : row.receipt;
    if (row.paused || row.nextAt === null || row.nextAt > now) {
      changed = true;
      return {...row, history, receipt, runOutputs:retainOutputs(row,history,receipt,now),
        manualOffer:row.manualOffer!=null&&row.manualOffer+SCHEDULE_DRAFT_TTL<=now?null:row.manualOffer,rev:row.rev+1};
    }
    const expired = now > row.expires;
    const at = eligibleMusicOccurrence(row,now,availableSince);
    const due = at !== null;
    const play=due && row.job?.kind==='play';
    if(play && (!claimPlayback || row.playApproved!==true || !validScheduleRecording(row.recording)))return row;
    // Reserve in durable storage first. A play is never built as a draft,
    // looked up in Likes at due time, or executed inside a write transaction.
    const built = due && !play ? build(row) : [];
    const claim=play ? {playback:'pending' as const} : undefined;
    // null is an unavailable read, not an empty result. Isolate a failed
    // source without consuming that occurrence or blocking unrelated tasks.
    if (built===null) return row;
    changed = true;
    const output=Array.isArray(built)?{trackIds:built}:built;
    const trackIds = output?.trackIds.slice(0,50) ?? [];
    const state: MusicScheduleOutcome = !due ? 'missed' : play ? 'playback' : built === undefined
      ? 'source_changed' : trackIds.length || output?.result ? 'ready' : 'empty';
    const missed=missedOccurrences(row,due ? at-1 : now,now);
    const plan=historyPlan(row);
    for(const dueAt of missed)history.push({at:dueAt,checkedAt:now,state:'missed',plan});
    if(due)history.push({at,checkedAt:now,state,plan,...claim});
    const retained=history.slice(-SCHEDULE_EVENT_LIMIT);
    const scheduledAt=at??missed.at(-1);
    const keep=state==='missed' && receipt?.state==='ready' && (receipt.trackIds.length || receipt.result) &&
      receipt.saveState!=='saved' && retained.some(event=>event.at===receipt.at);
    const current=keep ? receipt : scheduledAt===undefined ? undefined : {...output,at:scheduledAt,state,trackIds,...claim};
    const runs = row.runs + (due && built !== undefined ? 1 : 0);
    const following = !expired && runs < row.limit && row.timing !== 'once'
      ? nextMusicOccurrence(row, row.anchor, now) : null;
    return {...row, rev: row.rev + 1, runs, history:retained,
      runOutputs:state==='source_changed'?undefined:retainOutputs(row,retained,current,now),
      manualOffer:state==='missed' ? scheduledAt??null : null,
      paused: state === 'source_changed',
      nextAt: state === 'source_changed' ? row.nextAt :
        following !== null && withinMusicSchedule(row, row.expires, following) ? following : null,
      // Losing connectivity must not overwrite the last usable draft (or
      // leave an in-flight save without its reconciliation receipt).
      receipt:current};
  });
  return changed ? next : rows;
}

/** Retry is a new, explicit tap on the latest known non-start. A changed
 * rule, deleted output, crash or uncertain transport must never start audio. */
export function recoverablePlaybackAt(row:MusicSchedule,now:number) {
  if(row.job?.kind!=='play' || !row.playApproved || !row.recording || row.importedTemplate ||
    row.paused || row.manualOffer==null || (row.nextAt!==null&&row.nextAt<=now))return;
  const event=row.history?.find(e=>e.at===row.manualOffer);
  if(!event || event.archived || event.imported || !row.receipt || row.receipt.at!==event.at ||
     event.at>now || event.at+SCHEDULE_DRAFT_TTL<=now || event.plan?.version!==(row.planVersion??1))return;
  if(event.state==='missed' || event.state==='playback' && event.playback &&
     !['started','startedInterrupted','pending','uncertain'].includes(event.playback))return event.at;
}

export function claimManualPlayback(row:MusicSchedule,now:number):MusicSchedule {
  const recoveredFrom=recoverablePlaybackAt(row,now);
  if(recoveredFrom===undefined||row.history?.some(e=>e.at===now))throw Error('No retry');
  const event:MusicScheduleEvent={at:now,checkedAt:now,state:'playback',playback:'pending',recoveredFrom,plan:historyPlan(row)};
  const receipt:ScheduleReceipt={at:now,trackIds:[],state:'playback',playback:'pending',recoveredFrom};
  return {...row,manualOffer:null,rev:row.rev+1,receipt,history:[...observedEvents(row),event].slice(-SCHEDULE_EVENT_LIMIT)};
}

/** Changes after reservation can stop an action but cannot make it eligible
 * for dispatch a second time. Only the owning occurrence may report back. */
export function finishSchedulePlayback(row:MusicSchedule,claim:MusicSchedule,status:SchedulePlayResult):MusicSchedule {
  const at=claim.receipt?.at;
  if(row.id!==claim.id || row.anchor!==claim.anchor || at===undefined || claim.receipt?.playback!=='pending')return row;
  const event=row.history?.find(e=>e.at===at && e.playback==='pending');
  const initial=claim.history?.find(e=>e.at===at);
  if(!event || !initial || event.checkedAt!==initial.checkedAt || event.plan?.version!==initial.plan?.version)return row;
  const live=row.receipt?.at===at && row.receipt.playback==='pending';
  const offer=live && row.rev===claim.rev && !row.paused && !event.archived && status!=='started' && status!=='startedInterrupted' && status!=='uncertain';
  return {...row,rev:row.rev+1,history:row.history!.map(e=>e===event?{...e,playback:status}:e),
    ...(live?{receipt:{...row.receipt!,playback:status},manualOffer:offer?at:null}:{})};
}

/** A loss after acknowledged progress is NOT permission for a second start.
 * Don't recreate a deleted, changed, paused, archived or superseded receipt. */
export function recordPlaybackLoss(row:MusicSchedule,claim:MusicSchedule):MusicSchedule {
  const at=claim.receipt?.at;
  if(at===undefined || row.id!==claim.id || row.anchor!==claim.anchor || row.paused ||
     row.receipt?.at!==at || row.receipt.playback!=='started' || claim.receipt?.playback!=='pending' ||
     row.recording?.stamp!==claim.recording?.stamp || (row.planVersion??1)!==(claim.planVersion??1))return row;
  const old=claim.history?.find(item=>item.at===at);
  const event=row.history?.find(item=>item.at===at);
  if(!event || !old || event.imported || event.archived || event.playback!=='started' ||
     old.checkedAt!==event.checkedAt || old.plan?.version!==event.plan?.version)return row;
  return {...row,rev:row.rev+1,manualOffer:null,receipt:{...row.receipt,playback:'startedInterrupted'},
    history:row.history!.map(item=>item===event?{...event,playback:'startedInterrupted'}:item)};
}
