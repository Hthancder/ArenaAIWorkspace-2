// The music video's own options, from the player: quality, auto-play, and "save for offline".
// Opened from the quality badge on the video, a long-press on the camera button, or the
// player's ⋯ menu › "Video âm nhạc…". Quality and auto-play are the same settings as
// Settings › Music video (changed here, they apply everywhere). Its first row, "Wrong video?",
// opens the chooser page (MvPicker): another video, a search or a link, or none at all.

import {matchTitle} from '../../services/video/mvDiscovery';
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HolySicPreferences } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { MvCache, useMvCache, idleVideoLabel } from '../../services/video/mvCache';
import { mvSavedToast } from '../../services/video/mvSavedToast';
import { isVideoSong, mvChoiceOf } from '../../services/video/videoService';
import { useVideoState } from '../../services/video/videoStore';
import { MvPicker } from './MvPicker';
import { ToastStore } from '../../services/ui/toastStore';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { Track } from '../../types/music';
import { Tap } from '../ui/Tap';
import { ANY_ORIENTATION } from '../../services/ui/orientations';
import { ToastHere } from '../overlay/ToastPill';

let target: Track | null = null;
let startPage: 'main' | 'pick' = 'main';
let opens = 0; // each opening starts fresh (on the page it was asked for)
const subs = new Set<() => void>();
/** `page: 'pick'` opens straight on "choose another video" */
export function openMvOptions(t: Track | null, page: 'main' | 'pick' = 'main') {
  target = t;
  if (t) {
    startPage = page;
    opens++;
  }
  subs.forEach((f) => f());
}
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
};
export const useMvOptionsTarget = () =>
  useSyncExternalStore(
    subscribe,
    () => target,
    () => target
  );

const QUALITIES: HolySicPreferences['videoQuality'][] = [360, 480, 720, 1080];

const fmtMB = (b: number) =>
  b >= 1e9
    ? `${(b / 1e9).toFixed(2)} GB`
    : `${Math.max(0.1, b / 1e6).toFixed(b >= 1e8 ? 0 : 1)} MB`;

export const MvOptionsSheet: React.FC = () => {
  const tg = useMvOptionsTarget();
  const [last, setLast] = useState(tg);
  const back=useRef<(()=>boolean)|null>(null);
  const {ambient}=useHolySic();
  useEffect(() => {
    if (tg) setLast(tg);
  }, [tg]);
  const shown = tg || last;
  if (!shown) return null;
  return (
    <Modal
      supportedOrientations={ANY_ORIENTATION}
      visible={!!tg}
      transparent
      animationType={ambient.reduceMotion||ambient.lowPower?'none':'slide'}
      onRequestClose={()=>{if(!back.current?.())openMvOptions(null);}}
    >
      <Body key={`${shown.id}:${opens}`} track={shown} back={back} />
      <ToastHere visible={!!tg} />
    </Modal>
  );
};

