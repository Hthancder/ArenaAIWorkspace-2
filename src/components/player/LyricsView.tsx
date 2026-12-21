import type {VocalTail,CoverEnd} from '../../services/playback/playerLook';
import {Reprise} from './Reprise';
import type {CurtainReading} from './LyricCurtain';
import {CoverEnding,useClosing} from './Ending';
import {lyricTailTiming} from '../../services/playback/ending';
import { LyricTime, QuietLyrics, LineMotion, MovingWord, useSingingVoices } from './LyricMotion';
import { useLyricFont } from './lyricFonts';
import { isWordMotion, lyricType, newEffects, phraseMotionDuration, voicePair, vocalLayout, type LineTransition } from '../../services/lyrics/lyricStyle';
import { LyricStyleSheet } from './LyricStyleSheet';
import { TextInkLine } from './TextInkLine';
// Synchronized Word-by-Word & Line-Synced Glowing Lyrics View — ported from LyricsScreen.kt & LyricsGlowLine.kt

import { LyricsFinder, lyricTarget } from './LyricsFinder';
import { PipButton } from './PipButton';
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextStyle,
  useWindowDimensions,
  View,
} from 'react-native';
import { privateDeviceTrack } from '../../services/audio/devicePlayback';
import { lyricsAvailability } from './lyricsAvailability';
import { t } from '../../constants/i18n';
import {
  liveLyricsEffect,
  LyricsEffect,
  LyricsSize,
} from '../../constants/preferences';
import { LyricLine, LyricWord } from '../../types/music';
import { HOLYSIC_COLORS } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import { useOfflineTask } from '../download/useOfflinePlan';
import { inFlight } from '../../services/download/offlinePlan';
import { storedLyricsInfo, useStoredLyrics } from '../../services/lyrics/lyricsStore';
import { openLyricsEditor, providerLabel } from './LyricsEditor';
import { wordSep } from '../../services/lyrics/lyricWords';
import { PlaybackClock } from '../../services/audio/playbackClock';
import { AppActivity, useAppActive, useOnScreen } from '../../services/appActivity';
import { luminance, spectrumColor } from '../../theme/colorMath';
import { inkFor } from '../../services/ui/signature';
import { Tap } from '../ui/Tap';
import { fmtOffset, LyricsOffsetPanel, type useOffsetPanel } from './LyricsOffsetPanel';
import { perfCount } from '../../services/perfProbe';
import { LyricClock, useActiveLyricIndex } from '../../services/lyrics/lyricClock';
import { currentReadingPlace, readingLineAt, readScrollOffset, type LyricReadingPlace } from '../../services/lyrics/readingPlace';
import { Tilt } from '../../services/motion/tilt';
import { useTilt } from '../motion/TiltLayers';
import { cleanHides, minimalHas } from '../../constants/preferences';

// a fresh key per lyrics object (re-fetched lyrics re-mount the list, so every line re-measures)
const lyricsKeys = new WeakMap<object, string>();
let lyricsSeq = 0;
function lyricsKey(l: object | null | undefined): string {
  if (!l) return 'none';
  let k = lyricsKeys.get(l);
  if (!k) {
    k = `lyr-${++lyricsSeq}`;
    lyricsKeys.set(l, k);
  }
  return k;
}

