// The music video's own options, from the player: quality, auto-play, and "save for offline".
// Opened from the quality badge on the video, a long-press on the camera button, or the
// player's ⋯ menu › "Video âm nhạc…". Quality and auto-play are the same settings as
// Settings › Music video (changed here, they apply everywhere). Its first row, "Wrong video?",
// opens the chooser page (MvPicker): another video, a search or a link, or none at all.

import type {VideoTimingEdit} from '../../services/video/mvFit';
import {matchTitle} from '../../services/video/mvDiscovery';
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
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
import { MvCache, useMvCache, useMvTransfer, idleVideoLabel } from '../../services/video/mvCache';
import { OfflineQueue, inFlight, ownsCopy, retryable } from '../../services/download/offlinePlan';
import { matchingDownload } from '../../services/download/downloadRecord';
import { transferLabel } from '../download/transferLabel';
import { useOfflineTask } from '../download/useOfflinePlan';
import { privateDeviceTrack } from '../../services/audio/devicePlayback';
import { confirmAsk } from '../library/confirmAsk';
import { isVideoSong, mvChoiceOf, peekMusicVideo } from '../../services/video/videoService';
import { useVideoState } from '../../services/video/videoStore';
import { MvPicker } from './MvPicker';
import { ToastStore } from '../../services/ui/toastStore';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { Track } from '../../types/music';
import { Tap } from '../ui/Tap';
import {useCheckedKeys} from '../ui/useCheckedKeys';
import { ANY_ORIENTATION } from '../../services/ui/orientations';
import { ToastHere } from '../overlay/ToastPill';

let target: Track | null = null;
let startPage: 'main' | 'pick' = 'main';
let opens = 0; // each opening starts fresh (on the page it was asked for)
const subs = new Set<() => void>();
let returnFocus: (()=>void)|undefined;
let ownerValid: (()=>boolean)|undefined;
let returning: {issue:number;focus:()=>void}|undefined;
/** `page: 'pick'` opens straight on "choose another video" */
export function openMvOptions(t: Track | null, page: 'main' | 'pick' = 'main', restore?:()=>void, guard?:()=>boolean) {
  const onCloseFocus=target&&!t?returnFocus:undefined;
  target = t;
  returnFocus=t?restore:undefined;
  ownerValid=t?guard:undefined;
  if (t) {
    startPage = page;
    opens++;
    returning=undefined;
  }else if(onCloseFocus)returning={issue:opens,focus:onCloseFocus};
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
  const doneButton=useRef<View>(null);
  const {ambient,currentTrack}=useHolySic();
  useEffect(()=>{if(tg&&ownerValid&&!ownerValid())openMvOptions(null);},[tg,currentTrack]);
  const onShown=()=>{
    if(Platform.OS!=='web'||!returnFocus)return;
    const issue=opens;
    let frames=12;
    const focusWhenTop=()=>{
      if(!target||issue!==opens)return;
      const node=doneButton.current as unknown as HTMLElement|null;
      // The underlying Player still owns the web focus trap until this
      // dialog has been promoted. A focus before then lands on the scrim.
      if(node?.isConnected&&node.closest('[role="dialog"]')?.getAttribute('aria-modal')==='true'){
        node.focus({preventScroll:true});
        if(document.activeElement===node)return;
      }
      if(--frames>0)requestAnimationFrame(focusWhenTop);
    };
    requestAnimationFrame(focusWhenTop);
  };
  const onDismissed=()=>{
    const next=returning;
    returning=undefined;
    if(!next)return;
    requestAnimationFrame(()=>{if(!target&&next.issue===opens)next.focus()});
  };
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
      onShow={onShown} onDismiss={onDismissed}
    >
      <Body key={`${shown.id}:${opens}`} track={shown} back={back} doneButton={doneButton} />
      <ToastHere visible={!!tg} />
    </Modal>
  );
};

