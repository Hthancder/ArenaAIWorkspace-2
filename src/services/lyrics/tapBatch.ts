// Word tapping, in two halves.
//
//  1. While the song plays a tap only writes a checkpoint — which word, which moment — into a
//     list, and moves a tiny live store on (the pad, two chips and a tick on the strip follow it).
//     Nothing is parsed, rebuilt or re-rendered: a tap costs microseconds, so the finger can go
//     as fast as the words do (a rap verse) and the next tap is never held back.
//  2. When the tapping pauses (the hand rests, the song stops, another control is touched) the
//     whole run is written at once: `applyTaps` replays the checkpoints in order with the same
//     rules a live tap had, each line rebuilt a single time, the text joined once — and the
//     editor sees one change (one undo step for the run).
//
// Pure (no React Native): the replay is the same function the app runs, and can be tested alone.

import {
  type LrcWordEdit,
  editWords,
  lineEndOf,
  lrcRows,
  parseLrcLine,
  setLineWords,
  setLrcTime,
} from './lrcEdit';

/** one checkpoint */
export type TapEvent =
  /** word `i` of `line` starts at `t` (word 0 starts a fresh pass over the line) */
  | { k: 'word'; line: number; i: number; t: number }
  /** the finger stayed on word `i` until `t`: a long note — that word ends there */
  | { k: 'hold'; line: number; i: number; t: number; start?:number };

const r2 = (s: number) => Math.round(s * 100) / 100;

interface LineWork {
  ws: LrcWordEdit[];
  /** the line's own time as the run left it (null = untimed) */
  time: number | null;
  timeSet: boolean;
  /** words only guessed after the last tap (not tapped yet in this pass) */
  est: Set<number>;
  /** the guessed set as each word was tapped (a hold on it reads its own) */
  estAt: Map<number, Set<number>>;
}

export interface TapBatchResult {
  text: string;
  /** per line: the words still only guessed (shown faint) */
  estimated: Map<number, Set<number>>;
  /** the lines written */
  lines: number[];
}

/** write a run of checkpoints into the text (in the order they happened) */
export function applyTaps(text: string, events: TapEvent[], durationSec: number): TapBatchResult {
  const lines = text.split('\n');
  const work = new Map<number, LineWork>();
  const get = (line: number): LineWork | null => {
    let w = work.get(line);
    if (w) return w;
    const raw = lines[line];
    if (raw === undefined) return null;
    const p = parseLrcLine(raw);
    w = {
      ws: editWords(p),
      time: p.time,
      timeSet: false,
      est: new Set(),
      estAt: new Map(),
    };
    work.set(line, w);
    return w;
  };

  for (const ev of events) {
    const L = get(ev.line);
    if (!L || ev.i < 0 || ev.i >= L.ws.length) continue;
    const ws = L.ws;
    const wn = ws.length;
    const i = ev.i;
    if (ev.k === 'word') {
      const t = r2(Math.max(0, ev.t));
      // the first word starts a fresh pass over the line (and gives the line its time)
      if (i === 0) {
        for (let k = 1; k < wn; k++) ws[k] = { ...ws[k], start: null, end: null };
        L.time = t;
        L.timeSet = true;
      }
      ws[i] = { ...ws[i], start: t, end: null };
      const prev = ws[i - 1];
      if (prev && prev.end !== null && prev.end > t) ws[i - 1] = { ...prev, end: null };
      // later words already at (or before) this moment were from an older pass
      for (let k = i + 1; k < wn; k++) {
        const st = ws[k].start;
        if (st !== null && st <= t + 0.04) ws[k] = { ...ws[k], start: null, end: null };
      }
      const est = new Set<number>(i === 0 ? [] : [...L.est].filter((k) => k > i));
      for (let k = i + 1; k < wn; k++) if (ws[k].start === null) est.add(k);
      L.est = est;
      L.estAt.set(i, est);
      // an untimed line takes its time from its first tapped word
      if (L.time === null) {
        L.time = t;
        L.timeSet = true;
      }
    } else {
      // held on a long note: the word ends where the finger lifted
      const w = ws[i];
      const t = r2(ev.t);
      if(!w||w.start===null||t<=w.start+.1||
        ev.start!==undefined&&Math.abs(ev.start-w.start)>.006)continue;
      const est = L.estAt.get(i) ?? L.est;
      const next = ws[i + 1]?.start;
      ws[i] = { ...w, end: next != null && !est.has(i + 1) ? Math.min(t, next) : t };
      // words after it that were only guessed move out of the way
      for (let k = i + 1; k < wn; k++) {
        const st = ws[k].start;
        if (est.has(k) && st !== null && st < t) ws[k] = { ...ws[k], start: null };
      }
    }
  }

  // 1. the lines' own times (word tags move along — they are rewritten just below anyway)
  for (const [line, L] of work) {
    if (L.timeSet && L.time !== null) lines[line] = setLrcTime(lines[line], 0, L.time);
  }
  // 2. the words, each line once — its end comes from the next line's (new) time
  const rows = lrcRows(lines.join('\n'));
  const rowOf = new Map<number, number>();
  rows.forEach((r, k) => rowOf.set(r.line, k));
  const estimated = new Map<number, Set<number>>();
  for (const [line, L] of work) {
    const ri = rowOf.get(line);
    if (ri === undefined || L.time === null) continue;
    lines[line] = setLineWords(lines[line], 0, L.ws, lineEndOf(rows, ri, durationSec));
    estimated.set(line, L.est);
  }
  return { text: lines.join('\n'), estimated, lines: [...work.keys()] };
}