export type ReaderTransport = {
  seek: (seconds: number) => void;
  follow?: { go: () => void; line?: string };
};
type ReaderControls = {
  active: boolean;
  place: React.RefObject<LyricReadingPlace | undefined>;
  resetOnSeek: React.RefObject<(() => void) | undefined>;
  dock: (transport: ReaderTransport) => React.ReactNode;
  toggle: () => void;
  minimize: () => void;
};
export const LyricsView: React.FC<{
  reader: ReaderControls;
  offsetPanel: ReturnType<typeof useOffsetPanel>;
  ending?: boolean; vocalTail?: VocalTail; coverEnd?: CoverEnd; curtainAt?:number|null; curtainReading?:CurtainReading;
  toolsRequest?: number; mode?: 'editorial' | 'poetry' | 'stage'; motion?:boolean;
}> = ({reader, offsetPanel, mode, toolsRequest, ending, vocalTail, coverEnd,curtainAt,curtainReading,motion}) => {
  perfCount('render:LyricsView');
  const {
    lyrics,
    isLoadingLyrics,
    reloadLyrics,
    currentTrack,
    seekTo,
    darkPalette: palette,
    prefs,
    haptic,
    lyricsOffsetSec,
    nudgeLyricsOffset,
    isPlaying,
    isOnline,
    isPlayerOpen,
    queuePlaybackToken,
    isBuffering,
    durationSec,
    ambient,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const effect = effectOf(prefs.lyricsEffect);
  // depth on the lyrics page: the sung line floats in front (Settings › Motion effects)
  const [picker, setPicker] = useState(false);
  const onScreen = useOnScreen();
  const seen = onScreen && !picker;
  const clockIndex = useActiveLyricIndex(seen);
  const quiet=ambient.reduceMotion||ambient.lowPower||prefs.motionFx==='off'||motion===false;
  const lyricsTilt = useTilt(!picker && !quiet && prefs.motionLyrics !== false && !!lyrics?.synced && isPlayerOpen);
  useStoredLyrics();
  const lyricStep = useOfflineTask(currentTrack?.id ?? '')?.parts.lyrics;
  const addingLyrics = inFlight(lyricStep) && !lyrics?.lines.length;
  const stored = storedLyricsInfo(currentTrack);
  const sourceEditor=useRef<View>(null);
  const openEditor = (tab?: 'search' | 'write' | 'copy', fromSource=false) => {
    if (!currentTrack) return;
    haptic('selection');
    const owner=queuePlaybackToken();
    openLyricsEditor(currentTrack,tab,fromSource&&Platform.OS==='web'?()=>{
      if(queuePlaybackToken()===owner&&document.activeElement===document.body)sourceEditor.current?.focus?.();
    }:undefined);
  };
  const previousRequest=React.useRef(toolsRequest);
  useEffect(()=>{
    if(toolsRequest && previousRequest.current!==toolsRequest)setPicker(true);
    previousRequest.current=toolsRequest;
  },[toolsRequest]);
  useEffect(() => { if (!isPlayerOpen) setPicker(false); }, [isPlayerOpen]);
  const styleTrigger = useRef<View>(null);
  const styleOwner = useRef<number | null>(null);
  const closeStyle = () => {
    const owner = styleOwner.current;
    styleOwner.current = null;
    setPicker(false);
    if (owner !== null && Platform.OS === 'web') requestAnimationFrame(() => {
      if (queuePlaybackToken() === owner) (styleTrigger.current ?? toolsTrigger.current)?.focus();
    });
  };
  const panel = picker && <LyricsPicker onClose={closeStyle} scopedMotion={motion!==false}/>;
  const type = lyricType(prefs, currentTrack?.id);
  const ownSize=!!prefs.lyricPoints || !!(currentTrack && prefs.songLyricTypes?.['song:'+currentTrack.id]?.size);
  const fontSize=ownSize?type.size:Math.round(type.size*(mode==='stage'?1.36:mode==='poetry'?1.21:mode==='editorial'?1.14:1));
  const size = {font:fontSize,line:Math.round(fontSize*(mode==='poetry'?1.55:1.4))};
  const voices = useMemo(() => vocalLayout(lyrics?.lines ?? []), [lyrics]);

  const token = queuePlaybackToken();
  const place = () => currentReadingPlace(reader.place.current, lyrics, token);
  const savedPlace = place();
  const scrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const {fontFamily} = useLyricFont(mode==='poetry'&&type.family==='app'?'serif':type.family, prefs.fontStyle);

  // Follow the singer: the active line glides to ~⅓ from the top, measured from the real line
  // positions (wrapped lines included). Scrolling by hand pauses the follow for a few seconds,
  // like Music, so you can read ahead without being yanked back.
  //
  // Positions are kept per line id and only ever filled by the lines' own layout events — never
  // guessed. (A guess of "index × row height" is what threw the view into the margins: wrapped
  // lines are taller, and re-fetched lyrics with identical rows don't report their layout again.)
  // The list is re-mounted for every new lyrics object, so each one measures itself afresh.
  const lineYs = useRef(new Map<string, number>());
  const lineHs = useRef(new Map<string, number>());
  const fitK = useRef(new Map<string, number>());
  const [, setFitVer] = useState(0);
  // a new text size: measured afresh
  const sizeKey = JSON.stringify([size.font, size.line, fontFamily, effect, mode]);
  const fitFor = useRef(sizeKey);
  if (fitFor.current !== sizeKey) {
    fitFor.current = sizeKey;
    fitK.current = new Map();
  }
  const viewH = useRef(0);
  const viewW = useRef(0);
  const reflowUntil = useRef(0);
  const handUntil = useRef(savedPlace ? Infinity : 0);
  const pendingFollow = useRef(false);
  const pendingRead = useRef(!!savedPlace);
  const readFrame = useRef<number | undefined>(undefined);
  // where our own scrollTo is heading — any other movement is the user (finger, wheel, trackpad)
  const autoScroll = useRef({ from: 0, y: 0, until: 0 });
  const lastY = useRef(0);
  const [detached, setDetached] = useState(!!savedPlace && !!lyrics?.synced);
  const [padB, setPadB] = useState(90);
  // a narrow toolbar (phones, the landscape column): the delay chip drops its ± buttons (the
  // panel it opens has finer steps) so the lyrics source keeps its name
  const [barW, setBarW] = useState(0);
  const roomyBar = barW === 0 || barW >= 434;
  // The tools take their own row, never the first line of the verse.
  // Keep the toolbar and transport anchored while the verse reflows.
  const {fontScale}=useWindowDimensions();
  const compactTools = reader.active || !!mode || fontScale>1.18 ||
    (barW > 0 && barW < 434) ||
    (!!prefs.playerMinimal && !minimalHas(prefs.minimalShow, 'lyricsTools'));
  const compactSource = compactTools && barW > 0 && barW < 300;
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsTrigger=useRef<View>(null);
  const finderTrigger=useRef<View>(null);
  // the delay panel (any value: steps, typed, or tap when a line starts)
  const offsetOpen = !!offsetPanel.active;
  useEffect(()=>{if(!compactTools)setToolsOpen(false)},[compactTools]);
  const closeTools=(focus=false)=>{
    setToolsOpen(false);
    if(focus&&Platform.OS==='web')requestAnimationFrame(()=>toolsTrigger.current?.focus());
  };
  const toolKeys=Platform.OS==='web'?{
    onKeyUp:(e:React.KeyboardEvent)=>{
      if(e.key!=='Escape'||!toolsOpen)return;
      e.preventDefault();
      e.stopPropagation();
      closeTools(true);
    },
  }:{};
  const listKey = lyricsKey(lyrics) + sizeKey;
  const [finder, setFinder] = useState<{ key: string; token: number } | null>(null);
  const [reading, setReading] = useState(savedPlace?.within === null ? savedPlace.index : -1);
  const closeFinder=()=>{
    const owner = finder?.token;
    setFinder(null);
    if(Platform.OS==='web' && owner!==undefined)requestAnimationFrame(()=>{
      if(queuePlaybackToken()===owner)finderTrigger.current?.focus();
    });
  };
  useEffect(() => {
    setFinder(null);
    setToolsOpen(false);
  }, [listKey, token, currentTrack?.id, isPlayerOpen, isLoadingLyrics]);
  // new lyrics: follow as soon as the active line has measured itself. Decided during render (not
  // in an effect) so it can't run after — and wipe — the first layout events. Positions are stored
  // under "<lyrics key>|<line id>", so nothing measured for other lyrics is ever used.
  const seenKey = useRef('');
  if (seenKey.current !== listKey) {
    seenKey.current = listKey;
    handUntil.current = savedPlace ? Infinity : 0;
    pendingRead.current = !!savedPlace;
    pendingFollow.current = !savedPlace;
    if (lineYs.current.size > 3000) {
      lineYs.current = new Map();
      lineHs.current = new Map();
    }
  }

  // plain (untimed) lyrics have no "current line": no highlight, no follow — like Music
  const timed = !!lyrics?.synced;
  const activeLyricIndex = timed ? clockIndex : -1;
  const activeRef = useRef(activeLyricIndex);
  activeRef.current = activeLyricIndex;
  const lyricsRef = useRef(lyrics);
  lyricsRef.current = lyrics;
  const keyRef = useRef(listKey);
  keyRef.current = listKey;
  const focusGroup = useRef(-1);
  const moveTo = (y: number, animated: boolean) => {
    autoScroll.current = { from: lastY.current, y, until: Date.now() + 900 };
    scrollRef.current?.scrollTo({y, animated});
  };
  const follow = (animated: boolean, idx = activeRef.current) => {
    const ls = lyricsRef.current?.lines;
    animated = animated && !quiet;
    if (!ls || !scrollRef.current) return;
    if (idx < 0) {
      // before the first line: the top
      moveTo(0,animated);
      pendingFollow.current = false;
      return;
    }
    const y = ls[idx] ? lineYs.current.get(`${keyRef.current}|${ls[idx].id}`) : undefined;
    if (y === undefined || viewH.current <= 0) {
      // not measured yet: wait for that line's layout instead of guessing
      pendingFollow.current = true;
      return;
    }
    pendingFollow.current = false;
    // ~⅓ from the top — but a tall (long, wrapped) line rises higher so all of it fits below
    const h = lineHs.current.get(`${keyRef.current}|${ls[idx].id}`) ?? 0;
    const first = focusGroup.current;
    const top = idx===activeRef.current && first < idx && ls[first]
      ? lineYs.current.get(`${keyRef.current}|${ls[first].id}`) : undefined;
    const groupRoom = top === undefined ? 0 : y - top + 8;
    const anchor = Math.min(Math.max(viewH.current * 0.3, groupRoom), Math.max(8, viewH.current - h - 16));
    moveTo(Math.max(0, y - anchor),animated);
  };
  // One re-anchor per measured layout, not a second playback clock. The row
  // identity survives collapsing the reader, opening Queue, or minimizing.
  const scheduleRead = () => {
    if (readFrame.current!==undefined || !pendingRead.current || !isPlayerOpen) return;
    readFrame.current=requestAnimationFrame(()=>{
      readFrame.current=undefined;
      if (!pendingRead.current || !AppActivity.isActive() || queuePlaybackToken()!==token ||
          keyRef.current!==listKey || lyricsRef.current!==lyrics || !viewH.current) return;
      const current=place(), line=current?.lyrics.lines[current.index];
      const key=line?`${listKey}|${line.id}`:'';
      const top=lineYs.current.get(key);
      if (!current || top===undefined) return;
      handUntil.current=Infinity;
      pendingRead.current=false;
      pendingFollow.current=false;
      if(current.within===null)follow(false,current.index);
      else moveTo(readScrollOffset(top,current.within,lineHs.current.get(key)),false);
    });
  };
  const readRowMeasured=(idx:number, beforeY:number|undefined, beforeH:number|undefined, y:number, h:number)=>{
    if(place()?.index!==idx)return;
    // The scroll footer can resize the viewport before the rows finish
    // wrapping. A later measured move of the anchor supersedes that pass.
    if(pendingRead.current || (beforeY!==undefined&&Math.abs(beforeY-y)>1) ||
        (beforeH!==undefined&&Math.abs(beforeH-h)>1)){
      pendingRead.current=true;
      scheduleRead();
    }
  };
  const forgetPlace = () => {
    if(place())reader.place.current=undefined;
    if(readFrame.current!==undefined){cancelAnimationFrame(readFrame.current);readFrame.current=undefined;}
    pendingRead.current=false;
    handUntil.current=0;
    setReading(-1);
    setDetached(false);
  };
  useEffect(()=>()=>{if(readFrame.current!==undefined)cancelAnimationFrame(readFrame.current);},[]);
  React.useLayoutEffect(()=>{
    const reset=()=>{
      forgetPlace();
      if(timed)follow(false);
    };
    reader.resetOnSeek.current=reset;
    return ()=>{if(reader.resetOnSeek.current===reset)reader.resetOnSeek.current=undefined;};
  });

  // under the video full screen or an editor nobody sees the list: the sung line still lights
  // up only when seen, and the follow catches up in one jump the moment it is uncovered
  const allowEnding = !!ending && seen && !quiet && !detached && !finder &&
    !offsetOpen && prefs.motionLyrics!==false && (!lyrics || lyrics.trackId===currentTrack?.id);
  const emptyEnd=allowEnding && !lyrics?.lines.length && !isLoadingLyrics && coverEnd && coverEnd!=='auto'
    ? coverEnd : 'off';
  const emptyClosing=useClosing(emptyEnd!=='off',isPlaying&&!isBuffering,durationSec,String(token));
  const singing = useSingingVoices(voices, activeLyricIndex, lyricsOffsetSec, isPlaying&&!isBuffering, seen);
  focusGroup.current = singing[0] ?? activeLyricIndex;
  const tail=useMemo(()=>ending && vocalTail!=='off' && vocalTail!=='curtain' && !isLoadingLyrics
    ? lyricTailTiming(lyrics,currentTrack,lyricsOffsetSec,durationSec) : null,
    [ending,vocalTail,isLoadingLyrics,lyrics,currentTrack,lyricsOffsetSec,durationSec]);
  const lastLead=tail?.line??-1;
  const transition = quiet || detached || !seen || !isPlaying || isBuffering ||
    offsetOpen || !!finder || lyrics?.trackId!==currentTrack?.id ? 'none' : prefs.lyricTransition;
  // Both halves of a duet can start at the same timestamp. Tempo belongs to
  // the vocal cue, not the array of lyric rows.
  const phrase = voices.cues[activeLyricIndex] ?? -1;
  const phraseStart=voices.cueStarts[phrase];
  const transitionMs=phraseMotionDuration(phraseStart,voices.cueStarts[phrase+1],PlaybackClock.rate());
  const cueStart=phraseStart===undefined?undefined:phraseStart+lyricsOffsetSec;
  const wasSeen = useRef(seen);
  useEffect(() => {
    const revealed = !wasSeen.current;
    wasSeen.current = seen;
    if (!seen) return;
    if (revealed && pendingRead.current) scheduleRead();
    if (!timed || Date.now() < handUntil.current) return;
    if (detached) setDetached(false);
    // Returning to a later verse should not scroll through all the skipped
    // verses. Nor should a dense run of cues keep cancelling a longer glide.
    follow(!revealed && transitionMs >= 220);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen,activeLyricIndex]);
  // Reading ahead in the expanded lyrics is deliberate: never time the
  // listener out. Explicit seeks or a fresh recording follow vocals again.
  const holdUntil = () => reader.active || place() ? Infinity : Date.now() + 4000;
  useEffect(() => {
    if (timed && !reader.active && handUntil.current === Infinity && !place()) {
      handUntil.current = 0;
      setDetached(false);
      follow(false);
    } else if (reader.active && handUntil.current > Date.now()) {
      handUntil.current = Infinity;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader.active, timed]);
  React.useLayoutEffect(() => {
    const current=place();
    if(readFrame.current!==undefined){cancelAnimationFrame(readFrame.current);readFrame.current=undefined;}
    handUntil.current=current ? Infinity : 0;
    pendingRead.current=!!current;
    setDetached(!!current&&timed);
    setReading(current?.within===null ? current.index : -1);
    if(current)scheduleRead();
    // Another occurrence can start on the same first line. Don't wait for
    // a lyric-clock index change to leave the previous occurrence's scroll.
    else if(timed&&isPlayerOpen)follow(false);
    // Layout repairs use the exact revision/turn, never an elapsed clock tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey, token, isPlayerOpen]);
  // A wheel gesture can land while the pane is growing. React Native Web
  // sends no drag start for it. Only lift the reflow guard; the scroll
  // itself still has to move the lyrics before follow can be suspended.
  React.useLayoutEffect(() => {
    if (Platform.OS !== 'web' || !isPlayerOpen) return;
    const node = scrollRef.current?.getScrollableNode() as HTMLElement | undefined;
    const intentional = (event: WheelEvent) => {
      if (!event.deltaY || event.ctrlKey || event.shiftKey) return;
      reflowUntil.current=0;
      if(reader.active || place())pendingRead.current=false;
    };
    node?.addEventListener('wheel', intentional, { passive: true });
    return () => node?.removeEventListener('wheel', intentional);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader.active, isPlayerOpen, token, listKey]);
  // Compact lyrics still resume their follow after four seconds.
  useEffect(() => {
    if (!timed || !detached || reader.active || handUntil.current===Infinity) return;
    const t = setInterval(() => {
      if (Date.now() >= handUntil.current) {
        setDetached(false);
        follow(true);
      }
    }, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timed, detached, reader.active]);
  const backToSinger = () => {
    haptic('selection');
    forgetPlace();
    follow(true);
  };

  // stable row callbacks (rows are memoized: a line change re-renders only the rows it touches)
  const rowCtx = useRef({ listKey, seekTo, haptic, lyricsOffsetSec, follow, forgetPlace, readRowMeasured });
  rowCtx.current = { listKey, seekTo, haptic, lyricsOffsetSec, follow, forgetPlace, readRowMeasured };
  // a line taller than the whole lyrics view (a long verse in big type on a small pane) would be
  // cut wherever it scrolls: it gets a smaller type, just enough to fit (once; never below 70%)
  const fitTall = useCallback((key: string, h: number) => {
    const room = viewH.current - 24;
    if (room > 80 && h > room && !fitK.current.has(key)) {
      fitK.current.set(key, Math.max(0.7, (room / h) * 0.98));
      setFitVer((n) => n + 1);
    }
  }, []);
  const onRowLayout = useCallback(
    (id: string, idx: number, y: number, h: number) => {
      const key = `${rowCtx.current.listKey}|${id}`;
      const oldH = lineHs.current.get(key);
      const oldY = lineYs.current.get(key);
      // a line taller than the whole lyrics view (a long verse in big type on a small pane) would be
      // cut wherever it scrolls: it gets a smaller type, just enough to fit (once; never below 70%)
      fitTall(key, h);
      lineYs.current.set(key, y);
      lineHs.current.set(key, h);
      rowCtx.current.readRowMeasured(idx,oldY,oldH,y,h);
      // the line we were waiting for has its place now
      if (pendingFollow.current && idx === activeRef.current && Date.now() >= handUntil.current)
        rowCtx.current.follow(false);
      // the sung line grew (it wrapped, or a long line became the active one): keep it in view
      else if (
        idx === activeRef.current &&
        oldH !== undefined &&
        Math.abs(oldH - h) > 6 &&
        Date.now() >= handUntil.current
      )
        rowCtx.current.follow(true);
    },
    [fitTall]
  );
  const onRowPress = useCallback((line: LyricLine) => {
    const c = rowCtx.current;
    if (queuePlaybackToken() !== token || c.listKey !== listKey || currentTrack?.isLive) return;
    const at = Math.max(0, line.startSec + c.lyricsOffsetSec);
    if (!Number.isFinite(at) || (durationSec > 0 && at >= durationSec)) return;
    c.haptic('selection');
    c.forgetPlace();
    c.seekTo(at);
    // Tapping the already active line doesn't change the clock index.
    if (lyricsRef.current?.lines[activeRef.current] === line) c.follow(false);
  }, [queuePlaybackToken, token, listKey, currentTrack?.isLive, durationSec]);

  // Keep the sheet and its captured track mounted through automatic track changes.
  if (picker && (isLoadingLyrics || !lyrics?.lines.length)) {
    return <QuietLyrics.Provider value={quiet}><View style={styles.container}>{panel}</View></QuietLyrics.Provider>;
  }
  if (isLoadingLyrics || addingLyrics) {
    return (
      <View style={styles.centerBox}>
        <ActivityIndicator size="large" color={palette.accent} />
        <Text style={[styles.helperText, { fontFamily }]} testID={addingLyrics ? 'offline-lyrics-pending' : undefined}>
          {addingLyrics ? (lyricStep === 'queued' ? (vi?'Đang chờ tải lời…':'Lyrics queued…') :
            (vi?'Đang tải lời…':'Downloading lyrics…')) : privateDeviceTrack(currentTrack)||!isOnline ? (vi?'Đang đọc lời trên máy…':'Checking lyrics on this device…') : t(prefs.language, 'searchingLyrics')}
        </Text>
      </View>
    );
  }

  if (!lyrics || lyrics.lines.length === 0) {
    const live = !!currentTrack?.isLive;
    return (
      <View style={styles.emptyViewport}>
      <ScrollView
        testID="player-empty-lyrics-scroll"
        style={styles.emptyViewport}
        contentContainerStyle={styles.emptyContent}
        keyboardShouldPersistTaps="handled"
      >
        <Ionicons
          name={live ? 'radio-outline' : 'musical-notes-outline'}
          size={44}
          color={HOLYSIC_COLORS.textMuted}
        />
        <Text style={[styles.helperText, { fontFamily }]}>
          {lyricsAvailability({live,disabled:stored?.kind==='none',device:privateDeviceTrack(currentTrack),online:isOnline},vi)}
        </Text>
        {!live && currentTrack && (
          <View style={styles.emptyActions}>
            {stored?.kind !== 'none' && isOnline && !privateDeviceTrack(currentTrack) && (
              <Tap
                onPress={() => {
                  haptic('light');
                  reloadLyrics();
                }}
                style={[styles.retryBtn, { borderColor: palette.accent + '55' }]}
                accessibilityRole="button"
              >
                <Ionicons name="refresh" size={15} color={palette.accent} />
                <Text style={[styles.retryText, { color: palette.accent }]}>
                  {vi ? 'Tìm lại' : 'Search again'}
                </Text>
              </Tap>
            )}
            <Tap testID="lyrics-copy-open" accessibilityRole="button"
              onPress={() => openEditor('copy')} style={[styles.retryBtn, { borderColor: palette.accent }]}>
              <Ionicons name="copy-outline" size={15} color={palette.accent}/>
              <Text style={[styles.retryText, {color: palette.accent}]}>
                {vi ? 'Lấy lời từ bài khác' : 'Copy from another song'}
              </Text>
            </Tap>
            <Tap
              onPress={() => openEditor(privateDeviceTrack(currentTrack)||!isOnline ? 'write' : undefined)}
              style={[
                styles.retryBtn,
                { borderColor: palette.accent, backgroundColor: palette.accent + '22' },
              ]}
              accessibilityRole="button"
            >
              <Ionicons name="create-outline" size={15} color={palette.accent} />
              <Text style={[styles.retryText, { color: palette.accent }]}>
                {privateDeviceTrack(currentTrack)||!isOnline ? (vi?'Soạn hoặc nhập lời':'Write or import lyrics') : stored?.kind === 'none'
                  ? vi
                    ? 'Chọn lời'
                    : 'Choose lyrics'
                  : vi
                    ? 'Chọn / nhập lời'
                    : 'Find or write lyrics'}
              </Text>
            </Tap>
          </View>
        )}
      </ScrollView>
      {emptyEnd!=='off' && <CoverEnding sheet effect={emptyEnd} value={emptyClosing}/>}
      </View>
    );
  }

  const baseAlign =
    mode==='editorial'?'left':mode?'center':prefs.lyricsPosition === 'CENTER'
      ? 'center'
      : prefs.lyricsPosition === 'RIGHT'
        ? 'right'
        : 'left';

  const lastLine=lyrics.lines[lastLead];
  const lastKey=lastLine ? listKey+'|'+lastLine.id : '';
  const minorToolsVisible=compactTools&&toolsOpen&&!offsetOpen;
  const syncLabel=lyricsOffsetSec===0
    ? '0s'
    : Math.abs(lyricsOffsetSec)>=60 ? fmtOffset(lyricsOffsetSec).replace(/\.\d+$/,'')
    : (lyricsOffsetSec>0?'+':'')+lyricsOffsetSec.toFixed(Math.round(Math.abs(lyricsOffsetSec)*1000)%100?2:1)+'s';
  const openSync=()=>{
    haptic('selection');
    closeTools();
    offsetPanel.toggle(isPlaying,lyricsOffsetSec);
  };
  const openStyle=()=>{
    haptic('selection');
    closeTools();
    styleOwner.current=token;
    setPicker(true);
  };
  return (
    <QuietLyrics.Provider value={quiet}>
    <View style={styles.container}>
      {panel}
      <View style={styles.container} {...toolKeys}>
      <View
        testID="lyrics-toolbar"
        style={[styles.toolbar,compactTools&&styles.toolbarCompact,reader.active&&{paddingHorizontal:0}]}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          if (Math.abs(w - barW) > 4) setBarW(w);
        }}
      >
        {reader.active && (
          <Tap onPress={()=>{closeTools();reader.minimize()}} style={styles.readerButton} accessibilityRole="button"
            accessibilityLabel={vi ? 'Thu nhỏ trình phát' : 'Close the player'}>
            <Ionicons name="chevron-down" size={22} color="#fff"/>
          </Tap>
        )}
        <Tap
          ref={sourceEditor}
          onPress={()=>{closeTools();openEditor(undefined,true)}}
          testID="lyrics-source-editor"
          style={[styles.providerBadge,(!roomyBar&&!compactTools||compactSource)&&styles.providerTight,
            compactTools&&styles.providerFlex]}
          accessibilityRole="button"
          accessibilityLabel={vi ? 'Đổi hoặc sửa lời bài hát' : 'Change or edit the lyrics'}
          accessibilityHint={(vi?'Nguồn lời: ':'Lyric source: ')+providerLabel(lyrics,vi)}
        >
          <Ionicons
            name={
              lyrics.origin === 'override'
                ? 'person-circle-outline'
                : stored?.kind === 'saved' || lyrics.origin === 'saved'
                  ? 'cloud-done-outline'
                  : 'sparkles'
            }
            size={12}
            color={palette.accent}
          />
          {(!compactSource||fontScale<1.3)&&<Text numberOfLines={1} testID="lyrics-source-label"
            style={[styles.providerText, { color: palette.accent }]}>
            {compactSource&&barW<268 ? (vi?'Lời':'Lyrics') : providerLabel(lyrics, vi)}
            {compactSource||cleanHides(prefs.cleanHide, 'lyricsKind')
              ? ''
              : lyrics.wordSynced
                ? vi
                  ? ' · Từng chữ'
                  : ' · Word'
                : lyrics.synced
                  ? ''
                  : vi
                    ? ' · Lời thường'
                    : ' · Plain'}
          </Text>}
          <Ionicons name="chevron-down" size={11} color={palette.accent} style={{ opacity: 0.8 }} />
        </Tap>

        <Tap ref={finderTrigger} testID="lyrics-find-open"
          onPress={() => {
            haptic('selection');
            closeTools();
            setFinder({ key: listKey, token: queuePlaybackToken() });
          }}
          hitSlop={6}
          style={compactTools?[styles.readerButton,styles.compactIcon]:[styles.alignBtn,styles.findBtn]}
          accessibilityRole="button"
          accessibilityLabel={vi ? 'Tìm trong lời' : 'Find in lyrics'}>
          <Ionicons name="search-outline" size={17} color="#FFF" />
        </Tap>
        {compactTools && (
          <Tap ref={toolsTrigger} testID="lyrics-tools-toggle"
            hitSlop={2}
            onPress={() => {
              haptic('selection');
              setToolsOpen(open=>!open);
            }}
            style={[styles.readerButton,styles.compactIcon,minorToolsVisible&&styles.toolsChosen]}
            accessibilityRole="button" accessibilityState={{expanded:minorToolsVisible}}
            aria-expanded={minorToolsVisible} aria-controls={minorToolsVisible?'lyrics-tools-tray':undefined}
            accessibilityLabel={vi?'Công cụ lời: đồng bộ, hiệu ứng, căn lề':'Lyrics tools: sync, effect, alignment'}>
            <Ionicons name="options-outline" size={19} color={minorToolsVisible?palette.accent:'#FFF'} />
            {lyrics.synced&&lyricsOffsetSec!==0&&<View style={[styles.toolsDot,{backgroundColor:palette.accent}]}/>}
          </Tap>
        )}

        {!compactTools && lyrics.synced && (
          <View style={[styles.offsetGroup, !roomyBar && styles.offsetGroupTight]}>
            {roomyBar && (
              <Tap
                feedback="opacity"
                onPress={() => nudgeLyricsOffset(-500)}
                hitSlop={6}
                style={styles.offsetBtn}
                accessibilityLabel={vi ? 'Lời sớm hơn 0,5 giây' : 'Lyrics 0.5s earlier'}
              >
                <Ionicons name="remove" size={14} color="#FFF" />
              </Tap>
            )}
            <Tap
              onPress={openSync}
              onLongPress={() => nudgeLyricsOffset('reset')}
              style={[styles.offsetLabelWrap, !roomyBar && styles.offsetLabelTight]}
              accessibilityLabel={vi ? 'Chỉnh lệch lời' : 'Adjust the lyrics delay'}
              accessibilityHint={vi ? 'Giữ để về 0' : 'Hold to reset'}
            >
              {!roomyBar && (
                <Ionicons
                  name="timer-outline"
                  size={13}
                  color={lyricsOffsetSec !== 0 ? palette.accent : '#FFF'}
                />
              )}
              <Text
                style={[
                  styles.offsetLabel,
                  !roomyBar && styles.offsetLabelNarrow,
                  lyricsOffsetSec !== 0 && { color: palette.accent },
                ]}
              >
                {lyricsOffsetSec===0&&roomyBar ? (vi?'Lệch 0s':'Sync 0s') : syncLabel}
              </Text>
            </Tap>
            {roomyBar && (
              <Tap
                feedback="opacity"
                onPress={() => nudgeLyricsOffset(500)}
                hitSlop={6}
                style={styles.offsetBtn}
                accessibilityLabel={vi ? 'Lời trễ hơn 0,5 giây' : 'Lyrics 0.5s later'}
              >
                <Ionicons name="add" size={14} color="#FFF" />
              </Tap>
            )}
          </View>
        )}

        {!compactTools && lyrics.synced && (
          <PipButton size={16} color="#FFF" style={[styles.alignBtn, { marginRight: 6 }]} />
        )}
        {!compactTools && (
          <Tap
            ref={styleTrigger} testID="lyrics-style-open" accessibilityRole="button"
            onPress={openStyle}
            style={[styles.alignBtn, { marginRight: 6 }]}
            accessibilityLabel={vi ? 'Đổi hiệu ứng lời và kiểu chữ' : 'Change lyrics effects and font'}
          >
            <Ionicons name="color-wand-outline" size={15} color="#FFF" />
          </Tap>
        )}
        <Tap testID="lyrics-reader-toggle" onPress={()=>{closeTools();reader.toggle()}} style={styles.readerButton}
          accessibilityRole="button" accessibilityState={{expanded: reader.active}}
          accessibilityLabel={reader.active
            ? (vi ? 'Thu gọn lời bài hát' : 'Restore player controls')
            : (vi ? 'Đọc lời toàn màn hình' : 'Read lyrics full screen')}>
          <Ionicons name={reader.active ? 'contract-outline' : 'expand-outline'} size={19} color="#fff"/>
        </Tap>
      </View>
      {minorToolsVisible&&<View nativeID="lyrics-tools-tray" testID="lyrics-tools-tray" style={styles.toolsTray}>
        {lyrics.synced&&<Tap accessibilityRole="button"
          accessibilityLabel={vi?'Chỉnh lệch lời':'Adjust the lyrics delay'}
          accessibilityHint={vi?'Giữ để về 0':'Hold to reset'}
          onPress={openSync} onLongPress={()=>nudgeLyricsOffset('reset')} style={[styles.toolItem,compactSource&&styles.toolNarrow]}>
          <Ionicons name="timer-outline" size={16} color={palette.accent}/>
          {(!compactSource||lyricsOffsetSec===0)&&<Text style={styles.toolLabel}>{vi?'Đồng bộ':'Sync'}</Text>}
          {(!compactSource||lyricsOffsetSec!==0)&&<Text style={[styles.toolValue,{color:palette.accent}]}>{syncLabel}</Text>}
        </Tap>}
        <Tap testID="lyrics-style-open" accessibilityRole="button" onPress={openStyle}
          style={[styles.toolItem,compactSource&&styles.toolNarrow]}
          accessibilityLabel={vi?'Đổi hiệu ứng lời và kiểu chữ':'Change lyrics effects and font'}>
          <Ionicons name="color-wand-outline" size={16} color={palette.accent}/>
          <Text style={styles.toolLabel}>{vi?'Chữ & hiệu ứng':'Type & effects'}</Text>
        </Tap>
        {lyrics.synced&&<PipButton size={16} color={palette.accent} style={styles.pipTray}/>}
      </View>}

      <Reprise vocalTail={vocalTail} curtainReading={curtainReading} coverEnd={allowEnding ? coverEnd : 'off'} key={listKey+'-'+token} vi={vi} duration={durationSec} playing={isPlaying&&!isBuffering}
        text={lastLine?.text.trim()||''} align={voices.sides[lastLead]??baseAlign}
        type={{fontFamily,fontSize:size.font,lineHeight:size.line,
          fontWeight:mode==='poetry'?'400':mode==='editorial'?'600':effect==='minimal'?'700':'800'}}
        centerY={()=>{
          const y=lineYs.current.get(lastKey);
          return y===undefined?undefined:y-lastY.current+(lineHs.current.get(lastKey)??0)/2;
        }}
        accent={palette.accent} spectrum={!prefs.bitPerfect}
        at={allowEnding ? (vocalTail==='curtain' ? curtainAt : tail?.at)??null : null} row={listKey+'-'+token}>
      <ScrollView
        key={listKey}
        testID="lyrics-page"
        ref={scrollRef}
        style={Platform.OS === 'web' ? {overflowAnchor: 'none'} as object : undefined}
        showsVerticalScrollIndicator={false}
        // room below the last line: a long last line can still rise to the reading spot
        contentContainerStyle={[styles.scrollContent, { paddingBottom: padB }]}
        onLayout={(e) => {
          const first = viewH.current <= 0;
          const prevH = viewH.current, prevW = viewW.current;
          viewH.current = e.nativeEvent.layout.height;
          viewW.current = e.nativeEvent.layout.width;
          const reflow=Math.abs(prevH-viewH.current)>40 || Math.abs(prevW-viewW.current)>4;
          if(place() && (first || reflow)){pendingRead.current=true;scheduleRead();}
          // another pane height (rotation, minimal ↔ full): long lines are fitted afresh
          if (reflow) {
            // Rotation and expanding the controls can emit scroll events on
            // their own while the lyrics wrap again. They aren't a hand drag.
            if (!first || place()) reflowUntil.current = Date.now() + 320;
            // shrunk lines go back to full size and report their height again; the others are
            // checked against the new room right away
            const was = fitK.current;
            fitK.current = new Map();
            const pre = `${listKey}|`;
            lineHs.current.forEach((lh, k) => {
              if (k.startsWith(pre) && !was.has(k)) fitTall(k, lh);
            });
            if (was.size) setFitVer((n) => n + 1);
          }
          const want = Math.max(90, Math.round(viewH.current * 0.5));
          if (Math.abs(want - padB) > 8) setPadB(want);
          if ((first || pendingFollow.current || (timed && reflow)) &&
              Date.now() >= handUntil.current) follow(false);
        }}
        onContentSizeChange={()=>{
          if(place()){pendingRead.current=true;scheduleRead();}
        }}
        onScrollBeginDrag={() => {
          reflowUntil.current=0;
          if(reader.active || place())pendingRead.current=false;
          if (!timed) return;
          handUntil.current = reader.active || place() ? Infinity : Date.now() + 60_000;
          if (!detached) setDetached(true);
        }}
        onScrollEndDrag={() => {
          if (timed) handUntil.current = holdUntil();
        }}
        onMomentumScrollEnd={() => {
          if (handUntil.current > Date.now() + 4000) handUntil.current = holdUntil();
        }}
        onScroll={(e) => {
          const y = e.nativeEvent.contentOffset.y;
          lastY.current = y;
          if(!isPlayerOpen || !AppActivity.isActive())return;
          const ownsReading=reader.active||!!place();
          if(!timed&&!ownsReading)return;
          // Compact tools can also resize this viewport and clamp its scroll offset.
          if(Date.now() < reflowUntil.current ||
            Math.abs(viewH.current - e.nativeEvent.layoutMeasurement.height) > 4) return;
          const a = autoScroll.current;
          // our own glide: somewhere between where it started and where it is heading
          const onPath =
            Date.now() < a.until &&
            y >= Math.min(a.from, a.y) - 6 &&
            y <= Math.max(a.from, a.y) + 6;
          if (onPath || Math.abs(y - a.y) < 6) return;
          // moved by hand (also wheel / trackpad, which send no drag events)
          if(ownsReading && lyrics && currentTrack?.id === lyrics.trackId && queuePlaybackToken()===token){
            const anchor=readingLineAt(lyrics.lines.length,y,i=>lineYs.current.get(`${listKey}|${lyrics.lines[i].id}`));
            if(anchor){
              reader.place.current={lyrics,token,...anchor};
              if(reading>=0)setReading(-1);
            }
          }
          handUntil.current = Math.max(handUntil.current, holdUntil());
          a.y = y;
          a.until = 0;
          if (timed&&!detached) setDetached(true);
        }}
        scrollEventThrottle={32}
      >
        {!timed && (
          <Tap
            onPress={() => openEditor('write')}
            style={[styles.plainNote, { borderColor: palette.accent + '44' }]}
            accessibilityRole="button"
          >
            <Ionicons name="timer-outline" size={16} color={palette.accent} />
            <View style={{ flex: 1 }}>
              <Text style={styles.plainNoteTitle}>
                {vi ? 'Lời chưa có thời gian' : 'These lyrics aren’t timed'}
              </Text>
              <Text style={styles.plainNoteText}>
                {vi
                  ? 'Chạm để tìm bản đồng bộ hoặc tự gắn giờ khi nghe.'
                  : 'Tap to find a synced version or time them as you listen.'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={15} color="rgba(255,255,255,0.5)" />
          </Tap>
        )}
        {lyrics.lines.map((line, idx) => {
          const isActive = singing.includes(idx);
          const isPast = idx < activeLyricIndex;
          const lineCue=voices.cues[idx];
          const cueDistance = lineCue - phrase;
          const leadsCue=voices.cueLead[lineCue]===idx;
          const near = Math.abs(idx - activeLyricIndex) <= 4 && Math.abs(cueDistance) <= 3;
          if (!timed) {
            return (
              <Text
                key={line.id}
                testID={reading === idx ? 'lyrics-reading-line' : undefined}
                onLayout={({ nativeEvent: { layout } }) => {
                  const key = `${listKey}|${line.id}`;
                  const oldY=lineYs.current.get(key), oldH=lineHs.current.get(key);
                  lineYs.current.set(key, layout.y);
                  lineHs.current.set(key, layout.height);
                  readRowMeasured(idx,oldY,oldH,layout.y,layout.height);
                }}
                style={[
                  styles.plainLine,
                  reading === idx && { color: palette.accent },
                  { fontSize: size.font * 0.8, lineHeight: size.line * 0.8 },
                  { textAlign: baseAlign, fontFamily },
                ]}
                selectable
              >
                {line.text}
              </Text>
            );
          }
          return (
            <LyricRow
              key={line.id}
              line={line}
              idx={idx}
              composition={mode}
              reading={reader.active}
              readMark={reading===idx}
              isActive={isActive}
              isPast={isPast}
              endSec={voices.ends[idx]}
              voiceSide={voices.sides[idx]}
              transition={near && leadsCue && cueDistance<=1 && (cueDistance>=0 || (cueDistance===-1 && !isActive)) ? transition : 'none'}
              distance={near ? cueDistance : undefined}
              depthDistance={effect==='depth'
                ? (activeLyricIndex<0?3:Math.min(4,Math.abs(idx-activeLyricIndex))) : undefined}
              transitionMs={near ? transitionMs : undefined}
              cueStart={near && transition!=='none'?cueStart:undefined}
              liveCue={near&&transition!=='none'?LyricClock.liveCue():undefined}
              effect={effect}
              accent={palette.accent}
              offset={lyricsOffsetSec}
              playing={isActive && isPlaying && !isBuffering && seen}
              baseAlign={baseAlign}
              fontFamily={fontFamily}
              font={size.font * (fitK.current.get(`${listKey}|${line.id}`) ?? 1)}
              lineH={size.line * (fitK.current.get(`${listKey}|${line.id}`) ?? 1)}
              onRowLayout={onRowLayout}
              onRowPress={onRowPress}
              tilt={lyricsTilt.on && activeLyricIndex >= 0 && Math.abs(idx - activeLyricIndex) <= 1}
            />
          );
        })}

        {!cleanHides(prefs.cleanHide, 'lyricsFooter') && (
          <Text style={styles.footerText}>
            {lyrics.provider === 'Local'
              ? vi
                ? 'Lời từ tệp LRC hoặc trong bài hát · HolySic'
                : 'Lyrics from the song file (.lrc / embedded tags) · HolySic'
              : lyrics.provider === 'User'
                ? vi
                  ? 'Lời do bạn nhập · lưu trên máy này'
                  : 'Your own lyrics · saved on this device'
                : vi
                  ? `Lời từ ${lyrics.provider} · HolySic Open Lyrics`
                  : `Lyrics powered by ${lyrics.provider} · HolySic Open Lyrics`}
          </Text>
        )}
      </ScrollView>
      </Reprise>
      {finder && finder.key === listKey && token === finder.token && isPlayerOpen &&
        !isLoadingLyrics && currentTrack && currentTrack.id === lyrics.trackId && (
          <LyricsFinder
            lyrics={lyrics}
            title={currentTrack.title}
            fontFamily={fontFamily}
            onClose={closeFinder}
            onPick={(idx, command) => {
              setFinder(null);
              if (lyricsRef.current !== lyrics || lyrics.trackId!==currentTrack.id ||
                  queuePlaybackToken() !== finder.token) return;
              const line = lyrics.lines[idx];
              if (!line) return;
              haptic('selection');
              const at = lyricTarget(line, timed && !currentTrack.isLive, lyricsOffsetSec, durationSec);
              if(command==='seek' && at!==undefined){
                forgetPlace();
                seekTo(at);
                follow(false,idx);
              }else{
                reader.place.current={lyrics,token:finder.token,index:idx,within:null};
                handUntil.current=Infinity;
                pendingFollow.current=false;
                pendingRead.current=true;
                setReading(idx);
                setDetached(timed);
                scheduleRead();
              }
            }}
          />
        )}
      {offsetPanel.active && (
        <LyricsOffsetPanel selection={offsetPanel.active} move={offsetPanel.move} onClose={offsetPanel.close} />
      )}
      </View>
      {reader.active && reader.dock({
        seek: (sec) => {
          forgetPlace();
          seekTo(sec);
          if (timed) follow(false);
        },
        follow: detached && timed ? {go: backToSinger, line: lyrics.lines[activeLyricIndex]?.text} : undefined,
      })}
      {!reader.active && detached && !offsetOpen && lyrics.synced && (
        <View style={styles.followDock}>
        <Tap
          onPress={backToSinger}
          testID="lyrics-follow"
          style={[styles.backPill, { borderColor: palette.accent + '66' }]}
          accessibilityRole="button"
          accessibilityLabel={activeLyricIndex<0 ? (vi?'Tiếp tục theo lời':'Resume following lyrics')
            : (vi?'Về dòng đang hát':'Back to the current line')}
        >
          <Ionicons name="locate" size={14} color={palette.accent} />
          <Text style={[styles.backPillText, { color: palette.accent }]}>
            {activeLyricIndex<0 ? (vi?'Theo lời hát':'Follow lyrics') : (vi?'Dòng đang hát':'Current line')}
          </Text>
        </Tap>
        </View>
      )}
    </View>
    </QuietLyrics.Provider>
  );
};

// ---------------------------------------------------------------- strip

function stripMetrics(
  lyricsSize: LyricsSize | number | undefined,
  variant: 'card' | 'overlay',
  scale = 1,
  rows = 3
) {
  const size = typeof lyricsSize === 'number' ? {font:lyricsSize} : SIZES[lyricsSize || 'M'] ?? SIZES.M;
  const font = Math.round(size.font * (variant === 'overlay' ? 0.95 : 0.72) * scale);
  const lineH = Math.round(font * 1.36);
  // room for a wrapped current line + the next one
  return { font, lineH, height: lineH * rows + 14 };
}

// ── fitting a long line: it shrinks a little, then takes the next line's room — never cut ──

/** how wide a character draws, in ems (a bold sans; a slightly generous guess) */
function charEm(ch: string): number {
  const c = ch.charCodeAt(0);
  if (
    (c >= 0x2e80 && c <= 0x9fff) ||
    (c >= 0xac00 && c <= 0xd7af) ||
    (c >= 0x3040 && c <= 0x30ff) ||
    (c >= 0xff00 && c <= 0xffef)
  )
    return 1.02;
  if (c >= 0x1f300) return 1.15; // emoji
  if (/[MWmw@%]/.test(ch)) return 0.88;
  if (/[A-Z0-9]/.test(ch)) return 0.68;
  if (/[iljtfIrỉịíìĩ.,:;'!|()\-]/.test(ch)) return 0.34;
  return 0.6;
}

/** how many lines `text` wraps to at `font` px in `avail` px (greedy by word, as text engines do) */
export function wrapLineCount(text: string, avail: number, font: number): number {
  if (avail <= 0) return 1;
  const space = 0.28 * font;
  let lines = 1;
  let x = 0;
  for (const word of text.trim().split(/\s+/)) {
    if (!word) continue;
    let w = 0;
    for (const ch of word) w += charEm(ch) * font;
    if (x === 0) x = w;
    else if (x + space + w <= avail) x += space + w;
    else {
      lines++;
      x = w;
    }
    // a word longer than a whole line breaks inside it
    while (x > avail) {
      lines++;
      x -= avail;
    }
  }
  return lines;
}

const FIT_STEPS = [1, 0.92, 0.85, 0.78, 0.72];
/**
 * The size a sung line gets so all of it shows: full size while it fits in `maxLines`, then a
 * little smaller (to 72 %), then it may take `extra` more lines (the next-line preview steps
 * aside), and only a truly huge line goes smaller still. `k` scales the font; `lines` is how
 * many lines it will take.
 */
export function fitLyricLine(
  text: string,
  avail: number,
  font: number,
  maxLines: number,
  extra = 1
): { k: number; lines: number; roomy: boolean } {
  // (+8 %: the bold weight and the effects' gentle zoom on the sung line)
  const at = (k: number) => wrapLineCount(text, avail, font * k * 1.08);
  for (const k of FIT_STEPS) {
    const n = at(k);
    if (n <= maxLines) return { k, lines: n, roomy: false };
  }
  const most = maxLines + extra;
  for (const k of FIT_STEPS) {
    const n = at(k);
    if (n <= most) return { k, lines: n, roomy: true };
  }
  const n = at(0.72);
  return { k: Math.max(0.5, (0.72 * most) / n), lines: most, roomy: true };
}

/** the strip's fixed height (the player sizes the video above it with this) */
export function lyricsStripHeight(lyricsSize: LyricsSize | number | undefined): number {
  return stripMetrics(lyricsSize, 'card').height;
}

/**
 * Two lines of the lyrics — the one being sung, drawn in the chosen lyrics effect, and the next
 * one waiting under it. Lives under the music video in the player ('card') and over the
 * full-screen video as subtitles ('overlay'). Same effects as the lyrics page (ActiveLine), so
 * switching the effect in Settings changes both.
 *
 * The box keeps one height whatever happens (loading, no lyrics, a wrapped line), so the video
 * above it never jumps.
 */
export const LyricsStrip: React.FC<{
  width: number;
  variant?: 'card' | 'overlay';
  onPress?: () => void;
  onLongPress?: () => void;
  /** text size factor (the landscape full screen is short: smaller subtitles) */
  scale?: number;
  /** how many lines of room (3: a wrapped line + the next; the tall full screen gives more) */
  rows?: number;
  /** hidden for now (under the video full screen / an editor): the words hold still */
  hold?: boolean;
  /** Last foreground lyric explicitly restored during the instrumental outro. */
  holdLine?:number;
  motion?:boolean;
}> = ({ width, variant = 'card', onPress, onLongPress, scale = 1, rows = 3, hold = false,holdLine,motion }) => {
  perfCount('render:LyricsStrip');
  const {
    lyrics,
    isLoadingLyrics,
    darkPalette: palette,
    prefs,
    lyricsOffsetSec,
    isPlaying,
    currentTrack, isOnline, ambient, isBuffering,
  } = useHolySic();
  useStoredLyrics();
  const lyricStep = useOfflineTask(currentTrack?.id ?? '')?.parts.lyrics;
  const addingLyrics = inFlight(lyricStep) && !lyrics?.lines.length;
  const stored=storedLyricsInfo(currentTrack);
  const clockIndex = useActiveLyricIndex();
  const vi = prefs.language === 'vi';
  const effect = effectOf(prefs.lyricsEffect);
  const type = lyricType(prefs, currentTrack?.id);
  const {fontFamily} = useLyricFont(type.family, prefs.fontStyle);
  const overlay = variant === 'overlay';
  const { font, lineH, height } = stripMetrics(type.size, variant, scale, rows);

  const lines = lyrics?.lines ?? [];
  const timed = !!lyrics?.synced && lines.length > 0;
  const idx = timed ? clockIndex : -1;
  const layout = useMemo(() => vocalLayout(lines), [lyrics?.lines]);
  const held=timed&&holdLine!==undefined?lines[holdLine]:undefined;
  // The fullscreen surface covers the underlying player on purpose. Its
  // own subtitle is still visible; the inline MV card must stay at rest.
  const foreground=useAppActive();
  const sceneVisible=useOnScreen();
  const visible=overlay?foreground:sceneVisible;
  const running=isPlaying&&!isBuffering&&visible&&!hold;
  const sounding = useSingingVoices(layout, idx, lyricsOffsetSec, running, visible&&!hold&&!held);
  const {lead, partner} = voicePair(lines, idx, sounding, false);
  const cur = held??lines[lead];
  const next = timed&&!held ? lines[partner ?? (idx + 1)] : undefined;
  const quiet = ambient.reduceMotion || ambient.lowPower || prefs.motionFx==='off' || motion===false;
  const mode = quiet || !timed || !running || !!held || lyrics?.trackId!==currentTrack?.id ? 'none' : prefs.lyricTransition;
  const cue=layout.cues[lead]??-1;
  const start=layout.cueStarts[cue];
  const cueStart=start===undefined?undefined:start+lyricsOffsetSec;
  const duration=phraseMotionDuration(start,layout.cueStarts[cue+1],PlaybackClock.rate());
  const previous=mode==='cross'&&partner===undefined?lines[layout.cueLead[cue-1]]:undefined;

  const base: TextStyle = {
    fontSize: font,
    lineHeight: lineH,
    fontWeight: effect === 'minimal' ? '700' : '800',
    textAlign: 'center',
    fontFamily,
    ...(overlay
      ? {
          textShadowColor: 'rgba(0,0,0,0.55)',
          textShadowRadius: 8,
          textShadowOffset: { width: 0, height: 1 },
        }
      : null),
  };

  let note = '';
  if (!timed) {
    if (!currentTrack?.isLive && (isLoadingLyrics || addingLyrics)) note=privateDeviceTrack(currentTrack)||!isOnline
      ? (vi?'Đang đọc lời trên máy…':'Checking lyrics on this device…') : (vi?'Đang tìm lời bài hát…':'Finding the lyrics…');
    else if(!currentTrack?.isLive && lines.length>0) note=vi?'Lời chưa có thời gian · chạm để xem':'Lyrics aren’t timed · tap to read';
    else note=lyricsAvailability({live:!!currentTrack?.isLive,disabled:stored?.kind==='none',device:privateDeviceTrack(currentTrack),online:isOnline},vi,true);
  }
  const nextLook = lineLook(effect, palette.accent, false, false);
  // a long sung line shrinks a little, then takes the next line's room — never cut off
  const avail = width - (overlay ? 32 : 12);
  const curText = cur?.text ?? '';
  const fit = useMemo(
    () => fitLyricLine(curText, avail, font, Math.max(1, rows - 1), 1),
    [curText, avail, font, rows]
  );
  const curStyle: TextStyle =
    fit.k === 1
      ? base
      : { ...base, fontSize: Math.round(font * fit.k), lineHeight: Math.round(lineH * fit.k) };
  const curLineH = Math.round(lineH * fit.k);
  const partnerSize = next && partner !== undefined
    ? Math.round(font * 0.8 * fitLyricLine(next.text, avail, font * 0.8, 1, 0).k) : font;

  return (
    <Tap
      feedback="opacity"
      disabled={!onPress && !onLongPress}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={450}
      style={[stripStyles.box, { width, height }, overlay && stripStyles.overlay]}
      accessibilityRole="button"
      accessibilityLabel={
        cur?.text
          ? (held?(vi?'Câu cuối: ':'Last sung line: '):(vi?'Lời đang hát: ':'Now singing: '))+cur.text
          : vi
            ? 'Lời bài hát'
            : 'Lyrics'
      }
      accessibilityHint={overlay ? (vi?'Chạm để hiện điều khiển':'Shows the player controls')
        : (vi?'Chạm để mở trang lời':'Opens the lyrics page')}
    >
      {note ? (
        <View style={stripStyles.noteBox}>
          <Text numberOfLines={2} style={[stripStyles.note, overlay && stripStyles.noteOverlay]}>
            {note}
          </Text>
        </View>
      ) : held ? (
        <Text testID="full-held-lyric" style={[curStyle,{color:'#fff4ea'}]}>{held.text}</Text>
      ) : (
        <QuietLyrics.Provider value={quiet}>
        {/* Compact subtitles also hand off to the next vocal. Only the
            current line moves; the next row keeps its reading position. */}
        {mode==='cross'&&<View pointerEvents="none" aria-hidden accessible={false}
          style={{position:'absolute',top:4,left:12,right:12}}>
          <LineMotion mode={mode} distance={-1} step={cue} cueStart={cueStart} liveCue={LyricClock.liveCue()}
            toneSize={font} duration={duration} leaving>
            {previous&&<Text numberOfLines={1} style={[base,{color:palette.accent}]}>{previous.text}</Text>}
          </LineMotion>
        </View>}
        <LineMotion mode={mode} distance={0} step={cue} cueStart={cueStart} liveCue={LyricClock.liveCue()} toneSize={font} duration={duration}>
          {cur &&
            (cur.text.trim() ? (
              <View
                key={cur.id}
                style={{ maxHeight: curLineH * fit.lines + 6, overflow: 'hidden' }}
              >
                <ActiveLine
                  line={cur}
                  endSec={layout.ends[lead]}
                  effect={effect}
                  accent={palette.accent}
                  offset={lyricsOffsetSec}
                  playing={running}
                  textStyle={curStyle}
                  align="center"
                  gap={font * fit.k * 0.27}
                />
              </View>
            ) : (
              // an instrumental break (an empty timed line)
              <Text key={cur.id} style={[base, { color: palette.accent }]}>
                ♪
              </Text>
            ))}
        </LineMotion>
          {next && partner !== undefined && !fit.roomy && rows >= 2 && (
            <View key={next.id} style={{maxHeight:lineH,overflow:'hidden'}}>
              <ActiveLine line={next} endSec={layout.ends[partner]} effect={effect}
                accent={palette.accent} offset={lyricsOffsetSec} playing={running}
                textStyle={{...base,fontSize:partnerSize,lineHeight:lineH}} align="center" gap={partnerSize*0.26}/>
            </View>
          )}
          {next && partner === undefined && !fit.roomy && (
            <LineScale
              origin="center"
              key={next.id}
              scale={0.92}
              opacity={overlay ? 0.75 : nextLook.opacity}
            >
              <Text
                numberOfLines={1}
                style={[base, nextLook.text, overlay && { color: 'rgba(255,255,255,0.7)' }]}
              >
                {next.text.trim() || '♪'}
              </Text>
            </LineScale>
          )}
        </QuietLyrics.Provider>
      )}
    </Tap>
  );
};

const stripStyles = StyleSheet.create({
  // the current line keeps the top, the next one sits under it (a wrapped line pushes it
  // down, never up over the video)
  box: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingTop: 4,
    borderRadius: 16,
  },
  overlay: { paddingHorizontal: 16 },
  note: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  noteBox: { flex: 1, justifyContent: 'center' },
  noteOverlay: { color: 'rgba(255,255,255,0.6)', fontSize: 14 },
});

// ---------------------------------------------------------------- effects

export const LYRICS_EFFECTS: {
  id: LyricsEffect;
  vi: string;
  en: string;
  descVi: string;
  descEn: string;
}[] = [
  {
    id: 'silk', vi: 'Dải lụa', en: 'Silk',
    descVi: 'Một gợn sóng mềm đi từ đầu đến cuối chữ.', descEn: 'A soft wave travels across each word.',
  },
  {
    id: 'echo', vi: 'Hồi âm', en: 'Echo',
    descVi: 'Bóng chữ tan dần theo nốt ngân.', descEn: 'The note leaves a fading echo.',
  },
  {
    id: 'ink', vi: 'Mực loang', en: 'Ink',
    descVi: 'Màu mực lan ra từ giữa chữ.', descEn: 'Ink spreads from the centre.',
  },
  {
    id: 'tonal', vi: 'Thanh điệu', en: 'Tones',
    descVi: 'Nét dưới chữ vẽ đường đi của từng thanh tiếng Việt.', descEn: 'A moving trace follows each Vietnamese tone mark.',
  },
  {
    id: 'glass', vi: 'Khúc xạ', en: 'Refraction',
    descVi: 'Một dải kính lướt qua từng chữ.', descEn: 'A glass lens travels over each word.',
  },
  {
    id: 'wave',
    vi: 'Nhảy chữ',
    en: 'Bounce',
    descVi: 'Chữ nảy nhẹ lên đúng lúc được hát',
    descEn: 'Words hop gently as they are sung',
  },
  {
    id: 'minimal',
    vi: 'Tối giản',
    en: 'Minimal',
    descVi: 'Không hiệu ứng, chỉ đậm nhạt — dễ đọc nhất',
    descEn: 'No effects, just bright and dim — easiest to read',
  },
  {
    id: 'typewriter',
    vi: 'Gõ chữ',
    en: 'Typewriter',
    descVi: 'Từng ký tự hiện ra theo giọng hát, con trỏ chạy theo',
    descEn: 'Letters type out with the voice, a cursor running ahead',
  },
  {
    id: 'marker',
    vi: 'Bút dạ quang',
    en: 'Highlighter',
    descVi: 'Một nét bút màu nhấn quét dưới chữ theo giọng hát',
    descEn: 'An accent-colour marker sweeps under the words as they are sung',
  },
  {
    id: 'glitch',
    vi: 'Lệch màu',
    en: 'Glitch',
    descVi: 'Chữ chưa hát tách lớp đỏ–xanh, khớp lại khi được hát',
    descEn: 'Unsung words split into red and cyan, snapping together when sung',
  },
  {
    id: 'bloom',
    vi: 'Bừng nở',
    en: 'Bloom',
    descVi: 'Chữ bật nở khi được hát, một vầng sáng màu nhấn lan toả ra',
    descEn: 'Words pop open as they are sung, a ring of accent light spreading out',
  },
  {
    id: 'spectrum',
    vi: 'Sắc màu',
    en: 'Spectrum',
    descVi: 'Mỗi chữ một sắc cầu vồng bắt đầu từ màu nhấn, tô dần theo giọng hát',
    descEn: 'Every word its own rainbow hue, starting from the accent, filling with the voice',
  },
  {
    id: 'lift',
    vi: 'Nâng chữ',
    en: 'Lift',
    descVi: 'Chữ sáng dần và nhích lên theo giọng hát, kiểu Apple Music',
    descEn: 'Words brighten and rise slightly with the voice, Apple Music style',
  },
  {
    id: 'scramble',
    vi: 'Giải mã',
    en: 'Decode',
    descVi: 'Ký tự nhảy loạn như mật mã rồi khoá lại thành chữ đúng theo giọng hát',
    descEn: 'Letters flicker through a cipher and lock into the right word with the voice',
  },
  {
    id: 'ball',
    vi: 'Bóng nảy',
    en: 'Sing-along',
    descVi: 'Quả bóng nhỏ nảy từ chữ này sang chữ kia, đáp đúng lúc chữ được hát — karaoke xưa',
    descEn: 'A little ball hops from word to word, landing as each one is sung — classic karaoke',
  },
  {
    id: 'pen',
    vi: 'Viết tay',
    en: 'Handwriting',
    descVi: 'Ngòi bút sáng chạy theo giọng hát, viết ra từng chữ nghiêng',
    descEn: 'A glowing pen nib follows the voice, writing the line out in slanted ink',
  },
  {
    id: 'bubble',
    vi: 'Tin nhắn',
    en: 'Chat',
    descVi: 'Mỗi câu là một bong bóng chat hai bên xen kẽ; câu đang hát bật lên như tin nhắn mới',
    descEn:
      'Each line is a chat bubble, sides alternating; the sung one pops in like a new message',
  },
  {
    id: 'glow',
    vi: 'Toả sáng',
    en: 'Glow',
    descVi: 'Câu đang hát phóng to, sáng theo màu nhấn',
    descEn: 'The sung line zooms in and glows in the accent colour',
  },
  {
    id: 'depth',
    vi: 'Chiều sâu',
    en: 'Depth',
    descVi: 'Câu xa mờ dần, như Apple Music',
    descEn: 'Lines fade with distance, Apple Music style',
  },
  {
    id: 'focus',
    vi: 'Lấy nét',
    en: 'Focus',
    descVi: 'Chữ mờ nhoè rồi nét dần đúng lúc được hát, như máy quay lấy nét',
    descEn: 'Words sit out of focus and pull sharp as they are sung, like a camera',
  },
  {
    id: 'rain',
    vi: 'Mưa chữ',
    en: 'Rain',
    descVi: 'Chữ rơi từ trên xuống và nảy nhẹ đúng lúc được hát',
    descEn: 'Words fall into place and bounce as they are sung',
  },
];

/** the saved effect, or its successor if it was retired (unknown → Lift) */
export function effectOf(e: string | undefined): LyricsEffect {
  const live = liveLyricsEffect(e);
  return LYRICS_EFFECTS.some((x) => x.id === live) ? (live as LyricsEffect) : 'lift';
}

/** effects that run word by word (estimated timing when the lyrics have none) */
// Reduce Motion: words still light up, but nothing hops, jolts or scales
let calm = false;
AccessibilityInfo.isReduceMotionEnabled?.()
  .then((v) => (calm = v))
  .catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => (calm = v));

const FLOWING: LyricsEffect[] = [
  ...newEffects,
  'focus',
  'rain',
  'wave',
  'typewriter',
  'marker',
  'glitch',
  'bloom',
  'spectrum',
  'lift',
  'scramble',
  'ball',
  'pen',
  'bubble',
];

const SIZES: Record<LyricsSize, { font: number; line: number }> = {
  S: { font: 21, line: 30 },
  M: { font: 25, line: 35 },
  L: { font: 30, line: 41 },
};


/** How a line looks for an effect: its colour/glow, scale and opacity (scale & opacity animate) */
const classicDepth=[1,.5,.32,.2,.13];
function lineLook(
  effect: LyricsEffect,
  accent: string,
  active: boolean,
  past: boolean,
  distance = active ? 0 : 1,
): { text: TextStyle; scale: number; opacity: number } {
  const dim = past ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.64)';
  switch (effect) {
    case 'depth':
      return {
        text: active
          ? { color: '#FFFFFF', textShadowColor: 'rgba(255,255,255,0.35)', textShadowRadius: 10 }
          : { color: '#FFFFFF' },
        scale: active ? 1 : Math.max(0.84, 0.93 - distance * 0.02),
        opacity: classicDepth[Math.min(Math.abs(distance), classicDepth.length - 1)],
      };
    case 'minimal':
      return {
        text: {
          color: active ? '#FFFFFF' : past ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.4)',
        },
        scale: 1,
        opacity: 1,
      };
    case 'focus':
      // the other lines stay soft (a halo of their own colour), the sung one is crisp
      return {
        text: active
          ? { color: '#FFFFFF' }
          : {
              color: past ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.36)',
              textShadowColor: 'rgba(255,255,255,0.4)',
              textShadowRadius: 7,
            },
        scale: active ? 1 : 0.92,
        opacity: 1,
      };
    case 'typewriter':
      // paper and ink: no zoom, typed lines stay, lines ahead are faint
      return {
        text: {
          color: active ? '#FFFFFF' : past ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.2)',
        },
        scale: 1,
        opacity: 1,
      };
    case 'glitch':
      return {
        text: active ? { color: '#FFFFFF' } : { color: dim },
        scale: active ? 1 : 0.9,
        opacity: 1,
      };
    case 'scramble':
      // decoded lines stay readable, lines ahead are still "encrypted" (faint)
      return {
        text: {
          color: active ? '#FFFFFF' : past ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.22)',
        },
        scale: 1,
        opacity: 1,
      };
    case 'ball':
      return {
        text: active ? { color: '#FFFFFF' } : { color: dim },
        scale: active ? 1 : 0.92,
        opacity: 1,
      };
    case 'pen':
      // ink on paper: written lines stay, the ones ahead are a faint pencil guide
      return {
        text: {
          fontStyle: 'italic',
          color: active ? '#FFFFFF' : past ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.2)',
        },
        scale: 1,
        opacity: 1,
      };
    case 'bubble':
      // messages already read stay clear, the ones still to come are faint
      return {
        text: { color: past ? 'rgba(255,255,255,0.82)' : 'rgba(255,255,255,0.5)' },
        scale: active ? 1 : 0.94,
        opacity: past ? 0.85 : 1,
      };
    case 'rain':
      return {
        text: {
          color: active ? '#FFFFFF' : past ? 'rgba(255,255,255,0.36)' : 'rgba(255,255,255,0.26)',
        },
        scale: active ? 1 : 0.92,
        opacity: 1,
      };
    case 'lift':
      return {
        text: active
          ? { color: '#FFFFFF', textShadowColor: 'rgba(255,255,255,0.4)', textShadowRadius: 10 }
          : { color: past ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.62)' },
        scale: active ? 1 : 0.94,
        opacity: 1,
      };
    default:
      return {
        text: active
          ? { color: '#FFFFFF', textShadowColor: accent + '88', textShadowRadius: 14 }
          : { color: dim },
        scale: active ? 1 : 0.88,
        opacity: 1,
      };
  }
}