const Body: React.FC<{track:Track;back:React.RefObject<(()=>boolean)|null>;doneButton:React.RefObject<View|null>}> =
({track,back,doneButton}) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const checkedKeys=useCheckedKeys();
  const insets = useSafeAreaInsets();
  const {height,width,fontScale}=useWindowDimensions();
  const { prefs, updatePrefs, palette, haptic, isOnline, downloads, ambient,changeVideoTiming } = useHolySic();
  const vi = prefs.language === 'vi';
  useMvCache();
  const inventory=MvCache.savedChoices(track.id);
  const savedAlternates=inventory.length>0;
  const video = useVideoState();
  const isThis = video.trackId === track.id;
  const pick = mvChoiceOf(track);
  // A person's selected or running video beats the order of the disk index.
  // If nothing is selected and there are alternatives, never pick a delete target.
  const selectedVideo=pick?pick.id:(isThis?video.videoId:null)??peekMusicVideo(track);
  const quality = prefs.videoQuality || 720;
  const saveQuality=prefs.mvSaveQuality||quality;
  const autoPlay = prefs.videoAutoPlay !== false;
  const saved=selectedVideo?MvCache.byVideo(selectedVideo):
    !pick&&inventory.length===1?inventory[0]:undefined;
  const chooseSavedFirst=!selectedVideo&&!saved&&savedAlternates;
  const savedTitle=saved&&(saved.videoTitle||((pick?.id===saved.videoId&&pick.title)||''));
  const savedIdentity=savedTitle||(saved&&(vi?'Bản lưu '+saved.height+'p':'Saved '+saved.height+'p copy'));
  const task=useOfflineTask(track.id);
  const transfer=useMvTransfer(track.id);
  const copy=matchingDownload(track,downloads);
  const hasAudio=!!copy||privateDeviceTrack(track);
  const stage=task?.parts.mv;
  const resumePlan=!!task&&ownsCopy(task,copy)&&(retryable(stage)||stage==='waiting');
  const changeCap=resumePlan&&stage==='quality'&&task?.quality!==saveQuality;
  const retryCap=stage==='picked'||changeCap?saveQuality:undefined;
  const saving=inFlight(stage)||MvCache.isSaving(track.id);
  const savingText=stage==='queued'?(vi?'Chờ lượt':'Queued'):stage==='stopping'?(vi?'Đang dừng…':'Stopping…'):
    transfer&&MvCache.isSaving(track.id)?transferLabel(transfer,vi):vi?'Đang tìm nguồn…':'Finding source…';
  const saveNotice=stage==='paused'?(vi?'Tải dở. Tiếp tục từ đầu phần MV ở '+task?.quality+'p.':'Unfinished. Resume restarts the video at '+task?.quality+'p.'):
    stage==='offline'?(vi?'Mất mạng. Kết nối lại rồi lưu lại MV.':'Disconnected. Reconnect to retry.'):
    stage==='wifi'?(vi?'Chưa xác nhận được Wi-Fi. Kiểm tra mạng hoặc Cài đặt MV.':'Wi-Fi not confirmed. Check your connection or video settings.'):
    stage==='cancelled'?(vi?'Đã dừng. Chưa lưu MV.':'Stopped. Video not saved.'):
    stage==='quality'?(vi?'Không có bản ≤'+task?.quality+'p.':'No copy up to '+task?.quality+'p.'):
    stage==='none'?(vi?'Chọn MV trước khi lưu.':'Choose a video first.'):
    stage==='hls'?(vi?'Nguồn này chỉ phát trực tuyến. Chọn MV khác.':'Streaming only. Choose another video.'):
    stage==='failed'?(vi?'Chưa lưu được MV. Nhạc vẫn còn nguyên.':'Video not saved. Audio unchanged.'):'';
  const attention=!saved&&!saving&&!!saveNotice&&stage!=='cancelled';
  const issue = opens;
  const close = () => { if(opens===issue) openMvOptions(null) };
  const canPick = !isVideoSong(track);
  const [page, setPage] = useState<'main' | 'pick'>(canPick ? startPage : 'main');
  const [timingOpen,setTimingOpen]=useState(false);
  const optionsScroll=useRef<ScrollView>(null), timingTop=useRef(0);
  useLayoutEffect(()=>{
    if(!timingOpen||page!=='main')return;
    // The controls were often below the fold when this disclosure opened.
    // Bring the related group into view without a new modal or a focus jump.
    const frame=requestAnimationFrame(()=>optionsScroll.current?.scrollTo({
      y:Math.max(0,timingTop.current-6),animated:!ambient.reduceMotion&&!ambient.lowPower,
    }));
    return ()=>cancelAnimationFrame(frame);
  },[timingOpen,page,ambient.reduceMotion,ambient.lowPower]);
  const pickTrigger=useRef<View>(null),timingTrigger=useRef<View>(null),returnToPick=useRef(false);
  const backToOptions=useCallback(()=>{
    if(opens!==issue)return false;
    if(page==='main'&&timingOpen){
      setTimingOpen(false);
      if(Platform.OS==='web')requestAnimationFrame(()=>timingTrigger.current?.focus());
      return true;
    }
    if(page!=='pick')return false;
    returnToPick.current=true;
    setPage('main');
    return true;
  },[page,issue,timingOpen]);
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
  const compactMain=page==='main'&&height<445;
  const wideMain=compactMain&&width-insets.left-insets.right>=500&&fontScale<=1.2;
  const compactPicker=page==='pick'&&height<440;
  // A short local list should reveal the player behind it instead of
  // borrowing the tall, streaming search layout. Long lists still scroll.
  const fittedPicker=page==='pick'&&!isOnline&&!compactPicker;
  const songMs = prefs.mvOffsets?.[track.id] ?? 0;
  const allMs = prefs.mvOffsetAll ?? 0;
  const timingSummary=[
    songMs?(vi?'Bài này ':'This song ')+formatShift(songMs,vi):'',
    allMs?(vi?'Mọi MV ':'Every video ')+formatShift(allMs,vi):'',
  ].filter(Boolean).join(' · ')||(vi?'Chưa bù độ lệch':'No offset');
  const liveOwner=()=>opens===issue&&!!target&&(ownerValid?.()??true);
  const setSong=(edit:VideoTimingEdit)=>{
    if(!liveOwner())return;
    haptic('selection');
    changeVideoTiming(track.id,edit,liveOwner);
  };
  const setAll=(edit:VideoTimingEdit)=>{
    if(!liveOwner())return;
    haptic('selection');
    changeVideoTiming(null,edit,liveOwner);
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
    if(!isOnline){
      ToastStore.show(vi?'Chưa lưu được MV. Hãy kết nối mạng.':'Could not save the video. Reconnect to retry.');return;
    }
    if(resumePlan){
      if(!OfflineQueue.retry(track.id,retryCap,false,'mv'))
        ToastStore.show(vi?'Tiếp tục phần nhạc trước trong Lượt tải.':'Resume audio first in Transfers.');
      return;
    }
    if(!OfflineQueue.add(track,['mv'],saveQuality,copy,true))
      ToastStore.show(vi?'Bài này đang có trong hàng tải.':'This track is already in the queue.');
  };
  const remove = () => {
    if (!saved || !liveOwner()) return;
    haptic('medium');
    const erase=async()=>{
      if(!liveOwner()||MvCache.byVideo(saved.videoId)!==saved)return;
      await MvCache.remove([saved.videoId]);
      if(MvCache.byVideo(saved.videoId)){
        ToastStore.show(vi?'Chưa xoá được MV. Thử lại sau.':'Could not remove the video. Try again later.');
        return;
      }
      OfflineQueue.forgetPart(track.id,'mv');
      ToastStore.show(vi?'Đã xoá MV đã lưu':'Removed the saved video');
    };
    const shared=!!saved.linkedTracks?.length||saved.trackId!==track.id;
    confirmAsk(vi?'Xóa “'+savedIdentity+'”?':'Delete “'+savedIdentity+'”?',
        shared?(vi?'Các bài dùng chung mất bản MV này. Nhạc vẫn còn.':'Songs using this video lose this copy. Audio stays.'):
          (vi?'Chỉ xóa bản MV này. Các MV khác và phần nhạc vẫn còn.':'Only this video copy is removed. Other videos and the audio stay.'),
      vi?'Xoá MV':'Delete video',vi?'Huỷ':'Cancel',()=>void erase());
  };

  return (
    <View style={s.root}>
      <Pressable style={s.scrim} onPress={close} accessible={false} focusable={false} />
      <KeyboardAvoidingView
        style={s.wrap}
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View testID={page==='pick'?'mv-picker-sheet':'mv-options-panel'}
          style={[
            s.sheet,
            compactMain&&s.shortSheet,
            { paddingBottom:Math.max(insets.bottom,14),paddingLeft:Math.max(16,insets.left+8),paddingRight:Math.max(16,insets.right+8) },
            page === 'pick' && !fittedPicker && s.sheetTall,
            fittedPicker&&s.pickerFitted,
            compactPicker&&[s.pickerFull,{
              paddingTop:Math.max(6,insets.top+4),
              paddingLeft:Math.max(18,insets.left+8),
              paddingRight:Math.max(18,insets.right+8),
            }],
          ]}
        >
          {!compactPicker&&!compactMain&&<View style={s.handle} />}
          {page === 'pick' ? (
            <MvPicker track={track} fitContents={fittedPicker}
              isCurrent={()=>!!target&&opens===issue&&(ownerValid?.()??true)}
              onBack={backToOptions} onClose={close} />
          ) : (
            <>
              <View style={s.head}>
                <View style={[s.headIcon, { backgroundColor: palette.accent + '26' }]}>
                  <Ionicons name="videocam" size={20} color={palette.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text accessibilityRole="header" style={s.title}>{vi ? 'Video âm nhạc' : 'Music video'}</Text>
                  <Text style={s.sub} numberOfLines={compactMain?1:2}>
                    {track.title} · {track.artist}
                  </Text>
                </View>
                <Tap ref={doneButton} feedback="opacity" style={s.doneButton} onPress={close} accessibilityRole="button">
                  <Text style={[s.done, { color: palette.accent }]}>{vi ? 'Xong' : 'Done'}</Text>
                </Tap>
              </View>
              <ScrollView
                ref={optionsScroll} testID="mv-options-scroll"
                style={s.scroll}
                bounces={false}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <View style={[s.mediaIntro,wideMain&&s.mediaIntroWide]}>
                <View style={wideMain&&s.mediaLead}>
                {canPick && (
                  <Tap
                    ref={pickTrigger} testID="mv-open-picker"
                    feedback="opacity"
                    onPress={() => {
                      haptic('selection');
                      setPage('pick');
                    }}
                    style={[s.pickRow,compactMain&&s.shortPick, { borderColor: palette.accent + '55' }]}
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
                        {savedAlternates?(vi?'Chọn MV · '+inventory.length+' bản đã tải':'Choose a video · '+inventory.length+' downloads'):
                          isThis && video.status==='ready' ? (vi ? 'Chọn MV khác' : 'Pick another video') : (vi ? 'Chọn MV' : 'Choose a video')}
                      </Text>
                      <Text style={s.rowDesc} numberOfLines={2}>
                        {savedAlternates?(vi?(isOnline?'Dùng bản trên máy hoặc tìm MV khác.':'Chọn bản có trên máy khi ngoại tuyến.'):
                            (isOnline?'Use a local copy or search for another video.':'Pick a copy on this device while offline.')):
                         pick ? pick.id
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
                  <View style={[s.statusRow,compactMain&&s.shortStatus]} accessibilityLiveRegion="polite">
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

                </View>
                <View style={[s.card,wideMain&&s.mediaCache]} testID={saved?'mv-saved-current':'mv-save-current'}>
                  <View style={s.row}>
                    <View style={[s.icon, { backgroundColor: attention?'#FBBF2426':'#A3E63526' }]}>
                      <Ionicons name={attention?'alert-circle':'arrow-down-circle'} size={17} color={attention?'#FBBF24':'#A3E635'} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowTitle}>
                        {saved
                          ? vi
                            ? 'Đã lưu để xem offline'
                            : 'Saved for offline'
                          : saving ? (vi?'Đang lưu MV':'Saving video')+' · '+(task?.quality||saveQuality)+'p'
                          : chooseSavedFirst?(vi?'MV trên máy':'Videos on device')
                          : vi
                            ? 'Lưu để xem offline'
                            : 'Save for offline'}
                      </Text>
                      {!!savedTitle&&<Text style={s.rowDesc} numberOfLines={2}>{savedTitle}</Text>}
                      <Text style={s.rowDesc}>
                        {saved
                          ? `${saved.label.split(' · ')[0] || `${saved.height}p`} · ${fmtMB(saved.bytes)}${
                              pick?.preferSaved&&pick.id===saved.videoId
                                ? (vi?' · giữ bản tải khi có mạng':' · keep using this download when connected')
                                : saved.height < quality
                                ? vi
                                  ? ' · thấp hơn mức đang chọn: khi có mạng sẽ phát trực tuyến'
                                  : ' · below the chosen quality: streams when online'
                                : ''
                            }`
                          : saving
                            ? <Text testID="mv-save-progress">{savingText}</Text>
                            : chooseSavedFirst?(vi?'Chọn bản đã tải để phát hoặc quản lý.':'Choose a downloaded copy to play or manage it.')
                            : saveNotice ? saveNotice+(resumePlan&&stage&&['offline','wifi','failed'].includes(stage)?' · '+task?.quality+'p':'')
                            : vi
                              ? `Lưu tối đa ${saveQuality}p để xem khi mất mạng`
                              : `Save up to ${saveQuality}p for offline playback`}
                        {Platform.OS === 'web' && !saved && !saving && !saveNotice && !chooseSavedFirst
                          ? vi
                            ? ' · trên web chỉ lưu được khi nguồn video cho phép'
                            : ' · on the web only when the video host allows it'
                          : ''}
                      </Text>
                      {saving&&transfer?.phase==='loading'&&transfer.total>0&&
                        <View style={{height:3,marginTop:6,borderRadius:2,overflow:'hidden',backgroundColor:c.borderStrong}}>
                          <View style={{height:3,backgroundColor:palette.accent,width:`${Math.min(100,100*transfer.received/transfer.total)}%`}}/>
                        </View>}
                      {!hasAudio&&<Text style={s.rowDesc}>{vi?'Tải cả bài hát để có tiếng khi ngoại tuyến.':
                        'Download the song too for offline audio.'}</Text>}
                    </View>
                    {saved ? (
                      <Tap testID="mv-delete-saved-current"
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
                      <Tap testID="mv-save-cancel" accessibilityRole="button"
                        accessibilityLabel={vi?'Dừng tải MV':'Stop saving video'}
                        disabled={stage==='committing'||stage==='stopping'||transfer?.phase==='saving'}
                        onPress={()=>OfflineQueue.stop(track.id,'mv')}
                        style={[s.smallBtn,{backgroundColor:c.field}]}>
                        <Ionicons name="stop-circle-outline" size={22} color={c.text}/>
                      </Tap>
                    ) : !chooseSavedFirst ? (
                      <Tap
                        testID="mv-save-button" onPress={save}
                        style={[s.smallBtn, { backgroundColor: palette.accent }]}
                        accessibilityRole="button"
                      >
                        <Text style={[s.smallBtnText, { color: palette.onAccent }]}>
                          {stage==='paused'?(vi?'Tiếp tục':'Resume'):changeCap?(vi?'Thử ':'Try ')+saveQuality+'p':
                            resumePlan&&stage!=='picked'?(vi?'Thử lại':'Retry'):(vi?'Lưu':'Save')}
                        </Text>
                      </Tap>
                    ) : null}
                  </View>
                </View>
                </View>
                <View style={s.card} onLayout={event=>{timingTop.current=event.nativeEvent.layout.y;}}>
                  <Tap ref={timingTrigger} testID="mv-timing-disclosure" style={s.timingDisclosure} accessibilityRole="button"
                    accessibilityLabel={vi?'Khớp MV với nhạc':'Video timing'} accessibilityHint={timingSummary}
                    aria-expanded={timingOpen} accessibilityState={{expanded:timingOpen}} onPress={()=>{haptic('selection');setTimingOpen(v=>!v);}}>
                    <View style={[s.icon,{backgroundColor:palette.accent+'22'}]}>
                      <Ionicons name="timer-outline" size={17} color={palette.accent}/>
                    </View>
                    <View style={{flex:1,minWidth:0}}>
                      <Text style={s.rowTitle}>{vi?'Khớp MV với nhạc':'Video timing'}</Text>
                      <Text style={s.rowDesc}>{timingSummary}</Text>
                    </View>
                    <Ionicons name={timingOpen?'chevron-up':'chevron-down'} size={16} color={c.text3}/>
                  </Tap>
                  {timingOpen&&<View testID="mv-timing-controls" style={s.timingGroup}>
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
                      ? 'Nếu hình đi trước tiếng, chọn mức trễ (−); hình đến sau thì chọn sớm (+).'
                      : 'If the picture leads the sound, choose later (−); if it lags, choose earlier (+).'}
                </Text>

                  </View>}
                </View>
                <Text accessibilityRole="header" style={s.label}>{vi ? 'Độ nét khi xem online'  : 'Streaming quality'}</Text>
                <View style={s.segments} accessibilityRole="radiogroup" {...checkedKeys}>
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
                        accessibilityLabel={q+'p'}
                        accessibilityState={{ checked: sel }}
                        aria-checked={sel}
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
                    ? 'Không đổi chất lượng của tệp đã tải.'
                    : 'Does not change saved files.'}
                </Text>

                <View style={s.card}>
                  <View style={s.row}>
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
                            ? 'Tự mở khi xem hoặc khi cần nền / tiếng MV'
                            : 'Opens when watching or using video sound or backdrop'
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

function formatShift(ms:number,vi:boolean) {
  const seconds=(Math.abs(ms)/1000).toFixed(2).replace(/\.?0+$/,'');
  return (ms<0?'−':ms>0?'+':'')+(vi?seconds.replace('.',','):seconds)+' s';
}

/** Keep the two scopes and their targets distinct, including at large text sizes. */
const TimingRow: React.FC<{
  label:string;value:number;onChange:(edit:VideoTimingEdit)=>void;vi:boolean;accent:string;onAccent:string;
}> = ({label,value,onChange,vi,accent,onAccent}) => {
  const c=useUi(),s=useThemedStyles(makeStyles);
  const current=formatShift(value,vi);
  const step=(d:number)=>{
    const labelStep=formatShift(d,vi);
    const direction=d>0?(vi?'Sớm':'Earlier'):(vi?'Trễ':'Later');
    return <Tap key={d} onPress={()=>onChange(d)} style={s.stepBtn}
      accessibilityRole="button" accessibilityLabel={label+' · '+direction+' '+formatShift(Math.abs(d),vi).replace(/^\+/,'')}>
      <Text style={s.stepText}>{labelStep}</Text>
    </Tap>;
  };
  return <View style={s.timingRow}>
    <View style={s.timingHead}>
      <Text style={s.timingLabel}>{label}</Text>
      <Tap onPress={()=>{if(value)onChange('reset');}} style={[s.timingValue,value!==0&&{backgroundColor:accent}]}
        accessibilityRole="button" accessibilityLabel={(vi?'Đặt lại: ':'Reset: ')+label+' · '+current}>
        <Text style={[s.timingValueText,{color:value!==0?onAccent:c.text2}]}>{current}</Text>
        <Ionicons name="reload" size={14} color={value!==0?onAccent:c.text3}/>
      </Tap>
    </View>
    <View style={s.steps}>{[-500,-50,50,500].map(step)}</View>
  </View>;
};

const makeStyles = (c: UiColors) => ({
  timingDisclosure:{minHeight:50,paddingVertical:7,flexDirection:'row' as const,alignItems:'center' as const,gap:10},
  timingGroup:{borderTopWidth:1,borderColor:c.border,marginTop:3,paddingTop:5,paddingBottom:9},
  timingRow:{marginBottom:7},
  timingHead:{flexDirection:'row' as const,alignItems:'center' as const,gap:10,marginBottom:5},
  timingLabel:{flex:1,minWidth:0,color:c.text2,fontSize:13,fontWeight:'700' as const},
  steps:{flexDirection:'row' as const,gap:5},
  stepBtn:{flex:1,minWidth:44,minHeight:44,paddingVertical:4,paddingHorizontal:2,
    backgroundColor:c.field,borderRadius:9,alignItems:'center' as const,justifyContent:'center' as const},
  stepText:{fontSize:13,fontWeight:'700' as const,color:c.text,textAlign:'center' as const},
  timingValue:{minHeight:44,minWidth:72,paddingHorizontal:8,paddingVertical:4,borderWidth:1,borderColor:c.border,
    borderRadius:9,flexDirection:'row' as const,alignItems:'center' as const,justifyContent:'center' as const,gap:5},
  timingValueText:{fontSize:13,fontWeight:'800' as const,flexShrink:1},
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
  scroll: { flexGrow: 0,minHeight:0,flexShrink:1 },
  sheetTall: { height: '86%' as const },
  pickerFitted:{width:'100%' as const,maxWidth:560,alignSelf:'center' as const},
  pickerFull:{height:'100%' as const,maxHeight:'100%' as const,borderTopLeftRadius:0,borderTopRightRadius:0},
  mediaIntro:{minWidth:0},
  mediaIntroWide:{flexDirection:'row' as const,gap:10,alignItems:'stretch' as const,marginTop:6},
  mediaLead:{flex:1.05,minWidth:0},
  mediaCache:{flex:1,minWidth:0,marginTop:0},
  shortPick:{marginTop:0,paddingHorizontal:8,paddingVertical:7,gap:8},
  shortStatus:{marginTop:5,paddingHorizontal:2},
  shortSheet:{paddingTop:6,maxHeight:'96%' as const,borderTopLeftRadius:19,borderTopRightRadius:19},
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
    minWidth:44,
    minHeight:44,
    paddingVertical:4,
    paddingHorizontal:2,
    borderRadius: 10,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  segText: { fontSize: 13.5, fontWeight: '700' as const, textAlign:'center' as const },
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
    minHeight: 44,
    minWidth: 44,
    borderRadius: 16,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  smallBtnText: { fontSize: 13.5, fontWeight: '800' as const },
  foot: { color: c.text3, fontSize: 12, textAlign: 'center' as const, marginTop: 12 },
});
