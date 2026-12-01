// The ⋯ sheet of Home — "Lối tắt & tuỳ chỉnh". Everything that customises Home lives here, out of
// the way of the music:
//  • Lối tắt: all twelve shortcuts. Tap one to open it; tap its pin to put it on Home (up to four —
//    a fifth takes the last slot).
//  • Các mục: show / hide each block, move it up / down (or hold ≡ and drag), unfold a folded one.
//  • Đầu trang & hiệu ứng: the name it greets, the line about your listening, mood tabs, the
//    aura behind the page (your music / accent / off), motion, and the accent colour.
//  • Kiểu có sẵn + reset.
// Every change applies at once.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Animated,
  Platform,
  ScrollView,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ACCENT_PRESETS } from '../../constants/preferences';
import { DISPLAY_SERIF, HOLYSIC_COLORS } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import {
  applyPreset,
  DEFAULT_HOME,
  DoorId,
  DOORS,
  HOME_BLOCKS,
  HOME_PRESETS,
  HomeHero,
  HomeLayout,
  moveBlock,
  moveBlockTo,
  pinDoor,
  toggleIn,
} from '../../services/home/homeLayout';
import { T as UI, themedSheet } from '../../theme/ui';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';
import { useDragReorder } from '../ui/useDragReorder';
import { HomeEditorStore, useHomeEditorOpen } from './homeEditorStore';
import { doorTint } from './HomeParts';
import { ToastStore } from '../../services/ui/toastStore';
import { useOpenDoor } from './useOpenDoor';

const BLOCK_ROW_H = 60;
/** the accent swatches offered here (the full set stays in Settings › Giao diện) */
const ACCENTS = ['dynamic', 'rose', 'violet', 'sky', 'emerald', 'amber'];