/** A line without word timing gets estimated word starts (by syllable-ish length) so word fills and
 *  bounce still flow through it; real word timing is always preferred. */
function estimateWords(line: LyricLine, endSec?: number): LyricWord[] {
  const parts = line.text.split(/\s+/).filter(Boolean);
  if (!parts.length) return [];
  const span = Math.min(12, Math.max(0.8, (endSec ?? line.startSec + 4) - line.startSec));
  const dur = span * 0.82;
  const total = parts.reduce((n, p) => n + p.length + 1, 0);
  let acc = 0;
  return parts.map((p) => {
    const start = line.startSec + (dur * acc) / total;
    acc += p.length + 1;
    return { text: p, startSec: start, endSec: line.startSec + (dur * acc) / total };
  });
}

/** How many words are lit — re-renders only when that number changes. The clock reports ~4×/s;
 *  between reports one timer wakes at the next word's exact start. (It used to re-render the whole
 *  line on every clock report and re-arm a timer per upcoming word.) */
function useLitCount(words: LyricWord[], offset: number, playing: boolean, enabled = true): number {
  const clock = React.useContext(LyricTime);
  const count = useCallback(() => {
    const t = clock.now(playing) - offset + 0.08;
    let n = 0;
    while (n < words.length && words[n].startSec <= t) n++;
    return n;
  }, [words, offset, playing, clock]);
  const [lit, setLit] = useState(count);
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      // off screen: nothing to draw (the catch-up runs when the app comes back)
      if (!AppActivity.isActive()) return;
      const n = count();
      setLit(n); // same number: React skips the render
      if (!playing || n >= words.length) return;
      const ms = (words[n].startSec - (clock.now(true) - offset + 0.08)) * 1000;
      timer = setTimeout(update, Math.max(16, Math.min(1000, ms / clock.rate())));
    };
    update();
    const a = clock.subscribe(update);
    const b = AppActivity.subscribe(update);
    return () => {
      if (timer) clearTimeout(timer);
      a();
      b();
    };
  }, [count, playing, offset, words, enabled]);
  return lit;
}

