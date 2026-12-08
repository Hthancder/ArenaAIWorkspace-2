// Visual layers for the motion effects. All of them read the shared Tilt values and animate
// only transforms / opacity on the native driver — no re-render per frame, and when the effect
// is off the layers aren't drawn at all.
//
//  • TiltCard     — a surface that turns in 3D to face the eye (world-stable, like a card held
//                   under glass), floats a few points in front of the page, and — with `depth` —
//                   is a slab of crystal: a clear edge in the song's colours shows on the side
//                   you lean toward (one continuous layer, no steps; no dark cast shadow).
//  (backgrounds drift through their own `drift` / `parallax` props: AmbientLight, MediaBackdrop;
//   the tabs' depth scenes are in TabDepthScene)
//
// No specular "sheen" on the surface any more (Phase 26): depth now comes from geometry — the
// turn, the thickness and the layers moving at different speeds.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useHolySic } from '../../context/HolySicContext';
import { Tilt, TILT_GAIN, TILT_REACH } from '../../services/motion/tilt';
import { useOnScreen } from '../../services/appActivity';

// ---------------------------------------------------------------- gating

/** Strength from Settings → gain; 0 when off, under Reduce Motion or in Low Power Mode. */
export function useMotionGain(): number {
  const { prefs, ambient } = useHolySic();
  if (ambient.reduceMotion || ambient.lowPower) return 0;
  return TILT_GAIN[prefs.motionFx ?? 'medium'] ?? 1;
}

/**
 * Hold the motion sensor while `active` (the effect is on screen). Returns `on` = the effect
 * should be drawn. Several components can hold it at once; it stops when the last lets go,
 * and while the app is in the background.
 */
export function useTilt(active: boolean): { on: boolean; x: Animated.Value; y: Animated.Value } {
  const gain = useMotionGain();
  const { motionRecenter: recenter, motionReach: reach, motionRate: rate } = useHolySic().prefs;
  const on = active && gain > 0;
  useEffect(() => {
    if (gain > 0) Tilt.setGain(gain);
  }, [gain]);
  useEffect(() => {
    Tilt.setRecenter(recenter);
  }, [recenter]);
  useEffect(() => {
    Tilt.setReach(reach);
  }, [reach]);
  useEffect(() => {
    Tilt.setRate(rate);
  }, [rate]);
  // under a full-screen editor / the video full screen the layers can't be seen: they stay drawn
  // (no fade-in when it closes) but the sensor isn't held for them
  const seen = useOnScreen();
  useEffect(() => (on && seen ? Tilt.acquire() : undefined), [on, seen]);
  return { on, x: Tilt.x, y: Tilt.y };
}

/**
 * How much further the far layers move with a wide tilt range (1 · 1.3 · 1.6). Only for layers
 * that have room for it — backgrounds sized for the extra travel, the light behind the cover,
 * dust, the cover's turn. Text, buttons and the cards you read stay as they are.
 */
export function useMotionReach(): number {
  const r = useHolySic().prefs.motionReach;
  return (TILT_REACH[r ?? 'full'] ?? TILT_REACH.full).travel;
}

/** |x| + |y| mapped to 0…1 — how far from centre the phone is tilted */
export function useMagnitude() {
  return useMemo(() => {
    const ax = Tilt.x.interpolate({ inputRange: [-1, 0, 1], outputRange: [1, 0, 1] });
    const ay = Tilt.y.interpolate({ inputRange: [-1, 0, 1], outputRange: [1, 0, 1] });
    return Animated.add(ax, ay).interpolate({
      inputRange: [0, 1.2],
      outputRange: [0, 1],
      extrapolate: 'clamp',
    });
  }, []);
}

let idSeq = 0;
export function useSvgId(prefix: string) {
  const ref = useRef<string | null>(null);
  if (ref.current == null) ref.current = `${prefix}${++idSeq}`;
  return ref.current;
}

// ---------------------------------------------------------------- TiltCard

/**
 * '#rrggbb' / '#rgb' / 'rgb()' → a light, glassy version as rgba(): crystal is bright, so the
 * song's colour is mixed toward white (a dark cover must not give a dark rim).
 */
function glassTone(c: string, a: number) {
  const t = String(c || '').trim();
  let rgb: number[] | null = null;
  let m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(t);
  if (m) {
    const n = parseInt(m[1], 16);
    rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  } else if ((m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(t))) {
    rgb = [m[1], m[2], m[3]].map((h) => parseInt(h + h, 16));
  } else if ((m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(t))) {
    rgb = [+m[1], +m[2], +m[3]];
  }
  // mixed well toward white: clear crystal, the colour only a hint (Phase 33: clearer still)
  const [r, g, b] = (rgb ?? [170, 176, 196]).map((v) => Math.round(v + (255 - v) * 0.62));
  return `rgba(${r},${g},${b},${a})`;
}

