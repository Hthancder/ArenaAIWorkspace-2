// HolySic Ambient Light — a YouTube "ambient mode" for music. The cover's real colours bleed
// out into the player: a soft room made from the artwork palette, and a glow
// shaped like the cover's colour layout (each corner glows its own colour) surrounds the art,
// and the light breathes with the bass. Changing songs crossfades the light over ~1 s.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, Ellipse, RadialGradient, Rect, Stop } from 'react-native-svg';
import { perfCount } from '../../services/perfProbe';
import { useOnScreen } from '../../services/appActivity';
import { audioEngine } from '../../services/audio/audioEngine';
import { useHolySic } from '../../context/HolySicContext';
import { getUi } from '../../theme/ui';
import { Tilt } from '../../services/motion/tilt';
import { SleeveLight } from './SleeveLight';
import type { SleeveLighting } from '../../services/artwork/sleeveLighting';
import { LowRes } from '../ui/LowRes';

export interface AmbientColors extends SleeveLighting {
  primary: string;
  secondary: string;
  dark: string;
  corners: [string, string, string, string];
}

let gradSeq = 0;
const useIds = (n: number) =>
  useMemo(() => Array.from({ length: n }, () => `amb${++gradSeq}`), [n]);

// ---------------------------------------------------------------- energy (breathing)

/**
 * 0..1 "light energy". Follows the real bass from the audio engine's spectrum when the platform
 * can tap PCM; otherwise a slow, natural breath. Calm when paused, steady when breathing is off.
 */
export function useAmbientEnergy(activeIn: boolean, breathing: boolean, isPlaying: boolean) {
  const active = useOnScreen() && activeIn;
  const energy = useRef(new Animated.Value(0.35)).current;
  // Everything here runs on the native driver: JS only picks a target ~30×/s from the real
  // spectrum, the UI thread does the easing at full frame rate.
  useEffect(() => {
    Animated.timing(energy, { toValue: 0.35, duration: 1, useNativeDriver: true }).start();
  }, [energy]);
  useEffect(() => {
    if (!active) return;
    const to = (v: number, ms: number, easing = Easing.out(Easing.quad)) =>
      Animated.timing(energy, { toValue: v, duration: ms, easing, useNativeDriver: true });
    if (!breathing || !isPlaying) {
      const settle = to(isPlaying ? 0.5 : 0.24, 700, Easing.inOut(Easing.quad));
      settle.start();
      return () => settle.stop();
    }
    let level = 0.35;
    let displayed = -1;
    let lastReal = 0;
    let lastPush = 0;
    let calm: Animated.CompositeAnimation | null = null;
    const startCalm = () => {
      if (calm) return;
      // no readable audio (e.g. HLS): a slow, calm breath — never a fake beat
      calm = Animated.loop(
        Animated.sequence([
          to(0.61, 2100, Easing.inOut(Easing.sin)),
          to(0.29, 2100, Easing.inOut(Easing.sin)),
        ])
      );
      calm.start();
    };
    const stopCalm = () => {
      if (!calm) return;
      calm.stop();
      calm = null;
      displayed = -1;
    };
    const unsub = audioEngine.subscribeSpectrum((b) => {
      const now = Date.now();
      lastReal = now;
      if (now - lastPush < 33) return;
      lastPush = now;
      stopCalm();
      // 32 real bands: the lowest ~20% (≈40–150 Hz) is the kick & bass line
      const nb = Math.max(1, Math.round(b.length * 0.2));
      let bass = 0;
      for (let i = 0; i < nb; i++) bass += b[i];
      bass /= nb;
      let all = 0;
      for (let i = 0; i < b.length; i++) all += b[i];
      all /= b.length || 1;
      const target = Math.min(1, bass * 0.85 + all * 0.35);
      // fast attack, slow release, like a light reacting to a kick drum. Smoothed here and sent
      // as one value (not a new native animation per event: that was 3 bridge calls each time)
      // Quantize only the visual update, not the smoothing state. Otherwise
      // a release step under .008 is lost forever, freezing on quiet music.
      level += (target - level) * (target > level ? .6 : .1);
      if (Math.abs(level - displayed) < .008) return;
      displayed = level;
      perfCount('anim:ambient');
      energy.setValue(level);
    });
    const watch = setInterval(() => {
      if (Date.now() - lastReal > 1200) startCalm();
    }, 600);
    if (Date.now() - lastReal > 1200) startCalm();
    return () => {
      clearInterval(watch);
      stopCalm();
      unsub();
    };
  }, [active, breathing, isPlaying, energy]);
  return energy;
}

// ---------------------------------------------------------------- crossfade

interface Layer<T> {
  key: string;
  value: T;
  op: Animated.Value;
}

