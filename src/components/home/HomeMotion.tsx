// Home's motion (preview 52): the aura — three soft blobs in your music's colours behind the top of
// the page, drifting slowly and moving at a third of the scroll speed — and blocks that ease in as
// they scroll into view. Everything runs on the native driver; with Motion off or Reduce Motion
// the aura stands still and blocks are simply there.

import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { T as UI } from '../../theme/ui';
import { useCrossfade } from '../ambient/AmbientLight';
import { LowRes } from '../ui/LowRes';

// ─────────────────────────── aura ───────────────────────────

let seq = 0;

/** one soft round blob (a radial gradient drawn at low resolution) */
const Blob: React.FC<{ color: string; opacity: number }> = ({ color, opacity }) => {
  const id = useMemo(() => `hab${++seq}`, []);
  return (
    <LowRes>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" rx="50%" ry="50%" fx="50%" fy="50%">
            <Stop offset="0" stopColor={color} stopOpacity={opacity} />
            <Stop offset="0.5" stopColor={color} stopOpacity={opacity * 0.5} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx="50" cy="50" rx="50" ry="50" fill={`url(#${id})`} />
      </Svg>
    </LowRes>
  );
};

const BLOBS = [
  // size, left, top, drift to (x, y, scale), seconds
  { s: 420, l: -150, t: -140, dx: 90, dy: 70, k: 1.15, sec: 22, o: 1 },
  { s: 350, l: 190, t: 20, dx: -80, dy: 90, k: 0.9, sec: 26, o: 1 },
  { s: 320, l: 10, t: 290, dx: 70, dy: -60, k: 1.2, sec: 30, o: 0.65 },
];

export const HomeAura: React.FC<{
  colors: [string, string, string];
  scrollY: Animated.Value;
  still: boolean;
  /** reach up under the status bar */
  top?: number;
}> = ({ colors, scrollY, still, top = 0 }) => {
  const layers = useCrossfade(colors.join('|'), colors, 1600);
  const drift = useRef(BLOBS.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (still) {
      drift.forEach((d) => d.setValue(0));
      return;
    }
    const loops = drift.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(d, {
            toValue: 1,
            duration: BLOBS[i].sec * 1000,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(d, {
            toValue: 0,
            duration: BLOBS[i].sec * 1000,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      )
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [still, drift]);
  // parallax: a third of the scroll; pulling down to refresh leaves it in place
  const lift = scrollY.interpolate({
    inputRange: [0, 2400],
    outputRange: [0, -840],
    extrapolate: 'clamp',
  });
  const strength = UI.dark ? 0.55 : 0.32;
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.aura, { top: -top, transform: [{ translateY: lift }] }]}
    >
      {layers.map((layer) => (
        <Animated.View key={layer.key} style={[StyleSheet.absoluteFill, { opacity: layer.op }]}>
          {BLOBS.map((b, i) => (
            <Animated.View
              key={i}
              style={{
                position: 'absolute',
                width: b.s,
                height: b.s,
                left: b.l,
                top: b.t + top,
                transform: [
                  {
                    translateX: drift[i].interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, b.dx],
                    }),
                  },
                  {
                    translateY: drift[i].interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, b.dy],
                    }),
                  },
                  { scale: drift[i].interpolate({ inputRange: [0, 1], outputRange: [1, b.k] }) },
                ],
              }}
            >
              <Blob color={layer.value[i]} opacity={strength * b.o} />
            </Animated.View>
          ))}
        </Animated.View>
      ))}
    </Animated.View>
  );
};

// ─────────────────────────── reveal on scroll ───────────────────────────

class RevealHub {
  private items = new Map<string, { y: number; start: () => void }>();
  private shown = new Set<string>();
  private y = 0;
  constructor(public viewportH: number) {}
  isShown(id: string) {
    return this.shown.has(id);
  }
  register(id: string, y: number, start: () => void) {
    if (this.shown.has(id)) return;
    this.items.set(id, { y, start });
    this.check();
  }
  unregister(id: string) {
    this.items.delete(id);
  }
  onScroll = (y: number) => {
    this.y = y;
    this.check();
  };
  private check() {
    const bottom = this.y + this.viewportH - 24;
    for (const [id, it] of this.items) {
      if (it.y > bottom) continue;
      this.items.delete(id);
      this.shown.add(id);
      it.start();
    }
  }
}

const RevealCtx = createContext<RevealHub | null>(null);

/** one hub per Home; `null` (motion off) makes every <Reveal> a plain view */
export function useRevealHub(enabled: boolean, viewportH: number): RevealHub | null {
  const hub = useRef<RevealHub | null>(null);
  if (!hub.current) hub.current = new RevealHub(viewportH);
  hub.current.viewportH = viewportH;
  return enabled ? hub.current : null;
}

export const RevealProvider = RevealCtx.Provider;

/** Eases its content in (rise + fade) the first time it scrolls into view. Must be a direct
 *  child of the scroll content (its layout y is read as the content offset). */
export const Reveal: React.FC<{ id: string; children: React.ReactNode; delay?: number }> = ({
  id,
  children,
  delay = 0,
}) => {
  const hub = useContext(RevealCtx);
  const v = useRef(new Animated.Value(!hub || hub.isShown(id) ? 1 : 0)).current;
  useEffect(() => () => hub?.unregister(id), [hub, id]);
  if (!hub) return <View>{children}</View>;
  const onLayout = (e: LayoutChangeEvent) => {
    hub.register(id, e.nativeEvent.layout.y, () =>
      Animated.timing(v, {
        toValue: 1,
        duration: 760,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start()
    );
  };
  return (
    <Animated.View
      onLayout={onLayout}
      style={{
        opacity: v,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  aura: { position: 'absolute', left: 0, right: 0, height: 780, overflow: 'hidden' },
});
