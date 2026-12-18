// iOS ChromeGlass & Blur Surface Wrapper — respects HolySic's enableBlur & pureBlack switches

import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Platform, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useHolySic } from '../context/HolySicContext';
import { getUi, T as UI } from '../theme/ui';

/** Is a colour light? (decides the blur material under a tinted glass) */
const isLightColor = (c?: string) => {
  if (!c) return false;
  const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  let r = 0,
    g = 0,
    b = 0;
  if (m) [r, g, b] = [+m[1], +m[2], +m[3]];
  else if (/^#[0-9a-f]{6}/i.test(c))
    [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  else return false;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
};

interface GlassSurfaceProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: number;
  tintColor?: string;
}

export const GlassSurface: React.FC<GlassSurfaceProps> = ({
  children,
  style,
  intensity = 55,
  tintColor,
}) => {
  const { prefs, rawPrefs } = useHolySic();
  const ui = getUi();
  // light glass only when the tint is light (screens that stay dark, like the player, pass dark tints)
  const light = tintColor ? isLightColor(tintColor) : ui.scheme === 'light';
  const border = light ? 'rgba(20,16,40,0.10)' : 'rgba(255,255,255,0.10)';
  // real glass catches the light along its top edge, and a soft sheen across its upper half
  const rimTop = light ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.22)';
  const sheen = (
    <LinearGradient
      pointerEvents="none"
      colors={
        light
          ? ['rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']
          : ['rgba(255,255,255,0.09)', 'rgba(255,255,255,0)']
      }
      locations={[0, 0.55]}
      style={StyleSheet.absoluteFill}
    />
  );

  if (!prefs.enableBlur) {
    return (
      <View
        style={[
          styles.solidFallback,
          {
            backgroundColor: (prefs.signatureVisual||rawPrefs.signatureVisual) ? (light ? ui.sheet : ui.scheme==='dark'?ui.sheet:'#15161A') : light
              ? tintColor || ui.sheet
              : prefs.pureBlack
                ? '#09090D'
                : tintColor || '#1B1B24',
            borderColor: border,
            borderTopColor: rimTop,
          },
          style,
        ]}
      >
        {children}
      </View>
    );
  }

  if (Platform.OS === 'web') {
    return (
      <View
        style={[
          styles.webBlur,
          {
            backgroundColor:
              tintColor || (light ? 'rgba(250,249,253,0.80)' : 'rgba(20, 20, 28, 0.76)'),
            borderColor: border,
            borderTopColor: rimTop,
          },
          style,
        ]}
      >
        {sheen}
        {children}
      </View>
    );
  }

  return (
    <BlurView
      intensity={UI.glassMode==='clear'?Math.min(intensity,30):intensity}
      // the system's own materials (what Music, Control Centre and the tab bars sit on)
      tint={light ? 'systemThinMaterialLight' : 'systemThinMaterialDark'}
      style={[styles.nativeBlur, { borderColor: border, borderTopColor: rimTop }, style]}
    >
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor:
              tintColor || (light ? 'rgba(250,249,253,0.55)' : 'rgba(14, 14, 20, 0.45)'),
          },
        ]}
      />
      {sheen}
      {children}
    </BlurView>
  );
};

const styles = StyleSheet.create({
  solidFallback: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  nativeBlur: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  webBlur: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    // @ts-ignore web backdropFilter
    backdropFilter: 'blur(26px) saturate(165%)',
    WebkitBackdropFilter: 'blur(26px) saturate(165%)',
  },
});
