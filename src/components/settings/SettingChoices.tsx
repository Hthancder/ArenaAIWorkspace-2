// Tabs change the controls on screen; radio groups write the selected preference.
import React from 'react';
import { Text, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';

export function SettingsTabs<T extends string>({ panel, choose, items, label }: {
  panel: T;
  choose: (panel: T) => void;
  items: readonly (readonly [T, string, string])[];
  label: string;
}) {
  const { prefs, palette, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  return <View style={s.tabs} accessibilityRole="tablist" accessibilityLabel={label}>
    {items.map(([id, vn, en]) => {
      const on = id === panel;
      return <Tap key={id} testID={'settings-scope-' + id} accessibilityRole="tab"
        accessibilityLabel={vi ? vn : en} accessibilityState={{ selected: on }} aria-selected={on}
        onPress={() => { if (!on) { haptic('selection'); choose(id); } }}
        style={[s.tab, on && { backgroundColor: palette.accent }]}>
        <Text style={[s.option, { color: on ? palette.onAccent : UI.text }]}>{vi ? vn : en}</Text>
      </Tap>;
    })}
  </View>;
}

export function settingChoices(palette: { accent: string; onAccent: string }, disabled = false) {
  return function segments<T extends string | number>(
    value: T, options: readonly (readonly [T, string])[], onPick: (v: T) => void, label: string, testPrefix?: string
  ) {
    return <View style={[s.segments, disabled && { opacity: .55 }]}
      accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map(([id, text]) => {
        const on = value === id;
        return <Tap key={String(id)} testID={testPrefix ? testPrefix + id : undefined} disabled={disabled} onPress={() => onPick(id)}
          style={[s.segment, on && { backgroundColor: palette.accent }]}
          accessibilityRole="radio" accessibilityLabel={text}
          accessibilityState={{ checked: on, disabled }} aria-checked={on}>
          <Text style={[s.option, { color: on ? palette.onAccent : UI.fg(.9) }]}>{text}</Text>
        </Tap>;
      })}
    </View>;
  };
}

const s = themedSheet(() => ({
  tabs: { flexDirection: 'row', padding: 3, gap: 3, marginBottom: 10, backgroundColor: UI.fg(.08), borderRadius: 15 },
  tab: { flex: 1, minHeight: 44, paddingVertical: 4, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  segments: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 3, borderRadius: 13, backgroundColor: UI.fg(.06), marginTop: 8 },
  segment: {
    flexGrow: 1, minWidth: 44, maxWidth: '100%', minHeight: 44, paddingVertical: 8, paddingHorizontal: 5,
    borderRadius: 10, alignItems: 'center', justifyContent: 'center',
  },
  option: { fontSize: 13, fontWeight: '700', textAlign: 'center', flexShrink: 1, maxWidth: '100%' },
}));
