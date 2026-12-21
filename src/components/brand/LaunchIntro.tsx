import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Stop } from 'react-native-svg';
import { launchMode, playLaunch } from './launchMotion';
import { DISPLAY_SERIF } from '../../constants/theme';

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

type Props = {
  style: 'full' | 'quick' | 'off';
  ready: boolean;
  lowPower: boolean;
  reduceMotion: boolean;
  vi: boolean;
  name?: string;
  reveal: Animated.Value;
  onRunning: (on: boolean) => void;
};

// Smooth the changes in direction without introducing overshoot at a peak or trough.
// Sample each span at construction time. Playback uses only native interpolation nodes.
const frames = [0, 0.12, 0.27, 0.42, 0.56, 0.64, 0.72, 0.84, 1];
function curve(keys: number[]) {
  const inputRange = [0];
  const outputRange = [keys[0]];
  const slopes = keys.slice(1).map((key, i) => (key - keys[i]) / (frames[i + 1] - frames[i]));
  const tangent = (i: number) => {
    const a = slopes[i - 1], b = slopes[i];
    return a * b > 0 ? 2 * a * b / (a + b) : 0;
  };
  for (let i = 0; i < slopes.length; i++) {
    const span = frames[i + 1] - frames[i];
    for (let j = 1; j <= 4; j++) {
      const t = j / 4, u = 1 - t;
      inputRange.push(frames[i] + t * span);
      outputRange.push(keys[i] + t * t * (3 - 2 * t) * (keys[i + 1] - keys[i])
        + t * u * span * (u * tangent(i) - t * tangent(i + 1)));
    }
  }
  return { inputRange, outputRange };
}
const tracks = {
  light: curve([0, 0.36, 0.88, 1, 0.96, 0.86, 0.62, 0, 0]),
  radius: curve([0.5, 0.7, 0.92, 1, 1.035, 1.06, 1.24, 1.75, 1.75]),
  lift: curve([0, -0.28, -0.86, -1, -1, -1, -1.1, -1.4, -1.4]),
  pulse: curve([1, 0.975, 1.035, 1.015, 1, 1, 1.09, 1.32, 1.32]),
  float: curve([0, -4, -9, -4, 0, 0, -6, -18, -18]),
  stretch: curve([1, 1.04, 1.28, 1.09, 1, 1, 1.22, 2.24, 2.24]),
  text: curve([0, 0, 0.92, 1, 1, 1, 0.42, 0, 0]),
  rise: curve([8, 8, 1, 0, 0, 0, 3, 10, 10]),
};
const angle = curve([0, -6, 13, 3, -1, 0, 7, 12, 12]);
const tilt = { inputRange: angle.inputRange, outputRange: angle.outputRange.map(n => `${n}deg`) };

// Render once, turn as a single plane. Thin broken grooves catch two reflections per revolution.
const Vinyl = React.memo(function Vinyl() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 400 400">
      <Defs>
        <RadialGradient id="vinylLight" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#B63955" stopOpacity=".58" />
          <Stop offset=".39" stopColor="#8D183D" stopOpacity=".46" />
          <Stop offset="1" stopColor="#581229" stopOpacity="0" />
        </RadialGradient>
        <LinearGradient id="reflection" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0" stopColor="#FCC487" stopOpacity=".05" />
          <Stop offset=".35" stopColor="#F4AD72" stopOpacity=".08" />
          <Stop offset=".5" stopColor="#FFEDBE" stopOpacity=".84" />
          <Stop offset=".65" stopColor="#F4AD72" stopOpacity=".08" />
          <Stop offset="1" stopColor="#FCC487" stopOpacity=".05" />
        </LinearGradient>
      </Defs>
      <Circle cx={200} cy={200} r={200} fill="url(#vinylLight)" />
      {[78, 82, 84, 89, 98, 100, 110, 126, 130, 147, 174].map((r, i) => (
        <Circle key={r} cx={200} cy={200} r={r} fill="none" stroke="url(#reflection)"
          strokeWidth={i === 0 ? 1.25 : 0.65} opacity={1 - i * 0.08} />
      ))}
    </Svg>
  );
});

