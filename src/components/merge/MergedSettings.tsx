import {videoEstimate} from '../download/transferLabel';
import {ClearListening} from '../settings/ClearListening';
import {watchErasure} from '../../services/storage/listeningAccess';
import { MusicColorsEditor } from '../home/MusicColorsEditor';
// Settings sections for the merged features:
//   Look (Musike accent + OpenSpot capsule + Home sections) · Playback (Cog normalisation, Musike
//   resume / autoplay / suggestions) · Scrobbling (Cog / Spotube) · Library backup (Musike) and
//   Files import (Cog) · Blacklist (Spotube)

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { ACCENT_PRESETS } from '../../constants/preferences';
import { HomeEditorStore } from '../home/homeEditorStore';
import { DEFAULT_HOME, HOME_BLOCKS } from '../../services/home/homeLayout';
import { DISPLAY_SERIF, hexToHue, HOLYSIC_COLORS, resolveFontFamily } from '../../constants/theme';
import { DataReport, useHolySic } from '../../context/HolySicContext';
import { AutoBackupInfo, BackupPreview, LibraryBackup } from '../../services/library/libraryTools';
import { Scrobbler } from '../../services/scrobble/scrobbler';
import { T as UI, themedSheet } from '../../theme/ui';
import { LiveJukeboxSettings } from '../audio/LiveJukeboxSettings';
import { BitPerfectCard } from '../audio/BitPerfectCard';
import { CrossfadeCurvePreview } from '../audio/CrossfadeCurvePreview';
import { MidiSoundCard } from '../audio/MidiSoundCard';
import { CROSSFADE_CURVE_META } from '../../services/audio/crossfadeCurves';
import { Tap } from '../ui/Tap';

