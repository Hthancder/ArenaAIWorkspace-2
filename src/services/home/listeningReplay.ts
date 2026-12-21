import type { ListeningEvent, Track } from '../../types/music';

export interface ReplaySongStat {
  readonly track: Track;
  readonly plays: number;
  readonly seconds: number;
  readonly last: number;
}
export interface ReplayArtistStat {
  readonly name: string;
  readonly plays: number;
  readonly seconds: number;
  readonly art?: string;
}

/** An honest summary of the history currently retained on this device. */
export function buildListeningReplayStats(history: readonly ListeningEvent[]) {
  const events = history.filter((event) => Number.isFinite(event.playedAt) && event.playedAt > 0 && Number.isFinite(new Date(event.playedAt).getTime()) && !event.track.isLive);
  const songs = new Map<string, { track: Track; plays: number; seconds: number; last: number }>();
  const artists = new Map<string, { name: string; plays: number; seconds: number; art?: string }>();
  const weekdays = Array(7).fill(0) as number[];
  const dayparts = Array(4).fill(0) as number[];
  const activeDays = new Set<string>();
  let totalSeconds = 0;
  let first = Infinity;
  let last = 0;
  for (const event of events) {
    const seconds = Number.isFinite(event.listenedSec) ? Math.max(0, event.listenedSec) : 0;
    const date = new Date(event.playedAt);
    const song = songs.get(event.track.id);
    if (song) { song.plays++; song.seconds += seconds; song.last = Math.max(song.last, event.playedAt); }
    else songs.set(event.track.id, { track: event.track, plays: 1, seconds, last: event.playedAt });
    const artistName = (event.track.artist || event.track.artists?.[0] || '').split(/,|&| feat\.? | ft\.? /i)[0].trim();
    if (artistName) {
      const key = artistName.toLocaleLowerCase();
      const artist = artists.get(key);
      if (artist) { artist.plays++; artist.seconds += seconds; }
      else artists.set(key, { name: artistName, plays: 1, seconds, art: event.track.artworkUrl });
    }
    if (Number.isFinite(date.getTime())) {
      weekdays[date.getDay()]++;
      const hour = date.getHours();
      dayparts[hour < 6 ? 0 : hour < 12 ? 1 : hour < 18 ? 2 : 3]++;
      activeDays.add(`${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`);
    }
    totalSeconds += seconds;
    first = Math.min(first, event.playedAt);
    last = Math.max(last, event.playedAt);
  }
  const topSongs = [...songs.values()].sort((a, b) => b.plays - a.plays || b.seconds - a.seconds || b.last - a.last).slice(0, 5);
  const topArtists = [...artists.values()].sort((a, b) => b.plays - a.plays || b.seconds - a.seconds).slice(0, 5);
  const peakHourCounts = new Map<number, number>();
  events.forEach((event) => { const hour = new Date(event.playedAt).getHours(); peakHourCounts.set(hour, (peakHourCounts.get(hour) || 0) + 1); });
  const peak = [...peakHourCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  return Object.freeze({
    events: Object.freeze(events), totalSeconds, activeDays: activeDays.size,
    topSongs: Object.freeze(topSongs), topArtists: Object.freeze(topArtists),
    weekdays: Object.freeze(weekdays), dayparts: Object.freeze(dayparts),
    first: Number.isFinite(first) ? first : 0, last, peakHour: peak?.[0], uniqueSongs: songs.size,
  });
}

export function newYearReplayDate(now: Date): number | undefined {
  return now.getMonth() === 0 && now.getDate() === 1 ? now.getFullYear() - 1 : undefined;
}

export function replayHistory(history: readonly ListeningEvent[], year?: number) {
  if (year === undefined) return history;
  const from = new Date(year, 0, 1).getTime();
  const until = new Date(year + 1, 0, 1).getTime();
  return history.filter(e => e.playedAt >= from && e.playedAt < until && !e.track.isLive);
}
