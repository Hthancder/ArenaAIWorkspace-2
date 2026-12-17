import {hasRenderer} from '../../services/audio/pairSource';
import {MiuQueueSleeve,sleeveTilt} from './MiuQueueSleeve';
import type {ListeningArrival} from '../../hooks/useListeningDj';
import {useAiOnlineEpoch} from '../../services/net/aiAvailability';
import {useAiMasterSwitch} from '../../services/ai-dj/entryVisibility';
import {QueueSessions,Sessions} from './SavedSessions';
import {QueueSelectionPane, type Selection} from './QueueSelectionPane';
import {browseOffset,queueEdge,type QueueBrowse,type QueueEdge} from '../../services/playback/queueViewport';
import {editOffset, type QueueRowChange} from '../../services/playback/queueRowEdit';
import {matchesQueueReview} from '../../services/playback/promoteUpcoming';
import {Reveal} from '../ui/Reveal';
import type {useQueueDj} from '../../hooks/useQueueDj';
import { canCountUpcoming, queueUnavailableLabel, upcomingTiming, queueTimingLabel } from '../../services/playback/queueTiming';
// Up Next — HolySic's queue with the editing tools of Spotube & Musike:
// tap to jump, drag the grip to reorder (lifts, neighbours slide aside — like Music's Up Next),
// remove, clear everything after the current song, save as playlist.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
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
import { matchingDownload } from '../../services/download/downloadRecord';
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
function Grip({idx, create, handles, ...props}:
  ViewProps & {idx: number; create: (i: number) => PanResponderInstance; handles:Map<number,View>}) {
  // The surrounding cell is keyed by both track and position.
  const [responder] = useState(() => create(idx));
  const ref = useRef<View>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    handles.set(idx, el);
    return () => { if (handles.get(idx) === el) handles.delete(idx); };
  }, [handles, idx]);
  return <View ref={ref} {...responder.panHandlers} {...props} />;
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

type RowReceipt = QueueRowChange<Track> & {
  token: number; from:number; to?:number; title:string; shuffle:boolean;
};
type Receipt = RowReceipt | {queue: Track[]; index: number; token: number; count: number; restore: () => boolean};

