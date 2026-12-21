import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { HolySicPreferences } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { hasLiveJukebox } from '../../services/audio/liveJukebox';
import { T } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import {useCheckedKeys} from '../ui/useCheckedKeys';

type Mode = HolySicPreferences['jukeboxMode'];
type Fallback = HolySicPreferences['jukeboxFallback'];

const modes = [
  ['off', 'Tắt', 'Off'],
  ['short', 'Ngắn', 'Short'],
  ['flow', 'Vừa', 'Medium'],
  ['long', 'Dài', 'Long'],
] as const;

export function jukeboxModeName(mode: Mode, vi: boolean) {
  const meta = modes.find(([choice]) => choice === mode) ?? modes[0];
  return meta[vi ? 1 : 2];
}

export function LiveJukeboxSettings({ inQueue = false, onReturn }: { inQueue?: boolean; onReturn?: () => void }) {
  const { prefs, updatePrefs, palette, darkPalette, haptic, jukeboxLiveState, skipJukeboxPair,
    isPlaying, shuffle, repeatMode, sleepActive } = useHolySic();
  const vi = prefs.language === 'vi';
  const t = (vn: string, en: string) => vi ? vn : en;
  const [open, setOpen] = useState(false);
  const choiceKeys=useCheckedKeys();
  const supported = useMemo(hasLiveJukebox, []);
  const enabled = prefs.jukeboxMode !== 'off';
  const accent = inQueue ? darkPalette.accent : palette.accent;
  const ink = inQueue ? '#fff' : T.text;
  const muted = inQueue ? '#dddbe0' : T.text2;
  const rim = inQueue ? '#ffffff28' : T.fg(.14);
  const title = inQueue ? t('Nối trong hàng chờ', 'Blend in queue') : 'Jukebox';
  const status = !supported ? t('Bản app này chưa hỗ trợ tự nối', 'Automatic blends unavailable in this build')
    : prefs.bitPerfect && enabled ? t('Tạm nghỉ vì Bit-perfect', 'Paused by Bit-perfect')
    : inQueue && jukeboxLiveState?.phase === 'preparing' ? t('Đang kiểm tra cặp bài…', 'Checking the upcoming pair…')
    : inQueue && jukeboxLiveState?.phase === 'playing'
      ? (isPlaying ? t(`Đang phát bản nối · ${jukeboxLiveState.joined} điểm`, `Playing arranged audio · ${jukeboxLiveState.joined} joins`)
        : t('Bản nối đang tạm dừng', 'Blend paused'))
    : inQueue && enabled && (shuffle || repeatMode !== 'OFF' || sleepActive)
      ? t('Tạm nghỉ vì trộn bài, lặp hoặc hẹn giờ', 'Paused by shuffle, repeat or sleep timer')
    : inQueue && enabled && prefs.musicVideo && prefs.videoAudio
      ? t('Tạm nghỉ khi dùng âm thanh MV', 'Paused while using video audio')
    : inQueue && enabled && isPlaying
      ? t('Bật · Cặp đang nghe không dùng Jukebox', 'On · Current pair uses normal playback')
      : enabled ? t('Bật · ', 'On · ') + jukeboxModeName(prefs.jukeboxMode, vi)
      : t('Tắt · Nghe như hiện tại', 'Off · Usual playback');

  const changeMode = (mode: Mode) => { haptic('selection'); updatePrefs({ jukeboxMode: mode }); };
  const changeFallback = (fallback: Fallback) => { haptic('selection'); updatePrefs({ jukeboxFallback: fallback }); };
  return (
    <View testID={inQueue ? 'jb-listening-settings' : 'settings-jukebox'} style={[styles.container, { borderColor: rim }]}>
      <Tap accessibilityRole="button" accessibilityLabel={title} accessibilityHint={status}
        accessibilityState={{ expanded: open }} aria-expanded={open} testID="jb-settings-toggle"
        onPress={() => { haptic('selection'); setOpen(!open); }} style={styles.summary}>
        <Ionicons name="git-merge-outline" size={20} color={accent} />
        <View style={styles.textGroup}>
          <Text style={[styles.title, { color: ink }]}>{title}</Text>
          <Text testID="jb-listening-status" accessibilityLiveRegion="polite" style={[styles.detail, { color: muted }]}>{status}</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={17} color={muted} />
      </Tap>
      {open && <View style={styles.content}>
        {supported ? <>
          <Text style={[styles.caption, { color: muted }]}>
            {t('Nối theo nhịp khi phát tuần tự nhạc có trên máy. Áp dụng từ lần mở bài kế. Nhạc trực tuyến, MV, album liền mạch và Bit-perfect vẫn phát như cũ.',
              'Beat-matches saved music in an ordered queue. Applies the next time a track opens. Streams, music videos, gapless albums and Bit-perfect play as usual.')}
          </Text>
          <View {...choiceKeys} accessibilityRole="radiogroup" accessibilityLabel={t('Độ dài điểm nối Jukebox', 'Jukebox transition length')} style={styles.choices}>
            {modes.map(([mode, vn, en]) => {
              const checked = mode === prefs.jukeboxMode;
              return <Tap key={mode} testID={'jb-mode-' + mode} accessibilityRole="radio"
                accessibilityState={{ checked }} aria-checked={checked} onPress={() => changeMode(mode)}
                style={[styles.choice, { borderColor: checked ? accent : rim },
                  checked && { backgroundColor: accent + '29' }]}>
                {checked && <Ionicons name="checkmark" size={15} color={ink} />}
                <Text style={[styles.choiceText, { color: ink }]}>{t(vn, en)}</Text>
              </Tap>;
            })}
          </View>
          {enabled && <>
            <Text style={[styles.caption, { color: muted }]}>{t('Mục tiêu khoảng 2, 4 hoặc 8 nhịp. Bài không khớp sẽ không bị ép nối.',
              'Targets about 2, 4 or 8 beats. A poor match never forces a blend.')}</Text>
            <Text accessibilityRole="header" style={[styles.fallback, { color: ink }]}>
              {t('Khi không thể nối theo nhịp', 'When a beat blend isn’t suitable')}
            </Text>
            <View {...choiceKeys} accessibilityRole="radiogroup" accessibilityLabel={t('Cách chuyển thay thế', 'Fallback transition')} style={styles.choices}>
              {(['preserve', 'crossfade'] as const).map(mode => {
                const checked = mode === prefs.jukeboxFallback;
                return <Tap key={mode} testID={'jb-fallback-' + mode} accessibilityRole="radio"
                  accessibilityState={{ checked }} aria-checked={checked} onPress={() => changeFallback(mode)}
                  style={[styles.choice, { borderColor: checked ? accent : rim }, checked && { backgroundColor: accent + '29' }]}>
                  {checked && <Ionicons name="checkmark" size={15} color={ink} />}
                  <Text style={[styles.choiceText, { color: ink }]}>
                    {mode === 'preserve' ? t('Giữ nguyên', 'Keep original') : t('Theo Chuyển bài mượt', 'Use Crossfade')}
                  </Text>
                </Tap>;
              })}
            </View>
            <Text style={[styles.caption, { color: muted }]}>
              {prefs.jukeboxFallback === 'preserve' ? t('Không chồng âm cho cặp không hợp.', 'No overlap when the tracks are not a match.')
                : prefs.crossfadeSec > 0 ? t(`Dùng mức ${prefs.crossfadeSec} giây đã chọn trong Chuyển bài mượt.`, `Uses your ${prefs.crossfadeSec}s Crossfade setting.`)
                : t('Chuyển bài mượt đang tắt, vì vậy sẽ giữ nguyên.', 'Crossfade is off, so playback stays unblended.')}
            </Text>
          </>}
          {inQueue && jukeboxLiveState?.phase === 'playing' && (
            <Tap accessibilityRole="button" testID="jb-keep-original"
              onPress={() => { skipJukeboxPair(); onReturn?.(); }} style={[styles.choice, styles.skip, { borderColor: rim }]}>
              <Ionicons name="return-down-back-outline" size={16} color={ink} />
              <Text style={[styles.choiceText, { color: ink }]}>{t('Nghe nguyên bản từ đây', 'Keep original from here')}</Text>
            </Tap>
          )}
        </> : <Text style={[styles.caption, { color: muted }]}>
          {t('Hàng chờ vẫn phát bình thường. Tùy chọn nghe thử, nếu có, không đổi cách hàng chờ phát.',
            'The queue keeps playing normally. Audition, where available, never changes queue playback.')}
        </Text>}
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  summary: { alignItems: 'center', flexDirection: 'row', paddingVertical: 10, minHeight: 52, gap: 10 },
  textGroup: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 16, fontWeight: '700' },
  detail: { fontSize: 12 },
  content: { paddingBottom: 14, gap: 9 },
  caption: { fontSize: 13 },
  fallback: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: { minHeight: 44, maxWidth: '100%', borderWidth: StyleSheet.hairlineWidth, borderRadius: 13,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 7, paddingHorizontal: 10 },
  choiceText: { flexShrink: 1, textAlign: 'center', fontWeight: '600', fontSize: 13 },
  skip: { alignSelf: 'flex-start', marginTop: 2 },
});
