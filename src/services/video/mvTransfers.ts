import type { Track } from '../../types/music';

export type MvSaveResult = 'saved' | 'exists' | 'none' | 'failed' | 'hls' | 'quality' | 'cancelled';

export interface MvTransfer {
  readonly track: Track;
  readonly quality: number;
  readonly phase: 'queued' | 'finding' | 'loading' | 'saving' | 'done' | 'failed' | 'cancelled';
  /** Only measured bytes. Zero total means no reliable denominator. */
  readonly received: number;
  readonly total: number;
  readonly result?: MvSaveResult;
}

export interface MvWrite {
  signal: AbortSignal;
  valid(): boolean;
  progress(received: number, total: number): void;
  saving(): void;
}

type Pending = {
  controller: AbortController;
  snapshot: MvTransfer;
  resolve: (result: MvSaveResult) => void;
  promise: Promise<MvSaveResult>;
  work: (request: MvWrite) => Promise<MvSaveResult>;
  valid: () => boolean;
};

/** One serial writer for both manual and batch saves. It belongs to the
 * process, not a screen or the currently audible song. No URL survives a job. */
export class MvTransfers {
  private pending = new Map<string, Pending>();
  private recent = new Map<string, MvTransfer>();
  private listeners = new Set<() => void>();
  private snapshot: readonly MvTransfer[] = [];
  private running = false;

  constructor(private changed: () => void) {}

  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  };
  list = () => this.snapshot;
  get = (id: string) => this.pending.get(id)?.snapshot ?? this.recent.get(id);
  has = (id: string) => this.pending.has(id);
  count = () => this.pending.size;

  private publish() {
    this.snapshot = [...Array.from(this.pending.values(), p => p.snapshot), ...this.recent.values()];
    this.listeners.forEach(listener => listener());
  }

  clear = (id: string) => {
    if (this.recent.delete(id)) this.publish();
  };

  start(track: Track, quality: number, valid: Pending['valid'], work: Pending['work']) {
    const match = this.pending.get(track.id);
    // A duplicate must observe the real result, never an optimistic "exists".
    if (match) return match.promise;
    let resolve!: Pending['resolve'];
    const promise = new Promise<MvSaveResult>(accept => { resolve = accept; });
    this.recent.delete(track.id);
    this.pending.set(track.id, {
      snapshot: { track, quality, phase: 'queued', received: 0, total: 0 },
      controller: new AbortController(), resolve, promise, work, valid,
    });
    this.publish();
    this.changed();
    void this.pump();
    return promise;
  }

  cancel = (id: string) => {
    const p = this.pending.get(id);
    if (!p || p.snapshot.phase === 'saving' || p.controller.signal.aborted) return false;
    p.controller.abort();
    if (p.snapshot.phase === 'queued') this.finish(p, 'cancelled');
    return true;
  };

  private finish(p: Pending, result: MvSaveResult) {
    const {track} = p.snapshot;
    this.pending.delete(track.id);
    const phase = result === 'saved' || result === 'exists' ? 'done' :
      result === 'cancelled' ? 'cancelled' : 'failed';
    this.recent.set(track.id, { ...p.snapshot, phase, result });
    if (this.recent.size > 50) this.recent.delete(this.recent.keys().next().value!);
    this.publish();
    this.changed();
    p.resolve(result);
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    while (this.pending.size) {
      const p = this.pending.values().next().value!;
      const signal = p.controller.signal;
      const valid = () => !signal.aborted && p.valid();
      let last = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let latest: MvTransfer | undefined;
      // Always publish the trailing chunk, even if the next one never arrives.
      const flush = () => {
        clearTimeout(timer);
        timer = undefined;
        if (latest && !signal.aborted) {
          p.snapshot = latest;
          latest = undefined;
          last = Date.now();
          this.publish();
        }
      };
      const write: MvWrite = {
        signal, valid,
        progress: (received, total) => {
          if (signal.aborted || this.pending.get(p.snapshot.track.id) !== p ||
              p.snapshot.phase === 'saving') return;
          const delay = 125 - (Date.now() - last);
          latest = { ...p.snapshot, phase: 'loading', received, total: total > 0 ? total : 0 };
          if (p.snapshot.phase !== 'loading' || delay <= 0 ||
              (received > 0 && p.snapshot.received === 0)) flush();
          else timer ??= setTimeout(flush, delay);
        },
        saving: () => {
          clearTimeout(timer);
          p.snapshot = latest ?? p.snapshot;
          latest = undefined;
          p.snapshot = { ...p.snapshot, phase: 'saving' };
          this.publish();
        },
      };
      p.snapshot = { ...p.snapshot, phase: 'finding' };
      this.publish();
      let result: MvSaveResult;
      try {
        result = valid() ? await p.work(write) : 'cancelled';
      } catch {
        result = 'failed';
      }
      clearTimeout(timer);
      p.snapshot = latest ?? p.snapshot;
      this.finish(p, signal.aborted ? 'cancelled' : result);
    }
    this.running = false;
  }
}
