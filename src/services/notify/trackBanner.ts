// Song-change banner (Settings › Controls & Extras › Song banner).
//
// A new song while another app is in front → a small notification with the cover, the song, the
// artist and what comes next; touch and hold it for "Next" / "Like", tap it for the player.
// iOS: a local notification through modules/holysic-notify (one identifier: a new song replaces
// the last banner, and it leaves Notification Centre again after a few seconds).
// Web: the browser's Notification API while the tab is hidden (same text and cover).

import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import type { HolySicPreferences } from '../../constants/preferences';
import type { Track } from '../../types/music';
import type {
  BannerActionEvent,
  BannerOptions,
  BannerPermission,
  HolySicNotifyNative,
} from '../../../modules/holysic-notify';

export type { BannerActionEvent };

let native: HolySicNotifyNative | null | undefined;
function mod(): HolySicNotifyNative | null {
  if (native !== undefined) return native;
  native = null;
  if (Platform.OS !== 'ios') return null;
  try {
    native = require('../../../modules/holysic-notify').HolySicNotifyModule ?? null;
  } catch {
    native = null;
  }
  return native ?? null;
}

const webOk = () =>
  Platform.OS === 'web' && typeof window !== 'undefined' && 'Notification' in window;

/** can this build show the banner at all */
export const bannerSupported = () => !!mod() || webOk();

export interface BannerAccess {
  status: BannerPermission | 'unsupported';
  /** banners allowed (iOS Settings › Notifications › HolySic › Banners) */
  banners: boolean;
}

export async function getBannerAccess(): Promise<BannerAccess> {
  const m = mod();
  if (m) {
    try {
      const s = await m.getPermission();
      return { status: s.status, banners: s.banners };
    } catch {
      return { status: 'unsupported', banners: false };
    }
  }
  if (webOk()) {
    const p = Notification.permission;
    return {
      status: p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'notDetermined',
      banners: p === 'granted',
    };
  }
  return { status: 'unsupported', banners: false };
}

export async function requestBannerAccess(): Promise<BannerAccess> {
  const m = mod();
  if (m) {
    try {
      const s = await m.requestPermission();
      return { status: s.status, banners: s.banners };
    } catch {
      return { status: 'unsupported', banners: false };
    }
  }
  if (webOk()) {
    try {
      await Notification.requestPermission();
    } catch {
      // old Safari: callback form only — the state is read below either way
    }
    return getBannerAccess();
  }
  return { status: 'unsupported', banners: false };
}

export function openNotificationSettings(): void {
  mod()?.openSettings();
}

// ── what happened last (Settings shows it: tells "not allowed" from "nothing changed yet") ──
export interface BannerLast {
  at: number;
  title: string;
  result: string;
}
let last: BannerLast | null = null;
const subs = new Set<() => void>();
function setLast(v: BannerLast) {
  last = v;
  subs.forEach((f) => f());
}
export function useBannerLast(): BannerLast | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => last,
    () => last
  );
}

// ── web: the open notification and its tap ──
let webNote: Notification | null = null;
let webTimer: ReturnType<typeof setTimeout> | null = null;
let webTap: ((trackId: string) => void) | null = null;
export function onWebBannerTap(f: ((trackId: string) => void) | null) {
  webTap = f;
}

/** Reuses the user's opt-in song-banner permission for a hands-free skipped-track warning. */
export function showPlaybackSkipNotification(
  failedTrack: Track,
  nextTrack: Track | null,
  prefs: Pick<HolySicPreferences, 'language' | 'trackBanner' | 'trackBannerKeep' | 'trackBannerLocked'>
): Promise<string> {
  if (!prefs.trackBanner) return Promise.resolve('disabled');
  const vi = prefs.language === 'vi';
  return showTrackBanner({
    trackId: nextTrack?.id || failedTrack.id,
    title: vi ? 'Đã bỏ qua bài không phát được' : 'Skipped an unavailable track',
    subtitle: `${failedTrack.title} — ${failedTrack.artist}`,
    body: nextTrack
      ? (vi ? `Đang phát tiếp: ${nextTrack.title} — ${nextTrack.artist}` : `Now playing: ${nextTrack.title} — ${nextTrack.artist}`)
      : (vi ? 'Không còn bài tiếp theo phát được trong hàng chờ.' : 'No playable track remains in the queue.'),
    artwork: failedTrack.artworkUrl || '',
    test: false,
    actionable: false,
    clearAfter: prefs.trackBannerKeep ? 0 : 8,
    unlockedOnly: !prefs.trackBannerLocked,
    nextLabel: vi ? 'Bài tiếp' : 'Next',
    likeLabel: vi ? 'Thích' : 'Like',
  });
}

export async function showTrackBanner(o: BannerOptions): Promise<string> {
  const m = mod();
  let result = 'unsupported';
  if (m) {
    try {
      result = await m.show(o);
    } catch (e) {
      result = 'error: ' + String((e as Error)?.message || e);
    }
  } else if (webOk()) {
    if (Notification.permission !== 'granted') result = 'denied';
    else {
      try {
        webNote?.close();
        const n = new Notification(o.title, {
          body: [o.subtitle, o.body].filter(Boolean).join('\n'),
          icon: o.artwork || undefined,
          tag: 'holysic-nowplaying',
          silent: true,
        });
        n.onclick = () => {
          try {
            window.focus();
          } catch {
            // ignore
          }
          webTap?.(o.trackId);
          n.close();
        };
        webNote = n;
        if (webTimer) clearTimeout(webTimer);
        webTimer = o.clearAfter ? setTimeout(() => n.close(), o.clearAfter * 1000) : null;
        result = 'shown';
      } catch (e) {
        result = 'error: ' + String((e as Error)?.message || e);
      }
    }
  }
  if (result !== 'superseded') setLast({ at: Date.now(), title: o.title, result });
  return result;
}

export function clearTrackBanner(): void {
  try {
    mod()?.clear();
  } catch {
    // ignore
  }
  if (webTimer) clearTimeout(webTimer);
  webTimer = null;
  webNote?.close();
  webNote = null;
}

export function subscribeBannerActions(f: (e: BannerActionEvent) => void): () => void {
  const m = mod();
  if (!m) return () => {};
  const sub = m.addListener('onBannerAction', f);
  // a tap that launched the app arrived before anyone listened
  try {
    const p = m.consumePending();
    if (p && Date.now() / 1000 - p.at < 60) setTimeout(() => f(p), 0);
  } catch {
    // ignore
  }
  return () => sub.remove();
}
