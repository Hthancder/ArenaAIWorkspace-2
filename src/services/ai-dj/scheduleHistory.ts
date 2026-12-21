import type { ExpectedSchedule } from './scheduleEdit';
import { findRun } from './scheduleRuns';
import { SCHEDULE_HISTORY_TTL, type MusicSchedule, type MusicScheduleEvent, type MusicScheduleOutcome } from './musicSchedule';

export type ScheduleHistoryRange = 'today' | 'yesterday' | 'week' | 'month';
export type ScheduleHistoryQuery = {
  range: ScheduleHistoryRange;
  date?: string;
  archived?:boolean;
  ruleId?:string;
  state?: MusicScheduleOutcome;
  timing?: MusicSchedule['timing'];
};
export type ScheduleHistoryRef = { id: string; anchor: number; at: number; checkedAt?: number };
export type ScheduleHistoryPosition = {
  query: ScheduleHistoryQuery;
  opened?: ScheduleHistoryRef;
  shown?: number;
  notice?: string;
};
export type ScheduleRunReview = {
  target: ExpectedSchedule;
  from: ScheduleHistoryPosition & {opened:ScheduleHistoryRef};
  issue: 'source_changed' | 'empty';
};

/** Decide whether this particular live run can open a *review* of the
 * existing rule. This never replays a run, changes approval or asserts the
 * source is readable. Old/archived stamps never supply current edit intent. */
export function scheduleRunReviewIssue(row:MusicSchedule,ref:ScheduleHistoryRef,now:number):
  ScheduleRunReview['issue']|undefined {
  const event=findRun(row,ref);
  if(!event||event.imported||event.archived||row.importedTemplate||
     row.nextAt===null||row.expires<=now||row.runs>=row.limit||
     (event.plan?.version!==undefined&&event.plan.version!==(row.planVersion??1)))return;
  if(event.state==='source_changed'&&row.paused&&row.receipt?.state==='source_changed'&&row.receipt.at===ref.at)
    return 'source_changed';
  if(event.state==='empty'&&!row.paused&&row.nextAt>now&&row.receipt?.state==='empty'&&row.receipt.at===ref.at)
    return 'empty';
}

export const SCHEDULE_HISTORY_LIMIT = 8;

export function scheduleHistoryRequest(input: string): ScheduleHistoryQuery | undefined {
  const text = input.trim().toLowerCase();
  const subject = /lịch (?:dj|soạn)|lịch sử (?:chạy|lịch)|dj đã soạn|dj (?:schedule|drafts?)|(?:schedule|draft) (?:history|runs?)|scheduled drafts?/u;
  const lookup = /^(?:xem|tra|tìm|mở|cho (?:mình|tôi) xem|show|look up|find)\s|[?？]$|^lịch sử|^dj đã soạn|^schedule history|^(?:lịch (?:dj|soạn)|dj schedule).*(?:hôm qua|hôm nay|đã soạn|bỏ lỡ|yesterday|today|missed)/u;
  if (!subject.test(text) || !lookup.test(text)) return;
  const state = /bỏ qua|skipped/u.test(text) ? 'skipped' : /bỏ lỡ|missed/u.test(text) ? 'missed' : /nguồn đã đổi|source changed/u.test(text) ? 'source_changed'
    : /không đủ bài|no suitable tracks/u.test(text) ? 'empty' : /phát bài|phát nhạc|playback/u.test(text) ? 'playback' : /đã soạn|prepared|ready/u.test(text) ? 'ready' : undefined;
  const timing = /hằng ngày|mỗi ngày|daily/u.test(text) ? 'daily' : /hằng tuần|mỗi tuần|weekly/u.test(text) ? 'weekly'
    : /khoảng phút|interval/u.test(text) ? 'interval' : /một lần|once/u.test(text) ? 'once' : undefined;
  const range = /hôm qua|yesterday/u.test(text) ? 'yesterday' : /hôm nay|today/u.test(text) ? 'today'
    : /30 ngày|30 days|tháng qua|past month/u.test(text) ? 'month' : 'week';
  return {range, state, timing, date: /\b\d{4}-\d\d-\d\d\b/.exec(text)?.[0]};
}

export function scheduleHistoryHits(rows: readonly MusicSchedule[], query: ScheduleHistoryQuery, now = Date.now(),limit=SCHEDULE_HISTORY_LIMIT) {
  // Relative dates follow the viewer's local calendar, also across DST changes.
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const from = new Date(today);
  from.setDate(from.getDate() - (query.range === 'week' ? 6 : query.range === 'month' ? 29 : query.range === 'yesterday' ? 1 : 0));
  const until = query.range === 'yesterday' ? +today : now + 1;
  const localDate = (at: number) => {
    const value = new Date(at);
    return [value.getFullYear(), value.getMonth() + 1, value.getDate()].map(part => String(part).padStart(2, '0')).join('-');
  };
  const retained = now - SCHEDULE_HISTORY_TTL;
  return rows.flatMap(row => {
    if(query.ruleId && row.id!==query.ruleId)return [];
    const events:(Omit<MusicScheduleEvent,'checkedAt'>&{checkedAt?:number})[]=row.history ?? (row.receipt ? [{at:row.receipt.at, state:row.receipt.state, playback:row.receipt.playback, checkedAt:undefined, plan:undefined, recoveredFrom:row.receipt.recoveredFrom}] : []);
    return events.filter(event => !!query.archived===!!event.archived && (event.checkedAt ?? event.at) >= retained && event.at <= now &&
      (!query.timing || (event.plan??row).timing===query.timing) && (!query.state || event.state === query.state) &&
      (query.date ? localDate(event.at) === query.date : event.at >= +from && event.at < until))
      .map(event => ({
        ref:{id:row.id, anchor:row.anchor, at:event.at, checkedAt:event.checkedAt},
        plan:event.plan,...(event.playback?{playback:event.playback}:{}), imported:event.imported, archived:event.archived,skippedFor:event.skippedFor,
        kind:event.plan?event.plan.kind:row.job?.kind, state:event.state, timing:(event.plan??row).timing, goal:(event.plan??row).goal, zone:(event.plan??row).zone, recoveredFrom:event.recoveredFrom,
      }));
  }).sort((a,b) => b.ref.at - a.ref.at || (b.ref.checkedAt ?? 0) - (a.ref.checkedAt ?? 0)).slice(0,limit);
}
