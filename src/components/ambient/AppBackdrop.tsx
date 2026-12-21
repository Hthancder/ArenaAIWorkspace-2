// What sits behind the tabs (Home · Search · Library · HolySic). Settings › Background & effects.
//
//  plain       the normal page colour (nothing is drawn)
//  color       a colour / two-colour gradient the user picked (kept readable on light & dark)
//  artwork     the page takes the colours of the playing song, crossfading on every change
//  ambient     the blurred cover glows across the top of every screen, breathing with the bass
//  visualizer  song-coloured page + a soft spectrum along the bottom
//  media       your own photo / GIF / video, framed and styled in the background editor
//
// Performance: one layer under all tabs (not per screen). Motion is opacity / transform on the
// native driver; nothing re-renders per audio frame. While the full player is open, the app is
// in the background, Low Power Mode is on or "react to music" is off, everything is still.

import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { Animated, Image, Platform, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BACKDROP_COLORS } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { backgroundTone, mix, isHex, withAlpha } from '../../theme/colorMath';
import { useUi, UiScheme } from '../../theme/ui';
import { useBackdropEditorTarget } from '../../services/backdrop/editorTarget';
import { useArtworkUri } from '../ArtworkImage';
import {
  AmbientColors,
  Lobes,
  canShowImage,
  useAmbientColors,
  useAmbientEnergy,
  useCrossfade,
} from './AmbientLight';
import { SpectrumBars, useSpectrumBars } from './SpectrumBars';
import { MediaBackdrop } from './MediaBackdrop';
import { useMotionReach, useTilt } from '../motion/TiltLayers';
import { perfCount } from '../../services/perfProbe';
import { useAppActive, useOnScreen } from '../../services/appActivity';

const STRENGTH = { low: 0.55, medium: 0.8, high: 1 } as const;

/** a BACKDROP_COLORS id (follows light / dark) or a #hex, as a readable page tone */
export function resolveBackdropColor(value: string, scheme: UiScheme): string | null {
  if (!value) return null;
  const preset = BACKDROP_COLORS.find((c) => c.id === value);
  if (preset) return scheme === 'light' ? preset.light : preset.dark;
  return isHex(value) ? backgroundTone(value, scheme) : null;
}

/** App in the foreground (no animation work in the background) — shared store */
export { useAppActive };

