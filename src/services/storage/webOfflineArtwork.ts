/** Persistent Cache Storage for optional offline cover art. Object URLs are rebuilt on launch. */
export const WEB_OFFLINE_ART_CACHE = 'holysic-offline-art-v1';
const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '_');
export const webOfflineArtworkKey = (trackId: string, copy?:string) => `/__holysic_offline_art__/${copy?'v2/'+copy:safeId(trackId)}`;

export async function restoreWebOfflineArtwork(
  trackId: string,
  caches: Pick<CacheStorage, 'open'>,
  createObjectURL: (blob: Blob) => string
): Promise<string | undefined> {
  try {
    const cache = await caches.open(WEB_OFFLINE_ART_CACHE);
    const response = await cache.match(webOfflineArtworkKey(trackId));
    if (!response?.ok) return undefined;
    const blob = await response.blob();
    if (!blob.size) return undefined;
    return createObjectURL(blob);
  } catch {
    return undefined;
  }
}
