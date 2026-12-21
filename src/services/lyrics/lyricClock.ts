// The current lyric line, outside React context on purpose.
//
// It used to live in the app-wide context: every line change (every 2–5 s) re-rendered every
// screen, every track row and the hidden tabs — a heavy commit landing exactly when the lyrics
// should move, which is part of why the next line looked late. Now only the lyrics view, the
// mini-player ticker and the bedside clock subscribe.
//
// Timing: the engine reports the position ~4×/s, so following the clock alone switches up to
// 250 ms late. Between reports the next line is switched by a timer at its exact start
// (extrapolated from the last report), a hair early so the animation lands on the word.

import { useSyncExternalStore } from 'react';
import { PlaybackClock } from '../audio/playbackClock';
import { perfCount, perfOn, perfSample, perfTruePos } from '../perfProbe';
import { AppActivity } from '../appActivity';

let index = -1;
let liveCue = false;
const subs = new Set<() => void>();

function set(next: number, continuous = false): void {
  if (next === index) return;
  liveCue = continuous && next > index && AppActivity.isActive();
  index = next;
  perfCount('lyricLine');
  subs.forEach((f) => f());
}

export const LyricClock = {
  get: (): number => index,
  /** Optional decoration: ordinary progress versus an explicit jump/cold restore. */
  liveCue: (): boolean => liveCue,
  subscribe(f: () => void): () => void {
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  },
};

// Covering a lyric surface need not stop the clock for any other listener.
// On reveal useSyncExternalStore reads the current cue before subscribing.
const skipCues = () => () => undefined;
export function useActiveLyricIndex(visible = true): number {
  return useSyncExternalStore(visible ? subscribeVisible : skipCues, LyricClock.get, LyricClock.get);
}

// on-screen readers only re-render while the app is visible (catch up when it returns)
function subscribeVisible(f: () => void): () => void {
  const a = () => {
    if (AppActivity.isActive()) f();
  };
  subs.add(a);
  const b = AppActivity.subscribe(f);
  return () => {
    subs.delete(a);
    b();
  };
}

/** switch this much before the line starts: covers the render + the highlight animation */
const LEAD_SEC = 0.15;

/**
 * Drive the clock for one set of timed lines. Returns a stop function.
 * `starts` are the line start times (sorted), `offsetSec` the per-song lyrics delay,
 * `isPlaying()` read live so a pause stops the timers at once.
 */
export function runLyricClock(
  starts: number[] | null,
  offsetSec: number,
  isPlaying: () => boolean
): () => void {
  if (!starts || !starts.length) {
    set(-1);
    return () => undefined;
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  let basePos = PlaybackClock.get();
  let baseAt = Date.now();

  const indexAt = (pos: number) => {
    // binary search: last start <= pos + lead
    const t = pos + LEAD_SEC;
    let lo = 0;
    let hi = starts.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] <= t) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans;
  };
  const now = () => {
    if (!isPlaying()) return basePos - offsetSec;
    // never run more than a second past the last report (a stalled stream stops reporting)
    const dt = Math.min(1, (Date.now() - baseAt) / 1000) * PlaybackClock.rate();
    return basePos + dt - offsetSec;
  };
  const step = (allowJitter = false, continuous = false) => {
    if (timer) clearTimeout(timer);
    timer = null;
    const pos = now();
    let i = indexAt(pos);
    // a report that lands a moment behind the timer's switch is jitter, not a seek back:
    // don't flick back to the previous line for it
    if (allowJitter && isPlaying() && i === index - 1 && index >= 0 && starts[index] !== undefined) {
      if (pos + LEAD_SEC + 0.5 >= starts[index]) i = index;
    }
    if (perfOn() && i !== index && i >= 0 && isPlaying()) {
      const tp = perfTruePos();
      if (tp !== null)
        perfSample('lyricLateMs:new', Math.round((tp - offsetSec - starts[i]) * 1000));
    }
    set(i, continuous && isPlaying());
    if (!isPlaying()) return;
    const next = starts[i + 1];
    if (next === undefined || Date.now() - baseAt >= 1000) return;
    const ms = (next - LEAD_SEC - pos) * 1000 / PlaybackClock.rate();
    // the next report comes within ~250 ms; only bridge the gap up to it (plus slack)
    if (ms <= 600) timer = setTimeout(() => step(true, true), Math.max(0, ms) + 4);
  };
  // bench only: what the old clock-only follow (+0.15 s lead, 4 reports/s) would have done
  let oldIdx = -1;
  const unsub = PlaybackClock.subscribe(() => {
    const previous = basePos;
    const now = Date.now();
    const expected = Math.max(0, now - baseAt) * PlaybackClock.rate() / 1000;
    basePos = PlaybackClock.get();
    baseAt = now;
    if (perfOn()) {
      const p = basePos - offsetSec;
      let o = -1;
      for (let k = 0; k < starts.length && p + 0.15 >= starts[k]; k++) o = k;
      if (o !== oldIdx && o >= 0 && isPlaying()) {
        const tp = perfTruePos();
        if (tp !== null)
          perfSample('lyricLateMs:old', Math.round((tp - offsetSec - starts[o]) * 1000));
      }
      oldIdx = o;
    }
    const delta = basePos-previous;
    // Ignore ordinary decoder-report jitter without turning an adjacent seek
    // into a late animated cue. This only labels the render; the lyric index,
    // seek and clock cadence aren't changed.
    step(delta >= 0,delta >= -.04 && Math.abs(delta-expected)<.58);
  });
  step();
  return () => {
    if (timer) clearTimeout(timer);
    unsub();
  };
}
