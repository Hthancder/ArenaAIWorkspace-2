import type { ModuleId } from '../../constants/preferences';
import type { AlbumSummary, Track } from '../../types/music';

/** The source picker and the ordinary search broker must agree on which
 * catalogues can run here. This is availability, not the default fan-out. */
export function searchSourceAccess(m: Record<ModuleId, boolean>, platform: string) {
  const native = platform !== 'web';
  return {
    itunes: m.itunes,
    jiosaavn: m.jiosaavn,
    monochrome: m.monochrome,
    innertube: m.innertube,
    zing: native && m.zing,
    audius: true,
    radio: true,
    soundcloud: native && m.soundcloud,
    bandcamp: native && m.bandcamp,
    deezer: native,
    video: m.innertube,
  };
}

export type SearchReport = {
  tracks: Track[]; albums: AlbumSummary[];
  status: 'ok' | 'partial' | 'unavailable' | 'skipped';
  sources: Record<string, 'succeeded' | 'failed' | 'skipped'>;
};
export type SearchLane = { id: string; enabled: boolean; run(signal: AbortSignal): Promise<Partial<Pick<SearchReport, 'tracks' | 'albums'>>> };
export function checkSearch(signal?: AbortSignal) {
  if (signal?.aborted) throw Object.assign(new Error('Search cancelled'), { name: 'AbortError' });
}

/** Bound the caller even when a native transport cannot cancel an already-issued request. */
export async function withSearchDeadline<T>(run: (s: AbortSignal) => Promise<T>, signal: AbortSignal | undefined, timeout: number): Promise<T> {
  checkSearch(signal);
  const controller = new AbortController();
  let end!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    end = () => {
      controller.abort();
      reject(new Error('Source unavailable'));
    };
  });
  signal?.addEventListener('abort', end);
  const timer = setTimeout(end, timeout);
  try {
    return await Promise.race([run(controller.signal), cancelled]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', end);
  }
}

/** Each lane independently settles; discovery order is deterministic. */
export async function collectSearch(lanes: SearchLane[], signal?: AbortSignal, timeout = 6500): Promise<SearchReport> {
  checkSearch(signal);
  const rows = await Promise.all(lanes.map(async lane => {
    if (!lane.enabled) return { id: lane.id, state: 'skipped' as const };
    try {
      const result = await withSearchDeadline(lane.run, signal, timeout);
      // One malformed adapter result must not break merging or rendering of healthy lanes.
      const validIdentity = (item: {id: string; title: string; artist: string}) =>
        !!item && typeof item.id === 'string' && typeof item.title === 'string' && typeof item.artist === 'string';
      if (result.tracks?.some(row => !validIdentity(row)) || result.albums?.some(row => !validIdentity(row))) {
        throw new Error('Invalid catalogue row');
      }
      return { id: lane.id, state: 'succeeded' as const, result };
    } catch {
      return { id: lane.id, state: 'failed' as const };
    }
  }));
  checkSearch(signal);
  const success = rows.some(r => r.state === 'succeeded'), failure = rows.some(r => r.state === 'failed');
  return {
    sources: Object.fromEntries(rows.map(r => [r.id, r.state])),
    status: success ? (failure ? 'partial' : 'ok') : failure ? 'unavailable' : 'skipped',
    tracks: rows.flatMap(r => r.result?.tracks || []), albums: rows.flatMap(r => r.result?.albums || []),
  };
}