const Body: React.FC<{track:Track;back:React.RefObject<(()=>boolean)|null>}> = ({track,back}) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const {height}=useWindowDimensions();
  const { prefs, updatePrefs, palette, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  useMvCache();
  const video = useVideoState();
  const quality = prefs.videoQuality || 720;
  const saveQuality=prefs.mvSaveQuality||quality;
  const autoPlay = prefs.videoAutoPlay !== false;
  const saved =
    MvCache.byTrack(track.id) ||
    (video.trackId === track.id ? MvCache.byVideo(video.videoId) : undefined);
  const saving = MvCache.isSaving(track.id);
  const issue = opens;
  const close = () => { if(opens===issue) openMvOptions(null) };
  const isThis = video.trackId === track.id;
  const canPick = !isVideoSong(track);
  const [page, setPage] = useState<'main' | 'pick'>(canPick ? startPage : 'main');
  const pickTrigger=useRef<View>(null),returnToPick=useRef(false);
  const backToOptions=useCallback(()=>{
    if(page!=='pick'||opens!==issue)return false;
    returnToPick.current=true;
    setPage('main');
    return true;
  },[page,issue]);
  useLayoutEffect(()=>{
    back.current=backToOptions;
    return ()=>{if(back.current===backToOptions)back.current=null;};
  },[back,backToOptions]);
  useLayoutEffect(()=>{
    if(page!=='main'||!returnToPick.current)return;
    returnToPick.current=false;
    if(Platform.OS!=='web')return;
    const frame=requestAnimationFrame(()=>{
      const node=pickTrigger.current as unknown as HTMLElement|null;
      if(opens===issue&&node?.isConnected)node.focus({preventScroll:true});
    });
    return ()=>cancelAnimationFrame(frame);
  },[page,issue]);
  const compactPicker=page==='pick'&&height<440;
  const pick = mvChoiceOf(track);
  const songMs = prefs.mvOffsets?.[track.id] ?? 0;
  const allMs = prefs.mvOffsetAll ?? 0;
  const clampMs = (v: number) => Math.max(-10000, Math.min(10000, Math.round(v / 50) * 50));
  const setSong = (v: number) => {
    haptic('selection');
    const map = { ...(prefs.mvOffsets || {}) };
    delete map[track.id];
    const next = clampMs(v);
    if (next !== 0) map[track.id] = next;
    const keys = Object.keys(map);
    if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete map[k];
    updatePrefs({ mvOffsets: map });
  };
  const setAll = (v: number) => {
    haptic('selection');
    updatePrefs({ mvOffsetAll: clampMs(v) });
  };

  const status =
    !prefs.musicVideo && !track.id.startsWith('ytv-')
      ? vi
        ? 'Video âm nhạc đang tắt trong Cài đặt'
        : 'Music video is off in Settings'
      : !isThis
        ? ''
        : video.status === 'ready'
          ? `${video.label || 'MV'}${video.local ? (vi ? ' · bản đã lưu' : ' · saved copy') : ''}`
          : video.status === 'searching'
            ? vi
              ? 'Đang tìm video…'
              : 'Finding the video…'
            : video.status === 'loading'
              ? vi
                ? 'Đang tải video…'
                : 'Loading the video…'
              : video.status === 'idle'
                ? idleVideoLabel(track,vi)
                : video.status === 'none'
                  ? matchTitle(video.issue,vi)
                  : video.status === 'offline'
                    ? vi
                      ? 'Ngoại tuyến và chưa lưu MV này'
                      : 'Offline, and this video isn’t saved'
                    : video.status === 'wifi'
                      ? vi
                        ? 'Chờ Wi-Fi (Cài đặt › Chỉ tải qua Wi-Fi)'
                        : 'Waiting for Wi-Fi'
                      : video.status === 'error'
                        ? vi
                          ? 'Không mở được video'
                          : 'Couldn’t open the video'
                        : '';

  const save = () => {
    haptic('light');
    MvCache.save(track, saveQuality).then((r) => {
      const name = `“${track.title}”`;
      if (r === 'saved') mvSavedToast(track.id,track.title,vi,prefs.mvOptimize);
      else if (r === 'none')
        ToastStore.show(vi ? `Chưa chọn được MV cho ${name}` : `No confirmed video for ${name}`);
      else if (r === 'hls')
        ToastStore.show(
          vi
            ? 'Nguồn video này chỉ phát trực tuyến, không lưu được'
            : 'This video can only stream, it can’t be saved'
        );
      else if (r==='quality')
        ToastStore.show(vi?'Không có tệp đúng mức lưu. Đổi độ nét trong Cài đặt MV.':'No file at the selected download resolution. Change it in video settings.');
      else if (r === 'failed')
        ToastStore.show(vi ? `Không lưu được MV ${name}` : `Couldn’t save the video ${name}`);
    });
  };
  const remove = () => {
    if (!saved) return;
    haptic('medium');
    MvCache.remove([saved.videoId]);
    ToastStore.show(vi ? 'Đã xoá MV đã lưu' : 'Removed the saved video');
  };

  return (
    <View style={s.root}>
      <Pressable style={s.scrim} onPress={close} accessibilityLabel={vi ? 'Đóng' : 'Close'} />
      <KeyboardAvoidingView
        style={s.wrap}
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View testID={page==='pick'?'mv-picker-sheet':'mv-options-panel'}
          style={[
            s.sheet,
            { paddingBottom: Math.max(insets.bottom, 14) },
            page === 'pick' && s.sheetTall,
            compactPicker&&[s.pickerFull,{
              paddingTop:Math.max(6,insets.top+4),
              paddingLeft:Math.max(18,insets.left+8),
              paddingRight:Math.max(18,insets.right+8),
            }],
          ]}
        >
          {!compactPicker&&<View style={s.handle} />}
          {page === 'pick' ? (
            <MvPicker track={track} onBack={backToOptions} onClose={close} />
          ) : (
            <>
              <View style={s.head}>
                <View style={[s.headIcon, { backgroundColor: palette.accent + '26' }]}>
                  <Ionicons name="videocam" size={20} color={palette.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text accessibilityRole="header" style={s.title}>{vi ? 'Video âm nhạc' : 'Music video'}</Text>
                  <Text style={s.sub} numberOfLines={1}>
                    {track.title} · {track.artist}
                  </Text>
                </View>
                <Tap feedback="opacity" style={s.doneButton} onPress={close} accessibilityRole="button">
                  <Text style={[s.done, { color: palette.accent }]}>{vi ? 'Xong' : 'Done'}</Text>
                </Tap>
              </View>
              <ScrollView
                style={s.scroll}
                bounces={false}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {canPick && (
                  <Tap
                    ref={pickTrigger} testID="mv-open-picker"
                    feedback="opacity"
                    onPress={() => {
                      haptic('selection');
                      setPage('pick');
                    }}
                    style={[s.pickRow, { borderColor: palette.accent + '55' }]}
                    accessibilityRole="button"
                    accessibilityHint={
                      vi ? 'Mở danh sách video để chọn' : 'Opens a list of videos to choose from'
                    }
                  >
                    <View style={[s.icon, { backgroundColor: palette.accent + '22' }]}>
                      <Ionicons name="swap-horizontal" size={17} color={palette.accent} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.rowTitle}>
                        {isThis && video.status==='ready' ? (vi ? 'Chọn MV khác' : 'Pick another video') : (vi ? 'Chọn MV' : 'Choose a video')}
                      </Text>
                      <Text style={s.rowDesc} numberOfLines={2}>
                        {pick
                          ? pick.id
                            ? (vi ? 'Bạn đã chọn: ' : 'Your pick: ') +
                              (pick.title || (vi ? 'video từ link' : 'a linked video'))
                            : vi
                              ? 'Chọn một video để bật lại'
                              : 'Choose a video to re-enable it'
                          : vi
                            ? 'Tìm, dán link YouTube, hoặc tắt MV bài này'
                            : 'Search, paste a YouTube link, or turn it off'}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={17} color={c.text3} />
                  </Tap>
                )}
                {!!status && (
                  <View style={s.statusRow}>
                    <View
                      style={[
                        s.statusDot,
                        {
                          backgroundColor:
                            isThis && video.status === 'ready' ? palette.accent : c.text3,
                        },
                      ]}
                    />
                    <Text style={s.statusText} numberOfLines={2}>
                      {status}
                    </Text>
                  </View>
                )}

                <Text style={s.label}>{vi ? 'Chất lượng tối đa' : 'Max quality'}</Text>
                <View style={s.segments} accessibilityRole="radiogroup">
                  {QUALITIES.map((q) => {
                    const sel = q === quality;
                    return (
                      <Tap
                        key={q}
                        onPress={() => {
                          haptic('selection');
                          updatePrefs({ videoQuality: q });
                        }}
                        style={[s.segment, sel && { backgroundColor: palette.accent }]}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: sel }}
                      >
                        <Text style={[s.segText, { color: sel ? palette.onAccent : c.text }]}>
                          {q}p
                        </Text>
                      </Tap>
                    );
                  })}
                </View>
                <Text style={s.hint}>
                  {vi
                    ? 'Cao hơn nét hơn nhưng tốn dữ liệu, pin hơn. Áp dụng ngay cho video đang phát.'
                    : 'Higher is sharper but uses more data and battery. Applies to the playing video now.'}
                </Text>

                <Text style={s.label}>{vi ? 'Khớp MV với nhạc' : 'Video timing'}</Text>
                <TimingRow
                  label={vi ? 'Bài này' : 'This song'}
                  value={songMs}
                  onChange={setSong}
                  vi={vi}
                  accent={palette.accent}
                  onAccent={palette.onAccent}
                />
                <TimingRow
                  label={vi ? 'Mọi MV' : 'Every video'}
                  value={allMs}
                  onChange={setAll}
                  vi={vi}
                  accent={palette.accent}
                  onAccent={palette.onAccent}
                />
                <Text style={s.hint}>
                  {video.synced && isThis
                    ? vi
                      ? 'Bài này đang phát tiếng từ chính MV nên đã khớp sẵn; chỉ chỉnh nếu vẫn thấy lệch.'
                      : 'This song plays the video’s own audio, so it is already in step — adjust only if it still looks off.'
                    : vi
                      ? 'Hình chạy trước tiếng (môi mấp máy sớm): bấm “Trễ”. Hình chạy sau: bấm “Sớm”. “Mọi MV” hợp để bù độ trễ tai nghe Bluetooth.'
                      : 'Picture ahead of the sound: tap “Later”. Behind it: tap “Earlier”. “Every video” suits a Bluetooth headset’s delay.'}
                </Text>

                <View style={s.card}>
                  <View style={s.row}>
                    <View style={[s.icon, { backgroundColor: '#A3E63526' }]}>
                      <Ionicons name="arrow-down-circle" size={17} color="#A3E635" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowTitle}>
                        {saved
                          ? vi
                            ? 'Đã lưu để xem offline'
                            : 'Saved for offline'
                          : vi
                            ? 'Lưu để xem offline'
                            : 'Save for offline'}
                      </Text>
                      <Text style={s.rowDesc}>
                        {saved
                          ? `${saved.label.split(' · ')[0] || `${saved.height}p`} · ${fmtMB(saved.bytes)}${
                              saved.height < quality
                                ? vi
                                  ? ' · thấp hơn mức đang chọn: khi có mạng sẽ phát trực tuyến'
                                  : ' · below the chosen quality: streams when online'
                                : ''
                            }`
                          : saving
                            ? vi
                              ? 'Đang lưu… (một video mỗi lần, nhạc vẫn phát bình thường)'
                              : 'Saving… (one video at a time, the music keeps playing)'
                            : vi
                              ? `Lưu tối đa ${saveQuality}p để xem khi mất mạng`
                              : `Save up to ${saveQuality}p for offline playback`}
                        {Platform.OS === 'web' && !saved
                          ? vi
                            ? ' · trên web chỉ lưu được khi nguồn video cho phép'
                            : ' · on the web only when the video host allows it'
                          : ''}
                      </Text>
                    </View>
                    {saved ? (
                      <Tap
                        onPress={remove}
                        style={[s.smallBtn, { backgroundColor: c.danger + '22' }]}
                        accessibilityRole="button"
                        accessibilityLabel={vi ? 'Xoá MV đã lưu' : 'Delete the saved video'}
                      >
                        <Text style={[s.smallBtnText, { color: c.danger }]}>
                          {vi ? 'Xoá' : 'Delete'}
                        </Text>
                      </Tap>
                    ) : saving ? (
                      <ActivityIndicator color={palette.accent} />
                    ) : (
                      <Tap
                        onPress={save}
                        style={[s.smallBtn, { backgroundColor: palette.accent }]}
                        accessibilityRole="button"
                      >
                        <Text style={[s.smallBtnText, { color: palette.onAccent }]}>
                          {vi ? 'Lưu' : 'Save'}
                        </Text>
                      </Tap>
                    )}
                  </View>
                  <View style={[s.row, s.divider]}>
                    <View style={[s.icon, { backgroundColor: palette.accent + '22' }]}>
                      <Ionicons name="play-circle" size={17} color={palette.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowTitle}>
                        {vi ? 'Tự phát MV' : 'Play videos automatically'}
                      </Text>
                      <Text style={s.rowDesc}>
                        {autoPlay
                          ? vi
                            ? 'MV của mỗi bài tự tải và phát'
                            : 'Each song’s video loads and plays by itself'
                          : vi
                            ? 'MV chỉ tải khi bạn bấm nút máy quay'
                            : 'A video loads only when you tap the camera button'}
                      </Text>
                    </View>
                    <Switch
                      value={autoPlay}
                      onValueChange={(v) => {
                        haptic('selection');
                        updatePrefs({ videoAutoPlay: v });
                      }}
                      trackColor={{ false: c.field, true: palette.accent }}
                      accessibilityLabel={vi ? 'Tự phát MV' : 'Play videos automatically'}
                    />
                  </View>
                  <View style={[s.row, s.divider]}>
                    <View style={[s.icon, { backgroundColor: palette.accent + '22' }]}>
                      <Ionicons name="chatbubble-ellipses" size={16} color={palette.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowTitle}>
                        {vi ? 'Lời dưới MV' : 'Lyrics under the video'}
                      </Text>
                      <Text style={s.rowDesc}>
                        {vi
                          ? 'Dòng đang hát theo hiệu ứng lời, ngay dưới khung MV'
                          : 'The line being sung, in your lyrics effect, under the video'}
                      </Text>
                    </View>
                    <Switch
                      value={prefs.mvLyrics !== false}
                      onValueChange={(v) => {
                        haptic('selection');
                        updatePrefs({ mvLyrics: v });
                      }}
                      trackColor={{ false: c.field, true: palette.accent }}
                      accessibilityLabel={vi ? 'Lời dưới MV' : 'Lyrics under the video'}
                    />
                  </View>
                  {prefs.videoAmbient && (
                    <View style={[s.row, s.divider]}>
                      <View style={[s.icon, { backgroundColor: palette.accent + '22' }]}>
                        <Ionicons name="sunny" size={17} color={palette.accent} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.rowTitle}>
                          {vi ? 'Ánh sáng khi ẩn MV' : 'Light while the video is hidden'}
                        </Text>
                        <Text style={s.rowDesc}>
                          {prefs.videoAmbientWhenHidden !== false
                            ? vi
                              ? 'Xem ảnh bìa, cảnh MV vẫn chiếu nền phía sau'
                              : 'On the cover, the video’s scenes still light the background'
                            : vi
                              ? 'Xem ảnh bìa thì nền về ánh sáng của ảnh bìa'
                              : 'On the cover, the background takes the cover’s light'}
                        </Text>
                      </View>
                      <Switch
                        value={prefs.videoAmbientWhenHidden !== false}
                        onValueChange={(v) => {
                          haptic('selection');
                          updatePrefs({ videoAmbientWhenHidden: v });
                        }}
                        trackColor={{ false: c.field, true: palette.accent }}
                        accessibilityLabel={
                          vi ? 'Ánh sáng khi ẩn MV' : 'Light while the video is hidden'
                        }
                      />
                    </View>
                  )}
                </View>
                <Text style={s.foot}>
                  {vi
                    ? 'Mọi MV đã lưu: Cài đặt › Dung lượng › MV đã lưu.'
                    : 'All saved videos: Settings › Storage › Saved music videos.'}
                </Text>
              </ScrollView>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
};

