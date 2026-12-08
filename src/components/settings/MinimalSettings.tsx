// Settings › Player › Minimal player: how it opens, the idle fade, and which buttons stay.
// The player's ◐ switches looks in one tap; this page only shapes what "minimal" keeps.

import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import {
  HolySicPreferences,
  MINIMAL_DEFAULTS,
  MinimalItem,
  minimalHas,
} from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';

type Opt<T> = readonly (readonly [T, string])[];
type Pill = {
  id: MinimalItem;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  vi: string;
  en: string;
};

const GROUPS: { vi: string; en: string; items: Pill[] }[] = [
  {
    vi: 'Thanh trên',
    en: 'Top bar',
    items: [
      { id: 'mv', icon: 'videocam-outline', vi: 'Nút MV', en: 'Video button' },
      { id: 'quality', icon: 'sparkles-outline', vi: 'Nhãn chất lượng', en: 'Quality badge' },
    ],
  },
  {
    vi: 'Quanh nút phát',
    en: 'Around play',
    items: [
      { id: 'shuffleRepeat', icon: 'shuffle', vi: 'Trộn & lặp', en: 'Shuffle & repeat' },
      { id: 'volume', icon: 'volume-medium-outline', vi: 'Âm lượng', en: 'Volume' },
      { id: 'status', icon: 'ellipse-outline', vi: 'Dòng trạng thái', en: 'Status line' },
    ],
  },
  {
    vi: 'Hàng icon dưới cùng',
    en: 'Icon row at the bottom',
    items: [
      { id: 'lyrics', icon: 'chatbubble-ellipses-outline', vi: 'Lời', en: 'Lyrics' },
      { id: 'queue', icon: 'list', vi: 'Hàng chờ', en: 'Queue' },
      { id: 'output', icon: 'radio-outline', vi: 'Thiết bị phát', en: 'Output' },
      { id: 'sleep', icon: 'moon-outline', vi: 'Hẹn giờ', en: 'Sleep timer' },
      { id: 'audioLab', icon: 'options-outline', vi: 'Audio Lab', en: 'Audio Lab' },
      { id: 'pip', icon: 'albums-outline', vi: 'PiP', en: 'PiP' },
    ],
  },
  {
    vi: 'Trang lời',
    en: 'Lyrics page',
    items: [
      {
        id: 'lyricsTools',
        icon: 'construct-outline',
        vi: 'Luôn hiện công cụ lời',
        en: 'Always show lyrics tools',
      },
    ],
  },
];

