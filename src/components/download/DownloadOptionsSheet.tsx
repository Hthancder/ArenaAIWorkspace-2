import {canDownloadPairRecording} from '../../services/download/pairDownload';
import {searchSourceAccess} from '../../services/discovery/searchBroker';
// "Tải để nghe offline": what comes along with the audio — the lyrics and / or the music
// video, each on its own. Shown when a download starts (song menu, Download all, Select ›
// Download) while Settings › Playback › "Hỏi mỗi lần tải" is on; the ticks start from the last
// choice. "Không hỏi lại" downloads straight away with that choice from then on.

import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Modal, Platform, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import {hasLyricsSource} from '../../services/lyrics/lyricsSources';
import {deviceArtwork} from '../../services/audio/devicePlayback';
import {downloadOffer, downloadOfferLabel} from '../../services/download/downloadOffer';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { Track } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { Tap } from '../ui/Tap';
import { ANY_ORIENTATION } from '../../services/ui/orientations';
import {videoEstimate} from './transferLabel';
import { ToastHere } from '../overlay/ToastPill';

// ---------- open / close ----------

type DownloadChoice = {tracks:Track[];alwaysConfirm?:boolean;returnFocus?:()=>void;forPair?:boolean};
let target: DownloadChoice | null = null;
let closing:DownloadChoice|null=null;
const subs = new Set<() => void>();
export function openDownloadOptions(t: DownloadChoice | null) {
  closing=t?null:target;
  target = t;
  subs.forEach((f) => f());
}
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
};
export const useDownloadOptionsTarget = () =>
  useSyncExternalStore(
    subscribe,
    () => target,
    () => target
  );

/**
 * Start downloading songs: asks what to bring along (if the user wants to be asked), else
 * downloads at once with the saved choice. Songs already downloaded / on the device / live are
 * skipped. Returns how many will download.
 */
export function useDownloadRequest() {
  const { prefs, downloads, downloadingIds, downloadTrack, showToast, isOnline } = useHolySic();
  const vi = prefs.language === 'vi';
  return useCallback(
    (tracks: Track[], options?:{confirm?:boolean;returnFocus?:()=>void;forPair?:boolean}): number => {
      const offer=downloadOffer(tracks,downloads,downloadingIds,tracks.length);
      const todo=offer.tracks;
      if(!todo.length){showToast(downloadOfferLabel(offer,vi));return 0;}
      if(!isOnline){showToast(vi?'Kết nối mạng để tải nhạc.':'Connect before downloading.');return 0;}
      if (options?.confirm || prefs.downloadAsk !== false) openDownloadOptions({tracks:todo,alwaysConfirm:options?.confirm,returnFocus:options?.returnFocus,forPair:options?.forPair});
      else {
        todo.forEach((t) => downloadTrack(t));
      }
      return todo.length;
    },
    [downloads, downloadingIds, prefs.downloadAsk, downloadTrack, showToast, vi,isOnline]
  );
}

// ---------- the sheet ----------

export const DownloadOptionsSheet: React.FC = () => {
  const tg = useDownloadOptionsTarget();
  const [last,setLast]=useState(tg);
  const {ambient}=useHolySic();
  const cancelRef=useRef<View>(null);
  const onShow=()=>{
    if(Platform.OS==='web'&&tg?.alwaysConfirm)requestAnimationFrame(()=>{
      if(target===tg)cancelRef.current?.focus();
    });
  };
  const onDismiss=()=>{
    const entry=closing;
    closing=null;
    if(Platform.OS==='web'&&entry?.returnFocus)requestAnimationFrame(()=>{
      if(!target)entry.returnFocus?.();
    });
  };
  useEffect(() => {
    if (tg) setLast(tg);
  }, [tg]);
  const shown = tg || last;
  if (!shown) return null;
  // The web modal's keyboard owner is installed at onShow. Don't leave
  // a visible confirm button while Escape still belongs to the player.
  return (
    <Modal
      supportedOrientations={ANY_ORIENTATION}
      visible={!!tg}
      transparent
      animationType={Platform.OS==='web'||ambient.reduceMotion||ambient.lowPower?'none':'slide'}
      onShow={onShow} onDismiss={onDismiss}
      onRequestClose={() => openDownloadOptions(null)}
    >
      <Body tracks={shown.tracks} alwaysConfirm={shown.alwaysConfirm} forPair={shown.forPair} cancelRef={cancelRef} key={shown.tracks.map((t) => t.id).join(',')} />
      <ToastHere visible={!!tg} />
    </Modal>
  );
};