/** Animated.Value made once (useRef(new …) builds — and throws away — one per render) */
function useAnim(init: number): Animated.Value {
  const r = useRef<Animated.Value | null>(null);
  if (!r.current) r.current = new Animated.Value(init);
  return r.current;
}

const ActiveLine: React.FC<{
  line: LyricLine;
  endSec?: number;
  effect: LyricsEffect;
  accent: string;
  offset: number;
  playing: boolean;
  textStyle: any;
  align: 'left' | 'center' | 'right';
  gap: number;
}> = (p) => {
  const flowing = FLOWING.includes(p.effect);
  const hasWords = !!p.line.words && p.line.words.length > 0;
  if (!hasWords && !flowing) {
    const look = lineLook(p.effect, p.accent, true, false);
    return <Text style={[p.textStyle, look.text]}>{p.line.text}</Text>;
  }
  return <ActiveWords {...p} />;
};

const ActiveWords: React.FC<React.ComponentProps<typeof ActiveLine>> = ({
  line,
  endSec,
  effect,
  accent,
  offset,
  playing,
  textStyle,
  align,
  gap,
}) => {
  const clock = React.useContext(LyricTime);
  perfCount('render:ActiveWords');
  const words = useMemo(
    () => (line.words && line.words.length ? line.words : estimateWords(line, endSec)),
    [line, endSec]
  );
  const quiet = React.useContext(QuietLyrics);
  const ink = !quiet && !calm && (effect === 'typewriter' || effect === 'scramble') ? effect : null;
  const lit = useLitCount(words, offset, playing, !ink);
  // lyrics time when this line appeared: words finished well before it skip their entrance
  const [shownAt] = useState(() => clock.now(playing) - offset);

  if (quiet || calm) {
    return <Text style={textStyle}>{words.map((w,i) =>
      <Text key={i} style={{color:i < lit ? '#fff' : 'rgba(255,255,255,0.48)'}}>{w.text}{wordSep(words,i)}</Text>)}</Text>;
  }
  if (isWordMotion(effect)) {
    const flat = StyleSheet.flatten(textStyle) as TextStyle;
    return <View style={[styles.wordRow, {
      justifyContent:align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
    }]}>
      {words.map((word, i) => {
        const end = Math.min(word.endSec, words[i + 1]?.startSec ?? Infinity);
        const animate = i === lit - 1 && !quiet && !calm && word.text.length < 64;
        return <View key={i} style={{maxWidth:'100%', marginRight:word.joined || i === words.length - 1 ? 0 : gap}}>
          {animate ? <MovingWord text={word.text} start={word.startSec} end={end} offset={offset}
            playing={playing} accent={accent} style={flat} effect={effect}/>
            : <Text style={[flat, {color:i < lit ? '#fff' : 'rgba(255,255,255,.42)'}]}>{word.text}</Text>}
        </View>;
      })}
    </View>;
  }
  if (ink) return <TextInkLine mode={ink} words={words} offset={offset}
    playing={playing} textStyle={textStyle} accent={accent}/>;

  if (effect === 'ball') {
    return (
      <BallLine
        words={words}
        lit={lit}
        offset={offset}
        playing={playing}
        textStyle={textStyle}
        accent={accent}
        align={align}
        gap={gap}
      />
    );
  }

  if (effect === 'bubble') {
    const ink = inkFor(accent);
    const inkDim = ink === '#FFFFFF' ? 'rgba(255,255,255,0.55)' : 'rgba(17,17,22,0.5)';
    return (
      <BubblePop align={align} color={accent}>
        <Text style={[textStyle, { textAlign: 'left', color: ink, textShadowRadius: 0 }]}>
          {words.map((w, i) => (
            <Text key={i} style={{ color: i < lit ? ink : inkDim }}>
              {w.text}
              {wordSep(words, i)}
            </Text>
          ))}
        </Text>
      </BubblePop>
    );
  }

  if (effect === 'pen') {
    return (
      <View
        style={[
          styles.wordRow,
          {
            justifyContent:
              align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
          },
        ]}
      >
        {words.map((w, i) => (
          <PenWord
            key={i}
            text={w.text}
            lit={i < lit}
            // the pen writes for as long as the word is sung (a long note: a slow stroke)
            ms={Math.max(160, Math.min(1200, (w.endSec - w.startSec) * 920))}
            accent={accent}
            settled={w.endSec + 0.4 < shownAt}
            textStyle={textStyle}
            gap={w.joined ? 0 : gap}
          />
        ))}
      </View>
    );
  }

  if (isFlowFx(effect)) {
    return (
      <View
        style={[
          styles.wordRow,
          {
            justifyContent:
              align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
          },
        ]}
      >
        {words.map((w, i) => (
          <FlowWord
            key={i}
            text={w.text}
            lit={i < lit}
            // fills that follow the voice never lag a long note: ≤ 0.45 s
            ms={Math.max(120, Math.min(450, (w.endSec - w.startSec) * 1000))}
            effect={effect}
            accent={accent}
            tint={effect === 'spectrum' ? spectrumColor(accent, i) : accent}
            settled={w.endSec + 0.4 < shownAt}
            textStyle={textStyle}
            gap={w.joined ? 0 : gap}
          />
        ))}
      </View>
    );
  }

  // glow / depth / minimal with real word timing: lit words light up in place
  const on: TextStyle =
    effect === 'minimal'
      ? { color: '#FFFFFF' }
      : { color: '#FFFFFF', textShadowColor: accent, textShadowRadius: 12 };
  const off: TextStyle = {
    color: 'rgba(255,255,255,0.38)',
    textShadowColor: 'transparent',
    textShadowRadius: 0,
  };
  return (
    <Text style={textStyle}>
      {words.map((w, i) => (
        <Text key={i} style={i < lit ? on : off}>
          {w.text}
          {wordSep(words, i)}
        </Text>
      ))}
    </Text>
  );
};