export const LaunchIntro: React.FC<Props> = React.memo(function LaunchIntro({
  ready, style, lowPower, reduceMotion, vi, name, reveal, onRunning,
}) {
  const { width, height } = useWindowDimensions();
  const [run, setRun] = useState(1);
  const phase = useRef(new Animated.Value(0)).current;
  const skip = useRef<(() => void) | null>(null);
  const mode = launchMode(style, reduceMotion, lowPower);
  const full = mode === 'full';

  useEffect(() => {
    replayFn = () => { if (ready && mode !== 'off') setRun(r => r + 1); };
    return () => { replayFn = null; };
  }, [ready, mode]);

  useLayoutEffect(() => {
    if (!ready || !run) return;
    return playLaunch(mode, phase, reveal, skip, onRunning, () => setRun(0));
  }, [ready, run, mode, phase, reveal, onRunning]);

  if (!run || (ready && mode === 'off')) return null;

  // Match the aspect-fit launch storyboard. Halo centre in the common 1024 artboard: 523,223.
  const side = Math.min(width, height) * 0.3125;
  const size = { width: side, height: side };
  const lift = Math.min(side * 0.15, 22);
  return (
    <Animated.View
      testID="launch-intro"
      onTouchStart={() => skip.current?.()}
      onStartShouldSetResponder={() => true}
      onResponderGrant={() => skip.current?.()}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.veil, {
        opacity: reveal.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
      }]}
    >
      {full && ready && (
        <Animated.View pointerEvents="none" shouldRasterizeIOS={side < 160} renderToHardwareTextureAndroid={side < 160} style={[styles.disc, {
          width: side * 3.3, height: side * 3.3,
          opacity: phase.interpolate(tracks.light),
          transform: [
            { translateY: -lift },
            { rotate: phase.interpolate({ inputRange: [0, 1], outputRange: ['-78deg', '125deg'] }) },
            { scale: phase.interpolate(tracks.radius) },
          ],
        }]}>
          <Vinyl />
        </Animated.View>
      )}
      <Animated.View pointerEvents="none" style={[size, full ? {
        transform: [
          { translateY: Animated.multiply(phase.interpolate(tracks.lift), lift) },
          { scale: phase.interpolate(tracks.pulse) },
        ],
      } : mode === 'quick' ? {
        transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }],
      } : null]}>
        <Animated.Image fadeDuration={0} source={require('../../../assets/launch-letter.png')} style={size} />
        <Animated.Image fadeDuration={0} source={require('../../../assets/launch-halo.png')}
          style={[styles.halo, size, full && {
            transform: [
              { translateY: phase.interpolate(tracks.float) },
              { translateY: -side * 289 / 1024 },
              { rotate: phase.interpolate(tilt) },
              { scaleX: phase.interpolate(tracks.stretch) },
              { translateY: side * 289 / 1024 },
            ],
          }]} />
      </Animated.View>
      {full && ready && (
        <Animated.Text numberOfLines={1} maxFontSizeMultiplier={1.5} style={[styles.greeting, {
          fontFamily: DISPLAY_SERIF,
          top: height / 2 + side * 0.43 - lift + 14,
          opacity: phase.interpolate(tracks.text),
          transform: [{ translateY: phase.interpolate(tracks.rise) }],
        }]}>{greetingFor(vi, name)}</Animated.Text>
      )}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  veil: { backgroundColor: '#0A0708', alignItems: 'center', justifyContent: 'center', zIndex: 1000, overflow: 'hidden' },
  disc: { position: 'absolute' },
  halo: { position: 'absolute', top: 0, left: 0 },
  greeting: { position: 'absolute', maxWidth: '88%', color: '#FFF1D9', fontSize: 22, textAlign: 'center' },
});
