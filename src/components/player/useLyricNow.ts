// The playing position, in lyrics time, for the lyrics editor's live parts.
//
//  useLyricNow   the time itself, redrawn smoothly while the song plays (a small clock text)
//  useTimeEdge   the last of some moments (word starts / ends) already passed — re-renders only
//                when another one is passed, one timer waking right at the next: a line of words
//                lights up exactly on time without redrawing 30 times a second
//  useNowValue   the time as an Animated value running on the UI thread: fills and playheads
//                glide at the screen's frame rate with no work in JavaScript at all

import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform } from 'react-native';
import { AppActivity } from '../../services/appActivity';
import { PlaybackClock, usePositionSec } from '../../services/audio/playbackClock';

export function useLyricNow(offsetSec: number, isPlaying: boolean, fps = 30): number {
  const pos = usePositionSec();
  const [t, setT] = useState(() => PlaybackClock.now(isPlaying));
  useEffect(() => {
    if (!isPlaying) return;
    setT(PlaybackClock.now(true));
    const id = setInterval(() => {
      if (AppActivity.isActive()) setT(PlaybackClock.now(true));
    }, 1000 / fps);
    return () => clearInterval(id);
  }, [isPlaying, fps]);
  return (isPlaying ? t : pos) - offsetSec;
}

/** the latest of `times` at or before now (−Infinity before the first) */
export function useTimeEdge(times:(number|null)[],offsetSec:number,isPlaying:boolean):number{
  // Word drags pass fresh arrays every render; preserve equivalent schedules for that path.
  const key=times.map(t=>t===null?'':t.toFixed(3)).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stable=useMemo(()=>times,[key]);
  return useStableTimeEdge(stable,offsetSec,isPlaying);
}

/** For a memoised array: avoid serialising a whole song on each preview edge. */
export function useStableTimeEdge(
  times: (number | null)[],
  offsetSec: number,
  isPlaying: boolean
): number {
  const sorted = useMemo(
    () => [...new Set(times.filter((t): t is number => t !== null && Number.isFinite(t)))].sort((a,b) => a-b),
    [times]
  );
  const read = () => {
    const t = PlaybackClock.now(isPlaying) - offsetSec + 0.001;
    let lo = 0;
    let hi = sorted.length; // first index with sorted[i] > t
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (sorted[m] <= t) lo = m + 1;
      else hi = m;
    }
    return {
      edge: lo > 0 ? sorted[lo - 1] : -Infinity,
      next: lo < sorted.length ? sorted[lo] : null,
    };
  };
  const [edge, setEdge] = useState(() => read().edge);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (!AppActivity.isActive()) return;
      const r = read();
      setEdge(r.edge); // the same moment: React skips the render
      if (!isPlaying || r.next === null) return;
      const lyrNow = PlaybackClock.now(true) - offsetSec;
      const ms = ((r.next - lyrNow) / Math.max(0.25, PlaybackClock.rate())) * 1000;
      timer = setTimeout(update, Math.max(12, Math.min(1000, ms + 2)));
    };
    update();
    const a = PlaybackClock.subscribe(update);
    const b = AppActivity.subscribe(update);
    return () => {
      if (timer) clearTimeout(timer);
      a();
      b();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, offsetSec, isPlaying]);
  return edge;
}

/** how many of the words (by start) are lit now */
export function useLitWords(
  words: { start: number | null }[],
  offsetSec: number,
  isPlaying: boolean
): number {
  const starts=useMemo(()=>words.map(w=>w.start),[words]);
  const edge = useStableTimeEdge(starts,offsetSec,isPlaying);
  let n = 0;
  for (const w of words) if (w.start !== null && w.start <= edge) n++;
  return n;
}

const NATIVE = Platform.OS !== 'web';
// how far one glide runs before it's re-aimed (it's re-aimed on every clock report anyway)
const GLIDE_SEC = 30;

/**
 * The lyrics time as an Animated value. Playing: one linear animation on the UI thread from the
 * current time onwards at the playing speed, re-aimed only when the real clock drifts from it
 * (a seek, a stall, a speed change). Paused: set on every seek. Interpolate it for widths-free
 * visuals (transforms, opacity) — those run natively.
 */
export function useNowValue(offsetSec: number, isPlaying: boolean): Animated.Value {
  const v = useRef<Animated.Value | null>(null);
  if (!v.current) v.current = new Animated.Value(PlaybackClock.now(isPlaying) - offsetSec);
  const value = v.current;
  useEffect(() => {
    // where the running glide says the time is (to see whether it drifted)
    let aim: { t0: number; at: number; rate: number } | null = null;
    let anim: Animated.CompositeAnimation | null = null;
    const stop = () => {
      anim?.stop();
      anim = null;
      aim = null;
    };
    const glide = () => {
      const t = PlaybackClock.now(isPlaying) - offsetSec;
      if (!isPlaying || !AppActivity.isActive()) {
        stop();
        value.setValue(t);
        return;
      }
      const rate = Math.max(0.1, PlaybackClock.rate());
      if (aim && aim.rate === rate) {
        const expect = aim.t0 + ((Date.now() - aim.at) / 1000) * rate;
        if (Math.abs(expect - t) < 0.035) return; // still on time
      }
      stop();
      value.setValue(t);
      aim = { t0: t, at: Date.now(), rate };
      anim = Animated.timing(value, {
        toValue: t + GLIDE_SEC,
        duration: (GLIDE_SEC / rate) * 1000,
        easing: Easing.linear,
        useNativeDriver: NATIVE,
        isInteraction: false,
      });
      anim.start(({ finished }) => {
        if (finished) {
          aim = null;
          glide();
        }
      });
    };
    glide();
    const a = PlaybackClock.subscribe(glide);
    const b = AppActivity.subscribe(glide);
    return () => {
      a();
      b();
      stop();
    };
  }, [value, offsetSec, isPlaying]);
  return value;
}
