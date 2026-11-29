// Settings › Performance › Automatic saver: while iOS Low Power Mode is on, the phone runs hot,
// or the battery is low (each optional), the heaviest effects are turned down — laid over the
// saved settings (HolySicContext exposes the result as `prefs`), so nothing is lost and it all
// comes back by itself when the reason is gone. "Not now" pauses it until the app restarts.

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as Battery from 'expo-battery';
import type { HolySicPreferences } from '../../constants/preferences';
import { perfNative } from './device';
import { saverPatch, type SaverLevel } from './catalog';
import type { ThermalState } from '../../../modules/holysic-perf';

export type SaverReason = 'lowPower' | 'thermal' | 'battery';

interface Conditions {
  lowPower: boolean;
  thermal: ThermalState | 'unknown';
  battery: number;
  charging: boolean;
  paused: boolean;
}

let cond: Conditions = {
  lowPower: false,
  thermal: 'unknown',
  battery: -1,
  charging: false,
  paused: false,
};
const subs = new Set<() => void>();
function set(patch: Partial<Conditions>) {
  const next = { ...cond, ...patch };
  if (
    next.lowPower === cond.lowPower &&
    next.thermal === cond.thermal &&
    next.charging === cond.charging &&
    next.paused === cond.paused &&
    Math.round(next.battery * 100) === Math.round(cond.battery * 100)
  )
    return;
  cond = next;
  subs.forEach((f) => f());
}

let watching = 0;
let unwatch: (() => void) | null = null;

/** start listening to the system (cheap: iOS notifications, no polling) */
function watch() {
  watching++;
  if (watching > 1) return;
  const offs: (() => void)[] = [];
  const n = perfNative();
  if (n) {
    n.device()
      .then((d) => set({ thermal: d.thermal, lowPower: d.lowPower }))
      .catch(() => undefined);
    try {
      const a = n.addListener('onThermal', (e) => set({ thermal: e.thermal }));
      const b = n.addListener('onPower', (e) => set({ lowPower: e.lowPower === true }));
      offs.push(
        () => a.remove(),
        () => b.remove()
      );
    } catch {
      // ignore
    }
  }
  if (Platform.OS !== 'web') {
    Battery.isLowPowerModeEnabledAsync()
      .then((v) => set({ lowPower: v === true }))
      .catch(() => undefined);
    Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()])
      .then(([level, state]) =>
        set({
          battery: typeof level === 'number' ? level : -1,
          charging: state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL,
        })
      )
      .catch(() => undefined);
    try {
      const s1 = Battery.addBatteryLevelListener((e) => set({ battery: e.batteryLevel }));
      const s2 = Battery.addBatteryStateListener((e) =>
        set({
          charging:
            e.batteryState === Battery.BatteryState.CHARGING ||
            e.batteryState === Battery.BatteryState.FULL,
        })
      );
      const s3 = Battery.addLowPowerModeListener((e) => set({ lowPower: e.lowPowerMode === true }));
      offs.push(
        () => s1.remove(),
        () => s2.remove(),
        () => s3.remove()
      );
    } catch {
      // ignore
    }
  } else {
    // web: Chrome's battery API (others: unknown, the rule never fires)
    const nav: any = typeof navigator !== 'undefined' ? navigator : null;
    if (nav?.getBattery) {
      nav
        .getBattery()
        .then((b: any) => {
          const read = () => set({ battery: b.level, charging: !!b.charging });
          read();
          b.addEventListener?.('levelchange', read);
          b.addEventListener?.('chargingchange', read);
          offs.push(() => {
            b.removeEventListener?.('levelchange', read);
            b.removeEventListener?.('chargingchange', read);
          });
        })
        .catch(() => undefined);
    }
  }
  unwatch = () => offs.forEach((f) => f());
}

function unwatchOne() {
  watching = Math.max(0, watching - 1);
  if (watching === 0 && unwatch) {
    unwatch();
    unwatch = null;
  }
}

export function pauseSaver(paused: boolean): void {
  set({ paused });
}

export function useSaverConditions(): Conditions {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => cond,
    () => cond
  );
}

export interface SaverState {
  active: boolean;
  reasons: SaverReason[];
  /** active but paused with "Not now" */
  paused: boolean;
  level: SaverLevel;
  patch: Partial<HolySicPreferences>;
}

const NONE: Partial<HolySicPreferences> = {};

/** which rules fire right now (with the user's rules from the saved settings) */
export function saverReasonsOf(p: HolySicPreferences, c: Conditions): SaverReason[] {
  const r: SaverReason[] = [];
  if (p.perfAutoLowPower !== false && c.lowPower) r.push('lowPower');
  if (p.perfAutoThermal !== false && (c.thermal === 'serious' || c.thermal === 'critical'))
    r.push('thermal');
  if (
    p.perfAutoBattery === true &&
    c.battery >= 0 &&
    !c.charging &&
    c.battery <= (p.perfBatteryAt ?? 20) / 100
  )
    r.push('battery');
  return r;
}

/** the saver for these saved settings (used once, in HolySicContext) */
export function usePerfSaver(p: HolySicPreferences): SaverState {
  const anyRule =
    p.perfAutoLowPower !== false || p.perfAutoThermal !== false || !!p.perfAutoBattery;
  useEffect(() => {
    if (!anyRule) return;
    watch();
    return unwatchOne;
  }, [anyRule]);
  const c = useSaverConditions();
  const reasons = anyRule ? saverReasonsOf(p, c) : [];
  const level: SaverLevel = p.perfSaverLevel === 'strong' ? 'strong' : 'light';
  // the hot phone always gets the strong level: heat makes iOS slow everything down anyway
  const eff: SaverLevel =
    reasons.includes('thermal') && c.thermal === 'critical' ? 'strong' : level;
  const key = reasons.join(',') + '|' + eff + '|' + c.paused;
  return useMemo(
    () => ({
      active: reasons.length > 0 && !c.paused,
      reasons,
      paused: reasons.length > 0 && c.paused,
      level: eff,
      patch: reasons.length > 0 && !c.paused ? saverPatch(eff) : NONE,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );
}
