// Device-only selection. The tool adapter must convert returned tracks to per-turn handles and
// compact metadata; this module never serializes or transmits a Track or enumerates playlists.
import type { Playlist, Track } from '../../types/music';
import {recordingFilter} from './recordingFilters';

export interface AiDjSavedCollectionArgs {
  readonly collection: 'liked' | 'playlist';
  readonly playlistName: string;
  readonly query: string;
  readonly artist?: string;
  readonly album?: string;
  readonly order?: 'original'|'shortest'|'longest';
  readonly minSeconds?: number;
  readonly maxSeconds?: number;
}
export type AiDjSavedCollectionStatus = 'ok' | 'empty' | 'ambiguous' | 'name_required' | 'not_found' | 'partial';
export type AiDjSavedOrigin = { readonly collection: 'liked' } | { readonly collection: 'playlist'; readonly playlistId: string };
export interface AiDjSavedCollectionResult {
  /** Device-only provenance; never serialize this identifier for the provider. */
  readonly origin?: AiDjSavedOrigin;
  readonly tracks: readonly Track[];
  readonly status: AiDjSavedCollectionStatus;
}

const MAX_TRACKS = 1_000;
const MAX_PLAYLISTS = 100;
const MAX_RESULTS = 12;
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/đ/g, 'd').trim().replace(/\s+/gu, ' ');
const words = (s: string) => s.match(/[\p{L}\p{N}]+/gu) ?? [];
const word = /[\p{L}\p{N}]/u;

/** Accent-insensitive but contiguous, whole-word phrase in the user's original message. Do not
 * strip punctuation from a model-supplied outbound query: it could carry unapproved extra data. */
export function aiDjQueryFromRequest(query: string, request: string): string | undefined {
  if (typeof query !== 'string' || typeof request !== 'string' || query.length > 160 || request.length > 2_000 ||
      /[\p{C}\r\n]/u.test(query)) return;
  const needle = fold(query);
  if (!needle || !word.test(needle)) return;
  // Fold the bounded user text with a source map. Only the original user-typed slice may egress;
  // accents/spacing in the model's proposed variant are not an independent channel.
  const starts: number[] = [], ends: number[] = [];
  let hay = '', pos = 0;
  for (const char of request) {
    const normalized = char.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/đ/g, 'd');
    const value = /\s/u.test(normalized) ? ' ' : normalized;
    if (!value || (value === ' ' && hay.endsWith(' '))) {
      if (ends.length) ends[ends.length - 1] = pos + char.length;
    } else {
      hay += value;
      for (let j = 0; j < value.length; j++) { starts.push(pos); ends.push(pos + char.length); }
    }
    pos += char.length;
  }
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    if (i && word.test(Array.from(hay.slice(0, i)).pop()!)) continue;
    if (i + needle.length < hay.length && word.test(Array.from(hay.slice(i + needle.length))[0])) continue;
    const matched = request.slice(starts[i], ends[i + needle.length - 1]);
    if (matched.length <= 160 && !/\p{C}/u.test(matched)) return matched;
  }
  return;
}
export const aiDjQueryInRequest = (query: string, request: string): boolean =>
  aiDjQueryFromRequest(query, request) !== undefined;

export function findAiDjSavedTracks(
  args: AiDjSavedCollectionArgs, requestText: string, likedTracks: readonly Track[],
  playlists: readonly Pick<Playlist, 'id' | 'name' | 'tracks' | 'isSystem'>[], isBlocked: (track: Track) => boolean,
): AiDjSavedCollectionResult {
  const none = (status: AiDjSavedCollectionStatus): AiDjSavedCollectionResult => ({ status, tracks: [] });
  if (!args || typeof args.query !== 'string' || args.query.length > 160 || typeof args.playlistName !== 'string') return none('empty');
  let source: readonly Track[], origin: AiDjSavedOrigin;
  if (args.collection === 'liked') {
    if (args.playlistName.trim()) return none('name_required');
    source = likedTracks; origin = { collection: 'liked' };
  } else if (args.collection === 'playlist') {
    if (!aiDjQueryInRequest(args.playlistName, requestText)) return none('name_required');
    const requested = fold(args.playlistName);
    let found: typeof playlists[number] | undefined;
    for (let i = 0; i < Math.min(playlists.length, MAX_PLAYLISTS); i++) {
      const list = playlists[i];
      if (list.isSystem || typeof list.name !== 'string' || list.name.length > 160 || fold(list.name) !== requested) continue;
      if (found) return none('ambiguous');
      found = list;
    }
    // A duplicate could lie beyond the scan limit: never guess which collection the person meant.
    if (playlists.length > MAX_PLAYLISTS) return none('partial');
    if (!found || typeof found.id !== 'string' || !found.id) return none('not_found');
    source = found.tracks; origin = { collection: 'playlist', playlistId: found.id };
  } else return none('empty');
  // The library grant does not disclose album names. Never accept a
  // provider's guessed album as a probe; only a name from this message.
  if(args.album&&!aiDjQueryInRequest(args.album,requestText))return none('name_required');
  const matches=recordingFilter(args);
  const {minSeconds=0,maxSeconds=0,order='original'}=args;
  const timed=minSeconds>0||maxSeconds>0||order!=='original';
  let partial=source.length>MAX_TRACKS;
  const terms = words(fold(args.query));
  if (args.query.trim() && !terms.length) return none('empty'); // punctuation isn't "give me everything"
  const seen = new Set<string>(), tracks: Track[] = [];
  for (let i = 0; i < Math.min(source.length, MAX_TRACKS); i++) {
    const t = source[i];
    if (!t || !t.id || !t.title || typeof t.artist !== 'string' || seen.has(t.id)) continue;
    const fields = [t.title, t.artist, ...(t.artists ?? []).slice(0, 4)];
    const keys = new Set(words(fold(fields.map(field => field.slice(0, 256)).join(' '))));
    if (!terms.every(term => keys.has(term))||!matches(t)) continue;
    try { if (isBlocked(t)) continue; } catch { continue; }
    if(timed){
      if(t.durationEstimated||t.isLive||!Number.isFinite(t.durationSec)||t.durationSec<1||t.durationSec>86400){partial=true;continue;}
      if(t.durationSec<minSeconds||maxSeconds&&t.durationSec>maxSeconds)continue;
    }
    if (order==='original'&&tracks.length === MAX_RESULTS) return { status: 'partial', tracks, origin };
    seen.add(t.id); tracks.push(t);
  }
  // Rank all eligible rows before projecting the first 12. Never reorder
  // the listener's original collection or use estimates as firm lengths.
  if(order!=='original')tracks.sort((a,b)=>order==='shortest'?a.durationSec-b.durationSec:b.durationSec-a.durationSec);
  return { ...(tracks.length ? { origin } : {}), status: partial||tracks.length>MAX_RESULTS?'partial':tracks.length?'ok':'empty', tracks:tracks.slice(0,MAX_RESULTS) };
}
