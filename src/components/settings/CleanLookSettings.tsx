// Settings › Look › Clean look: one folded card for the small labels around the app that rarely
// help while listening. Folded it is a single row ("2 hidden"); open, a switch per label, grouped
// by where it shows — so a cleaner app never costs more buttons on the page.

import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { CLEAN_DEFAULTS, CleanItem, cleanHides } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';

type Row = { id: CleanItem; vi: string; en: string; hintVi: string; hintEn: string };

const GROUPS: { vi: string; en: string; rows: Row[] }[] = [
  {
    vi: 'Trình phát',
    en: 'Player',
    rows: [
      {
        id: 'chipMvAudio',
        vi: '“Tiếng từ MV”',
        en: '“Video audio”',
        hintVi: 'Nhãn khi âm thanh lấy từ video',
        hintEn: 'When the sound comes from the video',
      },
      {
        id: 'chipOffline',
        vi: '“Đã tải”',
        en: '“Offline”',
        hintVi: 'Nhãn khi đang phát bản đã tải',
        hintEn: 'When a downloaded copy is playing',
      },
      {
        id: 'chipOutput',
        vi: 'Tên tai nghe / loa',
        en: 'Headphones / speaker name',
        hintVi: 'Trong dòng trạng thái của trình phát gọn',
        hintEn: 'In the minimal player’s status line',
      },
      {
        id: 'mvBadge',
        vi: 'Nhãn “MV · 1080p”',
        en: '“MV · 1080p” badge',
        hintVi: 'Hiện khi chạm vào video (nút tuỳ chọn MV)',
        hintEn: 'Shown when you tap the video (video options)',
      },
    ],
  },
  {
    vi: 'Danh sách bài',
    en: 'Song lists',
    rows: [
      {
        id: 'rowOffline',
        vi: 'Dấu ↓ bài đã tải',
        en: '↓ on downloaded songs',
        hintVi: 'Mũi tên xanh trước tên nghệ sĩ',
        hintEn: 'The green arrow before the artist',
      },
      {
        id: 'rowQuality',
        vi: 'Nhãn chất lượng',
        en: 'Quality pill',
        hintVi: 'Lossless / Hi-Res / AAC trên từng dòng',
        hintEn: 'Lossless / Hi-Res / AAC on every row',
      },
    ],
  },
  {
    vi: 'Trang lời',
    en: 'Lyrics page',
    rows: [
      {
        id: 'lyricsKind',
        vi: '“Từng chữ / Lời thường”',
        en: '“Word / Plain”',
        hintVi: 'Sau tên nguồn lời trên thanh công cụ',
        hintEn: 'After the source name in the toolbar',
      },
      {
        id: 'lyricsFooter',
        vi: 'Dòng nguồn cuối lời',
        en: 'Source line at the end',
        hintVi: '“Lyrics powered by …”',
        hintEn: '“Lyrics powered by …”',
      },
    ],
  },
];

const ALL = Object.keys(CLEAN_DEFAULTS) as CleanItem[];

export const CleanLookSettings: React.FC<{ fontFamily?: string }> = ({ fontFamily }) => {
  const { prefs, updatePrefs, palette, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  const [open, setOpen] = useState(false);
  const hide = prefs.cleanHide || {};
  const hiddenN = ALL.filter((k) => cleanHides(hide, k)).length;
  const custom = ALL.some((k) => cleanHides(hide, k) !== CLEAN_DEFAULTS[k]);
  const set = (k: CleanItem, hidden: boolean) => {
    haptic('selection');
    const next = { ...hide, [k]: hidden };
    if (hidden === CLEAN_DEFAULTS[k]) delete next[k]; // back to the default: forget it
    updatePrefs({ cleanHide: next });
  };

  return (
    <View style={styles.card}>
      <Tap
        feedback="opacity"
        onPress={() => {
          haptic('selection');
          setOpen((o) => !o);
        }}
        style={styles.head}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={vi ? 'Giao diện gọn' : 'Clean look'}
      >
        <View style={[styles.icon, { backgroundColor: palette.accent + '22' }]}>
          <Ionicons name="eye-off-outline" size={16} color={palette.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, fontFamily ? { fontFamily } : null]}>
            {vi ? 'Giao diện gọn' : 'Clean look'}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {vi
              ? `Ẩn ${hiddenN}/${ALL.length} nhãn nhỏ · bật lại bất cứ lúc nào`
              : `${hiddenN} of ${ALL.length} small labels hidden · bring any back`}
          </Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={UI.fg(0.4)} />
      </Tap>

      {open && (
        <View style={{ paddingBottom: 4 }}>
          {GROUPS.map((g) => (
            <View key={g.en}>
              <Text style={styles.group}>{vi ? g.vi : g.en}</Text>
              {g.rows.map((r) => {
                const shown = !cleanHides(hide, r.id);
                return (
                  <View key={r.id} style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{vi ? r.vi : r.en}</Text>
                      <Text style={styles.rowHint} numberOfLines={1}>
                        {vi ? r.hintVi : r.hintEn}
                      </Text>
                    </View>
                    <Switch
                      value={shown}
                      onValueChange={(v) => set(r.id, !v)}
                      trackColor={{ true: palette.accent, false: UI.fg(0.15) }}
                      accessibilityLabel={`${vi ? 'Hiện' : 'Show'} ${vi ? r.vi : r.en}`}
                    />
                  </View>
                );
              })}
            </View>
          ))}
          {custom && (
            <Tap
              feedback="opacity"
              onPress={() => {
                haptic('selection');
                updatePrefs({ cleanHide: {} });
              }}
              style={styles.reset}
              accessibilityRole="button"
            >
              <Ionicons name="refresh" size={13} color={palette.accent} />
              <Text style={[styles.resetText, { color: palette.accent }]}>
                {vi ? 'Về mặc định' : 'Back to defaults'}
              </Text>
            </Tap>
          )}
        </View>
      )}
    </View>
  );
};

const styles = themedSheet(() => ({
  card: {
    marginTop: 14,
    paddingHorizontal: 15,
    borderRadius: 22,
    backgroundColor: UI.fg(0.045),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  icon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  title: { color: UI.text, fontSize: 15, fontWeight: '700' },
  sub: { color: UI.text2, fontSize: 12, marginTop: 2 },
  group: {
    color: UI.text3,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 8,
    marginBottom: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: UI.fg(0.06),
  },
  rowTitle: { color: UI.text, fontSize: 14, fontWeight: '600' },
  rowHint: { color: UI.text2, fontSize: 11.5, marginTop: 1 },
  reset: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 10,
  },
  resetText: { fontSize: 13, fontWeight: '700' },
}));
