// A destination hint is presentation only. This transaction takes the exact row the
// listener reviewed; no playlist is ever looked up by name during a write.
import type { Playlist, Track } from '../../types/music';
import type { createPlaylistOwner } from '../storage/playlistMutations';
import { isTrack } from '../storage/sanitize';
import { resolveAiDjConfirmedTracks, type ReviewableAiDjProposal } from './confirmProposal';

export type AppendStatus = 'applied' | 'not_applied' | 'unknown';
export type AppendGuard = () => Promise<() => boolean>;
export type AppendCommit = (count: number, undo: boolean,
  run: (guard: AppendGuard) => Promise<AppendStatus>) => Promise<AppendStatus>;

// Ephemeral, local proof. Never serialize the playlist into Chat or the provider prompt.
export type AppendProof = Readonly<{ before: Playlist; after: Playlist; count: number }>;
type Intent = { kind: 'add'; destination: Playlist; proposal: ReviewableAiDjProposal; indices: readonly number[] }
  | { kind: 'undo'; proof: AppendProof };
type Result = { status: AppendStatus; proof?: AppendProof; problem?: 'destination' | 'selection' | 'storage' };
type Owner = Pick<ReturnType<typeof createPlaylistOwner>, 'mutateObserved'>;
export type ReadEvidence = (needsLikes: boolean) => Promise<() => {
  likedTracks: readonly Track[]; isBlocked: (track: Track) => boolean;
}>;

export const ownedDestination = (p: Playlist) => !!p && !!p.id && !p.isSystem && !p.chartSource &&
  typeof p.name === 'string' && !!p.name.trim() && Number.isSafeInteger(p.createdAt) && Number.isSafeInteger(p.updatedAt) &&
  Array.isArray(p.tracks) && Array.isArray(p.trackIds) && p.trackIds.length === p.tracks.length;

export const sameDestination = (a: Playlist | undefined, b: Playlist) =>
  !!a && ownedDestination(a) && (a === b || (a.id === b.id && a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt && JSON.stringify(a) === JSON.stringify(b)));

// Library membership is the source recording ID, not song title. Same-ID collisions
// with a different local generation / edition need a new preview, not a silent swap.
const sameRecording = (a: Track, b: Track) => a.id === b.id && a.source === b.source &&
  a.localIdentity === b.localIdentity && a.title === b.title && a.artist === b.artist &&
  (!a.albumId || !b.albumId || a.albumId === b.albumId) && (!a.isrc || !b.isrc || a.isrc === b.isrc) &&
  (!a.album || !b.album || a.album === b.album) && (!a.artistId || !b.artistId || a.artistId === b.artistId) &&
  !!a.isLive === !!b.isLive && (a.durationSec === b.durationSec || !!a.durationEstimated || !!b.durationEstimated);

export function appendRows(destination: Playlist, tracks: readonly Track[]) {
  const seen = new Map<string, Track>(), conflicts = new Set<string>();
  for (const t of [...destination.tracks, ...tracks]) {
    const prior = seen.get(t.id);
    if (prior && !sameRecording(prior, t)) conflicts.add(t.id);
    else seen.set(t.id, t);
  }
  const present = new Set(destination.trackIds), picked = new Set<string>();
  return tracks.map(t => {
    if (conflicts.has(t.id)) return 'conflict';
    if (present.has(t.id)) return 'present';
    if (picked.has(t.id)) return 'repeat';
    picked.add(t.id);
    return 'new';
  });
}

// No cross-tab snapshot rollback. Only this playlist is changed, using the same
// exclusive owner and checked read-back as the normal Library Add action.
export async function transactDjPlaylist(owner: Owner, intent: Intent, guard: AppendGuard,
    read: ReadEvidence, stillStored?: (rows: readonly Playlist[]) => boolean): Promise<Result> {
  const expected = intent.kind === 'add' ? intent.destination : intent.proof.after;
  let candidate: Playlist | undefined, problem: Result['problem'] = 'storage';
  const status = await owner.mutateObserved(async current => {
    const target = current.find(p => p.id === expected.id);
    problem = 'destination';
    if (!target || !sameDestination(target, expected) ||
        !target.tracks.every((t, i) => isTrack(t) && t.id === target.trackIds[i])) throw Error('changed_destination');
    const stamp = Math.max(Date.now(), target.updatedAt + 1);
    if (!Number.isSafeInteger(stamp)) throw Error('invalid_revision');
    problem = 'selection';
    const permitted = await guard();
    if (!permitted()) throw Error('expired_review');
    if (intent.kind === 'add') {
      const { proposal, indices } = intent;
      const rows = appendRows(target, proposal.tracks);
      if (!indices.length || indices.some((i, n) => !Number.isInteger(i) || rows[i] !== 'new' ||
          (n > 0 && i <= indices[n - 1]))) throw Error('invalid_selection');
      const chosen = indices.map(i => proposal.tracks[i]);
      const needsLikes = !!proposal.libraryTrackOrigins?.some(o =>
        o.collection === 'liked' && chosen.some(t => t.id === o.trackId));
      const evidence = await read(needsLikes);
      const resolved = resolveAiDjConfirmedTracks({ ...proposal, tracks: chosen }, {
        allowLibrary: true, playlists: current, ...evidence(),
      });
      if (resolved.omitted || resolved.tracks.length !== indices.length ||
          !resolved.tracks.every((t, i) => isTrack(t) && sameRecording(t, chosen[i]))) throw Error('changed_source');
      const tracks = [...target.tracks, ...resolved.tracks];
      candidate = { ...target, updatedAt: stamp, tracks, trackIds: tracks.map(t => t.id) };
    } else {
      // Compare the complete post-image above. Undo removes only our suffix;
      // never re-create a missing list or restore over a later edit.
      const { before, after, count } = intent.proof;
      if (!Number.isInteger(count) || count <= 0 || target.tracks.length !== before.tracks.length + count ||
          !sameDestination({ ...before, tracks: target.tracks, trackIds: target.trackIds, updatedAt: after.updatedAt }, target) ||
          JSON.stringify(target.tracks.slice(0, -count)) !== JSON.stringify(before.tracks)) throw Error('invalid_undo');
      candidate = { ...target, updatedAt: stamp, tracks: target.tracks.slice(0, -count), trackIds: target.trackIds.slice(0, -count) };
    }
    if (!permitted()) throw Error('expired_review');
    problem = 'destination';
    if (stillStored && !stillStored(current)) throw Error('changed_primary');
    problem = 'storage';
    const next = current.slice();
    next[current.indexOf(target)] = candidate;
    return next;
  }, rows => !!candidate && sameDestination(rows.find(p => p.id === expected.id), candidate));
  return status === 'applied' && candidate && intent.kind === 'add'
    ? { status, proof: { before: expected, after: candidate, count: intent.indices.length } }
    : { status, problem: status === 'not_applied' ? problem : undefined };
}