type FlowFx = 'wave' | 'focus' | 'marker' | 'glitch' | 'bloom' | 'spectrum' | 'rain' | 'lift';
const FLOW_FX = new Set<string>([
  'wave',
  'focus',
  'marker',
  'glitch',
  'bloom',
  'spectrum',
  'rain',
  'lift',
]);
const isFlowFx = (e: LyricsEffect): e is FlowFx => FLOW_FX.has(e);

/** how long the lit copy takes to come in, per effect (fills use the word's length, ≤ 0.45 s) */
function litMs(effect: FlowFx, ms: number): number {
  switch (effect) {
    case 'marker':
    case 'spectrum':
    case 'lift':
      return ms;
    case 'focus':
      return 280;
    case 'glitch':
      return 220;
    case 'rain':
      return 200;
    default:
      return 160;
  }
}

const IN = { inputRange: [0, 1], extrapolate: 'clamp' as const };

/** One word of a word-by-word line. Native-driven opacity / transform only — every moving part is
 *  an interpolation of one or two values, built once per word (not on each render):
 *  wave      the word hops
 *  focus     a soft, haloed copy pulls into a crisp one
 *  marker    an accent band sweeps under the word over its duration
 *  glitch    red / cyan copies split off the unsung word snap back with a short jolt
 *  bloom     pops open while an accent copy of the word spreads out and fades, like a ripple
 *  spectrum  fills with its own hue of a rainbow that starts at the accent
 *  rain      drops in from above and lands with a little bounce
 *  lift      brightens and rises a hair over its duration (Apple Music style) */
