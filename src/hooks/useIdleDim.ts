// Minimal player: the buttons around the cover fade back after a few idle seconds (the cover,
// title, seek bar and ⏮ ⏯ ⏭ never do). Any touch brings them back at once — and that touch
// still does what it touched: the wake listens to the touch, it never claims it.

import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';

/** opacity the chrome rests at while idle */
const RESTING = 0.3;

export function useIdleDim(active: boolean, seconds: number) {
  const opacity = useRef(new Animated.Value(1)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dimmed = useRef(false);
  // VoiceOver users find buttons by moving through them: nothing ever fades for them
  const [reader, setReader] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((on) => alive && setReader(on))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  const on = active && seconds > 0 && !reader;
  const live = useRef({ on, seconds });
  live.current = { on, seconds };

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!live.current.on) return;
    timer.current = setTimeout(() => {
      dimmed.current = true;
      // fade back slowly…
      Animated.timing(opacity, { toValue: RESTING, duration: 800, useNativeDriver: true }).start();
    }, live.current.seconds * 1000);
  }, [opacity]);

  /** a touch anywhere: back at once (…wake fast), then the idle clock starts again */
  const wake = useCallback(() => {
    if (dimmed.current) {
      dimmed.current = false;
      Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();
    }
    schedule();
  }, [opacity, schedule]);

  useEffect(() => {
    if (on) {
      schedule();
    } else {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (dimmed.current) {
        dimmed.current = false;
        Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
      }
    }
  }, [on, seconds, schedule, opacity]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );
  return { opacity, wake };
}