function keyboardTarget(id:string) {
  return Platform.OS === 'web' && document.activeElement?.getAttribute('data-testid') === id &&
    document.activeElement.matches(':focus-visible');
}
export type QueueDraft = {find: boolean; text: string; match: number; bulk: Selection | null; receipt?: Receipt; browse?:QueueBrowse<Track>};
export const QueuePane: React.FC<{
  dj: ReturnType<typeof useQueueDj>;
  session?:React.ReactNode;liveSet?:boolean;openPair:()=>void;
  suggestion?: React.ReactNode;
  arrival?: ListeningArrival;
  arrivalMotion?: boolean;
  doneButton?: React.RefObject<View | null>;
  focus?: QueueFocus;
  showOrderControls: boolean;
  paneDraft: React.RefObject<QueueDraft | null>;
  back: React.RefObject<(() => boolean) | null>;
  onDone: () => void;
}> = ({ dj, session, liveSet, openPair, suggestion, arrival, arrivalMotion, doneButton, focus, showOrderControls, paneDraft, back, onDone }) => {
  const {
    queue, jukeboxLiveState,
    isBlocked,
    queueIndex,
    isPlaying,isBuffering,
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
  const { width, height, fontScale } = useWindowDimensions();
  const [room, setRoom] = useState({w:0,h:0});
  const [textHeight, setTextHeight] = useState(0);
  const rowHeight = Math.max(60, Math.ceil(36 * fontScale) + 8, textHeight + 8);
  const roomWidth = room.w || width;
  const short = roomWidth < 440 || fontScale > 1.2;
  // Use the measured pane rather than screen orientation. On a split
  // player the queue can be only 228 points wide on an otherwise wide device.
  const narrow = roomWidth < 275;
  const largeText = fontScale > 1.25 || textHeight > 49;
  const compactLabels = narrow || largeText;
  const crowded = narrow && largeText;
  const epoch=useAiOnlineEpoch(), master=useAiMasterSwitch();
  const [sleeve]=useState(()=>new Animated.Value(1));
  const sleeveStyle=useMemo(()=>sleeveTilt(sleeve),[sleeve]);
  const [options,setOptions]=useState(false);
  const moreButton=useRef<View>(null);
  const findButton=useRef<View>(null);
  const searchInput=useRef<TextInput>(null);
  const cancelButton=useRef<View>(null);
  const selectButton=useRef<View>(null);
  const reviewOrderButton=useRef<View>(null);
  const refocus=(at:React.RefObject<View|null>)=>{
    if(Platform.OS==='web')requestAnimationFrame(()=>at.current?.focus());
  };
  const canPair=hasRenderer()&&!liveSet&&!dj.end&&queueIndex>=0&&queueIndex+1<queue.length;
  const hasPlayingBlend = jukeboxLiveState?.phase === 'playing';
  const canOpenJukebox = canPair || hasPlayingBlend;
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
  const browse=useRef<QueueBrowse<Track>|undefined>(paneDraft.current?.browse);
  const viewport=useRef({offset:0,height:0,ready:false});
  const rememberBrowse=(row?:number)=>{
    const current=browse.current;
    if(row===undefined&&current===undefined)return;
    if(row!==undefined&&current?.queue===queue){current.row=row;return;}
    browse.current=row===undefined?undefined:{queue,row};
    const draft=paneDraft.current;
    if(draft) draft.browse=browse.current;
    else if(browse.current)paneDraft.current={find:false,text:'',match:0,bulk:null,browse:browse.current};
  };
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
  const cancelBulk=()=>{setBulk(null);refocus(selectButton);};
  const [receipt, setReceipt] = useState<Receipt | undefined>(() => paneDraft.current?.receipt);
  const currentSnapshot = (snapshot: Selection | Receipt) => 'from' in snapshot
    ? queue === snapshot.queue && queueIndex === snapshot.index && queuePlaybackToken() === snapshot.token &&
      shuffle === snapshot.shuffle
    : matchesQueueReview(queue, queueIndex, queuePlaybackToken(), shuffle,
      snapshot.queue, snapshot.index, snapshot.token);
  const currentBulk = !!bulk && currentSnapshot(bulk);
  const canUndo = !!receipt && currentSnapshot(receipt);
  // Keep one row of space after removing a track near the end, until the
  // one-step undo is consumed. Otherwise the browser clamps the offset first.
  const footer = 24 + (canUndo && receipt && 'from' in receipt && receipt.to===undefined ? rowHeight : 0);
  useLayoutEffect(() => {
    // An interstitial pane (Jukebox or review) can temporarily replace Queue.
    // Keep controls in the open visit only, never a pending deletion across panes.
    const view=browse.current?.queue===queue?browse.current:undefined;
    paneDraft.current = showFind || currentBulk || canUndo || view
      ? {find:showFind, text:findText, match:matchCursor, bulk:currentBulk ? bulk : null,
        receipt:canUndo ? receipt : undefined,browse:view} : null;
  }, [paneDraft,queue,showFind,findText,matchCursor,currentBulk,bulk,canUndo,receipt]);
  const staleMessage=vi?'Hàng chờ đã đổi. Hãy chọn lại.':'Queue changed. Select songs again.';
  useEffect(()=>{if(bulk&&!currentBulk){setBulk(null);showToast(staleMessage);}},[bulk,currentBulk,showToast,staleMessage]);
  useEffect(() => { if (receipt && !canUndo) setReceipt(undefined); }, [receipt, canUndo]);
  const applyBulk = (order: readonly number[]) => {
    if (!bulk || !order.length) return;
    if (showFind) closeFind();
    const change = currentBulk && promoteQueueSelection(bulk.queue, bulk.index, bulk.token, order, bulk.order !== 'queue');
    if (!change) showToast(staleMessage);
    else if (change.queue !== bulk.queue) setReceipt({...change, index:bulk.index, token:bulk.token, count:order.length});
    else showToast(vi ? 'Các bài đã ở đúng thứ tự.' : 'Already in this order.');
    setBulk(null);
  };
  const [review,setReview]=useState<{queue:typeof queue;index:number;token:number}|null>(null);
  const reviewing=!!review && review.queue===queue && review.index===queueIndex && review.token===queuePlaybackToken();
  const dismissReview=()=>{
    setReview(null);
    refocus(moreButton);
  };
  useEffect(()=>{
    if(review&&!reviewing)dismissReview();
    else if(reviewing&&Platform.OS==='web')cancelButton.current?.focus();
  // One focus handoff on open or when the exact listening occurrence changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[review,reviewing]);
  const requestClear=()=>{
    if(upcoming<=0)return;
    setOptions(false);setSetup(false);
    setReview({queue,index:queueIndex,token:queuePlaybackToken()});
  };
  const confirmClear=()=>{
    if(reviewing&&review&&review.token===queuePlaybackToken())clearUpcoming(review.queue,review.index);
    dismissReview();
  };
  const query = foldDeviceText(findText);
  const {indexed, repeated} = useMemo(() => {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    const copies = new Map<string, number>();
    const versions = new Map<string, number>();
    const indexed = queue.map(track => {
      const title = foldDeviceText(track.title);
      if (seen.has(title)) repeated.add(title);
      seen.add(title);
      const text = foldDeviceText([track.title, track.artist, track.album].join(' '));
      copies.set(text, (copies.get(text) ?? 0) + 1);
      const performance = title + '\0' + foldDeviceText(track.artist);
      versions.set(performance,(versions.get(performance)??0)+1);
      return {title, text, performance};
    });
    return {indexed:indexed.map(({title,text,performance}) => ({
      title, text, duplicate:(copies.get(text) ?? 0) > 1, sameArtist:(versions.get(performance) ?? 0)>1,
    })), repeated};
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
  const [returnDirection, setReturnDirection] = useState<QueueEdge>();
  const direction = useRef<QueueEdge>(undefined);
  const updateDirection = (next:QueueEdge) => {
    if (direction.current === next) return;
    direction.current = next;
    setReturnDirection(next);
  };
  const returnButton = useRef<View>(null);
  const undoButton = useRef<View>(null);
  const grips = useRef(new Map<number, View>()).current;
  // Only a committed local edit may carry scroll/focus into its exact result.
  // Later edits, replacement queues and automatic advances cannot inherit it.
  const editing = useRef<{queue:Track[]; offset:number; follow?:number; focus?:number|'undo'} | undefined>(undefined);
  useLayoutEffect(() => {
    const edit = editing.current;
    if (!edit || edit.queue !== queue) return;
    editing.current = undefined;
    const view = viewport.current;
    if (!showFind && view.ready && view.height > 0) {
      const offset = editOffset(edit.offset, view.height, queue.length, rowHeight, footer, edit.follow);
      rememberBrowse(offset / rowHeight);
      view.offset = offset;
      scrollRef.current?.scrollToOffset({offset, animated:false});
    }
    const target = edit.focus;
    if (target === undefined) return;
    const el = target === 'undo' ? undoButton.current : grips.get(target);
    if (!el) return;
    if (Platform.OS === 'web') {
      (el as unknown as HTMLElement).focus({preventScroll:true});
    } else {
      const handle = findNodeHandle(el);
      if (handle != null) AccessibilityInfo.setAccessibilityFocus(handle);
    }
  }, [queue, grips, rowHeight, showFind, footer]);
  const returnToPlaying=()=>{
    // The transient button disappears at its destination. Do not leave a
    // keyboard user on the document body when it was their focused control.
    if(Platform.OS==='web'&&document.activeElement===(returnButton.current as unknown))
      doneButton?.current?.focus();
    rememberBrowse();
    updateDirection(undefined);
    const offset=Math.max(0,queueIndex*rowHeight);
    viewport.current.offset=offset;
    scrollRef.current?.scrollToOffset({offset,animated:false});
  };
  useEffect(() => {
    if (currentBulk || (showFind && focused === undefined)) return;
    if(browse.current&&browse.current.queue!==queue) rememberBrowse();
    const view=viewport.current;
    const held=focused===undefined&&!showFind ? browseOffset(browse.current,queue,rowHeight) : undefined;
    // Browsing is independent from progressing playback. Only an explicit
    // selection/search focus or following the current row moves the viewport.
    if(held!==undefined&&view.ready&&Math.abs(view.offset-held)<1){
      const edge = queueEdge(queueIndex, rowHeight, view.offset, view.height);
      updateDirection(edge);
      if (!edge) rememberBrowse();
      return;
    }
    const offset=held??Math.max(0,(focused??queueIndex)*rowHeight);
    const frame=requestAnimationFrame(()=>{
      view.offset=offset;
      view.ready=true;
      updateDirection(queueEdge(queueIndex,rowHeight,offset,view.height));
      scrollRef.current?.scrollToOffset({offset,animated:false});
    });
    return ()=>cancelAnimationFrame(frame);
  }, [focused,queueIndex,showFind,rowHeight,currentBulk,queue]);


  const selectUpcoming = (query = '') => {
    setReview(null);
    setBulk({queue, index:queueIndex, token:queuePlaybackToken(), picks:[], order:'queue', query, review:false});
  };
  const closeFind = () => {
    setShowFind(false);setFindText('');setMatchCursor(0);
    refocus(findButton);
  };
  const stepMatch = (step: number) => {
    if (matches.length) setMatchCursor((matchIndex + step + matches.length) % matches.length);
  };

  // A destructive swipe can finish its animation after another edit has
  // shifted every position. A recycled row cannot own that delayed command.
  const turn = queuePlaybackToken();
  const owner = useMemo(() => ({queue, queueIndex, turn}), [queue, queueIndex, turn, currentBulk, showFind]);
  const liveOwner = useRef<typeof owner | undefined>(undefined);
  useLayoutEffect(() => {
    liveOwner.current = owner;
    return () => { liveOwner.current = undefined; };
  }, [owner]);
  const mayEdit = () => liveOwner.current === owner && queuePlaybackToken() === turn;

  function edit(from:number, to?:number, focus?:number|'undo', follow = false) {
    if (!mayEdit()) return;
    const result = to === undefined ? removeFromQueue(from, owner) : moveInQueue(from, to, owner);
    if (!result) return;
    editing.current = {queue:result.queue, offset:viewport.current.offset, follow:follow ? to : undefined, focus};
    setReceipt({...result, from, to, title:queue[from].title, token:turn, shuffle});
  }

  const rowReceipt = canUndo && receipt && 'from' in receipt ? receipt : undefined;
  const rowUndoLabel = rowReceipt?.to === undefined
    ? (vi ? 'Hoàn tác xoá' : 'Undo remove') : (vi ? 'Hoàn tác xếp' : 'Undo move');
  const undoRow = rowReceipt && !reviewing && (
    <Tap ref={undoButton} testID="queue-row-undo" accessibilityRole="button"
      accessibilityLabel={rowUndoLabel + ' · ' + rowReceipt.title + ' · #' + (rowReceipt.from+1)}
      style={[styles.rowUndo, (showFind || compactLabels) && {minWidth:44}]} onPress={() => {
        const restored = rowReceipt.restore();
        if (!restored) showToast(staleMessage);
        else {
          const focus = keyboardTarget('queue-row-undo') ? rowReceipt.from : undefined;
          editing.current = {queue:restored, offset:viewport.current.offset, follow:focus, focus};
        }
        setReceipt(undefined);
      }}>
      <Ionicons name="arrow-undo" size={17} color={palette.accent}/>
      {!showFind && !(returnDirection && compactLabels) && <Text style={[styles.toolText, {flexShrink:1}]}>{rowUndoLabel}</Text>}
    </Tap>
  );

  // ── drag to reorder ──
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const dragY = useRef(new Animated.Value(0)).current;
  const cells = useRef(new Map<number, Animated.Value>()).current;
  const lift = useMemo(() => ({ from: dragFrom, dragY, cells }), [dragFrom, dragY, cells]);
  const live = useRef<{from: number; to: number; queue: typeof queue; token: number} | null>(null);
  const fns = useRef({ haptic, edit, queue, rowHeight, queuePlaybackToken });
  fns.current = { haptic, edit, queue, rowHeight, queuePlaybackToken };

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
  }, [queue, queueIndex, rowHeight, width, height, currentBulk, showFind]);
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
        now.edit(from, to, undefined, true);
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

  const orderControls = showOrderControls && <>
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
        </>;
  // Android Back and Escape unwind exactly one layer. A search, edit or
  // confirmation may have keyboard focus outside the header after rotation.
  useLayoutEffect(()=>{
    const dismiss=()=>{
      if(live.current){resetDrag();return true;}
      if(currentBulk&&bulk){
        if(bulk.review){
          setBulk({...bulk,review:false});
          refocus(reviewOrderButton);
        }else cancelBulk();
        return true;
      }
      if(reviewing){dismissReview();return true;}
      if(showFind){closeFind();return true;}
      if(setup){setSetup(false);return true;}
      if(options){setOptions(false);refocus(moreButton);return true;}
      if(showSkipped){setShowSkipped(false);return true;}
      return false;
    };
    back.current=dismiss;
    return ()=>{if(back.current===dismiss)back.current=null;};
  });

  if (currentBulk && bulk) return <QueueSelectionPane draft={bulk} setDraft={setBulk}
    indexed={indexed} onApply={applyBulk} onCancel={cancelBulk}
    reviewButton={reviewOrderButton} orderControls={orderControls}/>;

  return (
    <View style={{ flex: 1 }} onLayout={event=>{
      const {width:w,height:h}=event.nativeEvent.layout;
      setRoom(old=>old.w===w&&old.h===h?old:{w,h});
    }}>
      <ScrollView testID="queue-tools" keyboardShouldPersistTaps="handled" style={{flexGrow:0,
        maxHeight:room.h ? Math.max(64,room.h - rowHeight * (reviewing ? .55 : 1.65)) : '70%'}}>
      {!showFind && <>
      <View style={styles.header}>
        <Text accessibilityRole="header" accessibilityLabel={vi ? 'Hàng chờ phát' : 'Up Next'}
          style={[styles.title, {fontFamily},compactLabels&&{fontSize:crowded?15:16}]}>
          {vi ? compactLabels?'Hàng chờ':'Hàng chờ phát' : 'Up Next'}
        </Text>
        {/* The minimal player can omit both transport controls. Don't
            duplicate them when the same visible controls sit below. */}
        {orderControls}
        {!!queue.length && !showFind && !reviewing && (
          <Tap ref={moreButton} testID="queue-options" accessibilityRole="button"
            accessibilityLabel={vi ? 'Tuỳ chọn hàng chờ' : 'Queue options'}
            accessibilityState={{expanded:options}} aria-expanded={options} style={styles.headBtn}
            onPress={() => { setSetup(false); setOptions(v => !v); }}>
            <Ionicons name="ellipsis-horizontal" size={18} color={options ? palette.accent : '#FFF'} />
          </Tap>
        )}
        <Tap ref={doneButton} accessibilityRole="button" feedback="opacity" onPress={onDone} hitSlop={4} style={styles.done}
          accessibilityLabel={vi?'Xong':'Done'}>
          {crowded?<Ionicons name="checkmark" size={23} color={palette.accent}/>:<Text style={{ color: palette.accent, fontWeight: '800' }}>{vi ? 'Xong' : 'Done'}</Text>}
        </Tap>
      </View>
      {reviewing&&<View style={styles.review} testID="queue-clear-review">
        <Text accessibilityRole="header" style={styles.reviewTitle}>
          {vi?`Xoá ${upcoming} bài sắp phát?`:`Clear ${upcoming} upcoming tracks?`}
        </Text>
        <Text style={styles.sub}>{vi?'Giữ bài đang nghe và các bài trước.':'Keep the current and earlier tracks.'}</Text>
        <View style={styles.reviewActions}>
          <Tap ref={cancelButton} accessibilityRole="button" onPress={dismissReview} style={[styles.tool,styles.reviewButton]}>
            <Text style={styles.toolText}>{vi?'Huỷ':'Cancel'}</Text>
          </Tap>
          <Tap accessibilityRole="button" accessibilityLabel={vi?`Xác nhận xoá ${upcoming} bài sau`:`Confirm clearing ${upcoming} upcoming tracks`}
            onPress={confirmClear} style={[styles.tool,styles.reviewButton,{backgroundColor:'#913449'}]}>
            <Text style={styles.toolText}>{vi?'Xoá các bài sau':'Clear upcoming'}</Text>
          </Tap>
        </View>
      </View>}
      {options&&!reviewing&&!setup&&<View style={styles.secondaryTools} testID="queue-extra-actions">
        <Tap onPress={() => {setOptions(false);void saveQueue()}} disabled={!queue.length||isSavingQueue}
          accessibilityLabel={vi?'Lưu playlist':'Save playlist'} accessibilityRole="button"
          accessibilityState={{busy:isSavingQueue}} style={styles.secondaryAction}>
          <Ionicons name="bookmark-outline" size={18} color={palette.accent}/>
          <Text style={styles.toolText}>{isSavingQueue?(vi?'Đang lưu…':'Saving…'):(vi?'Lưu playlist':'Save playlist')}</Text>
        </Tap>
        <QueueSessions onSwitch={()=>setOptions(false)}/>
        {upcoming>0&&<Tap onPress={requestClear} accessibilityRole="button" style={styles.secondaryAction}
          accessibilityLabel={vi?'Xem trước xoá '+upcoming+' bài sau':'Review clearing '+upcoming+' upcoming tracks'}>
          <Ionicons name="trash-outline" size={18} color="#eab6b7"/>
          <Text style={[styles.toolText,{color:'#f5c4c5'}]}>{vi?'Xoá các bài sau':'Clear upcoming'}</Text>
        </Tap>}
      </View>}

      {/* Keep the summary, return-to-current and Undo in the same row.
          Inserting a new row after a scroll used to move the target of a
          swipe by one track between pointer down and gesture activation. */}
      {!reviewing&&(!options||canUndo)&&<View style={styles.summary}>
        {!options&&returnDirection&&queue[queueIndex]?<Tap ref={returnButton} accessibilityRole="button" testID="queue-return-now"
          accessibilityLabel={vi?'Về bài hiện tại':'Back to current'}
          accessibilityHint={queue[queueIndex].title} style={styles.nowAnchor} onPress={returnToPlaying}>
          {!compactLabels&&<ArtworkImage trackId={queue[queueIndex].id} source={{uri:queue[queueIndex].artworkUrl}}
            fallbackSeed={queue[queueIndex].title} accessible={false} style={styles.anchorArt}/>}
          <View style={{minWidth:0,flex:1,gap:1}}>
            <Text numberOfLines={1} style={[styles.anchorState,{color:palette.accent}]}>
              {!compactLabels&&((isBuffering?(vi?'Đang mở':'Loading'):isPlaying?(vi?'Đang phát':'Playing'):(vi?'Bài hiện tại':'Current track'))+' · ')}
              {queueIndex+1}/{queue.length}
            </Text>
            <Text numberOfLines={1} style={[styles.rowTitle,{fontFamily}]}>{queue[queueIndex].title}</Text>
          </View>
          <Ionicons name={returnDirection==='up'?'arrow-up':'arrow-down'} size={17} color={palette.accent}/>
        </Tap>:<Text style={styles.sub}>{vi
          ? queueIndex + 1 + '/' + queue.length + ' · còn '+upcoming+' bài'
          : queueIndex + 1 + '/' + queue.length + ' · '+upcoming+' left'}</Text>}
        {undoRow || (canUndo && receipt && 'count' in receipt && !reviewing ? <Tap accessibilityRole="button" testID="queue-selection-undo"
          style={styles.shortcut} onPress={() => {
            if (!receipt.restore()) showToast(staleMessage);
            setReceipt(undefined);
          }}>
          <Ionicons name="arrow-undo" size={15} color={palette.accent}/>
          <Text style={styles.toolText}>{vi ? 'Hoàn tác xếp ' + receipt.count + ' bài' : 'Undo reorder (' + receipt.count + ')'}</Text>
        </Tap> : upcoming > 0 && <Text testID="queue-upcoming-duration" style={[styles.sub,{maxWidth:'48%',textAlign:'right'}]}>{duration}</Text>)}
      </View>}
      </>}

      {!showFind && !reviewing && !options && !setup && session}
      {!showFind && !reviewing && !options && !setup && suggestion}
      {!showFind && !reviewing && (!isOnline || skipped.length>0) &&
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
      {!options && hasPlayingBlend && !showFind && !reviewing && !setup &&
        <Tap testID="queue-live-jukebox" accessibilityRole="button"
          accessibilityLabel={isPlaying ? (vi ? 'Jukebox đang phát bản nối' : 'Jukebox is playing a blend')
            : (vi ? 'Jukebox đang tạm dừng' : 'Jukebox paused')}
          accessibilityHint={vi ? 'Mở các tùy chọn nối bài' : 'Open blend options'}
          style={[styles.shortcut, { minHeight:44, gap:8 }]} onPress={openPair}>
          <Ionicons name="git-merge-outline" size={15} color={palette.accent}/>
          <Text style={[styles.sub,{flex:1,color:'white'}]}>{isPlaying?(vi?'Jukebox · Đang phát bản nối':'Jukebox · Blend playing'):(vi?'Jukebox · Tạm dừng':'Jukebox · Paused')}</Text>
          <Ionicons name="chevron-forward" size={15} color={palette.accent}/>
        </Tap>}
      {options&&canOpenJukebox&&!showFind&&!reviewing&&!setup&&
        <Tap accessibilityRole="button" testID="queue-jukebox" style={[styles.shortcut,{minHeight:44,gap:9}]}
          onPress={()=>{setOptions(false);openPair()}}>
          <Ionicons name="git-merge-outline" size={17} color={palette.accent}/>
          <Text style={styles.toolText}>Jukebox</Text>
          <Text style={[styles.sub,{flex:1}]}>{vi?'Tự nối & nghe thử':'Auto blend & audition'}</Text>
          <Ionicons name="chevron-forward" size={16} color="white"/>
        </Tap>}
      {dj.enabled && !liveSet && !showFind && !reviewing && (options || !!dj.end) && <View style={{gap:4,marginBottom:6}}>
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
              ref={searchInput}
              autoFocus
              value={findText}
              onChangeText={text => { setFindText(text); setMatchCursor(0); }}
              onSubmitEditing={() => stepMatch(1)}
              blurOnSubmit={false}
              onKeyPress={e => {
                if (Platform.OS==='web') {
                  const key=e.nativeEvent as KeyboardEvent;
                  if (key.isComposing || key.keyCode===229 || key.altKey || key.metaKey || key.ctrlKey) return;
                  const step=key.key==='ArrowDown'?1:
                    key.key==='ArrowUp'||(key.shiftKey&&key.key==='Enter')?-1:0;
                  if (!step || !matches.length) return;
                  e.preventDefault();stepMatch(step);
                } else if (e.nativeEvent.key === 'Escape') {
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
            {!!findText && <Tap testID="queue-find-clear" accessibilityRole="button"
              accessibilityLabel={vi ? 'Xóa từ tìm' : 'Clear query'} style={styles.findButton}
              onPress={() => {setFindText('');setMatchCursor(0);searchInput.current?.focus();}}>
              <Ionicons name="close-circle" size={19} color={HOLYSIC_COLORS.textSecondary} />
            </Tap>}
            {undoRow}
            <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Đóng tìm trong hàng chờ' : 'Close queue search'}
              style={styles.findButton} onPress={closeFind}>
              {compactLabels?<Ionicons name="close" size={20} color={palette.accent}/>:
                <Text style={[styles.toolText,{color:palette.accent}]}>{vi ? 'Đóng' : 'Close'}</Text>}
            </Tap>
          </View>
          {!!query && <>
            <View style={styles.findBar}>
              <Text testID="queue-find-status" accessibilityLiveRegion="polite" style={[styles.sub, { flex: 1 }]}>
                {matches.length ? (compactLabels ? `${matchIndex + 1}/${matches.length}` :
                  vi ? `Kết quả ${matchIndex + 1}/${matches.length}` : `Match ${matchIndex + 1}/${matches.length}`) :
                  (vi ? 'Không có bài khớp' : 'No matching tracks')}
              </Text>
              {!shuffle && upcoming > 1 && matches.some(i => i > queueIndex) &&
                <Tap ref={selectButton} accessibilityRole="button" testID="queue-find-select" style={[styles.shortcut,styles.findSelect]}
                  accessibilityLabel={vi ? 'Chọn bài sau từ kết quả' : 'Select upcoming matches'}
                  onPress={() => selectUpcoming(findText)}>
                  <Ionicons name="checkmark-circle-outline" size={17} color={palette.accent}/>
                  {!compactLabels&&<Text style={styles.toolText}>{vi ? 'Chọn' : 'Select'}</Text>}
                </Tap>}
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
      {!showFind && !reviewing && !options && <View style={[styles.actions,compactLabels&&{gap:4}]}>
        {queue.length > 1 && (
          <Tap ref={findButton} accessibilityRole="button" accessibilityLabel={vi ? 'Tìm trong hàng chờ' : 'Find in queue'}
            style={styles.action} onPress={() => {setOptions(false);setSetup(false);setShowFind(true);}}>
            <Ionicons name="search" size={18} color="#FFF" />
            {!(largeText&&short)&&<Text style={styles.actionText}>{vi?'Tìm':'Find'}</Text>}
          </Tap>
        )}
        {upcoming > 1 && !shuffle && (
          <Tap ref={selectButton} testID="queue-select-upcoming" accessibilityRole="button"
            accessibilityLabel={vi ? 'Chọn bài sau' : 'Select upcoming'}
            onPress={() => selectUpcoming()}
            style={styles.action}>
            <Ionicons name="checkmark-circle-outline" size={18} color={palette.accent} />
            {!(largeText&&short)&&<Text style={styles.actionText}>{short ? (vi ? 'Chọn' : 'Select') : (vi ? 'Chọn bài sau' : 'Select upcoming')}</Text>}
          </Tap>
        )}
        <Sessions place="queue" labelOnly={crowded}/>
      </View>}

      </ScrollView>
      <QueueLift.Provider value={lift}>
      <FlatList
        ref={scrollRef}
        testID="queue-tracks"
        onLayout={event => { viewport.current.height = event.nativeEvent.layout.height; }}
        scrollEventThrottle={100}
        onScroll={({nativeEvent: {contentOffset, layoutMeasurement}}) => {
          const view=viewport.current;
          view.offset=contentOffset.y; view.height=layoutMeasurement.height;
          if(!view.ready)return;
          const edge=queueEdge(queueIndex,rowHeight,view.offset,view.height);
          updateDirection(edge);
          if(!showFind&&focused===undefined&&!currentBulk)
            rememberBrowse(edge?Math.max(0,view.offset/rowHeight):undefined);
        }}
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
        ListFooterComponent={<View style={{height:footer}} />}
        renderItem={({item, index: idx}) => {
          const current = idx === queueIndex;
          const past = idx < queueIndex;
          const lifted = dragFrom === idx;
          // Put the information distinguishing two performances before any
          // shared artist in a narrow row. The full identity remains spoken.
          const albumFirst = short && indexed[idx].sameArtist && !!item.album;
          const metadata = repeated.has(indexed[idx].title) || focused === idx
            ? [indexed[idx].duplicate && ('#' + (idx + 1)), albumFirst ? item.album : item.artist,
              albumFirst ? item.artist : item.album].filter(Boolean).join(' · ')
            : item.artist;
          const remove = () => {
            if (!current) edit(idx, undefined, keyboardTarget('queue-remove-'+idx) ? 'undo' : undefined);
          };
          const canPromote = !current && idx !== queueIndex + 1;
          const promote = () => {
            if (canPromote) edit(idx, idx < queueIndex ? queueIndex : queueIndex + 1);
          };
          const landing=arrival&&arrival.slot===idx&&arrival.queue===queue&&arrival.epoch===epoch&&
            arrival.token===queuePlaybackToken()&&dj.enabled&&isOnline&&isPlaying&&idx>queueIndex&&
            !showFind&&!reviewing&&!options&&dragFrom===null?arrival:undefined;
          const local = isLocalTrack(item);
          const saved = local || !!matchingDownload(item,downloads);
          // Keep edit controls usable offline. Only the artwork and song text
          // reflect availability; the matched edition remains legible.
          const unavailable = !canCountUpcoming(item,isOnline,downloads);
          const reason = unavailable ? queueUnavailableLabel(item,vi) : '';
          const edition = indexed[idx].duplicate ? '#' + (idx+1)
            : indexed[idx].sameArtist && item.album ? item.album : item.artist;
          return (
            <>
              {/* iOS list swipe: ← remove · → play this one next */}
              <SwipeRow
                disabled={dragFrom !== null || current}
                owner={owner} liveOwner={liveOwner} identity={String(idx)}
                readTurn={() => String(queuePlaybackToken())} closeLabel={vi ? 'Đóng' : 'Close'}
                haptic={haptic}
                radius={12}
                inset={0}
                leading={
                  !canPromote
                    ? []
                    : [
                        {
                          key: 'next',
                          icon: 'return-down-forward',
                          label: vi ? 'Phát tiếp' : 'Play Next',
                          color: SWIPE_COLORS.indigo,
                          onPress: promote,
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
                    onPress: remove,
                  },
                ]}
              >
                <View
                  style={[
                    styles.row, {height:rowHeight},narrow && {paddingLeft:4},
                    focused===idx && { borderColor: palette.accent, borderWidth: 1 },
                    current && { backgroundColor: palette.container + '66' },
                    lifted && { backgroundColor: '#24242F' },
                  ]}
                >
                  <Tap
                    onPress={() => { if(!current&&mayEdit()&&!swipedRecently()){rememberBrowse();jumpToQueueIndex(idx)} }}
                    testID={focused===idx ? "queue-focused-match" : "queue-row-"+idx}
                    accessibilityRole={current ? 'text' : 'button'}
                    accessibilityState={{selected:current}}
                    accessibilityLabel={[item.title, item.artist, item.album,
                      indexed[idx].duplicate && ('#' + (idx + 1)),
                      reason].filter(Boolean).join(' · ')}
                    accessibilityActions={canPromote ? [{name:'next', label:vi ? 'Phát tiếp' : 'Play Next'}] : []}
                    onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'next') promote(); }}
                    disabled={dragFrom !== null || current}
                    style={[styles.track,narrow && {gap:6}]}
                  >
                    <View style={!lifted && !current && (past || unavailable) && styles.quietArt}>
                      {landing&&<MiuQueueSleeve arrival={landing} motion={!!arrivalMotion} value={sleeve}/>}
                      <Animated.View style={landing?sleeveStyle:undefined}>
                        <ArtworkImage
                          trackId={item.id}
                          source={{ uri: item.artworkUrl }}
                          fallbackSeed={item.title}
                          style={compactLabels ? styles.smallArt : styles.art}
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
                          !lifted && !current && (past || unavailable) && focused!==idx && styles.quietTitle,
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
                          {unavailable ? [reason,edition].filter(Boolean).join(' · ') : metadata}
                        </Text>
                      </View>
                    </View>
                  </Tap>
                  {!current && <Tap
                    feedback="opacity"
                    accessibilityRole="button"
                    testID={'queue-remove-'+idx}
                    onPress={remove}
                    style={styles.iconBtn}
                    accessibilityLabel={vi ? `Xoá ${item.title} khỏi hàng chờ, vị trí ${idx+1}` : `Remove ${item.title} from queue, position ${idx+1}`}
                  >
                    <Ionicons name="close" size={17} color={HOLYSIC_COLORS.textSecondary} />
                  </Tap>}
                  {/* the grip: press and drag to move the song; VoiceOver gets up / down actions */}
                  <Grip
                    idx={idx}
                    create={grip}
                    handles={grips}
                    testID={'queue-grip-'+idx}
                    {...(Platform.OS === 'web' ? {
                      tabIndex: 0 as const,
                      'aria-valuemin': 1,
                      'aria-valuemax': queue.length,
                      'aria-valuenow': idx + 1,
                      'aria-valuetext': item.title + ', ' + (idx + 1) + '/' + queue.length,
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                        e.preventDefault();
                        const target = idx + (e.key === 'ArrowUp' ? -1 : 1);
                        if (target >= 0 && target < queue.length) edit(idx, target, target, true);
                      },
                    } : {})}
                    style={styles.grip}
                    accessible
                    accessibilityRole="adjustable"
                    accessibilityLabel={vi ? 'Kéo để sắp xếp' : 'Drag to reorder'}
                    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                    accessibilityValue={{min:1, max:queue.length, now:idx + 1, text:item.title + ', ' + (idx + 1) + '/' + queue.length}}
                    onAccessibilityAction={e => {
                      const target = idx + (e.nativeEvent.actionName === 'increment' ? -1 : 1);
                      edit(idx, target, target, true);
                    }}
                  >
                    <Ionicons
                      name="reorder-three"
                      size={22}
                      color={lifted ? palette.accent : HOLYSIC_COLORS.textMuted}
                    />
                  </Grip>
                </View>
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
  done: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  nowAnchor:{minHeight:44,flex:1,minWidth:104,flexDirection:'row',alignItems:'center',gap:7,paddingVertical:3,
    paddingHorizontal:8,borderRadius:13,backgroundColor:'rgba(255,255,255,0.09)'},
  anchorArt:{width:34,height:34,borderRadius:8},
  anchorState:{fontSize:11,fontWeight:'700'},
  secondaryTools:{flexDirection:'row',flexWrap:'wrap',gap:5,
    borderRadius:12,backgroundColor:'rgba(255,255,255,.06)',marginBottom:5,paddingHorizontal:4},
  secondaryAction:{flexDirection:'row',alignItems:'center',flexGrow:1,gap:7,minHeight:44,paddingHorizontal:8},
  rowUndo: {flexDirection:'row', alignItems:'center', justifyContent:'center', minHeight:44, gap:6, flexShrink:1},
  shortcut: {flexDirection:'row', alignItems:'center', minHeight:44, gap:4, flexShrink:1},
  summary: { flexDirection:'row', alignItems:'center', flexWrap:'wrap', justifyContent:'space-between', minHeight:44,alignContent:'center',
    columnGap:8, marginBottom:2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap:10, justifyContent:'flex-start',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor:'rgba(255,255,255,0.14)', marginBottom:4 },
  action: { flexDirection:'row', alignItems:'center', justifyContent:'center',
    minHeight:44, minWidth:44, gap:5, flexShrink:1, paddingVertical:4, paddingHorizontal:5 },
  actionText: { flexShrink:1, fontSize:13, color:'#FFF', fontWeight:'600' },
  sub: { color: HOLYSIC_COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  tools: { flexDirection: 'row', flexWrap:'wrap', gap: 8, marginBottom: 10 },
  headBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 5,
    borderRadius: 19,
    justifyContent: 'center',
  },
  tool: {
    minHeight:44,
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
  recoveryAction: { alignSelf:'flex-start', minHeight:44 },
  djButton:{borderRadius:13,minHeight:44},
  review:{gap:6,marginTop:4,marginBottom:6,padding:10,
    borderRadius:14,backgroundColor:'rgba(248,113,113,.105)',borderWidth:StyleSheet.hairlineWidth,borderColor:'#f1aaac4b'},
  reviewTitle:{fontSize:15,fontWeight:'800',color:'#fff5f5'},
  reviewActions:{flexDirection:'row',flexWrap:'wrap',gap:6,marginTop:1},
  reviewButton:{minHeight:44,justifyContent:'center'},
  matchDetails:{ color:"#FFF", fontSize:14, fontWeight:"600", paddingBottom:10 },
  findPanel: { borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 10, marginBottom: 8 },
  findBar: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  findSelect: { minWidth:44, minHeight:44 },
  quietArt: { opacity:.57 },
  quietTitle: { color:HOLYSIC_COLORS.textSecondary },
  findField: { flex: 1, minWidth: 0, minHeight: 44, color: '#FFF', paddingVertical: 7, fontSize: 16,
    ...(Platform.OS === 'web' ? {outlineWidth: 0} : {}) },
  findButton: { height: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  mutedButton: { opacity: 0.35 },
  toolText: { flexShrink: 1, color: '#FFF', fontSize: 12.5, fontWeight: '700' },
  track: {flex:1, minWidth:0, height:'100%', flexDirection:'row', alignItems:'center', gap:8},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    borderRadius: 14,
  },
  smallArt: {width:34,height:34,borderRadius:8},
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
    ...(Platform.OS === 'web' ? {outlineOffset:-3, borderRadius:8} : {}),
    width: 44,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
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
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
