import {MiuQueueSleeve,sleeveTilt} from './MiuQueueSleeve';
import type {ListeningArrival} from '../../hooks/useListeningDj';
import {useAiOnlineEpoch} from '../../services/net/aiAvailability';
import {useAiMasterSwitch} from '../../services/ai-dj/entryVisibility';
import {Sessions} from './SavedSessions';
import {Reveal} from '../ui/Reveal';
import type {useQueueDj} from '../../hooks/useQueueDj';
import { canCountUpcoming, upcomingTiming, queueTimingLabel } from '../../services/playback/queueTiming';
// Up Next — HolySic's queue with the editing tools of Spotube & Musike:
// tap to jump, drag the grip to reorder (lifts, neighbours slide aside — like Music's Up Next),
// remove, clear everything after the current song, save as playlist.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  Platform,
  useWindowDimensions,
  type ViewProps,
  PanResponder,
  PanResponderInstance,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { HOLYSIC_COLORS, resolveFontFamily, SWIPE_COLORS } from '../../constants/theme';
import { isLocalTrack } from '../../services/local/localLibrary';
import { useHolySic } from '../../context/HolySicContext';
import { ArtworkImage } from '../ArtworkImage';
import { Tap } from '../ui/Tap';
import { swipedRecently, SwipeRow } from '../ui/SwipeRow';

import { foldDeviceText } from '../../services/search/deviceSearch';
import type { Track } from '../../types/music';
import type { QueueFocus } from '../../services/ui/playerPaneBus';

// FlatList owns the window; the lifted cell, not just its child, must paint
// above its neighbours. Retire gesture/animation state when a cell leaves.
function Grip({idx, create, ...props}:
  ViewProps & {idx: number; create: (i: number) => PanResponderInstance}) {
  // The surrounding cell is keyed by both track and position.
  const [responder] = useState(() => create(idx));
  return <View {...responder.panHandlers} {...props} />;
}
const QueueLift = React.createContext<{
  from: number | null;
  dragY: Animated.Value;
  cells: Map<number, Animated.Value>;
} | null>(null);

function QueueCell({index, item: _item, cellKey: _key, style, ...props}:
  ViewProps & {index: number; item: Track; cellKey: string}) {
  const { from, dragY, cells } = React.useContext(QueueLift)!;
  const lifted = from === index;
  const [shift] = useState(() => new Animated.Value(0));
  useLayoutEffect(() => {
    cells.set(index, shift);
    return () => {
      shift.stopAnimation();
      if (cells.get(index) === shift) cells.delete(index);
    };
  }, [cells, index, shift]);
  return (
    <Animated.View {...props} style={[
      style, lifted && styles.lifted,
      { zIndex: lifted ? 10 : 0, transform: [
        { translateY: lifted ? dragY : shift },
        { scale: lifted ? 1.03 : 1 },
      ] },
    ]} />
  );
}

