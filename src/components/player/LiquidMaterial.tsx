import type {MotionLevel} from '../../services/ui/sceneMotion';
// Liquid is one exact cover behind a clear meniscus. Only its specular light
// moves. Don't simulate refraction by drawing a blurred copy of the cover.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import Svg, { Circle, Defs, Ellipse, LinearGradient as Light, Path, RadialGradient, Stop } from 'react-native-svg';
import { ArtworkImage, useArtworkUri } from '../ArtworkImage';
import { useMotionGain, useSvgId } from '../motion/TiltLayers';
import { useAppActive } from '../../services/appActivity';
import { cachedArtworkColors } from '../../services/artwork/artworkColors';
import { mix } from '../../theme/colorMath';
import { LowRes } from '../ui/LowRes';
import { SleeveFace } from './SleeveFace';
import { useArtworkReveal } from './useArtworkReveal';
import { useHolySic } from '../../context/HolySicContext';
import type { Track } from '../../types/music';

// The live player and studio sample must agree. In particular, a solid skin,
// pure black or a power-saving override wins over Liquid.
export function useLiquidGlass(selected: boolean) {
  const { prefs, ambient } = useHolySic();
  const [opaque, setOpaque] = useState<boolean | null>(() => Platform.OS === 'ios' ? null :
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? !!window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches : false);
  useEffect(() => {
    if (!selected) return;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const q = window.matchMedia?.('(prefers-reduced-transparency: reduce)');
      if (!q) return;
      const changed = () => setOpaque(q.matches);
      changed();
      q.addEventListener?.('change', changed);
      return () => q.removeEventListener?.('change', changed);
    }
    if (Platform.OS !== 'ios') return;
    let waiting = true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then(value => {
      if (waiting) setOpaque(value);
    }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', value => {
      waiting = false;
      setOpaque(value);
    });
    return () => { waiting = false; sub.remove(); };
  }, [selected]);
  return selected && opaque === false && prefs.enableBlur !== false && !prefs.pureBlack && !ambient.lowPower;
}

type Art = { track?: Track | null };

// Broad, static album light. Reuse the app's sampled colors if available; never
// add a second lookup/fetch or blur the sharp image across the entire viewport.
export const LiquidScene = React.memo(function LiquidScene({track, level, small, wide}: Art & {
  level: number; small?: boolean; wide?: boolean;
}) {
  useHolySic(); // re-render when the app's single sampler finishes
  const uri = useArtworkUri(track?.artworkUrl, track?.id,track??undefined);
  const warmId = useSvgId('liquidWarm');
  const coolId = useSvgId('liquidCool');
  if (!uri || uri.startsWith('data:image/svg') || level <= 0) return null;
  // Older palettes may keep the previous song's colors. Use only this URI's
  // completed palette, with a quiet water tone while the sample is unavailable.
  const matched = cachedArtworkColors(uri);
  const warm = matched ? mix(matched.corners[0], '#b2c2d2', .22) : '#7289a3';
  const cool = matched ? mix(matched.corners[3], '#438f9b', .24) : '#2d6a80';
  const strength = Math.min(1, level) * (small ? .62 : .84);
  return (
    <View pointerEvents="none" testID="liquid-scene" style={StyleSheet.absoluteFill}>
      <LinearGradient style={StyleSheet.absoluteFill} locations={[0, .42, 1]}
        colors={['#20232e','#111a24','#070b15']} />
      <LowRes>
        <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
          <Defs>
            <RadialGradient id={warmId} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={warm} stopOpacity={strength*.39}/>
              <Stop offset=".53" stopColor={warm} stopOpacity={strength*.20}/>
              <Stop offset="1" stopColor={warm} stopOpacity={0}/>
            </RadialGradient>
            <RadialGradient id={coolId} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={cool} stopOpacity={strength*.57}/>
              <Stop offset=".48" stopColor={cool} stopOpacity={strength*.31}/>
              <Stop offset="1" stopColor={cool} stopOpacity={0}/>
            </RadialGradient>
          </Defs>
          <Ellipse cx={wide?23:43} cy={wide?30:22} rx={wide?39:69} ry="52" fill={`url(#${warmId})`}/>
          <Ellipse cx={wide?41:62} cy={wide?70:54} rx={wide?51:69} ry="49" fill={`url(#${coolId})`}/>
        </Svg>
      </LowRes>
    </View>
  );
});

