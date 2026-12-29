import {draftMenuChoice} from '../services/playback/queueDraftStore';
import {useNativeViewport} from './ui/NativeViewport';
import {recordingYear,recordingLength} from '../services/playback/recordingTime';
import { formatTimeSec } from './HolySicIcons';
import type {Track} from '../types/music';
import { readOfflineLyrics, useStoredLyrics, type OfflineLyricsState } from '../services/lyrics/lyricsStore';
import { matchingDownload } from '../services/download/downloadRecord';
import { confirmSongRemoval } from './menu/confirmSongRemoval';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {linkedMenuPlan,planForPickedSong} from '../services/ai-dj/scheduleLink';
import {scheduleCopy} from '../services/ai-dj/scheduledTrack';
import {MusicSchedulePanel,type SchedulePanelBack,type SchedulePanelView} from './screens/MusicSchedulePanel';
import {QueueMark} from './ui/QueueMark';
import { useAiDjEntries, withAiDjEntry, aiDjEntryTicket } from '../services/ai-dj/entryVisibility';
import { askAiDjAboutTrack } from '../services/ai-dj/itemPickerActions';
// iOS Action Sheet for Track Context Menu (Play Next, Queue, Add to Playlist, Offline, Artist/Album, Share, Save to Files, Radio, Block)

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { TrackPlaylistPicker } from './library/TrackPlaylistPicker';
import { ArtworkImage } from './ArtworkImage';
import { HOLYSIC_COLORS } from '../constants/theme';
import {recordLink} from '../services/library/deviceArtists';
import { useHolySic } from '../context/HolySicContext';
import { GlassSurface } from './GlassSurface';
import { isLocalTrack, LocalLibrary, localDirOf } from '../services/local/localLibrary';
import { openSongEditor } from './local/SongInfoEditor';
import { openLyricsEditor } from './player/LyricsEditor';
import { T as UI, themedSheet } from '../theme/ui';
import { Tap } from './ui/Tap';
import { useDownloadRequest } from './download/DownloadOptionsSheet';
import { openTagSheet, tagNames } from './tags/TagSheet';
import { TagStore, useTags } from '../services/library/tags';
import { MvCache, useMvCache } from '../services/video/mvCache';
import { ANY_ORIENTATION } from '../services/ui/orientations';
import { ToastHere } from './overlay/ToastPill';

/** set before opening the sheet to land straight on the playlist picker (native menu → "New…") */
export const sheetIntent: { pickPlaylist: 'new' | 'all' | false } = { pickPlaylist: false };

type ActionArea = 'discover' | 'manage';