// ── the live store: what the pad / chips / strip show while the checkpoints wait ──

export interface TapLive {
  /** the text line being tapped (−1 = none) */
  line: number;
  /** the row of that line */
  row: number;
  /** the word the next tap stamps (= words.length when the line is done) */
  next: number;
  /** the line's words */
  words: string[];
  /** times tapped in this pass and not written yet (null = not tapped in this pass) */
  times: (number | null)[];
  /** the pass started from the first word: the words not tapped yet lose their old times */
  fresh: boolean;
  /** checkpoints waiting to be written */
  pending: number;
  /** the last row of the song */
  last: boolean;
}

export interface TapLiveStore {
  get: () => TapLive;
  set: (patch: Partial<TapLive>) => void;
  subscribe: (fn: () => void) => () => void;
}

export function createTapLive(schedule?: (paint: () => void) => void): TapLiveStore {
  let state: TapLive = {
    line: -1,
    row: -1,
    next: 0,
    words: [],
    times: [],
    fresh: false,
    pending: 0,
    last: false,
  };
  const subs = new Set<() => void>();
  let queued = false;
  const notify = () => {
    queued = false;
    subs.forEach((f) => f());
  };
  return {
    get: () => state,
    set: (patch) => {
      // Input must see every checkpoint immediately, even between two frames.
      state = { ...state, ...patch };
      if (!schedule) return notify();
      if (queued || !subs.size) return;
      queued = true;
      schedule(notify);
    },
    subscribe: (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

/** a chip's live state, as one comparable string ('' = nothing live) */
//  "n" = the next word to tap · "t<sec>" = tapped, waiting to be written · "x" = loses its time
export function chipLive(s: TapLive, line: number, i: number): string {
  if (s.line !== line || i >= s.words.length) return '';
  const t = s.times[i];
  const next = s.next === i ? 'n' : '';
  if (t != null) return `${next}t${t}`;
  if (s.fresh && i > s.next && s.times.some((x) => x != null)) return `${next}x`;
  return next;
}

/**
 * Whoever is about to read the editor's text (undo, save, another tab) first asks the word
 * pane to write its waiting taps: `TapFlush.run()` — nothing happens when none are waiting.
 */
export const TapFlush = (() => {
  const fns = new Set<() => void>();
  const subs = new Set<() => void>();
  let pending = false;
  return {
    register(fn: () => void) {
      fns.add(fn);
      return () => {
        fns.delete(fn);
      };
    },
    run() {
      fns.forEach((f) => f());
    },
    /** taps are waiting (the undo button lights up — only it re-renders) */
    setPending(v: boolean) {
      if (v === pending) return;
      pending = v;
      subs.forEach((f) => f());
    },
    hasPending: () => pending,
    subscribe(fn: () => void) {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
  };
})();
