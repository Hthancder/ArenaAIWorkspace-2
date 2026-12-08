// JS side of the local HolySicNotify native module (iOS builds only; null elsewhere).
// Use it through src/services/notify/trackBanner.ts.

import { requireOptionalNativeModule } from 'expo';

export type BannerPermission = 'notDetermined' | 'denied' | 'granted' | 'provisional';

export interface BannerSettings {
  status: BannerPermission;
  /** banners allowed in iOS Settings › Notifications › HolySic */
  banners: boolean;
  lockScreen: boolean;
}

export interface BannerOptions {
  trackId: string;
  title: string;
  subtitle?: string;
  body?: string;
  /** http(s) URL or a file path / file:// URL */
  artwork?: string;
  /** shown even while HolySic is in front ("Send a test") */
  test?: boolean;
  /** seconds until it leaves Notification Centre; 0 = it stays */
  clearAfter?: number;
  /** not while the phone is locked (the Lock Screen shows the song already) */
  unlockedOnly?: boolean;
  nextLabel: string;
  likeLabel: string;
}

export interface BannerActionEvent {
  action: 'open' | 'next' | 'like';
  trackId: string;
  /** unix seconds */
  at: number;
}

export interface HolySicNotifyNative {
  getPermission(): Promise<BannerSettings>;
  requestPermission(): Promise<BannerSettings>;
  /** 'shown' | 'locked' | 'superseded' | 'denied' | 'error: …' */
  show(o: BannerOptions): Promise<string>;
  clear(): void;
  openSettings(): void;
  consumePending(): BannerActionEvent | null;
  addListener(event: 'onBannerAction', cb: (e: BannerActionEvent) => void): { remove(): void };
}

export const HolySicNotifyModule =
  requireOptionalNativeModule<HolySicNotifyNative>('HolySicNotify');
