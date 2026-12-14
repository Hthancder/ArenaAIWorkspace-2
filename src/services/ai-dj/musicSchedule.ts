import {observedEvents,retainOutputs,SCHEDULE_DRAFT_TTL,SCHEDULE_HISTORY_TTL,SCHEDULE_EVENT_LIMIT} from './scheduleRuns';
export {canAddSchedule,SCHEDULE_DRAFT_TTL,SCHEDULE_HISTORY_TTL} from './scheduleRuns';
import {localScheduleJob,scheduleJobIssue,usesTracks,type ScheduleJob,type ScheduleKind} from './scheduleJob';
import type {ScheduleOutput} from './scheduleProjection';
import type { Playlist, Track } from '../../types/music';
import { selectScheduledTracks, scheduleCandidates, type ScheduleGoal } from '../playback/scheduledTrackSelection';

export type MusicTiming = 'once' | 'daily' | 'weekly' | 'interval';
export interface MusicSchedulePlan {
  job?: ScheduleJob;
  timing: MusicTiming;
  time: string;
  date: string;
  zone: string;
  interval: number;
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
  at:number; state:MusicScheduleOutcome; saveState?:'pending'|'saved'; readyNotice?:true; recoveredFrom?:number;
};
export type MusicScheduleOutcome = 'ready' | 'empty' | 'missed' | 'source_changed' | 'skipped';
export interface MusicScheduleEvent {
  at: number;
  checkedAt: number;
  state: MusicScheduleOutcome;
  recoveredFrom?: number;
  skippedFor?: number;
  archived?: true;
  imported?: true;
  /** Optional for old ledgers; new entries retain their own civil clock and goal. */
  plan?: Pick<MusicSchedulePlan,'timing'|'zone'|'goal'> & {
    kind?:ScheduleKind; version?:number; source?:'likes'|'playlist'|'history'|'private';
    sourceRevision?:number; count?:number; interval?:number;
  };
}
const historyPlan = ({timing,zone,goal,job,source,planVersion,interval}:MusicSchedule):MusicScheduleEvent['plan'] => ({
  timing,zone,goal,version:planVersion??1,...(timing==='interval'?{interval}:{}),
  ...(job?{kind:job.kind,...(job.count?{count:job.count}:{})}:{}),
  source:job?.kind==='note'?'private':job?.kind==='recap'?'history':source?'playlist':'likes',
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

/** A pause, a changed result length or a notification edit is not an
 * instruction to reinstate a deliberately skipped future occurrence. */
export function nextReviewedOccurrence(row:MusicSchedule,plan:MusicSchedulePlan,now:number):number|null{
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
  if(row.paused || row.importedTemplate || row.manualOffer===null || (row.nextAt!==null && row.nextAt<=now))return;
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
    ...plan, timing,
    weekdays: timing === 'weekly' ? plan.weekdays : undefined,
    interval: timing !== 'interval' && !validInterval(plan.interval) ? 60 : plan.interval,
    date,
    limit: timing === 'once' ? 1 : Math.max(2,plan.limit),
    endDate: timing === 'once' ? undefined : plan.endDate,
  };
}

/** Use the same field checks for inline guidance and for persisted data. */
export function musicTimingIssue(p: MusicSchedulePlan) {
  if (typeof p.zone !== 'string' || !p.zone || p.zone.length>100) return 'zone';
  try { formatter(p.zone); } catch { return 'zone'; }
  if (!validDate(p.date)) return 'date';
  if (p.timing!=='interval' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)) return 'time';
  if (!validInterval(p.interval)) return 'interval';
  if (p.weekdays!==undefined && (!Array.isArray(p.weekdays) || !p.weekdays.length || p.weekdays.length>7 ||
      new Set(p.weekdays).size!==p.weekdays.length || p.weekdays.some(day=>!Number.isInteger(day) || day<0 || day>6))) return 'weekdays';
  if (!Number.isInteger(p.limit) || p.limit<1 || p.limit>14) return 'limit';
  if (p.endDate!==undefined && (!validDate(p.endDate) || (p.timing!=='interval' && p.endDate<p.date))) return 'end';
}

