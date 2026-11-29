// What this device is (Settings › Performance): the model, its chip, RAM, cores, screen — read
// from the phone itself (HolySicPerf native module) — and a tier derived from it, which the
// one-tap "Optimise for this device" uses.
//
// iOS reports a model identifier ("iPhone14,2"), not a name; the table turns the ones HolySic
// can run on (iOS 15+) into names and chips. RAM, cores and the refresh rate are always the
// real numbers from the system, never from the table.

import { Platform } from 'react-native';
import type { HolySicPerfNative, NativeDeviceInfo } from '../../../modules/holysic-perf';

let native: HolySicPerfNative | null | undefined;
export function perfNative(): HolySicPerfNative | null {
  if (native !== undefined) return native;
  native = null;
  if (Platform.OS !== 'ios') return null;
  try {
    native = require('../../../modules/holysic-perf').HolySicPerfModule ?? null;
  } catch {
    native = null;
  }
  return native ?? null;
}

export type DeviceTier = 'low' | 'mid' | 'high';

export interface DeviceProfile {
  name: string;
  /** "A15 Bionic" ('' when unknown) */
  chip: string;
  /** A-series generation (15 = A15); M1 iPads count as 15+; 0 = unknown */
  gen: number;
  ramGB: number;
  cores: number;
  /** the screen's top refresh rate */
  maxFps: number;
  os: string;
  /** model identifier / user agent summary */
  id: string;
  tier: DeviceTier;
  /** where the numbers came from */
  source: 'native' | 'web';
  /** physical pixels */
  screen: string;
}

// identifier → [name, chip]
const IPHONES: Record<string, [string, string]> = {
  'iPhone8,1': ['iPhone 6s', 'A9'],
  'iPhone8,2': ['iPhone 6s Plus', 'A9'],
  'iPhone8,4': ['iPhone SE', 'A9'],
  'iPhone9,1': ['iPhone 7', 'A10 Fusion'],
  'iPhone9,3': ['iPhone 7', 'A10 Fusion'],
  'iPhone9,2': ['iPhone 7 Plus', 'A10 Fusion'],
  'iPhone9,4': ['iPhone 7 Plus', 'A10 Fusion'],
  'iPhone10,1': ['iPhone 8', 'A11 Bionic'],
  'iPhone10,4': ['iPhone 8', 'A11 Bionic'],
  'iPhone10,2': ['iPhone 8 Plus', 'A11 Bionic'],
  'iPhone10,5': ['iPhone 8 Plus', 'A11 Bionic'],
  'iPhone10,3': ['iPhone X', 'A11 Bionic'],
  'iPhone10,6': ['iPhone X', 'A11 Bionic'],
  'iPhone11,2': ['iPhone XS', 'A12 Bionic'],
  'iPhone11,4': ['iPhone XS Max', 'A12 Bionic'],
  'iPhone11,6': ['iPhone XS Max', 'A12 Bionic'],
  'iPhone11,8': ['iPhone XR', 'A12 Bionic'],
  'iPhone12,1': ['iPhone 11', 'A13 Bionic'],
  'iPhone12,3': ['iPhone 11 Pro', 'A13 Bionic'],
  'iPhone12,5': ['iPhone 11 Pro Max', 'A13 Bionic'],
  'iPhone12,8': ['iPhone SE (2nd gen)', 'A13 Bionic'],
  'iPhone13,1': ['iPhone 12 mini', 'A14 Bionic'],
  'iPhone13,2': ['iPhone 12', 'A14 Bionic'],
  'iPhone13,3': ['iPhone 12 Pro', 'A14 Bionic'],
  'iPhone13,4': ['iPhone 12 Pro Max', 'A14 Bionic'],
  'iPhone14,4': ['iPhone 13 mini', 'A15 Bionic'],
  'iPhone14,5': ['iPhone 13', 'A15 Bionic'],
  'iPhone14,2': ['iPhone 13 Pro', 'A15 Bionic'],
  'iPhone14,3': ['iPhone 13 Pro Max', 'A15 Bionic'],
  'iPhone14,6': ['iPhone SE (3rd gen)', 'A15 Bionic'],
  'iPhone14,7': ['iPhone 14', 'A15 Bionic'],
  'iPhone14,8': ['iPhone 14 Plus', 'A15 Bionic'],
  'iPhone15,2': ['iPhone 14 Pro', 'A16 Bionic'],
  'iPhone15,3': ['iPhone 14 Pro Max', 'A16 Bionic'],
  'iPhone15,4': ['iPhone 15', 'A16 Bionic'],
  'iPhone15,5': ['iPhone 15 Plus', 'A16 Bionic'],
  'iPhone16,1': ['iPhone 15 Pro', 'A17 Pro'],
  'iPhone16,2': ['iPhone 15 Pro Max', 'A17 Pro'],
  'iPhone17,3': ['iPhone 16', 'A18'],
  'iPhone17,4': ['iPhone 16 Plus', 'A18'],
  'iPhone17,1': ['iPhone 16 Pro', 'A18 Pro'],
  'iPhone17,2': ['iPhone 16 Pro Max', 'A18 Pro'],
  'iPhone17,5': ['iPhone 16e', 'A18'],
};

