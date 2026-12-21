import type { Track } from '../../types/music';
import { verifiedPrimaryArtist } from './queueGoal';

export const AI_DJ_CATALOGUE_WINDOW_MS = 30_000;
export const AI_DJ_CATALOG_SOURCES = ['itunes', 'jiosaavn', 'monochrome', 'innertube', 'zing'] as const;
export type AiDjCatalogSource = (typeof AI_DJ_CATALOG_SOURCES)[number];

export function enabledAiDjCatalogSources(
  modules: { itunes?: boolean; jiosaavn?: boolean; monochrome?: boolean; innertube?: boolean; zing?: boolean },
  platform: string
): readonly AiDjCatalogSource[] {
  const enabled: AiDjCatalogSource[] = modules.itunes===false?[]:['itunes'];
  if (modules.jiosaavn === true) enabled.push('jiosaavn');
  if (modules.monochrome === true) enabled.push('monochrome');
  if (modules.innertube === true) enabled.push('innertube');
  if (modules.zing === true && platform !== 'web') enabled.push('zing');
  return Object.freeze(enabled);
}

export interface AiDjCatalogMatch {
  readonly sourceId: AiDjCatalogSource;
  readonly query: string;
  readonly rank: number;
}

export interface AiDjCatalogCandidate {
  /** Canonical local catalogue record; never model-authored. */
  readonly track: Track;
  /** Local-only provenance retained for source labels and deterministic ranking. */
  readonly matches: readonly AiDjCatalogMatch[];
}

export interface AiDjSourceStatus {
  readonly sourceId: AiDjCatalogSource;
  readonly status: 'success' | 'empty' | 'failed' | 'partial' | 'timed_out' | 'cancelled';
  readonly resultCount: number;
  readonly latencyMs: number;
}

export interface AiDjCatalogSearchResult {
  readonly candidates: readonly AiDjCatalogCandidate[];
  readonly sources: readonly AiDjSourceStatus[];
  readonly cancelled: boolean;
  readonly timedOut: boolean;
}

/** A filtered shortlist is not proof that a failed catalogue had no matches. Never
 * dispatch a result from a cancelled search, even if another job finished earlier. */
export function aiDjCatalogueToolStatus(result:AiDjCatalogSearchResult|undefined,eligibleCount:number):'ok'|'partial'|'empty'|'unavailable'{
  if(result?.cancelled)throw Object.assign(new Error('Catalogue search cancelled'),{code:'cancelled'});
  const incomplete=!result||!result.sources.length||result.timedOut||
    result.sources.some(s=>s.status==='failed'||s.status==='partial'||s.status==='timed_out'||s.status==='cancelled');
  return incomplete?(eligibleCount>0?'partial':'unavailable'):(eligibleCount>0?'ok':'empty');
}

export interface AiDjCatalogSearchProgress {
  readonly sourceId: AiDjCatalogSource;
  readonly query: string;
  readonly status: 'searching' | AiDjSourceStatus['status'];
  readonly resultCount?: number;
  readonly latencyMs?: number;
}

export type AiDjCatalogSearchers = Partial<
  Record<AiDjCatalogSource, (query: string, signal: AbortSignal) => Promise<readonly Track[]>>
>;

export interface AiDjCatalogSearchOptions {
  readonly queries: readonly string[];
  /** Caller must derive this from current app settings/platform; unrecognized sources are rejected. */
  readonly allowedSources: readonly string[];
  readonly searchers: AiDjCatalogSearchers;
  readonly isBlocked?: (track: Track) => boolean;
  readonly signal?: AbortSignal;
  readonly maxConcurrency?: number;
  readonly timeoutMs?: number;
  readonly maxCandidates?: number;
  /** Chat must preserve the particular playable edition each search returned. Other callers keep their existing curation. */
  readonly exactEditions?: boolean;
  readonly onProgress?: (event: AiDjCatalogSearchProgress) => void;
  readonly now?: () => number;
}

interface JobResult {
  sourceId: AiDjCatalogSource;
  query: string;
  status: AiDjSourceStatus['status'];
  tracks: readonly Track[];
  latencyMs: number;
}

const cleanQuery = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const query = value.trim();
  return query.length > 0 && query.length <= 180 ? query : undefined;
};

