// Settings cards for what HolySic does outside its own screens:
//  • Lyrics › Lock Screen: the sung line on the Now Playing card
//  • Player › StandBy: the Bedside clock when the phone charges lying on its side

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, Switch, Text, View } from 'react-native';
import { HolySicPreferences } from '../../constants/preferences';
import {
  LockCard,
  lockCardFor,
  SAMPLE_LINES_EN,
  SAMPLE_LINES_VI,
  useLockLineStatus,
} from '../../services/nowPlaying/lockLine';
import type { LyricLine } from '../../types/music';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';

type Mode = HolySicPreferences['lockMode'];

/** a few seconds per sample line in the preview, like a song going by */
const DEMO_STEP_MS = 2600;

export const LockLyricsCard: React.FC<{ fontFamily?: string }> = ({ fontFamily }) => {
  const { prefs, updatePrefs, palette, haptic, currentTrack } = useHolySic();
  const vi = prefs.language === 'vi';
  const mode: Mode = prefs.lockMode ?? 'karaoke';
  const opts: [Mode, string, keyof typeof Ionicons.glyphMap][] = [
    ['off', vi ? 'Tắt' : 'Off', 'close-circle-outline'],
    ['karaoke', 'Karaoke', 'mic-outline'],
    ['sub', vi ? 'Dòng phụ' : 'Small', 'reorder-two-outline'],
    ['title', vi ? 'Dòng chính' : 'Big', 'text-outline'],
  ];
  const about: Record<Mode, string> = vi
    ? {
        off: 'Khung phát nhạc chỉ hiện tên bài và nghệ sĩ như mọi ứng dụng khác.',
        karaoke:
          'Câu đang hát nổi bật ở dòng lớn có ♪, câu kế tiếp chờ sẵn bên dưới với ›. Câu dài tự ngắt làm hai ở chỗ ngắt hơi để đọc trọn — không bị cắt “…”. Lúc nhạc dạo, khung hiện tên bài và báo trước câu sắp hát.',
        sub: 'Tên bài giữ ở dòng lớn, câu đang hát chạy ở dòng nhỏ bên dưới — kín đáo nhất.',
        title: 'Câu đang hát ở dòng lớn, tên bài và nghệ sĩ ở dòng nhỏ.',
      }
    : {
        off: 'The Now Playing card shows the song and artist, like any other app.',
        karaoke:
          'The sung line stands out in the big line with a ♪, the next one waits underneath with a ›. Long lines break in two at a natural pause so they read whole — never cut off with “…”. During the intro the card shows the song and the line coming up.',
        sub: 'The song stays in the big line, the sung line runs in the small line — the most discreet.',
        title: 'The sung line in the big line, the song and artist in the small line.',
      };
  const title = currentTrack?.title || (vi ? 'Vết Mưa' : 'Rain Marks');
  const artist = currentTrack?.artist || 'HolySic';
  const songCard: LockCard = {
    title,
    artist,
    album: currentTrack?.album || 'HolySic',
  };
  const st = useLockLineStatus();
  const live = st.state === 'showing';
  // the preview: the real card while a line is being sung, otherwise sample lines going by
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (live) return;
    const iv = setInterval(() => setStep((n) => n + 1), DEMO_STEP_MS);
    return () => clearInterval(iv);
  }, [live]);
  const demoLines: LyricLine[] = useMemo(
    () =>
      (vi ? SAMPLE_LINES_VI : SAMPLE_LINES_EN).map((text, i) => ({
        id: `demo-${i}`,
        startSec: i * 3,
        text,
      })),
    [vi]
  );
  const demoIndex = (step % (demoLines.length + 1)) - 1; // −1 = the intro, with its preview
  const card: LockCard =
    (live
      ? st.card
      : lockCardFor(
          { title, artist },
          demoLines,
          demoIndex,
          demoIndex < 0 ? -2 : demoLines[demoIndex].startSec,
          mode
        )) || songCard;
  // the line under the big one: iOS writes "artist — album" when there is an album
  const small =
    card.album === '' ? card.artist : `${card.artist} — ${card.album ?? songCard.album}`;
  // a soft crossfade every time the card changes
  const fade = useRef(new Animated.Value(1)).current;
  const key = `${card.title}|${small}`;
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    fade.setValue(0.25);
    Animated.timing(fade, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.quad),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [key, fade]);
  const status: { text: string; color: string } =
    st.state === 'showing'
      ? { text: vi ? 'Đang hiện trên màn hình khoá' : 'On the Lock Screen now', color: '#34D399' }
      : st.state === 'between'
        ? {
            text: vi
              ? 'Đang chờ câu hát (nhạc dạo / nghỉ)'
              : 'Waiting for a sung line (intro / break)',
            color: '#34D399',
          }
        : st.state === 'untimed'
          ? {
              text: vi
                ? 'Bài này chỉ có lời tĩnh, không có thời gian — khung hiện tên bài'
                : 'This song only has untimed lyrics — the card shows the song',
              color: '#FBBF24',
            }
          : st.state === 'noLyrics'
            ? { text: vi ? 'Bài này chưa có lời' : 'No lyrics for this song', color: '#FBBF24' }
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
  const art = currentTrack?.artworkUrl;
  return (
    <>
      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Lời trên màn hình khoá' : 'Lyrics on the Lock Screen'}
      </Text>
      <View style={styles.card}>
        {/* the Lock Screen, in small: wallpaper tinted by the song, clock, the Now Playing card */}
        <View
          style={[styles.lock, { backgroundColor: palette.accent + '33' }]}
          accessible
          accessibilityLabel={`${card.title}. ${small}`}
        >
          {art ? <Image source={{ uri: art }} style={styles.lockWall} blurRadius={30} /> : null}
          <View style={styles.lockShade} />
          <Text style={styles.lockClock}>9:41</Text>
          <View style={styles.np}>
            <View style={styles.npTop}>
              <View style={[styles.npArt, { backgroundColor: palette.accent + '66' }]}>
                {art ? (
                  <Image source={{ uri: art }} style={StyleSheet.absoluteFill} />
                ) : (
                  <Ionicons name="musical-notes" size={18} color="#FFFFFF" />
                )}
              </View>
              <Animated.View style={{ flex: 1, minWidth: 0, opacity: fade }}>
                <Text numberOfLines={1} style={styles.npTitle}>
                  {card.title}
                </Text>
                <Text numberOfLines={1} style={styles.npSmall}>
                  {small}
                </Text>
              </Animated.View>
              <Ionicons name="radio-outline" size={17} color="rgba(255,255,255,0.75)" />
            </View>
            <View style={styles.npBar}>
              <View style={[styles.npBarFill, { width: `${30 + ((step * 9) % 50)}%` }]} />
            </View>
            <View style={styles.npControls}>
              <Ionicons name="play-back" size={20} color="#FFFFFF" />
              <Ionicons name="pause" size={24} color="#FFFFFF" />
              <Ionicons name="play-forward" size={20} color="#FFFFFF" />
            </View>
          </View>
          {!live ? (
            <Text style={styles.lockTag}>{vi ? 'XEM TRƯỚC' : 'PREVIEW'}</Text>
          ) : (
            <View style={[styles.lockTag, styles.lockLive]}>
              <View style={styles.liveDotSmall} />
              <Text style={styles.lockLiveText}>LIVE</Text>
            </View>
          )}
        </View>
        <View style={styles.liveRow}>
          <View style={[styles.liveDot, { backgroundColor: status.color }]} />
          <Text style={[styles.liveText, { color: status.color }]} numberOfLines={2}>
            {status.text}
          </Text>
        </View>
        <View style={styles.segments} accessibilityRole="radiogroup">
          {opts.map(([id, text, icon]) => {
            const sel = mode === id;
            const color = sel ? palette.onAccent : UI.fg(0.85);
            return (
              <Tap
                key={id}
                onPress={() => {
                  haptic('selection');
                  updatePrefs({ lockMode: id });
                  setStep(1);
                }}
                style={[styles.segment, sel && { backgroundColor: palette.accent }]}
                accessibilityRole="radio"
                accessibilityState={{ selected: sel }}
                accessibilityLabel={text}
              >
                <Ionicons name={icon} size={16} color={color} />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[styles.segmentText, { color }]}
                >
                  {text}
                </Text>
              </Tap>
            );
          })}
        </View>
        <Text style={styles.modeAbout}>{about[mode]}</Text>
        <Text style={styles.rowDesc}>
          {vi
            ? 'Hiện trên màn hình khoá, Trung tâm điều khiển, màn hình ô tô và tai nghe có màn hình. Cần lời có thời gian (lời chạy); lệch giờ chỉnh trong trình phát cũng được áp dụng. iOS tự vẽ khung này nên chỉ đổi được chữ, không đổi được phông hay màu.'
            : 'Shows on the Lock Screen, in Control Center, on car screens and headsets with a display. Needs timed lyrics; the timing offset you set in the player applies too. iOS draws this card, so only its text can change — not its font or colours.'}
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
  // the Lock Screen, in small (always dark, like the real one)
  lock: {
    height: 212,
    borderRadius: 20,
    overflow: 'hidden',
    padding: 12,
    justifyContent: 'flex-end',
  },
  lockWall: { ...StyleSheet.absoluteFillObject, opacity: 0.85 },
  lockShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(8,8,14,0.55)' },
  lockClock: {
    position: 'absolute',
    top: 10,
    left: 0,
    right: 0,
    textAlign: 'center',
    color: 'rgba(255,255,255,0.92)',
    fontSize: 44,
    fontWeight: '700',
    letterSpacing: -1,
  },
  lockTag: {
    position: 'absolute',
    top: 10,
    right: 10,
    color: 'rgba(255,255,255,0.6)',
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 1,
  },
  lockLive: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  lockLiveText: { color: '#34D399', fontSize: 9.5, fontWeight: '800', letterSpacing: 1 },
  liveDotSmall: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#34D399' },
  // the Now Playing card on it (frosted)
  np: {
    borderRadius: 18,
    padding: 11,
    backgroundColor: 'rgba(40,40,48,0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  npTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  npArt: {
    width: 40,
    height: 40,
    borderRadius: 8,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  npTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  npSmall: { color: 'rgba(255,255,255,0.62)', fontSize: 12.5, marginTop: 1 },
  npBar: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.22)',
    marginTop: 11,
    overflow: 'hidden',
  },
  npBarFill: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.8)' },
  npControls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 36,
    marginTop: 8,
  },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  liveText: { flex: 1, fontSize: 12, fontWeight: '600' },
  modeAbout: { color: UI.text, fontSize: 12.5, lineHeight: 18, marginTop: 10 },
  segments: {
    flexDirection: 'row',
    gap: 2,
    padding: 3,
    borderRadius: 13,
    backgroundColor: UI.fg(0.06),
    marginTop: 12,
  },
  segment: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 2,
    borderRadius: 10,
    alignItems: 'center',
    gap: 2,
  },
  segmentText: { fontSize: 11, fontWeight: '700', letterSpacing: -0.1 },
}));