export const TiltCard: React.FC<{
  on: boolean;
  /** largest turn in degrees at full tilt */
  maxDeg?: number;
  /** points the card floats against the eye (it sits in front of the page) */
  float?: number;
  /** thickness in points (0 = a flat surface): a glass edge shows on the side you lean toward */
  depth?: number;
  /** corner radius of the card (its edge follows it) */
  radius?: number;
  /** the card's content is still (artwork): cache it as a bitmap while it turns, so its edges
   *  are antialiased (iOS doesn't smooth the edges of a layer turned in 3D: they stair-step) */
  crisp?: boolean;
  /** the song's colours (top-left, top-right, bottom-right, bottom-left): the glass edge
   *  carries them, like crystal catching the cover and the light around it */
  glass?: [string, string, string, string];
  /** transforms the card's content has of its own (a swipe, a pause scale…): the edge follows
   *  them, so it never peeks out from behind a moving card */
  follow?: any[];
  style?: ViewStyle | ViewStyle[];
  children: React.ReactNode;
}> = ({
  on,
  maxDeg = 9,
  float = 5,
  depth = 0,
  radius = 20,
  crisp = false,
  glass,
  follow,
  style,
  children,
}) => {
  const transform = useMemo(
    () => [
      // a closer eye than before (900): the same turn reads as more depth
      { perspective: 650 },
      // turn to face the eye: eye to the right → the right edge recedes
      {
        rotateY: Tilt.x.interpolate({
          inputRange: [-1, 1],
          outputRange: [`${maxDeg}deg`, `${-maxDeg}deg`],
        }),
      },
      // eye below → the top edge comes forward
      {
        rotateX: Tilt.y.interpolate({
          inputRange: [-1, 1],
          outputRange: [`${-maxDeg}deg`, `${maxDeg}deg`],
        }),
      },
      { translateX: Animated.multiply(Tilt.x, -float) },
      { translateY: Animated.multiply(Tilt.y, -float) },
    ],
    [maxDeg, float]
  );
  // the face's size (the edge is sized from it)
  const [box, setBox] = useState({ w: 0, h: 0 });
  // The edge, as ONE continuous layer: the space a rounded card sweeps when pushed back by
  // (dx, dy) is (to within a sliver at two corners) a rounded card stretched by |dx| × |dy|
  // and shifted by half of it. So a single view, moved half-way and stretched by |tilt| — no
  // stack of slabs, no steps (four slabs read as visible "nấc" on the phone).
  const sweep = useMemo(() => {
    if (depth <= 0 || box.w <= 0 || box.h <= 0) return null;
    const sx = 1 + depth / box.w;
    const sy = 1 + depth / box.h;
    return [
      ...(follow || []),
      { translateX: Animated.multiply(Tilt.x, depth / 2) },
      { translateY: Animated.multiply(Tilt.y, depth / 2) },
      // |tilt| (extends linearly past 1 for the strong setting)
      { scaleX: Tilt.x.interpolate({ inputRange: [-1, 0, 1], outputRange: [sx, 1, sx] }) },
      { scaleY: Tilt.y.interpolate({ inputRange: [-1, 0, 1], outputRange: [sy, 1, sy] }) },
    ];
  }, [depth, box.w, box.h, follow]);
  const showDepth = on && depth > 0 && !!sweep;
  // The turning layer gets a wrapper of its own (`collapsable={false}`: a real native view, never
  // flattened away). On iOS, Core Animation depth-sorts sibling layers in one shared 3D space:
  // half of a turned card sits behind z = 0, so the glow drawn next to it (CoverGlow) cut across
  // the cover in a hard diagonal and tinted that half. A plain parent flattens its sublayers into
  // its own plane, so inside the wrapper the card has nothing to intersect.
  // Always the same elements: toggling the effect (Low Power, Reduce Motion…) must not remount
  // the cover underneath — a music video in it would restart.
  return (
    <View collapsable={false} style={style}>
      <Animated.View style={on ? { transform } : null}>
        {showDepth && (
          // cached as a bitmap with a transparent margin (its own movement doesn't invalidate
          // the cache), so its rim stays smooth when the card turns
          <Animated.View
            pointerEvents="none"
            shouldRasterizeIOS
            style={[styles.slabWrap, { transform: sweep! }]}
          >
            <GlassEdge radius={radius} colors={glass} />
          </Animated.View>
        )}
        <View
          collapsable={false}
          shouldRasterizeIOS={on && crisp}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            const w = Math.round(width - (crisp ? 4 : 0));
            const h = Math.round(height - (crisp ? 4 : 0));
            if (w !== box.w || h !== box.h) setBox({ w, h });
          }}
          // a transparent margin around the face: the cached bitmap's own edge is clear, the
          // card's edge sits inside it and is filtered smooth as it turns
          style={crisp ? styles.crispPad : null}
        >
          {children}
        </View>
      </Animated.View>
    </View>
  );
};

/** The card's edge: clear crystal. The song's four corner colours (lightened — crystal is
 *  bright) in a diagonal blend, so each side carries the colour of the cover beside it; a soft
 *  white gloss across it; a bright hairline rim. See-through: the backdrop shows in it. */
const GlassEdge: React.FC<{ radius: number; colors?: [string, string, string, string] }> = ({
  radius,
  colors,
}) => {
  const key = (colors ?? []).join();
  const tint = useMemo(() => {
    const c = colors ?? ['#9AA0B4', '#C9CDD9', '#7C8296', '#B4B9C8'];
    return [
      // see-through: the backdrop behind the cover reads clearly through the edge
      glassTone(c[0], 0.24),
      glassTone(c[1], 0.15),
      glassTone(c[2], 0.24),
      glassTone(c[3], 0.15),
    ] as const;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <View style={[styles.slab, { borderRadius: radius }]}>
      <LinearGradient
        colors={tint}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* the gloss: light from the top-left, a quieter catch at the far corner */}
      <LinearGradient
        colors={['rgba(255,255,255,0.34)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0.12)']}
        locations={[0, 0.55, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  slabWrap: { position: 'absolute', left: -2, top: -2, right: -2, bottom: -2 },
  slab: {
    position: 'absolute',
    left: 2,
    top: 2,
    right: 2,
    bottom: 2,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    // a bright, thin rim: what tells clear glass from nothing at all
    borderColor: 'rgba(255,255,255,0.72)',
  },
  crispPad: { padding: 2, margin: -2 },
});
