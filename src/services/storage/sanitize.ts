// Repairs saved data written by older (or newer) builds so the app never starts on values it
// can't handle: wrong types, retired option ids, duplicate ids (React key clashes, a delete that
// removes the wrong song), half-written entries. Pure functions, no React Native imports.

import type { DownloadedTrackMeta, ListeningEvent, Playlist, Track } from '../../types/music';
import { isPlainObject } from './durable';

export interface SanitizeResult<T> {
  value: T;
  /** what had to be repaired (empty = the saved data was fine) */
  fixed: string[];
}

/**
 * Settings: every known key gets a value of the type its default has; a value outside its
 * allowed set (an option a later update retired) falls back to the default. Keys this build
 * doesn't know are KEPT, so going back to an older build and forward again loses nothing.
 */
export function sanitizePrefs<T extends Record<string, any>>(
  saved: unknown,
  defaults: T,
  enums: { [K in keyof T]?: readonly unknown[] } = {}
): SanitizeResult<T> {
  const fixed: string[] = [];
  if (!isPlainObject(saved)) return { value: { ...defaults }, fixed: saved == null ? [] : ['*'] };
  const out: Record<string, any> = { ...saved };
  for (const k of Object.keys(defaults)) {
    const r = fixValue(saved[k], defaults[k], k, fixed, 0);
    out[k] = r;
    const allowed = enums[k as keyof T];
    if (allowed && saved[k] !== undefined && !allowed.includes(out[k])) {
      out[k] = defaults[k];
      fixed.push(k);
    }
  }
  return { value: out as T, fixed };
}

function fixValue(v: any, d: any, path: string, fixed: string[], depth: number): any {
  if (v === undefined) return d;
  // no reference type to check against (optional / nullable settings)
  if (d === undefined || d === null) return v;
  if (Array.isArray(d)) {
    if (Array.isArray(v)) return v;
    fixed.push(path);
    return d;
  }
  if (typeof d === 'object') {
    if (!isPlainObject(v)) {
      fixed.push(path);
      return d;
    }
    if (depth >= 3) return v;
    const o: Record<string, any> = { ...v };
    for (const k of Object.keys(d)) o[k] = fixValue(v[k], d[k], `${path}.${k}`, fixed, depth + 1);
    return o;
  }
  if (typeof v !== typeof d || (typeof d === 'number' && !Number.isFinite(v))) {
    fixed.push(path);
    return d;
  }
  return v;
}

export const isTrack = (t: any): t is Track =>
  isPlainObject(t) && typeof t.id === 'string' && !!t.id && typeof t.title === 'string';

/** valid tracks only, first occurrence of each id wins */
export function cleanTracks(list: unknown): Track[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of list) {
    if (!isTrack(t) || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(typeof t.artist === 'string' ? t : { ...t, artist: '' });
  }
  return out;
}

export function sanitizeLiked(raw: unknown): SanitizeResult<Track[]> {
  const value = cleanTracks(raw);
  const n = Array.isArray(raw) ? raw.length : 0;
  return { value, fixed: value.length !== n ? [`liked:${n - value.length}`] : [] };
}

export function sanitizePlaylists(raw: unknown, now = Date.now()): SanitizeResult<Playlist[]> {
  if (!Array.isArray(raw)) return { value: [], fixed: raw == null ? [] : ['playlists:*'] };
  const fixed: string[] = [];
  const ids = new Set<string>();
  const out: Playlist[] = [];
  raw.forEach((p: any, i: number) => {
    if (!isPlainObject(p)) {
      fixed.push(`playlist[${i}]:dropped`);
      return;
    }
    // A playlist can intentionally contain the same recording twice. Preserve
    // occurrence order when BOTH persisted representations agree. Legacy damaged
    // lists, likes and ordinary single-track additions keep their existing rules.
    const mirrored = Array.isArray(p.tracks) && Array.isArray(p.trackIds)
      && p.tracks.length === p.trackIds.length
      && p.tracks.every((t:unknown, j:number) => isTrack(t) && t.id === p.trackIds[j]);
    const tracks:Track[] = mirrored
      ? p.tracks.map((t:Track) => typeof t.artist === 'string' ? t : {...t, artist:''})
      : cleanTracks(p.tracks);
    let id = typeof p.id === 'string' && p.id ? p.id : `pl-restored-${now.toString(36)}-${i}`;
    // two playlists with one id: keep both, give the second its own id
    if (ids.has(id)) {
      let n = 2;
      while (ids.has(`${id}-${n}`)) n++;
      id = `${id}-${n}`;
      fixed.push(`playlist[${i}]:dup-id`);
    }
    ids.add(id);
    // the app keeps trackIds === tracks' ids; an id without its song would play nothing
    const fullIds = tracks.map((t) => t.id);
    const idsOk =
      Array.isArray(p.trackIds) &&
      p.trackIds.length === fullIds.length &&
      p.trackIds.every((x: any, j: number) => x === fullIds[j]);
    const clean: Playlist = {
      ...p,
      id,
      name: typeof p.name === 'string' && p.name.trim() ? p.name : 'Playlist',
      tracks,
      trackIds: fullIds,
      createdAt: Number.isFinite(p.createdAt) ? p.createdAt : now,
      updatedAt: Number.isFinite(p.updatedAt) ? p.updatedAt : now,
    };
    if (
      clean.name !== p.name ||
      tracks.length !== (Array.isArray(p.tracks) ? p.tracks.length : -1) ||
      !idsOk ||
      clean.createdAt !== p.createdAt ||
      clean.updatedAt !== p.updatedAt ||
      id !== p.id
    )
      fixed.push(`playlist:${id}`);
    out.push(clean);
  });
  return { value: out, fixed };
}