// Static Fresnel falloff plus two pools of light caught in a curved surface.
// The middle stays optically clear, including during the final lyric/cover effect.
const Meniscus = React.memo(function Meniscus() {
  const depth = useSvgId('waterDepth');
  const rim = useSvgId('waterRim');
  const glow = useSvgId('waterLight');
  return (
    <Svg width="100%" height="100%" viewBox="0 0 320 320">
      <Defs>
        <RadialGradient id={depth} cx="50%" cy="50%" r="50%">
          <Stop offset=".82" stopColor="#151426" stopOpacity={0}/>
          <Stop offset=".933" stopColor="#10091d" stopOpacity={.08}/>
          <Stop offset=".965" stopColor="#fff" stopOpacity={0}/>
          <Stop offset=".989" stopColor="#eefaff" stopOpacity={.19}/>
          <Stop offset="1" stopColor="#fff" stopOpacity={.035}/>
        </RadialGradient>
        <Light id={rim} x1="12%" y1="15%" x2="88%" y2="85%">
          <Stop offset="0" stopColor="#f5fbff" stopOpacity={.76}/>
          <Stop offset=".29" stopColor="#fff" stopOpacity={.13}/>
          <Stop offset=".72" stopColor="#fff" stopOpacity={.04}/>
          <Stop offset="1" stopColor="#e5f9ff" stopOpacity={.63}/>
        </Light>
        <Light id={glow} x1="0%" y1="0%" x2="27%" y2="93%">
          <Stop offset="0" stopColor="#eaf5ff" stopOpacity={.37}/>
          <Stop offset=".76" stopColor="#fff" stopOpacity={.02}/>
          <Stop offset="1" stopColor="#fff" stopOpacity={0}/>
        </Light>
      </Defs>
      <Circle cx="160" cy="160" r="159.25" fill={'url(#'+depth+')'} stroke={'url(#'+rim+')'} strokeWidth="1.25"/>
      <Path fill={'url(#'+glow+')'} d="M15 122C35 36 119 -8 195 12C95 18 64 95 15 122Z"/>
      <Path fill="#fff" opacity={.72} d="M34 73Q63 25 126 11C97 19 58 49 34 73Z"/>
      <Path fill="#fff" opacity={.53} d="M23 95Q24 87 31 80Q30 85 23 95Z"/>
      <Path fill="#fff" opacity={.39} d="M184 312C233 306 283 269 302 224C276 267 250 277 235 287Q210 306 184 312Z"/>
      <Path stroke="#fff" strokeOpacity={.33} strokeWidth="1.1" fill="none" d="M7 168C12 246 62 295 124 308"/>
    </Svg>
  );
});

type LensProps = Art & {
  size: number; glass: boolean; tilt?: Animated.Value; breathe?: boolean;
  motion?: boolean; level?:MotionLevel; vi?: boolean; children?: React.ReactNode;
};

export function Lens(props: LensProps) {
  const uri = useArtworkUri(props.track?.artworkUrl, props.track?.id,props.track??undefined);
  return <ExactLens key={JSON.stringify([props.track?.id,uri])} {...props} uri={uri}/>;
}

