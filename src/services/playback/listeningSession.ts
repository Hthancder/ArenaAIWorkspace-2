import type { Track } from '../../types/music';

export type SessionGoal = 'five' | 15 | 30;
export type SessionStyle = 'variety' | 'favourites';
export interface SessionRow {
  track: Track;
  liked: boolean;
  queued: boolean;
}

export function measuredSeconds(track: Track): number {
  return !track.durationEstimated && Number.isFinite(track.durationSec) && track.durationSec > 0
    ? Math.ceil(track.durationSec)
    : 0;
}

export function sessionCandidates(
  upcoming: readonly Track[],
  likes: readonly Track[],
  currentId: string,
  eligible: (track: Track) => boolean
): SessionRow[] {
  const rows = new Map<string, SessionRow>();
  const add = (track: Track, liked: boolean) => {
    if (!track.id || track.id === currentId || track.isLive || !eligible(track)) return;
    const known = rows.get(track.id);
    if (known) {
      if (liked) known.liked = true;
      return;
    }
    rows.set(track.id, { track, queued: !liked, liked });
  };
  upcoming.forEach((track) => add(track, false));
  likes.forEach((track) => add(track, true));
  return [...rows.values()];
}

export function buildListeningSession(
  rows: readonly SessionRow[],
  style: SessionStyle,
  goal: SessionGoal,
  omitted: ReadonlySet<string>
): SessionRow[] {
  const ordered =
    style === 'favourites' ? [...rows.filter((row) => row.liked), ...rows.filter((row) => !row.liked)] : rows;
  // Interleave artists in rounds, starting a second song only after other artists get a turn.
  const groups = new Map<string, SessionRow[]>();
  for (const row of ordered) {
    if (omitted.has(row.track.id)) continue;
    const artist = (row.track.artists?.[0] || row.track.artist).trim().normalize('NFC').toLowerCase();
    const key = style === 'variety' ? artist : '';
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const selected: SessionRow[] = [];
  let remaining = goal === 'five' ? Infinity : goal * 60;
  let active = [...groups.values()];
  for (let round = 0; active.length && remaining > 0; round++) {
    const again: SessionRow[][] = [];
    for (const group of active) {
      const row = group[round];
      const seconds = measuredSeconds(row.track);
      if (goal === 'five' || (seconds && seconds <= remaining)) {
        selected.push(row);
        remaining -= seconds;
        if ((goal === 'five' && selected.length === 5) || remaining === 0) return selected;
      }
      if (round + 1 < group.length) again.push(group);
    }
    active = again;
  }
  return selected;
}

// Move one upcoming occurrence of each chosen song to the front. Later duplicates
// and the rest of the original queue remain in their original relative order.
export function withListeningSession(
  queue: readonly Track[],
  index: number,
  tracks: readonly Track[]
): Track[] {
  const moved = new Set(tracks);
  const tail = queue.slice(index + 1).filter((track) => !moved.delete(track));
  return [...queue.slice(0, index + 1), ...tracks, ...tail];
}
