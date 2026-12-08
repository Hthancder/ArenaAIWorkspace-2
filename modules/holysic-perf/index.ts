// JS side of the local HolySicPerf native module (iOS builds only; null elsewhere).
// Use it through src/services/perf/*.

import { requireOptionalNativeModule } from 'expo';

export type ThermalState = 'nominal' | 'fair' | 'serious' | 'critical';

export interface NativeDeviceInfo {
  /** model identifier, e.g. "iPhone14,2" */
  machine: string;
  /** bytes */
  ram: number;
  cores: number;
  activeCores: number;
  /** the screen's top refresh rate (120 on ProMotion) */
  maxFps: number;
  systemName: string;
  systemVersion: string;
  idiom: 'phone' | 'pad';
  lowPower: boolean;
  thermal: ThermalState;
  /** pixels */
  screenW: number;
  screenH: number;
}

export interface NativePerfSample {
  /** % of one core (can pass 100 on several cores) */
  cpu: number;
  /** bytes iOS counts against the app */
  mem: number;
  /** bytes the app may still use before iOS closes it */
  avail: number;
  /** frames per second delivered by the main thread (−1 = not measuring) */
  fps: number;
  /** frames missed in the last half second */
  dropped: number;
  thermal: ThermalState;
  lowPower: boolean;
}

export interface HolySicPerfNative {
  device(): Promise<NativeDeviceInfo>;
  sample(): NativePerfSample;
  startFrames(): void;
  stopFrames(): void;
  addListener(event: 'onThermal', cb: (e: { thermal: ThermalState }) => void): { remove(): void };
  addListener(event: 'onPower', cb: (e: { lowPower: boolean }) => void): { remove(): void };
}

export const HolySicPerfModule = requireOptionalNativeModule<HolySicPerfNative>('HolySicPerf');