const Body:React.FC<DownloadChoice&{cancelRef:React.RefObject<View|null>}>=({tracks,alwaysConfirm,cancelRef,forPair})=> {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { prefs, updatePrefs, palette, haptic, downloadTrack, downloads,downloadingIds,showToast,isOnline } = useHolySic();
  const vi = prefs.language === 'vi';
  const [lyrics, setLyrics] = useState(!forPair&&prefs.downloadLyrics!==false);
  const [mv, setMv] = useState(!forPair&&!!prefs.downloadMv);
  const [remember, setRemember] = useState(false);
  const one = tracks.length === 1 ? tracks[0] : null;
  const q = prefs.mvSaveQuality || prefs.videoQuality || 720;
  // rough H.264 sizes for a 4-minute music video (video only)
  const perMv = videoEstimate(q);

  const close = () => openDownloadOptions(null);
  const start = () => {
    if(!isOnline){showToast(vi?'Kết nối mạng để tải nhạc.':'Connect before downloading.');return;}
    // Don't launch or claim transfers that became ineligible while options were open.
    const access=searchSourceAccess(prefs.enabledModules,Platform.OS);
    const requested=forPair?tracks.filter(t=>canDownloadPairRecording(t,access)):tracks;
    if(!requested.length){
      showToast(vi?'Không còn nguồn tải đã xác minh cho bản thu này.':'No verified download source remains for this recording.');
      return;
    }
    const offer=downloadOffer(requested,downloads,downloadingIds,requested.length);
    if(!offer.remaining){showToast(downloadOfferLabel(offer,vi));close();return;}
    haptic('medium');
    if(!forPair)updatePrefs({
      downloadLyrics: lyrics,
      downloadMv: mv,
      ...(!alwaysConfirm && remember ? { downloadAsk: false } : {}),
    });
    offer.tracks.forEach((t) => downloadTrack(t, { lyrics, mv }));
    close();
  };

  const sw = (value: boolean, onChange: (v: boolean) => void, label: string) => (
    <Switch
      value={value}
      onValueChange={(v) => {
        haptic('selection');
        onChange(v);
      }}
      trackColor={{ false: c.field, true: palette.accent }}
      accessibilityLabel={label}
    />
  );

  return (
    <View style={s.root}>
      <Pressable style={s.scrim} onPress={close} accessible={false} focusable={false}/>
      <View style={s.wrap} pointerEvents="box-none">
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          <View style={s.handle} />
          <ScrollView style={{flexShrink:1}} contentContainerStyle={{paddingBottom:8}}>
          <View style={s.head}>
            {one ? (
              <ArtworkImage
                source={{ uri: alwaysConfirm ? deviceArtwork(one) : one.artworkUrl }}
                trackId={one.id} recording={one}
                style={s.art}
              />
            ) : (
              <View style={[s.art, s.artMany, { backgroundColor: palette.accent + '26' }]}>
                <Ionicons name="albums" size={24} color={palette.accent} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={s.title}>{vi ? 'Tải để nghe offline' : 'Download for offline'}</Text>
              <Text style={s.sub} numberOfLines={1}>
                {one
                  ? `${one.title} · ${one.artist}`
                  : vi
                    ? `${tracks.length} bài hát`
                    : `${tracks.length} songs`}
              </Text>
            </View>
          </View>

          {forPair&&<Text testID="offline-download-pair-scope" style={s.rowDesc}>
            {vi?'Tải để ghép cặp. Lời và MV chỉ đi kèm nếu bạn bật ở đây; không đổi cài đặt tải mặc định.':
              'Download for this pair. Add lyrics or video here if wanted; your defaults stay unchanged.'}
          </Text>}
          <View style={s.card}>
            <View style={s.row}>
              <View style={[s.icon, { backgroundColor: '#34D39926' }]}>
                <Ionicons name="musical-note" size={16} color="#34D399" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>{vi ? 'Bài hát' : 'Song'}</Text>
                <Text style={s.rowDesc}>
                  {vi ? 'Chất lượng tốt nhất · lưu bìa và thông tin nếu có' : 'Best quality · saves artwork and details when available'}
                </Text>
              </View>
              <Ionicons name="checkmark-circle" size={22} color={c.text3} />
            </View>
            <View style={[s.row, s.divider]}>
              <View style={[s.icon, { backgroundColor: '#60A5FA26' }]}>
                <Ionicons name="chatbox-ellipses" size={16} color="#60A5FA" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>{vi ? 'Kèm lời bài hát' : 'With lyrics'}</Text>
                <Text style={s.rowDesc}>
                  {!hasLyricsSource(prefs.lyricsSources)
                    ? vi?'Chưa bật nguồn trong Cài đặt › Lời bài hát':'Enable a source in Settings › Lyrics'
                    : vi
                    ? 'Ưu tiên lời khớp thời gian nếu có'
                    : 'Saves timed lyrics when available'}
                </Text>
              </View>
              {sw(lyrics, setLyrics, vi ? 'Kèm lời bài hát' : 'With lyrics')}
            </View>
            <View style={[s.row, s.divider]}>
              <View style={[s.icon, { backgroundColor: '#FB718526' }]}>
                <Ionicons name="film" size={16} color="#FB7185" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>{vi ? 'Kèm MV' : 'With music video'}</Text>
                <Text style={s.rowDesc}>
                  {vi
                    ? `≈ ${perMv} mỗi bài (4 phút, tối đa ${q}p)`
                    : `≈ ${perMv} per song (4 min, up to ${q}p)`}
                  {prefs.videoWifiOnly?' · Wi-Fi':''}
                  {!prefs.musicVideo
                    ? vi
                      ? ' · cần bật Video âm nhạc để xem'
                      : ' · needs Music video on to watch'
                    : ''}
                  {Platform.OS === 'web'
                    ? vi
                      ? ' · web: tuỳ nguồn video'
                      : ' · web: depends on the video host'
                    : ''}
                </Text>
              </View>
              {sw(mv, setMv, vi ? 'Kèm MV' : 'With music video')}
            </View>
          </View>

          {!alwaysConfirm && <Tap
            feedback="opacity"
            onPress={() => {
              haptic('selection');
              setRemember((v) => !v);
            }}
            style={s.remember}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: remember }}
          >
            <Ionicons
              name={remember ? 'checkbox' : 'square-outline'}
              size={20}
              color={remember ? palette.accent : c.text3}
            />
            <View style={{ flex: 1 }}>
              <Text style={s.rememberText}>
                {vi ? 'Dùng lựa chọn này, không hỏi lại' : 'Use this choice, don’t ask again'}
              </Text>
              <Text style={s.rowDesc}>
                {vi
                  ? 'Đổi lại trong Cài đặt › Phát nhạc & chất lượng › Tải về'
                  : 'Change it in Settings › Playback & Quality › Downloads'}
              </Text>
            </View>
          </Tap>}

          <Text style={[s.rowDesc,{marginVertical:6}]}>
            {vi?'Theo dõi từng phần trong Thư viện › Đã tải. Cứ chuyển bài, nhưng hãy giữ ứng dụng mở.':
              'Track each part in Library › Downloads. Switch songs freely; keep the app open.'}
          </Text>
          </ScrollView>
          <View style={s.btns}>
            <Tap ref={cancelRef} testID="offline-download-cancel" onPress={close} style={s.cancel} accessibilityRole="button">
              <Text style={s.cancelText}>{vi ? 'Huỷ' : 'Cancel'}</Text>
            </Tap>
            <Tap
              testID="offline-download-confirm"
              onPress={start}
              style={[s.go, { backgroundColor: palette.accent }]}
              accessibilityRole="button"
              accessibilityLabel={tracks.length>1?(vi?`Tải ${tracks.length} bài`:`Download ${tracks.length}`):vi?'Tải xuống':'Download'}
            >
              <Ionicons name="arrow-down-circle" size={18} color={palette.onAccent} accessible={false} />
              <Text style={[s.goText, { color: palette.onAccent }]}>
                {tracks.length > 1
                  ? vi
                    ? `Tải ${tracks.length} bài`
                    : `Download ${tracks.length}`
                  : vi
                    ? 'Tải xuống'
                    : 'Download'}
              </Text>
            </Tap>
          </View>
        </View>
      </View>
    </View>
  );
};

const makeStyles = (c: UiColors) => ({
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
  sheet: {
    maxHeight:'96%' as const,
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
  head: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, marginBottom: 14 },
  art: { width: 52, height: 52, borderRadius: 12 },
  artMany: { alignItems: 'center' as const, justifyContent: 'center' as const },
  title: { color: c.text, fontSize: 17, fontWeight: '800' as const },
  sub: { color: c.text2, fontSize: 13, marginTop: 2 },
  card: {
    backgroundColor: c.card,
    borderRadius: 16,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: c.border,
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
  remember: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 4,
  },
  rememberText: { color: c.text, fontSize: 14, fontWeight: '600' as const },
  btns: { flexDirection: 'row' as const, gap: 10, marginTop: 4 },
  cancel: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: c.field,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  cancelText: { color: c.text, fontSize: 15, fontWeight: '700' as const },
  go: {
    flex: 2,
    minHeight: 48,
    borderRadius: 14,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 8,
  },
  goText: { textAlign:'center' as const, flexShrink:1, fontSize: 15, fontWeight: '800' as const },
});