/** the chip generation from the identifier's major number when the table doesn't know it */
function genFromId(id: string): number {
  const m = /^iPhone(\d+),/.exec(id);
  if (m) {
    const major = Number(m[1]);
    // iPhone8 → A9 … iPhone17 → A18 (one generation a year)
    if (major >= 8) return major + 1;
    return 8;
  }
  const p = /^iPad(\d+),/.exec(id);
  if (p) {
    const major = Number(p[1]);
    // iPad13+ are M1 / A14+ era, iPad11/12 A12/A13 era, older ones A10/A9
    if (major >= 13) return 15;
    if (major >= 11) return 13;
    if (major >= 7) return 10;
    return 9;
  }
  return 0;
}

function genFromChip(chip: string): number {
  const m = /A(\d+)/.exec(chip);
  return m ? Number(m[1]) : 0;
}

/**
 * The tier the one-tap optimisation aims at.
 *  • high: A15 or newer with 6 GB+ (13 Pro, 14, 15, 16…) — everything on runs smoothly
 *  • mid:  A12–A15 with 4 GB (XS … 13), or a newer chip with less RAM
 *  • low:  A11 and older, or under 3 GB of RAM (6s, 7, 8, X, SE)
 */
export function tierOf(gen: number, ramGB: number): DeviceTier {
  if ((gen && gen <= 11) || (ramGB > 0 && ramGB < 2.9)) return 'low';
  if (gen >= 15 && ramGB >= 5.5) return 'high';
  if (!gen && ramGB >= 7.5) return 'high';
  return 'mid';
}

let cached: DeviceProfile | null = null;
let pending: Promise<DeviceProfile> | null = null;

function fromNative(d: NativeDeviceInfo): DeviceProfile {
  const known = IPHONES[d.machine];
  const isSim = d.machine === 'x86_64' || d.machine === 'arm64';
  const name = known
    ? known[0]
    : isSim
      ? 'Simulator'
      : d.idiom === 'pad'
        ? `iPad (${d.machine})`
        : `iPhone (${d.machine})`;
  const chip = known ? known[1] : '';
  const gen = known ? genFromChip(known[1]) : genFromId(d.machine);
  const ramGB = Math.round((d.ram / 1024 ** 3) * 10) / 10;
  return {
    name,
    chip,
    gen,
    ramGB,
    cores: d.cores,
    maxFps: d.maxFps || 60,
    os: `${d.systemName === 'iPadOS' ? 'iPadOS' : 'iOS'} ${d.systemVersion}`,
    id: d.machine,
    tier: tierOf(gen, ramGB),
    source: 'native',
    screen: `${Math.round(d.screenW)} × ${Math.round(d.screenH)}`,
  };
}

function fromWeb(): DeviceProfile {
  const nav: any = typeof navigator !== 'undefined' ? navigator : {};
  const cores = Number(nav.hardwareConcurrency) || 4;
  // Chrome rounds it to 0.25 / 0.5 / 1 / 2 / 4 / 8 (and caps at 8)
  const ramGB = Number(nav.deviceMemory) || 0;
  const ua = String(nav.userAgent || '');
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const osName = /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Mac OS X/.test(ua)
      ? 'macOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Android/.test(ua)
          ? 'Android'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  const sw = typeof window !== 'undefined' ? window.screen : null;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const tier: DeviceTier =
    cores >= 8 && (ramGB === 0 || ramGB >= 8) ? 'high' : cores <= 2 ? 'low' : 'mid';
  return {
    name: `${browser}${osName ? ' · ' + osName : ''}`,
    chip: '',
    gen: 0,
    ramGB,
    cores,
    maxFps: 60,
    os: osName,
    id: browser,
    tier,
    source: 'web',
    screen: sw ? `${Math.round(sw.width * dpr)} × ${Math.round(sw.height * dpr)}` : '',
  };
}

export function deviceProfile(): Promise<DeviceProfile> {
  if (cached) return Promise.resolve(cached);
  if (pending) return pending;
  const n = perfNative();
  pending = (
    n
      ? n
          .device()
          .then(fromNative)
          .catch(() => fromWeb())
      : Promise.resolve(fromWeb())
  ).then((p) => {
    cached = p;
    pending = null;
    return p;
  });
  return pending;
}

/** the profile once read (null before) — for code that can't wait */
export const deviceProfileNow = () => cached;