export const AppBackdrop: React.FC<{covered?:boolean}> = ({covered}) => {
  perfCount('render:Backdrop');
  const { prefs, currentTrack, isPlaying, isPlayerOpen, ambient, collectionTarget, palette } =
    useHolySic();
  const ui = useUi();
  const colors = useAmbientColors();
  const appActive = useOnScreen();

  const mode = prefs.pureBlack ? 'plain' : prefs.appBackdrop || 'plain';
  const s = STRENGTH[prefs.appBgStrength] ?? 0.8;
  const editor = useBackdropEditorTarget();
  const visible=appActive&&!covered&&!isPlayerOpen&&!collectionTarget&&!editor;
  const quiet=ambient.reduceMotion||ambient.lowPower||prefs.motionFx==='off';
  const live=visible&&!quiet&&prefs.appBgReactive;
  const artUri=useArtworkUri(mode==='ambient'?currentTrack?.artworkUrl:undefined,mode==='ambient'?currentTrack?.id:undefined,mode==='ambient'?currentTrack??undefined:undefined);
  const lastSeen=useRef<{artUri:string;colors:AmbientColors}|null>(null);
  useLayoutEffect(()=>{
    if(visible)lastSeen.current={artUri,colors};
  },[visible,artUri,colors]);
  // Leave the last drawn picture in place as the modal moves. Behind an
  // opaque screen, don't decode the next cover or run its blend. Revealing
  // the app then transitions from this same picture, without a black flash.
  const painted=visible?{artUri,colors}:lastSeen.current;
  const media = mode === 'media' ? prefs.appBgMedia : null;
  // Large decor has no work while the player, collection or local library covers it.
  const mediaSeen=!!media&&visible;
  // the bass "energy" only matters for the glowing modes (and the photo's "beat pulse")
  const energy = useAmbientEnergy(
    (live && (mode === 'artwork' || mode === 'ambient')) ||
      (mediaSeen && media?.motion === 'pulse' && !quiet),
    true,
    isPlaying
  );
  const bars = useSpectrumBars(
    28,
    live && mode === 'visualizer',
    isPlaying,
    30
  );

  // motion effects: your picture drifts behind the tabs like an iOS "Perspective" wallpaper
  const tilt = useTilt(
    mediaSeen && !quiet && prefs.motionBackdrop !== false && mode === 'media'
  );
  // a wide tilt range: the picture travels further (MediaBackdrop sizes itself for it)
  const travel = useMotionReach();

  if (mode === 'plain') return null;

  if (mode === 'media') {
    if (!media) return null;
    return (
      <MediaBackdrop
        media={media}
        active={mediaSeen && !ambient.lowPower}
        scheme={ui.scheme}
        bg={ui.bg}
        accent={palette.accent}
        energy={energy}
        isPlaying={isPlaying}
        reduceMotion={quiet}
        parallax={tilt.on ? Math.round(14 * travel) : 0}
      />
    );
  }

  if (mode === 'color') {
    const c1 = resolveBackdropColor(prefs.appBgColor, ui.scheme) ?? ui.bg;
    const c2 = resolveBackdropColor(prefs.appBgColor2, ui.scheme);
    const top = mix(ui.bg, c1, 0.45 + 0.55 * s);
    const bottom = c2 ? mix(ui.bg, c2, 0.45 + 0.55 * s) : mix(ui.bg, c1, 0.25 + 0.35 * s);
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <LinearGradient
          colors={[top, bottom]}
          start={{ x: 0.15, y: 0 }}
          end={{ x: 0.85, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </View>
    );
  }

  return (
    <View pointerEvents="none" testID="app-album-backdrop" style={[StyleSheet.absoluteFill,{overflow:'hidden'}]}>
      <SongWash
        colors={painted?.colors??colors}
        scheme={ui.scheme}
        bg={ui.bg}
        strength={mode === 'visualizer' ? s * 0.7 : mode === 'ambient' ? s * 0.45 : s}
        still={quiet||!visible}
      />
      {painted && mode === 'ambient' && (
        <CoverFlood
          uri={painted.artUri}
          colors={painted.colors}
          scheme={ui.scheme}
          bg={ui.bg}
          strength={s}
          energy={energy}
          still={quiet||!visible}
          live={!!live}
        />
      )}
      {painted && mode === 'artwork' && (
        <TopGlow colors={painted.colors} scheme={ui.scheme} strength={s} energy={energy} still={quiet||!visible} live={!!live} />
      )}
      {visible && mode === 'visualizer' && (
        <VisualizerBand
          values={bars}
          colors={colors}
          scheme={ui.scheme}
          strength={s}
          variant={prefs.appBgVisualizer || 'mirror'}
        />
      )}
    </View>
  );
};

/** The page takes the song's colours: deep tones at the top melting into the page colour. */
const SongWash: React.FC<{
  colors: AmbientColors;
  scheme: UiScheme;
  bg: string;
  strength: number;
  still: boolean;
}> = React.memo(({ colors, scheme, bg, strength, still }) => {
  const key = `${colors.primary}|${colors.secondary}|${scheme}|${strength}`;
  const layers = useCrossfade(key, { colors, scheme, bg, strength }, still?0:460);
  return (
    <>
      {layers.map((l) => {
        const v = l.value;
        const a = backgroundTone(v.colors.primary, v.scheme);
        const b = backgroundTone(v.colors.secondary, v.scheme);
        const top = mix(v.bg, a, 0.35 + 0.65 * v.strength);
        const mid = mix(v.bg, b, 0.2 + 0.45 * v.strength);
        const low = mix(v.bg, a, 0.12 * v.strength);
        return (
          <Animated.View key={l.key} style={[StyleSheet.absoluteFill, { opacity: l.op }]}>
            <LinearGradient
              colors={[top, mid, low]}
              locations={[0, 0.5, 1]}
              start={{ x: 0.1, y: 0 }}
              end={{ x: 0.9, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        );
      })}
    </>
  );
});

/** A soft light at the top of the page in the cover's colours, breathing with the bass. */
const TopGlow: React.FC<{
  colors: AmbientColors;
  scheme: UiScheme;
  strength: number;
  energy: Animated.Value;
  still:boolean;
  live:boolean;
}> = ({ colors, scheme, strength, energy, still, live }) => {
  const layers = useCrossfade(`${colors.primary}|${colors.corners.join()}`, colors, still?0:460);
  const opacity = live ? energy.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) : .72;
  const k = (scheme === 'light' ? 0.32 : 0.5) * strength;
  return (
    <View style={styles.topGlow}>
      {layers.map((l) => (
        <Animated.View key={l.key} style={[StyleSheet.absoluteFill, { opacity: l.op }]}>
          {/* breathing on the lobes' small box (a cheap offscreen pass), not on this big one */}
          <Lobes colors={l.value} strength={k} spread={1.5} opacity={opacity} />
        </Animated.View>
      ))}
    </View>
  );
};

/** Ambient: the blurred cover floods the top of every screen and fades into the page. */
const CoverFlood: React.FC<{
  uri: string;
  colors: AmbientColors;
  scheme: UiScheme;
  bg: string;
  strength: number;
  energy: Animated.Value;
  still: boolean;
  live:boolean;
}> = ({ uri, colors, scheme, bg, strength, energy, still, live }) => {
  const layers = useCrossfade(`${uri}|${colors.primary}`, { uri, colors }, still?0:460);
  const breathe = live ? energy.interpolate({ inputRange: [0, 1], outputRange: [0.66, 1] }) : .8;
  const scale = live ? energy.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] }) : 1;
  const light = scheme === 'light';
  return (
    <>
      {layers.map((l) => (
        <Animated.View key={l.key} style={[StyleSheet.absoluteFill, { opacity: l.op }]}>
          {canShowImage(l.value.uri) && (
            <Image
              source={{ uri: l.value.uri }}
              testID="app-ambient-cover"
              blurRadius={Platform.OS === 'web' ? 44 : 38}
              resizeMode="cover"
              fadeDuration={0}
              style={[styles.flood, { opacity: (light ? 0.32 : 0.46) * strength }]}
            />
          )}
          <Animated.View style={[styles.topGlow, { transform: [{ scale }] }]}>
            <Lobes
              colors={l.value.colors}
              strength={(light ? 0.4 : 0.75) * strength}
              spread={1.6}
              opacity={breathe}
            />
          </Animated.View>
        </Animated.View>
      ))}
      {/* legibility: the light lives at the top; lists and text below sit on the page colour */}
      <LinearGradient
        colors={[
          withAlpha(bg, light ? 0.25 : 0.1),
          withAlpha(bg, light ? 0.7 : 0.55),
          withAlpha(bg, 0.94),
        ]}
        locations={[0, 0.35, 0.67]}
        style={StyleSheet.absoluteFill}
      />
    </>
  );
};

