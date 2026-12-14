import { Animated, AppState, Easing } from 'react-native';

export function launchMode(style: 'full' | 'quick' | 'off', reduce: boolean, saver: boolean) {
  return style === 'off' ? 'off' : reduce ? 'fade' : saver ? 'quick' : style;
}

// One owner per play, including replays. The caller disposes the previous run before starting
// another. A stale native completion must never dismiss a newer launch.
export function playLaunch(
  mode: ReturnType<typeof launchMode>,
  phase: Animated.Value,
  reveal: Animated.Value,
  skip: { current: (() => void) | null },
  onRunning: (running: boolean) => void,
  end: () => void,
) {
  const full = mode === 'full';
  if (mode === 'off' || AppState.currentState === 'background') {
    reveal.setValue(1);
    onRunning(false);
    end();
    return;
  }

  let closed = false;
  let animation: Animated.CompositeAnimation | undefined;
  let watchdog: ReturnType<typeof setTimeout>;
  function finish() {
    if (closed) return;
    closed = true;
    clearTimeout(watchdog);
    animation?.stop();
    skip.current = null;
    reveal.setValue(1);
    onRunning(false);
    end();
  }

  onRunning(true);
  phase.setValue(0);
  reveal.setValue(0);
  const ms = full ? 1260 : mode === 'quick' ? 360 : 180;
  const release = full ? 0.64 : 0;
  const ease = Easing.bezier(0.22, 0.68, 0.25, 1);
  const play = (anim: Animated.CompositeAnimation) => {
    animation = anim;
    anim.start(({ finished }) => { if (finished) finish(); });
  };
  // Both curves start together. No JS timer or intermediate callback cues the handover.
  const fade = Animated.timing(reveal, {
    toValue: 1, duration: ms, useNativeDriver: true, isInteraction: false,
    easing: t => t <= release ? 0 : ease((t - release) / (1 - release)),
  });
  watchdog = setTimeout(finish, ms + 400);
  play(mode === 'fade' ? fade : Animated.parallel([
    Animated.timing(phase, {
      toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    }),
    fade,
  ]));
  skip.current = () => {
    if (closed) return;
    skip.current = null;
    animation?.stop();
    play(Animated.timing(reveal, {
      toValue: 1, duration: 110, useNativeDriver: true, isInteraction: false, easing: ease,
    }));
  };
  // The native driver can be suspended mid-frame. Never leave an input-blocking veil behind.
  let previous: string = AppState.currentState;
  const sub = AppState.addEventListener('change', next => {
    if (next === 'background' || (next === 'active' && previous !== 'active')) finish();
    previous = next;
  });
  return () => {
    closed = true;
    clearTimeout(watchdog);
    sub.remove();
    skip.current = null;
    animation?.stop();
  };
}
