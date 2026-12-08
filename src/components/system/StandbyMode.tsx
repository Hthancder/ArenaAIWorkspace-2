// StandBy (like iOS 17's, inside HolySic): with the app open, the phone charging and lying
// still on its side (on a stand, against something on the nightstand), the player opens on the
// Bedside clock, turned sideways. It ends when the phone is picked up / stood upright, when the
// charger comes out, or when you close the player or pick another style yourself — and the
// style you had comes back.
//
// Detection is cheap: the accelerometer at 5 Hz, only while the app is in front AND charging.
// "Still" matters: a phone held sideways in the hand (lying in bed) always trembles a little;
// one resting on a stand doesn't — so a hand-held phone never trips it.

import * as Battery from 'expo-battery';
import { Accelerometer } from 'expo-sensors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, TextInput } from 'react-native';
import { PlayerStyle } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { useAppActive } from '../../services/appActivity';
import { Orientation } from '../../services/ui/orientation';

const RATE_MS = 200;
/** samples (× 200 ms) lying still on the side before StandBy starts / off the side before it ends */
const ENTER_N = 15; // 3 s
const EXIT_N = 8; // 1.6 s
/** the most an axis may wander (g) over the window and still count as resting */
const STILL_G = 0.045;
const STYLES: PlayerStyle[] = ['FLAGSHIP', 'TURNTABLE', 'IPOD', 'POSTER', 'BEDSIDE'];

const isCharging = (s: Battery.BatteryState) =>
  s === Battery.BatteryState.CHARGING || s === Battery.BatteryState.FULL;