export const MergedSettings: React.FC<{
  part?: 'look' | 'playback' | 'scrobble' | 'library' | 'blacklist';
}> = ({ part }) => {
  const show = (k: string) => !part || part === k;
  const {
    prefs,
    updatePrefs,
    palette,
    scrobble,
    connectLastfm,
    connectListenBrainz,
    disconnectScrobbler,
    setScrobbleEnabled,
    exportLibrary,
    pickLibraryBackup,
    applyLibraryBackup,
    autoBackups,
    pickAutoBackup,
    backupNow,
    dataReport,
    unblockArtist,
    unblockTrack,
    blockArtist,
    showToast,
    haptic,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const savedQuality=prefs.mvSaveQuality||prefs.videoQuality||720;
  const fontFamily = resolveFontFamily(prefs.fontStyle);

  const [customHex, setCustomHex] = useState(
    prefs.accentColor !== 'dynamic' ? prefs.accentColor : '#'
  );
  const [lbToken, setLbToken] = useState('');
  const [lfOpen, setLfOpen] = useState(false);
  const [lf, setLf] = useState({ key: '', secret: '', user: '', pass: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState<{ backup: LibraryBackup; preview: BackupPreview } | null>(
    null
  );
  const [withSettings, setWithSettings] = useState(false);
  const [newBlock, setNewBlock] = useState('');
  const [autos, setAutos] = useState<AutoBackupInfo[]>([]);
  const [report, setReport] = useState<DataReport | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const showLibrary = show('library');
  useEffect(()=>{if(showLibrary)return watchErasure(()=>setPending(null));},[showLibrary]);
  useEffect(() => {
    if (!showLibrary) return;
    let alive = true;
    setAutos(autoBackups());
    dataReport()
      .then((r) => alive && setReport(r))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [showLibrary, autoBackups, dataReport]);
  const fmtDay = (d: string) => {
    const [y, m, dd] = d.split('-');
    return `${dd}/${m}/${y}`;
  };
  const fmtTime = (t?: number) => {
    if (!t) return '—';
    const d = new Date(t);
    const p2 = (n: number) => String(n).padStart(2, '0');
    return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  };

  const sw = (value: boolean, onChange: (v: boolean) => void) => (
    <Switch
      value={value}
      onValueChange={onChange}
      trackColor={{ false: UI.surface('#2A2A36'), true: palette.accent }}
    />
  );
  const row = (title: string, desc: string, control: React.ReactNode) => (
    <View style={styles.switchRow}>
      <View style={{ flex: 1, paddingRight: 10 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowDesc}>{desc}</Text>
      </View>
      {control}
    </View>
  );
  const run = async (key: string, fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(key);
    setErr(null);
    try {
      await fn();
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setBusy(null);
    }
  };
  const restoreLibrary = async (mode: 'merge' | 'replace') => {
    if (!pending || busy) return;
    setBusy('restore');
    setErr(null);
    try {
      const applied = await applyLibraryBackup(pending.backup, mode, withSettings);
      if (applied) setPending(null);
      else setErr(vi ? 'Không lưu được playlist; bản xem trước vẫn được giữ.' : 'Could not save playlists; the preview is still available.');
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {show('look') && (
        <>
          {/* ───────── Look ───────── */}
          <Text style={styles.sectionTitle}>{vi ? 'Màu sắc & Trang chủ' : 'Colours & Home'}</Text>
          <MusicColorsEditor value={prefs} accent={prefs.accentColor} vi={vi} onChange={settings=>updatePrefs({...settings})} />
          <View style={styles.card}>
            <Text style={styles.rowTitle}>{vi ? 'Màu nhấn' : 'Accent colour'}</Text>
            <Text style={styles.rowDesc}>
              {vi
                ? prefs.musicColorMode!=='legacy' ? 'Màu gốc dùng cho Kết hợp, Theo giao diện và Tùy chỉnh.' : '"Theo bìa" là màu động của HolySic. Màu tự chọn được tự chỉnh độ sáng để chữ luôn dễ đọc.'
                : prefs.musicColorMode!=='legacy' ? 'Base accent for Blend, Theme and Custom.' : '"From artwork" is HolySic’s dynamic colour. Custom colours are auto-adjusted for readability.'}
            </Text>
            <View style={styles.swatches}>
              {ACCENT_PRESETS.map((a) => {
                const active = prefs.accentColor === a.color;
                return (
                  <Tap
                    key={a.id}
                    onPress={() => {
                      haptic('selection');
                      updatePrefs({ accentColor: a.color });
                    }}
                    style={{ alignItems: 'center', width: 58 }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={a.color==='dynamic' && prefs.musicColorMode!=='legacy' ? (vi?'Mặc định':'Default') : vi ? a.vi : a.en}
                  >
                    <View
                      style={[
                        styles.swatch,
                        {
                          backgroundColor: a.color === 'dynamic' ? UI.surface('#2A2A36') : a.color,
                        },
                        active && { borderColor: UI.fg(1), borderWidth: 3 },
                      ]}
                    >
                      {a.color === 'dynamic' && (
                        <Ionicons name="color-palette" size={16} color={UI.text} />
                      )}
                    </View>
                    <Text
                      style={styles.swatchLabel}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      {a.color==='dynamic' && prefs.musicColorMode!=='legacy' ? (vi?'Mặc định':'Default') : vi ? a.vi : a.en}
                    </Text>
                  </Tap>
                );
              })}
            </View>
            <View style={styles.inline}>
              <TextInput
                value={customHex}
                onChangeText={setCustomHex}
                placeholder="#FF7AB6"
                placeholderTextColor={UI.text3}
                autoCapitalize="none"
                style={[styles.input, { flex: 1 }]}
              />
              <Tap
                onPress={() => {
                  const hex = customHex.startsWith('#') ? customHex : `#${customHex}`;
                  if (hexToHue(hex) === null) {
                    showToast(vi ? 'Mã màu dạng #RRGGBB' : 'Use #RRGGBB');
                    return;
                  }
                  updatePrefs({ accentColor: hex.toUpperCase() });
                }}
                style={[styles.btn, { backgroundColor: palette.accent }]}
              >
                <Text style={{ color: palette.onAccent, fontWeight: '800' }}>
                  {vi ? 'Dùng màu' : 'Apply'}
                </Text>
              </Tap>
            </View>

            <Text style={[styles.rowTitle, { marginTop: 16 }]}>
              {vi ? 'Kiểu MiniPlayer' : 'Mini player style'}
            </Text>
            <View style={styles.inline}>
              {(['card', 'capsule'] as const).map((s) => (
                <Tap
                  key={s}
                  onPress={() => updatePrefs({ miniPlayerStyle: s })}
                  style={[
                    styles.choice,
                    prefs.miniPlayerStyle === s && {
                      borderColor: palette.accent,
                      backgroundColor: palette.accent + '22',
                    },
                  ]}
                >
                  <Text style={{ color: UI.text, fontWeight: '700' }}>
                    {s === 'card'
                      ? vi
                        ? 'Thẻ HolySic'
                        : 'HolySic card'
                      : vi
                        ? 'Viên nang'
                        : 'Capsule'}
                  </Text>
                </Tap>
              ))}
            </View>

            <Text style={[styles.rowTitle, { marginTop: 16 }]}>
              {vi ? 'Nút bên trái trên MiniPlayer' : 'Mini player left button'}
            </Text>
            <View style={[styles.inline, { flexWrap: 'wrap', alignItems: 'stretch' }]}>
              {([
                ['previous', 'play-skip-back', vi ? 'Bài trước' : 'Previous'],
                ['lyrics', 'musical-notes-outline', vi ? 'Lời' : 'Lyrics'],
                ['like', 'heart-outline', vi ? 'Tim' : 'Like'],
              ] as const).map(([action, icon, label]) => {
                const selected = prefs.miniPlayerAction === action;
                return <Tap key={action} accessibilityRole="button" accessibilityLabel={label}
                  accessibilityState={{selected}} onPress={() => updatePrefs({miniPlayerAction: action})}
                  style={{flexGrow:1, flexBasis:78, minHeight:60, padding:6, gap:4, borderRadius:14,
                    alignItems:'center', justifyContent:'center', borderWidth:1,
                    borderColor:selected ? palette.accent : UI.fg(.12),
                    backgroundColor:selected ? palette.accent+'22' : UI.fg(.04)}}>
                  <Ionicons name={icon} size={19} color={selected ? palette.accent : UI.text2}/>
                  <Text style={{color:UI.text, textAlign:'center', fontWeight:selected?'700':'500'}}>{label}</Text>
                </Tap>;
              })}
            </View>
            <Text style={[styles.rowDesc,{marginTop:8}]}>{prefs.miniPlayerAction==='previous'
              ? (vi?'Chạm để chuyển bài. Giữ Bài trước hoặc Bài tiếp để tua lùi hoặc tiến.':'Tap to skip. Hold Previous or Next to rewind or fast-forward.')
              : (vi?'Giữ Bài tiếp để tua nhanh. Mở trình phát để tua lùi.':'Hold Next to fast-forward. Open the full player to rewind.')}</Text>

            <Text style={[styles.rowTitle, { marginTop: 16 }]}>
              {vi ? 'Mục trên Trang chủ' : 'Home sections'}
            </Text>
            {/* the full editor (order, hide / fold, shortcuts, top of the page, presets) */}
            <Tap
              onPress={HomeEditorStore.open}
              style={styles.homeEdit}
              accessibilityLabel={vi ? 'Sửa trang chủ' : 'Edit Home'}
            >
              <Ionicons name="color-wand-outline" size={18} color={palette.accent} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.homeEditTitle}>{vi ? 'Sửa trang chủ' : 'Edit Home'}</Text>
                <Text numberOfLines={1} style={styles.homeEditSub}>
                  {(() => {
                    const L = prefs.homeLayout || DEFAULT_HOME;
                    const n = HOME_BLOCKS.length - L.hidden.length;
                    return vi
                      ? `${n}/${HOME_BLOCKS.length} mục · lối tắt, ghim, thứ tự, hiệu ứng`
                      : `${n}/${HOME_BLOCKS.length} blocks · shortcuts, pins, order, effects`;
                  })()}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={UI.text3} />
            </Tap>
          </View>
        </>
      )}
      {show('playback') && (
        <>
          {/* ───────── Playback ───────── */}
          <BitPerfectCard fontFamily={fontFamily} />

          <Text style={styles.sectionTitle}>{vi ? 'Phát nhạc thông minh' : 'Smart playback'}</Text>
          <View style={styles.card}>
            {prefs.bitPerfect && (
              <View style={styles.bpNote}>
                <Ionicons name="lock-closed" size={13} color={UI.text2} />
                <Text style={styles.bpNoteText}>
                  {vi
                    ? 'Bit-perfect đang bật — chuẩn hoá âm lượng và crossfade tạm nghỉ'
                    : 'Bit-perfect is on — normalisation and crossfade are paused'}
                </Text>
              </View>
            )}
            <View
              style={prefs.bitPerfect ? styles.dimmed : undefined}
              pointerEvents={prefs.bitPerfect ? 'none' : 'auto'}
            >
              {row(
                vi ? 'Chuẩn hoá âm lượng' : 'Volume normalisation',
                vi
                  ? 'Như ReplayGain: dùng độ lớn do nguồn đo (YouTube loudness, TIDAL ReplayGain) để các bài nghe đều nhau, không vỡ tiếng'
                  : 'ReplayGain-style: uses source loudness (YouTube, TIDAL ReplayGain) so songs play at an even level without clipping',
                sw(prefs.normalizeVolume, (v) => updatePrefs({ normalizeVolume: v }))
              )}
              <View style={styles.cfRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{vi ? 'Chuyển bài mượt' : 'Crossfade'}</Text>
                  <Text style={styles.rowDesc}>
                    {prefs.crossfadeSec > 0
                      ? vi
                        ? `Chuyển bài trong ${prefs.crossfadeSec} giây cuối · giữ liền mạch khi nghe trọn album`
                        : `Songs blend over the last ${prefs.crossfadeSec}s · albums played in order stay gapless`
                      : vi
                        ? 'Tắt — các bài nối tiếp nhau bình thường'
                        : 'Off — songs play back to back'}
                  </Text>
                </View>
              </View>
              <View style={styles.cfChips}>
                {[0, 2, 4, 6, 8, 12].map((sec) => {
                  const on = prefs.crossfadeSec === sec;
                  return (
                    <Tap
                      key={sec}
                      onPress={() => updatePrefs({ crossfadeSec: sec })}
                      style={[styles.cfChip, on && { backgroundColor: palette.accent }]}
                      accessibilityLabel={`Crossfade ${sec}s`}
                    >
                      <Text style={[styles.cfChipText, on && { color: palette.onAccent }]}>
                        {sec === 0 ? (vi ? 'Tắt' : 'Off') : `${sec}s`}
                      </Text>
                    </Tap>
                  );
                })}
              </View>
              {prefs.crossfadeSec > 0 && (
                <View style={styles.cfStyleBox}>
                  <Text style={styles.cfStyleLabel}>{vi ? 'Kiểu chuyển' : 'Style'}</Text>
                  <View style={styles.cfChips}>
                    {CROSSFADE_CURVE_META.map((c) => {
                      const on = (prefs.crossfadeCurve || 'equalPower') === c.id;
                      return (
                        <Tap
                          key={c.id}
                          onPress={() => updatePrefs({ crossfadeCurve: c.id })}
                          style={[styles.cfChip, on && { backgroundColor: palette.accent }]}
                          accessibilityLabel={`Crossfade style ${c.en}`}
                        >
                          <Text style={[styles.cfChipText, on && { color: palette.onAccent }]}>
                            {vi ? c.vi : c.en}
                          </Text>
                        </Tap>
                      );
                    })}
                  </View>
                  <CrossfadeCurvePreview
                    curve={prefs.crossfadeCurve || 'equalPower'}
                    sec={prefs.crossfadeSec}
                    accent={palette.accent}
                    ink={UI.text}
                    ink2={UI.text2}
                    vi={vi}
                  />
                  <Text style={[styles.rowDesc, { marginTop: 8 }]}>
                    {(() => {
                      const m =
                        CROSSFADE_CURVE_META.find((x) => x.id === prefs.crossfadeCurve) ||
                        CROSSFADE_CURVE_META[0];
                      return vi ? m.descVi : m.descEn;
                    })()}
                  </Text>
                </View>
              )}
            </View>
            <LiveJukeboxSettings />
            {row(
              vi ? 'Tự phát bài tương tự' : 'Autoplay similar songs',
              vi
                ? 'Hết hàng chờ thì phát tiếp bài cùng phong cách'
                : 'Keep playing similar songs when the queue ends',
              sw(prefs.autoPlaySimilar, (v) => updatePrefs({ autoPlaySimilar: v }))
            )}
            {row(
              vi ? 'Khôi phục hàng chờ' : 'Resume queue',
              vi
                ? 'Mở app là thấy lại hàng chờ & vị trí đang nghe (không tự phát)'
                : 'Restore the queue and position on launch (paused)',
              sw(prefs.resumeQueue, (v) => updatePrefs({ resumeQueue: v }))
            )}
            {row(
              vi ? 'Gợi ý khi gõ tìm kiếm' : 'Search suggestions',
              vi ? 'Gợi ý từ YouTube Music trong lúc gõ' : 'YouTube Music suggestions while typing',
              sw(prefs.searchSuggestions, (v) => updatePrefs({ searchSuggestions: v }))
            )}
            {row(
              vi ? 'Bỏ qua đoạn không phải nhạc' : 'Skip non-music parts',
              vi
                ? 'Tự bỏ qua lời dẫn, đoạn diễn đầu/cuối MV YouTube (dữ liệu SponsorBlock)'
                : 'Skips talking intros/outros in YouTube music videos (SponsorBlock data)',
              sw(prefs.skipNonMusic, (v) => updatePrefs({ skipNonMusic: v }))
            )}
            <Text style={[styles.rowDesc, { marginTop: 6 }]}>
              {vi
                ? 'Mẹo: giữ nút ⏭ / ⏮ để tua nhanh / tua lại; chỉnh lệch lời bằng nút −/+ trong màn Lời bài hát. Bài kế tiếp được chuẩn bị sẵn khi bài hiện tại đã phát quá nửa.'
                : 'Tip: hold ⏭ / ⏮ to fast-forward / rewind; fix lyric timing with −/+ on the Lyrics screen. The next song is prepared once the current one is half way.'}
            </Text>
          </View>

          {/* what a download brings along (the sheet shown when a download starts) */}
          <Text style={styles.sectionTitle}>{vi ? 'Tải về' : 'Downloads'}</Text>
          <View style={styles.card}>
            {row(
              vi ? 'Hỏi mỗi lần tải' : 'Ask every time',
              vi
                ? 'Khi tải bài để nghe offline, hỏi có tải kèm lời và MV không. Tắt: tải luôn theo hai mục dưới.'
                : 'When downloading for offline, ask whether to bring the lyrics and the video. Off: download straight away with the choices below.',
              sw(prefs.downloadAsk !== false, (v) => updatePrefs({ downloadAsk: v }))
            )}
            {row(
              vi ? 'Kèm lời bài hát' : 'With lyrics',
              vi
                ? 'Ưu tiên lời khớp thời gian nếu có. Không ghi đè lời đã sửa.'
                : 'Synced lyrics when available. Keeps your edits.',
              sw(prefs.downloadLyrics !== false, (v) => updatePrefs({ downloadLyrics: v }))
            )}
            {row(
              vi ? 'Kèm MV' : 'With music video',
              vi
                ? `Lưu tối đa ${savedQuality}p, khoảng ${videoEstimate(savedQuality)} cho 4 phút. Xoá bài tải về cũng xoá MV kèm theo nếu không có bài khác dùng chung.`
                : `Up to ${savedQuality}p, about ${videoEstimate(savedQuality)} for 4 minutes. Removing the song removes its bundled video unless another song uses it.`,
              sw(!!prefs.downloadMv, (v) => updatePrefs({ downloadMv: v }))
            )}
            <View style={{ paddingTop: 8 }}>
              <Text style={styles.rowTitle}>{vi ? 'Chỉ báo tải xuống' : 'Download indicator'}</Text>
              <Text style={styles.rowDesc}>
                {(prefs.downloadIndicator || 'island') === 'island'
                  ? vi
                    ? 'Chạm chỉ báo để xem từng phần mà không rời bài đang nghe. Vuốt lên để ẩn.'
                    : 'Tap the progress indicator to inspect each part without leaving the current song. Swipe up to hide.'
                  : prefs.downloadIndicator === 'brief'
                    ? vi
                      ? 'Chỉ hiện lúc bắt đầu và kết thúc. Giữ HolySic mở khi tải.'
                      : 'Only at the start and finish. Keep HolySic open when downloading.'
                    : vi
                      ? 'Không hiện gì khi tải; báo một dòng nhỏ khi xong.'
                      : 'Nothing while downloading; a short note when done.'}
              </Text>
              <View style={styles.cfChips}>
                {(
                  [
                    ['island', vi ? 'Đảo nổi' : 'Island'],
                    ['brief', vi ? 'Ngắn gọn' : 'Brief'],
                    ['off', vi ? 'Tắt' : 'Off'],
                  ] as const
                ).map(([id, label]) => {
                  const on = (prefs.downloadIndicator || 'island') === id;
                  return (
                    <Tap
                      key={id}
                      onPress={() => {
                        haptic('selection');
                        updatePrefs({ downloadIndicator: id });
                      }}
                      style={[styles.cfChip, on && { backgroundColor: palette.accent }]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[styles.cfChipText, on && { color: palette.onAccent }]}>
                        {label}
                      </Text>
                    </Tap>
                  );
                })}
              </View>
            </View>
          </View>

          <MidiSoundCard fontFamily={fontFamily} />
        </>
      )}
      {show('scrobble') && (
        <>
          {/* ───────── Scrobbling ───────── */}
          <Text style={styles.sectionTitle}>Scrobble · Last.fm & ListenBrainz</Text>
          <View style={styles.card}>
            {row(
              vi ? 'Bật scrobble' : 'Scrobbling',
              vi
                ? `Ghi bài đã nghe (≥ ½ bài hoặc 4 phút). Chờ gửi: ${Scrobbler.pendingCount()}`
                : `Logs songs played ≥ half or 4 min. Pending: ${Scrobbler.pendingCount()}`,
              sw(scrobble.enabled, setScrobbleEnabled)
            )}

            {/* accounts only matter once scrobbling is on (or something is already connected) */}
            {(scrobble.enabled || !!scrobble.listenBrainzToken || !!scrobble.lastfmSessionKey) && (
              <>
                <Text style={[styles.rowTitle, { marginTop: 10 }]}>ListenBrainz</Text>
                {scrobble.listenBrainzToken ? (
                  <View style={styles.inline}>
                    <Ionicons
                      name="checkmark-circle"
                      size={18}
                      color={HOLYSIC_COLORS.flacEmerald}
                    />
                    <Text style={[styles.rowDesc, { flex: 1 }]}>
                      {vi ? 'Đã kết nối' : 'Connected'}:{' '}
                      {scrobble.listenBrainzUser || 'ListenBrainz'}
                    </Text>
                    <Tap onPress={() => disconnectScrobbler('listenbrainz')}>
                      <Text style={styles.danger}>{vi ? 'Ngắt' : 'Disconnect'}</Text>
                    </Tap>
                  </View>
                ) : (
                  <View style={styles.inline}>
                    <TextInput
                      value={lbToken}
                      onChangeText={setLbToken}
                      placeholder={
                        vi
                          ? 'User token (listenbrainz.org/settings)'
                          : 'User token (listenbrainz.org/settings)'
                      }
                      placeholderTextColor={UI.text3}
                      autoCapitalize="none"
                      style={[styles.input, { flex: 1 }]}
                    />
                    <Tap
                      onPress={() => run('lb', () => connectListenBrainz(lbToken))}
                      style={[styles.btn, { backgroundColor: palette.accent }]}
                    >
                      {busy === 'lb' ? (
                        <ActivityIndicator color={palette.onAccent} />
                      ) : (
                        <Text style={{ color: palette.onAccent, fontWeight: '800' }}>OK</Text>
                      )}
                    </Tap>
                  </View>
                )}

                <Text style={[styles.rowTitle, { marginTop: 14 }]}>Last.fm</Text>
                {scrobble.lastfmSessionKey ? (
                  <View style={styles.inline}>
                    <Ionicons
                      name="checkmark-circle"
                      size={18}
                      color={HOLYSIC_COLORS.flacEmerald}
                    />
                    <Text style={[styles.rowDesc, { flex: 1 }]}>
                      {vi ? 'Đã kết nối' : 'Connected'}: {scrobble.lastfmUser}
                    </Text>
                    <Tap onPress={() => disconnectScrobbler('lastfm')}>
                      <Text style={styles.danger}>{vi ? 'Ngắt' : 'Disconnect'}</Text>
                    </Tap>
                  </View>
                ) : !lfOpen ? (
                  <Tap
                    onPress={() => setLfOpen(true)}
                    style={[
                      styles.btn,
                      { backgroundColor: UI.fg(0.08), alignSelf: 'flex-start', marginTop: 6 },
                    ]}
                  >
                    <Text style={{ color: UI.text, fontWeight: '700' }}>
                      {vi ? 'Kết nối Last.fm…' : 'Connect Last.fm…'}
                    </Text>
                  </Tap>
                ) : (
                  <>
                    <Text style={styles.rowDesc}>
                      {vi
                        ? 'Tạo API key miễn phí tại last.fm/api/account/create rồi nhập ở đây. Mật khẩu chỉ dùng 1 lần để lấy phiên, không được lưu.'
                        : 'Create a free API key at last.fm/api/account/create. The password is used once to get a session and is not stored.'}
                    </Text>
                    <TextInput
                      value={lf.key}
                      onChangeText={(v) => setLf({ ...lf, key: v })}
                      placeholder="API key"
                      placeholderTextColor={UI.text3}
                      autoCapitalize="none"
                      style={[styles.input, styles.stack]}
                    />
                    <TextInput
                      value={lf.secret}
                      onChangeText={(v) => setLf({ ...lf, secret: v })}
                      placeholder="Shared secret"
                      placeholderTextColor={UI.text3}
                      autoCapitalize="none"
                      style={[styles.input, styles.stack]}
                    />
                    <TextInput
                      value={lf.user}
                      onChangeText={(v) => setLf({ ...lf, user: v })}
                      placeholder={vi ? 'Tên đăng nhập' : 'Username'}
                      placeholderTextColor={UI.text3}
                      autoCapitalize="none"
                      style={[styles.input, styles.stack]}
                    />
                    <TextInput
                      value={lf.pass}
                      onChangeText={(v) => setLf({ ...lf, pass: v })}
                      placeholder={vi ? 'Mật khẩu' : 'Password'}
                      placeholderTextColor={UI.text3}
                      secureTextEntry
                      style={[styles.input, styles.stack]}
                    />
                    <Tap
                      onPress={() =>
                        run('lf', async () => {
                          await connectLastfm(lf.key, lf.secret, lf.user, lf.pass);
                          setLf({ key: '', secret: '', user: '', pass: '' });
                        })
                      }
                      style={[
                        styles.btn,
                        { backgroundColor: palette.accent, alignSelf: 'flex-start', marginTop: 8 },
                      ]}
                    >
                      {busy === 'lf' ? (
                        <ActivityIndicator color={palette.onAccent} />
                      ) : (
                        <Text style={{ color: palette.onAccent, fontWeight: '800' }}>
                          {vi ? 'Kết nối Last.fm' : 'Connect Last.fm'}
                        </Text>
                      )}
                    </Tap>
                  </>
                )}
              </>
            )}
            {err && <Text style={[styles.danger, { marginTop: 8 }]}>{err}</Text>}
          </View>
        </>
      )}
      {show('library') && (
        <>
          {/* ───────── Library tools ───────── */}
          <Text style={styles.sectionTitle}>{vi ? 'Sao lưu thư viện' : 'Library backup'}</Text>
          <View style={styles.card}>
            <View style={styles.inline}>
              <Tap onPress={() => run('exp', exportLibrary)} style={[styles.toolBtn, { flex: 1 }]}>
                <Ionicons name="share-outline" size={18} color={palette.accent} />
                <Text style={styles.toolText}>{vi ? 'Xuất sao lưu' : 'Export backup'}</Text>
              </Tap>
              <Tap
                onPress={() =>
                  run('imp', async () => {
                    const res = await pickLibraryBackup();
                    if (res) setPending(res);
                  })
                }
                style={[styles.toolBtn, { flex: 1 }]}
              >
                <Ionicons name="download-outline" size={18} color={palette.accent} />
                <Text style={styles.toolText}>{vi ? 'Nhập sao lưu' : 'Import backup'}</Text>
              </Tap>
            </View>

            <ClearListening/>
            {pending && (
              <View style={styles.preview}>
                <Text style={styles.rowTitle}>
                  {vi ? 'Xem trước bản sao lưu' : 'Backup preview'}
                </Text>
                <Text style={styles.rowDesc}>
                  {pending.preview.exportedAt
                    ? new Date(pending.preview.exportedAt).toLocaleString()
                    : ''}
                </Text>
                <Text style={styles.previewLine}>
                  ♥ {pending.preview.likedTracks} {vi ? 'bài đã thích' : 'liked'} (
                  {pending.preview.newLiked} {vi ? 'mới' : 'new'})
                </Text>
                <Text style={styles.previewLine}>
                  ▤ {pending.preview.playlists} playlist · {pending.preview.playlistTracks}{' '}
                  {vi ? 'bài' : 'songs'} ({pending.preview.newPlaylists} {vi ? 'mới' : 'new'})
                </Text>
                <Text style={styles.previewLine}>
                  ⟲ {pending.preview.history} {vi ? 'lượt nghe' : 'plays'} ·{' '}
                  {pending.preview.searchHistory} {vi ? 'tìm kiếm' : 'searches'}
                </Text>
                {pending.preview.history>0&&<Text style={styles.rowDesc}>
                  {vi?'Gộp hoặc Thay thế sẽ nhập lại cả những lượt nghe đã xóa có trong tệp.':
                    'Merge or Replace will bring back deleted plays from this file.'}
                </Text>}
                {pending.preview.tags > 0 && (
                  <Text style={styles.previewLine}>
                    # {pending.preview.tags}{' '}
                    {vi ? 'thẻ (bài hát & playlist)' : 'tags (songs & playlists)'}
                  </Text>
                )}
                {pending.preview.hasSettings &&
                  row(
                    vi ? 'Khôi phục cả cài đặt' : 'Also restore settings',
                    vi ? 'Giao diện, nguồn phát, Audio Lab' : 'Look, sources, Audio Lab',
                    sw(withSettings, setWithSettings)
                  )}
                <View style={[styles.inline, { marginTop: 8 }]}>
                  <Tap
                    disabled={busy !== null}
                    onPress={() => void restoreLibrary('merge')}
                    style={[styles.btn, { backgroundColor: palette.accent, flex: 1 }]}
                  >
                    <Text style={{ color: palette.onAccent, fontWeight: '800' }}>
                      {vi ? 'Gộp' : 'Merge'}
                    </Text>
                  </Tap>
                  <Tap
                    disabled={busy !== null}
                    onPress={() => void restoreLibrary('replace')}
                    style={[styles.btn, { backgroundColor: 'rgba(248,113,113,0.2)', flex: 1 }]}
                  >
                    <Text style={{ color: '#FCA5A5', fontWeight: '800' }}>
                      {vi ? 'Thay thế' : 'Replace'}
                    </Text>
                  </Tap>
                  <Tap
                    onPress={() => setPending(null)}
                    accessibilityRole="button" accessibilityLabel={vi ? 'Huỷ khôi phục' : 'Cancel restore'}
                    style={[styles.btn, { backgroundColor: UI.fg(0.08) }]}
                  >
                    <Ionicons name="close" size={16} color={UI.text} />
                  </Tap>
                </View>
              </View>
            )}
          </View>
        </>
      )}
      {show('library') && (
        <>
          {/* ───────── Automatic backups ───────── */}
          <Text style={styles.sectionTitle}>{vi ? 'Sao lưu tự động' : 'Automatic backup'}</Text>
          <View style={styles.card}>
            {row(
              vi ? 'Sao lưu mỗi ngày' : 'Back up daily',
              vi
                ? 'Lưu một bản vào Tệp › HolySic › Backups (giữ 5 bản gần nhất). Bản này còn nguyên khi cập nhật hay cài đè.'
                : 'Keeps a copy in Files › HolySic › Backups (newest 5). It survives updates and install-over.',
              sw(prefs.autoBackup, (v) => updatePrefs({ autoBackup: v }))
            )}
            <Tap
              onPress={() =>
                run('auto', async () => {
                  await backupNow();
                  setAutos(autoBackups());
                })
              }
              style={[styles.toolBtn, { marginTop: 8 }]}
            >
              {busy === 'auto' ? (
                <ActivityIndicator color={palette.accent} />
              ) : (
                <Ionicons name="save-outline" size={18} color={palette.accent} />
              )}
              <Text style={styles.toolText}>{vi ? 'Sao lưu ngay' : 'Back up now'}</Text>
            </Tap>
            {autos.map((b) => (
              <View key={b.uri} style={styles.blRow}>
                <Ionicons name="time-outline" size={15} color={UI.text3} />
                <Text style={styles.blText} numberOfLines={1}>
                  {fmtDay(b.day)} · {Math.max(1, Math.round(b.size / 1024))} KB
                </Text>
                <Tap
                  hitSlop={8}
                  onPress={() =>
                    run('imp', async () => {
                      setPending(await pickAutoBackup(b.uri));
                    })
                  }
                >
                  <Text style={{ color: palette.accent, fontWeight: '800', fontSize: 13 }}>
                    {vi ? 'Khôi phục' : 'Restore'}
                  </Text>
                </Tap>
              </View>
            ))}
            {autos.length === 0 && (
              <Text style={[styles.rowDesc, { marginTop: 8 }]}>
                {vi ? 'Chưa có bản sao lưu tự động.' : 'No automatic backups yet.'}
              </Text>
            )}
          </View>

          {/* ───────── App data & updates ───────── */}
          <Text style={styles.sectionTitle}>{vi ? 'Dữ liệu & cập nhật' : 'Data & updates'}</Text>
          <View style={styles.card}>
            <Text style={styles.rowDesc}>
              {vi
                ? 'Cài đặt, thư viện và bài đã tải được giữ khi cập nhật hoặc cài đè. Dữ liệu cũ tự chuyển sang định dạng mới; dữ liệu hỏng được sửa hoặc khôi phục từ bản sao lưu.'
                : 'Settings, library and downloads are kept across updates and install-over. Old data is migrated automatically; damaged data is repaired or restored from backup.'}
            </Text>
            {report && (
              <>
                <Text style={[styles.previewLine, { marginTop: 8 }]}>
                  {vi ? 'Phiên bản' : 'Version'} {report.version} · build {report.build}
                  {report.commit && report.commit !== 'dev' ? ` · ${report.commit}` : ''}
                </Text>
                <Text style={styles.previewLine}>
                  {vi ? 'Định dạng dữ liệu' : 'Data format'} v{report.schema} · {report.launches}{' '}
                  {vi ? 'lần mở' : 'launches'}
                </Text>
                <Text style={styles.previewLine}>
                  {vi ? 'Cập nhật gần nhất' : 'Last update'}: {fmtTime(report.updatedAt)}
                  {report.prevVersion ? ` (${vi ? 'từ' : 'from'} ${report.prevVersion})` : ''}
                </Text>
                {report.downgraded && (
                  <Text style={[styles.previewLine, { color: '#FBBF24' }]}>
                    {vi
                      ? 'Đang chạy bản cũ hơn dữ liệu — dữ liệu mới vẫn được giữ nguyên.'
                      : 'Running an older build than the data — newer data is left untouched.'}
                  </Text>
                )}
                {report.repairs.length > 0 && (
                  <Text style={styles.previewLine}>
                    {vi ? 'Đã tự sửa lần này' : 'Repaired this launch'}: {report.repairs.join(', ')}
                  </Text>
                )}
                {report.log.length > 0 && (
                  <>
                    <Tap hitSlop={6} onPress={() => setLogOpen((o) => !o)}>
                      <Text style={{ color: palette.accent, fontWeight: '700', marginTop: 6 }}>
                        {logOpen
                          ? vi
                            ? 'Ẩn nhật ký'
                            : 'Hide log'
                          : vi
                            ? 'Xem nhật ký dữ liệu'
                            : 'Show data log'}
                      </Text>
                    </Tap>
                    {logOpen &&
                      report.log.map((l, i) => (
                        <Text key={i} style={[styles.rowDesc, { fontSize: 11 }]} numberOfLines={2}>
                          {l}
                        </Text>
                      ))}
                  </>
                )}
              </>
            )}
          </View>
        </>
      )}
      {show('blacklist') && (
        <>
          {/* ───────── Blacklist ───────── */}
          <Text style={styles.sectionTitle}>{vi ? 'Danh sách chặn' : 'Blacklist'}</Text>
          <View style={styles.card}>
            <Text style={styles.rowDesc}>
              {vi
                ? 'Bài/nghệ sĩ bị chặn không xuất hiện trong tìm kiếm, bảng xếp hạng, Mix, radio và bị bỏ qua trong hàng chờ. Chặn nhanh từ menu "⋯" của bài hát.'
                : 'Blocked songs/artists are hidden from search, charts, mixes and radio, and skipped in the queue. Block from a song’s "⋯" menu.'}
            </Text>
            <View style={[styles.inline, { marginTop: 8 }]}>
              <TextInput
                value={newBlock}
                onChangeText={setNewBlock}
                accessibilityLabel={vi ? 'Tên nghệ sĩ cần chặn' : 'Artist to block'}
                placeholder={vi ? 'Tên nghệ sĩ cần chặn' : 'Artist to block'}
                placeholderTextColor={UI.text3}
                style={[styles.input, { flex: 1 }]}
              />
              <Tap
                disabled={!newBlock.trim()} accessibilityRole="button"
                accessibilityLabel={vi ? 'Chặn nghệ sĩ' : 'Block artist'}
                onPress={() => {
                  if (newBlock.trim()) blockArtist(newBlock.trim());
                  setNewBlock('');
                }}
                style={[styles.btn, { minHeight: 44, backgroundColor: palette.accent, opacity: newBlock.trim() ? 1 : 0.45 }]}
              >
                <Ionicons name="add" size={18} color={palette.onAccent} />
              </Tap>
            </View>
            {prefs.blacklist.artists.map((a) => (
              <View key={`a-${a}`} style={styles.blRow}>
                <Ionicons name="person-outline" size={15} color={UI.text3} />
                <Text style={styles.blText}>{a}</Text>
                <Tap style={styles.unblock} onPress={() => unblockArtist(a)} accessibilityRole="button"
                  accessibilityLabel={vi ? `Bỏ chặn nghệ sĩ ${a}` : `Unblock artist ${a}`}>
                  <Ionicons name="close-circle" size={18} color={UI.text3} />
                </Tap>
              </View>
            ))}
            {prefs.blacklist.tracks.map((tr) => (
              <View key={`t-${tr.id}`} style={styles.blRow}>
                <Ionicons name="musical-note-outline" size={15} color={UI.text3} />
                <Text style={styles.blText} numberOfLines={1}>
                  {tr.title} — {tr.artist}
                </Text>
                <Tap style={styles.unblock} onPress={() => unblockTrack(tr.id)} accessibilityRole="button"
                  accessibilityLabel={`${vi ? 'Bỏ chặn bài' : 'Unblock song'} ${tr.title}, ${tr.artist}`}>
                  <Ionicons name="close-circle" size={18} color={UI.text3} />
                </Tap>
              </View>
            ))}
            {prefs.blacklist.artists.length === 0 && prefs.blacklist.tracks.length === 0 && (
              <Text style={[styles.rowDesc, { marginTop: 8 }]}>
                {vi ? 'Chưa chặn gì.' : 'Nothing blocked.'}
              </Text>
            )}
          </View>
        </>
      )}
    </>
  );
};

const styles = themedSheet(() => ({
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
  switchRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  cfRow: { flexDirection: 'row', alignItems: 'center', paddingTop: 8 },
  cfChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 10, paddingBottom: 8 },
  cfChip: {
    minWidth: 46,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.08),
  },
  cfChipText: { color: UI.text, fontSize: 13, fontWeight: '800' },
  cfStyleBox: {
    marginTop: 2,
    marginBottom: 8,
    padding: 12,
    borderRadius: 16,
    backgroundColor: UI.fg(0.04),
  },
  cfStyleLabel: { color: UI.text2, fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
  dimmed: { opacity: 0.4 },
  bpNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: UI.fg(0.05),
    marginBottom: 4,
  },
  bpNoteText: { flex: 1, color: UI.text2, fontSize: 12.5, fontWeight: '600' },
  rowTitle: { color: UI.text, fontSize: 14.5, fontWeight: '700' },
  rowDesc: { color: UI.text2, fontSize: 12.5, marginTop: 2, lineHeight: 18 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  swatch: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchLabel: { color: UI.text3, fontSize: 10.5, marginTop: 3 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  input: {
    color: UI.text,
    backgroundColor: UI.fg(0.06),
    borderRadius: 12,
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  stack: { marginTop: 8 },
  btn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choice: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: UI.fg(0.1),
    alignItems: 'center',
  },
  danger: { color: '#F87171', fontWeight: '700', fontSize: 13 },
  toolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 13,
    borderRadius: 14,
    backgroundColor: UI.fg(0.06),
  },
  toolText: { color: UI.text, fontWeight: '700', fontSize: 13.5 },
  preview: {
    marginTop: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: UI.fg(0.06),
  },
  previewLine: { color: UI.fg(0.88), fontSize: 13.5, marginTop: 6 },
  blRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.1),
  },
  unblock: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  blText: { color: UI.text, flex: 1, fontSize: 13.5 },
  homeEdit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: UI.fg(0.06),
  },
  homeEditTitle: { color: UI.text, fontSize: 15, fontWeight: '700' },
  homeEditSub: { color: UI.text3, fontSize: 12.5, marginTop: 2 },
}));
