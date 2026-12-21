// The personal line under the Home greeting — written from your own listening, on the device.
// "Tuần này bạn nghe 3 giờ 12 phút · nhiều nhất là Sơn Tùng M-TP", "Chuỗi 5 ngày liền có nhạc",
// or, with no history yet, a line for the hour. One line a day (it doesn't flicker on re-render).

import { ListeningEvent } from '../../types/music';

const DAY = 86400000;

export type Daypart = 'night' | 'morning' | 'noon' | 'afternoon' | 'evening';

export function daypartOf(h: number): Daypart {
  return h < 5
    ? 'night'
    : h < 11
      ? 'morning'
      : h < 14
        ? 'noon'
        : h < 18
          ? 'afternoon'
          : h < 23
            ? 'evening'
            : 'night';
}

export function greetingParts(vi: boolean, h = new Date().getHours()): [string, string] {
  const d = daypartOf(h);
  if (vi)
    return d === 'night'
      ? ['Khuya rồi', 'ngủ ngon nhé']
      : d === 'morning'
        ? ['Chào buổi', 'sáng']
        : d === 'noon'
          ? ['Chào buổi', 'trưa']
          : d === 'afternoon'
            ? ['Chào buổi', 'chiều']
            : ['Chào buổi', 'tối'];
  return d === 'night'
    ? ['Up late', 'tonight']
    : d === 'morning'
      ? ['Good', 'morning']
      : d === 'noon' || d === 'afternoon'
        ? ['Good', 'afternoon']
        : ['Good', 'evening'];
}

const VI_DAYS = ['CHỦ NHẬT', 'THỨ HAI', 'THỨ BA', 'THỨ TƯ', 'THỨ NĂM', 'THỨ SÁU', 'THỨ BẢY'];
const EN_DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const EN_MONTHS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

export function dateLine(vi: boolean, d = new Date(), compact = false): string {
  if (compact && vi) return `${VI_DAYS[d.getDay()]} · ${d.getDate()}/${d.getMonth() + 1}`;
  return vi
    ? `${VI_DAYS[d.getDay()]} · ${d.getDate()} THÁNG ${d.getMonth() + 1}`
    : `${EN_DAYS[d.getDay()]} · ${EN_MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function duration(sec: number, vi: boolean): string {
  const m = Math.round(sec / 60);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (vi) return h ? `${h} giờ${mm ? ` ${mm} phút` : ''}` : `${m} phút`;
  return h ? `${h} h${mm ? ` ${mm} min` : ''}` : `${m} min`;
}

export interface ListeningFacts {
  weekSec: number;
  topArtist: string | null;
  topArtistPlays: number;
  streak: number;
  todaySec: number;
  total: number;
}

export function listeningFacts(history: ListeningEvent[], now = Date.now()): ListeningFacts {
  const weekAgo = now - 7 * DAY;
  let weekSec = 0;
  let todaySec = 0;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const artists = new Map<string, number>();
  const days = new Set<number>();
  for (const e of history) {
    const sec = e.listenedSec || Math.min(e.track.durationSec || 0, 240);
    const day = Math.floor((e.playedAt - start.getTime()) / DAY);
    days.add(day);
    if (e.playedAt >= start.getTime()) todaySec += sec;
    if (e.playedAt < weekAgo || e.track.isLive) continue;
    weekSec += sec;
    const a = (e.track.artist || '').split(/,|&| ft\.| feat\./i)[0].trim();
    if (a && !/^(unknown|không rõ)/i.test(a)) artists.set(a, (artists.get(a) || 0) + 1);
  }
  let streak = 0;
  // today counts if you listened today, otherwise the streak can still be alive from yesterday
  for (let d = days.has(0) ? 0 : -1; days.has(d); d--) streak++;
  const top = [...artists.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    weekSec,
    todaySec,
    topArtist: top && top[1] >= 2 ? top[0] : null,
    topArtistPlays: top ? top[1] : 0,
    streak,
    total: history.length,
  };
}

/** One line for today. `seed` changes it (e.g. pull to refresh). */
export function insightLine(
  history: ListeningEvent[],
  vi: boolean,
  opts: { now?: number; seed?: number; nowPlaying?: string | null } = {}
): string {
  const now = opts.now ?? Date.now();
  const h = new Date(now).getHours();
  const part = daypartOf(h);
  const f = listeningFacts(history, now);
  const lines: string[] = [];
  if (f.weekSec >= 600)
    lines.push(
      vi
        ? `Tuần này bạn nghe ${duration(f.weekSec, true)}${f.topArtist ? ` · nhiều nhất là ${f.topArtist}` : ''}`
        : `${duration(f.weekSec, false)} of music this week${f.topArtist ? ` · mostly ${f.topArtist}` : ''}`
    );
  if (f.streak >= 3)
    lines.push(
      vi
        ? `Chuỗi ${f.streak} ngày liền có nhạc — giữ lửa nhé`
        : `${f.streak}-day listening streak — keep it going`
    );
  if (f.topArtist && f.topArtistPlays >= 5)
    lines.push(
      vi
        ? `${f.topArtist} đang là “chân ái” của bạn tuần này`
        : `${f.topArtist} is your artist of the week`
    );
  if (f.todaySec >= 1800)
    lines.push(
      vi
        ? `Hôm nay đã có ${duration(f.todaySec, true)} nhạc rồi đấy`
        : `${duration(f.todaySec, false)} of music today already`
    );
  const mood = vi
    ? {
        night: 'Khuya rồi — vài bài thật nhẹ cho dễ ngủ nhé?',
        morning: 'Một chút nhạc cho buổi sáng thật tỉnh táo?',
        noon: 'Nghỉ trưa với vài bài dễ chịu nhé?',
        afternoon: 'Chiều nay nghe gì cho bớt mệt?',
        evening: 'Tối nay bạn muốn nghe gì?',
      }[part]
    : {
        night: 'Late — something soft to fall asleep to?',
        morning: 'A little music to wake up to?',
        noon: 'A gentle lunch-break soundtrack?',
        afternoon: 'What gets you through the afternoon?',
        evening: 'What are we listening to tonight?',
      }[part];
  if (!lines.length) return mood;
  lines.push(mood);
  const day = Math.floor(now / DAY);
  return lines[(day + (opts.seed || 0)) % lines.length];
}