/** Keeps the previous light on screen while the new one fades in over it. */
export function useCrossfade<T>(key: string, value: T, ms = 1000): Layer<T>[] {
  const valueRef = useRef(value);
  valueRef.current = value;
  const [layers, setLayers] = useState<Layer<T>[]>(() => [
    { key, value, op: new Animated.Value(1) },
  ]);
  const latest = useRef(layers[0]);
  useEffect(() => {
    const previous = latest.current;
    if (previous.key === key) {
      previous.op.setValue(1);
      setLayers(cur => cur.length === 1 ? cur : [previous]);
      return;
    }
    const next = { key, value: valueRef.current, op: new Animated.Value(ms>0?0:1) };
    latest.current = next;
    if(ms<=0){setLayers([next]);return;}
    previous.op.setValue(1);
    setLayers([previous, next]);
    const transition = Animated.timing(next.op, {
      toValue: 1, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true,
    });
    let active = true;
    transition.start(({ finished }) => {
      if (finished && active) setLayers(cur => cur[cur.length - 1] === next ? [next] : cur);
    });
    return () => { active = false; transition.stop(); };
  }, [key, ms]);
  return layers;
}

// Unlike opaque artwork, two transparent lights add up. Fade the old one
// out on the same clock, otherwise it flashes just before its removal. Keep
// the entire opacity branch on the small native surface, not the room.
function useLightLayers(key: string, colors: AmbientColors, ms: number,
  strength: number | Animated.AnimatedInterpolation<number>) {
  const layers = useCrossfade(key, colors, ms);
  return useMemo(() => {
    if (layers.length === 1) return [{ ...layers[0], op: strength }];
    const incoming = layers[1].op;
    const outgoing = incoming.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
    return [
      { ...layers[0], op: Animated.multiply<number>(outgoing, strength) },
      { ...layers[1], op: Animated.multiply<number>(incoming, strength) },
    ];
  }, [layers, strength]);
}

export const canShowImage = (uri: string) =>
  !!uri && (Platform.OS === 'web' || !uri.startsWith('data:image/svg'));

// ---------------------------------------------------------------- colour lobes

/** Soft radial lobes in the cover's corner colours — the shape of YouTube's glow. */
export const Lobes: React.FC<{
  colors: AmbientColors;
  strength: number;
  spread?: number;
  /** breathing etc. — applied inside, on the low-resolution box (see LowRes) */
  opacity?: number | Animated.AnimatedInterpolation<number>;
}> = React.memo(({ colors, strength, spread = 1, opacity }) => {
  const ids = useIds(5);
  const [tl, tr, bl, br] = colors.corners;
  const lobe = (id: string, c: string, o: number) => (
    <RadialGradient id={id} cx="50%" cy="50%" rx="50%" ry="50%" fx="50%" fy="50%">
      <Stop offset="0" stopColor={c} stopOpacity={Math.min(1, o * strength)} />
      <Stop offset="0.45" stopColor={c} stopOpacity={Math.min(1, o * strength * 0.45)} />
      <Stop offset="1" stopColor={c} stopOpacity={0} />
    </RadialGradient>
  );
  const r = 34 * spread;
  // pure gradients: drawn at low resolution and scaled up (1/16 of the bitmap memory)
  return (
    <LowRes opacity={opacity}>
      <Svg width="100%" height="100%" viewBox="-25 -25 150 150" preserveAspectRatio="none">
        <Defs>
          {lobe(ids[0], colors.primary, 0.75)}
          {lobe(ids[1], tl, 0.9)}
          {lobe(ids[2], tr, 0.9)}
          {lobe(ids[3], bl, 0.9)}
          {lobe(ids[4], br, 0.9)}
        </Defs>
        <Ellipse cx="50" cy="50" rx={r * 1.25} ry={r * 1.25} fill={`url(#${ids[0]})`} />
        <Ellipse cx="30" cy="30" rx={r} ry={r} fill={`url(#${ids[1]})`} />
        <Ellipse cx="70" cy="30" rx={r} ry={r} fill={`url(#${ids[2]})`} />
        <Ellipse cx="30" cy="70" rx={r} ry={r} fill={`url(#${ids[3]})`} />
        <Ellipse cx="70" cy="70" rx={r} ry={r} fill={`url(#${ids[4]})`} />
      </Svg>
    </LowRes>
  );
});

// ---------------------------------------------------------------- tilt drift

/** translate with the motion-effect tilt (its own node, never mixed with the energy values) */
function useDrift(amount: number) {
  return useMemo(
    () =>
      amount
        ? {
            transform: [
              { translateX: Animated.multiply(Tilt.x, amount) },
              { translateY: Animated.multiply(Tilt.y, amount) },
            ],
          }
        : null,
    [amount]
  );
}

// ---------------------------------------------------------------- full-screen backdrop

