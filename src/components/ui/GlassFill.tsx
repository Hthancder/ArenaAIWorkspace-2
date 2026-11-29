// The player's glass: a background layer for buttons, capsules and cards on the dark player.
//
// The system's own ultra-thin material (UIVisualEffectView — what Music and Control Centre sit on)
// plus the two cues that make glass read as glass: a soft specular sheen across the top and a
// brighter rim along the top edge. Drop it in as the first child of a rounded container; it never
// takes touches. Settings › Frosted blur off (older phones): the same shape as a light tint.

import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';

export const GlassFill: React.FC<{
  radius: number;
  /** cards with text on them: a denser material so words stay crisp over a busy picture */
  strong?: boolean;
  /** buttons that sit on a calm backdrop can do with less */
  intensity?: number;
}> = React.memo(({ radius, strong, intensity }) => {
  const { prefs } = useHolySic();
  const blur = prefs.enableBlur !== false && !prefs.pureBlack;
  const shape = { borderRadius: radius };
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, shape, styles.clip]}>
      {blur ? (
        <BlurView
          intensity={intensity ?? (strong ? 70 : 45)}
          tint={strong ? 'systemThinMaterialDark' : 'systemUltraThinMaterialDark'}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: blur
              ? strong
                ? 'rgba(10,10,16,0.34)'
                : 'rgba(255,255,255,0.05)'
              : strong
                ? 'rgba(18,18,26,0.92)'
                : 'rgba(255,255,255,0.09)',
          },
        ]}
      />
      {/* sheen: light falling on the top half */}
      <LinearGradient
        colors={['rgba(255,255,255,0.13)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0)']}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />
      {/* rim: brighter along the top edge, as on real glass */}
      <View style={[StyleSheet.absoluteFill, shape, styles.rim]} />
    </View>
  );
});
GlassFill.displayName = 'GlassFill';

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  rim: {
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: 'rgba(255,255,255,0.10)',
    borderTopColor: 'rgba(255,255,255,0.26)',
  },
});
