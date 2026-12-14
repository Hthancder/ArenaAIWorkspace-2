/** Stable Cache Storage key for a web audio download. Object URLs are session-scoped, so never
 * use the persisted metadata's `blob:` URI as the source after a page reload. */
export const WEB_OFFLINE_AUDIO_CACHE = 'holysic-offline-audio-v1';

const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '_');

export const webOfflineAudioKey = (trackId: string, copy?:string) =>
  `/__holysic_offline__/${copy?'v2/'+copy:safeId(trackId)}`;

/** Make a fresh, playable object URL from the persistent cache entry for this track. */
export async function restoreWebOfflineAudio(
  trackId: string,
  caches: Pick<CacheStorage, 'open'>,
  createObjectURL: (blob: Blob) => string
): Promise<{ localUri: string; sizeBytes: number } | null> {
  try {
    const cache = await caches.open(WEB_OFFLINE_AUDIO_CACHE);
    const response = await cache.match(webOfflineAudioKey(trackId));
    if (!response || !response.ok) return null;
    const blob = await response.blob();
    if (!blob.size) return null;
    return { localUri: createObjectURL(blob), sizeBytes: blob.size };
  } catch {
    return null;
  }
}
