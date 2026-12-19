// Sleep timer › Custom: hours and minutes with − / + steppers (hold to run), the clock time it
// will stop at, and Start. Shown in place of the preset grid so the card keeps its size on small
// phones; the last length is remembered and offered next time.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useOnScreen } from '../../services/appActivity';
import { formatSleepLength } from '../../services/audio/sleepClock';

export { formatSleepLength };

const MAX_MIN = 23 * 60 + 59;

const Stepper: React.FC<{
  label: string;
  value: number;
  unit: string;
  onStep: (d: number) => void;
  accent: string;
  minusLabel: string;
  plusLabel: string;
  canAdd?: boolean;
  canRemove?: boolean;
  hint: string;
  onNudge: () => void;
}> = ({ label, value, unit, onStep, accent, minusLabel, plusLabel, canAdd=true, canRemove=true, hint, onNudge }) => {
  const visible = useOnScreen();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeated = useRef(false);
  const direction = useRef(0);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const interrupt = () => {
    if (timer.current==null) return;
    // A Space release after the button loses focus isn't a fresh tap.
    repeated.current = true;
    stop();
  };
  useEffect(() => {
    if (!visible || (direction.current>0 ? !canAdd : !canRemove)) interrupt();
  }, [visible,canAdd,canRemove]);
  useEffect(() => {
    if (Platform.OS==='web') window.addEventListener('blur',interrupt);
    return () => {
      if (Platform.OS==='web') window.removeEventListener('blur',interrupt);
      stop();
    };
  }, []);
  // tap = one step (onPress); hold = repeat after a moment, getting faster
  const hold = (d: number) => {
    repeated.current = false;
    direction.current = d;
    stop();
    let delay = 420;
    const tick = () => {
      // One response per press, not a buzz on every hold-repeat.
      if (!repeated.current) onNudge();
      repeated.current = true;
      onStep(d);
      delay = Math.max(55, delay * 0.8);
      timer.current = setTimeout(tick, delay);
    };
    timer.current = setTimeout(tick, delay);
  };
  const btn = (d: number, a11y: string, enabled: boolean) => (
    <Pressable
      disabled={!enabled || !visible}
      accessibilityState={{disabled:!enabled || !visible}}
      accessibilityHint={hint}
      onPressIn={() => hold(d)}
      onBlur={() => { if (direction.current===d) interrupt(); }}
      onPressOut={stop}
      onPress={() => {
        if (!repeated.current) { onNudge(); onStep(d); }
        repeated.current = false;
      }}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => [styles.stepBtn, !enabled && {opacity:.38}, pressed && { backgroundColor: accent + '55' }]}
    >
      <Ionicons name={d < 0 ? 'remove' : 'add'} size={20} color="#FFFFFF" />
    </Pressable>
  );
  return (
    <View style={styles.col}>
      <Text style={styles.colLabel}>{label}</Text>
      <View style={styles.stepRow}>
        {btn(-1, minusLabel, canRemove)}
        <View style={styles.valueBox} accessible accessibilityLabel={`${value} ${unit}`}>
          <Text style={styles.value}>{String(value).padStart(2, '0')}</Text>
        </View>
        {btn(1, plusLabel, canAdd)}
      </View>
    </View>
  );
};