export const MinimalSettings: React.FC<{ fontFamily?: string }> = ({ fontFamily }) => {
  const { prefs, updatePrefs, palette, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  const set = (patch: Partial<HolySicPreferences>) => {
    haptic('selection');
    updatePrefs(patch);
  };
  const show = prefs.minimalShow || {};
  const custom = (Object.keys(MINIMAL_DEFAULTS) as MinimalItem[]).some(
    (k) => minimalHas(show, k) !== MINIMAL_DEFAULTS[k]
  );

  function segments<T extends string | number>(
    value: T,
    options: Opt<T>,
    onPick: (v: T) => void,
    label: string
  ) {
    return (
      <View style={styles.segments} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map(([id, text]) => {
          const sel = value === id;
          return (
            <Tap
              key={String(id)}
              onPress={() => onPick(id)}
              style={[styles.segment, sel && { backgroundColor: palette.accent }]}
              accessibilityRole="radio"
              accessibilityState={{ selected: sel }}
            >
              <Text
                numberOfLines={1}
                style={[styles.segmentText, { color: sel ? palette.onAccent : UI.fg(0.9) }]}
              >
                {text}
              </Text>
            </Tap>
          );
        })}
      </View>
    );
  }

  return (
    <>
      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Giao diện tối giản' : 'Minimal player'}
      </Text>
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={[styles.icon, { backgroundColor: palette.accent + '26' }]}>
            <Ionicons name="contrast" size={17} color={palette.accent} />
          </View>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>
              {vi ? 'Dùng giao diện tối giản' : 'Use the minimal player'}
            </Text>
            <Text style={styles.rowDesc}>
              {vi
                ? 'Chỉ giữ ảnh bìa, tên bài, thanh tua, nút phát và chuyển bài. Trên trình phát: chạm ◐ để chuyển qua lại, giữ ◐ để đổi kiểu.'
                : 'Just the cover, title, seek bar, play and skip. In the player: tap ◐ to switch, hold it for styles.'}
            </Text>
          </View>
          <Switch
            value={!!prefs.playerMinimal}
            onValueChange={(v) => set({ playerMinimal: v })}
            trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
            accessibilityLabel={vi ? 'Giao diện tối giản' : 'Minimal player'}
          />
        </View>

        <Text style={[styles.subLabel, { marginTop: 12 }]}>
          {vi ? 'Khi mở trình phát' : 'When the player opens'}
        </Text>
        {segments(
          prefs.minimalOpen || 'last',
          [
            ['last', vi ? 'Như lần trước' : 'As left'],
            ['full', vi ? 'Đầy đủ' : 'Full'],
            ['minimal', vi ? 'Tối giản' : 'Minimal'],
          ] as Opt<HolySicPreferences['minimalOpen']>,
          (v) => set({ minimalOpen: v }),
          'open as'
        )}

        <Text style={[styles.subLabel, { marginTop: 14 }]}>
          {vi ? 'Tự lắng các nút' : 'Fade the buttons'}
        </Text>
        {segments(
          prefs.minimalDimSec ?? 5,
          [
            [0, vi ? 'Tắt' : 'Off'],
            [3, '3 s'],
            [5, '5 s'],
            [8, '8 s'],
            [10, '10 s'],
          ] as Opt<number>,
          (v) => set({ minimalDimSec: v }),
          'idle fade'
        )}
        <Text style={styles.rowDesc}>
          {vi
            ? 'Khi đang phát mà không chạm, thanh trên và hàng icon mờ dần để ảnh bìa và lời nổi bật. Chạm bất kỳ đâu là sáng lại ngay. Không mờ khi đang dừng hoặc khi bật VoiceOver.'
            : 'While playing and untouched, the top bar and icon row fade back so the cover and lyrics stand out. Any touch brings them back. Never while paused or with VoiceOver.'}
        </Text>
      </View>

      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Giữ lại khi tối giản' : 'Keep in the minimal player'}
      </Text>
      <View style={styles.card}>
        {GROUPS.map((g, gi) => (
          <View key={g.en} style={gi > 0 && { marginTop: 14 }}>
            <Text style={styles.subLabel}>{vi ? g.vi : g.en}</Text>
            <View style={styles.pills}>
              {g.items.map((it) => {
                const on = minimalHas(show, it.id);
                return (
                  <Tap
                    key={it.id}
                    onPress={() => set({ minimalShow: { ...show, [it.id]: !on } })}
                    style={[
                      styles.pill,
                      on && { backgroundColor: palette.accent + '2E', borderColor: palette.accent },
                    ]}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={vi ? it.vi : it.en}
                  >
                    <Ionicons name={it.icon} size={14} color={on ? palette.accent : UI.fg(0.7)} />
                    <Text style={[styles.pillText, on && { color: palette.accent }]}>
                      {vi ? it.vi : it.en}
                    </Text>
                  </Tap>
                );
              })}
            </View>
          </View>
        ))}
        <Text style={styles.rowDesc}>
          {vi
            ? 'Phần ẩn đi vẫn ở trong nút ⋯ của trình phát; Trộn và Lặp có ở đầu Hàng chờ. Thứ gì đang bật (hẹn giờ, lặp 1 bài, Audio Lab…) hiện ở dòng trạng thái.'
            : "What's hidden stays in the player's ⋯; shuffle and repeat are at the top of the queue. Anything that is on (sleep timer, repeat one, Audio Lab…) shows in the status line."}
        </Text>
        {custom && (
          <Tap
            onPress={() => set({ minimalShow: {} })}
            style={styles.resetBtn}
            accessibilityRole="button"
          >
            <Ionicons name="refresh" size={14} color={palette.accent} />
            <Text style={[styles.pillText, { color: palette.accent }]}>
              {vi ? 'Về mặc định' : 'Reset to default'}
            </Text>
          </Tap>
        )}
      </View>
    </>
  );
};

const styles = themedSheet(() => ({
  groupTitle: {
    color: UI.fg(0.6),
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 20,
    marginBottom: 8,
    marginLeft: 4,
  },
  card: {
    padding: 15,
    borderRadius: 22,
    backgroundColor: UI.fg(0.045),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rowTitle: { color: UI.text, fontSize: 14.5, fontWeight: '700' },
  rowDesc: { color: UI.text2, fontSize: 12, lineHeight: 17, marginTop: 8 },
  subLabel: { color: UI.fg(0.88), fontSize: 13, fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.08),
  },
  segments: {
    flexDirection: 'row',
    gap: 4,
    padding: 3,
    borderRadius: 13,
    backgroundColor: UI.fg(0.06),
    marginTop: 8,
  },
  segment: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: 'center',
  },
  segmentText: { fontSize: 12.5, fontWeight: '700' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.04),
  },
  pillText: { color: UI.fg(0.85), fontSize: 12.5, fontWeight: '700' },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: UI.fg(0.06),
  },
}));