const normalize = (value: string) =>
  value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const identityOf = (track: Track): string => {
  const title = normalize(track.title || '');
  const artist = normalize(track.artist || track.artists?.[0] || '');
  return title && artist ? `${title}|${artist}` : `id:${track.id}`;
};

/**
 * Bounded, source-isolated catalogue search for AI DJ. It never accepts source choices from an
 * intent/model: `allowedSources` is an app-owned capability snapshot supplied by the caller.
 */
export async function searchAiDjCatalog(options: AiDjCatalogSearchOptions): Promise<AiDjCatalogSearchResult> {
  const now = options.now ?? Date.now;
  const startedAt = now();
  const queries = [...new Set((options.queries || []).slice(0, 4).map(cleanQuery).filter((x): x is string => !!x))];
  const allowed = new Set(
    options.allowedSources.filter((source): source is AiDjCatalogSource =>
      (AI_DJ_CATALOG_SOURCES as readonly string[]).includes(source) &&
      typeof options.searchers[source as AiDjCatalogSource] === 'function'
    )
  );
  const sources = AI_DJ_CATALOG_SOURCES.filter((source) => allowed.has(source));
  const jobs = queries.flatMap((query) => sources.map((sourceId) => ({ query, sourceId }))).slice(0, 20);
  if (!jobs.length) {
    return Object.freeze({
      candidates: Object.freeze([]),
      sources: Object.freeze(sources.map((sourceId) => Object.freeze({ sourceId, status: 'empty' as const, resultCount: 0, latencyMs: 0 }))),
      cancelled: options.signal?.aborted === true,
      timedOut: false,
    });
  }
  const concurrency = Math.max(1, Math.min(3, Math.floor(options.maxConcurrency ?? 3)));
  const maxCandidates = Math.max(1, Math.min(80, Math.floor(options.maxCandidates ?? 80)));
  const timeoutMs = Math.max(1, Math.min(3_600_000, Math.floor(options.timeoutMs ?? AI_DJ_CATALOGUE_WINDOW_MS)));
  const controllers = jobs.map(() => new AbortController());
  const results: Array<JobResult | undefined> = new Array(jobs.length);
  let cursor = 0;
  let timedOut = false;
  let cancelled = options.signal?.aborted === true;
  const report = (event: AiDjCatalogSearchProgress) => {
    try { options.onProgress?.(Object.freeze(event)); } catch { /* UI progress observers never affect catalogue work. */ }
  };
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let removeAbortListener: () => void = () => {};

  const abortChildren = (status: 'timed_out' | 'cancelled') => {
    if (status === 'timed_out') timedOut = true;
    else cancelled = true;
    for (const controller of controllers) controller.abort();
  };
  const cancellation = new Promise<'cancelled' | 'timed_out'>((resolve) => {
    const onAbort = () => {
      abortChildren('cancelled');
      resolve('cancelled');
    };
    if (options.signal?.aborted) onAbort();
    else {
      options.signal?.addEventListener('abort', onAbort, { once: true });
      removeAbortListener = () => options.signal?.removeEventListener('abort', onAbort);
    }
    deadline = setTimeout(() => {
      abortChildren('timed_out');
      resolve('timed_out');
    }, timeoutMs);
  });

  const worker = async () => {
    while (!cancelled && !timedOut) {
      const index = cursor++;
      const job = jobs[index];
      if (!job) return;
      const began = now();
      report({ sourceId: job.sourceId, query: job.query, status: 'searching' });
      try {
        const search = options.searchers[job.sourceId];
        if (!search) throw new Error('searcher unavailable');
        const tracks = await search(job.query, controllers[index].signal);
        // Cancellation/deadline already published a terminal for an unfinished job.
        if(cancelled || timedOut || results[index])return;
        const latencyMs = Math.max(0, now() - began);
        results[index] = {
          ...job,
          status: tracks.length ? 'success' : 'empty',
          tracks: tracks.slice(0, 10),
          latencyMs,
        };
        report({ sourceId: job.sourceId, query: job.query, status: tracks.length ? 'success' : 'empty', resultCount: Math.min(10, tracks.length), latencyMs });
      } catch {
        if(cancelled || timedOut || results[index])return;
        const status = controllers[index].signal.aborted ? (timedOut ? 'timed_out' : 'cancelled') : 'failed';
        const latencyMs = Math.max(0, now() - began);
        results[index] = { ...job, status, tracks: [], latencyMs };
        report({ sourceId: job.sourceId, query: job.query, status, resultCount: 0, latencyMs });
      }
    }
  };

  const workers = Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker()));
  if (jobs.length) await Promise.race([workers, cancellation]);
  if (deadline) clearTimeout(deadline);
  removeAbortListener();

  for (let index = 0; index < jobs.length; index++) {
    if (!results[index]) {
      const job = jobs[index];
      const status = timedOut ? 'timed_out' : cancelled ? 'cancelled' : 'failed';
      const latencyMs = Math.max(0, now() - startedAt);
      results[index] = { ...job, status, tracks: [], latencyMs };
      report({ sourceId: job.sourceId, query: job.query, status, resultCount: 0, latencyMs });
    }
  }

  const perQuery = new Map(queries.map(query => [query, new Set<string>()]));
  const byIdentity = new Map<string, { track: Track; matches: AiDjCatalogMatch[] }>();
  for (const result of results as JobResult[]) {
    result.tracks.forEach((track, rank) => {
      if (!track || typeof track.id !== 'string' || !track.id.trim() || typeof track.title !== 'string' || !track.title.trim() || typeof track.artist !== 'string' || !track.artist.trim() || track.isLive) return;
      if (options.isBlocked) {
        try {
          if (options.isBlocked(track)) return;
        } catch {
          // Fail closed if the app's blacklist policy cannot be evaluated.
          return;
        }
      }
      let identity = options.exactEditions ? JSON.stringify([result.sourceId, track.id]) : identityOf(track);
      // Preserve canonical homonyms even when both the track and the display artist have the same name.
      const earlier=byIdentity.get(identity)?.track, artist=verifiedPrimaryArtist(track);
      const priorArtist=earlier && verifiedPrimaryArtist(earlier);
      if(!options.exactEditions && artist && priorArtist && artist!==priorArtist)identity+='|'+artist;
      if (options.exactEditions) perQuery.get(result.query)?.add(identity);
      const existing = byIdentity.get(identity);
      const match = Object.freeze({ sourceId: result.sourceId, query: result.query, rank: rank + 1 });
      if (existing) existing.matches.push(match);
      else byIdentity.set(identity, { track, matches: [match] });
    });
    if (!options.exactEditions && byIdentity.size >= maxCandidates) break;
  }

  // Chat has two independent limits (candidate count and serialized tool bytes).
  // Interleave phrases before either limit so a popular first title can't starve the rest.
  let ranked = [...byIdentity.values()];
  if (options.exactEditions && queries.length > 1) {
    const lanes = [...perQuery.values()].map(keys => [...keys]);
    const ordered = new Set<string>();
    for (let rank = 0; rank < Math.max(...lanes.map(lane => lane.length)); rank++) {
      for (const lane of lanes) if (lane[rank]) ordered.add(lane[rank]);
      if (ordered.size >= maxCandidates) break;
    }
    ranked = [...ordered].map(key => byIdentity.get(key)!);
  }
  const candidates = ranked.slice(0, maxCandidates).map(({ track, matches }) =>
    Object.freeze({ track, matches: Object.freeze(matches) })
  );
  const sourceStatuses = sources.map((sourceId) => {
    const own = (results as JobResult[]).filter((result) => result.sourceId === sourceId);
    const hasUsableOutcome = own.some((r) => r.status === 'success' || r.status === 'empty');
    const hasFailure = own.some((r) => r.status === 'failed' || r.status === 'timed_out' || r.status === 'cancelled');
    const sourceStatus: AiDjSourceStatus['status'] = hasUsableOutcome && hasFailure
      ? 'partial'
      : own.some((r) => r.status === 'success')
        ? 'success'
        : own.some((r) => r.status === 'failed')
          ? 'failed'
          : own.some((r) => r.status === 'timed_out')
            ? 'timed_out'
            : own.some((r) => r.status === 'cancelled')
              ? 'cancelled'
              : 'empty';
    return Object.freeze({
      sourceId,
      status: sourceStatus,
      resultCount: own.reduce((sum, item) => sum + item.tracks.length, 0),
      latencyMs: own.reduce((max, item) => Math.max(max, item.latencyMs), 0),
    });
  });

  return Object.freeze({
    candidates: Object.freeze(candidates),
    sources: Object.freeze(sourceStatuses),
    cancelled,
    timedOut,
  });
}
