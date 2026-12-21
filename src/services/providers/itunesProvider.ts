// Apple / iTunes Catalog & High-Quality AAC Stream Provider
// Works 100% natively on iOS AND with open CORS (*) in every browser!

import { albumPosition } from '../home/savedAlbum';
import { AlbumSummary, ArtistSummary, Track } from '../../types/music';

function upgradeArtwork(url?: string, size = 600): string {
  if (!url) return '';
  return url.replace(/\/\d+x\d+bb\.(jpg|png)/i, `/${size}x${size}bb.$1`);
}

async function fetchWithTimeout(url: string, timeoutMs = 5500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function mapItunesTrack(item: any): Track | null {
  if (!item || (!item.trackId && !item.collectionId)) return null;
  const title = item.trackName || item.collectionName;
  const artist = item.artistName || 'Unknown Artist';
  if (!title) return null;

  const fullDurationSec = item.trackTimeMillis
    ? Math.max(15, Math.round(item.trackTimeMillis / 1000))
    : 180;
  const explicitness = item.trackExplicitness === 'explicit'
    ? true
    : ['notExplicit', 'cleaned-explicit', 'cleaned-explicit-content'].includes(item.trackExplicitness)
      ? false
      : undefined;

  return {
    id: `itunes-${item.trackId || item.collectionId}`,
    title,
    artist,
    artists: [artist],
    album: item.collectionName || undefined,
    albumId: item.collectionId ? String(item.collectionId) : undefined,
    albumPosition: albumPosition(item),
    artistId: item.artistId ? String(item.artistId) : undefined,
    artworkUrl: upgradeArtwork(item.artworkUrl100 || item.artworkUrl60, 600),
    durationSec: fullDurationSec,
    ...(!item.trackTimeMillis ? { durationEstimated: true } : {}),
    ...(explicitness === undefined ? {} : { explicit: explicitness }),
    streamUrl: item.previewUrl || undefined,
    source: 'itunes',
    qualityBadge: 'AAC 256 kbps',
    genre: item.primaryGenreName || undefined,
    releaseYear: item.releaseDate ? new Date(item.releaseDate).getFullYear() : undefined,
  };
}

/** Opt-in for the single GET adapter. Mirror-based providers already have
 * their own fallback. This never replays an agent turn, tool dispatch or POST. */
export interface CatalogueReadRecovery {
  authorize: () => Promise<boolean>;
  onRetry: () => void;
}
async function readTracks(url:string, signal:AbortSignal, recovery?:CatalogueReadRecovery):Promise<Response> {
  const first = await fetch(url, { signal });
  // Unknown transport failures, bad content, empty lists, rate limits and
  // explicit server backoff all fall through to the normal result handling.
  if (!recovery || ![502, 503, 504].includes(first.status) ||
      first.headers?.has?.('Retry-After') !== false || signal.aborted) return first;
  // Stay inside the original source job and its deadline, including the wait.
  await new Promise<void>(resolve => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, 400);
    signal.addEventListener('abort', finish, { once: true });
  });
  if (signal.aborted || !await recovery.authorize() || signal.aborted) return first;
  recovery.onRetry();
  return fetch(url, { signal });
}

export async function searchItunesTracks(
  query: string,
  limit = 24,
  country: 'VN' | 'US' = 'VN',
  signal?: AbortSignal,
  recovery?: CatalogueReadRecovery
): Promise<Track[]> {
  if (!query.trim()) return [];
  try {
    const encoded = encodeURIComponent(query.trim());
    const url = `https://itunes.apple.com/search?term=${encoded}&media=music&entity=song&limit=${limit}&country=${country}`;
    const res = signal ? await readTracks(url, signal, recovery) : await fetchWithTimeout(url);
    if (!res.ok) throw new Error('HTTP '+res.status);
    const data = await res.json();
    if (!Array.isArray(data?.results)) throw new Error('Invalid catalogue response');
    const list: Track[] = [];
    for (const raw of data?.results || []) {
      const mapped = mapItunesTrack(raw);
      if (mapped) list.push(mapped);
    }
    return list;
  } catch (error) {
    if (signal) throw error;
    return [];
  }
}