export const SleepCustomPicker: React.FC<{
  vi: boolean;
  accent: string;
  onAccent: string;
  initialMin: number;
  onStart: (minutes: number) => void;
  onBack: () => void;
  onNudge: () => void;
}> = ({ vi, accent, onAccent, initialMin, onStart, onBack, onNudge }) => {
  const [total, setTotal] = useState(() => Math.min(MAX_MIN, Math.max(1, initialMin || 90)));
  const h = Math.floor(total / 60);
  const m = total % 60;
  // functional updates so a held button keeps stepping from the latest value
  const hint = vi ? 'Giữ để chỉnh nhanh' : 'Hold to adjust faster';
  const stepH = (d: number) => setTotal(t => {
    const next = t + d*60;
    return next < 1 || next > MAX_MIN ? t : next;
  });
  const stepM = (d: number) =>
    setTotal((t) => {
      const hh = Math.floor(t / 60);
      const mm = (t % 60) + d;
      // minutes wrap inside the hour (59 → 0) like a clock; never reach 0 total
      const wrapped = ((mm % 60) + 60) % 60;
      return Math.max(1, hh * 60 + wrapped);
    });

  // Only this short-lived custom view needs to refresh its proposed
  // stopping time when the wall clock crosses a minute boundary.
  const [now, setNow] = useState(Date.now);
  const visible = useOnScreen();
  useEffect(() => {
    if (!visible) return;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      const time = Date.now();
      setNow(time);
      timer = setTimeout(refresh, 60_010 - time%60_000);
    };
    refresh();
    return () => clearTimeout(timer);
  }, [visible]);
  const end = new Date(now + total * 60000);
  const endText = `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`;
  const nextDay = end.getDate() !== new Date(now).getDate();

  return (
    <View>
      <View style={styles.cols}>
        <Stepper
          label={vi ? 'Giờ' : 'Hours'}
          unit={vi ? 'giờ' : 'hours'}
          value={h}
          canRemove={total>60}
          canAdd={h<23}
          hint={hint}
          onNudge={onNudge}
          onStep={stepH}
          accent={accent}
          minusLabel={vi ? 'Bớt 1 giờ' : 'One hour less'}
          plusLabel={vi ? 'Thêm 1 giờ' : 'One hour more'}
        />
        <Stepper
          label={vi ? 'Phút' : 'Minutes'}
          unit={vi ? 'phút' : 'minutes'}
          value={m}
          canRemove={total>1}
          hint={hint}
          onNudge={onNudge}
          onStep={stepM}
          accent={accent}
          minusLabel={vi ? 'Bớt 1 phút' : 'One minute less'}
          plusLabel={vi ? 'Thêm 1 phút' : 'One minute more'}
        />
      </View>
      <Text style={styles.endText}>
        {vi
          ? `Dừng lúc ${endText}${nextDay ? ' ngày mai' : ''}`
          : `Stops at ${endText}${nextDay ? ' tomorrow' : ''}`}
      </Text>
      <View style={styles.actions}>
        <Pressable
          onPress={onBack}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel={vi ? 'Quay lại mốc có sẵn' : 'Back to presets'}
        >
          <Ionicons name="chevron-back" size={16} color="#FFFFFF" />
        </Pressable>
        <Pressable
          onPress={() => onStart(total)}
          style={[styles.startBtn, { backgroundColor: accent }]}
          accessibilityRole="button"
        >
          <Ionicons name="moon" size={15} color={onAccent} />
          <Text lineBreakStrategyIOS="push-out" textBreakStrategy="balanced"
            style={[styles.startText, { color: onAccent }, Platform.OS==='web' && ({textWrap:'balance'} as object)]}>
            {(vi ? 'Bắt đầu · ' : 'Start · ')+formatSleepLength(total, vi).replace(/(\d) /g,'$1\u00a0')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  cols: { gap: 6 },
  col: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    justifyContent: 'space-between',
    borderRadius: 15,
    paddingVertical: 5,
    paddingHorizontal: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
  },
  colLabel: {
    color: 'rgba(255,255,255,0.86)',
    fontSize: 15,
    fontWeight: '600',
    marginLeft: 4,
  },
  stepRow: { flexDirection: 'row', alignItems: 'center' },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  valueBox: { minWidth: 48, paddingHorizontal: 4, alignItems: 'center' },
  value: {
    color: '#FFFFFF',
    fontSize: 25,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  endText: { color: 'rgba(255,255,255,0.78)', fontSize: 14, marginTop: 9, textAlign: 'center' },
  actions: { flexDirection: 'row', alignItems:'center', gap: 8, marginTop: 9 },
  backBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  startBtn: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 6,
    paddingVertical: 7,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  startText: { fontSize: 15, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
});
