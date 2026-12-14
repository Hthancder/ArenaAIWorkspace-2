// The cover is the lens, not a record with a metallic bezel. The album continues
// through the glass, at a different focal length around the very edge.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Platform, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import Svg, { Circle, Defs, LinearGradient as Light, Path, RadialGradient, Stop } from 'react-native-svg';
import { ArtworkImage, useArtworkUri } from '../ArtworkImage';
import { useMotionGain, useSvgId } from '../motion/TiltLayers';
import { useHolySic } from '../../context/HolySicContext';
import type { Track } from '../../types/music';

// The live player and studio sample must agree. In particular, a solid skin,
// pure black or a power-saving override wins over Liquid.
export function useLiquidGlass(selected: boolean) {
  const { prefs, ambient } = useHolySic();
  const [opaque, setOpaque] = useState(false);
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
  return selected && !opaque && prefs.enableBlur !== false && !prefs.pureBlack && !ambient.lowPower;
}

type Art = { track?: Track | null };

// Keep contours legible through the water. A single soft, stationary image
// underneath the whole player; no moving full-screen filters or palette guesses.
export const LiquidScene = React.memo(function LiquidScene({track, level, small, wide}: Art & {
  level: number; small?: boolean; wide?: boolean;
}) {
  const uri = useArtworkUri(track?.artworkUrl, track?.id);
  if (!uri || uri.startsWith('data:image/svg+xml')) return null;
  return (
    <View pointerEvents="none" testID="liquid-scene" style={[StyleSheet.absoluteFill, styles.clip]}>
      <Image source={{uri}} accessible={false} blurRadius={small ? 8 : 15}
        style={[styles.scene, {opacity: level}]} />
      <LinearGradient style={StyleSheet.absoluteFill} locations={[0, .12, .235, .38, .56, .81, .9, 1]}
        colors={['#080712cb', '#080712a5', wide ? '#0a081590' : '#0a08152c', '#0b071370', '#08061281', '#0806127a', '#060510a6', '#03030cc8']} />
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
          <Stop offset=".72" stopColor="#151426" stopOpacity={0}/>
          <Stop offset=".91" stopColor="#10091d" stopOpacity={.13}/>
          <Stop offset=".948" stopColor="#fff" stopOpacity={.015}/>
          <Stop offset=".981" stopColor="#fff" stopOpacity={.23}/>
          <Stop offset="1" stopColor="#fff" stopOpacity={.02}/>
        </RadialGradient>
        <Light id={rim} x1="12%" y1="15%" x2="88%" y2="85%">
          <Stop offset="0" stopColor="#fff" stopOpacity={.94}/>
          <Stop offset=".29" stopColor="#fff" stopOpacity={.13}/>
          <Stop offset=".72" stopColor="#fff" stopOpacity={.04}/>
          <Stop offset="1" stopColor="#fff" stopOpacity={.83}/>
        </Light>
        <Light id={glow} x1="0%" y1="0%" x2="27%" y2="93%">
          <Stop offset="0" stopColor="#fff" stopOpacity={.47}/>
          <Stop offset=".76" stopColor="#fff" stopOpacity={.02}/>
          <Stop offset="1" stopColor="#fff" stopOpacity={0}/>
        </Light>
      </Defs>
      <Circle cx="160" cy="160" r="159.25" fill={'url(#'+depth+')'} stroke={'url(#'+rim+')'} strokeWidth="1.5"/>
      <Path fill={'url(#'+glow+')'} d="M15 122C35 36 119 -8 195 12C95 18 64 95 15 122Z"/>
      <Path fill="#fff" opacity={.88} d="M34 73Q63 25 126 11C97 19 58 49 34 73Z"/>
      <Path fill="#fff" opacity={.66} d="M23 95Q24 87 31 80Q30 85 23 95Z"/>
      <Path fill="#fff" opacity={.52} d="M184 312C233 306 283 269 302 224C276 267 250 277 235 287Q210 306 184 312Z"/>
      <Path stroke="#fff" strokeOpacity={.46} strokeWidth="1.1" fill="none" d="M7 168C12 246 62 295 124 308"/>
    </Svg>
  );
});

