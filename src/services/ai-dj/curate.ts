import type { Track } from '../../types/music';
import type { AiDjCatalogCandidate } from './catalogSearch';
import type { AiDjExplicitMode, AiDjTarget } from './intent';

export const AI_DJ_MAX_PREVIEW_TRACKS = 30;
export const AI_DJ_AUTO_TRACKS = 12;

export interface AiDjCurationOptions {
  readonly candidates: readonly AiDjCatalogCandidate[];
  readonly target: AiDjTarget;
  readonly explicitMode: AiDjExplicitMode;
  /** Only user-entered or explicitly reviewed values belong here. */
  readonly confirmedExclusions: readonly string[];
  readonly isBlocked?: (track: Track) => boolean;
  readonly useListeningTaste: boolean;
  readonly tasteAvailable: boolean;
  /** App-local score keyed by normalized track identity, range 0..1. */
  readonly tasteScores?: ReadonlyMap<string, number>;
  readonly likedIdentities?: ReadonlySet<string>;
  readonly avoidRecentlyPlayed: boolean;
  /** App-local identities from the caller's chosen recency window. */
  readonly recentlyPlayedIdentities?: ReadonlySet<string>;
  readonly seed: string;
}

export interface AiDjCurationResult {
  readonly tracks: readonly Track[];
  /** Kept local for Try another / Replace; never written to settings or sent to the model. */
  readonly reserve: readonly Track[];
  readonly consideredCount: number;
  readonly excludedCounts: Readonly<{ blacklist: number; confirmed: number; explicit: number; recent: number }>;
  readonly estimatedDurationSec: number;
  readonly unknownDurationCount: number;
  readonly requestedDurationSec?: number;
  readonly targetMet: boolean;
  readonly personalizationUsed: boolean;
}

