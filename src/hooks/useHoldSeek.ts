// A hold belongs to the playback occurrence that was under the finger at
// press-in. Never keep seeking into the next row if this press ends the song.
import { useCallback, useLayoutEffect, useRef } from 'react';
import { AppActivity, ScreenCover, useOnScreen } from '../services/appActivity';

type Press = { token: number; held: boolean; released: boolean; cancelled: boolean };

export function useHoldSeek(
  seekBy: (deltaSec: number) => void, direction: 1 | -1, queuePlaybackToken: () => number, active = true
) {
  const onScreen = useOnScreen();
  const owner = useRef<Press | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef(false);
  const latest = useRef({ seekBy, direction, queuePlaybackToken, active: active && onScreen });
  latest.current = { seekBy, direction, queuePlaybackToken, active: active && onScreen };

  const stop = useCallback(() => {
    clearInterval(timer.current);
    timer.current = undefined;
  }, []);
  const cancel = useCallback(() => {
    if (owner.current) owner.current.cancelled = true;
    stop();
  }, [stop]);
  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      cancel();
      clearTimeout(reset.current);
      reset.current = undefined;
      owner.current = undefined;
    };
  }, [cancel]);
  useLayoutEffect(() => {
    if (!active || !onScreen) cancel();
  }, [active, onScreen, cancel]);

  const canPress = useCallback(() => live.current && latest.current.active &&
    AppActivity.isActive() && !ScreenCover.isCovered(), []);
  const valid = useCallback((press: Press) => canPress() && !press.cancelled &&
    owner.current === press && latest.current.queuePlaybackToken() === press.token, [canPress]);

  const onPressIn = useCallback(() => {
    stop();
    clearTimeout(reset.current);
    reset.current = undefined;
    owner.current = {token: latest.current.queuePlaybackToken(), held: false, released: false, cancelled: !canPress()};
  }, [canPress, stop]);

  const onLongPress = useCallback(() => {
    const press = owner.current;
    if (!press || press.released || press.held) return;
    press.held = true; // even a stale hold is not a tap
    if (!valid(press)) return;
    const startedAt = Date.now();
    const seek = (delta: number) => latest.current.seekBy(delta * latest.current.direction);
    seek(5);
    if (!valid(press) || press.released) return;
    const id = setInterval(() => {
      if (!valid(press) || press.released) {
        if (timer.current === id) stop();
        return;
      }
      seek(Date.now() - startedAt > 2000 ? 10 : 5);
    }, 250);
    timer.current = id;
  }, [stop, valid]);

  const onPressOut = useCallback(() => {
    stop();
    const press = owner.current;
    if (!press) return;
    press.released = true;
    // Pressable emits onPress after onPressOut. Retain that press's verdict
    // through the dispatch, but never reset the next (rapid) press.
    clearTimeout(reset.current);
    reset.current = setTimeout(() => {
      if (owner.current === press) owner.current = undefined;
      reset.current = undefined;
    }, 100);
  }, [stop]);

  const guard = useCallback((fn: () => void) => () => {
    const press = owner.current;
    if (!canPress() || press && (press.held || !valid(press))) return;
    // A direct assistive action may not deliver onPressIn, and acts as a tap.
    if (press) {
      if (!press.released) press.released = true;
      press.cancelled = true; // dedupe repeated dispatch for the same press
    }
    stop();
    fn();
  }, [canPress, stop, valid]);

  return { onPressIn, onLongPress, onPressOut, guard, delayLongPress: 380 };
}