/** − / + steps for the video's timing; the value in the middle resets it when tapped */
const TimingRow: React.FC<{
  label: string;
  value: number;
  onChange: (ms: number) => void;
  vi: boolean;
  accent: string;
  onAccent: string;
}> = ({ label, value, onChange, vi, accent, onAccent }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const sec = value / 1000;
  const text =
    value === 0
      ? vi
        ? 'Khớp nhạc'
        : 'In step'
      : `${sec > 0 ? '+' : '−'}${Math.abs(sec).toFixed(2).replace(/0$/, '')} s · ${
          sec > 0 ? (vi ? 'sớm hơn' : 'earlier') : vi ? 'trễ hơn' : 'later'
        }`;
  const step = (d: number, t: string, a11y: string) => (
    <Tap
      onPress={() => onChange(value + d)}
      style={[s.stepBtn, { backgroundColor: c.field }]}
      accessibilityRole="button"
      accessibilityLabel={a11y}
    >
      <Text style={[s.stepText, { color: c.text }]}>{t}</Text>
    </Tap>
  );
  return (
    <View style={s.timingRow}>
      <Text style={s.timingLabel}>{label}</Text>
      {step(-500, '«', vi ? 'Trễ 0,5 giây' : 'Later by 0.5 s')}
      {step(-50, vi ? 'Trễ' : 'Later', vi ? 'Trễ 0,05 giây' : 'Later by 0.05 s')}
      <Tap
        onPress={() => value !== 0 && onChange(0)}
        style={[s.timingValue, value !== 0 && { backgroundColor: accent }]}
        accessibilityRole="button"
        accessibilityLabel={(vi ? 'Đặt lại, hiện tại ' : 'Reset, now ') + text}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[s.timingValueText, { color: value !== 0 ? onAccent : c.text2 }]}
        >
          {text}
        </Text>
      </Tap>
      {step(50, vi ? 'Sớm' : 'Earlier', vi ? 'Sớm 0,05 giây' : 'Earlier by 0.05 s')}
      {step(500, '»', vi ? 'Sớm 0,5 giây' : 'Earlier by 0.5 s')}
    </View>
  );
};

