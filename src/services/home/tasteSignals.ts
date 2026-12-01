// What Home may say about you — computed on the device from your real listening history, and only
// when there is enough of it. Every function returns null / [] below its threshold, so the Home
// shows nothing personal rather than a guess. Pure (no React Native) for the storage tests.
//
//  • taste   — ≥ 20 plays in 7 days (else a 30-day window), ≥ 3 artists; ranked by seconds heard
//  • repeat  — a song played ≥ 3 times (≥ half its length each) in 30 days
//  • peak    — ≥ 7 different days and ≥ 40 plays; a 2-hour window holding ≥ 25 % of them
//  • forgot  — a liked song played ≥ 3 times, last heard more than 30 days ago
//  • resume  — the newest play stopped between 15 s and 90 % of the song
//  • revisit — songs you played a lot 1–6 months ago and not in the last 3 weeks

import { ListeningEvent, Track } from '../../types/music';

const DAY = 86400000;

export const TASTE_MIN_PLAYS = 20;
export const TASTE_MIN_ARTISTS = 3;
export const REPEAT_MIN = 3;
export const PEAK_MIN_DAYS = 7;
export const PEAK_MIN_PLAYS = 40;
export const PEAK_MIN_SHARE = 0.25;
export const FORGOT_MIN_PLAYS = 3;
export const FORGOT_QUIET_DAYS = 30;

/** seconds a play lasted (older entries have none: count a capped full song) */
export const heardSec = (e: ListeningEvent) =>
  e.listenedSec > 0 ? e.listenedSec : Math.min(e.track.durationSec || 0, 240);

/** the first credited artist ("Vũ., Hoàng Dũng" → "Vũ.") */
export function primaryArtist(t: Track): string {
  const a = (t.artists?.[0] || t.artist || '').split(/,|&| ft\.? | feat\.? | x /i)[0].trim();
  return /^(unknown|không rõ|various)/i.test(a) ? '' : a;
}

const usable = (e: ListeningEvent) => !e.track.isLive && !!e.track.id;

export interface ArtistShare {
  name: string;
  sec: number;
  plays: number;
  /** your most heard songs by them, best first */
  tracks: Track[];
}

export interface Taste {
  /** 7 when the last week alone was enough, else 30 */
  windowDays: 7 | 30;
  artists: ArtistShare[];
  /** songs ranked by seconds heard in the window */
  topTracks: Track[];
  totalSec: number;
  songs: number;
  plays: number;
}

export function tasteOf(history: ListeningEvent[], now = Date.now()): Taste | null {
  let windowDays: 7 | 30 = 7;
  let w = history.filter((e) => usable(e) && e.playedAt <= now && now - e.playedAt <= 7 * DAY);
  if (w.length < TASTE_MIN_PLAYS) {
    windowDays = 30;
    w = history.filter((e) => usable(e) && e.playedAt <= now && now - e.playedAt <= 30 * DAY);
  }
  if (w.length < TASTE_MIN_PLAYS) return null;
  const artists = new Map<string, { sec: number; plays: number; songs: Map<string, number> }>();
  const songs = new Map<string, { t: Track; sec: number }>();
  let totalSec = 0;
  for (const e of w) {
    const sec = heardSec(e);
    totalSec += sec;
    const s = songs.get(e.track.id);
    if (s) s.sec += sec;
    else songs.set(e.track.id, { t: e.track, sec });
    const name = primaryArtist(e.track);
    if (!name) continue;
    const a = artists.get(name) || { sec: 0, plays: 0, songs: new Map<string, number>() };
    a.sec += sec;
    a.plays++;
    a.songs.set(e.track.id, (a.songs.get(e.track.id) || 0) + sec);
    artists.set(name, a);
  }
  if (artists.size < TASTE_MIN_ARTISTS) return null;
  const topTracks = [...songs.values()].sort((a, b) => b.sec - a.sec).map((x) => x.t);
  const byId = new Map(topTracks.map((t) => [t.id, t]));
  return {
    windowDays,
    artists: [...artists.entries()]
      .sort((a, b) => b[1].sec - a[1].sec)
      .slice(0, 8)
      .map(([name, a]) => ({
        name,
        sec: a.sec,
        plays: a.plays,
        tracks: [...a.songs.entries()]
          .sort((x, y) => y[1] - x[1])
          .map(([id]) => byId.get(id)!)
          .filter(Boolean),
      })),
    topTracks,
    totalSec,
    songs: songs.size,
    plays: w.length,
  };
}

export interface Repeat {
  track: Track;
  count: number;
}

export function repeatsOf(history: ListeningEvent[], now = Date.now()): Repeat[] {
  const n = new Map<string, Repeat>();
  for (const e of history) {
    if (!usable(e) || now - e.playedAt > 30 * DAY || e.playedAt > now) continue;
    const dur = e.track.durationSec || 0;
    // unmeasured (older entries) counts; measured needs half the song
    if (e.listenedSec > 0 && dur > 0 && e.listenedSec < dur * 0.5) continue;
    const r = n.get(e.track.id);
    if (r) r.count++;
    else n.set(e.track.id, { track: e.track, count: 1 });
  }
  return [...n.values()].filter((r) => r.count >= REPEAT_MIN).sort((a, b) => b.count - a.count);
}

