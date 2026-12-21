// The toast pill's text, outside React context: a toast used to re-render the whole app twice
// (show + hide). Now only the pill itself listens.

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

export interface ToastAction {
  label: string;
  onPress: () => void;
}

// Identity, not text: two rapid removals have the same label but different
// receipts. The previous callback must never outlive its own notification.
export type ToastNotice = Readonly<{text:string; action?:ToastAction}>;
let current: ToastNotice | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const ToastStore = {
  get: () => current,
  /** `ms` defaults to a reading-time estimate: short confirmations go fast, long errors linger.
   *  With an action (e.g. "Undo") the toast stays a little longer so there is time to tap it. */
  show(text: string, ms?: number, act?: ToastAction) {
    const notice = current = {text, action:act};
    emit();
    // VoiceOver doesn't read live regions on iOS; announce explicitly
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility?.(text);
    if (timer) clearTimeout(timer);
    const dur = ms ?? (act ? 5000 : Math.min(5000, Math.max(2200, 1400 + text.length * 45)));
    timer = setTimeout(() => ToastStore.dismiss(notice), dur);
  },
  dismiss(notice:ToastNotice) {
    if (current!==notice) return;
    ToastStore.hide();
  },
  perform(notice:ToastNotice) {
    if (current!==notice || !notice.action) return;
    // Consume before dispatch. A synchronous follow-up may own a new notice.
    ToastStore.hide();
    notice.action.onPress();
  },
  hide() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (current === null) return;
    current = null;
    emit();
  },
  subscribe(f: () => void) {
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  },
};

export function useToastNotice(): ToastNotice | null {
  return useSyncExternalStore(ToastStore.subscribe, ToastStore.get, ToastStore.get);
}

// ── sheets that draw the toast themselves (see components/overlay/ToastPill) ──
let hosts: number[] = [];
let hostSeq = 0;
const hostSubs = new Set<() => void>();
const hostEmit = () => hostSubs.forEach((f) => f());
const hostSub = (f: () => void) => {
  hostSubs.add(f);
  return () => {
    hostSubs.delete(f);
  };
};
const hostTop = () => (hosts.length ? hosts[hosts.length - 1] : 0);
const hostCount = () => hosts.length;

/** A sheet registers while visible; true while it is the top-most one (it draws the toast). */
export function useToastHost(visible: boolean): boolean {
  const id = useRef(0);
  if (!id.current) id.current = ++hostSeq;
  useEffect(() => {
    if (!visible) return;
    const me = id.current;
    hosts = [...hosts.filter((x) => x !== me), me];
    hostEmit();
    return () => {
      hosts = hosts.filter((x) => x !== me);
      hostEmit();
    };
  }, [visible]);
  const top = useSyncExternalStore(hostSub, hostTop, hostTop);
  return visible && top === id.current;
}

/** how many sheets are drawing the toast (the layer's own pill steps aside while > 0) */
export function useToastHostCount(): number {
  return useSyncExternalStore(hostSub, hostCount, hostCount);
}
