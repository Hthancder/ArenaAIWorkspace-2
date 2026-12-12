import type { Playlist, Track } from '../../types/music';
import { selectScheduledTracks, scheduleCandidates, type ScheduleGoal } from '../playback/scheduledTrackSelection';

export type MusicTiming = 'once' | 'daily' | 'weekly' | 'interval';
export interface MusicSchedulePlan {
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
  receipt?: { at: number; state: MusicScheduleOutcome; trackIds: string[]; saveState?: 'pending' | 'saved'; readyNotice?: true; recoveredFrom?: number };
  history?: MusicScheduleEvent[];
}

export type MusicScheduleOutcome = 'ready' | 'empty' | 'missed' | 'source_changed';
export interface MusicScheduleEvent {
  at: number;
  checkedAt: number;
  state: MusicScheduleOutcome;
  recoveredFrom?: number;
}

const MINUTE = 60000;
const DAY = 1440 * MINUTE;
export const SCHEDULE_DRAFT_TTL = DAY;
export const SCHEDULE_HISTORY_TTL = 30 * DAY;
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
  const receipt=row.receipt;
  if(row.paused || receipt?.state!=='missed' || !Number.isFinite(receipt.at) || receipt.at>=now ||
    now>=receipt.at+SCHEDULE_DRAFT_TTL || (row.nextAt!==null && row.nextAt<=now))return;
  return receipt.at;
}

/** A manual catch-up makes a draft now and leaves the scheduler's accounting intact. */
export function recoverMissedSchedule(row:MusicSchedule,now:number,trackIds:readonly string[]):MusicSchedule|undefined {
  const recoveredFrom=recoverableMissedAt(row,now);
  if(recoveredFrom===undefined || !trackIds.length)return;
  const event:MusicScheduleEvent={at:now,checkedAt:now,state:'ready',recoveredFrom};
  return {...row,rev:row.rev+1,
    receipt:{at:now,recoveredFrom,state:'ready',trackIds:trackIds.slice(0,50)},
    history:[...(row.history??[{at:recoveredFrom,checkedAt:recoveredFrom,state:'missed' as const}]),
      event].slice(-14)};
}

export function withinMusicSchedule(plan: MusicSchedulePlan, expires: number, at: number) {
  return at <= expires && (!plan.endDate ||
    parts(formatter(plan.zone), at) < Date.parse(plan.endDate + 'T00:00:00Z') + DAY);
}

export function validMusicPlan(p: MusicSchedulePlan): boolean {
  if (!p || (p.reminderLanguage !== undefined && p.reminderLanguage !== 'vi' && p.reminderLanguage !== 'en') ||
      (p.readyAlertLanguage !== undefined && p.readyAlertLanguage !== 'vi' && p.readyAlertLanguage !== 'en') ||
      (p.source !== undefined && (!p.source || typeof p.source.playlistId !== 'string' ||
      !p.source.playlistId || p.source.playlistId.length > 200 || !Number.isFinite(p.source.updatedAt))) || !['once','daily','weekly','interval'].includes(p.timing) || !['five',15,30].includes(p.goal) ||
      !Number.isInteger(p.limit) || p.limit < 1 || p.limit > 14 ||
      !Number.isInteger(p.interval) || p.interval < 15 || p.interval > 1440 ||
      (p.weekdays !== undefined && (!Array.isArray(p.weekdays) || p.weekdays.length < 1 ||
        p.weekdays.length > 7 || new Set(p.weekdays).size !== p.weekdays.length ||
        p.weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6))) ||
      typeof p.zone !== 'string' || p.zone.length > 100 ||
      (p.timing !== 'interval' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)) || !/^\d{4}-\d\d-\d\d$/.test(p.date)) return false;
  try {
    const validDate = (value: string) => /^\d{4}-\d\d-\d\d$/.test(value) &&
      new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
    return validDate(p.date) && (p.endDate === undefined ||
      (validDate(p.endDate) && (p.timing === 'interval' || p.endDate >= p.date))) && !!formatter(p.zone);
  } catch { return false; }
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
  const date = musicCalendarDate(now,zone,/(?:ngày mai|sáng mai|chiều mai|tối mai|\btomorrow\b)/iu.test(input)?1:0);
  const hour = /(?:^|\s)([01]?\d|2[0-3])(?::|h)([0-5]\d)(?!\d)/i.exec(input);
  const goal = requestedDraftGoal(input) ?? 'five';
  const daily = /mỗi ngày|hằng ngày|hàng ngày|\bevery day\b|\bdaily\b/iu.test(input);
  const weekly = /mỗi tuần|hằng tuần|hàng tuần|\bevery week\b|\bweekly\b/iu.test(input);
  const intervalMatch = /(?:mỗi|\bevery)\s+(\d{1,4})\s*(giờ|tiếng|phút|hours?\b|minutes?\b)/iu.exec(input);
  const interval = intervalMatch ? Number(intervalMatch[1]) *
    (/^(?:giờ|tiếng|hour)/iu.test(intervalMatch[2]) ? 60 : 1) : 60;
  const twoWeeks = /hai tuần|2 tuần|two weeks|14 ngày/iu.test(input);
  const exactDate = /\b\d{4}-\d\d-\d\d\b/.exec(input)?.[0];
  return {
    zone, date: exactDate ?? date, goal, limit: daily && twoWeeks ? 14 : (daily || weekly || intervalMatch) ? 2 : 1, interval,
    timing: intervalMatch ? 'interval' : daily ? 'daily' : weekly ? 'weekly' : 'once',
    time: hour ? hour[1].padStart(2,'0') + ':' + hour[2] : '',
  };
}

