import type { ListeningEvent, Track } from '../../types/music';

const DAY_MS = 24 * 60 * 60 * 1_000;
const clean = (value: unknown, max = 100): string =>
  typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';

export interface AiDjTasteSnapshot {
  readonly windowDays: 90;
  readonly playCount: number;
  readonly topArtists: readonly string[];
  readonly topGenres: readonly string[];
  readonly favoriteTracks: readonly { readonly title: string; readonly artist: string }[];
  readonly recentlyPlayed: readonly { readonly title: string; readonly artist: string }[];
  readonly likedTracks: readonly { readonly title: string; readonly artist: string }[];
}

/** Build a compact, on-device taste summary. Never exports IDs, timestamps, artwork, or stream URLs. */
export function buildAiDjTasteSnapshot(
  history: readonly ListeningEvent[],
  liked: readonly Track[],
  now = Date.now(),
  isBlocked:(track:Track)=>boolean=()=>false
): AiDjTasteSnapshot {
  const since = now - 90 * DAY_MS;
  const recent = history.filter((event) =>
    event && event.track && !isBlocked(event.track) && !event.track.isLive && Number.isFinite(event.playedAt) &&
    event.playedAt <= now && event.playedAt >= since && clean(event.track.title) && clean(event.track.artist)
  );
  const artistCounts = new Map<string, number>();
  const genreCounts = new Map<string, number>();
  const trackCounts = new Map<string, { title: string; artist: string; plays: number; lastPlayed: number }>();
  for (const event of recent) {
    const track = event.track;
    const artist = clean(track.artists?.[0] || track.artist);
    const title = clean(track.title);
    if (artist) artistCounts.set(artist, (artistCounts.get(artist) ?? 0) + 1);
    const genre = clean(track.genre);
    if (genre) genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
    const key = `${title.toLocaleLowerCase()}\u0000${artist.toLocaleLowerCase()}`;
    const current = trackCounts.get(key);
    if (current) {
      current.plays++;
      current.lastPlayed = Math.max(current.lastPlayed, event.playedAt);
    } else trackCounts.set(key, { title, artist, plays: 1, lastPlayed: event.playedAt });
  }
  const compact = (track: Track) => {
    const title = clean(track.title);
    const artist = clean(track.artists?.[0] || track.artist);
    return title && artist ? Object.freeze({ title, artist }) : null;
  };
  const favoriteTracks = [...trackCounts.values()]
    .sort((a, b) => b.plays - a.plays || b.lastPlayed - a.lastPlayed)
    .slice(0, 12)
    .map(({ title, artist }) => Object.freeze({ title, artist }));
  const recentlyPlayed: { title: string; artist: string }[] = [];
  const recentSeen = new Set<string>();
  for (const event of [...recent].sort((a, b) => b.playedAt - a.playedAt)) {
    const value = compact(event.track);
    if (!value) continue;
    const key = `${value.title.toLocaleLowerCase()}\u0000${value.artist.toLocaleLowerCase()}`;
    if (recentSeen.has(key)) continue;
    recentSeen.add(key);
    recentlyPlayed.push(value);
    if (recentlyPlayed.length >= 12) break;
  }
  const likedTracks = liked.filter(t=>!isBlocked(t)).map(compact).filter((track): track is NonNullable<typeof track> => !!track).slice(0, 12);
  return Object.freeze({
    windowDays: 90 as const,
    playCount: recent.length,
    topArtists: Object.freeze([...artistCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name]) => name)),
    topGenres: Object.freeze([...genreCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name]) => name)),
    favoriteTracks: Object.freeze(favoriteTracks),
    recentlyPlayed: Object.freeze(recentlyPlayed),
    likedTracks: Object.freeze(likedTracks),
  });
}