type RoomFocus = 'sleeve' | 'words' | 'utility';

/** Two soft fields, drawn once per palette instead of blurring a second cover.
 *  The baseline is dark and constant when the colour changes; only light
 *  belongs to the art, neither the lyrics stage nor the transport text. */
const RoomFields=React.memo(({colors, level, wide, focus}:{
  colors:AmbientColors;level:number;wide:boolean;focus:RoomFocus;
})=>{
  const ids=useIds(2);
  const sleeve=focus==='sleeve';
  const words=focus==='words';
  const far=wide?29:50;
  const upper=wide ? 33 : sleeve ? 35 : 24;
  // A distant wash in the album palette, distinct from the immediate
  // contour light. Do not relight the transport or the reading pane.
  const key = colors.corners[0];
  const bounce = colors.corners[3];
  const strength=level*(sleeve ? .38 : words ? .32 : .23);
  return <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
    <Defs>
      <RadialGradient id={ids[0]} cx="50%" cy="50%" rx="50%" ry="50%">
        <Stop offset="0" stopColor={key} stopOpacity={strength}/>
        <Stop offset=".44" stopColor={key} stopOpacity={strength*.64}/>
        <Stop offset="1" stopColor={key} stopOpacity={0}/>
      </RadialGradient>
      <RadialGradient id={ids[1]} cx="50%" cy="50%" rx="50%" ry="50%">
        <Stop offset="0" stopColor={bounce} stopOpacity={strength*.72}/>
        <Stop offset=".49" stopColor={bounce} stopOpacity={strength*.4}/>
        <Stop offset="1" stopColor={bounce} stopOpacity={0}/>
      </RadialGradient>
    </Defs>
    <Ellipse cx={far-(wide?2:18)} cy={upper} rx={wide?34:63} ry={sleeve?53:45} fill={"url(#"+ids[0]+")"}/>
    <Ellipse cx={far+(wide?4:27)} cy={sleeve?53:49} rx={wide?27:46} ry={sleeve?43:34} fill={"url(#"+ids[1]+")"}/>
  </Svg>;
});

/** Only the uncovered artwork pane uses live light motion. The quieter views
 *  still follow album colours without adding a time/spectrum subscriber. */
export const AmbientBackdrop: React.FC<{
  colors: AmbientColors;
  level: number;
  energy: Animated.Value;
  focus: RoomFocus;
  wide: boolean;
  still?: boolean;
  drift?: number;
  rest?: boolean;
}> = React.memo(({colors, level, energy, focus, wide, still, drift = 0, rest = false}) => {
  const moving = focus==='sleeve' && !still && !rest;
  const light = useMemo(() => energy.interpolate({inputRange:[0,1],outputRange:[.77,1]}),[energy]);
  const layers = useLightLayers(colors.corners.join('|'), colors, still || rest ? 0 : 330, moving ? light : 1);
  const driftStyle = useDrift(moving ? drift : 0);
  return <View pointerEvents="none" testID="player-light-room"
      style={[StyleSheet.absoluteFill,{overflow:'hidden',backgroundColor:'#0a0a10'}]}>
    <Animated.View style={[StyleSheet.absoluteFill,driftStyle]}>
      {layers.map(layer => <LowRes key={layer.key} opacity={layer.op}>
        <RoomFields colors={layer.value} level={level} wide={wide} focus={focus}/>
      </LowRes>)}
    </Animated.View>
    {wide
      ? <LinearGradient colors={['#08090b00','#08090b23','#08090bc0']} locations={[0,.53,1]}
          start={{x:0,y:.5}} end={{x:1,y:.5}} style={StyleSheet.absoluteFill}/>
      : <LinearGradient colors={['#08090b00','#08090b19','#08090bed']} locations={[0,.61,1]}
          style={StyleSheet.absoluteFill}/>}
  </View>;
});

// ---------------------------------------------------------------- glow around the cover

/** Wraps the cover art and lets its colours glow around it, breathing with the music. */
export const CoverGlow: React.FC<{
  colors: AmbientColors;
  level: number;
  energy: Animated.Value;
  size: number;
  children: React.ReactNode;
  style?: ViewStyle;
  still?: boolean;
  /** motion effects: points the glow drifts with the tilt — it sits behind the cover */
  drift?: number;
}> = ({ colors, level, energy, size, children, style, still, drift = 0 }) => {
  return (
    <View style={style}>
      {level > 0 && <Aura {...{ colors, level, energy, size, still, drift }} />}
      {children}
    </View>
  );
};