const FlowWord: React.FC<{
  text: string;
  lit: boolean;
  ms: number;
  effect: FlowFx;
  accent: string;
  /** this word's colour (the spectrum hue; the accent otherwise) */
  tint: string;
  /** already sung (and over) when the line appeared: shown in its final state, no entrance */
  settled: boolean;
  textStyle: any;
  gap: number;
}> = React.memo(({ text, lit, ms, effect, accent, tint, settled, textStyle, gap }) => {
  const done = settled && lit;
  const v = useAnim(done ? 1 : 0);
  const hop = useAnim(0);
  // bloom: the ripple
  const d = useAnim(0);
  const fs: number = (StyleSheet.flatten(textStyle)?.fontSize as number) || 25;

  // a word long sung when the line appears (opened mid-line, a seek) just sits in its final
  // state — no burst of every earlier word replaying its entrance at once
  const fresh = useRef(true);
  const doneRef = useRef(done);
  useEffect(() => {
    const anims: Animated.CompositeAnimation[] = [];
    const run = (a: Animated.CompositeAnimation) => {
      anims.push(a);
      a.start();
    };
    if (fresh.current) {
      fresh.current = false;
      if (doneRef.current) return;
    }
    if (!lit) {
      d.stopAnimation();
      d.setValue(0);
      hop.setValue(0);
      run(Animated.timing(v, { toValue: 0, duration: 140, useNativeDriver: true }));
      return () => anims.forEach((a) => a.stop());
    }
    run(
      Animated.timing(v, {
        toValue: 1,
        duration: litMs(effect, ms),
        // the moving entrances decelerate into place (no wobble, done in a quarter second)
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      })
    );
    if (effect === 'bloom') {
      d.setValue(0);
      run(
        Animated.timing(d, {
          toValue: 1,
          duration: 720,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        })
      );
    }
    if (calm) return () => anims.forEach((a) => a.stop());
    if (effect === 'wave' || effect === 'bloom' || effect === 'spectrum') {
      hop.setValue(0);
      run(
        Animated.sequence([
          Animated.timing(hop, {
            toValue: 1,
            duration: effect === 'wave' ? 130 : 110,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.spring(hop, {
            toValue: 0,
            useNativeDriver: true,
            speed: 14,
            bounciness: effect === 'bloom' ? 12 : 10,
          }),
        ])
      );
    } else if (effect === 'rain') {
      // from above, landing with a bounce (the spring overshoots below the line and back)
      hop.setValue(1);
      run(Animated.spring(hop, { toValue: 0, useNativeDriver: true, speed: 16, bounciness: 9 }));
    } else if (effect === 'glitch') {
      // a few frames of jolt as the layers lock together
      hop.setValue(0);
      run(
        Animated.sequence(
          [1, -0.7, 0.45, -0.2, 0].map((x) =>
            Animated.timing(hop, { toValue: x, duration: 36, useNativeDriver: true })
          )
        )
      );
    }
    return () => anims.forEach((a) => a.stop());
  }, [lit, ms, effect, v, hop, d]);

  // interpolation nodes, built once per word / effect
  const n = useMemo(() => {
    const off = v.interpolate({ ...IN, outputRange: [1, 0] });
    switch (effect) {
      case 'glitch': {
        const split = off;
        return {
          off,
          splitOpacity: Animated.multiply(split, 0.6),
          splitL: Animated.multiply(split, -2.5),
          splitR: Animated.multiply(split, 2.5),
          jolt: hop.interpolate({ inputRange: [-1, 1], outputRange: [-4, 4] }),
        };
      }
      case 'bloom':
        return {
          off,
          pop: hop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.16] }),
          ripple: d.interpolate({
            inputRange: [0, 0.1, 1],
            outputRange: [0, 0.5, 0],
            extrapolate: 'clamp',
          }),
          rippleScale: d.interpolate({ ...IN, outputRange: [1, calm ? 1 : 1.45] }),
        };
      case 'rain':
        return { off, drop: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -fs * 0.8] }) };
      case 'lift':
        return { off, lift: v.interpolate({ ...IN, outputRange: [0, calm ? 0 : -fs * 0.1] }) };
      case 'spectrum':
        return {
          off,
          lift: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }),
          pop: hop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] }),
        };
      case 'focus':
        return {
          off,
          scale: v.interpolate({ ...IN, outputRange: [calm ? 1 : 0.96, 1] }),
        };
      case 'wave':
        return {
          off,
          hopY: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -7] }),
          hopS: hop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }),
        };
      default:
        return { off };
    }
  }, [effect, v, hop, d, fs]) as Record<string, any>;

  if (effect === 'focus') {
    return (
      <Animated.View style={{ marginRight: gap, transform: [{ scale: n.scale }] }}>
        <Animated.Text
          style={[
            textStyle,
            styles.wordText,
            {
              color: 'rgba(255,255,255,0.3)',
              textShadowColor: 'rgba(255,255,255,0.75)',
              textShadowRadius: 9,
              opacity: n.off,
            },
            // the web can really blur
            Platform.OS === 'web' && ({ filter: 'blur(2.5px)' } as any),
          ]}
        >
          {text}
        </Animated.Text>
        <Animated.Text
          style={[textStyle, styles.wordText, styles.wordLit, { color: '#FFFFFF', opacity: v }]}
        >
          {text}
        </Animated.Text>
      </Animated.View>
    );
  }

  if (effect === 'marker') {
    const ink = luminance(accent) > 0.55 ? '#111116' : '#FFFFFF';
    return (
      // the band runs on under the space, so a sung phrase reads as one stroke
      <View style={{ paddingRight: gap }}>
        <Animated.View
          style={[
            styles.markerBand,
            { backgroundColor: accent, transformOrigin: 'left', transform: [{ scaleX: v }] },
          ]}
        />
        <Text style={[textStyle, styles.wordText, { color: 'rgba(255,255,255,0.42)' }]}>
          {text}
        </Text>
        <Animated.Text
          style={[textStyle, styles.wordText, styles.wordLit, { color: ink, opacity: v }]}
        >
          {text}
        </Animated.Text>
      </View>
    );
  }

  if (effect === 'glitch') {
    return (
      <Animated.View style={{ marginRight: gap, transform: [{ translateX: n.jolt }] }}>
        <Animated.Text
          style={[
            textStyle,
            styles.wordText,
            styles.wordLit,
            { color: '#FF2D55', opacity: n.splitOpacity, transform: [{ translateX: n.splitL }] },
          ]}
        >
          {text}
        </Animated.Text>
        <Animated.Text
          style={[
            textStyle,
            styles.wordText,
            styles.wordLit,
            { color: '#22E4FF', opacity: n.splitOpacity, transform: [{ translateX: n.splitR }] },
          ]}
        >
          {text}
        </Animated.Text>
        <Text style={[textStyle, styles.wordText, { color: 'rgba(255,255,255,0.5)' }]}>{text}</Text>
        <Animated.Text
          style={[textStyle, styles.wordText, styles.wordLit, { color: '#FFFFFF', opacity: v }]}
        >
          {text}
        </Animated.Text>
      </Animated.View>
    );
  }

  if (effect === 'bloom') {
    return (
      <Animated.View style={{ marginRight: gap, transform: [{ scale: n.pop }] }}>
        <Animated.Text
          style={[textStyle, styles.wordText, { color: 'rgba(255,255,255,0.42)', opacity: n.off }]}
        >
          {text}
        </Animated.Text>
        {/* the ripple: an accent copy of the word that spreads out and fades */}
        <Animated.Text
          style={[
            textStyle,
            styles.wordText,
            styles.wordLit,
            {
              color: accent,
              textShadowColor: accent,
              textShadowRadius: 18,
              opacity: n.ripple,
              transform: [{ scale: n.rippleScale }],
            },
          ]}
        >
          {text}
        </Animated.Text>
        <Animated.Text
          style={[
            textStyle,
            styles.wordText,
            styles.wordLit,
            { color: '#FFFFFF', textShadowColor: accent, textShadowRadius: 14, opacity: v },
          ]}
        >
          {text}
        </Animated.Text>
      </Animated.View>
    );
  }

  if (effect === 'rain') {
    return (
      <View style={{ marginRight: gap }}>
        <Animated.Text
          style={[textStyle, styles.wordText, { color: 'rgba(255,255,255,0.24)', opacity: n.off }]}
        >
          {text}
        </Animated.Text>
        <Animated.Text
          style={[
            textStyle,
            styles.wordText,
            styles.wordLit,
            {
              color: '#FFFFFF',
              textShadowColor: accent + '99',
              textShadowRadius: 10,
              opacity: v,
              transform: [{ translateY: n.drop }],
            },
          ]}
        >
          {text}
        </Animated.Text>
      </View>
    );
  }

  const litColor = effect === 'spectrum' ? tint : '#FFFFFF';
  const glow =
    effect === 'spectrum'
      ? tint + 'AA'
      : effect === 'lift'
        ? 'rgba(255,255,255,0.55)'
        : accent + '88';
  return (
    <Animated.View
      style={[
        { marginRight: gap },
        effect === 'wave' && { transform: [{ translateY: n.hopY }, { scale: n.hopS }] },
        effect === 'spectrum' && { transform: [{ translateY: n.lift }, { scale: n.pop }] },
        effect === 'lift' && { transform: [{ translateY: n.lift }] },
      ]}
    >
      <Text
        style={[
          textStyle,
          styles.wordText,
          { color: effect === 'lift' ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,0.4)' },
        ]}
      >
        {text}
      </Text>
      <Animated.Text
        style={[
          textStyle,
          styles.wordText,
          styles.wordLit,
          {
            color: litColor,
            opacity: v,
            textShadowColor: glow,
            textShadowRadius: effect === 'lift' ? 10 : 12,
          },
        ]}
      >
        {text}
      </Animated.Text>
    </Animated.View>
  );
});

