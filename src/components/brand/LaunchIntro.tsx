// The way into the app. It starts as the exact picture of the native splash (same icon, same
// size, same #0A0708), so there is no seam — then the halo comes alive:
//
//   full  (~1.2 s) the icon breathes in, a golden halo ring and a soft bloom open out of it, a
//                  greeting rises underneath ("Chào buổi tối, Linh"), then the icon lifts away
//                  and the app settles in from a slight zoom
//   quick (~0.5 s) the icon lifts and fades, the app settles in
//   off            the app simply appears
//
// Reduce Motion: a plain cross-fade. Tapping skips it. Settings › Depth & motion › "Hiệu ứng
// mở app" picks the style and can replay it.

import React, { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

const GOLD = '#E9C98B';
const SPLASH_BG = '#0A0708';

let replayFn: (() => void) | null = null;
/** Settings › "Xem thử": play the intro again over the running app */
export const LaunchIntroBus = {
  replay: () => replayFn?.(),
};

export function greetingFor(vi: boolean, name?: string): string {
  const h = new Date().getHours();
  const base = vi
    ? h < 5
      ? 'Khuya rồi'
      : h < 11
        ? 'Chào buổi sáng'
        : h < 14
          ? 'Chào buổi trưa'
          : h < 18
            ? 'Chào buổi chiều'
            : 'Chào buổi tối'
    : h < 5
      ? 'Up late'
      : h < 12
        ? 'Good morning'
        : h < 18
          ? 'Good afternoon'
          : 'Good evening';
  const n = (name || '').trim();
  return n ? `${base}, ${n}` : base;
}

export const LaunchIntro: React.FC<{
  style: 'full' | 'quick' | 'off';
  reduceMotion: boolean;
  accent: string;
  vi: boolean;
  name?: string;
  /** 0 → 1 as the app comes in (the shell scales / fades its content with it) */
  reveal: Animated.Value;
  /** true while it plays (the shell animates its content only then) */
  onRunning: (on: boolean) => void;
}> = ({ style, reduceMotion, accent, vi, name, reveal, onRunning }) => {
  const [run, setRun] = useState(style === 'off' ? 0 : 1);
  const icon = useRef(new Animated.Value(0)).current;
  const halo = useRef(new Animated.Value(0)).current;
  const words = useRef(new Animated.Value(0)).current;
  const veil = useRef(new Animated.Value(1)).current;
  const anim = useRef<Animated.CompositeAnimation | null>(null);
  const styleRef = useRef(style);
  styleRef.current = style;

  useEffect(() => {
    replayFn = () => {
      reveal.setValue(0);
      setRun((r) => r + 1);
    };
    return () => {
      replayFn = null;
    };
  }, [reveal]);

  // A native-driver animation is parked by iOS when the app goes to the background: it stops
  // where it is and its `start` callback never runs. `setRun(0)` (which removes the veil) lives
  // in that callback, so the veil — an opaque #0A0708 layer at zIndex 1000 — would stay up
  // forever, and the shell underneath would stay at reveal 0 (invisible): a black screen with
  // nothing to tap. Coming back from the app switcher or from a locked screen hit exactly that.
  // Returning to the foreground re-runs the same finish the animation would have done.
  useEffect(() => {
    if (!run) return;
    let last = AppState.currentState;
    let landed = false;
    const sub = AppState.addEventListener('change', (next) => {
      const cameBack = next === 'active' && last !== 'active';
      last = next;
      if (!cameBack || landed) return;
      landed = true;
      // it was parked: land it now, quickly, so the app is visible the moment we return (if it
      // had finished on its own, `run` is already 0 and this listener is gone)
      anim.current?.stop();
      anim.current = null;
      Animated.parallel([
        Animated.timing(veil, { toValue: 0, duration: 120, useNativeDriver: true }),
        Animated.timing(reveal, { toValue: 1, duration: 160, useNativeDriver: true }),
      ]).start(() => setRun(0));
    });
    return () => sub.remove();
  }, [run, reveal, veil]);

  useEffect(() => {
    if (!run) {
      reveal.setValue(1);
      onRunning(false);
      return;
    }
    onRunning(true);
    const mode = styleRef.current === 'off' ? 'quick' : styleRef.current;
    icon.setValue(0);
    halo.setValue(0);
    words.setValue(0);
    veil.setValue(1);
    reveal.setValue(0);
    const out = Easing.bezier(0.22, 1, 0.36, 1);
    const t = (v: Animated.Value, to: number, ms: number, e = out, delay = 0) =>
      Animated.timing(v, { toValue: to, duration: ms, easing: e, delay, useNativeDriver: true });
    if (reduceMotion) {
      anim.current = Animated.parallel([t(veil, 0, 260), t(reveal, 1, 260)]);
    } else if (mode === 'quick') {
      anim.current = Animated.parallel([
        t(icon, 2, 420),
        t(veil, 0, 380, Easing.out(Easing.quad), 80),
        t(reveal, 1, 460, out, 40),
      ]);
    } else {
      anim.current = Animated.sequence([
        // breathe in + the halo opens + the greeting rises
        Animated.parallel([
          t(icon, 1, 520),
          t(halo, 1, 900, Easing.out(Easing.cubic)),
          t(words, 1, 520, out, 160),
        ]),
        // lift away, the app settles in
        Animated.parallel([
          t(icon, 2, 460, Easing.in(Easing.cubic)),
          t(words, 2, 360, Easing.in(Easing.quad)),
          t(veil, 0, 480, Easing.inOut(Easing.quad), 80),
          t(reveal, 1, 620, out, 60),
        ]),
      ]);
    }
    anim.current.start(({ finished }) => finished && setRun(0));
    return () => anim.current?.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  if (!run) return null;
  const skip = () => {
    anim.current?.stop();
    Animated.parallel([
      Animated.timing(veil, { toValue: 0, duration: 160, useNativeDriver: true }),
      Animated.timing(reveal, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start(() => setRun(0));
  };

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.veil, { opacity: veil }]}
      onTouchStart={skip}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {/* bloom */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.bloom,
          {
            opacity: halo.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.55, 0] }),
            transform: [
              { scale: halo.interpolate({ inputRange: [0, 1], outputRange: [0.5, 2.6] }) },
            ],
          },
        ]}
      >
        <Svg width={220} height={220}>
          <Defs>
            <RadialGradient id="bloom" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={accent} stopOpacity={1} />
              <Stop offset="0.45" stopColor={accent} stopOpacity={0.45} />
              <Stop offset="1" stopColor={accent} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={110} cy={110} r={110} fill="url(#bloom)" />
        </Svg>
      </Animated.View>
      {/* halo ring */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ring,
          {
            opacity: halo.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.9, 0] }),
            transform: [
              { scaleY: 0.42 },
              { rotate: '-12deg' },
              { scale: halo.interpolate({ inputRange: [0, 1], outputRange: [0.55, 2.2] }) },
            ],
          },
        ]}
      />
      <Animated.View
        style={{
          opacity: icon.interpolate({ inputRange: [0, 1, 2], outputRange: [1, 1, 0] }),
          transform: [
            {
              scale: icon.interpolate({ inputRange: [0, 1, 2], outputRange: [1, 0.86, 1.5] }),
            },
            {
              translateY: icon.interpolate({ inputRange: [0, 1, 2], outputRange: [0, -10, -26] }),
            },
          ],
        }}
      >
        <Image
          source={require('../../../assets/splash-icon.png')}
          style={styles.icon}
          resizeMode="contain"
        />
      </Animated.View>
      {style === 'full' && !reduceMotion && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.words,
            {
              opacity: words.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] }),
              transform: [
                {
                  translateY: words.interpolate({
                    inputRange: [0, 1, 2],
                    outputRange: [14, 0, -8],
                  }),
                },
              ],
            },
          ]}
        >
          <Text style={styles.greet} numberOfLines={1}>
            {greetingFor(vi, name)}
          </Text>
          <View style={[styles.dash, { backgroundColor: GOLD }]} />
        </Animated.View>
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  veil: {
    backgroundColor: SPLASH_BG,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  icon: { width: 200, height: 200 },
  bloom: { position: 'absolute', width: 220, height: 220, borderRadius: 110 },
  ring: {
    position: 'absolute',
    width: 230,
    height: 230,
    borderRadius: 115,
    borderWidth: 3,
    borderColor: GOLD,
  },
  words: { position: 'absolute', top: '62%', alignItems: 'center', paddingHorizontal: 24 },
  greet: {
    color: '#F4E9DA',
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  dash: { width: 26, height: 2, borderRadius: 1, marginTop: 10, opacity: 0.8 },
});
