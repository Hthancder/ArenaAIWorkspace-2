import type { Playlist, Track } from '../../types/music';
import { detachChart } from '../discovery/chartPlaylist';
import type { createPlaylistOwner } from '../storage/playlistMutations';
import { isTrack } from '../storage/sanitize';
import { uniqueAdditions } from './playlistEditIntent';

// Capture what the listener actually tapped, not a name, list index, or full playlist snapshot.
// A normal rename/append can merge; a replacement or newly followed chart needs a fresh choice.
export const existingPlaylistTarget = (pl: Playlist) => ({
  kind: 'existing' as const, id: pl.id, createdAt: pl.createdAt,
  chart: pl.chartSource ? JSON.stringify([pl.chartSource.cc, pl.chartSource.genre]) : '',
});

export function newPlaylistTarget(name: string) {
  const createdAt = Date.now();
  const nonce = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return { kind: 'new' as const, name: name.trim(), id: `pl-${createdAt}-${nonce}`, createdAt };
}

export type PlaylistAddTarget = ReturnType<typeof existingPlaylistTarget> | ReturnType<typeof newPlaylistTarget>;
export type PlaylistAddResult =
  | { kind: 'added'; playlist: Playlist; count: number; detached: boolean }
  | { kind: 'duplicate'; playlist: Playlist }
  | { kind: 'missing' | 'changed' | 'failed' | 'unknown' };

const tints = ['#6366F1', '#EC4899', '#10B981', '#F59E0B', '#3B82F6', '#8B5CF6'];

/** Single and multi-select go through the same locked read/append. Never commit an empty
 * intermediate playlist. Reuse a new target across retries to resolve a lost acknowledgement. */
export async function applyPlaylistAdd(
  owner: Pick<ReturnType<typeof createPlaylistOwner>, 'mutateObserved'>,
  target: PlaylistAddTarget,
  // Only Library's explicit Create command can ask for an empty playlist (null).
  // An empty selection [] in an Add flow is never an instruction to create one.
  selection: Track | readonly Track[] | null,
  metadata?: Pick<Playlist, 'creator' | 'description' | 'coverUrl'>,
): Promise<PlaylistAddResult> {
  const tracks: readonly Track[] = selection === null ? [] : Array.isArray(selection) ? selection : [selection as Track];
  if ((selection === null ? target.kind !== 'new' : !tracks.length) ||
    !tracks.every(isTrack) || (target.kind === 'new' && !target.name)) return { kind: 'failed' };
  let outcome: PlaylistAddResult = { kind: 'failed' };
  let candidate: Playlist | undefined;
  const status = await owner.mutateObserved(async current => {
    const index = current.findIndex(p => p.id === target.id);
    const old = current[index];
    if (old && (old.createdAt !== target.createdAt || old.isSystem || !Array.isArray(old.tracks) ||
      !old.tracks.every(isTrack) || typeof old.name !== 'string')) {
      outcome = { kind: 'changed' };
      return current;
    }
    if (target.kind === 'existing') {
      if (!old) {
        outcome = { kind: 'missing' };
        return current;
      }
      if (target.chart !== existingPlaylistTarget(old).chart) {
        outcome = { kind: 'changed' };
        return current;
      }
    }
    // The primary can predate trackIds repair. Membership is the actual recording IDs, never
    // the display title or album. Preserve all existing occurrences and their current order.
    const extra = uniqueAdditions(old ? old.tracks.map(t => t.id) : [], tracks);
    if (!extra.length && old) {
      outcome = target.kind === 'new' && (target.name !== old.name ||
        (selection === null && (metadata?.description !== old.description || metadata?.creator !== old.creator)))
        ? { kind: 'changed' } : { kind: 'duplicate', playlist: old };
      return current;
    }
    if (target.kind === 'new' && old) {
      outcome = { kind: 'changed' }; // don't append to a previous attempt someone has edited
      return current;
    }
    const combined = old ? [...old.tracks, ...extra] : extra;
    const base = target.kind === 'new' ? {
      ...metadata, id: target.id, createdAt: target.createdAt, name: target.name, coverTint: tints[current.length % tints.length],
    } : detachChart(old);
    candidate = {
      ...base, tracks: combined, trackIds: combined.map(t => t.id),
      coverUrl: (old ? old.coverUrl : metadata?.coverUrl) || combined[0]?.artworkUrl, updatedAt: Math.max(Date.now(), old?.updatedAt ?? 0),
    };
    // Remove only the generated chart caption, never a listener's custom description.
    if (old?.chartSource && /^(Tự cập nhật theo bảng xếp hạng ·|Follows the chart · updated) \d{2}\/\d{2}$/.test(old.description ?? '')) {
      delete candidate.description;
    }
    outcome = { kind: 'added', playlist: candidate, count: extra.length, detached: !!old?.chartSource };
    const next = current.slice();
    if (old) next[index] = candidate;
    else next.unshift(candidate);
    return next;
  }, rows => !!candidate && JSON.stringify(rows.find(p => p.id === target.id)) === JSON.stringify(candidate));
  if (status === 'unknown') return { kind: 'unknown' };
  if (candidate && status !== 'applied') return { kind: 'failed' };
  return outcome;
}

export function playlistAddMessage(result: PlaylistAddResult, vi: boolean): string {
  switch (result.kind) {
    case 'missing': return vi ? 'Không thể thêm: playlist đã bị xoá.' : 'Couldn’t add: playlist was deleted.';
    case 'changed': return vi ? 'Không thể thêm: playlist đã đổi. Chọn lại nhé.' : 'Couldn’t add: playlist changed. Choose again.';
    case 'failed': return vi ? 'Không thể lưu vào playlist. Hãy thử lại.' : 'Couldn’t save to the playlist. Try again.';
    case 'unknown': return vi ? 'Không thể xác nhận đã lưu. Hãy kiểm tra Thư viện.' : 'Couldn’t confirm the save. Check your library.';
    case 'duplicate': return vi ? `Đã có trong “${result.playlist.name}”` : `Already in “${result.playlist.name}”`;
    case 'added': {
      const count = result.count === 1 ? '' : vi ? ` ${result.count} bài` : ` ${result.count} songs`;
      const msg = vi ? `Đã thêm${count} vào “${result.playlist.name}”` : `Added${count} to “${result.playlist.name}”`;
      return result.detached ? msg + (vi ? ' · Đã dừng tự cập nhật' : ' · No longer following chart') : msg;
    }
  }
}