export function sanitizeHistory(raw: unknown): SanitizeResult<ListeningEvent[]> {
  if (!Array.isArray(raw)) return { value: [], fixed: raw == null ? [] : ['history:*'] };
  // Resolve a repeated source event before minting any replacement React key.
  // A second recording at the same time, or a separate original ID, is a distinct play.
  const ids = new Set<string>();
  const positions = new Map<string, number>();
  const out: ListeningEvent[] = [];
  let changed = 0;
  raw.forEach((e: any, i: number) => {
    if (!isPlainObject(e) || !isTrack(e.track)) {
      changed++;
      return;
    }
    const hasId = typeof e.id === 'string' && !!e.id;
    let id: string = hasId ? e.id : `h-${Number(e.playedAt) || 0}-${i}`;
    // Never infer lineage by stripping a suffix from an older id.
    const origin = typeof e.originPlayId === 'string' && e.originPlayId ? e.originPlayId : id;
    const fingerprint = JSON.stringify([origin, e.playedAt, e.track.source, e.track.id]);
    if (hasId && Number.isFinite(e.playedAt) && e.playedAt > 0) {
      const index = positions.get(fingerprint);
      if (index !== undefined) {
        const prior = out[index];
        if (Number.isFinite(e.listenedSec) && e.listenedSec >= 0 &&
            (!Number.isFinite(prior.listenedSec) || prior.listenedSec < e.listenedSec)) {
          out[index] = { ...prior, listenedSec: e.listenedSec };
        }
        changed++;
        return;
      }
      positions.set(fingerprint, out.length);
    }
    if (ids.has(id)) {
      const base = 'hs-play:' + fingerprint;
      let n = 1;
      id = base;
      while (ids.has(id)) id = base + ':' + (++n);
    }
    if (id !== e.id) changed++;
    ids.add(id);
    out.push((id === e.id ? e : { ...e, id, ...(hasId ? { originPlayId: origin } : {}) }) as ListeningEvent);
  });
  return { value: out, fixed: changed ? [`history:${changed}`] : [] };
}

export function sanitizeDownloads(
  raw: unknown
): SanitizeResult<Record<string, DownloadedTrackMeta>> {
  if (!isPlainObject(raw)) return { value: {}, fixed: raw == null ? [] : ['downloads:*'] };
  const out: Record<string, DownloadedTrackMeta> = {};
  let dropped = 0;
  let repairedArtwork = 0;
  for (const [k, m] of Object.entries<any>(raw)) {
    if (!isPlainObject(m) || !isTrack(m.track) || typeof m.localUri !== 'string' || !m.localUri) {
      dropped++;
      continue;
    }
    const artworkLocalUri =
      typeof m.artworkLocalUri === 'string' &&
      m.artworkLocalUri.length <= 2048 &&
      /^(file|blob):/i.test(m.artworkLocalUri)
        ? m.artworkLocalUri
        : undefined;
    if (m.artworkLocalUri !== undefined && artworkLocalUri === undefined) repairedArtwork++;
    out[k] =
      artworkLocalUri === m.artworkLocalUri
        ? (m as DownloadedTrackMeta)
        : ({ ...m, artworkLocalUri } as DownloadedTrackMeta);
  }
  return {
    value: out,
    fixed: [
      ...(dropped ? [`downloads:${dropped}`] : []),
      ...(repairedArtwork ? [`download-artwork:${repairedArtwork}`] : []),
    ],
  };
}

export function sanitizeStrings(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of raw) {
    if (typeof s !== 'string' || !s.trim()) continue;
    const k = s.trim().toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out.slice(0, max);
}

/**
 * Something was added before the saved list finished loading (a like in the first seconds):
 * keep everything saved and put the early additions in front. Same id = the saved one stays.
 */
export function mergeEarly<T>(saved: T[], early: T[], idOf: (x: T) => string): T[] {
  if (!early.length) return saved;
  const have = new Set(saved.map(idOf));
  const extra = early.filter((x) => !have.has(idOf(x)));
  return extra.length ? [...extra, ...saved] : saved;
}

export function mergeEarlyMap<T>(saved: Record<string, T>, early: Record<string, T>) {
  const extra = Object.keys(early).filter((k) => !(k in saved));
  if (!extra.length) return saved;
  const out = { ...saved };
  for (const k of extra) out[k] = early[k];
  return out;
}