type Selection = {queue: Track[]; index: number; token: number; picks: readonly number[]};
export type QueueDraft = {find: boolean; text: string; match: number; bulk: Selection | null};
export const QueuePane: React.FC<{
  dj: ReturnType<typeof useQueueDj>;
  session?:React.ReactNode;liveSet?:boolean;
  suggestion?: React.ReactNode;
  arrival?: ListeningArrival;
  arrivalMotion?: boolean;
  doneButton?: React.RefObject<View | null>;
  focus?: QueueFocus;
  showOrderControls: boolean;
  paneDraft: React.RefObject<QueueDraft | null>;
  onDone: () => void;
}> = ({ dj, session, liveSet, suggestion, arrival, arrivalMotion, doneButton, focus, showOrderControls, paneDraft, onDone }) => {
  const {
    queue,
    isBlocked,
    queueIndex,
    isPlaying,
    jumpToQueueIndex,
    removeFromQueue,
    moveInQueue,
    clearUpcoming,
    queuePlaybackToken,
    continueOfflineQueue,offlineQueueRecovery,restoreOfflineQueue,
    promoteQueueSelection,
    saveAiDjPlaylistChecked,
    showToast,
    darkPalette: palette,
    prefs,
    haptic,
    isOnline,
    downloads,
    shuffle,
    toggleShuffle,
    repeatMode,
    cycleRepeat,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const { width, fontScale } = useWindowDimensions();
  const [paneHeight, setPaneHeight] = useState(0);
  const [textHeight, setTextHeight] = useState(0);
  const rowHeight = Math.max(60, Math.ceil(36 * fontScale) + 8, textHeight + 8);
  const short = width < 360 || fontScale > 1.25;
  const epoch=useAiOnlineEpoch(), master=useAiMasterSwitch();
  const [sleeve]=useState(()=>new Animated.Value(1));
  const sleeveStyle=useMemo(()=>sleeveTilt(sleeve),[sleeve]);
  const [options,setOptions]=useState(false);
  const [setup,setSetup]=useState(false);
  const [showFind, setShowFind] = useState(() => !!paneDraft.current?.find);
  const [showSkipped,setShowSkipped]=useState(false);
  const [findText, setFindText] = useState(() => paneDraft.current?.text ?? '');
  const [matchCursor, setMatchCursor] = useState(() => paneDraft.current?.match ?? 0);
  const [brief,setBrief]=useState('');
  const [minutes,setMinutes]=useState(45);
  const [sharePlayback,setSharePlayback]=useState(false);
  const [unique,setUnique]=useState(true);
  const lastEpoch=useRef(epoch);
  useLayoutEffect(() => {
    if (!dj.enabled||lastEpoch.current!==epoch) {
      lastEpoch.current=epoch;
      setOptions(false); setSetup(false);
      // Keep only the typed draft during a connection break. Never revive a
      // live session or a one-turn playback disclosure. AI Off erases the draft.
      if(!master)setBrief('');
      setSharePlayback(false); setUnique(true); setMinutes(45);
    }
  }, [dj.enabled,epoch,master]);
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const scrollRef = useRef<FlatList<Track>>(null);
  const upcoming = Math.max(0, queue.length - queueIndex - 1);
  const timing = useMemo(() => upcomingTiming(queue, queueIndex, track =>
    !isBlocked(track) && canCountUpcoming(track, isOnline, downloads)
  ), [queue, queueIndex, isBlocked, isOnline, downloads]);

  // The small summary describes upcoming songs, not elapsed time in the current one.
  const known = timing.known;
  const duration = !timing.unknown && !timing.skipped && known >= 3600
    ? [Math.floor(known / 3600), Math.floor(known / 60) % 60, known % 60]
      .map((value, i) => value ? value + (vi ? [' giờ',' phút',' giây'] : ['h','m','s'])[i] : '')
      .filter(Boolean).join(' ')
    : queueTimingLabel(timing, vi);

  const recovery=offlineQueueRecovery?.queue===queue && offlineQueueRecovery.arrivedAt<=queueIndex &&
    !shuffle && repeatMode==='OFF' ? offlineQueueRecovery : undefined;
  const skipped=recovery?.skipped.filter(index=>!isBlocked(queue[index]))??[];
  const canContinueOffline=!isOnline && !shuffle && repeatMode==='OFF' &&
    (timing.known > 0 || timing.unknown > 0);
  useEffect(()=>{if(!recovery)setShowSkipped(false);},[recovery]);

  const [bulk,setBulk] = useState<Selection | null>(() => paneDraft.current?.bulk ?? null);
  const currentBulk=!!bulk && bulk.queue===queue && bulk.index===queueIndex && bulk.token===queuePlaybackToken() && !shuffle;
  useLayoutEffect(() => {
    // Rotation remounts this pane in a different column. Keep a transient find
    // or selection only while the pane is open. Never retain a pending delete.
    paneDraft.current = showFind || currentBulk
      ? {find:showFind, text:findText, match:matchCursor, bulk:currentBulk ? bulk : null} : null;
  }, [paneDraft, showFind, findText, matchCursor, currentBulk, bulk]);
  const staleMessage=vi?'Hàng chờ đã đổi. Hãy chọn lại.':'Queue changed. Select songs again.';
  useEffect(()=>{if(bulk&&!currentBulk){setBulk(null);showToast(staleMessage);}},[bulk,currentBulk,showToast,staleMessage]);
  const selectOccurrence=(idx:number)=>setBulk(old=>!old||idx<=old.index?old:{...old,picks:old.picks.includes(idx)?old.picks.filter(i=>i!==idx):[...old.picks,idx]});
  const applyBulk=()=>{
    if(!bulk)return;
    if(!currentBulk||!promoteQueueSelection(bulk.queue,bulk.index,bulk.token,bulk.picks))showToast(staleMessage);
    setBulk(null);
  };
  const [review,setReview]=useState<{queue:typeof queue;index:number}|null>(null);
  const reviewing=review?.queue===queue && review.index===queueIndex;
  useEffect(()=>{if(review && !reviewing)setReview(null);},[review,reviewing]);
  const requestClear=()=>{if(upcoming>0)setReview({queue,index:queueIndex});};
  const confirmClear=()=>{if(reviewing && review)clearUpcoming(review.queue,review.index);setReview(null);};
  const query = foldDeviceText(findText);
  const {indexed, repeated} = useMemo(() => {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    const indexed = queue.map(track => {
      const title = foldDeviceText(track.title);
      if (seen.has(title)) repeated.add(title);
      seen.add(title);
      return { title, text: foldDeviceText([track.title, track.artist, track.album].join(' ')) };
    });
    return {indexed, repeated};
  }, [queue]);
  const matches = useMemo(() => {
    if (!showFind || !query) return [];
    const words = query.split(' ');
    return indexed.flatMap(({text}, index) => words.every(word => text.includes(word)) ? [index] : []);
  }, [indexed, query, showFind]);
  const matchIndex = matches.length ? matchCursor % matches.length : 0;
  const djFocus = focus && focus.queue === queue && focus.currentIndex === queueIndex &&
    focus.token === queuePlaybackToken() && !isBlocked(queue[focus.index]) ? focus.index : undefined;
  const focused = showFind ? matches[matchIndex] : djFocus;
  useEffect(() => {
    if (showFind && focused === undefined) return;
    const list = scrollRef.current;
    const target = focused ?? queueIndex;
    // Seek by occurrence, never track id. The match may be hundreds of
    // positions away from the mounted cells (including repeated editions).
    const offset = Math.max(0, target * rowHeight);
    const frame = requestAnimationFrame(() => list?.scrollToOffset({ offset, animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [focused, queueIndex, showFind, rowHeight]);

  const closeFind = () => { setShowFind(false); setFindText(''); setMatchCursor(0); };
  const stepMatch = (step: number) => {
    if (matches.length) setMatchCursor((matchIndex + step + matches.length) % matches.length);
  };

  // ── drag to reorder ──
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const dragY = useRef(new Animated.Value(0)).current;
  const cells = useRef(new Map<number, Animated.Value>()).current;
  const lift = useMemo(() => ({ from: dragFrom, dragY, cells }), [dragFrom, dragY, cells]);
  const live = useRef<{from: number; to: number; queue: typeof queue; token: number} | null>(null);
  const fns = useRef({ haptic, moveInQueue, queue, rowHeight, queuePlaybackToken });
  fns.current = { haptic, moveInQueue, queue, rowHeight, queuePlaybackToken };

  const resetDrag = () => {
    live.current = null;
    dragY.setValue(0);
    for (const shift of cells.values()) shift.setValue(0);
    setDragFrom(null);
  };
  // A track change, cancellation or a new row metric invalidates the gesture.
  // A late native spring must not move an occurrence in a different queue.
  useLayoutEffect(() => {
    if (live.current) resetDrag();
  }, [queue, queueIndex, rowHeight, currentBulk, showFind]);
  useLayoutEffect(() => () => {
    live.current = null;
    dragY.stopAnimation();
  }, [dragY]);

  const finish = () => {
    const drag = live.current;
    if (!drag) return;
    const { from, to } = drag;
    Animated.spring(dragY, {
      toValue: (to - from) * fns.current.rowHeight,
      useNativeDriver: true,
      speed: 24,
      bounciness: 0,
    }).start(({finished}) => {
      if (live.current !== drag) return;
      const now = fns.current;
      if (finished && to !== from && drag.queue === now.queue && drag.token === now.queuePlaybackToken()) {
        now.moveInQueue(from, to);
      }
      resetDrag();
    });
  };

  const grip = (idx: number) => PanResponder.create({
    onStartShouldSetPanResponder: () => !live.current,
    onMoveShouldSetPanResponder: () => !live.current,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      const { queue, queuePlaybackToken } = fns.current;
      live.current = { from: idx, to: idx, queue, token: queuePlaybackToken() };
      setDragFrom(idx);
      fns.current.haptic('medium');
    },
    onPanResponderMove: (_e, g) => {
      const drag = live.current;
      if (!drag || drag.from !== idx) return;
      dragY.setValue(g.dy);
      const height = fns.current.rowHeight;
      const to = Math.max(0, Math.min(drag.queue.length - 1, idx + Math.round(g.dy / height)));
      if (to === drag.to) return;
      fns.current.haptic('selection');
      // Only rows crossing the old/new slot have a changed offset.
      const offset = (i: number, target: number) =>
        i > idx && i <= target ? -height : i < idx && i >= target ? height : 0;
      for (const [i, shift] of cells) {
        if (offset(i, to) === offset(i, drag.to)) continue;
        Animated.spring(shift, {
          toValue: offset(i, to), useNativeDriver: true, speed: 22, bounciness: 2,
        }).start();
      }
      drag.to = to;
    },
    onPanResponderRelease: finish,
    onPanResponderTerminate: resetDrag,
  });

  const savingQueue = useRef(false);
  const [isSavingQueue, setIsSavingQueue] = useState(false);
  const saveQueue = async () => {
    if (!queue.length || savingQueue.current) return;
    savingQueue.current = true;
    setIsSavingQueue(true);
    const d = new Date();
    const name = `${vi ? 'Hàng chờ' : 'Queue'} ${d.getDate()}/${d.getMonth() + 1} ${d
      .getHours()
      .toString()
      .padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
    try {
      if (await saveAiDjPlaylistChecked(name, queue, '')) {
        showToast(vi ? `Đã lưu "${name}" vào Thư viện` : `Saved "${name}" to Library`);
      } else {
        showToast(vi ? 'Chưa lưu được hàng chờ.' : 'Could not save the queue.');
      }
    } catch {
      showToast(vi ? 'Chưa lưu được hàng chờ.' : 'Could not save the queue.');
    } finally {
      savingQueue.current = false;
      setIsSavingQueue(false);
    }
  };

  return (
    <View style={{ flex: 1 }} onLayout={event=>setPaneHeight(event.nativeEvent.layout.height)}>
      <ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0,
        maxHeight:paneHeight ? Math.max(64,paneHeight - rowHeight * 1.65) : '70%'}}>
      {!showFind && <>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[styles.title, { fontFamily }]}>{vi ? 'Hàng chờ phát' : 'Up Next'}</Text>
        {/* The minimal player can omit both transport controls. Don't
            duplicate them when the same visible controls sit below. */}
        {showOrderControls && <>
        <Tap
          onPress={() => {
            haptic('selection');
            toggleShuffle();
          }}
          style={[styles.headBtn, shuffle && { backgroundColor: palette.accent + '33' }]}
          accessibilityRole="switch"
          accessibilityState={{ checked: shuffle }}
          aria-checked={shuffle}
          accessibilityLabel={vi ? 'Trộn bài' : 'Shuffle'}
        >
          <Ionicons name="shuffle" size={15} color={shuffle ? palette.accent : '#FFF'} />
        </Tap>
        <Tap
          onPress={() => {
            haptic('selection');
            cycleRepeat();
          }}
          style={[
            styles.headBtn,
            repeatMode !== 'OFF' && { backgroundColor: palette.accent + '33' },
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            (vi ? 'Lặp lại: ' : 'Repeat: ') +
            (repeatMode === 'ONE'
              ? vi
                ? '1 bài'
                : 'one'
              : repeatMode === 'ALL'
                ? vi
                  ? 'tất cả'
                  : 'all'
                : vi
                  ? 'tắt'
                  : 'off')
          }
        >
          <Ionicons
            name="repeat"
            size={15}
            color={repeatMode !== 'OFF' ? palette.accent : '#FFF'}
          />
          {repeatMode === 'ONE' && (
            <Text style={[styles.toolText, { color: palette.accent, fontSize: 11 }]}>1</Text>
          )}
        </Tap>
        </>}
        {dj.enabled && !dj.end && !showFind && !reviewing && !currentBulk && (
          <Tap testID="queue-options" accessibilityRole="button"
            accessibilityLabel={vi ? 'Tuỳ chọn hàng chờ' : 'Queue options'}
            accessibilityState={{expanded:options}} aria-expanded={options} style={styles.headBtn}
            onPress={() => { setSetup(false); setOptions(v => !v); }}>
            <Ionicons name="ellipsis-horizontal" size={18} color={options ? palette.accent : '#FFF'} />
          </Tap>
        )}
        <Tap ref={doneButton} accessibilityRole="button" feedback="opacity" onPress={onDone} hitSlop={4} style={styles.done}>
          <Text style={{ color: palette.accent, fontWeight: '800' }}>{vi ? 'Xong' : 'Done'}</Text>
        </Tap>
      </View>
      <View style={styles.summary}>
        <Text style={styles.sub}>{vi
          ? `${queueIndex + 1}/${queue.length} · còn ${upcoming} bài`
          : `${queueIndex + 1}/${queue.length} · ${upcoming} left`}</Text>
        {upcoming > 0 && <Text testID="queue-upcoming-duration" style={styles.sub}>{duration}</Text>}
      </View>
      </>}

      {!showFind && !currentBulk && !reviewing && !options && !setup && session}
      {!showFind && !currentBulk && !reviewing && !options && !setup && suggestion}
      {!showFind && !currentBulk && !reviewing && (!isOnline || skipped.length>0) &&
        <View testID="queue-offline-recovery" style={styles.recovery}>
          {!isOnline && <Text style={styles.sub}>{vi?'Ngoại tuyến · các bài cần mạng sẽ chờ':'Offline · network tracks will wait'}</Text>}
          {canContinueOffline &&
            <Tap accessibilityRole="button" accessibilityLabel={vi?'Nghe tiếp các bài trên máy':'Continue with on-device tracks'}
              style={[styles.tool,styles.recoveryAction]} onPress={()=>{
              if(!continueOfflineQueue(queue,queueIndex,queuePlaybackToken()))
                showToast(vi?'Hàng chờ hoặc kết nối đã đổi.':'The queue or connection changed.');
              }}>
              <Text style={styles.toolText}>{vi?'Nghe tiếp các bài trên máy':'Continue with on-device tracks'}</Text>
            </Tap>}
          {!!skipped.length && <Tap accessibilityRole="button" accessibilityState={{expanded:showSkipped}}
            accessibilityLabel={vi?'Xem các bài đã bỏ qua khi mất mạng':'Review tracks skipped offline'}
            style={[styles.tool,styles.recoveryAction]} onPress={()=>setShowSkipped(open=>!open)}>
            <Text style={styles.toolText}>{vi?`${skipped.length} bài đã bỏ qua khi mất mạng`:`${skipped.length} tracks skipped offline`}</Text>
            <Ionicons name={showSkipped?'chevron-up':'chevron-down'} size={15} color={palette.accent}/>
          </Tap>}
          {!!skipped.length && showSkipped && <>
            <View>
              {skipped.map(index=><Text key={index} style={styles.sub} numberOfLines={1}>
                {[queue[index].title,queue[index].artist,queue[index].album].filter(Boolean).join(' · ')}
              </Text>)}
            </View>
            {isOnline && recovery && <Tap accessibilityRole="button"
              accessibilityLabel={vi?'Đưa các bài đã bỏ qua vào phát tiếp':'Play the skipped tracks next'}
              style={[styles.tool,styles.recoveryAction]} onPress={()=>{
                if(!restoreOfflineQueue(recovery,queueIndex,queuePlaybackToken()))
                  showToast(vi?'Hàng chờ hoặc kết nối đã đổi.':'The queue or connection changed.');
              }}>
              <Text style={[styles.toolText,{color:palette.accent}]}>{vi?'Đưa vào phát tiếp':'Play these next'}</Text>
            </Tap>}
          </>}
        </View>}
      {dj.enabled && !liveSet && !showFind && !currentBulk && !reviewing && (options || !!dj.end) && <View style={{gap:4,marginBottom:6}}>
        <Tap accessibilityRole="button" testID="queue-dj-toggle" accessibilityState={{expanded:setup && !dj.end}} style={[styles.tool,styles.djButton]} onPress={()=>{if(dj.end){dj.stop();setOptions(false);}else setSetup(!setup);}}>
          <Ionicons name={dj.end?'stop-circle-outline':'headset-outline'} size={17} color={palette.accent}/>
          <Text style={[styles.toolText,{flex:1}]}>{dj.end?(vi?'Dừng DJ':'Stop DJ'):(vi?'DJ canh hàng chờ':'Queue DJ')}</Text>
          {!dj.end && <Ionicons name={setup?'chevron-up':'chevron-down'} color={palette.accent} size={16}/>}
        </Tap>
        {!!dj.end && <Text accessibilityLiveRegion="polite" style={styles.sub}>{(dj.state==='refreshing'?(vi?'Đang kiểm tra lại hàng chờ':'Checking the queue again'):dj.state==='choosing'?(vi?'DJ đang chọn bài':'DJ is choosing'):(vi?'DJ canh hàng chờ':'Queue DJ'))+
          ' · '+(vi?'đã thêm ':'added ')+dj.count+' · '+(vi?'đến ':'until ')+new Date(dj.end).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</Text>}
        {!dj.end && ['empty','failed','limit','expired'].includes(dj.state) && <Text style={styles.sub}>{dj.state==='empty'?(vi?'Đã dừng: chưa tìm đủ bài phù hợp.':'Stopped: no suitable tracks.') :
          dj.state==='failed'?(vi?'DJ đã dừng. Kiểm tra kết nối và quyền AI.':'DJ stopped. Check connectivity and AI permissions.'):(vi?'Phiên DJ đã kết thúc.':'DJ session ended.')}</Text>}
        {setup && !dj.end && <Reveal>
          <Text style={styles.sub}>{vi?'Khi app đang mở và phát tuần tự, DJ được nối tối đa 3 bài mỗi lượt vào cuối hàng chờ. Gửi yêu cầu nhạc cho AI và tra catalogue.':'While the app is open and playing in order, DJ may append up to 3 songs per refill. Your brief goes to AI for catalogue discovery.'}</Text>
          <TextInput value={brief} maxLength={400} onChangeText={setBrief} accessibilityLabel={vi?'Yêu cầu nhạc':'Music brief'} placeholder={vi?'Ví dụ: jazz nhẹ, piano là chính':'e.g. mellow jazz with piano'} placeholderTextColor="#aaa" style={{color:'white',padding:8}}/>
          <View style={{flexDirection:'row',flexWrap:'wrap'}}>{[15,30,45,60].map(n=><Tap key={n} accessibilityRole="button" accessibilityState={{selected:minutes===n}} style={styles.tool} onPress={()=>setMinutes(n)}><Text style={[styles.toolText,minutes===n&&{color:palette.accent}]}>{n} {vi?'phút':'min'}</Text></Tap>)}</View>
          <Tap accessibilityRole="checkbox" accessibilityState={{checked:unique}} style={styles.tool} onPress={()=>setUnique(!unique)}><Text style={styles.toolText}>{unique?'☑ ':'☐ '}{vi?'Mỗi nghệ sĩ một bài':'One song per artist'}</Text></Tap>
          <Tap accessibilityRole="checkbox" accessibilityState={{checked:sharePlayback}} style={styles.tool} onPress={()=>setSharePlayback(!sharePlayback)}><Text style={styles.toolText}>{sharePlayback?'☑ ':'☐ '}{vi?'Cho DJ đọc bài đang phát và hàng chờ (cần quyền Player)':'Let DJ read current song and queue (requires playback consent)'}</Text></Tap>
          <Tap accessibilityRole="button" disabled={!brief.trim()} style={styles.tool} onPress={()=>{dj.start(brief,minutes,unique,sharePlayback);setSetup(false);setOptions(false);setBrief("");setSharePlayback(false);}}><Text style={{color:palette.accent}}>{vi?'Bắt đầu phiên DJ':'Start DJ session'}</Text></Tap>
        </Reveal>}
      </View>}
      {showFind && (
        <Reveal style={{ ...styles.findPanel, borderColor: palette.accent + '77', borderWidth: 1 }}>
          <View style={styles.findBar}>
            <Ionicons name="search" size={16} color={palette.accent} />
            <TextInput
              autoFocus
              value={findText}
              onChangeText={text => { setFindText(text); setMatchCursor(0); }}
              onSubmitEditing={() => stepMatch(1)}
              blurOnSubmit={false}
              onKeyPress={e => {
                if (e.nativeEvent.key === 'Escape') {
                  e.stopPropagation();
                  closeFind();
                }
              }}
              accessibilityLabel={vi ? 'Tìm bài trong hàng chờ' : 'Search tracks in queue'}
              placeholder={vi ? 'Tên bài, nghệ sĩ, album' : 'Track, artist, album'}
              placeholderTextColor={HOLYSIC_COLORS.textMuted}
              style={styles.findField}
              maxLength={120}
            />
            <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Đóng tìm trong hàng chờ' : 'Close queue search'}
              style={styles.findButton} onPress={closeFind}>
              <Ionicons name="close" size={19} color="#FFF" />
            </Tap>
          </View>
          {!!query && <>
            <View style={styles.findBar}>
              <Text testID="queue-find-status" accessibilityLiveRegion="polite" style={[styles.sub, { flex: 1 }]}>
                {matches.length ? (vi ? `Kết quả ${matchIndex + 1}/${matches.length}` : `Match ${matchIndex + 1}/${matches.length}`) :
                  (vi ? 'Không có bài khớp' : 'No matching tracks')}
              </Text>
              <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Kết quả trước' : 'Previous match'}
                disabled={matches.length<2} style={[styles.findButton,matches.length<2&&styles.mutedButton]} onPress={() => stepMatch(-1)}>
                <Ionicons name="chevron-up" size={19} color={palette.accent} />
              </Tap>
              <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Kết quả tiếp theo' : 'Next match'}
                disabled={matches.length<2} style={[styles.findButton,matches.length<2&&styles.mutedButton]} onPress={() => stepMatch(1)}>
                <Ionicons name="chevron-down" size={19} color={palette.accent} />
              </Tap>
            </View>
            {focused !== undefined && queue[focused] && (
              <Text testID="queue-match-details" style={styles.matchDetails}>
                {[String(focused + 1) + '. ' + queue[focused].title, queue[focused].artist, queue[focused].album].filter(Boolean).join(' · ')}
              </Text>
            )}
          </>}
        </Reveal>
      )}
      {!showFind && !reviewing && (currentBulk && bulk ? <Reveal style={styles.tools}>
        <Tap accessibilityRole="button" onPress={()=>setBulk(null)} style={styles.tool}><Text style={styles.toolText}>{vi?'Huỷ':'Cancel'}</Text></Tap>
        <Tap testID="queue-selection-apply" accessibilityRole="button" disabled={!bulk.picks.length} onPress={applyBulk} style={[styles.tool,{flex:1,justifyContent:"center",backgroundColor:palette.accent+"40"},!bulk.picks.length&&{opacity:0.45}]}>
          <Ionicons name="play-forward" size={16} color={palette.accent}/>
          <Text style={styles.toolText}>{vi?`Phát tiếp (${bulk.picks.length})`:`Play next (${bulk.picks.length})`}</Text>
        </Tap>
      </Reveal> : <View style={styles.actions}>
        {queue.length > 1 && (
          <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Tìm trong hàng chờ' : 'Find in queue'}
            style={styles.action} onPress={() => {setOptions(false);setSetup(false);setShowFind(true);}}>
            <Ionicons name="search" size={20} color="#FFF" />
          </Tap>
        )}
        {upcoming > 1 && !shuffle && (
          <Tap testID="queue-select-upcoming" accessibilityRole="button"
            accessibilityLabel={vi ? 'Chọn bài sau' : 'Select upcoming'}
            onPress={() => {setReview(null); setBulk({queue,index:queueIndex,token:queuePlaybackToken(),picks:[]});}}
            style={styles.action}>
            <Ionicons name="checkmark-circle-outline" size={18} color={palette.accent} />
            <Text style={styles.actionText}>{short ? (vi ? 'Chọn' : 'Select') : (vi ? 'Chọn bài sau' : 'Select upcoming')}</Text>
          </Tap>
        )}
        <Sessions place="queue"/>
        <Tap onPress={() => void saveQueue()} disabled={!queue.length || isSavingQueue}
          accessibilityLabel={vi ? 'Lưu playlist' : 'Save playlist'} accessibilityRole="button"
          accessibilityState={{busy:isSavingQueue}} style={styles.action}>
          <Ionicons name="bookmark-outline" size={17} color={palette.accent} />
          <Text style={styles.actionText}>{isSavingQueue ? (vi ? 'Đang lưu…' : 'Saving…')
            : short ? (vi ? 'Lưu' : 'Save') : (vi ? 'Lưu playlist' : 'Save playlist')}</Text>
        </Tap>
        {upcoming > 0 && <Tap onPress={requestClear} accessibilityRole="button" style={styles.action}
          accessibilityLabel={vi ? `Xem trước xoá ${upcoming} bài sau` : `Review clearing ${upcoming} upcoming tracks`}>
          <Ionicons name="trash-outline" size={17} color={HOLYSIC_COLORS.textSecondary} />
        </Tap>}
      </View>)}

      {reviewing && <Reveal style={styles.review}>
        <Text style={[styles.toolText,{width:"100%"}]}>{vi ? `Xoá ${upcoming} bài sau? Giữ bài hiện tại và các bài trước.` : `Clear ${upcoming} upcoming tracks? Keep the current and earlier tracks.`}</Text>
        <Tap accessibilityRole="button" onPress={()=>setReview(null)} style={styles.tool}><Text style={styles.toolText}>{vi?'Huỷ':'Cancel'}</Text></Tap>
        <Tap accessibilityRole="button" accessibilityLabel={vi?`Xác nhận xoá ${upcoming} bài sau`:`Confirm clearing ${upcoming} upcoming tracks`} onPress={confirmClear} style={[styles.tool,{backgroundColor:"#A92D39"}]}><Text style={styles.toolText}>{vi?'Xác nhận':'Confirm'}</Text></Tap>
      </Reveal>}
      </ScrollView>
      <QueueLift.Provider value={lift}>
      <FlatList
        ref={scrollRef}
        testID="queue-tracks"
        style={{flex:1}}
        data={queue}
        keyExtractor={(item, idx) => item.id + '-' + idx}
        initialNumToRender={10}
        // RN Web 0.21 freezes its window at scrollTop=0 with a nonzero
        // initialScrollIndex. Use the offset anchor above for every web jump.
        initialScrollIndex={Platform.OS === 'web' ? undefined : Math.max(0, focused ?? queueIndex)}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={false}
        getItemLayout={(_, i) => ({length:rowHeight, offset:rowHeight * i, index:i})}
        CellRendererComponent={QueueCell}
        showsVerticalScrollIndicator={false}
        scrollEnabled={dragFrom === null}
        keyboardShouldPersistTaps="handled"
        ListFooterComponent={<View style={{height:24}} />}
        renderItem={({item, index: idx}) => {
          const current = idx === queueIndex;
          const past = idx < queueIndex;
          const lifted = dragFrom === idx;
          const metadata = repeated.has(indexed[idx].title) || focused === idx
            ? [item.artist, item.album].filter(Boolean).join(' · ')
            : item.artist;
          const landing=arrival&&arrival.slot===idx&&arrival.queue===queue&&arrival.epoch===epoch&&
            arrival.token===queuePlaybackToken()&&dj.enabled&&isOnline&&isPlaying&&idx>queueIndex&&
            !showFind&&!reviewing&&!currentBulk&&!options&&dragFrom===null?arrival:undefined;
          const local = isLocalTrack(item);
          const saved = local || !!downloads[item.id];
          // offline: songs that need the network are skipped — show them greyed out
          const unavailable = !isOnline && !saved && item.source !== 'synth' && !item.synthPreset;
          return (
            <>
              {/* iOS list swipe: ← remove · → play this one next */}
              <SwipeRow
                disabled={currentBulk || dragFrom !== null || current}
                haptic={haptic}
                radius={12}
                inset={0}
                leading={
                  idx === queueIndex + 1
                    ? []
                    : [
                        {
                          key: 'next',
                          icon: 'return-down-forward',
                          label: vi ? 'Phát tiếp' : 'Play Next',
                          color: SWIPE_COLORS.indigo,
                          onPress: () =>
                            moveInQueue(idx, idx < queueIndex ? queueIndex : queueIndex + 1),
                        },
                      ]
                }
                trailing={[
                  {
                    key: 'remove',
                    icon: 'trash',
                    label: vi ? 'Xoá' : 'Remove',
                    color: SWIPE_COLORS.red,
                    destructive: true,
                    onPress: () => removeFromQueue(idx),
                  },
                ]}
              >
                <Tap
                  onPress={() => currentBulk?selectOccurrence(idx):!current && !swipedRecently() && jumpToQueueIndex(idx)}
                  testID={focused===idx ? "queue-focused-match" : currentBulk&&idx>queueIndex?`queue-pick-${idx}`:undefined}
                  accessibilityRole={currentBulk&&idx>queueIndex?'checkbox':undefined}
                  aria-checked={currentBulk&&idx>queueIndex?bulk?.picks.includes(idx):undefined}
                  accessibilityState={currentBulk&&idx>queueIndex?{checked:bulk?.picks.includes(idx)}:undefined}
                  accessibilityLabel={focused===idx ? [item.title,item.artist,item.album].filter(Boolean).join(' · '):
                    currentBulk&&idx>queueIndex?`${idx+1}. ${item.title} · ${item.artist}`:undefined}
                  disabled={dragFrom !== null || (currentBulk && idx<=queueIndex)}
                  style={[
                    styles.row, {height:rowHeight},
                    focused===idx && { borderColor: palette.accent, borderWidth: 1 },
                    current && { backgroundColor: palette.container + '66' },
                    lifted && { backgroundColor: '#24242F' },
                    past && !lifted && { opacity: 0.5 },
                    unavailable && !lifted && { opacity: 0.32 },
                  ]}
                >
                  <View>
                    {landing&&<MiuQueueSleeve arrival={landing} motion={!!arrivalMotion} value={sleeve}/>}
                    <Animated.View style={landing?sleeveStyle:undefined}>
                      <ArtworkImage
                        trackId={item.id}
                        source={{ uri: item.artworkUrl }}
                        fallbackSeed={item.title}
                        style={styles.art}
                      />
                    </Animated.View>
                    {current && (
                      <View style={styles.nowOverlay}>
                        <Ionicons
                          name={isPlaying ? 'stats-chart' : 'pause'}
                          size={14}
                          color={palette.accent}
                        />
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}
                    onLayout={idx === (focused ?? queueIndex) ? e => setTextHeight(Math.ceil(e.nativeEvent.layout.height)) : undefined}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rowTitle,
                        { fontFamily },
                        current && { color: palette.accent },
                      ]}
                    >
                      {item.title}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      {saved || unavailable ? (
                        <Ionicons
                          name={
                            unavailable
                              ? 'cloud-offline-outline'
                              : local
                                ? 'phone-portrait-outline'
                                : 'arrow-down-circle'
                          }
                          size={12}
                          color={
                            unavailable ? HOLYSIC_COLORS.textSecondary : HOLYSIC_COLORS.flacEmerald
                          }
                        />
                      ) : null}
                      <Text numberOfLines={1} style={[styles.rowArtist, { flexShrink: 1 }]}>
                        {unavailable ? metadata + (vi ? ' · Cần mạng' : ' · Needs network') : metadata}
                      </Text>
                    </View>
                  </View>

                  {currentBulk ? (idx>queueIndex && <Ionicons name={bulk?.picks.includes(idx)?'checkbox':'square-outline'} size={22} color={palette.accent}/>) : <>
                  <Tap
                    feedback="opacity"
                    accessibilityRole="button"
                    hitSlop={4}
                    disabled={current}
                    onPress={() => removeFromQueue(idx)}
                    style={[styles.iconBtn, current && { opacity: 0.25 }]}
                    accessibilityLabel={vi ? `Xoá ${item.title} khỏi hàng chờ, vị trí ${idx+1}` : `Remove ${item.title} from queue, position ${idx+1}`}
                  >
                    <Ionicons name="close" size={17} color={HOLYSIC_COLORS.textSecondary} />
                  </Tap>
                  {/* the grip: press and drag to move the song; VoiceOver gets up / down actions */}
                  <Grip
                    idx={idx}
                    create={grip}
                    {...(Platform.OS === 'web' ? {
                      tabIndex: 0 as const,
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                        e.preventDefault();
                        const target = idx + (e.key === 'ArrowUp' ? -1 : 1);
                        if (target >= 0 && target < queue.length) moveInQueue(idx, target);
                      },
                    } : {})}
                    style={styles.grip}
                    accessible
                    accessibilityRole="adjustable"
                    accessibilityLabel={vi ? 'Kéo để sắp xếp' : 'Drag to reorder'}
                    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                    onAccessibilityAction={(e) =>
                      e.nativeEvent.actionName === 'increment'
                        ? moveInQueue(idx, idx - 1)
                        : moveInQueue(idx, idx + 1)
                    }
                  >
                    <Ionicons
                      name="reorder-three"
                      size={22}
                      color={lifted ? palette.accent : HOLYSIC_COLORS.textMuted}
                    />
                  </Grip>
                  </>}
                </Tap>
              </SwipeRow>
            </>
          );
        }}
      />
      </QueueLift.Provider>
    </View>
  );
};

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  title: { flex: 1, minWidth: 0, color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  done: { minWidth: 40, minHeight: 40, alignItems: 'flex-end', justifyContent: 'center' },
  summary: { flexDirection:'row', alignItems:'center', flexWrap:'wrap', justifyContent:'space-between',
    columnGap:8, marginBottom:2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 3, justifyContent:'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor:'rgba(255,255,255,0.14)', marginBottom:4 },
  action: { flexDirection:'row', alignItems:'center', justifyContent:'center',
    minHeight:42, minWidth:38, gap:5, flexShrink:1, paddingVertical:4 },
  actionText: { flexShrink:1, fontSize:13, color:'#FFF', fontWeight:'600' },
  sub: { color: HOLYSIC_COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  tools: { flexDirection: 'row', flexWrap:'wrap', gap: 8, marginBottom: 10 },
  headBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 38,
    minWidth: 38,
    paddingHorizontal: 5,
    borderRadius: 19,
    justifyContent: 'center',
  },
  tool: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  recovery: { padding:8, gap:5, borderRadius:12, marginBottom:8, backgroundColor:'rgba(255,255,255,0.07)' },
  recoveryAction: { alignSelf:'flex-start', minHeight:36 },
  djButton:{borderRadius:13,minHeight:42},
  review:{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:8,marginBottom:8,padding:12,
    borderRadius:15,backgroundColor:'rgba(248,113,113,.12)'},
  matchDetails:{ color:"#FFF", fontSize:14, fontWeight:"600", paddingBottom:10 },
  findPanel: { borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 10, marginBottom: 8 },
  findBar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  findField: { flex: 1, minWidth: 0, minHeight: 44, color: '#FFF', paddingVertical: 7, fontSize: 16,
    ...(Platform.OS === 'web' ? {outlineWidth: 0} : {}) },
  findButton: { height: 40, minWidth: 40, alignItems: 'center', justifyContent: 'center' },
  mutedButton: { opacity: 0.35 },
  toolText: { flexShrink: 1, color: '#FFF', fontSize: 12.5, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    borderRadius: 14,
  },
  art: { width: 44, height: 44, borderRadius: 10 },
  nowOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { color: '#FFF', fontSize: 14.5, fontWeight: '700' },
  rowArtist: { color: HOLYSIC_COLORS.textSecondary, fontSize: 12.5, marginTop: 2 },
  grip: {
    width: 36,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -6,
  },
  lifted: {
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
    borderRadius: 14,
  },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
});