// Mount only the light, never a second photograph. With the effect off there
// are no invisible transitions or energy subscriptions on a song change.
const Aura = React.memo(function Aura({ colors, level, energy, size, still, drift }: {
  colors: AmbientColors; level: number; energy: Animated.Value; size: number;
  still?: boolean; drift: number;
}) {
  const motion = useOnScreen() && !still;
  const key = colors.rim ? colors.rim.join()+'|'+colors.rimY : [colors.primary, colors.secondary, ...colors.corners].join();
  const driftStyle = useDrift(motion ? drift : 0);
  const opacity = useMemo(() => energy.interpolate({
    inputRange: [0, .12, 1], outputRange: [.57, .72, 1],
  }), [energy]);
  const scale = useMemo(() => energy.interpolate({
    inputRange: [0, .12, 1], outputRange: [.98, 1.01, 1.075],
  }), [energy]);
  const layers = useLightLayers(key, colors, motion ? 420 : 0, motion ? opacity : .78);
  const x = -size * .38;
  const y = -size * .235;
  return (
    <Animated.View pointerEvents="none" testID="player-cover-light"
      style={[{ position: 'absolute', left:x, top:y, right:x, bottom:y }, driftStyle]}>
      <Animated.View style={[StyleSheet.absoluteFill, motion && { transform: [{ scale }] }]}>
        {layers.map(l => (
          <LowRes key={l.key} opacity={l.op}>
            <SleeveLight colors={l.value} level={level} />
          </LowRes>
        ))}
      </Animated.View>
    </Animated.View>
  );
});

// ---------------------------------------------------------------- spill (mini player / Home)

const Band = React.memo(function Band({ colors, level, opacity }: {
  colors: AmbientColors; level: number; opacity: number | Animated.AnimatedInterpolation<number>;
}) {
  const ids = useIds(4);
  return (
    <LowRes opacity={opacity}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          {colors.corners.map((c, i) => (
            <RadialGradient key={i} id={ids[i]} cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0" stopColor={c} stopOpacity={0.75 * level} />
              <Stop offset="1" stopColor={c} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {[colors.corners[0], colors.corners[2], colors.corners[1], colors.corners[3]].map(
          (_, i) => (
            <Ellipse
              key={i}
              cx={[14, 38, 62, 86][i]}
              cy={50}
              rx={30}
              ry={50}
              fill={`url(#${ids[[0, 2, 1, 3][i]]})`}
            />
          )
        )}
      </Svg>
    </LowRes>
  );
});

const Wash: React.FC<{ colors: AmbientColors; level: number }> = ({ colors, level }) => {
  const ids = useIds(1);
  // the wash fades into the page background (light or dark UI)
  const ui = getUi();
  const fade = ui.bg;
  return (
    <>
      <Lobes colors={colors} strength={(ui.scheme === 'light' ? 0.42 : 0.6) * level} spread={1.5} />
      <LowRes>
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
          <Defs>
            <RadialGradient id={ids[0]} cx="50%" cy="0%" rx="85%" ry="100%">
              <Stop offset="0" stopColor={fade} stopOpacity={0} />
              <Stop offset="0.7" stopColor={fade} stopOpacity={0.6} />
              <Stop offset="1" stopColor={fade} stopOpacity={1} />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${ids[0]})`} />
        </Svg>
      </LowRes>
    </>
  );
};

/** Static, cheap light spill behind a surface (mini player) or across the top of a screen. */
export const AmbientSpill: React.FC<{
  colors: AmbientColors;
  level: number;
  style?: ViewStyle;
  still?: boolean;
  /** 'band' = wide strip (mini player), 'wash' = top-of-screen wash fading downwards */
  variant?: 'band' | 'wash';
}> = ({ colors, level, style, still, variant = 'band' }) => {
  // A queue change can reach the mini player while a larger sheet covers
  // it. Adopt the new palette without animating behind that sheet.
  const key = (variant === 'band' ? '' : colors.primary) + '|' + colors.corners.join();
  const layers = useLightLayers(key, colors, still ? 0 : 420, 1);
  return (
    <View pointerEvents="none" style={style}>
      {layers.map(l => variant === 'band' ?
        <Band key={l.key} colors={l.value} level={level} opacity={l.op}/> :
        <Animated.View key={l.key} style={[StyleSheet.absoluteFill, { opacity: l.op }]}>
          <Wash colors={l.value} level={level} />
        </Animated.View>
      )}
    </View>
  );
};

// ---------------------------------------------------------------- colours hook

/** Ambient colours for the current song: the real cover colours, or the palette as fallback. */
export function useAmbientColors(): AmbientColors {
  const { artColors, darkPalette: palette } = useHolySic();
  return useMemo(() => {
    if (artColors) return artColors;
    const m = palette.appleMesh;
    return {
      primary: palette.seed,
      secondary: m[1],
      dark: palette.surface,
      corners: [m[0], m[1], m[2], palette.seed],
    };
  }, [artColors, palette]);
}
