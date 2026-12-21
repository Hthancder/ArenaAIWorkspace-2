import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { withAlpha } from '../../theme/colorMath';
import type { AmbientColors } from '../ambient/AmbientLight';

export const COVER_EFFECTS = [
  ['off', 'Tắt', 'Off'],
  ['light', 'Ánh sáng', 'Light'],
  ['mirror', 'Phản chiếu', 'Reflection'],
  ['both', 'Cả hai', 'Both'],
] as const;

type Gradient = readonly [string, string, ...string[]];
const NIGHT: Gradient = ['#1c1c25', '#09090d'];

/** Static album motif. No thumbnails, duplicate image loads or live effects in
 * a picker. Keep the miniature sleeve identical across the choices; only the
 * light and reflected edge change, so the difference is easy to see. */
export const CoverEffectSample = React.memo(function CoverEffectSample({
  art, glow, reflection, background = NIGHT, player = false, testID,
}: {
  art: AmbientColors; glow: boolean; reflection: boolean;
  background?: Gradient; player?: boolean; testID?: string;
}) {
  const sky = art.rim?.[0] ?? art.primary;
  const horizon = art.rim?.[3] ?? art.secondary;
  const sea = art.rim?.[5] ?? art.dark;
  return (
    <View style={s.sample} testID={testID} pointerEvents="none" accessible={false}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <LinearGradient colors={background} style={StyleSheet.absoluteFill}
        start={{ x: 0, y: 0 }} end={{ x: glow ? .65 : 0, y: 1 }} />
      {glow && <LinearGradient colors={[withAlpha(sky,.16), withAlpha(horizon,.53), '#00000000']}
        style={StyleSheet.absoluteFill} start={{x: .08, y: .2}} end={{x: .88, y: .82}}/>}
      <LinearGradient colors={[sky, horizon, sea]} style={s.sleeve}>
        <View style={s.sun}/><View style={s.hill}/>
      </LinearGradient>
      {reflection && <LinearGradient colors={[withAlpha(sea,.90), withAlpha(horizon,.44), '#00000000']}
        style={s.mirror}/>}
      {player && <View style={s.rule}/>}
    </View>
  );
});

const s = StyleSheet.create({
  sample: { height: 57, minWidth: 38, alignSelf: 'stretch', overflow: 'hidden', borderRadius: 8,
    alignItems: 'center', paddingTop: 13 },
  sleeve: { height: 27, width: 27, borderRadius: 5, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, borderColor: '#ffffff66' },
  sun: { width: 6, height: 6, borderRadius: 3, marginLeft: 14, marginTop: 5, backgroundColor: '#fff8de' },
  hill: { width: 34, height: 22, borderRadius: 8, backgroundColor: '#1018339a',
    transform: [{ rotate: '25deg' }, { translateX: -4 }] },
  mirror: { width: 27, height: 15, borderTopLeftRadius: 4, borderTopRightRadius: 4, marginTop: 2 },
  rule: { height: 2, width: '60%', borderRadius: 2, backgroundColor: '#ffffff99', marginTop: 8 },
});