export function validMusicPlan(p: MusicSchedulePlan): boolean {
  if (!p || (p.job!==undefined && (scheduleJobIssue(p.job,false)!==undefined ||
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

/** Only preselect an explicitly supported length. An interval or run limit is not a track goal. */
export function requestedDraftGoal(input: string): MusicSchedulePlan['goal'] | undefined {
  const folded = input.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
  const words = folded.replace(/(?:moi|every)\s+\d{1,4}\s*(?:gio|tieng|phut|hours?\b|min(?:utes?)?\b)/g,'');
  const matches = [...words.matchAll(/\b(\d+)\s*[- ]?\s*(phut|min(?:ute)?s?|bai|songs?|tracks?)\b/g)];
  if (matches.length !== 1) return undefined;
  const [,amount,unit] = matches[0];
  const n = Number(amount);
  return /^(?:bai|song|track)/.test(unit) ? (n === 5 ? 'five' : undefined)
    : n===15 || n===30 ? n : undefined;
}

export function newMusicPlan(now = Date.now(), input = ''): MusicSchedulePlan {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const tomorrow = /(?:ngày mai|sáng mai|chiều mai|tối mai|\btomorrow\b|(?:^|\s)mai\s+(?:lúc\s+)?\d{1,2}[:h])/iu.test(input);
  const date = musicCalendarDate(now,zone,tomorrow?1:0);
  const hour = /(?:^|\s)([01]?\d|2[0-3])(?::|h)([0-5]\d)(?!\d)(?:\s*([ap])\.?m\.?\b)?/i.exec(input);
  const time = hour && (!hour[3] || (+hour[1]>=1 && +hour[1]<=12))
    ? String(hour[3] ? +hour[1]%12 + (hour[3].toLowerCase()==='p'?12:0) : +hour[1]).padStart(2,'0')+':'+hour[2] : '';
  const goal = requestedDraftGoal(input) ?? 'five';
  const job=localScheduleJob(input);
  const daily = /mỗi ngày|hằng ngày|hàng ngày|\bevery day\b|\bdaily\b/iu.test(input);
  const weekly = /mỗi tuần|hằng tuần|hàng tuần|\bevery week\b|\bweekly\b/iu.test(input);
  const intervalMatch = /(?:mỗi|\bevery)\s+(\d{1,4})\s*(giờ|tiếng|phút|hours?\b|minutes?\b)/iu.exec(input);
  const interval = intervalMatch ? Number(intervalMatch[1]) *
    (/^(?:giờ|tiếng|hour)/iu.test(intervalMatch[2]) ? 60 : 1) : 60;
  const twoWeeks = /hai tuần|2 tuần|two weeks|14 ngày/iu.test(input);
  const exactDate = /\b\d{4}-\d\d-\d\d\b/.exec(input)?.[0];
  return {
    ...(job?{job}:{}),zone, date: exactDate ?? date, goal, limit: daily && twoWeeks ? 14 : (daily || weekly || intervalMatch) ? 2 : 1, interval,
    timing: intervalMatch ? 'interval' : daily ? 'daily' : weekly ? 'weekly' : 'once',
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
  if (row.paused || row.nextAt === null || row.nextAt > now || row.runs >= row.limit || now > row.expires) return null;
  const earliest = Math.max(now - 10 * MINUTE, availableSince);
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
  build: (schedule: MusicSchedule) => string[] | ScheduleOutput | undefined | null, availableSince = -Infinity) {
  let changed = false;
  const next = rows.map(row => {
    if (!scheduleNeedsUpdate(row, now)) return row;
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
    const built = due ? build(row) : [];
    // null is an unavailable read, not an empty result. Isolate a failed
    // source without consuming that occurrence or blocking unrelated tasks.
    if (built===null) return row;
    changed = true;
    const output=Array.isArray(built)?{trackIds:built}:built;
    const trackIds = output?.trackIds.slice(0,50) ?? [];
    const state: MusicScheduleOutcome = !due ? 'missed' : built === undefined
      ? 'source_changed' : trackIds.length || output?.result ? 'ready' : 'empty';
    const missed=missedOccurrences(row,due ? at-1 : now,now);
    const plan=historyPlan(row);
    for(const dueAt of missed)history.push({at:dueAt,checkedAt:now,state:'missed',plan});
    if(due)history.push({at,checkedAt:now,state,plan});
    const retained=history.slice(-SCHEDULE_EVENT_LIMIT);
    const scheduledAt=at??missed.at(-1);
    const keep=state==='missed' && receipt?.state==='ready' && (receipt.trackIds.length || receipt.result) &&
      receipt.saveState!=='saved' && retained.some(event=>event.at===receipt.at);
    const current=keep ? receipt : scheduledAt===undefined ? undefined : {...output,at:scheduledAt,state,trackIds};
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
