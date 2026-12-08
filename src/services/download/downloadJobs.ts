// Live state of the downloads in flight, outside React context: progress ticks many times a
// second and only the download island + the rows of the songs being saved listen to it.
//
//   start → finding (looking for the best downloadable source) → downloading (bytes) → done / failed
//
// A finished job lingers a moment (so the island can say "Đã tải xong") and is then dropped.

import { useSyncExternalStore } from 'react';
import { Track } from '../../types/music';

export type JobPhase = 'finding' | 'downloading' | 'saving' | 'done' | 'failed';

export interface DownloadJob {
  id: string;
  title: string;
  artist: string;
  artworkUrl?: string;
  phase: JobPhase;
  /** bytes written / expected (expected 0 = unknown yet) */
  received: number;
  total: number;
  startedAt: number;
  endedAt?: number;
  quality?: string;
}

export interface DownloadSummary {
  /** jobs still running */
  active: number;
  /** everything started in this burst (running + finished ones still shown) */
  total: number;
  done: number;
  failed: number;
  /** 0..1 over the burst; a running job without a known size counts as its phase */
  fraction: number;
  /** the job to show in the island (newest running, else the newest finished) */
  lead: DownloadJob | null;
  /** bumps whenever a new job starts (the island expands again) */
  startSeq: number;
  /** bumps whenever the burst ends (all finished) */
  endSeq: number;
}

const LINGER_MS = 6000;
const jobs = new Map<string, DownloadJob>();
const subs = new Set<() => void>();
let startSeq = 0;
let endSeq = 0;
let summary: DownloadSummary = {
  active: 0,
  total: 0,
  done: 0,
  failed: 0,
  fraction: 0,
  lead: null,
  startSeq: 0,
  endSeq: 0,
};
let raf: ReturnType<typeof setTimeout> | null = null;

export function jobFraction(j: DownloadJob): number {
  if (j.phase === 'done' || j.phase === 'failed') return 1;
  if (j.phase === 'saving') return 0.98;
  if (j.phase === 'finding') return 0.03;
  return j.total > 0 ? Math.min(0.97, 0.05 + (j.received / j.total) * 0.92) : 0.08;
}

function recompute() {
  const list = [...jobs.values()];
  const running = list.filter((j) => j.phase !== 'done' && j.phase !== 'failed');
  const lead =
    running.sort((a, b) => b.startedAt - a.startedAt)[0] ||
    list.sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0))[0] ||
    null;
  summary = {
    active: running.length,
    total: list.length,
    done: list.filter((j) => j.phase === 'done').length,
    failed: list.filter((j) => j.phase === 'failed').length,
    fraction: list.length ? list.reduce((n, j) => n + jobFraction(j), 0) / list.length : 0,
    lead,
    startSeq,
    endSeq,
  };
}

/** progress can tick very often: listeners hear about it at most ~8 times a second */
function emit(now = false) {
  if (now) {
    if (raf) clearTimeout(raf);
    raf = null;
    recompute();
    subs.forEach((f) => f());
    return;
  }
  if (raf) return;
  raf = setTimeout(() => {
    raf = null;
    recompute();
    subs.forEach((f) => f());
  }, 120);
}

function finish(id: string, phase: 'done' | 'failed') {
  const j = jobs.get(id);
  if (!j) return;
  jobs.set(id, { ...j, phase, endedAt: Date.now() });
  if (![...jobs.values()].some((x) => x.phase !== 'done' && x.phase !== 'failed')) endSeq++;
  emit(true);
  setTimeout(() => {
    const cur = jobs.get(id);
    // only drop it once the whole burst is over (the counter "3/5" stays right meanwhile)
    if (cur && cur.endedAt && Date.now() - cur.endedAt >= LINGER_MS - 50) {
      if (![...jobs.values()].some((x) => x.phase !== 'done' && x.phase !== 'failed')) {
        for (const [k, x] of jobs)
          if (x.endedAt && Date.now() - x.endedAt >= LINGER_MS - 50) jobs.delete(k);
        emit(true);
      }
    }
  }, LINGER_MS);
}

export const DownloadJobs = {
  start(track: Track) {
    // a new burst starts clean when nothing is running
    if (![...jobs.values()].some((x) => x.phase !== 'done' && x.phase !== 'failed')) jobs.clear();
    jobs.set(track.id, {
      id: track.id,
      title: track.title,
      artist: track.artist,
      artworkUrl: track.artworkUrl,
      phase: 'finding',
      received: 0,
      total: 0,
      startedAt: Date.now(),
    });
    startSeq++;
    emit(true);
  },
  downloading(id: string, quality?: string) {
    const j = jobs.get(id);
    if (j) jobs.set(id, { ...j, phase: 'downloading', quality });
    emit(true);
  },
  progress(id: string, received: number, total: number) {
    const j = jobs.get(id);
    if (!j || j.phase === 'done' || j.phase === 'failed') return;
    jobs.set(id, { ...j, phase: 'downloading', received, total: total > 0 ? total : j.total });
    emit();
  },
  saving(id: string) {
    const j = jobs.get(id);
    if (j) jobs.set(id, { ...j, phase: 'saving' });
    emit(true);
  },
  done: (id: string) => finish(id, 'done'),
  failed: (id: string) => finish(id, 'failed'),
  get: (id: string) => jobs.get(id),
  list: () => [...jobs.values()].sort((a, b) => b.startedAt - a.startedAt),
  summary: () => summary,
  subscribe(f: () => void) {
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  },
};

export function useDownloadSummary(): DownloadSummary {
  return useSyncExternalStore(DownloadJobs.subscribe, DownloadJobs.summary, DownloadJobs.summary);
}

/** one song's job (undefined when it isn't being downloaded) */
export function useDownloadJob(id: string): DownloadJob | undefined {
  const get = () => jobs.get(id);
  return useSyncExternalStore(DownloadJobs.subscribe, get, get);
}

// web dev builds only: lets the UI tests drive the island without a real download
declare const __DEV__: boolean;
if (typeof __DEV__ !== 'undefined' && __DEV__ && typeof window !== 'undefined')
  (globalThis as any).__DownloadJobs = DownloadJobs;
