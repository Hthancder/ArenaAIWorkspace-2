import {idleVideoLabel,useMvCache} from '../../services/video/mvCache';
// Settings › Music video: the song's official video in the player, its scenes as ambient light.
// Everything is off until "Music video" is on; nothing is loaded otherwise.

import {matchTitle} from '../../services/video/mvDiscovery';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { HolySicPreferences } from '../../constants/preferences';
import { DISPLAY_SERIF, HOLYSIC_COLORS } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import { useVideoHidden, useVideoState } from '../../services/video/videoStore';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { MvSaveSettings } from './MvSaveSettings';

type Opt<T> = readonly (readonly [T, string])[];

export const VideoSettings: React.FC<{ fontFamily?: string }> = ({ fontFamily }) => {
  const { prefs, updatePrefs, palette, haptic, currentTrack } = useHolySic();
  const vi = prefs.language === 'vi';
  const video = useVideoState();
  const hidden = useVideoHidden();
  useMvCache();
  const on = !!prefs.musicVideo;

  const set = (patch: Partial<HolySicPreferences>) => {
    haptic('selection');
    updatePrefs(patch);
  };
  const sw = (value: boolean, onChange: (v: boolean) => void, label: string, disabled = false) => (
    <Switch
      value={value}
      disabled={disabled}
      onValueChange={onChange}
      trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      aria-checked={value}
    />
  );
  const row = (title: string, desc: string, control: React.ReactNode, last = false, enabled = on) => (
    <View style={[styles.switchRow, last && { borderBottomWidth: 0 }, !enabled && { opacity: 0.45 }]}>
      <View style={{ flex: 1, paddingRight: 10 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {!!desc && <Text style={styles.rowDesc}>{desc}</Text>}
      </View>
      {control}
    </View>
  );
  function segments<T extends string | number>(
    value: T,
    options: Opt<T>,
    onPick: (v: T) => void,
    label: string
  ) {
    return (
      <View
        style={[styles.segments, !on && { opacity: 0.45 }]}
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
      >
        {options.map(([id, text]) => {
          const sel = value === id;
          return (
            <Tap
              key={String(id)}
              disabled={!on}
              onPress={() => onPick(id)}
              style={[styles.segment, sel && { backgroundColor: palette.accent }]}
              accessibilityRole="radio"
              accessibilityLabel={text}
              accessibilityState={{ checked: sel, disabled: !on }}
              aria-checked={sel}
            >
              <Text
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

  const statusText = (() => {
    if (!on) return '';
    if (!currentTrack) return vi ? 'Chưa mở bài hát nào' : 'No song open';
    if (video.trackId !== currentTrack.id) return '';
    switch (video.status) {
      case 'searching':
        return vi ? 'Đang tìm video cho bài đang phát…' : 'Finding a video for this song…';
      case 'loading':
        return vi ? 'Đang tải video…' : 'Loading the video…';
      case 'ready':
        return `${hidden ? (vi ? 'MV sẵn sàng · ưu tiên ảnh bìa' : 'Video ready · cover preferred')
          : (vi ? 'MV sẵn sàng' : 'Video ready')}${video.label ? ' · ' + video.label : ''}${
          video.local ? (vi ? ' · bản đã lưu' : ' · saved copy') : ''
        }${video.synced ? (vi ? ' · tiếng từ video' : ' · audio from video') : ''}`;
      case 'idle':
        return idleVideoLabel(currentTrack,vi);
      case 'none':
        return matchTitle(video.issue,vi);
      case 'error':
        return vi
          ? 'Không mở được video — dùng ảnh bìa'
          : "Couldn't open the video — showing the cover";
      case 'offline':
        return vi ? 'Ngoại tuyến — dùng ảnh bìa' : 'Offline — showing the cover';
      case 'wifi':
        return vi ? 'Chờ Wi-Fi để tải video' : 'Waiting for Wi-Fi';
      default:
        return '';
    }
  })();

  const levels: Opt<number> = [
    [0.35, vi ? 'Nhẹ' : 'Soft'],
    [0.6, vi ? 'Vừa' : 'Medium'],
    [0.85, vi ? 'Rực' : 'Vivid'],
  ];
  const level = levels.reduce(
    (best, [v]) =>
      Math.abs(v - prefs.videoAmbientLevel) < Math.abs(best - prefs.videoAmbientLevel) ? v : best,
    0.6
  );

  return (
    <>
      <Text style={styles.sectionTitle}>{vi ? 'Video âm nhạc' : 'Music video'}</Text>
      <View style={styles.card}>
        <View style={[styles.switchRow, { paddingTop: 0 }]}>
          <View style={[styles.icon, { backgroundColor: palette.accent + '22' }]}>
            <Ionicons name="videocam" size={17} color={palette.accent} />
          </View>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>{vi ? 'Video âm nhạc' : 'Music video'}</Text>
            <Text style={styles.rowDesc}>
              {vi
                ? 'Tự tìm MV chính thức của bài đang phát và chiếu thay ảnh bìa (bấm nút máy quay trên trình phát để đổi lại).'
                : "Finds the playing song's official video and shows it instead of the cover (tap the camera button in the player to switch)."}
            </Text>
          </View>
          {sw(on, (v) => set({ musicVideo: v }), vi ? 'Video âm nhạc' : 'Music video')}
        </View>
        {!!statusText && (
          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor:
                    video.status === 'ready'
                      ? palette.accent
                      : video.status === 'error'
                        ? HOLYSIC_COLORS.aacAmber
                        : UI.fg(0.35),
                },
              ]}
            />
            <Text testID="video-setting-status" accessibilityLiveRegion="polite" style={styles.statusText}>
              {statusText}
            </Text>
          </View>
        )}
      </View>

      {/* ── Playback ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>{vi ? 'Phát' : 'Playback'}</Text>
      <View style={styles.card}>
        {row(
          vi ? 'Tự phát MV' : 'Play videos automatically',
          vi
            ? 'Tắt: MV chỉ tải khi bạn bấm nút máy quay trên trình phát (tiết kiệm dữ liệu và pin). MV đã lưu cũng chờ bạn bấm.'
            : 'Off: a video loads only when you tap the camera button in the player (saves data and battery). Saved videos wait too.',
          sw(prefs.videoAutoPlay !== false, (v) => set({ videoAutoPlay: v }), vi ? 'Tự phát MV' : 'Play videos automatically', !on)
        )}
        {row(
          vi ? 'Chỉ tải qua Wi-Fi' : 'Wi-Fi only',
          vi ? 'Dùng ảnh bìa khi đang dùng dữ liệu di động.' : 'Show the cover on cellular data.',
          sw(prefs.videoWifiOnly, (v) => set({ videoWifiOnly: v }), vi ? 'Chỉ tải qua Wi-Fi' : 'Wi-Fi only', !on),
          true
        )}
        <Text style={[styles.subLabel, { marginTop: 8 }, !on && { opacity: 0.45 }]}>
          {vi ? 'Chất lượng tối đa' : 'Max quality'}
        </Text>
        {segments(
          prefs.videoQuality,
          [
            [360, '360p'],
            [480, '480p'],
            [720, '720p'],
            [1080, '1080p'],
          ] as Opt<HolySicPreferences['videoQuality']>,
          (v) => set({ videoQuality: v }),
          vi ? 'Chất lượng tối đa' : 'Max quality'
        )}
        <Text style={styles.rowDesc}>
          {vi
            ? 'Mức tối đa ưu tiên khi phát qua mạng. Khi ngoại tuyến, app dùng bản MV đã lưu nếu có, kể cả ở mức nét thấp hơn.'
            : 'Limits streaming quality. Offline, a saved video can play even if it is lower quality.'}
        </Text>
      </View>

      <MvSaveSettings />

      {/* ── Sound & timing ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>
        {vi ? 'Âm thanh & đồng bộ' : 'Sound & timing'}
      </Text>
      <View style={styles.card}>
        {row(
          vi ? 'Tiếng từ video' : 'Audio from the video',
          vi
            ? 'Phát tiếng của chính MV để hình và tiếng khớp tuyệt đối (bản MV có thể khác bản thu âm).'
            : 'Plays the video’s own sound so picture and audio match exactly (an MV cut can differ from the album version).',
          sw(prefs.videoAudio, (v) => set({ videoAudio: v }), vi ? 'Tiếng từ video' : 'Audio from the video', !on),
          true
        )}
        <Text style={[styles.subLabel, { marginTop: 8 }, !on && { opacity: 0.45 }]}>
          {vi ? 'Lệch hình — mọi MV' : 'Picture offset — every video'}
        </Text>
        <View style={[styles.stepRow, !on && { opacity: 0.45 }]}>
          {(
            [
              [-50, vi ? '− Trễ' : '− Later'],
              [0, ''],
              [50, vi ? 'Sớm +' : 'Earlier +'],
            ] as const
          ).map(([d, t]) =>
            d === 0 ? (
              <Tap
                key="v"
                disabled={!on || !prefs.mvOffsetAll}
                onPress={() => set({ mvOffsetAll: 0 })}
                style={[
                  styles.stepValue,
                  !!prefs.mvOffsetAll && { backgroundColor: palette.accent },
                ]}
                accessibilityRole="button"
                accessibilityLabel={vi ? 'Đặt lại độ lệch' : 'Reset the offset'}
              >
                <Text
                  style={[
                    styles.segmentText,
                    { color: prefs.mvOffsetAll ? palette.onAccent : UI.fg(0.8) },
                  ]}
                >
                  {prefs.mvOffsetAll
                    ? `${prefs.mvOffsetAll > 0 ? '+' : '−'}${(Math.abs(prefs.mvOffsetAll) / 1000).toFixed(2)} s`
                    : vi
                      ? 'Khớp nhạc'
                      : 'In step'}
                </Text>
              </Tap>
            ) : (
              <Tap
                key={d}
                disabled={!on}
                onPress={() =>
                  set({
                    mvOffsetAll: Math.max(-10000, Math.min(10000, (prefs.mvOffsetAll || 0) + d)),
                  })
                }
                style={styles.stepBtn}
                accessibilityRole="button"
                accessibilityLabel={d < 0 ? (vi ? 'Hình trễ hơn 0,05 giây' : 'Picture 0.05 seconds later')
                  : (vi ? 'Hình sớm hơn 0,05 giây' : 'Picture 0.05 seconds earlier')}
              >
                <Text style={[styles.segmentText, { color: UI.fg(0.9) }]}>{t}</Text>
              </Tap>
            )
          )}
        </View>
        <Text style={styles.rowDesc}>
          {vi
            ? 'Bù độ trễ tai nghe Bluetooth cho mọi MV. Chỉnh riêng từng bài: bấm nhãn chất lượng trên MV › Khớp MV với nhạc.'
            : 'Makes up for a Bluetooth headset’s delay on every video. Per song: tap the quality badge on the video › Video timing.'}
        </Text>
      </View>

      {/* ── Lyrics ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>{vi ? 'Lời' : 'Lyrics'}</Text>
      <View style={styles.card}>
        {row(
          vi ? 'Lời dưới MV' : 'Lyrics under the video',
          vi
            ? 'Dòng đang hát (theo hiệu ứng lời bạn chọn) và dòng kế tiếp hiện ngay dưới khung MV. Bật/tắt nhanh: chạm MV rồi bấm nút lời, hoặc giữ vào dòng lời để ẩn.'
            : 'The line being sung (in your lyrics effect) and the next one sit right under the video. Quick switch: tap the video, then the lyrics button — or hold the lyrics to hide them.',
          sw(prefs.mvLyrics !== false, (v) => set({ mvLyrics: v }), vi ? 'Lời dưới MV' : 'Lyrics under the video', !on)
        )}
        {row(
          vi ? 'Phụ đề toàn màn hình' : 'Full-screen lyrics',
          vi
            ? 'Hiện lời ở cả màn hình bìa và MV. Cũng có thể đổi bằng nút Aa trong trình phát toàn màn hình.'
            : 'Shows lyrics with either the cover or a video. The Aa button in the full-screen player switches the same setting.',
          sw(
            prefs.mvFullLyrics !== false,
            (v) => set({ mvFullLyrics: v }),
            vi ? 'Phụ đề toàn màn hình' : 'Full-screen lyrics'
          ),
          true,
          true
        )}
      </View>

      {/* ── Light ── */}
      <Text style={[styles.groupTitle, { fontFamily }]}>{vi ? 'Ánh sáng' : 'Light'}</Text>
      <View style={styles.card}>
        {row(
          vi ? 'Ánh sáng từ video' : 'Video ambient light',
          vi
            ? 'Cảnh của video (làm mờ) chiếu sáng nền trình phát, đổi màu theo từng cảnh.'
            : "The video's scenes, blurred, light the player background scene by scene.",
          sw(prefs.videoAmbient, (v) => set({ videoAmbient: v }), vi ? 'Ánh sáng từ video' : 'Video ambient light', !on)
        )}
        {row(
          vi ? 'Ánh sáng khi ẩn MV' : 'Light while the video is hidden',
          vi
            ? 'Giữ ánh sáng từ MV khi chuyển sang bìa, ở những nơi anh đã bật ánh sáng video.'
            : 'Keep the video’s light after switching to the cover, wherever video lighting is enabled.',
          sw(
            prefs.videoAmbientWhenHidden !== false,
            (v) => set({ videoAmbientWhenHidden: v }),
            vi ? 'Ánh sáng khi ẩn MV' : 'Light while the video is hidden',
            !on || (!prefs.videoAmbient && !prefs.videoAmbientApp)
          )
        )}
        {row(
          vi ? 'Giữ cảnh ở nền ứng dụng' : 'Keep the scene behind the app',
          vi
            ? 'Ngoài trình phát, cảnh cuối đứng yên phía sau các menu (không chuyển động).'
            : 'Outside the player the last scene rests, still, behind the menus.',
          sw(prefs.videoAmbientApp, (v) => set({ videoAmbientApp: v }), vi ? 'Giữ cảnh ở nền ứng dụng' : 'Keep the scene behind the app', !on),
          true
        )}
        <Text style={[styles.subLabel, { marginTop: 8 }, !on && { opacity: 0.45 }]}>
          {vi ? 'Độ sáng ambient' : 'Ambient strength'}
        </Text>
        {segments(level, levels, (v) => set({ videoAmbientLevel: v }), vi ? 'Độ sáng ambient' : 'Ambient strength')}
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
  stepRow: { flexDirection: 'row', gap: 6, marginTop: 8 },
  stepBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: UI.fg(0.06),
    alignItems: 'center',
  },
  stepValue: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: UI.fg(0.1),
  },
  // Halo Noir: page sections in the display serif (follows Settings › Look › Big titles)
  sectionTitle: {
    color: UI.text,
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '600',
    letterSpacing: -0.2,
    fontFamily: DISPLAY_SERIF,
    marginTop: 24,
    marginBottom: 10,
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
  rowDesc: { color: UI.text2, fontSize: 12, lineHeight: 17, marginTop: 6 },
  subLabel: { color: UI.fg(0.88), fontSize: 13, fontWeight: '700', marginBottom: 0 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.08),
  },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: UI.fg(0.1), marginVertical: 14 },
  segments: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    padding: 3,
    borderRadius: 13,
    backgroundColor: UI.fg(0.06),
    marginTop: 8,
  },
  segment: {
    flexGrow: 1,
    minWidth: 54,
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: { fontSize: 12.5, fontWeight: '700', textAlign: 'center' },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: UI.fg(0.05),
  },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { flex: 1, color: UI.text2, fontSize: 12, fontWeight: '600' },
}));
