// "Sửa trang chủ" — arrange Home your way: a ready-made layout, the top of the page (glow,
// personal line, mood chips, the name it greets), which blocks show and in what order, which are
// folded, and the four shortcuts up front. Every change applies at once.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Animated,
  ScrollView,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DISPLAY_SERIF, HOLYSIC_COLORS } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import {
  applyPreset,
  DEFAULT_HOME,
  DOORS,
  HOME_BLOCKS,
  HOME_PRESETS,
  HomeBlockId,
  HomeHero,
  HomeLayout,
  moveBlock,
  moveBlockTo,
  toggleIn,
} from '../../services/home/homeLayout';
import { T as UI, themedSheet } from '../../theme/ui';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';
import { useDragReorder } from '../ui/useDragReorder';
import { HomeEditorStore, useHomeEditorOpen } from './homeEditorStore';

const BLOCK_ROW_H = 56;

/** blocks without a header can't fold */
const FOLDABLE: HomeBlockId[] = [
  'picks',
  'library',
  'quick',
  'mixes',
  'charts',
  'albums',
  'radio',
  'explore',
];

export const HomeEditor: React.FC = () => {
  const open = useHomeEditorOpen();
  const { prefs, updatePrefs, palette, haptic, showToast } = useHolySic();
  const insets = useSafeAreaInsets();
  // narrow phones (SE 1st gen, 320 pt): segment labels without icons so they fit
  const narrow = useWindowDimensions().width < 360;
  const vi = prefs.language === 'vi';
  const L = prefs.homeLayout || DEFAULT_HOME;
  const set = (next: HomeLayout) => updatePrefs({ homeLayout: next });
  // blocks: press the grip and drag (arrows stay for VoiceOver as up / down actions)
  const latest = React.useRef(L);
  latest.current = L;
  const drag = useDragReorder({
    count: L.order.length,
    rowH: BLOCK_ROW_H,
    orderKey: L.order.join(),
    onMove: (from, to) => set(moveBlockTo(latest.current, from, to)),
    haptic,
  });
  const [name, setName] = useState(prefs.profileName || '');
  useEffect(() => {
    if (open) setName(prefs.profileName || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const saveName = () => {
    const n = name.trim().slice(0, 24);
    if (n !== (prefs.profileName || '')) updatePrefs({ profileName: n });
  };
  const close = () => {
    saveName();
    HomeEditorStore.close();
  };
  // a row drag must not read as "swipe the sheet away" (iOS reports it on release)
  const dragEndAt = React.useRef(0);
  const dragging = drag.dragFrom !== null;
  useEffect(() => {
    if (!dragging) dragEndAt.current = Date.now();
  }, [dragging]);
  const canGestureClose = () => drag.dragFrom === null && Date.now() - dragEndAt.current > 900;

  const HEROES: { id: HomeHero; vi: string; en: string; icon: string }[] = [
    { id: 'aura', vi: 'Bìa đĩa', en: 'Cover', icon: 'color-palette' },
    { id: 'accent', vi: 'Màu nhấn', en: 'Accent', icon: 'ellipse' },
    { id: 'calm', vi: 'Tĩnh lặng', en: 'Calm', icon: 'moon' },
  ];

  const toggleDoor = (id: (typeof DOORS)[number]['id']) => {
    haptic('selection');
    if (L.doors.includes(id)) return set({ ...L, doors: L.doors.filter((d) => d !== id) });
    if (L.doors.length >= 4) {
      // full: the new one takes the last slot (it used to refuse silently — the toast hid behind
      // this sheet on iOS, so the buttons looked dead)
      const out = L.doors[L.doors.length - 1];
      const name = (x: string) => {
        const d = DOORS.find((y) => y.id === x);
        return d ? (vi ? d.vi : d.en) : x;
      };
      set({ ...L, doors: [...L.doors.slice(0, -1), id] });
      showToast(
        vi
          ? `Đã thay “${name(out)}” bằng “${name(id)}”`
          : `Swapped “${name(out)}” for “${name(id)}”`
      );
      return;
    }
    set({ ...L, doors: [...L.doors, id] });
  };

  return (
    <SheetModal
      visible={open}
      onClose={close}
      title={vi ? 'Sửa trang chủ' : 'Edit Home'}
      subtitle={vi ? 'Thay đổi áp dụng ngay' : 'Changes apply right away'}
      fontFamily={DISPLAY_SERIF}
      closeLabel={vi ? 'Xong' : 'Done'}
      canGestureClose={canGestureClose}
    >
      <ScrollView
        scrollEnabled={drag.dragFrom === null}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ── ready-made layouts ── */}
        <Text style={styles.label}>{vi ? 'KIỂU CÓ SẴN' : 'START FROM'}</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.presetRow}
        >
          {HOME_PRESETS.map((p) => (
            <Tap
              key={p.id}
              onPress={() => {
                haptic('light');
                set(applyPreset(L, p.id));
                showToast(vi ? `Đã dùng kiểu “${p.vi}”` : `“${p.en}” applied`);
              }}
              style={styles.preset}
              accessibilityLabel={vi ? p.vi : p.en}
            >
              <View style={[styles.presetIcon, { backgroundColor: palette.accent + '22' }]}>
                <Ionicons name={p.icon as any} size={17} color={palette.accent} />
              </View>
              <Text numberOfLines={1} style={styles.presetName}>
                {vi ? p.vi : p.en}
              </Text>
              <Text numberOfLines={2} style={styles.presetDesc}>
                {vi ? p.descVi : p.descEn}
              </Text>
            </Tap>
          ))}
        </ScrollView>

        {/* ── top of the page ── */}
        <Text style={styles.label}>{vi ? 'ĐẦU TRANG' : 'TOP OF THE PAGE'}</Text>
        <View style={styles.card}>
          <Text style={styles.rowTitle}>{vi ? 'Quầng sáng' : 'Glow'}</Text>
          <View style={styles.seg}>
            {HEROES.map((h) => {
              const on = L.hero === h.id;
              return (
                <Tap
                  key={h.id}
                  onPress={() => {
                    haptic('selection');
                    set({ ...L, hero: h.id });
                  }}
                  style={[styles.segBtn, on && { backgroundColor: UI.fg(0.14) }]}
                  accessibilityState={{ selected: on }}
                >
                  {!narrow && (
                    <Ionicons
                      name={h.icon as any}
                      size={14}
                      color={on ? palette.accent : UI.text3}
                    />
                  )}
                  <Text numberOfLines={1} style={[styles.segText, on && { color: UI.text }]}>
                    {vi ? h.vi : h.en}
                  </Text>
                </Tap>
              );
            })}
          </View>
          <View style={styles.sep} />
          <View style={styles.row}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.rowTitle}>{vi ? 'Tên để chào' : 'Name to greet'}</Text>
              <Text style={styles.rowSub}>
                {vi ? 'Trống thì chỉ chào theo giờ' : 'Leave empty for a plain greeting'}
              </Text>
            </View>
            <TextInput
              value={name}
              onChangeText={setName}
              onBlur={saveName}
              onSubmitEditing={saveName}
              placeholder={vi ? 'Tên bạn' : 'Your name'}
              placeholderTextColor={UI.text3}
              maxLength={24}
              returnKeyType="done"
              style={styles.nameInput}
            />
          </View>
          <View style={styles.sep} />
          <View style={styles.row}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.rowTitle}>
                {vi ? 'Câu về thói quen nghe' : 'Your listening line'}
              </Text>
              <Text style={styles.rowSub}>
                {vi
                  ? '“Tuần này bạn nghe 3 giờ…” — tính trên máy'
                  : '“3 h of music this week…” — on device'}
              </Text>
            </View>
            <Switch
              value={L.insight}
              onValueChange={(v) => set({ ...L, insight: v })}
              trackColor={{ true: palette.accent, false: UI.fg(0.18) }}
            />
          </View>
          <View style={styles.sep} />
          <View style={styles.row}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.rowTitle}>{vi ? 'Chip tâm trạng' : 'Mood chips'}</Text>
              <Text style={styles.rowSub}>
                {vi ? 'V-Pop, Thư giãn, Tập trung…' : 'V-Pop, Chill, Focus…'}
              </Text>
            </View>
            <Switch
              value={L.moods}
              onValueChange={(v) => set({ ...L, moods: v })}
              trackColor={{ true: palette.accent, false: UI.fg(0.18) }}
            />
          </View>
        </View>

        {/* ── blocks ── */}
        <Text style={styles.label}>{vi ? 'CÁC MỤC · THỨ TỰ' : 'BLOCKS · ORDER'}</Text>
        <View style={styles.card}>
          {L.order.map((id, i) => {
            const b = HOME_BLOCKS.find((x) => x.id === id)!;
            const hidden = L.hidden.includes(id);
            const folded = L.folded.includes(id);
            return (
              <Animated.View
                key={id}
                style={[
                  styles.blockRow,
                  i > 0 && styles.blockSep,
                  drag.dragFrom === i && [
                    styles.blockLifted,
                    { borderColor: palette.accent + '66', borderTopColor: palette.accent + '66' },
                  ],
                  drag.rowStyle(i),
                ]}
              >
                <View style={[styles.blockInner, hidden && { opacity: 0.5 }]}>
                  <Tap
                    onPress={() => {
                      haptic('selection');
                      set({ ...L, hidden: toggleIn(L.hidden, id, !hidden) });
                    }}
                    style={[styles.eye, !hidden && { backgroundColor: palette.accent + '22' }]}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: !hidden }}
                    accessibilityLabel={`${vi ? b.vi : b.en}: ${hidden ? (vi ? 'đang ẩn' : 'hidden') : vi ? 'đang hiện' : 'shown'}`}
                  >
                    <Ionicons
                      name={(hidden ? 'eye-off-outline' : b.icon) as any}
                      size={16}
                      color={hidden ? UI.text3 : palette.accent}
                    />
                  </Tap>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={styles.rowTitle}>
                      {vi ? b.vi : b.en}
                    </Text>
                    <Text numberOfLines={1} style={styles.rowSub}>
                      {hidden
                        ? vi
                          ? 'Đang ẩn — chạm biểu tượng để hiện'
                          : 'Hidden — tap the icon'
                        : vi
                          ? b.descVi
                          : b.descEn}
                    </Text>
                  </View>
                  {FOLDABLE.includes(id) && !hidden && (
                    <Tap
                      onPress={() => {
                        haptic('selection');
                        set({ ...L, folded: toggleIn(L.folded, id, !folded) });
                      }}
                      style={styles.mini}
                      hitSlop={4}
                      accessibilityLabel={
                        folded ? (vi ? 'Mở rộng' : 'Expand') : vi ? 'Thu gọn' : 'Fold'
                      }
                    >
                      <Ionicons
                        name={folded ? 'chevron-forward' : 'chevron-down'}
                        size={15}
                        color={folded ? palette.accent : UI.text3}
                      />
                    </Tap>
                  )}
                </View>
                {/* the grip */}
                <View
                  {...drag.grip(i)}
                  style={styles.grip}
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel={
                    vi ? `${b.vi}: kéo để đổi thứ tự` : `${b.en}: drag to reorder`
                  }
                  accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                  onAccessibilityAction={(e) => {
                    haptic('selection');
                    set(moveBlock(L, id, e.nativeEvent.actionName === 'increment' ? -1 : 1));
                  }}
                >
                  <Ionicons
                    name="reorder-three"
                    size={22}
                    color={drag.dragFrom === i ? palette.accent : UI.text3}
                  />
                </View>
              </Animated.View>
            );
          })}
        </View>
        <Text style={styles.hint}>
          {vi
            ? 'Giữ ≡ rồi kéo để đổi thứ tự. Mũi tên: thu gọn mục (chỉ còn tiêu đề, chạm để mở).'
            : 'Hold ≡ and drag to reorder. Chevron: fold a block to just its title.'}
        </Text>

        {/* ── shortcuts ── */}
        <Text style={styles.label}>
          {vi ? `LỐI TẮT · ${L.doors.length}/4` : `SHORTCUTS · ${L.doors.length}/4`}
        </Text>
        <View style={styles.doorGrid}>
          {DOORS.map((d) => {
            const at = L.doors.indexOf(d.id);
            const on = at >= 0;
            return (
              <Tap
                key={d.id}
                onPress={() => toggleDoor(d.id)}
                style={[
                  styles.doorChip,
                  on && { borderColor: palette.accent, backgroundColor: palette.accent + '14' },
                ]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
              >
                <Ionicons name={d.icon as any} size={15} color={d.tint} />
                <Text numberOfLines={1} style={[styles.doorText, on && { color: UI.text }]}>
                  {vi ? d.vi : d.en}
                </Text>
                {on && (
                  <View style={[styles.doorNum, { backgroundColor: palette.accent }]}>
                    <Text style={[styles.doorNumText, { color: palette.onAccent }]}>{at + 1}</Text>
                  </View>
                )}
              </Tap>
            );
          })}
        </View>
        <Text style={styles.hint}>
          {vi
            ? 'Chạm để bật / tắt. Đủ 4 rồi thì lối tắt mới thay cho ô số 4. Các lối tắt còn lại vẫn nằm trong nút “Thêm” trên Trang chủ.'
            : 'Tap to turn on / off. With 4 on, a new one replaces no. 4. The rest stay behind “More” on Home.'}
        </Text>

        <Tap
          onPress={() => {
            haptic('medium');
            set(DEFAULT_HOME);
            showToast(vi ? 'Đã khôi phục trang chủ mặc định' : 'Home reset to default');
          }}
          style={styles.reset}
        >
          <Ionicons name="refresh" size={15} color={HOLYSIC_COLORS.roseLike} />
          <Text style={styles.resetText}>{vi ? 'Khôi phục mặc định' : 'Reset to default'}</Text>
        </Tap>
      </ScrollView>
    </SheetModal>
  );
};