/** Visualizer: a soft spectrum in the song's colours along the bottom of the page. */
const VisualizerBand: React.FC<{
  values: Animated.Value[];
  colors: AmbientColors;
  scheme: UiScheme;
  strength: number;
  variant: 'bars' | 'mirror' | 'wave';
}> = ({ values, colors, scheme, strength, variant }) => {
  const palette = useMemo(() => {
    const [tl, tr, bl, br] = colors.corners;
    const seq = [bl, tl, colors.primary, tr, br];
    // on the light UI the bars are deepened a touch so they read on a pale page
    return seq.map((c) => (scheme === 'light' ? mix(c, '#000000', 0.15) : c));
  }, [colors, scheme]);
  const opacity = (scheme === 'light' ? 0.22 : 0.3) * (0.6 + 0.4 * strength);
  return (
    <SpectrumBars
      values={values}
      colors={palette}
      variant={variant}
      opacity={opacity}
      gap={variant === 'bars' ? 4 : 3}
      style={variant === 'mirror' ? styles.vizMirror : styles.vizBottom}
    />
  );
};

const styles = StyleSheet.create({
  flood: {
    position: 'absolute',
    top: '-20%',
    left: '-16%',
    width: '132%',
    height: '78%',
  },
  topGlow: { position: 'absolute', top: '-30%', left: '-25%', width: '150%', height: '85%' },
  // above the floating dock (mini player + tab bar), so the band is actually seen
  vizBottom: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 150,
    height: '34%',
  },
  vizMirror: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 120,
    height: '36%',
  },
});
