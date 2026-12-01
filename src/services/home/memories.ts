// Home › "Kỷ niệm": what you were playing on this day a year ago, a month ago or a week ago —
// from your own history, on the device. Pure, so the tests can pin the windows.

import type { ListeningEvent, Track } from '../../types/music';

const DAY = 86400000;

export type MemoryKind = 'year' | 'month' | 'week';

export interface Memory {
  kind: MemoryKind;
  /** the songs of that time, most played first */
  tracks: Track[];
  /** the middle of the window (for "Thứ Ba, 25/11/2025") */
  at: number;
  /** the artist you played most then (if one stands out) */
  topArtist?: string;
  /** minutes you listened in that window */
  minutes: number;
}

/** how far back, and how wide the window is around that day */
const WINDOWS: { kind: MemoryKind; back: number; half: number }[] = [
  { kind: 'year', back: 365, half: 3 },
  { kind: 'month', back: 30, half: 2 },
  { kind: 'week', back: 7, half: 0.5 },
];

/** at least this many different songs for a memory worth showing */
export const MEMORY_MIN = 3;

export function memoryFor(history: ListeningEvent[], now = Date.now()): Memory | null {
  for (const w of WINDOWS) {
    const lo = now - (w.back + w.half) * DAY;
    const hi = now - (w.back - w.half) * DAY;
    const evs = history.filter((e) => e.playedAt >= lo && e.playedAt <= hi && !e.track.isLive);
    if (evs.length < MEMORY_MIN) continue;
    const plays = new Map<string, { t: Track; n: number; last: number }>();
    const artists = new Map<string, number>();
    let sec = 0;
    for (const e of evs) {
      const k = e.track.id;
      const p = plays.get(k);
      if (p) {
        p.n++;
        p.last = Math.max(p.last, e.playedAt);
      } else plays.set(k, { t: e.track, n: 1, last: e.playedAt });
      const a = (e.track.artist || '').split(/,|&| feat\.? | ft\.? /i)[0].trim();
      if (a) artists.set(a, (artists.get(a) || 0) + 1);
      sec += Math.max(0, e.listenedSec || 0);
    }
    if (plays.size < MEMORY_MIN) continue;
    const tracks = [...plays.values()]
      .sort((a, b) => b.n - a.n || b.last - a.last)
      .slice(0, 15)
      .map((p) => p.t);
    const [topArtist, topN] = [...artists.entries()].sort((a, b) => b[1] - a[1])[0] || ['', 0];
    return {
      kind: w.kind,
      tracks,
      at: now - w.back * DAY,
      // "stands out": a third of the plays, and more than once
      topArtist: topN >= 2 && topN * 3 >= evs.length ? topArtist : undefined,
      minutes: Math.round(sec / 60),
    };
  }
  return null;
}

export function memoryKicker(m: Memory, vi: boolean): string {
  if (vi)
    return m.kind === 'year'
      ? 'NGÀY NÀY NĂM TRƯỚC'
      : m.kind === 'month'
        ? 'NGÀY NÀY THÁNG TRƯỚC'
        : 'KỶ NIỆM · TUẦN TRƯỚC';
  return m.kind === 'year'
    ? 'A YEAR AGO TODAY'
    : m.kind === 'month'
      ? 'A MONTH AGO TODAY'
      : 'MEMORIES · LAST WEEK';
}

/** "Bạn nghe Sơn Tùng M-TP · 42 phút" / "8 bài · 42 phút" */
export function memoryLine(m: Memory, vi: boolean): string {
  const mins =
    m.minutes >= 60
      ? vi
        ? `${Math.floor(m.minutes / 60)} giờ ${m.minutes % 60} phút`
        : `${Math.floor(m.minutes / 60)} h ${m.minutes % 60} min`
      : m.minutes > 0
        ? vi
          ? `${m.minutes} phút`
          : `${m.minutes} min`
        : '';
  const lead = m.topArtist
    ? vi
      ? `Nhiều nhất là ${m.topArtist}`
      : `Mostly ${m.topArtist}`
    : vi
      ? `${m.tracks.length} bài`
      : `${m.tracks.length} songs`;
  return mins ? `${lead} · ${mins}` : lead;
}