export function Lens({size, track, children, glass, tilt, breathe}: Art & {
  size: number; glass: boolean; tilt?: Animated.Value; breathe?: boolean; children?: React.ReactNode;
}) {
  const uri = useArtworkUri(track?.artworkUrl, track?.id);
  const gain = useMotionGain();
  const phase = useRef(new Animated.Value(0)).current;
  const amount = useRef(new Animated.Value(0)).current;
  // One native phase for the entire water surface. Ease to rest on pause;
  // never leave a loop (or a spectrum listener) active in a hidden player.
  useEffect(() => {
    if (!tilt) {
      amount.setValue(0);
      return;
    }
    const driver = {useNativeDriver: Platform.OS !== 'web', isInteraction: false};
    const fade = Animated.timing(amount, {...driver, toValue: breathe ? gain : 0, duration: 300});
    const cycle = breathe ? Animated.loop(Animated.timing(phase, {
      ...driver, toValue: 1, duration: 14000, easing: Easing.linear,
    })) : undefined;
    if (cycle) phase.setValue(0);
    cycle?.start();
    fade.start();
    return () => { cycle?.stop(); fade.stop(); };
  }, [phase, amount, tilt, breathe, gain]);
  const {swell, offset, turn} = useMemo(() => {
    const tide = Animated.multiply(amount, phase.interpolate({
      inputRange: [0, .125, .25, .375, .5, .625, .75, .875, 1],
      outputRange: [0, .7, 1, .7, 0, -.7, -1, -.7, 0],
    }));
    const light = tilt ? Animated.add(tide, tilt) : tide;
    return {
      swell: [
        {scaleX: tide.interpolate({inputRange:[-1,1], outputRange:[.991,1.009]})},
        {scaleY: tide.interpolate({inputRange:[-1,1], outputRange:[1.009,.991]})},
      ],
      offset: Animated.multiply(light, size * .015),
      turn: light.interpolate({inputRange:[-1,1],outputRange:['-17deg','17deg']}),
    };
  }, [phase, amount, tilt, size]);
  const shape = {borderRadius: size / 2};
  const bend = glass && !!uri && !uri.startsWith('data:image/svg+xml');
  const diameter = bend ? size * .95 : size;
  return (
    <View testID="liquid-lens" pointerEvents="none" style={[styles.lens, shape, {width:size,height:size}]}>
      <Animated.View style={[StyleSheet.absoluteFill, shape, styles.clip, tilt && {transform:swell}]}>
        {bend && (
          <Animated.View style={[StyleSheet.absoluteFill, {opacity:.55, transform:[
            {scale:1.14}, {translateX:offset},
          ]}]}>
            <Image source={{uri}} accessible={false} blurRadius={1.5} style={StyleSheet.absoluteFill}/>
          </Animated.View>
        )}
        <View style={[StyleSheet.absoluteFill, shape, styles.clip, bend && {margin:size * .025}]}>
          <ArtworkImage trackId={track?.id} source={{uri:track?.artworkUrl}}
            fallbackSeed={track?.title} style={{width:diameter,height:diameter}}/>
        </View>
        {glass && (
          <Animated.View testID="liquid-light" style={[StyleSheet.absoluteFill, {transform:[{rotate:turn}]}]}>
            <Meniscus/>
          </Animated.View>
        )}
        {children}
      </Animated.View>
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
        {panel && <BlurView style={StyleSheet.absoluteFill} intensity={25} tint="systemUltraThinMaterialDark"/>}
        <LinearGradient style={StyleSheet.absoluteFill} start={{x:0,y:0}} end={{x:.62,y:1}}
          locations={panel ? [0,.08,.61,1] : [0,.34,.7,1]}
          colors={panel ? ['#ffffff27','#1311264f','#08071737','#04041913'] :
            play ? ['#ffffff71','#ffffff2f','#ffffff0c','#ffffff52'] :
              ['#ffffff38','#100e1b18','#100e1b13','#ffffff2e']} />
        {play ? <Meniscus/> : <View style={[StyleSheet.absoluteFill, shape, styles.edge]}/>}
      </>}
    </View>
  );
});

const styles = StyleSheet.create({
  clip: {overflow:'hidden'},
  scene: {position:'absolute',top:-32,bottom:-32,left:-32,right:-32},
  solid: {backgroundColor:'#222229'},
  lens: {shadowColor:'#090619',shadowRadius:16,shadowOpacity:.33,shadowOffset:{width:0,height:12}},
  edge: {borderWidth:1,borderColor:'#ffffff29',borderTopColor:'#ffffff7a',borderLeftColor:'#ffffff45'},
});
