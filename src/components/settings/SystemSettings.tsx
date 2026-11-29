// Settings cards for what HolySic does outside its own screens:
//  • Lyrics › Lock Screen: the sung line on the Now Playing card
//  • Player › StandBy: the Bedside clock when the phone charges lying on its side

import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Platform, StyleSheet, Switch, Text, View } from 'react-native';
import { HolySicPreferences } from '../../constants/preferences';
import { useLockLineStatus } from '../../services/nowPlaying/lockLine';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';

type Mode = HolySicPreferences['lockLyrics'];

export const LockLyricsCard: React.FC<{ fontFamily?: string }> = ({ fontFamily }) => {
  const { prefs, updatePrefs, palette, haptic, currentTrack } = useHolySic();
  const vi = prefs.language === 'vi';
  const mode: Mode = prefs.lockLyrics ?? 'sub';
  const opts: [Mode, string][] = [
    ['off', vi ? 'Tắt' : 'Off'],
    ['sub', vi ? 'Dòng phụ' : 'Small line'],
    ['title', vi ? 'Dòng chính' : 'Big line'],
  ];
  const title = currentTrack?.title || (vi ? 'Tên bài hát' : 'Song title');
  const artist = currentTrack?.artist || (vi ? 'Nghệ sĩ' : 'Artist');
  // a small Lock Screen card preview: what the chosen mode looks like
  const st = useLockLineStatus();
  // what is happening right now — tells "this song has no timed lyrics" from "not working"
  const live: { text: string; color: string } =
    st.state === 'showing'
      ? { text: (vi ? 'Đang hiện: “' : 'Showing: “') + st.line + '”', color: '#34D399' }
      : st.state === 'between'
        ? {
            text: vi
              ? 'Đang chờ câu hát tiếp theo (đoạn nhạc dạo / nghỉ)'
              : 'Waiting for the next sung line (intro / break)',
            color: UI.text2,
          }
        : st.state === 'untimed'
          ? {
              text: vi
                ? 'Bài này chỉ có lời tĩnh (không có thời gian) — khung hiện tên nghệ sĩ'
                : 'This song only has untimed lyrics — the card shows the artist',
              color: '#FBBF24',
            }
          : st.state === 'noLyrics'
            ? {
                text: vi ? 'Bài này chưa có lời' : 'No lyrics for this song',
                color: '#FBBF24',
              }
            : st.state === 'failed'
              ? {
                  text: vi
                    ? 'Đang chờ bài hát vào trình phát…'
                    : 'Waiting for the song to reach the player…',
                  color: '#FBBF24',
                }
              : st.state === 'off'
                ? { text: vi ? 'Đang tắt' : 'Off', color: UI.text2 }
                : { text: vi ? 'Chưa phát bài nào' : 'Nothing playing', color: UI.text2 };
  // the preview follows the real line while one is being sung
  const line =
    st.state === 'showing' ? st.line : vi ? 'Dòng lời đang hát…' : 'The line being sung…';
  const big = mode === 'title' ? line : title;
  const small = mode === 'off' ? artist : mode === 'title' ? `${title} · ${artist}` : line;
  return (
    <>
      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Lời trên màn hình khoá' : 'Lyrics on the Lock Screen'}
      </Text>
      <View style={styles.card}>
        <View style={styles.preview} accessible={false}>
          <View style={[styles.previewArt, { backgroundColor: palette.accent + '55' }]}>
            <Ionicons name="musical-notes" size={16} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={styles.previewBig}>
              {big}
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.previewSmall, mode === 'sub' && { color: palette.accent }]}
            >
              {small}
            </Text>
          </View>
          <Ionicons name="play" size={18} color="#FFFFFF" />
        </View>
        <View style={styles.liveRow}>
          <View style={[styles.liveDot, { backgroundColor: live.color }]} />
          <Text style={[styles.liveText, { color: live.color }]} numberOfLines={2}>
            {live.text}
          </Text>
        </View>
        <View style={styles.segments} accessibilityRole="radiogroup">
          {opts.map(([id, text]) => {
            const sel = mode === id;
            return (
              <Tap
                key={id}
                onPress={() => {
                  haptic('selection');
                  updatePrefs({ lockLyrics: id });
                }}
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
        <Text style={styles.rowDesc}>
          {vi
            ? 'Câu đang hát hiện ngay trên khung phát nhạc ở màn hình khoá và Trung tâm điều khiển — cả trên màn hình ô tô, tai nghe có màn hình. Cần lời có thời gian (lời chạy). Giữa các câu và khi bài không có lời, khung hiện tên nghệ sĩ như thường.'
            : 'The line being sung shows on the Now Playing card on the Lock Screen and in Control Center — and on car screens and headsets with a display. Needs timed lyrics. Between lines, and for songs without lyrics, the card shows the artist as usual.'}
          {Platform.OS === 'web'
            ? vi
              ? ' Trên web: hiện ở bảng điều khiển phát nhạc của trình duyệt.'
              : ' On the web: shown in the browser’s media controls.'
            : ''}
        </Text>
      </View>
    </>
  );
};

export const StandbyCard: React.FC<{ fontFamily?: string }> = ({ fontFamily }) => {
  const { prefs, updatePrefs, palette, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  if (Platform.OS === 'web') return null; // no charger / accelerometer to watch there
  const on = prefs.standbyAuto !== false;
  return (
    <>
      <Text style={[styles.groupTitle, { fontFamily }]}>StandBy</Text>
      <View style={styles.card}>
        <View style={[styles.switchRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
          <View style={[styles.icon, { backgroundColor: '#FF8A3D26' }]}>
            <Ionicons name="battery-charging" size={17} color="#FF8A3D" />
          </View>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>
              {vi ? 'Tự bật đồng hồ khi sạc nằm ngang' : 'Clock when charging on its side'}
            </Text>
            <Text style={styles.rowDesc}>
              {vi
                ? 'Đang mở HolySic, cắm sạc và đặt máy nằm ngang yên một chỗ (trên giá, tựa vào đồ trên bàn) khoảng 3 giây: trình phát mở kiểu Đầu giường, xoay ngang, giữ màn hình sáng. Từ 22 giờ đến 6 giờ đồng hồ dịu hơn và ngả sang màu ấm. Dựng máy lên, rút sạc, đóng trình phát hoặc chọn kiểu khác là thoát, kiểu cũ của bạn trở lại. Cầm máy nằm ngang trên tay thì không bật.'
                : 'With HolySic open, charging and resting still on its side (on a stand, against something) for about 3 s: the player opens on the Bedside clock, sideways, screen kept on. From 10 pm to 6 am the clock is softer and warmer. Stand it up, unplug, close the player or pick another style to leave — your style comes back. Holding it sideways in your hand never starts it.'}
            </Text>
          </View>
          <Switch
            value={on}
            onValueChange={(v) => {
              haptic('selection');
              updatePrefs({ standbyAuto: v });
            }}
            trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
            accessibilityLabel="StandBy"
          />
        </View>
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
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.08),
  },
  // the Lock Screen card, in small (always dark glass, like the real one)
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(28,28,34,0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  previewArt: {
    width: 38,
    height: 38,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBig: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  liveText: { flex: 1, fontSize: 12, fontWeight: '600' },
  previewSmall: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 2 },
  segments: {
    flexDirection: 'row',
    gap: 4,
    padding: 3,
    borderRadius: 13,
    backgroundColor: UI.fg(0.06),
    marginTop: 12,
  },
  segment: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: 'center',
  },
  segmentText: { fontSize: 12.5, fontWeight: '700' },
}));
