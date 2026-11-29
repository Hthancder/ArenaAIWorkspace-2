// Live performance numbers (Settings › Performance, the on-screen meter). Measured, not guessed:
//  • screen fps: frames the main (UI) thread delivered — native CADisplayLink; on the web the
//    browser's animation frames
//  • JS fps: frames the JavaScript thread kept up with (requestAnimationFrame)
//  • JS delay: how late a 100 ms timer fires — a busy JS thread shows here first
//  • CPU: this app's share (iOS: summed over its threads, % of one core)
//  • memory: what iOS counts against the app, and what it may still use
//  • thermal state, Low Power Mode, battery
// Runs only while something on screen listens, and never in the background.

import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as Battery from 'expo-battery';
import { AppActivity } from '../appActivity';
import { perfNative } from './device';
import type { ThermalState } from '../../../modules/holysic-perf';

export interface PerfSnapshot {
  /** UI frames per second (−1 unknown) */
  fps: number;
  /** frames missed in the last window */
  dropped: number;
  /** JS thread frames per second */
  jsFps: number;
  /** ms a 100 ms timer fired late (average of the window) */
  jsLag: number;
  /** % of one core (−1 unknown) */
  cpu: number;
  /** MB (−1 unknown) */
  memMB: number;
  /** MB still available before iOS would close the app (−1 unknown) */
  availMB: number;
  thermal: ThermalState | 'unknown';
  lowPower: boolean;
  /** 0..1 (−1 unknown) */
  battery: number;
  charging: boolean;
  at: number;
}

const HISTORY = 60;
const EMPTY: PerfSnapshot = {
  fps: -1,
  dropped: 0,
  jsFps: -1,
  jsLag: -1,
  cpu: -1,
  memMB: -1,
  availMB: -1,
  thermal: 'unknown',
  lowPower: false,
  battery: -1,
  charging: false,
  at: 0,
};

let snap: PerfSnapshot = EMPTY;
let history: PerfSnapshot[] = [];
const subs = new Set<() => void>();
let running = false;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let lagTimer: ReturnType<typeof setTimeout> | null = null;
let rafId: number | null = null;
let offActivity: (() => void) | null = null;

// JS frames
let jsFrames = 0;
let jsWindowStart = 0;
// web UI frames are the same animation frames (the browser has one thread for both)
// JS lag
let lagSum = 0;
let lagN = 0;
// battery (polled slowly: it changes slowly)
let batt = { level: -1, charging: false, at: 0 };

function emit() {
  subs.forEach((f) => f());
}

function rafLoop() {
  jsFrames++;
  rafId = requestAnimationFrame(rafLoop);
}

function lagLoop() {
  const t0 = Date.now();
  lagTimer = setTimeout(() => {
    lagSum += Math.max(0, Date.now() - t0 - 100);
    lagN++;
    if (running) lagLoop();
  }, 100);
}

async function readBattery() {
  if (Platform.OS === 'web') {
    try {
      const nav: any = navigator;
      if (nav.getBattery) {
        const b = await nav.getBattery();
        batt = { level: b.level, charging: !!b.charging, at: Date.now() };
      }
    } catch {
      // not available
    }
    return;
  }
  try {
    const [level, state] = await Promise.all([
      Battery.getBatteryLevelAsync(),
      Battery.getBatteryStateAsync(),
    ]);
    batt = {
      level: typeof level === 'number' ? level : -1,
      charging: state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL,
      at: Date.now(),
    };
  } catch {
    // not available
  }
}

