// Charts › Save › "Keep it updated": a playlist that follows one chart. Pure — the context calls
// these on launch (when due) and whenever you open that chart, so the list stays the chart's.

import type { Playlist, Track } from '../../types/music';

export interface ChartSource {
  /** country code, or 'global' */
  cc: string;
  /** iTunes genre id, or null = all genres */
  genre: number | null;
  /** when the songs were last replaced */
  syncedAt: number;
}

/** refresh at most this often on launch (opening the chart refreshes it at once) */
export const CHART_SYNC_EVERY = 12 * 3600_000;

/** the playlist's chart, if it follows one (shape-checked: playlists come from storage / backups) */
export function chartSourceOf(pl: Playlist | null | undefined): ChartSource | null {
  const c: any = pl?.chartSource;
  if (!c || typeof c !== 'object') return null;
  if (typeof c.cc !== 'string' || !c.cc || c.cc.length > 8) return null;
  if (c.genre !== null && !Number.isFinite(c.genre)) return null;
  return { cc: c.cc, genre: c.genre, syncedAt: Number.isFinite(c.syncedAt) ? c.syncedAt : 0 };
}

export const sameChart = (a: ChartSource, cc: string, genre: number | null) =>
  a.cc === cc && (a.genre || null) === (genre || null);

export function chartPlaylistDue(pl: Playlist, now: number): boolean {
  const c = chartSourceOf(pl);
  return !!c && now - c.syncedAt >= CHART_SYNC_EVERY;
}

const dd = (t: number) => {
  const d = new Date(t);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * The playlist with the chart's new songs. An empty fetch (offline, the feed down) changes
 * nothing — a followed chart never empties itself.
 */
export function refreshChartPlaylist(
  pl: Playlist,
  tracks: Track[],
  now: number,
  vi: boolean
): Playlist {
  const c = chartSourceOf(pl);
  if (!c || tracks.length === 0) return pl;
  const same =
    pl.trackIds.length === tracks.length && tracks.every((t, i) => t.id === pl.trackIds[i]);
  return {
    ...pl,
    tracks: same ? pl.tracks : tracks,
    trackIds: tracks.map((t) => t.id),
    coverUrl: pl.coverUrl && !pl.coverUrl.startsWith('http') ? pl.coverUrl : tracks[0]?.artworkUrl,
    description: vi
      ? `Tự cập nhật theo bảng xếp hạng · ${dd(now)}`
      : `Follows the chart · updated ${dd(now)}`,
    updatedAt: same ? pl.updatedAt : now,
    chartSource: { ...c, syncedAt: now },
  };
}

/** you edited the songs by hand: keep them, stop following (else the next refresh undoes you) */
export function detachChart(pl: Playlist): Playlist {
  if (!pl.chartSource) return pl;
  const { chartSource: _drop, ...rest } = pl;
  return rest;
}