export interface PeakHour {
  /** the first hour of the 2-hour window (22 → 22:00–24:00) */
  hour: number;
  share: number;
}

/** the hours that count: the last 60 days (a habit of last spring isn't "you listen at…" now) */
export const PEAK_WINDOW_DAYS = 60;

export function peakHourOf(history: ListeningEvent[], now = Date.now()): PeakHour | null {
  const since = now - PEAK_WINDOW_DAYS * DAY;
  const h = history.filter((e) => usable(e) && e.playedAt <= now && e.playedAt >= since);
  if (h.length < PEAK_MIN_PLAYS) return null;
  const days = new Set(h.map((e) => new Date(e.playedAt).toDateString()));
  if (days.size < PEAK_MIN_DAYS) return null;
  const hist = new Array(24).fill(0);
  for (const e of h) hist[new Date(e.playedAt).getHours()]++;
  let best = 0;
  let hour = 0;
  for (let i = 0; i < 24; i++) {
    const v = hist[i] + hist[(i + 1) % 24];
    // a tie goes to the window that starts at the busier hour (22–24h, not 21–23h)
    if (v > best || (v === best && hist[i] > hist[hour])) {
      best = v;
      hour = i;
    }
  }
  const share = best / h.length;
  return share >= PEAK_MIN_SHARE ? { hour, share } : null;
}

export interface Forgotten {
  track: Track;
  lastAt: number;
  plays: number;
}

export function forgottenLiked(
  history: ListeningEvent[],
  liked: Track[],
  now = Date.now()
): Forgotten[] {
  const likedIds = new Set(liked.map((t) => t.id));
  const st = new Map<string, Forgotten>();
  for (const e of history) {
    if (!usable(e) || !likedIds.has(e.track.id)) continue;
    const f = st.get(e.track.id);
    if (f) {
      f.plays++;
      f.lastAt = Math.max(f.lastAt, e.playedAt);
    } else st.set(e.track.id, { track: e.track, lastAt: e.playedAt, plays: 1 });
  }
  return [...st.values()]
    .filter((f) => f.plays >= FORGOT_MIN_PLAYS && now - f.lastAt > FORGOT_QUIET_DAYS * DAY)
    .sort((a, b) => b.plays - a.plays || a.lastAt - b.lastAt);
}

/** The newest play, if you left it part-way (15 s … 90 %). History is newest first. */
export function resumeOf(history: ListeningEvent[]): ListeningEvent | null {
  const e = history.find(usable);
  if (!e) return null;
  const dur = e.track.durationSec || 0;
  if (e.listenedSec < 15 || dur <= 0 || e.listenedSec >= dur * 0.9) return null;
  return e;
}

/** Songs you played ≥ 3 times 1–6 months ago that have been quiet for 3 weeks ("Hồi tưởng") */
export function revisitOf(history: ListeningEvent[], now = Date.now()): Track[] {
  const recent = new Set<string>();
  const old = new Map<string, { t: Track; n: number }>();
  for (const e of history) {
    if (!usable(e)) continue;
    const age = now - e.playedAt;
    if (age < 21 * DAY) recent.add(e.track.id);
    else if (age >= 30 * DAY && age <= 180 * DAY) {
      const o = old.get(e.track.id);
      if (o) o.n++;
      else old.set(e.track.id, { t: e.track, n: 1 });
    }
  }
  return [...old.values()]
    .filter((o) => o.n >= 3 && !recent.has(o.t.id))
    .sort((a, b) => b.n - a.n)
    .map((o) => o.t);
}

/** "2 giờ 5 phút" / "48 phút" */
export function durationText(sec: number, vi: boolean): string {
  const m = Math.max(1, Math.round(sec / 60));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (vi) return h ? `${h} giờ${mm ? ` ${mm} phút` : ''}` : `${m} phút`;
  return h ? `${h} h${mm ? ` ${mm} min` : ''}` : `${m} min`;
}

/** The line under the greeting: a fact from the taste window, or an open question. Split so the
 *  artist can be set in bold: [before, artist, after]. */
export function tasteLine(taste: Taste | null, vi: boolean): [string, string, string] {
  if (!taste)
    return [vi ? 'Hôm nay bạn muốn nghe gì?' : 'What would you like to hear today?', '', ''];
  const a = taste.artists[0];
  const when =
    taste.windowDays === 7 ? (vi ? 'Tuần này' : 'This week') : vi ? '30 ngày qua' : 'Lately';
  return vi
    ? [`${when} bạn nghe `, a.name, ` nhiều nhất · ${durationText(a.sec, true)}.`]
    : [`${when} you played `, a.name, ` the most · ${durationText(a.sec, false)}.`];
}
