import type { DownloadedTrackMeta } from '../../types/music';

const bytes = (n?: number) => n && n > 0 && Number.isFinite(n) ? n : 0;

/** Audio and artwork are independent copies. Never charge an absent/stale image. */
export const coverBytes = (d: DownloadedTrackMeta) => d.artworkLocalUri ? bytes(d.artworkBytes) : 0;
export const downloadBytes = (d?: DownloadedTrackMeta) => d ? bytes(d.sizeBytes) + coverBytes(d) : 0;

export const COVER_BATCH = 12;

/** An absent source URL can still be served by embedded artwork. Rotate failed
 * tracks to the back, so a permanently missing first batch cannot block the rest. */
export function missingCoverBatch(
  candidates: readonly DownloadedTrackMeta[],
  attempts: ReadonlyMap<string, number>
): DownloadedTrackMeta[] {
  const missing = candidates.filter(d => !d.artworkLocalUri);
  if (attempts.size) missing.sort((a, b) =>
    (attempts.get(a.track.id) ?? 0) - (attempts.get(b.track.id) ?? 0)
  );
  return missing.slice(0, COVER_BATCH);
}
