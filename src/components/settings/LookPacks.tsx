// Settings › Look, the personal part on top: theme packs (one tap sets colours, background and
// fonts together — with Undo), the fonts with a live preview, and Settings › Tab bar (order,
// the tab the app opens on, labels).

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { Animated, ScrollView, Switch, Text, View } from 'react-native';
import { AppFontStyle } from '../../constants/preferences';
import { DISPLAY_SERIF, resolveFontFamily, SERIF_FAMILY } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import {
  activePack,
  moveTab,
  normalizeTabOrder,
  PackPatch,
  snapshotFor,
  THEME_PACKS,
} from '../../services/ui/appearance';
import { T as UI, themedSheet } from '../../theme/ui';
import { HALO_GOLD } from '../brand/HaloGlow';
import { Tap } from '../ui/Tap';
import { useDragReorder } from '../ui/useDragReorder';

const BODY_FONTS: { id: AppFontStyle; label: string }[] = [
  { id: 'inter', label: 'SF Pro' },
  { id: 'rounded', label: 'SF Rounded' },
  { id: 'serif', label: 'New York' },
  { id: 'mono', label: 'SF Mono' },
];

/** a gold small-caps kicker + a serif title with an italic half, like the rest of Halo Noir */
const Head: React.FC<{ kick: string; a: string; b: string; first?: boolean }> = ({
  kick,
  a,
  b,
  first,
}) => (
  <View style={[styles.head, first && { marginTop: 8 }]}>
    <Text style={styles.kick}>{kick}</Text>
    <Text style={[styles.title, { fontFamily: DISPLAY_SERIF }]} accessibilityRole="header">
      {a}
      <Text style={styles.titleI}>{b}</Text>
    </Text>
  </View>
);

let lastUndo: { name: string; prev: PackPatch } | null = null;