const makeStyles = (c: UiColors) => ({
  timingRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    marginTop: 8,
  },
  timingLabel: { color: c.text2, fontSize: 12.5, fontWeight: '700' as const, width: 58 },
  stepBtn: {
    minWidth: 34,
    height: 34,
    paddingHorizontal: 8,
    borderRadius: 10,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  stepText: { fontSize: 13, fontWeight: '800' as const },
  timingValue: {
    flex: 1,
    height: 34,
    borderRadius: 10,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: c.border,
  },
  timingValueText: { fontSize: 12.5, fontWeight: '800' as const },
  root: { flex: 1 },
  scrim: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: c.scrim,
  },
  wrap: { flex: 1, justifyContent: 'flex-end' as const },
  scroll: { flexGrow: 0 },
  sheetTall: { height: '86%' as const },
  pickerFull:{height:'100%' as const,maxHeight:'100%' as const,borderTopLeftRadius:0,borderTopRightRadius:0},
  pickRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    marginTop: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: c.card,
  },
  sheet: {
    maxHeight: '92%' as const,
    backgroundColor: c.sheet,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 8,
    borderWidth: c.scheme === 'light' ? 0 : 1,
    borderColor: c.border,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.borderStrong,
    alignSelf: 'center' as const,
    marginBottom: 12,
  },
  head: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12 },
  headIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  title: { color: c.text, fontSize: 17, fontWeight: '800' as const },
  sub: { color: c.text2, fontSize: 13, marginTop: 2 },
  doneButton:{minWidth:44,minHeight:44,alignItems:'center' as const,justifyContent:'center' as const},
  done: { fontSize: 16, fontWeight: '700' as const },
  statusRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginTop: 12,
  },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { color: c.text2, fontSize: 12.5, flex: 1 },
  label: { color: c.text, fontSize: 13.5, fontWeight: '700' as const, marginTop: 16 },
  segments: {
    flexDirection: 'row' as const,
    gap: 4,
    padding: 3,
    borderRadius: 13,
    backgroundColor: c.field,
    marginTop: 8,
  },
  segment: {
    flex: 1,
    height: 34,
    borderRadius: 10,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  segText: { fontSize: 13.5, fontWeight: '700' as const },
  hint: { color: c.text3, fontSize: 12, marginTop: 6, lineHeight: 16 },
  card: {
    backgroundColor: c.card,
    borderRadius: 16,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: c.border,
    marginTop: 14,
  },
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    paddingVertical: 11,
  },
  divider: { borderTopWidth: 1, borderTopColor: c.border },
  icon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  rowTitle: { color: c.text, fontSize: 14.5, fontWeight: '700' as const },
  rowDesc: { color: c.text2, fontSize: 12, marginTop: 2, lineHeight: 16 },
  smallBtn: {
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 16,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  smallBtnText: { fontSize: 13.5, fontWeight: '800' as const },
  foot: { color: c.text3, fontSize: 12, textAlign: 'center' as const, marginTop: 12 },
});
