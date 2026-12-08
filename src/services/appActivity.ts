// Is the app on screen? Everything purely visual (visualizer, ambient light, progress text, the
// lyrics follow…) stops while it isn't: music keeps playing in the background, but the phone
// shouldn't spend CPU drawing a screen nobody sees — that work made other apps stutter.

import { useSyncExternalStore } from 'react';
import { AppState, AppStateStatus } from 'react-native';

let active = AppState.currentState !== 'background';
const subs = new Set<(active: boolean) => void>();

AppState.addEventListener('change', (s: AppStateStatus) => {
  // 'inactive' = Control Centre / app switcher / incoming call: still visible, keep drawing
  const next = s !== 'background';
  if (next === active) return;
  active = next;
  subs.forEach((f) => f(active));
});

export const AppActivity = {
  isActive: () => active,
  subscribe(f: (active: boolean) => void): () => void {
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  },
};

const sub = (f: () => void) => AppActivity.subscribe(f);
const get = () => active;

/** true while the app is on screen (re-renders when that changes) */
export function useAppActive(): boolean {
  return useSyncExternalStore(sub, get, get);
}

// ── covered by a full-screen editor ──
// A sheet that hides (almost) the whole app — the lyrics editor — "covers" it: decoration
// behind it (ambient light, visualizer, dust, depth layers, the lyrics under it) stops drawing,
// so the editor gets the whole CPU (fast tapping stays instant).
let covers = 0;
const coverSubs = new Set<() => void>();

export const ScreenCover = {
  isCovered: () => covers > 0,
  /** cover the app; call the returned function to uncover */
  push(): () => void {
    covers++;
    if (covers === 1) coverSubs.forEach((f) => f());
    let done = false;
    return () => {
      if (done) return;
      done = true;
      covers = Math.max(0, covers - 1);
      if (covers === 0) coverSubs.forEach((f) => f());
    };
  },
  subscribe(f: () => void): () => void {
    coverSubs.add(f);
    return () => {
      coverSubs.delete(f);
    };
  },
};

const getCovered = () => covers > 0;
const subCover = (f: () => void) => ScreenCover.subscribe(f);

/** true while something covers the app (re-renders when that changes) */
export function useScreenCovered(): boolean {
  return useSyncExternalStore(subCover, getCovered, getCovered);
}

/** on screen and not hidden behind a full-screen editor: decoration may draw */
export function useOnScreen(): boolean {
  const active = useAppActive();
  const covered = useScreenCovered();
  return active && !covered;
}
