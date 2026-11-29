// Settings › Performance › Performance meter: the real frame rate, CPU and memory in a small
// pill at the top corner, on every screen. It covers only itself; touch and hold moves it to the
// other corner. Measuring runs only while it is shown and the app is in front.

import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import { deviceProfileNow } from '../../services/perf/device';
import { usePerfSnapshot } from '../../services/perf/monitor';

const GOOD = '#34D399';
const WARN = '#FBBF24';
const BAD = '#F87171';

const Meter: React.FC = () => {
  const insets = useSafeAreaInsets();
  const s = usePerfSnapshot();
  const { perfSaver } = useHolySic();
  const [left, setLeft] = useState(false);
  const max = deviceProfileNow()?.maxFps || 60;
  const fpsTint =
    s.fps < 0 ? '#9CA3AF' : s.fps >= max * 0.9 ? GOOD : s.fps >= max * 0.7 ? WARN : BAD;
  const hot = s.thermal === 'serious' || s.thermal === 'critical';
  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { top: insets.top + 2 }, left ? { left: 8 } : { right: 8 }]}
    >
      <Pressable
        onLongPress={() => setLeft((v) => !v)}
        delayLongPress={350}
        style={styles.pill}
        accessibilityLabel={`${s.fps} fps, CPU ${s.cpu}%, ${s.memMB} MB`}
      >
        <View style={[styles.dot, { backgroundColor: fpsTint }]} />
        <Text style={[styles.text, { color: fpsTint }]}>{s.fps >= 0 ? s.fps : '—'}</Text>
        <Text style={styles.unit}>fps</Text>
        {s.cpu >= 0 && (
          <>
            <Text style={styles.sep}>·</Text>
            <Text style={styles.text}>{s.cpu}</Text>
            <Text style={styles.unit}>%</Text>
          </>
        )}
        {s.memMB >= 0 && (
          <>
            <Text style={styles.sep}>·</Text>
            <Text style={styles.text}>{s.memMB}</Text>
            <Text style={styles.unit}>MB</Text>
          </>
        )}
        {hot && <Text style={[styles.text, { color: BAD, marginLeft: 5 }]}>🌡</Text>}
        {perfSaver.active && <Text style={[styles.text, { color: GOOD, marginLeft: 5 }]}>🍃</Text>}
      </Pressable>
    </View>
  );
};

export const PerfHud: React.FC = () => {
  const { prefs } = useHolySic();
  return prefs.perfHud ? <Meter /> : null;
};

const styles = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: 9999, elevation: 9999 },
  pill: {
    flexDirection: 'row',
    alignItems: 'baseline',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 11,
    backgroundColor: 'rgba(10,10,14,0.78)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 5, alignSelf: 'center' },
  text: {
    color: '#F6F6F9',
    fontSize: 11.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : undefined,
  },
  unit: { color: 'rgba(246,246,249,0.55)', fontSize: 9.5, fontWeight: '700', marginLeft: 2 },
  sep: { color: 'rgba(246,246,249,0.35)', fontSize: 11, marginHorizontal: 5 },
});