function ExactLens({size, track, children, glass, tilt, breathe, motion=true, level, vi=true, uri}: LensProps & {uri:string}) {
  const gain = useMotionGain();
  const awake = useAppActive();
  const {ready, unavailable, showMatte, appearance, loaded, failed} = useArtworkReveal({uri,motion:level === undefined ? motion : level!=='off',level});
  const phase = useRef(new Animated.Value(0)).current;
  const amount = useRef(new Animated.Value(0)).current;
  const glint = glass && motion && ready && !!tilt && gain > 0 && awake;
  // One small specular plane moves. The cover's pixels and crop never swell
  // or wash over the controls; no idle loop on fallback or hidden artwork.
  useEffect(() => {
    if (!glint) {
      amount.setValue(0);
      return;
    }
    const driver = {useNativeDriver: Platform.OS !== 'web', isInteraction: false};
    const fade = Animated.timing(amount, {...driver, toValue: breathe ? gain : 0, duration: 260});
    const cycle = breathe ? Animated.loop(Animated.timing(phase, {
      ...driver, toValue: 1, duration: 14000, easing: Easing.linear,
    })) : undefined;
    if (cycle) phase.setValue(0);
    cycle?.start();
    fade.start();
    return () => { cycle?.stop(); fade.stop(); };
  }, [phase, amount, glint, breathe, gain]);
  const turn = useMemo(() => {
    if (!tilt || !glint) return '0deg';
    const tide = Animated.multiply(amount, phase.interpolate({
      inputRange: [0, .125, .25, .375, .5, .625, .75, .875, 1],
      outputRange: [0, .7, 1, .7, 0, -.7, -1, -.7, 0],
    }));
    return Animated.add(Animated.multiply(tide,.55),tilt)
      .interpolate({inputRange:[-1,1],outputRange:['-13deg','13deg'],extrapolate:'clamp'});
  }, [phase, amount, tilt, glint]);

  const shape = {borderRadius: size / 2};
  const title = track?.title || (vi ? 'Bài hát' : 'Track');
  const missing = !uri || unavailable;
  return (
    <View testID="liquid-lens" pointerEvents="none" style={[styles.lens, shape, {width:size,height:size}]}>
      <View style={[StyleSheet.absoluteFill, shape, styles.clip]}>
        {missing ? <SleeveFace side={size} seed={track?.id||title} id="liquid-sleeve-unavailable"/> : <>
          {showMatte && <SleeveFace side={size} waiting id="liquid-sleeve-matte"/>}
          <Animated.View testID="liquid-sleeve-image" style={[StyleSheet.absoluteFill,{opacity:appearance}]}>
            <ArtworkImage trackId={track?.id} recording={track??undefined} source={{uri}} fallbackSeed={title}
              onLoad={loaded} onError={failed} fadeDuration={0} accessible={false} style={StyleSheet.absoluteFill}/>
          </Animated.View>
        </>}
        {glass && (
          <Animated.View testID="liquid-light" style={[StyleSheet.absoluteFill, {transform:[{rotate:turn}]}]}>
            <Meniscus/>
          </Animated.View>
        )}
        {children}
      </View>
    </View>
  );
}

// Only the transport needs a live blur. The smaller buttons catch light from
// the already-soft scenery, with no second stack of UIVisualEffectViews.
export const LiquidGlass = React.memo(function LiquidGlass({radius, glass, panel, play}: {
  radius: number; glass: boolean; panel?: boolean; play?: boolean;
}) {
  const shape = {borderRadius: radius};
  return (
    <View pointerEvents="none" testID={panel ? 'liquid-panel' : undefined}
      style={[StyleSheet.absoluteFill, styles.clip, shape, !glass && styles.solid]}>
      {glass && <>
        {panel && <BlurView style={StyleSheet.absoluteFill} intensity={19} tint="systemUltraThinMaterialDark"/>}
        <LinearGradient style={StyleSheet.absoluteFill} start={{x:0,y:0}} end={{x:.62,y:1}}
          locations={panel ? [0,.08,.61,1] : [0,.34,.7,1]}
          colors={panel ? ['#ffffff22','#15212646','#0b162038','#07111c36'] :
            play ? ['#ecfaff52','#e0f7ff25','#c0eeff0b','#e0ffff3c'] :
              ['#ffffff38','#100e1b18','#100e1b13','#ffffff2e']} />
        {play ? <Meniscus/> : <View style={[StyleSheet.absoluteFill, shape, styles.edge]}/>}
      </>}
    </View>
  );
});

const styles = StyleSheet.create({
  clip: {overflow:'hidden'},
  solid: {backgroundColor:'#222229'},
  lens: {shadowColor:'#090619',shadowRadius:16,shadowOpacity:.33,shadowOffset:{width:0,height:12}},
  edge: {borderWidth:1,borderColor:'#ffffff29',borderTopColor:'#ffffff7a',borderLeftColor:'#ffffff45'},
});