// ---------------------------------------------------------------- Phase 25 effects

/** Sing-along: the karaoke bouncing ball. The words sit in a row; the ball hops from the word
 *  being sung to the next one and lands on it the moment it is sung (the hop — ≤ 0.45 s — is
 *  timed to end on the next word's start), squashing a little on landing. Sung words light up.
 *  Everything moving is native-driven: x, y, an arc and a squash per hop. */
const BallLine: React.FC<{
  words: LyricWord[];
  lit: number;
  offset: number;
  playing: boolean;
  textStyle: any;
  accent: string;
  align: 'left' | 'center' | 'right';
  gap: number;
}> = ({ words, lit, offset, playing, textStyle, accent, align, gap }) => {
  const flat = StyleSheet.flatten(textStyle) || {};
  const fs: number = (flat.fontSize as number) || 25;
  const lh: number = (flat.lineHeight as number) || fs * 1.36;
  const clock = React.useContext(LyricTime);
  const R = Math.max(7, Math.round(fs * 0.3));
  const boxes = useRef<({ x: number; y: number; w: number } | undefined)[]>([]);
  const [layoutSeq, setLayoutSeq] = useState(0);
  const bx = useAnim(0);
  const by = useAnim(0);
  const arc = useAnim(0);
  const squash = useAnim(0);
  const shown = useAnim(0);
  const heading = useRef(-1);
  const hopAnim = useRef<Animated.CompositeAnimation | null>(null);
  const placed = useRef(false);

  const spot = useCallback(
    (i: number) => {
      const b = boxes.current[i];
      if (!b) return null;
      return { x: b.x + b.w / 2 - R / 2, y: b.y + Math.max(0, (lh - fs) * 0.5) - R + 1 };
    },
    [R, lh, fs]
  );

  const onWord = useCallback(
    (i: number, x: number, y: number, w: number) => {
      const o = boxes.current[i];
      if (o && Math.abs(o.x - x) < 0.5 && Math.abs(o.y - y) < 0.5 && Math.abs(o.w - w) < 0.5)
        return;
      boxes.current[i] = { x, y, w };
      if (boxes.current.filter(Boolean).length >= words.length) setLayoutSeq((n) => n + 1);
    },
    [words.length]
  );

  useEffect(() => {
    if (!layoutSeq) return;
    const cur = Math.max(0, lit - 1); // the word being sung (or the first one, waiting)
    const here = spot(cur);
    if (!here) return;
    if (!placed.current) {
      placed.current = true;
      Animated.timing(shown, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    }
    // a hop already on its way to this word lands by itself; anything else snaps there
    if (heading.current !== cur || !playing) {
      hopAnim.current?.stop();
      bx.setValue(here.x);
      by.setValue(here.y);
      arc.setValue(0);
    }
    heading.current = -1;
    if (lit > 0 && !calm) {
      squash.setValue(1);
      Animated.spring(squash, {
        toValue: 0,
        useNativeDriver: true,
        speed: 22,
        bounciness: 8,
      }).start();
    }
    const nextI = lit;
    if (!playing || calm || nextI >= words.length) return;
    const to = spot(nextI);
    if (!to) return;
    const until = words[nextI].startSec - (clock.now(true) - offset + 0.08);
    const span = nextI > 0 ? words[nextI].startSec - words[nextI - 1].startSec : until;
    const hop = Math.max(0.14, Math.min(0.45, span * 0.85, Math.max(0.14, until)));
    const wait = Math.max(0, until - hop);
    heading.current = nextI;
    const ms = hop * 1000;
    const a = Animated.sequence([
      Animated.delay(wait * 1000),
      Animated.timing(arc, { toValue: 0, duration: 0, useNativeDriver: true }),
      Animated.parallel([
        Animated.timing(bx, {
          toValue: to.x,
          duration: ms,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.timing(by, {
          toValue: to.y,
          duration: ms,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.timing(arc, {
          toValue: 1,
          duration: ms,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      ]),
    ]);
    hopAnim.current = a;
    a.start();
    // not stopped on the next word: a hop on its way lands by itself (see above)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lit, playing, layoutSeq, offset, words]);
  useEffect(() => () => hopAnim.current?.stop(), []);

  const H = Math.max(lh * 0.45, fs * 0.65);
  const ballStyle = useMemo(
    () => ({
      opacity: shown,
      transform: [
        { translateX: bx },
        {
          translateY: Animated.add(
            by,
            // a parabola, sampled
            arc.interpolate({
              inputRange: [0, 0.25, 0.5, 0.75, 1],
              outputRange: [0, -H * 0.75, -H, -H * 0.75, 0],
            })
          ),
        },
        { scaleX: squash.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] }) },
        { scaleY: squash.interpolate({ inputRange: [0, 1], outputRange: [1, 0.68] }) },
      ],
    }),
    [shown, bx, by, arc, squash, H]
  );

  return (
    <View
      style={[
        styles.wordRow,
        {
          paddingTop: R + 4,
          justifyContent:
            align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
        },
      ]}
    >
      {words.map((w, i) => (
        <View
          key={i}
          style={{ marginRight: w.joined ? 0 : gap }}
          onLayout={(e) => {
            const l = e.nativeEvent.layout;
            onWord(i, l.x, l.y, l.width);
          }}
        >
          <Text
            style={[
              textStyle,
              styles.wordText,
              i < lit
                ? { color: '#FFFFFF', textShadowColor: accent + '99', textShadowRadius: 10 }
                : { color: 'rgba(255,255,255,0.42)' },
            ]}
          >
            {w.text}
          </Text>
        </View>
      ))}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.ball,
          {
            width: R,
            height: R,
            borderRadius: R / 2,
            backgroundColor: accent,
            shadowColor: accent,
          },
          ballStyle,
        ]}
      />
    </View>
  );
};

/** Handwriting: a pen writes the word — its ink is uncovered left to right over the time the word
 *  is sung (a long note, a slow stroke) and a glowing nib rides the edge. Set in italics; what
 *  is not written yet waits as a faint pencil guide. The wipe is two opposite translations
 *  (native driver), the word measured once. */
const PenWord: React.FC<{
  text: string;
  lit: boolean;
  ms: number;
  accent: string;
  settled: boolean;
  textStyle: any;
  gap: number;
}> = React.memo(({ text, lit, ms, accent, settled, textStyle, gap }) => {
  const done = settled && lit;
  const v = useAnim(done ? 1 : 0);
  const [w, setW] = useState(0);
  const flat = StyleSheet.flatten(textStyle) || {};
  const fs: number = (flat.fontSize as number) || 25;
  const lh: number = (flat.lineHeight as number) || fs * 1.36;
  const fresh = useRef(true);
  const doneRef = useRef(done);
  useEffect(() => {
    if (fresh.current) {
      fresh.current = false;
      if (doneRef.current) return;
    }
    const a = lit
      ? Animated.timing(v, {
          toValue: 1,
          duration: ms,
          easing: Easing.bezier(0.3, 0.1, 0.4, 1),
          useNativeDriver: true,
        })
      : Animated.timing(v, { toValue: 0, duration: 140, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [lit, ms, v]);
  // italics lean past the measured box: the ink layer gets a little room on the right
  const pad = Math.round(fs * 0.3);
  const W = w + pad;
  const n = useMemo(
    () => ({
      outer: v.interpolate({ ...IN, outputRange: [-W, 0] }),
      inner: v.interpolate({ ...IN, outputRange: [W, 0] }),
      nibX: v.interpolate({ ...IN, outputRange: [0, Math.max(0, W - pad * 0.7)] }),
      nibOp: v.interpolate({
        inputRange: [0, 0.03, 0.96, 1],
        outputRange: [0, 1, 1, 0],
        extrapolate: 'clamp',
      }),
    }),
    [v, W, pad]
  );
  const nib = Math.max(5, Math.round(fs * 0.2));
  return (
    <View style={{ marginRight: gap }}>
      <Text
        onLayout={(e) => {
          const nw = e.nativeEvent.layout.width;
          if (Math.abs(nw - w) > 0.5) setW(nw);
        }}
        style={[
          textStyle,
          styles.wordText,
          { color: 'rgba(255,255,255,0.18)', fontStyle: 'italic' },
        ]}
      >
        {text}
      </Text>
      {w > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[styles.penClip, { width: W, transform: [{ translateX: n.outer }] }]}
        >
          <Animated.Text
            numberOfLines={1}
            style={[
              textStyle,
              styles.wordText,
              {
                width: W,
                color: '#FFFFFF',
                fontStyle: 'italic',
                textShadowColor: accent + '88',
                textShadowRadius: 8,
                transform: [{ translateX: n.inner }],
              },
            ]}
          >
            {text}
          </Animated.Text>
        </Animated.View>
      )}
      {w > 0 && !calm && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.nib,
            {
              width: nib,
              height: nib,
              borderRadius: nib / 2,
              top: Math.max(0, (lh - fs) * 0.5) + fs * 0.86 - nib / 2,
              backgroundColor: accent,
              shadowColor: accent,
              opacity: n.nibOp,
              transform: [{ translateX: n.nibX }],
            },
          ]}
        />
      )}
    </View>
  );
});

/** Chat: the sung line arrives as a message bubble in the accent colour — a little spring from
 *  its corner, like a new message — and its words fill as they are sung. */
const BubblePop: React.FC<{
  align: 'left' | 'center' | 'right';
  color: string;
  children: React.ReactNode;
}> = ({ align, color, children }) => {
  const a = useAnim(0);
  useEffect(() => {
    const anim = calm
      ? Animated.timing(a, { toValue: 1, duration: 160, useNativeDriver: true })
      : Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 9 });
    anim.start();
    return () => anim.stop();
  }, [a]);
  const n = useMemo(
    () => ({
      op: a.interpolate({ inputRange: [0, 0.35], outputRange: [0, 1], extrapolate: 'clamp' }),
      scale: a.interpolate({ inputRange: [0, 1], outputRange: [calm ? 1 : 0.55, 1] }),
      rise: a.interpolate({ inputRange: [0, 1], outputRange: [calm ? 0 : 12, 0] }),
    }),
    [a]
  );
  return (
    <Animated.View
      style={[
        styles.bubble,
        align === 'right' ? styles.bubbleR : align === 'center' ? styles.bubbleC : styles.bubbleL,
        {
          backgroundColor: color,
          shadowColor: color,
          opacity: n.op,
          transformOrigin:
            align === 'right'
              ? 'right bottom'
              : align === 'center'
                ? 'center bottom'
                : 'left bottom',
          transform: [{ translateY: n.rise }, { scale: n.scale }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
};

/** Lines settle to their effect's scale / opacity (no font-size jump, so the page never
 *  reflows), anchored on the side the text is aligned to. */
/** One timed line. Memoized: only rows whose look changes re-render on a line switch. */
const LyricRow: React.FC<{
  composition?:'poetry'|'editorial'|'stage';
  reading?: boolean;
  readMark?: boolean;
  line: LyricLine;
  idx: number;
  isActive: boolean;
  isPast: boolean;
  voiceSide?: 'left' | 'center' | 'right';
  transition?: LineTransition;
  distance?: number;
  // Static depth for the original effect. This is deliberately separate
  // from the cheap, small animated transition window around the current cue.
  depthDistance?: number;
  transitionMs?: number;
  cueStart?:number;
  liveCue?:boolean;
  preview?: boolean;
  endSec?: number;
  effect: LyricsEffect;
  accent: string;
  offset: number;
  playing: boolean;
  baseAlign: 'left' | 'center' | 'right';
  fontFamily: string | undefined;
  font: number;
  lineH: number;
  onRowLayout: (id: string, idx: number, y: number, h: number) => void;
  onRowPress: (line: LyricLine) => void;
  /** Settings › Motion › Lyrics depth: the sung line floats in front of the others. Only the
   *  lines next to it are bound to the tilt (≤ 3 views per sensor sample — binding every row
   *  made each sample update ~100 native views: the page lagged on the phone) */
  tilt?: boolean;
}> = React.memo(
  ({
    line, composition, reading, readMark,
    idx,
    isActive,
    isPast,
    voiceSide, transition = 'none', distance, depthDistance, transitionMs, cueStart, liveCue, preview,
    endSec,
    effect,
    accent,
    offset,
    playing,
    baseAlign,
    fontFamily,
    font,
    lineH,
    onRowLayout,
    onRowPress,
    tilt,
  }) => {
    const isDuetV2 = line.agent && line.agent.toLowerCase().includes('2');
    // Chat: a conversation — duet voices keep their sides, otherwise the lines take turns
    const bubble = effect === 'bubble';
    const side: 'left' | 'center' | 'right' = line.isBackground
      ? 'center'
      : isDuetV2
        ? 'right'
        : line.agent
          ? 'left'
          : idx % 2
            ? 'right'
            : 'left';
    const textAlign = voiceSide ?? (bubble ? side : line.isBackground ? 'center' : isDuetV2 ? 'right' : baseAlign);
    const look = lineLook(effect, accent, isActive, isPast, isActive?0:depthDistance??distance);
    // Very short successive cues would spend their entire life fading in.
    // Keep the active words and timing intact; skip the entrance, not the lyric.
    const dense = transitionMs !== undefined && transitionMs < 220;
    const staticScale=distance===undefined&&!isActive&&!tilt;
    const opacity=reading || readMark ? 1 : !composition||isActive||line.isBackground||bubble ? look.opacity :
      look.opacity*(composition==='stage' ? .68 : distance===1 ? 1 : .85);
    const origin=textAlign==='center'?'center':textAlign==='right'?'right':'left';
    const textStyle: TextStyle = line.isBackground
      ? {...styles.bgLineText, fontSize:font*0.74, lineHeight:lineH*0.8}
      : {
          fontSize: font,
          lineHeight: lineH,
          fontWeight: composition==='poetry'?'400':composition==='editorial'?'600':effect==='minimal'?'700':'800',
          ...(composition==='editorial'?{letterSpacing:-font*.023}:{}),
          // written without a time in the lyrics editor: its moment is a guess
          ...(line.estimated && !isActive ? { fontStyle: 'italic' as const } : null),
        };

    const lineContent = bubble && !isActive ? (
      <View
        style={[
          styles.bubble,
          textAlign === 'right'
            ? styles.bubbleR
            : textAlign === 'center'
              ? styles.bubbleC
              : styles.bubbleL,
          {
            backgroundColor: isPast ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.07)',
            shadowOpacity: 0,
          },
        ]}
      >
        <Text style={[textStyle, look.text, { textAlign: 'left', fontFamily }]}>
          {line.text}
        </Text>
      </View>
    ) : isActive ? (
      <ActiveLine
        line={line}
        endSec={endSec}
        effect={effect}
        accent={accent}
        offset={offset}
        playing={playing}
        textStyle={[textStyle, { textAlign, fontFamily }]}
        align={textAlign}
        gap={font * 0.27}
      />
    ) : (
      <Text style={[textStyle, look.text, { textAlign, fontFamily },
        (reading || readMark) && {color: readMark ? '#fff' : isPast ? '#ffffffa8' : '#ffffffbf'}]}>{line.text}</Text>
    );

    return (
      <Tap
        feedback="opacity"
        testID={readMark ? 'lyrics-reading-line' : undefined}
        onLayout={(e) =>
          onRowLayout(line.id, idx, e.nativeEvent.layout.y, e.nativeEvent.layout.height)
        }
        disabled={preview}
        focusable={preview ? false : undefined}
        accessibilityRole={preview ? 'text' : 'button'}
        accessibilityLabel={line.text}
        accessibilityState={preview ? undefined : {selected: isActive}}
        {...(Platform.OS === 'web' && !preview && isActive ? {'aria-current': 'time'} : {})}
        onPress={() => onRowPress(line)}
        style={[
          styles.lineWrap,
          preview && {paddingVertical: 6},
          Platform.OS==='web'&&staticScale?({contain:'layout style'} as object):null,
          composition==='stage' && {paddingVertical:17},
          composition==='editorial' && {paddingHorizontal:6},
          readMark && !isActive && {backgroundColor:accent+'18',borderRadius:12},
          isActive &&
            (effect === 'glow' || effect === 'wave') && {
              backgroundColor: 'rgba(255,255,255,0.06)',
              borderRadius: 16,
            },
        ]}
      >
        {isActive && !preview && !line.isBackground && (reading || (!bubble && textAlign!=='center')) && (
          <View pointerEvents="none" accessible={false} testID="lyrics-score-cue"
            style={[styles.readerCue, {backgroundColor: accent},
              textAlign === 'right' ? {right: 0} : {left: 0}]}/>
        )}
        {staticScale
          ? <View style={{transformOrigin:origin,opacity,transform:[{scale:look.scale}]}}>{lineContent}</View>
          : <LineMotion preview={preview} mode={dense?'none':transition} distance={distance}
              duration={transitionMs} cueStart={cueStart} liveCue={liveCue} toneSize={font}>
              <LineScale
                instant={dense}
                key={textAlign+(bubble?'-chat':'')}
                scale={look.scale} opacity={opacity} origin={origin}
                linger={!isActive && distance===-1 && transition==='cross'}
                depth={tilt?-8:0} lift={isActive}
              >
                {lineContent}
              </LineScale>
            </LineMotion>}
      </Tap>
    );
  }
);

const LineScale: React.FC<{
  scale: number;
  opacity: number;
  origin: 'left' | 'center' | 'right';
  /** points this line slides with the tilt: < 0 in front of the page (against the eye), > 0
   *  behind it (with the eye) — the sung line floats over the rest */
  depth?: number;
  /** how far forward it floats eases in / out (the line being sung is lifted), so the float
   *  hands over from line to line without a jump */
  lift?: boolean;
  linger?: boolean;
  instant?: boolean;
  children: React.ReactNode;
}> = ({ scale, opacity, origin, depth = 0, lift = false, linger = false, instant, children }) => {
  const quiet = React.useContext(QuietLyrics) || instant;
  const s = useAnim(scale);
  const o = useAnim(opacity);
  const k = useAnim(lift ? 1 : 0);
  const liftTarget=useRef(lift?1:0);
  const wasTilted=useRef(!!depth&&!quiet);
  const scaleTarget=useRef(scale);
  const opacityTarget=useRef(opacity);
  const lingerRef=useRef(linger);
  lingerRef.current=linger;
  // Hundreds of rows can mount when a long score opens. Their values are
  // initialized on target; do not schedule pointless fades/springs for them.
  useEffect(() => {
    const next=lift?1:0;
    const changed=next!==liftTarget.current;
    liftTarget.current=next;
    const hadDepth=wasTilted.current;
    wasTilted.current=!!depth&&!quiet;
    if (!depth || quiet) {if(changed||hadDepth)k.setValue(next);return;}
    if(!changed)return;
    const animation=Animated.timing(k,{
      toValue:next,duration:380,easing:Easing.out(Easing.cubic),
      useNativeDriver:true,isInteraction:false,
    });
    animation.start();
    return ()=>animation.stop();
  }, [lift, depth, quiet, k]);
  const shift = useMemo(
    () =>
      depth && !quiet
        ? [
            { translateX: Animated.multiply(Tilt.x, Animated.multiply(k, depth)) },
            { translateY: Animated.multiply(Tilt.y, Animated.multiply(k, depth * 0.7)) },
          ]
        : [],
    [depth, quiet, k]
  );
  useEffect(() => {
    const changed=scaleTarget.current!==scale;
    scaleTarget.current=scale;
    if(quiet){s.setValue(scale);return;}
    if(!changed)return;
    const animation=Animated.spring(s,{
      toValue:scale,useNativeDriver:true,isInteraction:false,speed:22,bounciness:2,
    });
    animation.start();
    return ()=>animation.stop();
  }, [scale, s, quiet]);
  useEffect(() => {
    const changed=opacityTarget.current!==opacity;
    opacityTarget.current=opacity;
    if(quiet){o.setValue(opacity);return;}
    if(!changed)return;
    const animation=Animated.timing(o,{
      toValue:opacity,duration:lingerRef.current?360:190,
      easing:lingerRef.current?Easing.in(Easing.quad):Easing.out(Easing.quad),
      useNativeDriver:true,isInteraction:false,
    });
    animation.start();
    return ()=>animation.stop();
  }, [opacity, o, quiet]);
  return (
    <Animated.View
      style={{ transformOrigin: origin, opacity: o, transform: [...shift, { scale: s }] }}
    >
      {children}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  followDock:{alignItems:'center',paddingTop:4,paddingBottom:4,paddingHorizontal:4},
  backPill: {
    maxWidth:'100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 44,
    borderRadius: 99,
    borderWidth: 1,
    backgroundColor: 'rgba(12,12,18,0.82)',
  },
  backPillText: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 14,
  },
  // Keep the action inside the player stage. Grow to center short copy, but let long
  // translated or scaled text retain its natural height and scroll above playback controls.
  emptyViewport: { flex: 1, minHeight: 0, alignSelf: 'stretch' },
  emptyContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32, gap: 14 },
  helperText: {
    color: HOLYSIC_COLORS.textSecondary,
    fontSize: 14.5,
    textAlign: 'center',
    lineHeight: 21,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  retryText: { fontSize: 13.5, fontWeight: '700' },
  plainLine: {
    color: 'rgba(255,255,255,0.88)',
    fontWeight: '700',
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  plainNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 8,
    marginBottom: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  plainNoteTitle: { color: '#FFF', fontSize: 13, fontWeight: '800' },
  plainNoteText: { color: 'rgba(255,255,255,0.6)', fontSize: 11.5, marginTop: 1 },
  emptyActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
  },
  readerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  readerCue: { position: 'absolute', top: 16, bottom: 16, minHeight: 10, width: 2, borderRadius: 1 },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 8,
    marginBottom: 4,
    minHeight: 44,
  },
  toolbarCompact:{justifyContent:'flex-start',gap:0},
  compactIcon:{width:44,borderRadius:12,position:'relative',flexShrink:0},
  providerFlex:{flex:1,minWidth:0},
  toolsChosen:{backgroundColor:'rgba(255,255,255,0.12)'},
  toolsTray:{
    marginBottom:4,marginHorizontal:2,
    gap:2,padding:5,flexDirection:'row',alignItems:'center',flexWrap:'wrap',
    borderRadius:16,borderWidth:StyleSheet.hairlineWidth,borderColor:'#e8e3ef44',backgroundColor:'#221f2a',
  },
  toolNarrow:{paddingHorizontal:4,gap:4},
  toolItem:{minHeight:44,minWidth:76,flexGrow:1,paddingHorizontal:8,gap:6,flexDirection:'row',alignItems:'center'},
  toolLabel:{fontSize:13,fontWeight:'700',color:'#faf7ff',flexShrink:1},
  toolValue:{fontSize:12,fontWeight:'700'},
  pipTray:{width:44,minHeight:44,alignItems:'center',justifyContent:'center',flexShrink:0},
  findBtn: { marginLeft: 'auto', marginRight: 6, width: 32, flexShrink: 0 },
  providerBadge: {
    marginRight: 6,
    minWidth: 44,
    minHeight: 44,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 5,
    paddingVertical: 5,
  },
  providerTight: { gap: 4 },

  providerText: {
    flexShrink: 1,
    fontSize: 11.5,
    fontWeight: '700',
  },
  offsetGroup: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.08)',
    marginLeft: 8,
    marginRight: 8,
  },
  offsetBtn: { width: 28, height: 26, alignItems: 'center', justifyContent: 'center' },
  offsetLabelWrap: { paddingHorizontal: 2 },
  offsetGroupTight: { marginLeft: 0, marginRight: 6 },
  offsetLabelTight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 26,
  },
  offsetLabelNarrow: { minWidth: 0 },
  offsetLabel: {
    color: '#FFF',
    fontSize: 11.5,
    fontWeight: '800',
    minWidth: 46,
    textAlign: 'center',
  },
  toolsDot: { position: 'absolute', top: 9, right: 8, width: 6, height: 6, borderRadius: 3 },
  alignBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    height: 32,
    justifyContent: 'center',
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  scrollContent: {
    paddingVertical: 20,
    paddingHorizontal: 8,
    paddingBottom: 90,
  },
  lineWrap: {
    paddingVertical: 11,
    paddingHorizontal: 12,
    marginVertical: 2,
  },
  // one size for every line — the active one is scaled, not re-laid-out
  lineText: {
    fontSize: 25,
    fontWeight: '800',
    lineHeight: 35,
  },
  lineTextActive: {
    fontSize: 25,
    fontWeight: '800',
    lineHeight: 35,
  },
  bgLineText: {
    fontSize: 16.5,
    fontStyle: 'italic',
    fontWeight: '600',
    lineHeight: 24,
  },
  wordRow: { flexDirection: 'row', flexWrap: 'wrap' },
  // Sing-along: the ball (positioned by its transform)
  ball: {
    position: 'absolute',
    left: 0,
    top: 0,
    shadowOpacity: 0.9,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  // Handwriting: the wipe over the ink, and the pen nib riding its edge
  penClip: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
  nib: {
    position: 'absolute',
    left: 0,
    shadowOpacity: 1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  // Chat: a message bubble; the corner on its own side is tucked in, like a speech tail
  bubble: {
    maxWidth: '88%',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 22,
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
  },
  bubbleL: { alignSelf: 'flex-start', borderBottomLeftRadius: 6 },
  bubbleR: { alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  bubbleC: { alignSelf: 'center' },
  // the word box sizes to the word; lines keep their height
  wordText: { textAlign: 'left' },
  wordLit: { position: 'absolute', left: 0, top: 0 },
  // a highlighter stroke: the lower ⅔ of the line, slightly past the word's start
  // a speck of a dissolving word (starts on the word's middle, flies up as it fades)
  markerBand: {
    position: 'absolute',
    left: -3,
    right: 0,
    top: '24%',
    bottom: '10%',
    borderRadius: 5,
    opacity: 0.92,
  },
  footerText: {
    color: 'rgba(255,255,255,0.32)',
    fontSize: 11.5,
    textAlign: 'center',
    marginTop: 28,
  },
});

/** the lyrics screen's own line renderer + sizes, for the lyrics editor's live preview */
export const LyricPreviewRow = LyricRow;

export function LyricsPicker({onClose, settings = false, scopedMotion,initialClassic}: {
  onClose:()=>void;settings?:boolean;scopedMotion?:boolean;initialClassic?:boolean;
}) {
  return <LyricStyleSheet onClose={onClose} settings={settings} scopedMotion={scopedMotion} initialClassic={initialClassic} effects={LYRICS_EFFECTS} Row={LyricRow}/>;
}
export type PreviewRowProps = React.ComponentProps<typeof LyricRow>;
export const LYRIC_SIZES = SIZES;
