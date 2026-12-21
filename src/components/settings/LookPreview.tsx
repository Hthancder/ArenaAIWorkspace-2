import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef } from 'react';
import { Animated, Image, StyleSheet, Text, useColorScheme, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { HolySicPreferences, PlayerStyle } from '../../constants/preferences';
import { resolveFontFamily, SERIF_FAMILY } from '../../constants/theme';
import { greetingParts } from '../../services/home/insight';
import { resolveLook } from '../../services/playback/playerLook';
import {fitInk,readVisual,signatureColors} from '../../services/ui/signature';
import { matchingTaste } from '../../services/ui/setupLook';
import { isHex, luminance, mix } from '../../theme/colorMath';
import { resolveScheme } from '../../theme/ui';
import type { Track } from '../../types/music';
import { resolveBackdropColor } from '../ambient/AppBackdrop';

type Props = {
  prefs: HolySicPreferences;
  track?: Track | null;
  cover?: string;
  scene: 'home' | 'player';
  style?: PlayerStyle;
  compact?: boolean;
  reduced?: boolean;
};

// Static album print bundled with the app. Never resolve remote artwork here,
// even when a cached track has a public URL and network access is available.
function Print({ uri, size, round }: { uri?: string; size: number; round: boolean }) {
  const local = typeof uri === 'string' && /^(file:\/\/\/|blob:|data:image\/(?:png|jpe?g|webp);base64,)/i.test(uri);
  return (
    <View style={{ width: size, height: size, borderRadius: round ? size / 2 : 6, overflow: 'hidden' }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Rect width="100" height="100" fill="#272448" />
        <Circle cx={66} cy={32} r={21} fill="#F8CE83" />
        <Path fill="#91659D" d="M0 59 22 41 34 45 56 31 72 45 100 37V100H0Z" />
        <Path fill="#DE807F" d="M0 64 22 54 38 59 72 44 85 50 100 48V100H0Z" />
        <Path fill="#FFC090" d="M0 67 100 60 100 100 0 100Z" />
        <Path fill="#50396C" d="M0 60Q103 75 41 79Q0 81 65 90L29 100H0V60 M100 54 78 69 100 73Z" />
        <Path fill="#212039" d="M100 68Q82 84 55 83Q103 89 39 100H100Z M0 55Q4 70 24 74L0 75Z" />
      </Svg>
      {local && <Image key={uri} source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
    </View>
  );
}

/** One inert illustration, independent of the live theme, player, sensors and playback clock. */
export function LookPreview({ prefs: p, track, cover, scene, style, compact, reduced }: Props) {
  const vi = p.language === 'vi';
  const home = scene === 'home';
  const layout = style ?? resolveLook(p).style;
  const scheme = resolveScheme(p.themeMode, useColorScheme());
  const light = scheme === 'light' && home;
  const tone = light ? 'light' : 'dark';
  const sig=readVisual(p.signatureVisual);
  const visual=sig && signatureColors(sig,light,cover,p.accentColor);
  const ink=visual?.text??(light?'#181526':'#FEFBFF');
  const name = p.profileName.trim();
  const [hello, address] = name ? [vi ? 'Chào' : 'Hello', name+'!'] : greetingParts(vi);
  const greeting = hello+' '+address;
  const title = track?.title || (vi ? 'Nắng cuối ngày' : 'Last Light');
  const artist = track?.artist || (track ? 'HolySic' : (vi ? 'Bản xem thử' : 'Sample preview'));
  const accent = isHex(p.accentColor) ? p.accentColor : p.musicColorMode === 'art' ? '#DE90B8' : '#E9C98B';
  const stroke = visual?.accent ?? (light ? mix(accent, '#000000', 0.53) : luminance(accent) < .35 ? mix(accent, '#FFFFFF', .65) : accent);
  const pack = matchingTaste(p)?.pack;
  const fixed = p.appBackdrop === 'color';
  const top = (fixed && resolveBackdropColor(p.appBgColor, tone)) ||
    (!light && pack?.bg[0]) || mix(light ? '#FCF8F5' : '#12101B', accent, light ? .12 : .22);
  const bottom = (fixed && resolveBackdropColor(p.appBgColor2, tone)) ||
    (!light && pack?.bg[1]) || (light ? '#FFFDF9' : '#110D19');
  const bg: [string, string] = visual ? [visual.bg,visual.bg] : !light && p.pureBlack ? ['#000000','#000000'] : [top, bottom];
  const greetingInk = fitInk(stroke, bg[0]);
  const body = resolveFontFamily(p.fontStyle);
  const font = p.headingFont === 'serif' ? SERIF_FAMILY : sig?.title?resolveFontFamily(sig.title):body;
  const typography = !home && layout === 'TYPOGRAPHY';
  const lp = !home && layout === 'TURNTABLE';
  const wide = !home && layout === 'CINEMATIC';
  const sleeve = !home && layout === 'GALLERY';
  const size = wide ? (compact ? 102 : 146) : compact ? (home || typography ? 46 : 72) : (home || typography ? 64 : 102);
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced) { fade.setValue(1); return; }
    fade.setValue(.82);
    const change = Animated.timing(fade, { toValue: 1, duration: 150, useNativeDriver: true });
    change.start();
    return () => change.stop();
  }, [fade, reduced, accent, layout, light, home]);
  const desc = [home ? greeting : layout, title, artist].join('. ');
  return (
    <View testID="hs-personal-look-preview" accessible accessibilityRole="image"
      accessibilityLabel={desc} pointerEvents="none"
      style={[styles.frame, { minHeight: compact ? 112 : 154, backgroundColor: bg[1],
        borderRadius: sig?.radius?({small:12,medium:18,large:24})[sig.radius]:18 }]}>
      <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        aria-hidden style={{ flexGrow: 1, opacity: fade }}>
        <LinearGradient colors={bg} start={{x:0,y:0}} end={{x:1,y:1}} style={[styles.surface, {padding:compact ? 12 : 18}, sig?.density && {
          paddingVertical: ({compact:8,regular:12,roomy:16})[sig.density]}]}>
          {home && <Text numberOfLines={1} maxFontSizeMultiplier={1.15}
            style={{ color: ink, fontFamily: font, fontSize: compact ? 21 : 27, fontWeight: '600', letterSpacing: -.35 }}>
            {hello} <Text style={{color:greetingInk,fontStyle:'italic',fontWeight:'500'}}>{address}</Text>
          </Text>}
          <View style={[styles.record, typography && { flexDirection: 'row-reverse' }]}>
            <View style={lp ? styles.lp : sleeve ? styles.paper : wide ? [styles.film, {height: compact ? 57 : 82}] : undefined}>
              <Print uri={track?.artworkUrl} size={size} round={lp || (!home && layout === 'LIQUID')} />
              {lp && <View style={styles.spindle} />}
            </View>
            <View style={{ flex: 1, gap: compact ? 2 : 4 }}>
              <Text numberOfLines={compact ? 2 : 1} maxFontSizeMultiplier={1.15} style={{
                color: ink, fontFamily: typography || wide ? font : body, fontWeight: '700',
                fontSize: typography ? 25 : compact ? 15 : 17 }}>{title}</Text>
              <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={{
                color: visual?.sub??fitInk(mix(bg[1],ink,.72),bg[1]), fontFamily: body, fontSize: 13 }}>{artist}</Text>
              {!home && <View style={styles.transport}>
                <Ionicons name="play-skip-back" color={ink} size={13} />
                <Ionicons name="play" color={stroke} size={19} />
                <Ionicons name="play-skip-forward" color={ink} size={13} />
              </View>}
            </View>
            {home && <Ionicons name="play-circle" color={stroke} size={compact ? 28 : 34} />}
          </View>
        </LinearGradient>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: 18, borderWidth: 1, borderColor: '#88889070' },
  surface: { flexGrow: 1, justifyContent: 'center', gap: 8 },
  record: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  transport: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 4 },
  lp: { padding: 6, backgroundColor: '#050509', borderRadius: 64, alignItems: 'center', justifyContent: 'center' },
  spindle: { position: 'absolute', width: 15, height: 15, borderRadius: 8, backgroundColor: '#131118', borderColor: '#FFEBC9', borderWidth: 5 },
  paper: { padding: 5, borderRadius: 8, backgroundColor: '#EEE4CB' },
  film: { justifyContent: 'center', overflow: 'hidden', borderRadius: 5 },
});