const styles = themedSheet(() => ({
  label: {
    color: UI.text3,
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 18,
    marginBottom: 8,
    marginHorizontal: 20,
  },
  presetRow: { paddingHorizontal: 16, gap: 10 },
  preset: {
    width: 138,
    padding: 12,
    borderRadius: 16,
    backgroundColor: UI.fg(0.06),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
    gap: 4,
  },
  presetIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  presetName: { color: UI.text, fontSize: 14.5, fontWeight: '800' },
  presetDesc: { color: UI.text3, fontSize: 12, lineHeight: 16 },
  card: {
    marginHorizontal: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 18,
    backgroundColor: UI.fg(0.05),
    borderWidth: 1,
    borderColor: UI.fg(0.07),
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowTitle: { color: UI.text, fontSize: 15, fontWeight: '700' },
  rowSub: { color: UI.text3, fontSize: 12.5, marginTop: 2 },
  sep: { height: 1, backgroundColor: UI.fg(0.07) },
  seg: {
    flexDirection: 'row',
    gap: 4,
    padding: 3,
    borderRadius: 12,
    backgroundColor: UI.fg(0.06),
    marginTop: 8,
    marginBottom: 10,
  },
  segBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    borderRadius: 9,
    paddingHorizontal: 4,
  },
  segText: { color: UI.text3, fontSize: 12.5, fontWeight: '700', flexShrink: 1 },
  nameInput: {
    width: 120,
    height: 36,
    borderRadius: 10,
    paddingHorizontal: 10,
    backgroundColor: UI.fg(0.08),
    color: UI.text,
    fontSize: 15,
  },
  blockRow: {
    height: BLOCK_ROW_H,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
    marginHorizontal: -8,
    paddingHorizontal: 8,
  },
  blockSep: { borderTopColor: UI.fg(0.07) },
  blockLifted: {
    borderRadius: 14,
    backgroundColor: UI.surface('#1C1A24'),
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  blockInner: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  grip: {
    width: 40,
    height: BLOCK_ROW_H,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -8,
  },
  eye: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.06),
  },
  mini: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.06),
  },
  hint: { color: UI.text3, fontSize: 12, marginHorizontal: 20, marginTop: 8, lineHeight: 17 },
  doorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  doorChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 11,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.04),
  },
  doorText: { color: UI.text2, fontSize: 13.5, fontWeight: '700' },
  doorNum: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doorNumText: { fontSize: 11, fontWeight: '900' },
  reset: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 24,
    marginHorizontal: 16,
    height: 46,
    borderRadius: 14,
    backgroundColor: UI.fg(0.05),
  },
  resetText: { color: HOLYSIC_COLORS.roseLike, fontSize: 15, fontWeight: '700' },
}));