export const TrackActionSheet: React.FC = () => {
  const djEntries = useAiDjEntries();
  const {
    actionTrack, ambient,
    setActionTrack,
    addToQueue,stageQueueDraft,
    isLiked,
    toggleLike,
    downloads,
    removeDownloads,
    openCollection, isOnline,
    setIsPlayerOpen,
    prefs,
    blockTrack,
    blockArtist,
    startInstantMix,
    shareTrack,
    exportDownload,
  } = useHolySic();

  const requestDownload = useDownloadRequest();
  const guest='guestMode' in prefs&&prefs.guestMode!==false;
  const viewport=useNativeViewport(!!actionTrack);
  const rootInsets=useSafeAreaInsets();
  const insets=viewport.frame??rootInsets;
  const [songPlan,setSongPlan]=useState(()=>linkedMenuPlan(actionTrack));
  const [scheduleView,setScheduleView]=useState<SchedulePanelView>('proposal');
  const scheduleBack=useRef<SchedulePanelBack>(null),scheduleLauncher=useRef<View>(null);
  const currentAction=useRef(actionTrack);currentAction.current=actionTrack;
  useEffect(()=>{setSongPlan(linkedMenuPlan(actionTrack))},[actionTrack]);
  useEffect(()=>{if(!djEntries||guest)setSongPlan(undefined)},[djEntries,guest]);
  useTags();
  useMvCache();
  const [pickingPlaylist, setPickingPlaylist] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [area, setArea] = useState<ActionArea>();
  const discoverRef = useRef<View>(null), manageRef = useRef<View>(null), blockRef = useRef<View>(null);
  const infoRef = useRef<View>(null);
  const [expanded, setExpanded] = useState(false);
  const actions = useRef<ScrollView>(null);
  const revealBlock = useRef(false);
  const screen=useWindowDimensions();
  const winH=(viewport.frame?.height??screen.height)-insets.top-insets.bottom;
  const low = winH < 470 || (winH<590&&screen.fontScale>1.3);
  const foldout = winH<420 && (viewport.frame?.width??screen.width)-insets.left-insets.right>=520;
  const still = prefs.motionFx === 'off' || ambient.reduceMotion || ambient.lowPower;
  const playlistLauncher = useRef<View>(null);
  const fromSong = useRef(false);
  const [focusName, setFocusName] = useState(false);

  // Keep the last track while the sheet fades out, so iOS can finish dismissing (onDismiss)
  const [lastTrack, setLastTrack] = useState(actionTrack);
  useEffect(() => {
    if (actionTrack) {
      setLastTrack(actionTrack);
      setBlockOpen(false);
      setArea(undefined);
      setExpanded(false);
      revealBlock.current = false;
    }
  }, [actionTrack]);

  // Actions that present something else (share sheet, Files, another screen) must wait until
  // this sheet is fully dismissed — iOS ignores a presentation while another one is animating.
  const pendingRef = useRef<(() => void) | null>(null);
  const runPending = () => {
    const fn = pendingRef.current;
    pendingRef.current = null;
    fn?.();
  };

  // the sheet rises from the bottom on a native spring while the dimmer fades (UIKit sheet)
  const rise = useRef(new Animated.Value(still ? 0 : 1)).current;
  const open = Boolean(actionTrack);
  // pull the sheet down to dismiss it (UISheetPresentationController): follows the finger,
  // flings away past a threshold or a fast flick, otherwise springs back into place
  const dragY = useRef(new Animated.Value(0)).current;
  const dragRef = useRef({ close: () => {}, enabled: true, still });
  const listTopRef = useRef(true);
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, g) =>
        dragRef.current.enabled && listTopRef.current && g.dy > 8 && g.dy > Math.abs(g.dx) * 1.4,
      onPanResponderMove: (_e, g) => dragY.setValue(g.dy > 0 ? g.dy : g.dy / 5),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 110 || g.vy > 0.9) {
          if (dragRef.current.still) return dragRef.current.close();
          Animated.timing(dragY, {
            toValue: 700,
            duration: 200,
            useNativeDriver: true,
          }).start(() => dragRef.current.close());
        } else {
          if (dragRef.current.still) return dragY.setValue(0);
          Animated.spring(dragY, {
            toValue: 0,
            useNativeDriver: true,
            speed: 18,
            bounciness: 4,
          }).start();
        }
      },
      onPanResponderTerminate: () => dragRef.current.still ? dragY.setValue(0) :
        Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start(),
    })
  ).current;
  useEffect(() => {
    if (!open) return;
    fromSong.current = false;
    setFocusName(sheetIntent.pickPlaylist === 'new');
    setPickingPlaylist(!!sheetIntent.pickPlaylist);
    sheetIntent.pickPlaylist = false;
    dragY.setValue(0);
    listTopRef.current = true;
  }, [open, dragY]);
  useEffect(() => {
    if (!open || still) return rise.setValue(0);
    rise.setValue(1);
    Animated.spring(rise, {
      toValue: 0,
      useNativeDriver: true,
      speed: 15,
      bounciness: 5,
    }).start();
    return () => rise.stopAnimation();
  }, [open, rise, still]);
  const riseY = rise.interpolate({ inputRange: [0, 1], outputRange: [0, 140] });

  const shown = actionTrack || lastTrack;
  const lyricRevision=useStoredLyrics();
  const [lyricProof,setLyricProof]=useState<{track:Track;state:OfflineLyricsState}>();
  useEffect(()=>{
    let valid=true;
    const row=area==='manage'&&actionTrack&&matchingDownload(actionTrack,downloads);
    if(row)void readOfflineLyrics(row.track).then(state=>{if(valid)setLyricProof({track:row.track,state})});
    else setLyricProof(undefined);
    return ()=>{valid=false};
  },[actionTrack,area,downloads,lyricRevision]);
  if (!shown) return null;
  const sheetTrack = shown;
  const vi = prefs.language === 'vi';
  const liked = isLiked(sheetTrack.id,sheetTrack);
  const exact=djEntries&&!guest?scheduleCopy(sheetTrack):undefined;
  // Use the same edition check as TrackRow, including a saved album's timestamp.
  const dl = matchingDownload(sheetTrack, downloads);
  const isOffline = !!dl;
  const offlineExtras = dl
    ? [
        lyricProof?.track===dl.track&&['timed','edited','plain'].includes(lyricProof.state) ? (vi ? 'kèm lời' : 'with lyrics') : '',
        MvCache.byTrack(sheetTrack.id)
          ? 'MV'
          : MvCache.isSaving(sheetTrack.id)
            ? vi
              ? 'đang lưu MV'
              : 'saving video'
            : '',
      ]
        .filter(Boolean)
        .join(' · ') || (vi ? 'đã lưu nhạc' : 'audio saved')
    : undefined;

  const close = () => {
    // Keep the current pane during the dismissal animation; reset on next open.
    setActionTrack(null);
  };
  dragRef.current = { close, enabled: !pickingPlaylist, still };
  const returnToChoices = pickingPlaylist && fromSong.current ? () => {
    if (currentAction.current !== sheetTrack) return;
    setPickingPlaylist(false);
    listTopRef.current = true;
    if (Platform.OS === 'web') requestAnimationFrame(() => playlistLauncher.current?.focus());
  } : undefined;
  const quality = sheetTrack.qualityBadge || (sheetTrack.source === 'itunes' ? 'iTunes' : sheetTrack.source.toUpperCase());
  const facts=[recordingYear(sheetTrack),sheetTrack.isLive?'LIVE':recordingLength(sheetTrack),quality].filter(Boolean).join(' · ');
  const detail = [sheetTrack.artist, sheetTrack.album].filter(Boolean).join(' · ');
  const discoverHint = [vi?'Nghệ sĩ':'Artist',exact?(vi?'hẹn phát':'schedule'):'',sheetTrack.albumId?'album':'','radio',djEntries?'DJ':''].filter(Boolean).join(' · ');
  const manageHint = isOffline?(vi?'Bản tải, thẻ và danh sách chặn':'Download, tags and block list'):
    (vi?'Thẻ, thông tin và danh sách chặn':'Tags, details and block list');
  const toggleDetails = () => {
    actions.current?.scrollTo({y: 0, animated: false});
    setExpanded(v => !v);
  };
  const focusRow = (row: React.RefObject<View | null>) => {
    if (Platform.OS === 'web') requestAnimationFrame(() => {
      if (currentAction.current === sheetTrack) row.current?.focus();
    });
  };
  const pickArea = (key: ActionArea) => {
    setArea(old => old === key ? undefined : key);
    setBlockOpen(false);
    revealBlock.current = false;
  };
  const leaveLayer = () => {
    if (blockOpen) { setBlockOpen(false); revealBlock.current = false; focusRow(blockRef); }
    else if (area) { pickArea(area); focusRow(area === 'discover' ? discoverRef : manageRef); }
    else if (expanded) { toggleDetails(); focusRow(infoRef); }
    else close();
  };
  const songSchedule=!!songPlan&&djEntries&&!guest;
  const nestedSchedule=scheduleView==='runs'||scheduleView==='editor';
  const backToSong=()=>{
    const leave=()=>{
      if(currentAction.current!==sheetTrack)return;
      setSongPlan(undefined);
      setArea('discover'); // native menu can enter the schedule without visiting the sheet
      focusRow(scheduleLauncher);
    };
    if(!scheduleBack.current?.back(leave))leave();
  };
  const closeThen = (fn: () => void) => {
    pendingRef.current = fn;
    close();
    // onDismiss is iOS-only; elsewhere (and as a safety net) run shortly after
    setTimeout(runPending, Platform.OS === 'ios' ? 650 : 0);
  };

  return (
    <Modal
      supportedOrientations={ANY_ORIENTATION}
      visible={Boolean(actionTrack)}
      transparent
      // RN Web registers Escape only after its modal fade completes.
      // Keep the sheet spring, but take keyboard ownership immediately.
      animationType={still || Platform.OS === 'web' ? 'none' : 'fade'}
      onRequestClose={songSchedule ? backToSong : returnToChoices ?? (pickingPlaylist ? close : leaveLayer)}
      onDismiss={runPending}
    >
      {viewport.probe}
      {songSchedule?<View testID="dj-track-studio"
        style={{flex:1,backgroundColor:UI.bg,paddingTop:Math.max(10,insets.top),paddingBottom:insets.bottom,paddingLeft:insets.left,paddingRight:insets.right}}>
        <Tap accessibilityRole="button" feedback="opacity" testID="dj-track-back"
          accessibilityLabel={nestedSchedule?(vi?'Về lịch':'Back to schedules'):(vi?'Về bài hát':'Back to track')} onPress={backToSong}
          style={{flexDirection:'row',alignSelf:'flex-start',minHeight:46,paddingHorizontal:12,alignItems:'center',gap:4}}>
          <Ionicons name="chevron-back" size={20} color={UI.text}/>
          <Text style={{color:UI.text,fontSize:16,flexShrink:1}} numberOfLines={1}>{nestedSchedule?(vi?'Lịch DJ':'DJ schedules'):sheetTrack.title}</Text>
        </Tap>
        <MusicSchedulePanel vi={vi} proposal={songPlan} request="" navigation={scheduleBack} onViewChange={setScheduleView}/>
      </View>:pickingPlaylist ? (
        <TrackPlaylistPicker sheetFrame={viewport.frame} key={sheetTrack.id} tracks={[sheetTrack]} single focusName={focusName} onClose={close} onBack={returnToChoices} />
      ) : (
        <Pressable accessible={false} focusable={false} style={[styles.backdrop, {
          paddingTop: Math.max(8, insets.top), paddingBottom: Math.max(low ? 8 : 16, insets.bottom),
          paddingLeft: insets.left, paddingRight: insets.right,
        }]} onPress={close}>
          <Animated.View
            style={{ flexShrink: 1, transform: [{ translateY: still ? dragY : Animated.add(riseY, dragY) }] }}
            {...pan.panHandlers}
          >
            <Tap feedback="none" accessible={false} focusable={false} style={styles.sheetOuter} onPress={(e) => e.stopPropagation?.()}>
              <GlassSurface
                intensity={75}
                tintColor={UI.shade(18, 18, 26, 0.9)}
                style={[styles.sheet, low && {paddingTop: 6, paddingBottom: 6}]}
              >
                <View style={[styles.handle, low && {marginBottom: 4}]} />

                {/* Header */}
                <View style={[styles.header, low && {paddingBottom: 6}]}>
                  <Tap ref={infoRef} feedback="opacity" accessibilityRole="button" testID="track-info-disclosure"
                    accessibilityLabel={[sheetTrack.title, sheetTrack.artist, sheetTrack.album, facts].filter(Boolean).join(', ')}
                    accessibilityHint={vi ? 'Xem hoặc ẩn thông tin bản nhạc' : 'Show or hide recording details'}
                    accessibilityState={{expanded}} aria-expanded={expanded} onPress={toggleDetails}
                    style={{flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center'}}>
                    <ArtworkImage recording={sheetTrack} trackId={sheetTrack.id} source={{ uri: sheetTrack.artworkUrl }} style={[styles.art, low && {width: 44, height: 44}]}/>
                    <View style={{flex: 1, minWidth: 0}}>
                      <Text numberOfLines={1} style={styles.title}>
                        {expanded ? (vi ? 'Thông tin bài hát' : 'Track details') : sheetTrack.title}
                      </Text>
                      {!expanded && <Text numberOfLines={1} style={styles.artist}>{foldout
                        ?[sheetTrack.artist,recordingYear(sheetTrack),sheetTrack.isLive?'LIVE':undefined].filter(Boolean).join(' · ')
                        :detail}</Text>}
                      {(!foldout||expanded)&&<Text numberOfLines={1} style={styles.badge}>{expanded?quality:low
                        ?[recordingYear(sheetTrack),sheetTrack.isLive?'LIVE':undefined,dl?.qualityLabel||quality].filter(Boolean).join(' · ')
                        :facts}</Text>}
                    </View>
                    <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={UI.text2}/>
                  </Tap>
                  <Tap accessibilityRole="button" feedback="opacity"
                    accessibilityLabel={vi ? 'Đóng' : 'Close'} style={styles.close} onPress={close}>
                    <Ionicons name="close" size={22} color={UI.text2}/>
                  </Tap>
                </View>

                  <ScrollView
                    testID="track-actions-list" ref={actions}
                    style={{maxHeight: low ? winH : Math.min(570, winH * .72), flexShrink: 1}}
                    onContentSizeChange={() => {
                      // Reveal the two new actions once, not again on resize.
                      if (!revealBlock.current || !blockOpen) return;
                      revealBlock.current = false;
                      actions.current?.scrollToEnd({animated: !still});
                    }}
                    showsVerticalScrollIndicator={true}
                    scrollEventThrottle={32}
                    onScroll={(e) => (listTopRef.current = e.nativeEvent.contentOffset.y <= 0)}
                  >
                    {expanded && <View testID="track-info-copy" style={styles.info}>
                      <Text selectable style={styles.title}>{sheetTrack.title}</Text>
                      <Text selectable style={[styles.menuLabel, {flex: 0}]}>{sheetTrack.artist}</Text>
                      {!!sheetTrack.album && <Text selectable style={[styles.menuLabel, {flex: 0}]}>{sheetTrack.album}</Text>}
                      <Text selectable style={styles.artist}>{[
                        sheetTrack.releaseYear, sheetTrack.genre,
                        sheetTrack.albumPosition && (vi
                          ? `Đĩa ${sheetTrack.albumPosition.disc}, bài ${sheetTrack.albumPosition.number}`
                          : `Disc ${sheetTrack.albumPosition.disc}, track ${sheetTrack.albumPosition.number}`),
                        sheetTrack.isLive ? 'LIVE' : !sheetTrack.durationEstimated && sheetTrack.durationSec > 0
                          ? formatTimeSec(sheetTrack.durationSec) : '',
                        dl?.qualityLabel !== quality && dl?.qualityLabel,
                      ].filter(Boolean).join(' · ')}</Text>
                    </View>}
                    {/* the everyday four as tiles: one tap, no reading a long list */}
                    <View testID="track-shortcuts" style={styles.quickRow}>
                      <QuickTile
                        icon="play-forward"
                        label={vi ? 'Phát kế tiếp' : 'Play Next'}
                        onPress={() => {
                          addToQueue(sheetTrack, true);
                          close();
                        }}
                      />
                      <QuickTile
                        icon="list"
                        label={vi ? 'Cuối hàng chờ' : 'Play Last'} caption={vi?'Cuối hàng':undefined}
                        onPress={() => {
                          addToQueue(sheetTrack, false);
                          close();
                        }}
                      />
                      <QuickTile
                        icon={liked ? 'heart' : 'heart-outline'}
                        tint={liked ? HOLYSIC_COLORS.roseLike : undefined}
                        label={liked ? (vi ? 'Đã thích' : 'Loved') : vi ? 'Thích' : 'Love'}
                        onPress={() => {
                          toggleLike(sheetTrack);
                          close();
                        }}
                      />
                      <QuickTile
                        icon="add-circle-outline"
                        label="Playlist"
                        focusRef={playlistLauncher}
                        onPress={() => { fromSong.current = true; setExpanded(false); setPickingPlaylist(true); }}
                      />
                    </View>

                    <View testID="track-action-index" style={foldout&&styles.foldout}>
                    <View style={foldout&&styles.directColumn}>
                    {!sheetTrack.isLive && (
                      <View testID="track-main-tools" style={styles.mainTools}>
                        <SheetRow icon="layers-outline" label={vi?'Gom vào lượt nghe':'Add to listening draft'}
                          caption={foldout?(vi?'Gom lượt nghe':'Listening draft'):undefined}
                          help={vi?'Chọn nhiều bài trước khi xếp hàng chờ':'Pick tracks before changing the queue'}
                          onPress={()=>{const chosen=draftMenuChoice(sheetTrack);closeThen(()=>stageQueueDraft([chosen]));}}/>
                        <SheetRow icon="chatbox-ellipses-outline" label={vi?'Lời bài hát…':'Lyrics…'}
                          help={vi?'Chọn, sửa, lưu offline':'Choose, edit, keep offline'}
                          onPress={()=>closeThen(()=>openLyricsEditor(sheetTrack))}/>
                      </View>
                    )}
                    {!isLocalTrack(sheetTrack)&&!isOffline&&!downloads[sheetTrack.id]&&
                      <View style={styles.focusLine}>
                        <SheetRow icon="arrow-down-circle-outline" label={vi?'Tải xuống để nghe offline':'Download for offline'}
                          onPress={()=>{const tr=sheetTrack;closeThen(()=>requestDownload([tr]));}}/>
                      </View>}
                      <SheetRow icon="share-outline" label={vi?'Chia sẻ bài hát':'Share song'} onPress={()=>{
                        const tr=sheetTrack;closeThen(()=>shareTrack(tr));
                      }}/>
                    </View>
                    <View style={[styles.areas,foldout&&styles.areasColumn]}>
                      <SheetRow focusRef={discoverRef} testID="track-discover" icon="compass-outline"
                        label={vi?'Khám phá bài hát':'Explore this song'}
                        caption={foldout?(vi?'Khám phá':'Explore'):undefined}
                        {...(foldout?{help:discoverHint}:{hint:discoverHint})}
                        chevron={area==='discover'?'chevron-up':'chevron-down'} onPress={()=>pickArea('discover')}/>
                      {area==='discover'&&<View testID="track-discover-tools" style={styles.areaTools}>
                        <SheetRow icon="person-outline" label={vi?'Xem nghệ sĩ':'Go to Artist'}
                          hint={sheetTrack.artist} onPress={()=>{
                            const target=recordLink(sheetTrack,'artist',isOnline);
                            closeThen(()=>openCollection(target));
                          }}/>
                        {sheetTrack.albumId&&<SheetRow icon="disc-outline" label={vi?'Xem album':'Go to Album'}
                          hint={sheetTrack.album||undefined} onPress={()=>{
                            const target=recordLink(sheetTrack,'album',isOnline);
                            closeThen(()=>openCollection(target));
                          }}/>}
                        {exact&&<SheetRow focusRef={scheduleLauncher} icon="time-outline"
                          label={vi?'Hẹn phát bài này':'Schedule this song'} onPress={()=>{
                            const ticket=aiDjEntryTicket();void withAiDjEntry(()=>{
                              if(currentAction.current===sheetTrack)setSongPlan(planForPickedSong(vi,exact));
                            },ticket);
                          }}/>}
                        {djEntries&&<SheetRow icon="chatbubble-outline" label={vi?'Hỏi DJ về bài này':'Ask DJ about this track'}
                          onPress={()=>{const ticket=aiDjEntryTicket();closeThen(()=>void withAiDjEntry(()=>askAiDjAboutTrack(sheetTrack),ticket));}}/>}
                        <SheetRow icon="radio-outline" label={vi?'Radio từ bài này':'Start song radio'} onPress={()=>{
                          const seed=`${sheetTrack.artist} ${sheetTrack.genre||''}`.trim();
                          closeThen(()=>startInstantMix(seed));
                        }}/>
                      </View>}
                      <View style={styles.areaRule}/>
                      <SheetRow focusRef={manageRef} testID="track-manage" icon="options-outline"
                        label={vi?'Quản lý bài hát':'Manage this song'}
                        caption={foldout?(vi?'Quản lý':'Manage'):undefined}
                        {...(foldout?{help:manageHint}:{hint:manageHint})}
                        chevron={area==='manage'?'chevron-up':'chevron-down'} onPress={()=>pickArea('manage')}/>
                      {area==='manage'&&<View testID="track-manage-tools" style={styles.areaTools}>
                        <SheetRow icon="pricetag-outline" label={vi?'Gắn thẻ…':'Tags…'}
                          hint={tagNames(TagStore.idsOfTrack(sheetTrack.id))} help={vi?'Thêm, sửa, xoá thẻ':'Add, edit, remove tags'}
                          onPress={()=>{const tr=sheetTrack;closeThen(()=>openTagSheet({kind:'tracks',tracks:[tr]}));}}/>
                        {isLocalTrack(sheetTrack)&&<>
                          <SheetRow icon="create-outline" label={vi?'Sửa thông tin & ảnh bìa…':'Edit info & cover…'}
                            onPress={()=>closeThen(()=>openSongEditor(sheetTrack))}/>
                          <SheetRow icon="folder-open-outline" label={vi?'Hiện trong thư mục':'Show in folder'}
                            hint={localDirOf(sheetTrack)||'HolySic'} onPress={()=>{
                              const dir=localDirOf(sheetTrack);
                              closeThen(()=>{setIsPlayerOpen(false);LocalLibrary.open(dir);});
                            }}/>
                        </>}
                        {dl&&<>
                          {Platform.OS!=='web'&&<SheetRow icon="document-outline"
                            label={vi?'Lưu tệp vào ứng dụng Tệp':'Save file to Files'}
                            onPress={()=>{const id=sheetTrack.id;closeThen(()=>exportDownload(id));}}/>}
                          <SheetRow icon="trash-outline" tint={UI.danger} label={vi?'Xoá bản tải':'Remove download'}
                            hint={offlineExtras} onPress={()=>confirmSongRemoval(dl,vi,()=>{
                              void removeDownloads([dl.track.id],[dl]).then(ok=>{
                                if(ok&&currentAction.current===sheetTrack)close();
                              });
                            })}/>
                        </>}
                        <SheetRow focusRef={blockRef} icon="remove-circle-outline" tint={UI.danger}
                          label={vi?'Không muốn nghe…':'Don’t play…'} chevron={blockOpen?'chevron-up':'chevron-down'}
                          onPress={()=>{revealBlock.current=!blockOpen;setBlockOpen(v=>!v);}}/>
                        {blockOpen&&<>
                          <SheetRow indent label={vi?'Chặn bài này':'Block this song'}
                            onPress={()=>{blockTrack(sheetTrack);close();}}/>
                          <SheetRow indent label={vi?`Chặn nghệ sĩ ${sheetTrack.artist.split(',')[0]}`:`Block ${sheetTrack.artist.split(',')[0]}`}
                            onPress={()=>{blockArtist(sheetTrack.artist);close();}}/>
                        </>}
                      </View>}
                    </View>
                    </View>
                  </ScrollView>

              </GlassSurface>
            </Tap>
          </Animated.View>
        </Pressable>
      )}
      <ToastHere visible={Boolean(actionTrack)} />
    </Modal>
  );
};

/** one of the four quick actions on top of the sheet */
const QuickTile: React.FC<{
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  caption?: string;
  tint?: string;
  onPress: () => void;
  focusRef?: React.Ref<View>;
}> = ({ icon, label, caption, tint, onPress, focusRef }) => {
  const {width,fontScale}=useWindowDimensions();
  const stacked=width<320||fontScale>1.12;
  return <Tap ref={focusRef}
    style={[styles.quickTile,stacked&&{flexBasis:'46%',flexDirection:'row',paddingHorizontal:8}]}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    {icon==='list'?<QueueMark color={tint||UI.text}/>:<Ionicons name={icon} size={22} color={tint || UI.text} />}
    <Text style={[styles.quickLabel,{flexShrink:1},stacked&&{fontSize:13,lineHeight:18,textAlign:'left'}]}>
      {stacked?label:caption??label}
    </Text>
  </Tap>
};

/** a row inside a grouped card: icon, title, optional grey detail */
const SheetRow: React.FC<{
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  caption?: string;
  hint?: string;
  help?: string;
  tint?: string;
  chevron?: 'chevron-up' | 'chevron-down';
  indent?: boolean;
  testID?: string;
  focusRef?:React.Ref<View>;
  onPress: () => void;
}> = ({ icon, label, caption, hint, help, tint, chevron, indent, testID, focusRef, onPress }) => (
  <Tap ref={focusRef} testID={testID} feedback="opacity"
    style={[styles.groupRow, indent && styles.groupRowIndent]}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityHint={hint||help}
    accessibilityState={chevron ? {expanded: chevron === 'chevron-up'} : undefined}
    aria-expanded={chevron ? chevron === 'chevron-up' : undefined}
  >
    {icon ? <Ionicons name={icon} size={20} color={tint || UI.text} /> : null}
    <View style={styles.groupCopy}>
      <Text style={styles.menuLabel}>
        {caption??label}
      </Text>
      {hint ? (
        <Text style={styles.groupHint} numberOfLines={2}>
          {hint}
        </Text>
      ) : null}
    </View>
    {chevron ? <Ionicons name={chevron} size={16} color={UI.fg(0.45)} /> : null}
  </Tap>
);

const styles = themedSheet(() => ({
  backdrop: {
    flex: 1,
    backgroundColor: UI.shade(0, 0, 0, 0.62),
    justifyContent: 'flex-end',
  },
  sheetOuter: {
    flexShrink: 1,
    paddingHorizontal: 10,
    width: '100%',
    alignSelf: 'center',
    maxWidth: 580,
  },
  sheet: {
    flexShrink: 1,
    borderRadius: 28,
    paddingHorizontal: 14,
    paddingTop: 9,
    paddingBottom: 8,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: UI.fg(0.25),
    alignSelf: 'center',
    marginBottom: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 10,
    paddingHorizontal: 4,
  },
  info: {
    paddingHorizontal: 4, paddingTop: 6, paddingBottom: 12, gap: 5,
  },
  art: {
    width: 54,
    height: 54,
    borderRadius: 12,
    marginRight: 12,
  },
  title: {
    color: UI.text,
    fontSize: 16,
    fontWeight: '700',
  },
  artist: {
    color: UI.text2,
    fontSize: 13,
    marginTop: 2,
  },
  badge: {
    color: UI.text2,
    fontSize: 11,
    fontWeight: '700',
    marginTop: 4,
  },
  quickRow: {
    flexDirection: 'row',flexWrap:'wrap',
    gap: 2,
    borderTopWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.11),
    paddingTop:4,marginBottom:6,
  },
  quickTile: {
    flexGrow:1,flexBasis:0,minHeight:50,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 7,
    borderRadius: 12,
  },
  quickLabel: {
    color: UI.text,
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  mainTools: {
    borderBottomWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.12),
    marginBottom:3,
  },
  focusLine:{
    borderBottomWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.12),
    marginBottom:3,
  },
  areas:{paddingVertical:2},
  foldout:{flexDirection:'row',alignItems:'flex-start',gap:9},
  directColumn:{flex:1,minWidth:0},
  areasColumn:{flex:1,minWidth:0,borderLeftWidth:StyleSheet.hairlineWidth,borderLeftColor:UI.fg(.14),paddingLeft:5},
  areaTools:{marginLeft:6,borderLeftWidth:StyleSheet.hairlineWidth,borderLeftColor:UI.fg(.17),marginBottom:3},
  areaRule:{height:StyleSheet.hairlineWidth,backgroundColor:UI.fg(.10),marginLeft:43},
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingVertical: 7,
    paddingHorizontal: 7,
    gap: 12,
  },
  groupRowIndent: {
    paddingLeft: 48,
    minHeight: 44,
  },
  groupCopy:{flex:1,minWidth:0,alignSelf:'center',justifyContent:'center'},
  groupHint: {
    color: UI.text2,
    fontSize: 12.5,
    marginTop: 1,
  },
  menuLabel: {
    color: UI.text,
    fontSize: 15,
    fontWeight: '500',
    includeFontPadding:false,
  },
  close: {
    width: 44, height: 44, marginRight: -6, marginLeft: 4,
    alignItems: 'center', justifyContent: 'center',
  },
}));