function tick() {
  const now = Date.now();
  const span = (now - jsWindowStart) / 1000;
  const jsFps = span > 0 ? jsFrames / span : -1;
  jsFrames = 0;
  jsWindowStart = now;
  const jsLag = lagN ? lagSum / lagN : -1;
  lagSum = 0;
  lagN = 0;
  if (now - batt.at > 15000) readBattery();
  let next: PerfSnapshot = {
    ...snap,
    jsFps: Math.round(jsFps),
    jsLag: Math.round(jsLag),
    battery: batt.level,
    charging: batt.charging,
    at: now,
  };
  const n = perfNative();
  if (n) {
    try {
      const s = n.sample();
      next = {
        ...next,
        fps: s.fps > 0 ? Math.round(s.fps) : -1,
        dropped: s.dropped,
        cpu: s.cpu >= 0 ? Math.round(s.cpu) : -1,
        memMB: s.mem > 0 ? Math.round(s.mem / 1048576) : -1,
        availMB: s.avail > 0 ? Math.round(s.avail / 1048576) : -1,
        thermal: s.thermal,
        lowPower: s.lowPower,
      };
    } catch {
      // keep the JS numbers
    }
  } else {
    // web: one thread draws and runs JS — its animation frames are the screen's
    const mem: any = (globalThis as any).performance?.memory;
    next = {
      ...next,
      fps: next.jsFps,
      memMB: mem?.usedJSHeapSize ? Math.round(mem.usedJSHeapSize / 1048576) : -1,
      availMB:
        mem?.jsHeapSizeLimit && mem?.usedJSHeapSize
          ? Math.round((mem.jsHeapSizeLimit - mem.usedJSHeapSize) / 1048576)
          : -1,
    };
  }
  snap = next;
  history = [...history.slice(-(HISTORY - 1)), next];
  emit();
}

function start() {
  if (running || !AppActivity.isActive()) return;
  running = true;
  jsFrames = 0;
  jsWindowStart = Date.now();
  if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(rafLoop);
  lagLoop();
  perfNative()?.startFrames();
  readBattery();
  tickTimer = setInterval(tick, 1000);
}

function stop() {
  if (!running) return;
  running = false;
  if (rafId != null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
  rafId = null;
  if (lagTimer) clearTimeout(lagTimer);
  lagTimer = null;
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
  perfNative()?.stopFrames();
}

function update() {
  if (subs.size > 0 && AppActivity.isActive()) start();
  else stop();
}

export const PerfMonitor = {
  get: () => snap,
  history: () => history,
  subscribe(f: () => void): () => void {
    subs.add(f);
    if (!offActivity) offActivity = AppActivity.subscribe(update);
    update();
    return () => {
      subs.delete(f);
      update();
      if (subs.size === 0 && offActivity) {
        offActivity();
        offActivity = null;
      }
    };
  },
};

/** the latest numbers (re-renders once a second while mounted; measuring starts with it) */
export function usePerfSnapshot(): PerfSnapshot {
  return useSyncExternalStore(PerfMonitor.subscribe, PerfMonitor.get, PerfMonitor.get);
}

/** the last minute, one entry per second */
export function usePerfHistory(): PerfSnapshot[] {
  return useSyncExternalStore(PerfMonitor.subscribe, PerfMonitor.history, PerfMonitor.history);
}

/**
 * A short measurement: `seconds` of samples with whatever is on screen. Resolves with the
 * averages, the worst second and how many frames were missed.
 */
export function benchmark(
  seconds: number,
  onProgress?: (f: number) => void
): Promise<{
  fps: number;
  worstFps: number;
  jsFps: number;
  jsLag: number;
  cpu: number;
  memMB: number;
  dropped: number;
  smooth: number;
  target: number;
}> {
  return new Promise((resolve) => {
    const got: PerfSnapshot[] = [];
    const t0 = Date.now();
    const off = PerfMonitor.subscribe(() => {
      const s = PerfMonitor.get();
      if (s.at > t0 + 900) got.push(s); // skip the first (partial) window
      onProgress?.(Math.min(1, (Date.now() - t0) / (seconds * 1000)));
      if (Date.now() - t0 >= seconds * 1000 + 900) {
        off();
        const avg = (k: keyof PerfSnapshot) => {
          const v = got.map((g) => g[k] as number).filter((x) => x >= 0);
          return v.length ? v.reduce((a, b) => a + b, 0) / v.length : -1;
        };
        const fpsList = got.map((g) => g.fps).filter((x) => x > 0);
        const fps = avg('fps');
        const dropped = got.reduce((a, g) => a + (g.dropped || 0), 0);
        const target = Math.max(60, Math.round(Math.max(...fpsList, 60) / 30) * 30);
        const frames = fpsList.reduce((a, b) => a + b, 0);
        resolve({
          fps: Math.round(fps),
          worstFps: fpsList.length ? Math.round(Math.min(...fpsList)) : -1,
          jsFps: Math.round(avg('jsFps')),
          jsLag: Math.round(avg('jsLag')),
          cpu: Math.round(avg('cpu')),
          memMB: Math.round(avg('memMB')),
          dropped,
          smooth: frames > 0 ? Math.max(0, Math.min(1, frames / (frames + dropped))) : -1,
          target,
        });
      }
    });
  });
}