export const StandbyMode: React.FC = () => {
  const { prefs, updatePrefs, currentTrack, isPlayerOpen, setIsPlayerOpen, showToast, haptic } =
    useHolySic();
  const appActive = useAppActive();
  const [charging, setCharging] = useState(false);
  const on = prefs.standbyAuto !== false;
  const active = !!prefs.standbyPrevStyle;

  // live values for the sensor callback (it must not restart on every render)
  const live = useRef({ prefs, isPlayerOpen, active });
  live.current = { prefs, isPlayerOpen, active };
  /** this session started StandBy (a leftover marker from a killed app is restored instead) */
  const ours = useRef(false);
  /** HolySic opened the player for StandBy (so it closes it again) */
  const openedPlayer = useRef(false);
  /** the user ended StandBy by hand: don't start again until the phone is moved or unplugged */
  const snoozed = useRef(false);
  /** set while HolySic itself changes the style / closes the player (not the user) */
  const selfChange = useRef(false);

  const enter = useCallback(() => {
    const { prefs: p, isPlayerOpen: open, active: on } = live.current;
    if (on) return;
    ours.current = true;
    openedPlayer.current = !open;
    selfChange.current = true;
    updatePrefs({ standbyPrevStyle: p.playerStyle || 'FLAGSHIP', playerStyle: 'BEDSIDE' });
    // the player first, then the turn (the tabs underneath stay upright)
    if (!open) setIsPlayerOpen(true);
    // The turn waited 350 ms for the player's presentation. A timer can be parked while the app
    // is in the background — and StandBy is exactly what happens while the phone sits on a stand,
    // charging, screen off. The style would then change to BEDSIDE with the player closed (the app
    // in a half-standby state) and the landscape lock never applied. Orientation applies at once
    // when the player is already open, and React state survives the background, so the only real
    // delay needed is the 350 ms for a *newly* presenting player.
    if (open) Orientation.setTop('landscape');
    else
      setTimeout(() => {
        if (ours.current) Orientation.setTop('landscape');
      }, 350);
    haptic('light');
    showToast(
      p.language === 'vi'
        ? 'StandBy · dựng máy lên hoặc rút sạc để thoát'
        : 'StandBy · stand the phone up or unplug to leave'
    );
    setTimeout(() => (selfChange.current = false), 600);
  }, [updatePrefs, setIsPlayerOpen, haptic, showToast]);

  /** `restore`: put the previous style back (false when the user already picked another) */
  const exit = useCallback(
    (opts: { restore?: boolean; close?: boolean } = {}) => {
      const { prefs: p } = live.current;
      const prev = p.standbyPrevStyle as PlayerStyle;
      selfChange.current = true;
      const patch: Parameters<typeof updatePrefs>[0] = { standbyPrevStyle: '' };
      if (opts.restore !== false && STYLES.includes(prev) && p.playerStyle === 'BEDSIDE')
        patch.playerStyle = prev;
      updatePrefs(patch);
      if (ours.current) Orientation.setTop(null);
      if (ours.current && openedPlayer.current && opts.close !== false) setIsPlayerOpen(false);
      ours.current = false;
      openedPlayer.current = false;
      setTimeout(() => (selfChange.current = false), 600);
    },
    [updatePrefs, setIsPlayerOpen]
  );

  // charging?
  useEffect(() => {
    if (!on || Platform.OS === 'web') return;
    let alive = true;
    Battery.getBatteryStateAsync()
      .then((s) => alive && setCharging(isCharging(s)))
      .catch(() => undefined);
    const sub = Battery.addBatteryStateListener(({ batteryState }) =>
      setCharging(isCharging(batteryState))
    );
    return () => {
      alive = false;
      sub.remove();
    };
  }, [on]);

  // a marker left by an app that was closed during StandBy: put the style back at once
  useEffect(() => {
    if (active && !ours.current) exit({ close: false });
  }, [active, exit]);

  // unplugged, or StandBy switched off in Settings → end it
  useEffect(() => {
    if (!charging) snoozed.current = false;
    // (the web preview has no charger to watch: only the switch counts there)
    if (active && ours.current && ((!charging && Platform.OS !== 'web') || !on)) exit();
  }, [charging, on, active, exit]);

  // the user took over: closed the player, or picked another style
  useEffect(() => {
    if (!active || !ours.current || selfChange.current) return;
    if (!isPlayerOpen) {
      snoozed.current = true;
      exit({ close: false });
    } else if (prefs.playerStyle !== 'BEDSIDE') {
      snoozed.current = true;
      exit({ restore: false });
    }
  }, [isPlayerOpen, prefs.playerStyle, active, exit]);

  // the sensor: only with the app in front, charging and a song loaded
  const watch = on && Platform.OS !== 'web' && appActive && charging && !!currentTrack;
  useEffect(() => {
    if (!watch) return;
    let side = 0;
    let off = 0;
    const win: { x: number; y: number; z: number }[] = [];
    Accelerometer.setUpdateInterval(RATE_MS);
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      win.push({ x, y, z });
      if (win.length > ENTER_N) win.shift();
      // gravity along the long edge = lying on its side (a stand may lean it back ~35°)
      const sideways = Math.abs(x) > 0.72 && Math.abs(y) < 0.45;
      const upright = Math.abs(y) > 0.7;
      let still = win.length >= ENTER_N;
      if (still) {
        for (const k of ['x', 'y', 'z'] as const) {
          let lo = Infinity;
          let hi = -Infinity;
          for (const s of win) {
            lo = Math.min(lo, s[k]);
            hi = Math.max(hi, s[k]);
          }
          if (hi - lo > STILL_G) still = false;
        }
      }
      side = sideways ? side + 1 : 0;
      off = sideways ? 0 : off + 1;
      // moved / stood up: a hand-ended StandBy may start again next time
      if (upright || (!sideways && off >= EXIT_N)) snoozed.current = false;
      const { active: on } = live.current;
      if (!on && !snoozed.current && side >= ENTER_N && still) {
        // never while typing (the keyboard would be thrown off screen)
        if (TextInput.State?.currentlyFocusedInput?.()) return;
        enter();
      } else if (on && ours.current && off >= EXIT_N) {
        exit();
      }
    });
    return () => sub.remove();
  }, [watch, enter, exit]);

  // web preview: a hook for trying the look (there is no accelerometer or charger there)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    (window as any).__holysicStandby = (v: boolean) => (v ? enter() : exit());
    return () => {
      delete (window as any).__holysicStandby;
    };
  }, [enter, exit]);

  return null;
};
