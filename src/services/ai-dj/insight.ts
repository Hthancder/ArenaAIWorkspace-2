// Why a track is in the mix, and which one to start from.
//
// The preview used to show only "Found via iTunes · 3:42" and two buttons (replace, remove).
// There was no way to play a single track out of the result — you had to play the whole mix. And
// the one line of evidence said nothing about *why* the app picked this song.
//
// Both are pure decisions over data the curate step already has (local provenance + scores), so
// they live here and are tested for real, without React or a device.

import type { Track } from '../../types/music';
import type { AiDjCatalogMatch, AiDjCatalogSource } from './catalogSearch';

export type AiDjReasonKind =
  | 'liked'
  | 'heard'
  | 'matched_two_sources'
  | 'artist_you_asked_for'
  | 'closest_match'
  | 'first_result'
  | 'catalogue_pick';

export interface AiDjReason {
  readonly kind: AiDjReasonKind;
  /** Localised at the UI; these are the arguments it needs. */
  readonly sources?: readonly AiDjCatalogSource[];
  readonly artist?: string;
}

export interface AiDjReasonInput {
  readonly track: Track;
  readonly matches: readonly AiDjCatalogMatch[];
  /** normalised artist names the user asked for (from the confirmed intent) */
  readonly wantedArtists?: readonly string[];
  readonly liked?: boolean;
  readonly heardBefore?: boolean;
}

const normalise = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * One reason per track, strongest evidence first. Everything here is a fact the app observed:
 * a like it stores, a play it recorded, two catalogues returning the same song, an artist the
 * user named. Nothing is inferred about mood, energy or BPM — the app has no such data, and
 * inventing it is what makes an "AI DJ" feel like a liar.
 */
export function aiDjReasonFor(input: AiDjReasonInput): AiDjReason {
  const { track, matches } = input;
  const artist = track.artists?.[0] || track.artist || '';

  if (input.liked) return { kind: 'liked', artist };
  if (input.heardBefore) return { kind: 'heard', artist };

  const sources = Array.from(new Set(matches.map((m) => m.sourceId)));
  if (sources.length >= 2) return { kind: 'matched_two_sources', sources };

  const wanted = (input.wantedArtists || []).map(normalise).filter(Boolean);
  if (wanted.length) {
    const candidates = [track.artist, ...(track.artists || [])].map(normalise).filter(Boolean);
    const hit = candidates.find((name) => wanted.some((w) => name === w || name.includes(w) || w.includes(name)));
    if (hit) return { kind: 'artist_you_asked_for', artist };
  }

  const bestRank = Math.min(
    ...matches.map((m) => m.rank).filter((r) => Number.isFinite(r) && r > 0),
    Number.POSITIVE_INFINITY
  );
  if (bestRank === 1) return { kind: 'first_result' };
  if (bestRank <= 5) return { kind: 'closest_match' };
  return { kind: 'catalogue_pick' };
}

/**
 * Which track to start from when the user taps a single song instead of "Play mix".
 *
 * Two behaviours matter and differ:
 *  - "play this track, then the rest of the mix" keeps the mix; the list is rotated so the
 *    chosen song is first and everything after it follows in the reviewed order.
 *  - past the end of the list, the tracks before it wrap around.
 *
 * Returns the new queue. It never mutates the input and never invents a track.
 */
export function queueStartingAt<T>(tracks: readonly T[], index: number): T[] {
  if (!tracks.length) return [];
  const at = Math.max(0, Math.min(tracks.length - 1, Math.trunc(index)));
  return [...tracks.slice(at), ...tracks.slice(0, at)];
}

/**
 * The names a track may be explained by ("you asked for Ngọt").
 *
 * Only the confirmed **search terms**. The composer used to build this list from the search terms
 * *and the exclusion list*, so a track could be explained by the very artist the person asked to
 * avoid: "Nghệ sĩ bạn nhắc: X" under a track chosen despite X. Suggesting exclusions are in the same
 * category of mistake. They are separate lists, and this function does not accept them.
 */
export function aiDjWantedArtistNames(searchTerms: readonly string[]): readonly string[] {
  const parts = searchTerms
    .join(' ')
    .split(/[,;/]|\s{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? parts : searchTerms.slice();
}

export interface AiDjMixSummaryInput {
  readonly trackCount: number;
  readonly durationSec: number;
  readonly unknownDurationCount: number;
  /** how many candidates the app looked at before filtering */
  readonly consideredCount: number;
  /** number of distinct artists in the reviewed list */
  readonly artistCount: number;
  readonly personalizationUsed: boolean;
}

export interface AiDjMixSummary {
  readonly minutes: number;
  readonly songsLine: string;
  readonly artistsLine: string;
  readonly filteredLine: string;
}

/**
 * The three lines under "N tracks · about M min". They exist so the header says something real
 * about the mix instead of repeating the count: how many different artists, how much of the pool
 * survived the filters, and whether the user's own taste shaped the order.
 */
export function aiDjMixSummary(input: AiDjMixSummaryInput): AiDjMixSummary {
  const minutes = Math.max(0, Math.round(input.durationSec / 60));
  const songsLine =
    input.unknownDurationCount > 0
      ? `${minutes} min · ${input.unknownDurationCount} of unknown length`
      : `${minutes} min`;
  const artistsLine =
    input.artistCount <= 1
      ? '1 artist'
      : `${input.artistCount} artists`;
  const filteredLine =
    input.consideredCount > 0 && input.consideredCount !== input.trackCount
      ? `${input.trackCount} of ${input.consideredCount} found`
      : `${input.trackCount} found`;
  return { minutes, songsLine, artistsLine, filteredLine };
}

/** Distinct artists in a reviewed list, by the same identity rule the curator uses. */
export function countAiDjArtists(tracks: readonly Track[]): number {
  const set = new Set<string>();
  for (const track of tracks) {
    const artist = normalise(track.artists?.[0] || track.artist || '');
    if (artist) set.add(artist);
  }
  return set.size;
}