export const musicScheduleRequest = (text: string) =>
  /^(?:hẹn(?: lịch)?(?=\s|$)|lên lịch(?=\s|$)|đặt lịch(?=\s|$)|schedule\b|\d{1,2}:\d{2}\s+(?:mỗi ngày|hằng ngày|hàng ngày|every day|mỗi tuần|hằng tuần|hàng tuần|every week))/iu.test(text.trim()) &&
  /(?:soạn|chuẩn bị|mix|playlist|nhạc|draft|session)/iu.test(text);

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
    !!row.history?.some(event => event.checkedAt < now - SCHEDULE_HISTORY_TTL) ||
    !!(row.receipt && row.receipt.trackIds.length && row.receipt.at + SCHEDULE_DRAFT_TTL <= now);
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

export function runDueMusicSchedules(rows: MusicSchedule[], now: number, build: (schedule: MusicSchedule) => string[] | undefined) {
  let changed = false;
  const next = rows.map(row => {
    if (!scheduleNeedsUpdate(row, now)) return row;
    changed = true;
    const cutoff = now - SCHEDULE_HISTORY_TTL;
    const history = (row.history ?? []).filter(event => event.checkedAt >= cutoff);
    const receipt = row.receipt && row.receipt.at + SCHEDULE_DRAFT_TTL <= now
      ? {...row.receipt, trackIds: []} : row.receipt;
    if (row.paused || row.nextAt === null || row.nextAt > now) {
      return {...row, history, receipt, rev: row.rev + 1};
    }
    const grace = 10 * MINUTE;
    const expired = now > row.expires;
    const at = !expired && row.nextAt >= now - grace ? row.nextAt
      : expired ? null : nextMusicOccurrence(row, row.anchor, now - grace - 1);
    const due = at !== null && at <= now && withinMusicSchedule(row, row.expires, at);
    const built = due ? build(row) : [];
    const trackIds = built?.slice(0, 50) ?? [];
    const state: MusicScheduleOutcome = !due ? 'missed' : built === undefined
      ? 'source_changed' : trackIds.length ? 'ready' : 'empty';
    const scheduledAt = due ? at : row.nextAt;
    if (scheduledAt > row.nextAt && row.nextAt >= cutoff) {
      history.push({at: row.nextAt, checkedAt: now, state: 'missed'});
    }
    history.push({at: scheduledAt, checkedAt: now, state});
    const runs = row.runs + (due && built !== undefined ? 1 : 0);
    const following = !expired && runs < row.limit && row.timing !== 'once'
      ? nextMusicOccurrence(row, row.anchor, now) : null;
    return {...row, rev: row.rev + 1, runs, history: history.slice(-14),
      paused: state === 'source_changed',
      nextAt: state === 'source_changed' ? row.nextAt :
        following !== null && withinMusicSchedule(row, row.expires, following) ? following : null,
      receipt: {at: scheduledAt, state, trackIds}};
  });
  return changed ? next : rows;
}