export function aiDjTrackIdentity(track: Pick<Track, 'title' | 'artist' | 'artists'>): string {
  const normalize = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return `${normalize(track.title)}|${normalize(track.artist || track.artists?.[0] || '')}`;
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function artistIdentity(track: Track): string {
  const artist = track.artists?.[0] || track.artist;
  return artist.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function matchesAiDjConfirmedExclusion(track: Track, exclusions: readonly string[]): boolean {
  const blocked = new Set(exclusions.map((value) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()).filter(Boolean));
  if (!blocked.size) return false;
  const names = [track.title, track.artist, ...(track.artists || [])];
  return names.some((name) => blocked.has(name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()));
}

export function passesAiDjExplicitMode(track: Track, mode: AiDjExplicitMode): boolean {
  if (mode === 'exclude_known_explicit') return track.explicit !== true;
  if (mode === 'metadata_confirmed_clean') return track.explicit === false;
  return true;
}

function trackScore(candidate: AiDjCatalogCandidate, options: AiDjCurationOptions): number {
  const bestRank = Math.min(...candidate.matches.map((match) => match.rank).filter((rank) => Number.isFinite(rank) && rank > 0), 100);
  let score = Math.max(0, 24 - bestRank) + Math.min(8, candidate.matches.length * 2);
  if (options.useListeningTaste && options.tasteAvailable) {
    const identity = aiDjTrackIdentity(candidate.track);
    score += Math.max(0, Math.min(1, options.tasteScores?.get(identity) || 0)) * 12;
    if (options.likedIdentities?.has(identity)) score += 8;
  }
  return score;
}

/** Reapply app-owned hard filters immediately before Play/Add/Save. */
export function filterAiDjReviewedTracks(
  tracks: readonly Track[],
  options: Pick<AiDjCurationOptions, 'confirmedExclusions' | 'explicitMode' | 'isBlocked' | 'avoidRecentlyPlayed' | 'recentlyPlayedIdentities'>
): Track[] {
  return tracks.filter((track) => {
    try {
      if (options.isBlocked?.(track)) return false;
    } catch {
      return false;
    }
    if (matchesAiDjConfirmedExclusion(track, options.confirmedExclusions)) return false;
    if (!passesAiDjExplicitMode(track, options.explicitMode)) return false;
    if (options.avoidRecentlyPlayed && options.recentlyPlayedIdentities?.has(aiDjTrackIdentity(track))) return false;
    return true;
  });
}

/**
 * Local-only constraints and ranking. It never changes the queue and accepts only confirmed
 * exclusions; proposed model exclusions must be reviewed by the user before being passed here.
 */
export function curateAiDjCandidates(options: AiDjCurationOptions): AiDjCurationResult {
  const excluded = { blacklist: 0, confirmed: 0, explicit: 0, recent: 0 };
  const seen = new Set<string>();
  const eligible: AiDjCatalogCandidate[] = [];
  for (const candidate of options.candidates) {
    const track = candidate.track;
    const identity = aiDjTrackIdentity(track);
    if (!identity || seen.has(identity) || track.isLive) continue;
    seen.add(identity);
    if (options.isBlocked) {
      try {
        if (options.isBlocked(track)) { excluded.blacklist++; continue; }
      } catch {
        excluded.blacklist++;
        continue;
      }
    }
    if (matchesAiDjConfirmedExclusion(track, options.confirmedExclusions)) { excluded.confirmed++; continue; }
    if (!passesAiDjExplicitMode(track, options.explicitMode)) { excluded.explicit++; continue; }
    if (options.avoidRecentlyPlayed && options.recentlyPlayedIdentities?.has(identity)) { excluded.recent++; continue; }
    eligible.push(candidate);
  }

  eligible.sort((a, b) => {
    const score = trackScore(b, options) - trackScore(a, options);
    return score || stableHash(`${options.seed}:${aiDjTrackIdentity(a.track)}`) - stableHash(`${options.seed}:${aiDjTrackIdentity(b.track)}`);
  });

  // Spread repeated artists without defeating the local relevance order when there is no alternative.
  const ordered: AiDjCatalogCandidate[] = [];
  const remaining = [...eligible];
  while (remaining.length) {
    const lastArtist = ordered.length ? artistIdentity(ordered[ordered.length - 1].track) : '';
    const nextIndex = remaining.findIndex((candidate) => artistIdentity(candidate.track) !== lastArtist);
    ordered.push(remaining.splice(nextIndex < 0 ? 0 : nextIndex, 1)[0]);
  }

  const targetDurationSec = options.target === 'auto' ? undefined : options.target * 60;
  const chosen: AiDjCatalogCandidate[] = [];
  let estimatedDurationSec = 0;
  let unknownDurationCount = 0;
  for (const candidate of ordered) {
    if (chosen.length >= AI_DJ_MAX_PREVIEW_TRACKS) break;
    if (options.target === 'auto' && chosen.length >= AI_DJ_AUTO_TRACKS) break;
    if (targetDurationSec !== undefined && estimatedDurationSec >= targetDurationSec) break;
    chosen.push(candidate);
    if (!candidate.track.durationEstimated && Number.isFinite(candidate.track.durationSec) && candidate.track.durationSec > 0) {
      estimatedDurationSec += candidate.track.durationSec;
    } else {
      unknownDurationCount++;
    }
  }
  const selected = new Set(chosen.map((candidate) => aiDjTrackIdentity(candidate.track)));
  const tracks = chosen.map((candidate) => candidate.track);
  const reserve = ordered.filter((candidate) => !selected.has(aiDjTrackIdentity(candidate.track))).map((candidate) => candidate.track);
  const targetMet = options.target === 'auto'
    ? tracks.length >= AI_DJ_AUTO_TRACKS
    : estimatedDurationSec >= (targetDurationSec || 0);

  return Object.freeze({
    tracks: Object.freeze(tracks),
    reserve: Object.freeze(reserve),
    consideredCount: options.candidates.length,
    excludedCounts: Object.freeze(excluded),
    estimatedDurationSec,
    unknownDurationCount,
    ...(targetDurationSec === undefined ? {} : { requestedDurationSec: targetDurationSec }),
    targetMet,
    personalizationUsed: options.useListeningTaste && options.tasteAvailable,
  });
}