export const ThemePacks: React.FC = () => {
  const { prefs, updatePrefs, palette, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  const current = activePack(prefs);
  // what the last pack replaced, so one tap puts your own mix back (kept outside the component:
  // a pack that changes light / dark or the title font re-mounts the UI)
  const [undo, setUndoState] = useState(() => lastUndo);
  const setUndo = (u: typeof lastUndo) => {
    lastUndo = u;
    setUndoState(u);
  };

  return (
    <>
      <Head
        first
        kick={vi ? 'MỘT CHẠM' : 'ONE TAP'}
        a={vi ? 'Bộ ' : 'Theme '}
        b={vi ? 'giao diện' : 'packs'}
      />
      <Text style={styles.lead}>
        {vi
          ? 'Màu nhấn, nền, sáng/tối và phông chữ đổi cùng lúc. Bạn vẫn chỉnh lẻ từng thứ bên dưới.'
          : 'Accent, background, light/dark and fonts change together. Fine-tune anything below.'}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.packScroll}
        contentContainerStyle={styles.packRow}
      >
        {THEME_PACKS.map((pk) => {
          const on = current?.id === pk.id;
          const ink = pk.light ? '#1C1A24' : '#FFFFFF';
          const headFont =
            pk.patch.headingFont === 'serif' ? SERIF_FAMILY : resolveFontFamily(pk.patch.fontStyle);
          return (
            <Tap
              key={pk.id}
              feedback="scale"
              onPress={() => {
                if (on) return;
                haptic('selection');
                setUndo({ name: vi ? pk.vi : pk.en, prev: snapshotFor(prefs) });
                updatePrefs(pk.patch);
              }}
              style={[styles.pack, on && { borderColor: palette.accent }]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${vi ? pk.vi : pk.en}. ${vi ? pk.noteVi : pk.noteEn}`}
            >
              <LinearGradient colors={pk.bg} style={styles.packArt}>
                {/* a tiny arch + the title font + the accent: the look in one glance */}
                <View style={[styles.packArch, { backgroundColor: pk.accent + '55' }]} />
                <Text style={[styles.packAa, { color: ink, fontFamily: headFont }]}>
                  A<Text style={{ fontStyle: 'italic', color: pk.accent }}>a</Text>
                </Text>
                <View style={[styles.packBar, { backgroundColor: pk.accent }]} />
                {on ? (
                  <View style={[styles.packCheck, { backgroundColor: palette.accent }]}>
                    <Ionicons name="checkmark" size={12} color={palette.onAccent} />
                  </View>
                ) : null}
              </LinearGradient>
              <Text style={styles.packName} numberOfLines={1}>
                {vi ? pk.vi : pk.en}
              </Text>
              <Text style={styles.packNote} numberOfLines={2}>
                {vi ? pk.noteVi : pk.noteEn}
              </Text>
            </Tap>
          );
        })}
      </ScrollView>
      {undo ? (
        <View style={styles.undoRow}>
          <Ionicons name="color-wand-outline" size={15} color={UI.text2} />
          <Text style={styles.undoText} numberOfLines={1}>
            {vi ? `Đã áp dụng “${undo.name}”` : `“${undo.name}” applied`}
          </Text>
          <Tap
            onPress={() => {
              haptic('light');
              updatePrefs(undo.prev);
              setUndo(null);
            }}
            hitSlop={8}
            style={[styles.undoBtn, { borderColor: palette.accent + '66' }]}
            accessibilityLabel={vi ? 'Hoàn tác' : 'Undo'}
          >
            <Text style={[styles.undoBtnText, { color: palette.accent }]}>
              {vi ? 'Hoàn tác' : 'Undo'}
            </Text>
          </Tap>
        </View>
      ) : !current ? (
        <Text style={styles.mixNote}>
          {vi ? 'Đang dùng bộ của riêng bạn.' : 'Using your own mix.'}
        </Text>
      ) : null}
    </>
  );
};

export const TypeSettings: React.FC = () => {
  const { prefs, updatePrefs, palette, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  const body = resolveFontFamily(prefs.fontStyle);
  const heading = prefs.headingFont === 'body' ? 'body' : 'serif';
  return (
    <>
      <Head kick={vi ? 'CHỮ' : 'TYPE'} a={vi ? 'Phông ' : 'Your '} b={vi ? 'chữ' : 'fonts'} />
      <View style={styles.card}>
        <Text style={styles.label}>{vi ? 'Tiêu đề lớn' : 'Big titles'}</Text>
        <View style={styles.headRow}>
          {(
            [
              { id: 'serif', fam: SERIF_FAMILY, vi: 'Serif New York', en: 'New York serif' },
              { id: 'body', fam: body, vi: 'Giống chữ thường', en: 'Same as text' },
            ] as const
          ).map((o) => {
            const on = heading === o.id;
            return (
              <Tap
                key={o.id}
                onPress={() => {
                  if (on) return;
                  haptic('selection');
                  updatePrefs({ headingFont: o.id });
                }}
                style={[
                  styles.headOpt,
                  on && { borderColor: palette.accent, backgroundColor: palette.accent + '14' },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={vi ? o.vi : o.en}
              >
                <Text
                  style={[styles.headSample, { fontFamily: o.fam }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {vi ? 'Xin ' : 'Hello '}
                  <Text style={{ fontStyle: 'italic', color: palette.accent }}>
                    {vi ? 'chào' : 'there'}
                  </Text>
                </Text>
                <Text style={[styles.optLabel, on && { color: palette.accent }]} numberOfLines={1}>
                  {vi ? o.vi : o.en}
                </Text>
              </Tap>
            );
          })}
        </View>

        <Text style={[styles.label, { marginTop: 16 }]}>{vi ? 'Chữ thường' : 'Text'}</Text>
        <View style={styles.bodyRow}>
          {BODY_FONTS.map((f) => {
            const on = prefs.fontStyle === f.id;
            const fam = resolveFontFamily(f.id);
            return (
              <Tap
                key={f.id}
                onPress={() => {
                  if (on) return;
                  haptic('selection');
                  updatePrefs({ fontStyle: f.id });
                }}
                style={[
                  styles.bodyOpt,
                  on && { borderColor: palette.accent, backgroundColor: palette.accent + '14' },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={f.label}
              >
                <Text style={[styles.bodyAa, { fontFamily: fam }, on && { color: palette.accent }]}>
                  Aa
                </Text>
                <Text style={[styles.bodyName, { fontFamily: fam }]} numberOfLines={1}>
                  {f.label}
                </Text>
              </Tap>
            );
          })}
        </View>
        <Text style={styles.hint}>
          {vi
            ? 'Áp dụng cho toàn ứng dụng. Lời bài hát có phông riêng trong mục Lời bài hát.'
            : 'Applies across the app. Lyrics have their own font under Lyrics.'}
        </Text>
      </View>
    </>
  );
};

const TAB_ROW_H = 52;

const TAB_META = {
  home: { vi: 'Trang chủ', en: 'Home', icon: 'home' },
  search: { vi: 'Tìm kiếm', en: 'Search', icon: 'search' },
  library: { vi: 'Thư viện', en: 'Library', icon: 'library' },
} as const;

export const TabBarSettings: React.FC = () => {
  const { prefs, updatePrefs, palette, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  const order = normalizeTabOrder(prefs.tabOrder);
  const labels = prefs.tabLabels !== false;
  const orderNow = React.useRef(order);
  orderNow.current = order;
  // hold ≡ and drag a tab (the arrows stay: one tap, and VoiceOver)
  const drag = useDragReorder({
    count: order.length,
    rowH: TAB_ROW_H,
    orderKey: order.join(),
    onMove: (from, to) => {
      const next = [...orderNow.current];
      const [id] = next.splice(from, 1);
      next.splice(to, 0, id);
      updatePrefs({ tabOrder: next });
    },
    haptic,
  });
  return (
    <>
      <Head
        first
        kick={vi ? 'THANH TAB' : 'TAB BAR'}
        a={vi ? 'Sắp xếp ' : 'Arrange '}
        b={vi ? 'theo ý bạn' : 'your way'}
      />
      {/* live preview of the bar */}
      <View style={styles.previewBar}>
        {[...order, 'settings' as const].map((id, i) => {
          const m =
            id === 'settings'
              ? { vi: 'HolySic', en: 'HolySic', icon: 'sparkles' as const }
              : TAB_META[id];
          const first = i === 0;
          return (
            <View
              key={id}
              style={[styles.previewTab, first && { backgroundColor: palette.accent + '1F' }]}
            >
              <Ionicons
                name={first ? m.icon : (`${m.icon}-outline` as any)}
                size={19}
                color={first ? palette.accent : UI.text3}
              />
              {labels ? (
                <Text
                  numberOfLines={1}
                  style={[styles.previewLabel, { color: first ? palette.accent : UI.text3 }]}
                >
                  {vi ? m.vi : m.en}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>{vi ? 'Thứ tự' : 'Order'}</Text>
        {order.map((id, i) => {
          const m = TAB_META[id];
          return (
            <Animated.View
              key={id}
              style={[
                styles.orderRow,
                i > 0 && styles.divider,
                drag.dragFrom === i && [
                  styles.orderLifted,
                  { borderColor: palette.accent + '66', borderTopColor: palette.accent + '66' },
                ],
                drag.rowStyle(i),
              ]}
            >
              <View
                {...drag.grip(i)}
                style={styles.grip}
                accessibilityLabel={vi ? `Kéo để đổi chỗ ${m.vi}` : `Drag to move ${m.en}`}
              >
                <Ionicons
                  name="reorder-three"
                  size={20}
                  color={drag.dragFrom === i ? palette.accent : UI.text3}
                />
              </View>
              <Text style={styles.orderNum}>{i + 1}</Text>
              <Ionicons name={`${m.icon}-outline` as any} size={18} color={UI.text2} />
              <Text style={styles.orderName}>{vi ? m.vi : m.en}</Text>
              <Tap
                disabled={i === 0}
                hitSlop={6}
                onPress={() => {
                  haptic('selection');
                  updatePrefs({ tabOrder: moveTab(order, id, -1) });
                }}
                style={[styles.arrow, i === 0 && { opacity: 0.25 }]}
                accessibilityLabel={vi ? `Đưa ${m.vi} sang trái` : `Move ${m.en} left`}
              >
                <Ionicons name="arrow-back" size={16} color={UI.text} />
              </Tap>
              <Tap
                disabled={i === order.length - 1}
                hitSlop={6}
                onPress={() => {
                  haptic('selection');
                  updatePrefs({ tabOrder: moveTab(order, id, 1) });
                }}
                style={[styles.arrow, i === order.length - 1 && { opacity: 0.25 }]}
                accessibilityLabel={vi ? `Đưa ${m.vi} sang phải` : `Move ${m.en} right`}
              >
                <Ionicons name="arrow-forward" size={16} color={UI.text} />
              </Tap>
            </Animated.View>
          );
        })}
        <Text style={styles.hint}>
          {vi
            ? 'Tab HolySic (cài đặt, Recap, Audio Lab) luôn nằm cuối.'
            : 'The HolySic tab (settings, Recap, Audio Lab) always stays last.'}
        </Text>

        <Text style={[styles.label, { marginTop: 16 }]}>
          {vi ? 'Mở ứng dụng ở' : 'Open the app on'}
        </Text>
        <View style={styles.segRow}>
          {order.map((id) => {
            const on = (prefs.startTab || 'home') === id;
            return (
              <Tap
                key={id}
                onPress={() => {
                  haptic('selection');
                  updatePrefs({ startTab: id });
                }}
                style={[styles.seg, on && { backgroundColor: palette.accent }]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={
                  vi ? `Mở ứng dụng ở ${TAB_META[id].vi}` : `Open on ${TAB_META[id].en}`
                }
              >
                <Text
                  numberOfLines={1}
                  style={[styles.segText, { color: on ? palette.onAccent : UI.text }]}
                >
                  {vi ? TAB_META[id].vi : TAB_META[id].en}
                </Text>
              </Tap>
            );
          })}
        </View>

        <View style={[styles.switchRow, styles.divider, { marginTop: 14 }]}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>{vi ? 'Hiện tên tab' : 'Show tab names'}</Text>
            <Text style={styles.hint}>
              {vi ? 'Tắt để thanh tab chỉ còn biểu tượng, gọn hơn' : 'Off: icons only, slimmer'}
            </Text>
          </View>
          <Switch
            value={labels}
            onValueChange={(v) => updatePrefs({ tabLabels: v })}
            trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
          />
        </View>
      </View>
    </>
  );
};

const styles = themedSheet(() => ({
  head: { marginTop: 26, marginBottom: 8 },
  kick: { color: UI.gold, fontSize: 10.5, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: UI.text, fontSize: 24, lineHeight: 30, fontWeight: '500', marginTop: 2 },
  titleI: { fontStyle: 'italic' },
  lead: { color: UI.text2, fontSize: 13, lineHeight: 18, marginBottom: 12 },
  packScroll: { marginHorizontal: -16, flexGrow: 0 },
  packRow: { paddingHorizontal: 16, gap: 10 },
  pack: {
    width: 118,
    padding: 6,
    paddingBottom: 10,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: UI.fg(0.08),
    backgroundColor: UI.fg(0.04),
  },
  packArt: {
    height: 120,
    borderRadius: 15,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 12,
  },
  packArch: {
    position: 'absolute',
    top: 14,
    width: 52,
    height: 60,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
  },
  packAa: { fontSize: 30, lineHeight: 36, fontWeight: '500' },
  packBar: { width: 34, height: 4, borderRadius: 2, marginTop: 4 },
  packCheck: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  packName: { color: UI.text, fontSize: 13.5, fontWeight: '800', marginTop: 8, marginLeft: 4 },
  packNote: { color: UI.text3, fontSize: 11.5, lineHeight: 15, marginTop: 2, marginLeft: 4 },
  undoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: UI.fg(0.05),
  },
  undoText: { flex: 1, color: UI.text2, fontSize: 13 },
  undoBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
  undoBtnText: { fontSize: 13, fontWeight: '800' },
  mixNote: { color: UI.text3, fontSize: 12.5, marginTop: 10 },
  card: {
    padding: 15,
    borderRadius: 22,
    backgroundColor: UI.fg(0.045),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  label: {
    color: UI.fg(0.5),
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  headRow: { flexDirection: 'row', gap: 10 },
  headOpt: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: UI.fg(0.1),
    alignItems: 'center',
    gap: 6,
  },
  headSample: { color: UI.text, fontSize: 20, fontWeight: '500' },
  optLabel: { color: UI.text2, fontSize: 12, fontWeight: '700' },
  bodyRow: { flexDirection: 'row', gap: 8 },
  bodyOpt: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: UI.fg(0.1),
    alignItems: 'center',
    gap: 2,
  },
  bodyAa: { color: UI.text, fontSize: 22, fontWeight: '600' },
  bodyName: { color: UI.text3, fontSize: 10.5, fontWeight: '600' },
  hint: { color: UI.text3, fontSize: 12, lineHeight: 17, marginTop: 8 },
  previewBar: {
    flexDirection: 'row',
    padding: 6,
    marginBottom: 14,
    borderRadius: 26,
    backgroundColor: UI.fg(0.06),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  previewTab: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 3,
    paddingVertical: 7,
    borderRadius: 20,
  },
  previewLabel: { fontSize: 10.5, fontWeight: '700' },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: TAB_ROW_H,
    borderWidth: 1,
    borderColor: 'transparent',
    marginHorizontal: -8,
    paddingHorizontal: 8,
  },
  orderLifted: {
    borderRadius: 14,
    backgroundColor: UI.surface('#1C1A24'),
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
  },
  grip: {
    width: 28,
    height: TAB_ROW_H,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -4,
  },
  divider: { borderTopWidth: 0.5, borderTopColor: UI.fg(0.1) },
  orderNum: { width: 14, color: UI.text3, fontSize: 13, fontWeight: '800', textAlign: 'center' },
  orderName: { flex: 1, color: UI.text, fontSize: 15.5, fontWeight: '600' },
  arrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.07),
  },
  segRow: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 12,
    backgroundColor: UI.fg(0.06),
  },
  seg: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  segText: { fontSize: 13, fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', paddingTop: 12 },
  rowTitle: { color: UI.text, fontSize: 15.5, fontWeight: '600' },
}));
