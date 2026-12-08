// The "card stack" behind the full player (iOS sheet presentation): while the player is up the app
// recedes — scaled back with rounded corners — and comes forward again as the player is pulled down
// or closed. FullPlayerModal drives both values (native driver); App.tsx reads them.

import { useSyncExternalStore } from 'react';
import { Animated, AppState, Easing } from 'react-native';
import { shouldHideApp } from './playerCover';

const openSubs = new Set<() => void>();

export const PlayerStack = {
  /** 0 closed … 1 open */
  open: new Animated.Value(0),
  /** the player's drag-to-dismiss offset in px (0 = resting) */
  drag: new Animated.Value(0),
  /** plain flag for things that just stop while the player covers the app */
  isOpen: false,
  subscribe(f: () => void): () => void {
    openSubs.add(f);
    return () => {
      openSubs.delete(f);
    };
  },
  setOpen(open: boolean) {
    if (PlayerStack.isOpen !== open) {
      PlayerStack.isOpen = open;
      openSubs.forEach((f) => f());
    }
    if (open) {
      Animated.spring(PlayerStack.open, {
        toValue: 1,
        useNativeDriver: true,
        speed: 11,
        bounciness: 2,
      }).start();
    } else {
      Animated.timing(PlayerStack.open, {
        toValue: 0,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
  },
};

// ── the player fully hides the app (presented, settled, not being dragged) ──
// The app's tabs and dock are then not drawn at all (opacity 0 skips them in the compositor:
// blurs, lists, images under an opaque sheet cost nothing). They come back the moment a drag
// starts or the player closes — before any of them can show.
// Any sheet over the player (track menu, editors, Audio Lab…) lifts it too: an iOS page sheet
// may set the player back like a card, and the app must be there behind it.
let hides = false;
let want = false;
let sheets = false;
/** while the app is away the answer is never "hide": nothing of ours may stay drawn out of view
 *  with nothing left to un-hide it (see the AppState note below) */
let away = false;
const hideSubs = new Set<() => void>();
const update = () => {
  const v = shouldHideApp({ want, sheets, away });
  if (v === hides) return;
  hides = v;
  hideSubs.forEach((f) => f());
};

// `want` is driven by the player's own effect (700 ms after it settles). A native-driver timer
// or a modal transition can be parked by iOS while the app is in the background, so `want` could
// be left true with the player already dismissed: the tabs and dock would stay at opacity 0 —
// the app coming back to a black screen. The moment the app leaves the foreground the answer is
// "do not hide", and the player re-asserts `want` when it settles again.
AppState.addEventListener('change', (s) => {
  const next = s === 'background';
  if (next === away) return;
  away = next;
  update();
});
export const PlayerCover = {
  hides: () => hides,
  set(v: boolean) {
    want = v;
    update();
  },
  /** a sheet is open over the player (ModalLayers' player slot reports it) */
  setSheets(v: boolean) {
    sheets = v;
    update();
  },
  subscribe(f: () => void): () => void {
    hideSubs.add(f);
    return () => {
      hideSubs.delete(f);
    };
  },
};
const getHides = () => hides;
/** true while the open player hides the app completely */
export function usePlayerHidesApp(): boolean {
  return useSyncExternalStore(PlayerCover.subscribe, getHides, getHides);
}

const getOpen = () => PlayerStack.isOpen;
/** true while the full player covers the app (re-renders on change) */
export function usePlayerCovering(): boolean {
  return useSyncExternalStore(PlayerStack.subscribe, getOpen, getOpen);
}