export async function searchItunesAlbums(
  query: string,
  limit = 10,
  country: 'VN' | 'US' = 'VN',
  signal?: AbortSignal
): Promise<AlbumSummary[]> {
  if (!query.trim()) return [];
  try {
    const encoded = encodeURIComponent(query.trim());
    const url = `https://itunes.apple.com/search?term=${encoded}&media=music&entity=album&limit=${limit}&country=${country}`;
    const res = signal ? await fetch(url, {signal}) : await fetchWithTimeout(url);
    if (!res.ok) throw new Error('HTTP '+res.status);
    const data = await res.json();
    if (!Array.isArray(data?.results)) throw new Error('Invalid catalogue response');
    return (data?.results || [])
      .filter((r: any) => r.collectionId && r.collectionName)
      .map((r: any): AlbumSummary => ({
        id: String(r.collectionId),
        title: r.collectionName,
        artist: r.artistName || 'Unknown Artist',
        artworkUrl: upgradeArtwork(r.artworkUrl100, 600),
        year: r.releaseDate ? new Date(r.releaseDate).getFullYear() : undefined,
        trackCount: r.trackCount,
        genre: r.primaryGenreName,
      }));
  } catch (error) {
    if (signal) throw error;
    return [];
  }
}

export async function fetchAlbumDetails(collectionId: string): Promise<AlbumSummary | null> {
  try {
    const cleanId = collectionId.replace(/^itunes-album-/, '');
    const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(cleanId)}&entity=song&country=VN`;
    const res = await fetchWithTimeout(url);
    if (!res.ok) return null;
    const data = await res.json();
    const results: any[] = data?.results || [];
    const col = results.find((r) => r.wrapperType === 'collection');
    const songs = results
      .filter((r) => r.wrapperType === 'track')
      .map(mapItunesTrack)
      .filter((t): t is Track => Boolean(t));

    if (!col && songs.length === 0) return null;
    return {
      id: cleanId,
      title: col?.collectionName || songs[0]?.album || 'Album',
      artist: col?.artistName || songs[0]?.artist || 'Unknown Artist',
      artworkUrl: upgradeArtwork(col?.artworkUrl100 || songs[0]?.artworkUrl, 600),
      year: col?.releaseDate ? new Date(col.releaseDate).getFullYear() : undefined,
      trackCount: col?.trackCount || songs.length,
      genre: col?.primaryGenreName,
      tracks: songs,
    };
  } catch {
    return null;
  }
}

export async function fetchArtistDetails(artistNameOrId: string): Promise<ArtistSummary | null> {
  try {
    const isNumeric = /^\d+$/.test(artistNameOrId);
    if (isNumeric) {
      const url = `https://itunes.apple.com/lookup?id=${artistNameOrId}&entity=song&limit=20&country=VN`;
      const res = await fetchWithTimeout(url);
      if (res.ok) {
        const data = await res.json();
        const results: any[] = data?.results || [];
        const artistRow = results.find((r) => r.wrapperType === 'artist');
        const tracks = results
          .filter((r) => r.wrapperType === 'track')
          .map(mapItunesTrack)
          .filter((t): t is Track => Boolean(t));
        if (artistRow || tracks.length > 0) {
          return {
            id: artistNameOrId,
            name: artistRow?.artistName || tracks[0]?.artist || 'Artist',
            artworkUrl: tracks[0]?.artworkUrl || '',
            genre: artistRow?.primaryGenreName || tracks[0]?.genre,
            topTracks: tracks,
          };
        }
      }
      // A numeric artist key must never fall through to an unrelated text search.
      return null;
    }
    const tracks = await searchItunesTracks(artistNameOrId, 18, 'VN');
    const albums = await searchItunesAlbums(artistNameOrId, 8, 'VN');
    if (tracks.length === 0) return null;
    return {
      id: tracks[0].artistId || artistNameOrId,
      name: tracks[0].artist,
      artworkUrl: tracks[0].artworkUrl,
      genre: tracks[0].genre,
      topTracks: tracks,
      albums,
    };
  } catch {
    return null;
  }
}
