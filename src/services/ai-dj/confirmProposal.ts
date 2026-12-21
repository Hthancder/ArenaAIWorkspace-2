// The model can build a preview. Only a person's tap acquires an action ticket.
// Track IDs and collection origins in this module never leave the device.
import type { Playlist, Track } from '../../types/music';
import {validIdentity} from '../local/moveIdentity';
import {editionKey} from './catalogueEvidence';

// Diversity ranking may collapse titles. A human-approved append must not:
// Studio in the queue is not the same recording as Live on the card. Keep
// a moved local file's GUID, and never coalesce records from two sources.
export function unqueuedDjEditions(queue:readonly Track[],reviewed:readonly Track[]):Track[] {
  const key=(track:Track)=>track.source==='local'&&validIdentity(track.localIdentity)
    ? 'file:'+track.localIdentity : editionKey(track);
  const seen=new Set(queue.map(key));
  return reviewed.filter(track=>{
    const id=key(track);
    if(seen.has(id))return false;
    seen.add(id);
    return true;
  });
}

export type AiDjConfirmAction = 'play' | 'queue' | 'save';
export interface AiDjLibraryOrigin {
  readonly trackId: string;
  readonly collection: 'liked' | 'playlist';
  readonly playlistId?: string;
}
export interface ReviewableAiDjProposal {
  readonly tracks: readonly Track[];
  readonly libraryTrackIds?: readonly string[];
  readonly libraryTrackOrigins?: readonly AiDjLibraryOrigin[];
}

/** Weak keys expire with the rendered proposal; retries are allowed only after a failed action. */
export function createAiDjConfirmationGate() {
  const state = new WeakMap<object, { pending?: AiDjConfirmAction; done: Set<AiDjConfirmAction> }>();
  return {
    status(proposal: object, mode: AiDjConfirmAction): 'ready' | 'busy' | 'done' {
      const item = state.get(proposal);
      return item?.done.has(mode) ? 'done' : item?.pending ? 'busy' : 'ready';
    },
    begin(proposal: object, mode: AiDjConfirmAction): ((applied: boolean) => void) | undefined {
      const item = state.get(proposal) ?? { done: new Set<AiDjConfirmAction>() };
      if (item.pending || item.done.has(mode)) return;
      item.pending = mode;
      state.set(proposal, item);
      let ended = false;
      return (applied: boolean) => {
        if (ended) return;
        ended = true;
        item.pending = undefined;
        if (applied) item.done.add(mode);
      };
    },
  };
}

/** Re-resolve private rows from the same trusted collection, not from a global ID union.
 * Changed titles/artists require a new preview, never a silent substitution. */
export function resolveAiDjConfirmedTracks(
  proposal: ReviewableAiDjProposal,
  current: {
    readonly allowLibrary: boolean;
    readonly likedTracks: readonly Track[];
    readonly playlists: readonly Pick<Playlist, 'id' | 'tracks'>[];
    readonly isBlocked: (track: Track) => boolean;
  }
): { tracks: Track[]; omitted: number } {
  const privateIds = new Set(proposal.libraryTrackIds ?? []);
  const origins = new Map<string, AiDjLibraryOrigin[]>();
  for (const origin of proposal.libraryTrackOrigins ?? []) {
    privateIds.add(origin.trackId);
    const list = origins.get(origin.trackId) ?? [];
    list.push(origin);
    origins.set(origin.trackId, list);
  }
  const resolved: Track[] = [];
  for (const preview of proposal.tracks) {
    let candidate: Track | undefined = preview;
    if (privateIds.has(preview.id)) {
      candidate = undefined;
      if (current.allowLibrary) {
        for (const origin of origins.get(preview.id) ?? []) {
          const source = origin.collection === 'liked' ? current.likedTracks
            : origin.collection === 'playlist' && origin.playlistId
              ? current.playlists.find((p) => p.id === origin.playlistId)?.tracks : undefined;
          candidate = source?.find((track) => track.id===preview.id && track.source===preview.source &&
            track.localIdentity===preview.localIdentity && track.title===preview.title && track.artist===preview.artist &&
            (!preview.album||preview.album===track.album)&&(!preview.albumId||preview.albumId===track.albumId)&&
            (!preview.isrc||preview.isrc===track.isrc)&&(!preview.artistId||preview.artistId===track.artistId)&&
            preview.durationSec===track.durationSec&&!!preview.durationEstimated===!!track.durationEstimated&&!!preview.isLive===!!track.isLive);
          if (candidate) break;
        }
      }
    }
    if (!candidate) continue;
    try { if (current.isBlocked(candidate)) continue; } catch { continue; }
    resolved.push(candidate);
  }
  return { tracks: resolved, omitted: proposal.tracks.length - resolved.length };
}