export const HomeEditor: React.FC = () => {
  const open = useHomeEditorOpen();
  const { prefs, updatePrefs, palette, haptic } = useHolySic();
  const openDoor = useOpenDoor();
  const insets = useSafeAreaInsets();
  const winW = useWindowDimensions().width;
  // narrow phones (SE 1st gen, 320 pt): segment labels without icons so they fit
  const narrow = winW < 360;
  const vi = prefs.language === 'vi';
  const L = prefs.homeLayout || DEFAULT_HOME;
  const set = (next: HomeLayout) => updatePrefs({ homeLayout: next });
  /** a change that rewrites much (reset, a preset, a swapped pin) says so with an Undo */
  const undoable = (msg: string, prev: HomeLayout) =>
    ToastStore.show(msg, undefined, {
      label: vi ? 'Hoàn tác' : 'Undo',
      onPress: () => {
        haptic('selection');
        updatePrefs({ homeLayout: prev });
      },
    });
  // blocks: hold the grip and drag, or use the arrows (VoiceOver: adjustable up / down)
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

  const doorName = (x: DoorId) => {
    const d = DOORS.find((y) => y.id === x);
    return d ? (vi ? d.vi : d.en) : x;
  };
  const togglePin = (id: DoorId) => {
    haptic('selection');
    const prev = L;
    const { layout, replaced } = pinDoor(L, id);
    set(layout);
    const pinned = layout.doors.includes(id);
    undoable(
      replaced
        ? vi
          ? `Đã thay “${doorName(replaced)}” bằng “${doorName(id)}”`
          : `Swapped “${doorName(replaced)}” for “${doorName(id)}”`
        : pinned
          ? vi
            ? `Đã ghim “${doorName(id)}” ra trang chủ`
            : `“${doorName(id)}” pinned to Home`
          : vi
            ? `Đã bỏ ghim “${doorName(id)}”`
            : `“${doorName(id)}” unpinned`,
      prev
    );
  };
  // open a shortcut: the sheet goes first (iOS shows one sheet at a time)
  const openFeature = (id: DoorId) => {
    close();
    setTimeout(() => openDoor(id), Platform.OS === 'ios' ? 450 : 0);
  };

  const HEROES: { id: HomeHero; vi: string; en: string; icon: string }[] = [
    { id: 'aura', vi: 'Theo nhạc', en: 'Your music', icon: 'color-palette' },
    { id: 'accent', vi: 'Màu nhấn', en: 'Accent', icon: 'ellipse' },
    { id: 'calm', vi: 'Tắt', en: 'Off', icon: 'moon' },
  ];
  const tileW = Math.floor((winW - 32) / 4);

  const switchRow = (
    title: string,
    sub: string,
    value: boolean,
    onChange: (v: boolean) => void,
    first = false
  ) => (
    <>
      {!first && <View style={styles.sep} />}
      <View style={styles.row}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.rowTitle}>{title}</Text>
          <Text style={styles.rowSub}>{sub}</Text>
        </View>
        <Switch
          value={value}
          onValueChange={(v) => {
            haptic('selection');
            onChange(v);
          }}
          trackColor={{ true: palette.accent, false: UI.fg(0.18) }}
          accessibilityLabel={title}
        />
      </View>
    </>
  );

  return (
    <SheetModal
      visible={open}
      onClose={close}
      title={vi ? 'Lối tắt & tuỳ chỉnh' : 'Shortcuts & options'}
      subtitle={vi ? 'Trang chủ · thay đổi áp dụng ngay' : 'Home · changes apply right away'}
      fontFamily={DISPLAY_SERIF}
      closeLabel={vi ? 'Xong' : 'Done'}
      canGestureClose={canGestureClose}
    >
      <ScrollView
        scrollEnabled={drag.dragFrom === null}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        {/* ── shortcuts ── */}
        <Text style={styles.label}>
          {vi ? `LỐI TẮT · ĐÃ GHIM ${L.doors.length}/4` : `SHORTCUTS · ${L.doors.length}/4 PINNED`}
        </Text>
        <View style={styles.feat}>
          {DOORS.map((d) => {
            const at = L.doors.indexOf(d.id);
            const pinned = at >= 0;
            const label = vi ? d.vi : d.en;
            return (
              <View key={d.id} style={[styles.featItem, { width: tileW }]}>
                <Tap
                  onPress={() => openFeature(d.id)}
                  onLongPress={() => togglePin(d.id)}
                  style={styles.featTap}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityHint={vi ? 'Mở. Giữ lâu để ghim' : 'Opens. Hold to pin'}
                >
                  <View
                    style={[
                      styles.featIcon,
                      pinned && {
                        borderColor: palette.accent,
                        backgroundColor: palette.accent + '1A',
                      },
                    ]}
                  >
                    <Ionicons name={d.icon as any} size={21} color={doorTint(d.tint)} />
                  </View>
                  <Text numberOfLines={1} style={[styles.featText, pinned && { color: UI.text }]}>
                    {label}
                  </Text>
                </Tap>
                <Tap
                  feedback="opacity"
                  onPress={() => togglePin(d.id)}
                  hitSlop={8}
                  style={[
                    styles.pin,
                    { left: tileW / 2 + 12 },
                    pinned && { backgroundColor: palette.accent, borderColor: palette.accent },
                  ]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: pinned }}
                  accessibilityLabel={vi ? `Ghim ${label} ra trang chủ` : `Pin ${label} to Home`}
                >
                  {pinned ? (
                    <Text style={[styles.pinNum, { color: palette.onAccent }]}>{at + 1}</Text>
                  ) : (
                    <Ionicons name="pin-outline" size={11} color={UI.text3} />
                  )}
                </Tap>
              </View>
            );
          })}
        </View>
        <Text style={styles.hint}>
          {vi
            ? 'Chạm để mở. Chạm ghim (hoặc giữ lâu) để đưa ra trang chủ, tối đa 4 — ghim cái thứ 5 sẽ thay ô số 4. Bỏ ghim hết thì hàng lối tắt biến mất.'
            : 'Tap to open. Tap the pin (or hold) to put it on Home, up to 4 — a fifth replaces no. 4. Unpin all and the row disappears.'}
        </Text>

        {/* ── blocks ── */}
        <Text style={styles.label}>{vi ? 'CÁC MỤC TRÊN TRANG CHỦ' : 'BLOCKS ON HOME'}</Text>
        <View style={styles.card}>
          {L.order.map((id, i) => {
            const b = HOME_BLOCKS.find((x) => x.id === id);
            if (!b) return null; // never expected: the layout is normalised on load and restore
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
                    size={21}
                    color={drag.dragFrom === i ? palette.accent : UI.text3}
                  />
                </View>
                <Tap
                  feedback="opacity"
                  disabled={!folded || hidden}
                  onPress={() => {
                    haptic('selection');
                    set({ ...L, folded: toggleIn(L.folded, id, false) });
                  }}
                  style={[styles.blockText, hidden && { opacity: 0.45 }]}
                >
                  <Text numberOfLines={1} style={styles.rowTitle}>
                    {vi ? b.vi : b.en}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.rowSub, folded && !hidden && { color: palette.accent }]}
                  >
                    {hidden
                      ? vi
                        ? 'Đang ẩn'
                        : 'Hidden'
                      : folded
                        ? vi
                          ? 'Đang thu gọn · chạm để mở'
                          : 'Folded · tap to open'
                        : vi
                          ? b.descVi
                          : b.descEn}
                  </Text>
                </Tap>
                <Tap
                  feedback="opacity"
                  disabled={i === 0}
                  onPress={() => {
                    haptic('selection');
                    set(moveBlock(L, id, -1));
                  }}
                  style={[styles.mv, i === 0 && { opacity: 0.3 }]}
                  hitSlop={4}
                  accessibilityLabel={vi ? `Đưa ${b.vi} lên` : `Move ${b.en} up`}
                >
                  <Ionicons name="chevron-up" size={16} color={UI.text2} />
                </Tap>
                <Tap
                  feedback="opacity"
                  disabled={i === L.order.length - 1}
                  onPress={() => {
                    haptic('selection');
                    set(moveBlock(L, id, 1));
                  }}
                  style={[styles.mv, i === L.order.length - 1 && { opacity: 0.3 }]}
                  hitSlop={4}
                  accessibilityLabel={vi ? `Đưa ${b.vi} xuống` : `Move ${b.en} down`}
                >
                  <Ionicons name="chevron-down" size={16} color={UI.text2} />
                </Tap>
                <Switch
                  value={!hidden}
                  onValueChange={(v) => {
                    haptic('selection');
                    set({ ...L, hidden: toggleIn(L.hidden, id, !v) });
                  }}
                  trackColor={{ true: palette.accent, false: UI.fg(0.18) }}
                  style={styles.blockSwitch}
                  accessibilityLabel={vi ? b.vi : b.en}
                />
              </Animated.View>
            );
          })}
        </View>
        <Text style={styles.hint}>
          {vi
            ? 'Mục nào chưa đủ dữ liệu nghe sẽ tự ẩn, kể cả khi đang bật. Chạm tiêu đề một mục trên trang chủ để thu gọn nó.'
            : 'A block without enough listening data stays hidden even when on. Tap a block’s title on Home to fold it.'}
        </Text>

        {/* ── top of the page & effects ── */}
        <Text style={styles.label}>
          {vi ? 'ĐẦU TRANG & HIỆU ỨNG' : 'TOP OF THE PAGE & EFFECTS'}
        </Text>
        <View style={styles.card}>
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
          {switchRow(
            vi ? 'Câu về thói quen nghe' : 'Your listening line',
            vi
              ? '“Tuần này bạn nghe … nhiều nhất” — chỉ khi đủ dữ liệu'
              : '“This week you played … the most” — only with enough data',
            L.insight,
            (v) => set({ ...L, insight: v })
          )}
          {switchRow(
            vi ? 'Tab tâm trạng' : 'Mood tabs',
            vi
              ? 'V-Pop, Thư giãn, Tập trung… dưới lời chào'
              : 'V-Pop, Chill, Focus… under the greeting',
            L.moods,
            (v) => set({ ...L, moods: v })
          )}
          <View style={styles.sep} />
          <Text style={[styles.rowTitle, { marginTop: 12 }]}>
            {vi ? 'Nền màu sau đầu trang' : 'Aura behind the top'}
          </Text>
          <Text style={styles.rowSub}>
            {vi
              ? 'Theo nhạc: màu từ bài đang phát, hoặc từ những bài bạn nghe nhiều'
              : 'Your music: colours of what’s playing, or of what you play most'}
          </Text>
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
                  accessibilityRole="radio"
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
          {switchRow(
            vi ? 'Chuyển động' : 'Motion',
            vi
              ? 'Nền trôi chậm, các mục hiện dần khi cuộn · tự tắt khi bật Giảm chuyển động'
              : 'Slow drift, blocks ease in as you scroll · off with Reduce Motion',
            L.motion,
            (v) => set({ ...L, motion: v })
          )}
          <View style={styles.sep} />
          <Text style={[styles.rowTitle, { marginTop: 12 }]}>{vi ? 'Màu nhấn' : 'Accent'}</Text>
          <View style={styles.acc}>
            {ACCENTS.map((k) => ACCENT_PRESETS.find((a) => a.id === k)!)
              .filter(Boolean)
              .map((a) => {
                const on = prefs.accentColor === a.color;
                return (
                  <Tap
                    key={a.id}
                    onPress={() => {
                      haptic('selection');
                      updatePrefs({ accentColor: a.color });
                    }}
                    style={[
                      styles.swatch,
                      {
                        backgroundColor: a.color === 'dynamic' ? UI.surface('#2A2A36') : a.color,
                      },
                      on && styles.swatchOn,
                    ]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={vi ? a.vi : a.en}
                  >
                    {a.color === 'dynamic' && (
                      <Ionicons name="color-palette" size={15} color={UI.text} />
                    )}
                  </Tap>
                );
              })}
          </View>
          <Text style={[styles.rowSub, { marginBottom: 12 }]}>
            {vi
              ? 'Ô đầu là “Theo bìa”. Thêm màu trong Cài đặt › Giao diện.'
              : 'The first one follows the artwork. More in Settings › Look.'}
          </Text>
        </View>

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
                undoable(vi ? `Đã dùng kiểu “${p.vi}”` : `“${p.en}” applied`, L);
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

        <Tap
          onPress={() => {
            haptic('medium');
            set(DEFAULT_HOME);
            undoable(vi ? 'Đã khôi phục trang chủ mặc định' : 'Home reset to default', L);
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
    letterSpacing: 1.4,
    marginTop: 22,
    marginBottom: 10,
    marginHorizontal: 20,
  },
  card: {
    marginHorizontal: 16,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: UI.fg(0.05),
    borderWidth: 1,
    borderColor: UI.fg(0.07),
  },
  feat: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16, rowGap: 14 },
  featItem: { alignItems: 'center' },
  featTap: { alignItems: 'center', gap: 7, width: '100%', paddingTop: 4 },
  featIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.05),
  },
  featText: { color: UI.text2, fontSize: 11.5, fontWeight: '600', maxWidth: '94%' },
  pin: {
    position: 'absolute',
    top: 0,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: UI.fg(0.16),
    backgroundColor: UI.surface('#1A1714'),
  },
  pinNum: { fontSize: 11, fontWeight: '900' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  rowTitle: { color: UI.text, fontSize: 15, fontWeight: '700' },
  rowSub: { color: UI.text3, fontSize: 12.5, marginTop: 2 },
  sep: { height: 1, backgroundColor: UI.fg(0.07) },
  seg: {
    flexDirection: 'row',
    gap: 4,
    padding: 3,
    borderRadius: 12,
    backgroundColor: UI.fg(0.06),
    marginTop: 10,
    marginBottom: 12,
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
  acc: { flexDirection: 'row', gap: 10, paddingTop: 10, paddingBottom: 8 },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchOn: { borderColor: UI.fg(1), borderWidth: 3 },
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
    gap: 4,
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
  grip: {
    width: 34,
    height: BLOCK_ROW_H,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
  },
  blockText: { flex: 1, minWidth: 0, justifyContent: 'center', height: BLOCK_ROW_H },
  mv: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.06),
  },
  blockSwitch: { marginLeft: 6 },
  hint: { color: UI.text3, fontSize: 12, marginHorizontal: 20, marginTop: 8, lineHeight: 17 },
  presetRow: { paddingHorizontal: 16, gap: 10 },
  preset: {
    width: 138,
    padding: 12,
    borderRadius: 16,
    backgroundColor: UI.fg(0.05),
    borderWidth: 1,
    borderColor: UI.fg(0.07),
  },
  presetIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  presetName: { color: UI.text, fontSize: 14, fontWeight: '700' },
  presetDesc: { color: UI.text3, fontSize: 12, marginTop: 2, lineHeight: 16 },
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
