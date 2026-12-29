import {coverRoomGradient} from '../../services/artwork/playerRoom';
import {nowPlayingEdition} from '../../services/library/recordingHints';
import {useNativeViewport} from '../ui/NativeViewport';
import {queueGeometry} from '../../services/ui/iosViewport';
import {useMiuSet} from '../../hooks/useMiuSet';
import {MiuSetPanel,MiuSetRow} from './MiuSetPanel';
import {canUseCover,deckOrder,lowerBy,type Tool} from '../../services/ui/handedness';
import {useHandedness} from '../../services/ui/handednessStore';
import {CoverPad} from './CoverPad';
import {useCheckedKeys} from '../ui/useCheckedKeys';
import {useSpaceHold} from '../../services/spaces/runtime';
import {touchStart,touchEnd} from '../../services/spaces/gate';
import {RadioCover} from './RadioCover';
import { Lens, LiquidGlass, LiquidScene, useLiquidGlass } from './LiquidMaterial';
import {StyleStudio,Sleeve,serif,useSessionLook} from './StyleStudio';
import {origin,resolveLook,type SeekPreview} from '../../services/playback/playerLook';
import {lyricAt} from '../../services/lyrics/passage';
import type {LyricsData} from '../../types/music';
import {LyricsFinder} from './LyricsFinder';
import { lyricType } from '../../services/lyrics/lyricStyle';
import {isLocalTrack} from '../../services/local/localLibrary';
import {useQueueDj} from '../../hooks/useQueueDj';
import {useListeningDj} from '../../hooks/useListeningDj';
import {ListeningMark,ListeningReview,ListeningRow,type ListeningDraft} from './ListeningDjPanel';
// Full-Screen HolySic Player Modal — Flagship, Turntable, iPod, Poster & Bedside Presets + Queue, Lyrics, Sleep Timer & Diagnostics

import { SignalPathList } from '../audio/SignalPathList';
import { useSignalPath } from '../audio/useSignalPath';
import { PlayerPaneBus, type QueueFocus } from '../../services/ui/playerPaneBus';
import { usePositionSecWhile } from '../../services/audio/playbackClock';
import { useAppActive, useOnScreen } from '../../services/appActivity';
import { formatSleepLeft, SleepClock, useSleepRemaining } from '../../services/audio/sleepClock';
import { formatSleepLength, SleepCustomPicker } from './SleepCustomPicker';
import { audioEngine } from '../../services/audio/audioEngine';
import * as Clipboard from 'expo-clipboard';
import { FitStage } from './FitStage';
import { ScrubBar } from './ScrubBar';
import { railTime } from './precisionRail';
import { AudioOutput, useAudioOutput } from '../../services/audio/audioOutput';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  LayoutAnimation,
  Modal,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  Keyboard,
  useWindowDimensions,
  View, type ViewStyle,
} from 'react-native';
import { ArtworkImage } from '../ArtworkImage';
import { PlayerSleeve } from './PlayerSleeve';
import {
  AmbientBackdrop,
  CoverGlow,
  useAmbientColors,
  useAmbientEnergy,
} from '../ambient/AmbientLight';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {useOwnedScreenWake} from '../../services/ui/useOwnedScreenWake';
import {
  cleanHides,
  MinimalItem,
  minimalHas,
  PLAYER_STYLE_META,
  PlayerStyle,
} from '../../constants/preferences';
import { useIdleDim } from '../../hooks/useIdleDim';
import { Pip, usePipState } from '../../services/pip/pip';
import { DISPLAY_SERIF, HOLYSIC_COLORS, resolveFontFamily } from '../../constants/theme';
import { CoverEnding, useClosing, useEndingBlock, useLyricCurtainDuration } from './Ending';
import {useCurtainReading} from './LyricCurtain';
import { isLyricsEditorActive } from '../../services/lyrics/editingSession';
import { canShowEnding, closingEffect, lyricTailTiming } from '../../services/playback/ending';
import { useHolySic } from '../../context/HolySicContext';
import { formatTimeSec } from '../HolySicIcons';
import { useHoldSeek } from '../../hooks/useHoldSeek';
import {usePlaybackTap} from '../../hooks/usePlaybackTap';
import {JukeboxPane} from './JukeboxPane';
import { QueuePane, type QueueDraft } from './QueuePane';
import { SpectrumBars } from './SpectrumBars';
import { BedsideClockView } from './BedsidePlayer';
import { IpodClassicView } from './IpodPlayer';
import { LyricsStrip, LyricsView, lyricsStripHeight, type ReaderTransport } from './LyricsView';
import type { LyricReadingPlace } from '../../services/lyrics/readingPlace';
import { useOffsetPanel } from './LyricsOffsetPanel';
import { TurntableVinylStage } from './TurntablePlayer';
import { DownloadIsland } from '../download/DownloadIsland';
import { SheetSlot, useModalLayer, usePresentGate } from '../overlay/ModalLayers';
import { LikeHeart } from '../ui/LikeHeart';
import { Tap } from '../ui/Tap';
import { Reveal } from '../ui/Reveal';
import { NativeMenu, nativeMenuAvailable, MenuItem } from '../ui/NativeMenu';
import { useTrackMenu } from '../menu/useTrackMenu';
import { MorphIcon, NudgeIcon } from '../ui/MorphIcon';
import { PlayerCover, PlayerStack } from '../../services/ui/playerStack';
import { MusicVideoStage, VideoAmbient } from '../video/VideoSurfaces';
import {
  useVideoHidden,
  useVideoState,
  VideoHidden,
  videoWanted,
  VideoStore,
} from '../../services/video/videoStore';
import { openMvOptions } from '../video/MvOptionsSheet';
import { MvFullscreen } from '../video/MvFullscreen';
import { Orientation } from '../../services/ui/orientation';
import { perfCount } from '../../services/perfProbe';
import { TiltCard, useMotionReach, useTilt } from '../motion/TiltLayers';
import { DustField } from '../motion/DustField';
import { dismissLyricsEditorIfOpen, openLyricsEditor } from './LyricsEditor';
import { PipButton } from './PipButton';
import { GlassFill } from '../ui/GlassFill';

// 'tools': the minimal player's ⋯ where there is no native menu (web) — the hidden buttons
type SubPane = 'artwork' | 'lyrics' | 'queue' | 'pair' | 'sleep' | 'diagnostics' | 'styles' | 'tools';

/** gap between the two landscape columns */
const LAND_GAP = 20;
const PLAYER_ORIENTATIONS: ('portrait' | 'landscape' | 'landscape-left' | 'landscape-right')[] = [
  'portrait',
  'landscape',
  'landscape-left',
  'landscape-right',
];


export const FullPlayerModal: React.FC = () => {
  perfCount('render:FullPlayer');
  const rootInsets = useSafeAreaInsets();
  const {
    isPlayerOpen,
    setIsPlayerOpen,
    currentTrack,
    resolvedStream,
    isPlaying,
    isBuffering,
    durationSec,
    volume,
    togglePlay,
    playNext,
    playPrevious,
    seekTo,
    setVolume,
    shuffle,
    toggleShuffle,
    repeatMode,
    cycleRepeat,
    isLiked,
    toggleLike,
    setActionTrack,actionTrack,isAudioLabOpen,collectionTarget,
    setIsAudioLabOpen,
    audioLab,
    sleepActive,
    showToast,
    sleepEndOfTrack,
    setSleepTimer,
    darkPalette: palette,
    prefs:basePrefs, queue,queueIndex,listeningOrder,playlists,lyrics,lyricsOffsetSec,isLoadingLyrics,queuePlaybackToken,
    updatePrefs,
    seekBy,
    loudnessLabel,
    ambient, playerRoomArtwork,
    perfSaver,
    haptic,
  } = useHolySic();
  const {value:controls}=useHandedness();
  const sessionLook=useSessionLook();
  const playingRow=queue[queueIndex];
  const editionHint=React.useMemo(()=>isPlayerOpen&&currentTrack?nowPlayingEdition(currentTrack,queue):'',
    [isPlayerOpen,currentTrack,queue]);
  const followingRow=queue[listeningOrder[0]];
  const sourceList=playingRow?.id===currentTrack?.id?origin(playingRow)?.playlist:undefined;
  const look=resolveLook(basePrefs,currentTrack,sourceList&&playlists.some(pl=>pl.id===sourceList)?sourceList:undefined,sessionLook);
  const prefs=look.style===basePrefs.playerStyle?basePrefs:{...basePrefs,playerStyle:look.style};
  const queueDj=useQueueDj();
  const miu=useMiuSet(queueDj.end>0);
  const liveDj=useListeningDj(queueDj.end>0||!!miu.j||miu.visible);
  const bitPath = useSignalPath();
  const playerVisible = usePresentGate(isPlayerOpen && !!currentTrack, 'player');
  useModalLayer('player', playerVisible);
  const ambientColors = useAmbientColors();
  // Hooks must run before the early return below
  const ambientOn = ambient.level > 0 && prefs.playerStyle !== 'BEDSIDE' && !prefs.pureBlack;
  const trackMenu = useTrackMenu();
  const [nudge, setNudge] = useState({ back: 0, fwd: 0 });

  // A temporary sheet must not unmount the underlying list, its undo receipt
  // or the current lyric position. A different main tab replaces it normally.
  const [{pane,under},navigate]=useState<{pane:SubPane;under?:'queue'|'lyrics'}>({pane:'artwork'});
  const setPane=useCallback((target:React.SetStateAction<SubPane>)=>{
    navigate(old=>{
      const next=typeof target==='function'?target(old.pane):target;
      if(next===old.pane)return old;
      const sheet=next==='sleep'||next==='diagnostics'||next==='tools';
      const source=old.under??old.pane;
      return {pane:next,under:sheet&&(source==='lyrics'||source==='queue')?source:undefined};
    });
  },[]);
  const surface=under??pane;
  const dismissSheet=()=>setPane(under??'artwork');
  const [extraControls,setExtraControls]=useState(false);
  useEffect(()=>{setExtraControls(false)},[surface,isPlayerOpen]);
  // A single reading surface, never a second player. A late tap from the mini
  // ticker or a new occurrence of the same song cannot keep its controls hidden.
  // Keep this sheet above the player rail so another pane cannot discard
  // a reading position or a running passage loop.
  const [passage,setPassage]=useState<PlayerPassage>();
  const livePassage=useRef<PlayerPassage | undefined>(undefined);
  const alignPassage=useRef<PlayerPassage | undefined>(undefined);
  const [readingToken, setReadingToken] = useState<number>();
  const readingPlace = useRef<LyricReadingPlace | undefined>(undefined);
  const resetLyricRead = useRef<(() => void) | undefined>(undefined);
  const seekWhileReading = useCallback((seconds:number)=>{
    if(!Number.isFinite(seconds) || seconds<0)return;
    readingPlace.current=undefined;
    seekTo(seconds);
    resetLyricRead.current?.();
  },[seekTo]);
  const playbackOccurrence = queuePlaybackToken();
  useEffect(() => {
    if (readingPlace.current && (readingPlace.current.lyrics !== lyrics || readingPlace.current.token !== playbackOccurrence))
      readingPlace.current = undefined;
  }, [lyrics, playbackOccurrence]);
  const lyricSurface = (pane === 'lyrics' || (pane === 'artwork' && look.style === 'TYPOGRAPHY')) &&
    !isLoadingLyrics && !!currentTrack && lyrics?.trackId === currentTrack.id && !!lyrics.lines.length;
  const viewport=useNativeViewport(playerVisible);
  const windowSize=useWindowDimensions();
  const {fontScale}=windowSize;
  const {width:winW,height:winH}=viewport.frame??windowSize;
  const insets=viewport.frame??rootInsets;
  const keyboard=queueGeometry(winW,winH,insets,pane==='queue'?viewport.overlap:0,fontScale);
  const readerRequested = readingToken !== undefined && readingToken === queuePlaybackToken() && lyricSurface;
  const offsetPanel = useOffsetPanel(isPlayerOpen && lyricSurface && lyrics?.synced ? lyrics : null,
    queuePlaybackToken());
  useEffect(() => {
    if (!readerRequested || !isPlayerOpen) setReadingToken(undefined);
  }, [readerRequested, isPlayerOpen]);
  const [mvOnCard, setMvOnCard] = useState(false);
  const liquid = look.style === 'LIQUID';
  const glass = useLiquidGlass(liquid);
  // The Liquid scene is stationary. Don't sample spectrum or move an invisible backdrop.
  const ambientVisible = !liquid || (glass && (pane!=='artwork' || mvOnCard));
  const [lyricsTools,openLyricsTools]=useState(0);
  const studioReturn=useRef<SubPane>('artwork');
  const studioBack=useRef<(() => boolean)|null>(null);
  const openStudio=()=>{studioReturn.current=pane==='tools'||pane==='styles'?'artwork':pane;setPane('styles')};
  const closeStudio=()=>setPane(studioReturn.current);
  const toggleLyrics=()=>{
    if(look.style==='TYPOGRAPHY'&&pane==='artwork')openLyricsTools(n=>n+1);
    else setPane(p=>p==='lyrics'?'artwork':'lyrics');
  };
  const [queueFocus, setQueueFocus] = useState<QueueFocus>();
  const queueDraft = useRef<QueueDraft | null>(null);
  const queueOrigin=useRef<SubPane>('artwork');
  const queueTrigger=useRef<View>(null);
  const queueBack=useRef<(() => boolean)|null>(null);
  const pairBack=useRef<(() => boolean)|null>(null);
  const openQueue=()=>{
    if(surface!=='queue'&&surface!=='pair')queueOrigin.current=surface==='lyrics'?'lyrics':'artwork';
    setPane('queue');
  };
  const closeQueue=()=>{
    setQueueFocus(undefined);
    setPane(queueOrigin.current);
    if(Platform.OS==='web')requestAnimationFrame(()=>queueTrigger.current?.focus());
  };
  const toggleQueue=()=>pane==='queue'?closeQueue():openQueue();
  const seenSuggestion=useRef('');
  const listeningDraft=useRef<ListeningDraft|null>(null);
  const suggestionButton=useRef<View>(null);
  const queueDone=useRef<View>(null);
  const [openedSuggestion,openSuggestion]=useState('');
  const canReview=queueDj.enabled && !queueDj.end && liveDj.phase==='ready' && !!liveDj.id && liveDj.tracks.length>0;
  const reviewingSuggestion=canReview && surface==='queue' && liveDj.id===openedSuggestion;
  const backToQueue=()=>openSuggestion('');
  // A queue change can retire the offer while a keyboard user is on a
  // checkbox. Restore focus inside the queue, never to the underlying app.
  const wasReviewing=useRef(false);
  useEffect(()=>{
    const restore=wasReviewing.current&&!reviewingSuggestion&&isPlayerOpen&&pane==='queue';
    wasReviewing.current=reviewingSuggestion;
    if(restore&&Platform.OS==='web'&&document.activeElement===document.body){
      (suggestionButton.current??queueDone.current)?.focus();
    }
  },[reviewingSuggestion,isPlayerOpen,pane]);
  useEffect(()=>{
    if(canReview&&isPlayerOpen&&pane==='queue')seenSuggestion.current=liveDj.id;
    if(!canReview||liveDj.id!==listeningDraft.current?.id)listeningDraft.current=null;
    if(!isPlayerOpen||!reviewingSuggestion)openSuggestion('');
  },[canReview,liveDj.id,isPlayerOpen,pane,reviewingSuggestion]);
  useEffect(() => {
    if (!isPlayerOpen || (surface !== 'queue' && surface !== 'pair')) queueDraft.current = null;
  }, [isPlayerOpen, surface]);

  // sleep pane: the custom hours/minutes picker replaces the presets while open
  const [sleepCustom, setSleepCustom] = useState(false);
  useEffect(() => {
    if (pane !== 'sleep') setSleepCustom(false);
  }, [pane]);
  // phone turned sideways (or a wide window / iPad in landscape): two columns
  // A shallow phone can give a little width to the transport: its
  // FitStage already scales the sleeve, so keeping a 240pt art column
  // would push Lyrics and Queue outside a 568×320 viewport.
  const pocketSplit = look.style==='FLAGSHIP' && pane==='artwork' && winH<440;
  const minStage = pocketSplit ? 180 : liquid || lyricSurface ? 208 : winH < 390 && look.style !== 'IPOD' ? 220 : 240;
  const minTransport = liquid ? 286 : 280;
  const landscape = !keyboard.editing && winW > winH * 1.15 &&
    winW - Math.max(20,insets.left) - Math.max(20,insets.right) - LAND_GAP >= minStage + minTransport;
  // short landscape (phones): tighter controls so the right column fits without scrolling
  const landTight = landscape && winH < 520;
  // the nightstand clock goes wide instead (like StandBy): one column, its own buttons
  const twoCol = landscape && !(prefs.playerStyle === 'BEDSIDE' && pane === 'artwork');
  const shallowSplit = twoCol && winH < 350;
  // While aligning on a short phone, borrow the small reader transport
  // upright, or keep transport alongside in landscape. Closing restores
  // the person's view; rotation never consumes the chosen line.
  const fitOffset = !!offsetPanel.active && winH < 640;
  const reading = fitOffset ? !twoCol : readerRequested;
  // Phones and the narrow landscape column stack the icon above its
  // label. Scaled Flagship labels can wrap once instead of disappearing.
  const flagship = look.style === 'FLAGSHIP';
  const compactDeck = winW < (flagship ? 480 : 400) || twoCol;
  const tinyDeck = winW < 350; // iPhone SE 1st gen / 320pt
  // Keep search and editing reachable on a short queue. Its seek rail is inside More.
  const compactQueue = surface === 'queue' && !landscape && winH - insets.top - insets.bottom < 750;
  const hasSheet = pane==='sleep' || pane==='tools' || pane==='diagnostics';
  const paneDock = !landscape && (surface==='queue'||surface==='lyrics'||hasSheet);
  const dockSeek = surface==='lyrics'||(surface==='queue'&&!compactQueue);
  const tightTimer = shallowSplit && pane==='sleep' && !sleepCustom && (sleepActive || sleepEndOfTrack);
  const roomyPane = landscape && winH < 350;
  // the music video, full screen (a layer over the player)
  const [mvFull, setMvFull] = useState(false);
  const dismissFullTray = useRef<(() => void) | null>(null);
  useSpaceHold(mvFull);
  const switchKeys = useCheckedKeys('switches');
  // a full-screen editor or the video full screen covers the player: its parts rest
  const onScreen = useOnScreen();
  const calmScene=ambient.reduceMotion||ambient.lowPower||!look.motion||prefs.motionFx==='off';
  const transportSeen=isPlayerOpen&&playerVisible&&onScreen&&!mvFull&&!actionTrack&&!isAudioLabOpen&&!collectionTarget;
  const ff=useHoldSeek(seekBy,1,queuePlaybackToken,transportSeen);
  const rw=useHoldSeek(seekBy,-1,queuePlaybackToken,transportSeen);
  const trackTap=usePlaybackTap(queuePlaybackToken,transportSeen);
  const animateRoom=isPlayerOpen&&playerVisible&&onScreen&&!mvFull&&pane==='artwork'&&!lyricSurface&&
    !mvOnCard&&ambientVisible&&ambientOn&&!calmScene;
  const energy=useAmbientEnergy(animateRoom, ambient.breathing, isPlaying);
  const intro=useRef(new Animated.Value(1)).current;
  const rowId=origin(playingRow)?.key||currentTrack?.id;
  const lastIntro=useRef<string|undefined>(undefined);
  useEffect(()=>{
    if(!isPlayerOpen||pane!=='artwork'||look.style!=='CINEMATIC'||calmScene||prefs.motionCover===false||lastIntro.current===rowId){intro.setValue(1);return;}
    lastIntro.current=rowId;
    intro.setValue(0);
    const anim=Animated.timing(intro,{toValue:1,duration:730,isInteraction:false,useNativeDriver:Platform.OS!=='web'});
    anim.start();return ()=>anim.stop();
  },[intro,rowId,look.style,calmScene,prefs.motionCover,isPlayerOpen,pane]);
  useEffect(() => {
    if (!isPlayerOpen) { setPane(p=>p==='styles'?'artwork':p==='pair'?'queue':p); setQueueFocus(undefined); setMvFull(false); }
  }, [isPlayerOpen]);
  // the player may turn with the phone while it is open; the rest of the app stays portrait
  const rotate = isPlayerOpen && prefs.playerRotate !== false;
  useEffect(() => {
    Orientation.setBase(rotate ? 'auto' : 'portrait');
  }, [rotate]);
  const pipDismiss = useRef<View>(null);
  const playerOptions = useRef<View>(null);
  const playerPresented=useRef(false);
  playerPresented.current=isPlayerOpen&&playerVisible&&!mvFull;
  const sleepTrigger = useRef<View>(null);
  const qualityTrigger = useRef<View>(null);
  const customTrigger = useRef<View>(null);
  const sheetDone = useRef<View>(null);
  const lastSheet = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (Platform.OS!=='web') return;
    const from = lastSheet.current;
    const sheet = pane==='sleep'&&sleepCustom ? 'custom' : pane;
    lastSheet.current = sheet;
    if (!isPlayerOpen || mvFull || sheet===from) return;
    // Preserve normal Tab flow behind the card. Escape from custom hours
    // returns to the exact row, not the album or the beginning of the app.
    if (sheet==='sleep' && from==='custom') customTrigger.current?.focus();
    else if (sheetDone.current) sheetDone.current.focus();
    else if ((pane==='artwork'||pane==='lyrics'||pane==='queue') && document.activeElement===document.body) {
      if (from==='tools') playerOptions.current?.focus();
      if (from==='diagnostics') qualityTrigger.current?.focus();
      if (from==='sleep' || from==='custom') (sleepTrigger.current ?? playerOptions.current)?.focus();
    }
  }, [pane, sleepCustom, isPlayerOpen, mvFull]);
  const wasFull = useRef(false);
  useEffect(() => {
    const returning = wasFull.current && !mvFull;
    wasFull.current = mvFull;
    if (!returning || Platform.OS !== 'web' || !isPlayerOpen) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        (playerOptions.current ?? pipDismiss.current)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [isPlayerOpen, mvFull]);
  const wantsPipFocus = useRef(false);
  const focusPipReturn = useCallback(() => {
    if (Platform.OS !== 'web' || !wantsPipFocus.current || !pipDismiss.current) return;
    wantsPipFocus.current = false;
    pipDismiss.current.focus();
  }, []);
  // Widget deep links and the web floating window open a specific listening pane.
  useEffect(
    () =>
      PlayerPaneBus.subscribe((p) => {
        setQueueFocus(typeof p !== 'string' && p.kind === 'queue' ? p.focus : undefined);
        openSuggestion('');miu.close();
        setReadingToken(typeof p !== 'string' && p.kind === 'lyrics' ? p.readingToken : undefined);
        const pip = typeof p !== 'string' && p.kind === 'pip';
        const target=typeof p==='string'?p:p.kind==='pip'?p.pane:p.kind;
        wantsPipFocus.current = pip;
        if (pip) {
          setMvFull(false);
          // When the Player was already open, Modal.onShow will not run again.
          requestAnimationFrame(focusPipReturn);
        }
        if(target==='queue')queueOrigin.current='artwork';
        setPane(target);
        PlayerPaneBus.consume();
      }),
    [focusPipReturn]
  );
  const output = useAudioOutput();
  // IPA builds: the volume slider drives the real iPhone volume (synced with the side buttons)
  const systemVol = output.systemVolume;
  const outName = output.route?.outputs?.[0];
  const outIsExternal = !!outName && !/Speaker|Receiver/i.test(outName.type);

  // ── swipe down to close (the player follows the finger, the app shows through behind it) ──
  const { height: screenH } = useWindowDimensions();
  // shared with App.tsx: the app behind recedes / returns as the sheet is dragged (card stack)
  const dragY = PlayerStack.drag;
  const closePlayer = () => {
    PlayerCover.set(false);
    setIsPlayerOpen(false);
  };
  // the sheet only becomes a moving (transformed, rounded) layer while it's being dragged
  const [dragging, setDragging] = useState(false);
  const swipeRef = useRef({
    close: closePlayer,
    h: screenH,
    next: playNext,
    prev: playPrevious,
    haptic,
    pane,
    skip: prefs.swipeToSkip !== false && transportSeen && pane==='artwork',
    token:queuePlaybackToken,
    still:calmScene,
  });
  swipeRef.current = {
    close: closePlayer,
    h: screenH,
    next: playNext,
    prev: playPrevious,
    haptic,
    pane,
    skip: prefs.swipeToSkip !== false && transportSeen && pane==='artwork',
    token:queuePlaybackToken,
    still:calmScene,
  };
  useEffect(() => {
    PlayerStack.setOpen(playerVisible);
    if (playerVisible) {
      dragY.stopAnimation();
      dragY.setValue(0);
      setDragging(false);
    }
  }, [playerVisible, dragY]);
  // presented, slid in and resting: nothing of the app behind can be seen
  const restingOpen = playerVisible && isPlayerOpen && !dragging;
  useEffect(() => {
    if (!restingOpen) {
      PlayerCover.set(false);
      return;
    }
    const t = setTimeout(() => PlayerCover.set(true), 700);
    return () => {
      clearTimeout(t);
      PlayerCover.set(false);
    };
  }, [restingOpen]);
  // only the full-size bars (Poster style, cover pane) get every frame; the ambient glow, tab bar
  // and backdrop look the same at half the rate — half the events crossing to JS
  const posterMeter=prefs.playerStyle==='POSTER' && prefs.posterSpectrum!==false && !currentTrack?.isLive;
  const bigBars = transportSeen && posterMeter && pane==='artwork';
  useEffect(() => {
    audioEngine.setSpectrumFps(bigBars ? prefs.visualizerFps || 60 : 30);
  }, [bigBars, prefs.visualizerFps]);
  // motion effects: the sensor runs only while the cover / backdrop that uses it is on screen
  const allowTilt=onScreen&&isPlayerOpen&&!mvFull&&!calmScene;
  const coverTilt = useTilt(
    allowTilt &&
      pane === 'artwork' &&
      (prefs.playerStyle === 'TURNTABLE'
        ? prefs.motionVinyl !== false
        : prefs.motionCover !== false &&
          (prefs.playerStyle === 'FLAGSHIP' || prefs.playerStyle === 'POSTER'))
  );
  // With Liquid the light belongs to the cover, not a floating dust layer.
  const glassTilt = useTilt(allowTilt && glass && pane==='artwork' && !mvOnCard && prefs.motionCover!==false);
  const dustTilt = useTilt(
    allowTilt && !liquid && pane==='artwork' && !['GALLERY','CINEMATIC','TYPOGRAPHY'].includes(look.style) &&
      prefs.motionDust !== false &&
      prefs.playerStyle !== 'IPOD' &&
      prefs.playerStyle !== 'BEDSIDE'
  );
  // a wide tilt range (Settings › Motion effects): the light behind the cover and the backdrop
  // travel further, the cover turns further (the controls and the text never move)
  const reach = useMotionReach();
  const coverTurn = 1 + (reach - 1) * 0.75;
  const backTilt = useTilt(
    allowTilt && ambientVisible && pane==='artwork' && !['GALLERY','CINEMATIC','TYPOGRAPHY'].includes(look.style) &&
      prefs.motionBackdrop !== false &&
      ambientOn &&
      prefs.playerBackground === 'AMBIENT' &&
      prefs.playerStyle !== 'IPOD'
  );
  // Settings › keep the screen on while reading lyrics
  const wakeForeground = useAppActive();
  const keepAwake = wakeForeground && isPlayerOpen && !mvFull && (pane === 'lyrics' || (look.style==='TYPOGRAPHY'&&pane==='artwork')) && !!prefs.keepAwakeLyrics;
  useOwnedScreenWake('holysic-lyrics',keepAwake);
  const dismissPan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 10 && Math.abs(g.dy) > Math.abs(g.dx) * 1.4,
      onPanResponderGrant: () => {
        PlayerCover.set(false); // the app shows through as soon as the player moves
        setDragging(true);
      },
      onPanResponderMove: (_e, g) => dragY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 130 || (g.dy > 40 && g.vy > 0.9)) {
          swipeRef.current.haptic('light');
          Animated.timing(dragY, {
            toValue: swipeRef.current.h,
            duration: 220,
            useNativeDriver: true,
          }).start(({finished}) => {
            if (finished) swipeRef.current.close();
            else setDragging(false);
          });
        } else {
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start(() =>
            setDragging(false)
          );
        }
      },
      onPanResponderTerminate: () =>
        Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(() =>
          setDragging(false)
        ),
    })
  ).current;
  // ── swipe the cover left / right to change song ──
  const coverX = useRef(new Animated.Value(0)).current;
  // the cover settles back a little on pause and springs forward on play (Apple Music)
  const coverScale = useRef(new Animated.Value(isPlaying ? 1 : 0.94)).current;
  // the cover's own movement (swipe + its lean + the pause scale) — the 3D edge follows it too
  const coverFollow = useRef([
    { translateX: coverX },
    {
      rotate: coverX.interpolate({
        inputRange: [-400, 0, 400],
        outputRange: ['-6deg', '0deg', '6deg'],
      }),
    },
    { scale: coverScale },
  ]).current;
  const coverTouch=useRef<number|undefined>(undefined);
  const coverIntent=useRef<{token:number}|undefined>(undefined);
  const swipeEnabled=prefs.swipeToSkip!==false&&transportSeen&&pane==='artwork';
  const swipeTurn=queuePlaybackToken();
  const settleCover=()=>{
    if(swipeRef.current.still){coverX.setValue(0);return;}
    Animated.spring(coverX,{toValue:0,useNativeDriver:true,isInteraction:false,bounciness:5}).start();
  };
  const ownsCover=(intent:{token:number}|undefined)=>!!intent&&coverIntent.current===intent&&
    swipeRef.current.skip&&intent.token===swipeRef.current.token();
  const [coverPan]=useState(()=>PanResponder.create({
    onStartShouldSetPanResponderCapture:(event)=>{
      coverTouch.current=swipeRef.current.skip&&(event.nativeEvent.touches?.length??1)<=1
        ? swipeRef.current.token() : undefined;
      return false;
    },
    onMoveShouldSetPanResponder:(_e,g)=>swipeRef.current.skip&&Math.abs(g.dx)>12&&Math.abs(g.dx)>Math.abs(g.dy)*1.5,
    onPanResponderGrant:()=>{
      coverX.stopAnimation();
      coverIntent.current=coverTouch.current===undefined?undefined:{token:coverTouch.current};
    },
    onPanResponderMove:(_e,g)=>{
      if(g.numberActiveTouches>1){coverTouch.current=undefined;coverIntent.current=undefined;settleCover();return;}
      if(!swipeRef.current.still&&ownsCover(coverIntent.current))coverX.setValue(g.dx);
    },
    onPanResponderRelease:(_e,g)=>{
      coverTouch.current=undefined;
      const intent=coverIntent.current;
      const enough=Math.abs(g.dx)>90||(Math.abs(g.dx)>30&&Math.abs(g.vx)>.7);
      if(!enough||!ownsCover(intent)){
        coverIntent.current=undefined;
        settleCover();
        return;
      }
      const dir=g.dx<0?-1:1;
      const commit=()=>{
        // Music can move to the next occurrence without any gesture. This
        // release is addressed to the one whose artwork was actually held.
        if(!ownsCover(intent)){
          if(coverIntent.current===intent){coverIntent.current=undefined;settleCover();}
          return;
        }
        coverIntent.current=undefined;
        swipeRef.current.haptic('medium');
        if(dir<0)swipeRef.current.next();else swipeRef.current.prev();
        coverX.setValue(swipeRef.current.still?0:-dir*240);
        settleCover();
      };
      if(swipeRef.current.still){commit();return;}
      Animated.timing(coverX,{
        toValue:dir*420,duration:160,useNativeDriver:true,isInteraction:false,
      }).start(({finished})=>{if(finished)commit();});
    },
    onPanResponderTerminate:()=>{
      coverTouch.current=undefined;
      coverIntent.current=undefined;
      settleCover();
    },
  }));
  useEffect(()=>{
    if(!swipeEnabled)coverTouch.current=undefined;
    const intent=coverIntent.current;
    if(swipeEnabled&&(!intent||intent.token===swipeTurn))return;
    coverIntent.current=undefined;
    coverX.stopAnimation();
    coverX.setValue(0);
  },[swipeEnabled,swipeTurn,coverX]);

  // ── music video (Settings › Music video) ──
  const video = useVideoState();
  // "show the cover instead" survives closing / re-opening the player (this app session)
  const videoHidden = useVideoHidden();
  const lastShowVideoRef = useRef(false);

  // the stage's height minus everything under the video (lyrics strip, poster bars) — measured
  const [mvFit, setMvFit] = useState({ room: 0 });
  const mvFitRef = useRef({ videoH: 0 });
  const onStageMeasure = useCallback(
    (box: { w: number; h: number }, content: { w: number; h: number }) => {
      const vh = mvFitRef.current.videoH;
      if (!vh) return;
      const room = Math.floor(box.h - 10 - (content.h - vh));
      setMvFit((p) => (Math.abs(p.room - room) < 2 ? p : { room }));
    },
    []
  );
  // a music video never settles back on pause: a scaled video (and the buttons on it) is
  // resampled, which reads as soft — it stays at 1:1 on the pixel grid
  useEffect(() => {
    const big = isPlaying || mvOnCard;
    Animated.spring(coverScale, {
      toValue: big ? 1 : 0.94,
      useNativeDriver: true,
      speed: 10,
      bounciness: big ? 7 : 2,
    }).start();
  }, [isPlaying, mvOnCard, coverScale]);
  // ── minimal look (◐): only what listening needs; one tap back to the full player ──
  const minimal = !!prefs.playerMinimal;
  // Settings › Player › open as: always full / always minimal (else as it was left)
  useEffect(() => {
    if (!isPlayerOpen) return;
    const mode = prefs.minimalOpen || 'last';
    if (mode !== 'last' && !!prefs.playerMinimal !== (mode === 'minimal'))
      updatePrefs({ playerMinimal: mode === 'minimal' });
    // only when the player opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlayerOpen]);
  // one hint, once: where the minimal look lives
  useEffect(() => {
    if (!isPlayerOpen || prefs.minimalHintSeen) return;
    const t = setTimeout(() => {
      updatePrefs({ minimalHintSeen: true });
      showToast(
        prefs.language === 'vi'
          ? 'Mới: chạm ◐ để chuyển giao diện tối giản · giữ để đổi kiểu trình phát'
          : 'New: tap ◐ for the minimal player · hold it for player styles'
      );
    }, 1400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlayerOpen]);
  // the buttons around the cover fade back while you just listen (never when paused, nor while a
  // pane you work in — queue, sleep, menus — is open)
  const dim = useIdleDim(
    isPlayerOpen && minimal && isPlaying && !mvFull && (pane === 'artwork' || pane === 'lyrics'),
    prefs.minimalDimSec ?? 5
  );
  // ◐ turns half a turn with the switch: dark half = minimal
  const knob = useRef(new Animated.Value(minimal ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(knob, {
      toValue: minimal ? 1 : 0,
      useNativeDriver: true,
      speed: 12,
      bounciness: 3,
    }).start();
  }, [minimal, knob]);
  const pipState = usePipState();
  // closed (and its slide-out done): skip building the player's ~2000-line tree on every app
  // update (play/pause, a new song, a setting) — a closed Modal shows none of it anyway
  const [bodyOn, setBodyOn] = useState(playerVisible);
  useEffect(() => {
    if (playerVisible) {
      setBodyOn(true);
      return;
    }
    const t = setTimeout(() => setBodyOn(false), 700);
    return () => clearTimeout(t);
  }, [playerVisible]);
  const [transferVisible,setTransferVisible]=useState(false);
  const endingBlock=useEndingBlock();
  const motionEndAllowed=!!currentTrack && isPlayerOpen && !isLyricsEditorActive(currentTrack.id) &&
    look.motion && look.ending && !ambient.reduceMotion && !ambient.lowPower &&
    prefs.motionFx!=='off';
  const endAllowed=motionEndAllowed&&canShowEnding(endingBlock,look.coverEnd);
  const endings=endAllowed && onScreen && !mvFull && !mvOnCard;
  const curtainDuration=useLyricCurtainDuration(endingBlock);
  const curtainCue=React.useMemo(()=>motionEndAllowed&&look.vocalTail==='curtain'&&
    prefs.motionLyrics!==false&&!isLoadingLyrics
      ? lyricTailTiming(lyrics,currentTrack,lyricsOffsetSec,curtainDuration)
      : null,
    [motionEndAllowed,look.vocalTail,prefs.motionLyrics,isLoadingLyrics,lyrics,currentTrack,lyricsOffsetSec,curtainDuration]);
  const curtainAt=curtainCue?.at??null;
  const curtainReading=useCurtainReading(queuePlaybackToken(),lyrics??null,curtainCue);
  const fullscreenEnding=endAllowed && prefs.motionCover!==false
    ? closingEffect(look.coverEnd,look.style) : 'off';
  const coverEnd=endings && pane==='artwork' && prefs.motionCover!==false && look.style!=='TYPOGRAPHY' &&
    !(look.style==='TURNTABLE' && prefs.motionVinyl===false) && !(look.style==='BEDSIDE' && minimal)
    ? closingEffect(look.coverEnd,look.style) : 'off';
  const closeArt=coverEnd!=='off';
  const closing=useClosing(closeArt,isPlaying&&!isBuffering,durationSec,rowId);
  const finale=closeArt ? <CoverEnding value={closing} effect={coverEnd}/> : null;
  const settle=React.useMemo(()=>({
    opacity:closing.interpolate({inputRange:[0,1],outputRange:[1,.52]}),
    transform:[...coverFollow.slice(0,2),{scale:Animated.multiply(coverScale,closing.interpolate({inputRange:[0,1],outputRange:[1,.935]}))}],
  }),[closing,coverScale,coverFollow]);
  const timedLyrics=!isLoadingLyrics&&currentTrack&&lyrics?.trackId===currentTrack.id&&lyrics.synced?lyrics:undefined;
  const passageOpen=passage && isPlayerOpen && (!!passage.fromFull)===mvFull && currentTrack && !currentTrack.isLive &&
    Number.isFinite(durationSec) && durationSec>0 && passage.token===queuePlaybackToken() &&
    (passage.lyrics===undefined||passage.lyrics===timedLyrics) &&
    (passage.offset===lyricsOffsetSec||alignPassage.current===passage);
  livePassage.current=passageOpen ? passage : undefined;
  useEffect(()=>{
    if(!passage)return;
    if(!passageOpen){
      if(alignPassage.current===passage)alignPassage.current=undefined;
      setPassage(current=>current===passage?undefined:current);
      return;
    }
    // The audio clock is unchanged when the first verified text arrives.
    // Keep typed time/search in the same Finder, then bind that revision.
    // Replacements after binding still retire its old clickable results.
    if(!passage.lyrics&&timedLyrics)
      setPassage(current=>current===passage?{...passage,lyrics:timedLyrics}:current);
  },[passage,passageOpen,timedLyrics]);
  const closePassage=()=>{livePassage.current=undefined;alignPassage.current=undefined;setPassage(undefined)};
  const validPassage=()=>!!passage&&livePassage.current===passage&&queuePlaybackToken()===passage.token;
  const pickPassage=(seconds:number)=>{
    if(!passage||!validPassage()||!Number.isFinite(seconds)||seconds<0||seconds>=durationSec)return;
    closePassage();haptic('selection');passage.seek(seconds);
  };
  if (!currentTrack || (!playerVisible && !bodyOn)) return null;
  const vi = prefs.language === 'vi';
  /** shown in the current look: everything in the full player; the user's picks in minimal */
  const keep = (k: MinimalItem) => !minimal || minimalHas(prefs.minimalShow, k);
  const toggleMinimal = () => {
    const next = !minimal;
    haptic('light');
    if (Platform.OS !== 'web') {
      LayoutAnimation.configureNext(
        ambient.reduceMotion
          ? LayoutAnimation.create(200, 'easeInEaseOut', 'opacity')
          : {
              duration: 420,
              // leaving buttons fade quickly; arriving ones pour back in after the move
              create: {
                type: 'easeInEaseOut',
                property: 'opacity',
                duration: 260,
                delay: next ? 0 : 140,
              },
              update: { type: 'spring', springDamping: 0.86 },
              delete: { type: 'easeInEaseOut', property: 'opacity', duration: 160 },
            }
      );
    }
    if (pane === 'tools') dismissSheet();
    updatePrefs({ playerMinimal: next });
    dim.wake();
  };

  const setVideoHidden = (v: boolean) => VideoHidden.set(v);
  const videoMode = videoWanted(prefs.musicVideo, currentTrack);
  const openVideoDetails = (page:'main'|'pick'='main', nativeMenu=false) => {
    const token=queuePlaybackToken();
    const track=currentTrack;
    if(!nativeMenu)dismissSheet();
    const show=()=>{
      if(!playerPresented.current||token!==queuePlaybackToken())return;
      const restore=Platform.OS==='web'?()=>{
        const node=playerOptions.current as unknown as HTMLElement|null;
        if(playerPresented.current&&node?.isConnected&&document.activeElement===document.body)
          node.focus({preventScroll:true});
      }:undefined;
      openMvOptions(track,page,restore);
    };
    if(nativeMenu)setTimeout(show,380);
    else requestAnimationFrame(show);
  };
  const videoReady = videoMode && video.status === 'ready' && video.trackId === currentTrack?.id;
  // "Tự phát MV" off and not asked for yet
  const videoIdle = videoMode && video.status === 'idle' && video.trackId === currentTrack?.id;
  const mvLook = ['CINEMATIC','LIQUID'].includes(look.style) || prefs.playerStyle === 'FLAGSHIP' || prefs.playerStyle === 'POSTER';
  // while the video is on, its card keeps the video's shape: between songs, while this song's
  // video is still being found, and when there is none (a notice in the card) — the card never
  // jumps back to the big square cover and then shrinks again
  const videoPending =
    videoMode &&
    !videoReady &&
    !videoIdle &&
    !currentTrack.isLive &&
    currentTrack.source !== 'radio' &&
    currentTrack.source !== 'synth' &&
    video.status !== 'off' &&
    video.status !== 'idle';
  const showVideo = (videoReady || videoPending) && !videoHidden && mvLook;
  // (render-time sync of a value the effect above needs; set before the early return)
  if (mvOnCard !== showVideo) setMvOnCard(showVideo);
  const videoAspect = Math.max(1, Math.min(2.4, video.aspect || 16 / 9));
  // lyrics under the video (Settings › Music video › Lyrics under the video)
  const mvLyricsOn = showVideo && prefs.mvLyrics !== false;
  const stripH = mvLyricsOn ? lyricsStripHeight(lyricType(prefs, currentTrack?.id).size) + 10 : 0;
  // landscape geometry: safe-area sides (the notch), right column, what the left column holds
  // Keep the record and its transport in the same reach even in a wide
  // portrait window. Tools, lyrics, video and queue still take the full rail.
  const albumView = flagship && pane==='artwork' && !minimal && !showVideo && !currentTrack.isLive;
  // In a genuinely roomy landscape view the sleeve/transport read as one room.
  // Phone landscape, enlarged text, timed lyrics and MV use the existing rails.
  const wideRoom=twoCol&&winW>=880&&winH>=640&&fontScale<=1.25&&pane==='artwork'&&
    (flagship||prefs.playerStyle==='POSTER')&&!minimal&&!showVideo&&!currentTrack.isLive;
  const gutter = Math.max(winW<360?16:20,albumView && !twoCol ? (winW-546)/2 : 0,
    wideRoom?(winW-1120)/2:0);
  const padL = Math.max(insets.left,gutter);
  const padR = Math.max(insets.right,gutter);
  const padT = keyboard.editing?keyboard.top:landscape ? Math.max(insets.top, 10) : Math.max(insets.top, 14);
  const padB = keyboard.editing?keyboard.bottom:landscape ? Math.max(insets.bottom, 10) : Math.max(insets.bottom, 16);
  const reachOffset=lowerBy(controls.toolbar,!reading&&!landscape&&pane==='artwork'&&!mvFull,winH,fontScale,padB,insets.bottom);
  const contentW = winW - padL - padR;
  // When the listener opens the queue, give the recordings room instead
  // of reserving a wide terrain for the transport. Shuffle/Repeat live
  // in the queue header whenever that right rail becomes too narrow.
  const queueFirst=twoCol&&surface==='queue'&&winH<520&&fontScale<=1.2&&durationSec<3600
    &&(flagship||look.style==='POSTER')&&!currentTrack?.isLive;
  const transportFloor=queueFirst?230:minTransport;
  const transportShare=queueFirst ? 0.40 : showVideo&&pane==='artwork' ? 0.36 : 0.44;
  const rightW = Math.round(
    Math.min(twoCol?contentW-LAND_GAP-minStage:400,400,Math.max(transportFloor,contentW*transportShare))
  );
  const leftW = contentW - rightW - LAND_GAP;
  const leftH = winH - padT - padB - 12;
  let videoW = Math.min(winW - 36, 400);
  const controlsW=twoCol?rightW:contentW;
  const showSides=keep('shuffleRepeat')&&controlsW-(look.style==='LIQUID'?(controlsW<320?14:30):0)>=272;
  // A long recording uses a second 44pt clock row. At phone landscape
  // heights keep every target, not an extra row of wrapping deck labels.
  const shortSplit = albumView && twoCol && winH-padT-padB < 400;
  const tightSong = shallowSplit || (shortSplit && (durationSec>=3600 || winH-padT-padB<356));
  const tightRail = shortSplit && durationSec>=3600;
  // A narrow *portrait* has four individually legible slots now that the
  // deck is an index rather than four large pills. Keep labels there. Respect
  // the icon-only preference and prioritize targets in short split/large text.
  const roomForRecordLabels=flagship&&!landscape&&controlsW>=280&&winH-padT-padB>=520;
  const iconsOnly=prefs.playerToolbar==='icons'||shortSplit||(controlsW<310&&!roomForRecordLabels)||fontScale>1.15;

  const deckLines=flagship && compactDeck && !iconsOnly ? 2 : 1;
  if (!landscape && showVideo && mvFit.room > 0) {
    // portrait: as wide as the stage has height for (FitStage would scale it down otherwise)
    videoW = Math.round(Math.max(200, Math.min(videoW, mvFit.room * videoAspect)));
  }
  if (landscape) {
    const posterExtra = posterMeter ? (minimal ? 56 : 70) : 0;
    const roomH = Math.max(120, leftH - stripH - posterExtra - 8);
    videoW = Math.round(Math.max(200, Math.min(leftW - 8, roomH * videoAspect, 1000)));
  }
  const videoH = Math.round(videoW / videoAspect);
  // Flagship centers the sleeve and its controls in one portrait column,
  // or lets the record use the available left rail after rotation.
  const compactSleeve = albumView && !landscape && winW<=winH && winH-padT-padB<684;
  const sleeveByCaption = albumView && !landscape && !compactSleeve;
  // A 320pt phone has only 232pt left beside the favourite target.
  // Give those two lines a little more measure without shrinking the heart.
  const pocketCaption = compactSleeve && tinyDeck;
  // Put both clocks beside the rail in a short view. They get independent
  // 44pt targets without taking a second row from the album. Long-form
  // recordings retain the full seek width and times on their own line.
  const oneRowSeek = durationSec<3600 && (albumView ? compactSleeve||landTight :
    landTight || winW<355 || (!landscape&&winH-padT-padB<565));
  const splitSleeve = albumView && twoCol;
  const sleeveRadius = prefs.playerStyle === 'POSTER' ? 30 : flagship ? 20 : 26;
  const coverSize = splitSleeve ? Math.min(490,leftW) :
    sleeveByCaption ? Math.min(contentW,Math.round((winH-padT-padB)*.58)) :
    compactSleeve ? Math.min(contentW-10,Math.max(172,Math.round(winH-padT-padB-308))) :
    prefs.playerStyle === 'POSTER'
      ? wideRoom ? Math.min(posterMeter?382:430,leftW-24,Math.round(leftH*(posterMeter ? .55 : .64)))
        : !posterMeter&&!currentTrack.isLive ? Math.min(338,landscape?Math.max(156,leftW-10):contentW-12)
        : minimal && !landscape ? Math.min(302, winW - 56) : 270
      : minimal && !landscape
        ? Math.min(336, winW - 40)
        : 300;
  // The Cinematic sleeve is absolutely positioned within its own square.
  // Give the touch target that same explicit geometry in a split layout.
  const cinemaSquare = Math.max(1,Math.min(coverSize,leftW,leftH));
  mvFitRef.current.videoH = showVideo ? videoH : 0;
  const hideMvLyrics = () => {
    haptic('selection');
    updatePrefs({ mvLyrics: false });
    showToast(
      vi
        ? 'Đã ẩn lời dưới MV — bật lại bằng nút lời trên MV'
        : 'Lyrics hidden — the lyrics button on the video brings them back'
    );
  };
  const toggleMvLyrics = () => {
    haptic('selection');
    updatePrefs({ mvLyrics: prefs.mvLyrics === false });
  };
  const openMvFull = () => {
    if (pane === 'tools') dismissSheet();
    haptic('light');
    setMvFull(true);
  };
  const changeMvView = (fromMenu:boolean) => {
    const owner = queuePlaybackToken();
    if (pane !== 'artwork') setPane('artwork');
    // auto-play off: the first tap loads this song's video (and shows it)
    if (!mvLook) { if(videoIdle) VideoStore.request(currentTrack.id,owner); openMvFull(); return; }
    if (videoIdle) {
      haptic('light');
      VideoStore.request(currentTrack.id,owner);
      setVideoHidden(false);
      return;
    }
    setVideoHidden(pane !== 'artwork' && !fromMenu ? false : !videoHidden);
  };
  const onMvButton=()=>changeMvView(false);
  const lastShowVideo = lastShowVideoRef;
  if (lastShowVideo.current !== showVideo) {
    lastShowVideo.current = showVideo;
    // cover ⇄ video: what is around the card (title, lyrics strip, Poster bars) moves smoothly.
    // Update-only on purpose: a fade-in for new views ('create: opacity') could leave the new
    // card stuck invisible on iOS when the video's states follow each other inside the 320 ms
    // (tap ▶ MV with auto-play off: idle → searching → loading → ready) — the card vanished
    // until the pane was left and opened again
    if (Platform.OS !== 'web')
      LayoutAnimation.configureNext({
        duration: 320,
        update: { type: LayoutAnimation.Types.easeInEaseOut },
      });
  }
  // Short on purpose: the song's own actions, then two doors to dedicated pages (lyrics editor,
  // player look). Lyrics / queue / sleep timer already have their buttons under the controls.
  const repeatText =
    repeatMode === 'ONE'
      ? vi
        ? '1 bài'
        : 'One'
      : repeatMode === 'ALL'
        ? vi
          ? 'Tất cả'
          : 'All'
        : vi
          ? 'Tắt'
          : 'Off';
  // minimal: the hidden buttons, one tap away at the top of ⋯ (a row of icons, like Music)
  const hiddenMv = videoMode && !keep('mv');
  const hiddenPip = !keep('pip') && pipState.supported;
  const hiddenOutput = !keep('output') && output.supported;
  const videoToggleLabel=videoIdle?(vi?'Phát MV':'Play the video'):
    showVideo?(vi?'Xem ảnh bìa':'Show the cover'):(vi?'Xem MV':'Show the video');
  const startPipFromMenu=()=>{
    const was=Pip.get().active;
    void Pip.toggle().then(ok=>{
      if(!ok&&!was)showToast(vi?'Chưa mở được cửa sổ nổi.':'Could not open Picture in Picture.');
    }).catch(()=>{});
  };
  const minimalMenuItems = (): MenuItem[] =>
    !minimal
      ? []
      : [
          {
            id: 'p:minimal',
            title: vi ? 'Đầy đủ' : 'Full',
            icon: 'circle.lefthalf.filled',
            section: 10,
            row: true,
          },
          {
            id: 'p:sleep',
            title:
              sleepActive || sleepEndOfTrack
                ? sleepActive
                  ? formatSleepLeft(SleepClock.get() || 0)
                  : vi
                    ? 'Hết bài'
                    : 'Song end'
                : vi
                  ? 'Hẹn giờ'
                  : 'Sleep',
            icon: sleepActive || sleepEndOfTrack ? 'moon.fill' : 'moon',
            section: 10,
            row: true,
          },
          {
            id: 'p:lab',
            title: 'Audio Lab',
            icon: 'slider.horizontal.3',
            checked: audioLab.enabled,
            section: 10,
            row: true,
          },
          {
            id: 'p:info',
            title: vi ? 'Chất lượng' : 'Quality',
            icon: 'waveform',
            section: 10,
            row: true,
          },
          ...(!keep('shuffleRepeat')
            ? [
                {
                  id: 'p:shuffle',
                  title: vi ? 'Trộn bài' : 'Shuffle',
                  icon: 'shuffle',
                  checked: shuffle,
                  section: 11,
                },
                {
                  id: 'p:repeat',
                  title: vi ? 'Lặp lại' : 'Repeat',
                  subtitle: repeatText,
                  icon: repeatMode === 'ONE' ? 'repeat.1' : 'repeat',
                  checked: repeatMode !== 'OFF',
                  section: 11,
                },
              ]
            : []),
          ...(hiddenMv
            ? [
                {
                  id: 'p:mvToggle',
                  title: videoToggleLabel,
                  icon: showVideo ? 'photo' : 'play.rectangle',
                  section: 11,
                },
              ]
            : []),
          ...(hiddenPip
            ? [
                {
                  id: 'p:pip',
                  title: vi ? 'Cửa sổ nổi (PiP)' : 'Picture in Picture',
                  icon: 'pip.enter',
                  checked: pipState.active,
                  section: 11,
                },
              ]
            : []),
          ...(hiddenOutput
            ? [
                {
                  id: 'p:output',
                  title: vi ? 'Thiết bị phát' : 'Output',
                  subtitle: outName?.name,
                  icon: 'airplayaudio',
                  section: 11,
                },
              ]
            : []),
        ];
  const lyricsInMenu=prefs.playerLyricsShortcut===false||!keep('lyrics');
  const playerMenuItems = (): MenuItem[] => [
    ...(lyricsInMenu?[{id:'p:readLyrics',title:vi?'Lời nhạc':'Lyrics',icon:'text.quote',section:3}]:[]),
    ...(miu.enabled?[{id:'p:set',title:miu.recap?(vi?'Nhìn lại set nhạc':'Set recap'):(vi?'Set nhạc cùng Miu':'A set with Miu'),icon:'record.circle',section:1}]:[]),
    ...minimalMenuItems(),
    ...trackMenu.itemsFor(currentTrack).filter((it) => it.id !== 'more'),
    {
      id: 'p:lyricsEdit',
      title: vi ? 'Lời bài hát…' : 'Lyrics…',
      subtitle: vi ? 'Chọn bản khác, sửa, gắn giờ' : 'Pick another, edit, time',
      icon: 'quote.bubble',
      section: 3,
    },
    // full screen also without a video: the cover (or the MV) with the lyrics as subtitles
    {
      id: 'p:full',
      title: vi ? 'Toàn màn hình' : 'Full Screen',
      subtitle: vi ? 'MV hoặc ảnh bìa, lời làm phụ đề' : 'Video or cover, lyrics as subtitles',
      icon: 'arrow.up.left.and.arrow.down.right',
      section: 3,
    },
    ...(videoMode
      ? [
          {
            id: 'p:mv',
            title: vi ? 'Video âm nhạc…' : 'Music Video…',
            subtitle: vi ? 'Chất lượng, lưu offline, tự phát' : 'Quality, save offline, autoplay',
            icon: 'video',
            section: 3,
          },
          // a wrong video is fixed from here in two taps (also from the video's badge)
          ...(!currentTrack.id.startsWith('ytv-')
            ? [
                {
                  id: 'p:mvPick',
                  title: vi ? 'Sai MV? Chọn MV khác…' : 'Wrong Video? Pick Another…',
                  subtitle: vi
                    ? 'Tìm, dán link, hoặc không có MV'
                    : 'Search, paste a link, or none',
                  icon: 'arrow.left.arrow.right',
                  section: 3,
                },
              ]
            : []),
        ]
      : []),
    ...(!minimal
      ? [
          {
            id: 'p:minimal',
            title: vi ? 'Giao diện tối giản' : 'Minimal Player',
            subtitle: vi ? 'Chỉ giữ những gì cần để nghe' : 'Just what listening needs',
            icon: 'circle.lefthalf.filled',
            section: 3,
          },
        ]
      : []),
    {
      id: 'p:look',
      title: vi ? 'Kiểu trình phát…' : 'Player Style…',
      subtitle: vi ? 'Flagship, vinyl, iPod, Poster…' : 'Flagship, vinyl, iPod, Poster…',
      icon: 'paintpalette',
      section: 3,
    },
    {
      id: 'more',
      title: vi ? 'Tuỳ chọn khác…' : 'More Options…',
      icon: 'ellipsis.circle',
      section: 4,
    },
  ];
  const onPlayerMenu = (id: string) => {
    if (id === 'p:readLyrics') return toggleLyrics();
    if (id === 'p:lyricsEdit') {
      setTimeout(() => openLyricsEditor(currentTrack), 380); // after the menu's close animation
      return;
    }
    if (id === 'p:set') return miu.open();
    if (id === 'p:look') return openStudio();
    if (id === 'p:minimal') return toggleMinimal();
    if (id === 'p:sleep') return setPane('sleep');
    if (id === 'p:info') return setPane('diagnostics');
    if (id === 'p:shuffle') return toggleShuffle();
    if (id === 'p:repeat') return cycleRepeat();
    if (id === 'p:mvToggle') return changeMvView(true);
    if (id === 'p:full') {
      setTimeout(openMvFull, 320); // after the menu has closed
      return;
    }
    if (id === 'p:lab') {
      setTimeout(() => setIsAudioLabOpen(true), 380);
      return;
    }
    if (id === 'p:pip') {
      startPipFromMenu();
      return;
    }
    if (id === 'p:output') {
      setTimeout(() => AudioOutput.showRoutePicker(), 380);
      return;
    }
    if (id === 'p:mv' || id === 'p:mvPick') return openVideoDetails(id==='p:mvPick'?'pick':'main',true);
    trackMenu.select(currentTrack, id);
  };
  const liked = isLiked(currentTrack.id,currentTrack);
  const fontFamily = resolveFontFamily(prefs.fontStyle);

  // the music video's blurred scenes light the player: everything under that full-screen blur
  // is re-blurred whenever it changes, so the cover light beneath it rests (no breathing) and
  // the blur only redraws when a new video frame arrives — never between them, nor when paused
  const videoAmbientOn =
    !['TYPOGRAPHY','GALLERY'].includes(look.style) && videoMode &&
    prefs.videoAmbient &&
    isPlayerOpen && onScreen && !calmScene && !perfSaver.active &&
    !prefs.pureBlack &&
    video.status === 'ready' && video.trackId === currentTrack.id &&
    // the camera button hid the picture: its light stays only if the user wants it to
    (!videoHidden || prefs.videoAmbientWhenHidden !== false);
  const ambientBackdrop =
    look.tone==='album' && ambientOn && look.style!=='CINEMATIC' && look.style!=='GALLERY' && prefs.playerBackground === 'AMBIENT' && prefs.playerStyle !== 'IPOD';
  // Explicitly selecting album colour applies to the player, not the app's
  // Pure Black setting elsewhere. Keep private style choices and cover light separate.
  const coverRoom = prefs.playerBackground === 'COVER_GRADIENT';
  const coverBase = coverRoomGradient((coverRoom?playerRoomArtwork:null)||ambientColors);
  const gradientColors: readonly [string, string, ...string[]] = coverRoom ? coverBase
    : !prefs.pureBlack&&look.tone==='warm'?['#653831','#28181c','#100b0e']
    : !prefs.pureBlack&&look.tone==='cool'?['#234a67','#192639','#080e19']
    : ambientBackdrop
    ? coverBase
    : look.style==='CINEMATIC' ? ['#09090d','#000']
    : look.style==='GALLERY' && look.paper!=='album' ? ['#302b2b','#121114','#08080a']
    : prefs.playerStyle === 'BEDSIDE' || prefs.playerBackground === 'SOLID' || prefs.pureBlack
      ? ['#050508', '#020204', '#000000']
      : prefs.playerBackground === 'APPLE_MUSIC'
        ? palette.appleMesh
        : prefs.playerBackground === 'DARK_GRADIENT'
          ? [palette.surface, '#0A0A0F', '#040406']
          : palette.gradient;

  // minimal: one quiet line for what is on whose button is hidden — nothing is ever on unseen
  // A device copy describes the source of the music, not the network.
  const deviceSource = isLocalTrack(currentTrack) ? (vi?'Tệp trên máy':'Local file') : (vi?'Bản tải về':'Downloaded');
  const qualityText = resolvedStream?.source==='offline'&&resolvedStream.qualityLabel==='Offline · Cached'
    ? deviceSource : resolvedStream?.qualityLabel || currentTrack.qualityBadge || '';
  const headerSource = flagship && (isLocalTrack(currentTrack) || resolvedStream?.isOffline)
    ? deviceSource : qualityText || 'HolySic Stream';
  const hiRes = /hi-?res|24.?bit/i.test(qualityText);
  const lossless = hiRes || /lossless|flac|alac/i.test(qualityText);
  const statusChips: {
    id: string;
    icon: React.ComponentProps<typeof Ionicons>['name'];
    text: React.ReactNode;
    go?: () => void;
  }[] = [];
  if (minimal && minimalHas(prefs.minimalShow, 'status')) {
    if ((sleepActive || sleepEndOfTrack) && !keep('sleep'))
      statusChips.push({
        id: 'sleep',
        icon: 'moon',
        text: sleepActive ? <SleepCountdown /> : vi ? 'Hết bài này' : 'End of song',
        go: () => setPane('sleep'),
      });
    if (!keep('shuffleRepeat')) {
      if (shuffle)
        statusChips.push({
          id: 'shuffle',
          icon: 'shuffle',
          text: vi ? 'Trộn' : 'Shuffle',
          go:openQueue,
        });
      if (repeatMode !== 'OFF')
        statusChips.push({
          id: 'repeat',
          icon: 'repeat',
          text: repeatMode === 'ONE' ? (vi ? 'Lặp 1 bài' : 'Repeat one') : vi ? 'Lặp' : 'Repeat',
          go:openQueue,
        });
    }
    if (audioLab.enabled && !keep('audioLab'))
      statusChips.push({
        id: 'lab',
        icon: 'options-outline',
        text: 'Audio Lab',
        go: () => setIsAudioLabOpen(true),
      });
    if (!keep('quality') && (prefs.bitPerfect || lossless))
      statusChips.push({
        id: 'hq',
        icon: prefs.bitPerfect ? 'lock-closed' : 'sparkles',
        text: prefs.bitPerfect ? 'Bit-perfect' : hiRes ? 'Hi-Res' : 'Lossless',
        go: () => setPane('diagnostics'),
      });
    if (resolvedStream?.isOffline && !cleanHides(prefs.cleanHide, 'chipOffline'))
      statusChips.push({
        id: 'offline',
        icon: 'arrow-down-circle',
        text: deviceSource,
      });
    if (showVideo && video.synced && !cleanHides(prefs.cleanHide, 'chipMvAudio'))
      statusChips.push({
        id: 'mvaudio',
        icon: 'videocam',
        text: vi ? 'Tiếng từ MV' : 'Video audio',
      });
    if (outIsExternal && outName && !keep('volume') && !cleanHides(prefs.cleanHide, 'chipOutput'))
      statusChips.push({
        id: 'out',
        icon: /Bluetooth|AirPlay/i.test(outName.type) ? 'bluetooth' : 'headset',
        text: outName.name,
        go: output.supported ? () => AudioOutput.showRoutePicker() : undefined,
      });
  }

  const volValue = systemVol ?? volume;
  const changeVolume = (v: number) =>
    systemVol != null ? AudioOutput.setSystemVolume(v) : setVolume(v);

  // ── the four parts of the player; portrait stacks them, landscape puts them in two columns ──
  const radioMeter=!!currentTrack.isLive&&onScreen&&isPlaying&&isPlayerOpen&&!mvFull&&pane!=='styles'&&
    !ambient.reduceMotion&&!ambient.lowPower&&!prefs.bitPerfect;
  const dial=!!currentTrack.isLive && pane==='artwork' && (look.style==='FLAGSHIP'||look.style==='POSTER');
  const cinemaTitle=look.style==='CINEMATIC' && pane==='artwork' && !showVideo && !twoCol;
  const gallery=look.style==='GALLERY';
  const editorial=gallery||look.style==='TYPOGRAPHY'||look.style==='CINEMATIC';
  const paperWhite=gallery?'#f5e9d6':'#faf8f6';
  const transportColor=editorial||look.style==='LIQUID'?paperWhite:palette.accent;
  const glyph=glass&&!paneDock ? paperWhite : (editorial||liquid) ? '#16141a' : palette.onAccent;
  const quietIcon = liquid ? '#ffffffbd' : flagship ? '#ffffffa8' : 'rgba(255,255,255,0.48)';
  // Flagship leaves the playing artwork, not each small control, in the light.
  const buttonFill = (radius:number) => flagship && !minimal ? null : liquid
    ? <LiquidGlass radius={radius} glass={glass}/>
    : <GlassFill radius={radius}/>;
  // Give the source its own 44px target in a crowded rail. Its full
  // name remains in diagnostics and the accessibility label.
  const compactSource=transferVisible&&controlsW<340&&videoMode&&keep('mv');
  const topBarEl = (
    <>
      {/* Top Bar — also the grab area for swipe-down-to-close */}
      <Animated.View style={[styles.topBar, tightRail && {marginBottom:0},
        wideRoom&&[styles.wideTop,{left:leftW+LAND_GAP}],{opacity:dim.opacity}]} {...dismissPan.panHandlers}>
        {/* minimal: the sheet's grabber (the whole bar drags the player down) */}
        {minimal && !keep('quality') && (
          <View pointerEvents="none" style={styles.grabberWrap}>
            <View style={styles.grabber} />
          </View>
        )}
        <Tap
          hitSlop={landTight || flagship ? 0 : 10}
          onPress={closePlayer}
          ref={pipDismiss}
          style={[styles.topIconBtn, (landTight || flagship) && styles.railBtn, minimal && styles.quietBtn]}
          accessibilityRole="button"
          accessibilityLabel={vi ? 'Thu nhỏ trình phát' : 'Close the player'}
        >
          {!minimal && !editorial && buttonFill(19)}
          <Ionicons name="chevron-down" size={24} color="#FFFFFF" />
        </Tap>

        {/* Interactive Stream Quality Pill -> Opens HolySic Diagnostics */}
        {miu.enabled&&miu.j&&pane==='artwork'&&keep('quality')?(
          <Tap testID="miu-set-resume" accessibilityRole="button"
            accessibilityLabel={'Miu · '+(miu.j.played?miu.j.played+'/'+miu.j.total:vi?'Sắp tới':'Up next')}
            style={[styles.qualityBadgeBtn,flagship && styles.flagshipQuality,compactSource&&styles.sourceOnly,
              flagship && controlsW>=340 && !videoMode && styles.centerSource]}
            onPress={miu.open} onLongPress={()=>setPane('diagnostics')}
            accessibilityHint={vi?'Giữ để xem chất lượng phát':'Hold to inspect quality'}>
            {!editorial&&buttonFill(99)}
            <Ionicons name="disc-outline" size={14} color={transportColor}/>
            {!compactSource&&<Text style={styles.qualityBadgeLabel} numberOfLines={1}>{'Miu  ·  '+(miu.j.played?miu.j.played+'/'+miu.j.total:vi?'Sắp tới':'Up next')}</Text>}
          </Tap>
        ):!keep('quality') ? (
          <View style={{ flex: 1 }} />
        ) : (
          <Tap
            ref={qualityTrigger}
            onPress={() => pane==='diagnostics'?dismissSheet():setPane('diagnostics')}
            accessibilityRole="button"
            accessibilityLabel={flagship||compactSource ? (vi?'Đường phát':'Audio path')+' · '+(qualityText||headerSource) : undefined}
            style={[styles.qualityBadgeBtn,flagship && styles.flagshipQuality,compactSource&&styles.sourceOnly,
              flagship && controlsW>=340 && !videoMode && styles.centerSource]}
          >
            {!editorial && buttonFill(99)}
            <Ionicons
              name={
                prefs.bitPerfect
                  ? bitPath.perfect
                    ? 'checkmark-circle'
                    : 'pulse'
                  : resolvedStream?.isOffline
                    ? 'arrow-down-circle'
                    : 'sparkles'
              }
              size={compactSource?19:flagship?15:12}
              color={transportColor}
            />
            {!compactSource&&<Text numberOfLines={1} style={[styles.qualityBadgeLabel,flagship&&styles.flagshipQualityText,editorial&&{letterSpacing:1.6,textTransform:'uppercase',fontSize:10}]}>
              {prefs.bitPerfect ? 'Bit-perfect · ' : ''}
              {headerSource}
              {loudnessLabel ? ` · RG ${loudnessLabel}` : ''}
            </Text>}
          </Tap>
        )}

        {/* A temporary, independent target. Never cover the quality picker,
            Miu, artwork or the first line of lyrics with a floating pill. */}
        {isPlayerOpen && !mvFull && !collectionTarget && !isAudioLabOpen &&
          <DownloadIsland inlineWidth={controlsW} onInlineVisible={setTransferVisible} accent={transportColor}
            vi={vi} mode={prefs.downloadIndicator||'island'} still/>}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: flagship?0:6, flexShrink: 0 }}>
          {videoMode && keep('mv') && (
            <Tap
              hitSlop={flagship?0:8}
              accessibilityRole="button"
              {...trackTap.press}
              onPress={trackTap.guard(onMvButton)}
              onLongPress={trackTap.guard(() => {
                haptic('medium');
                openMvOptions(currentTrack);
              })}
              delayLongPress={350}
              accessibilityLabel={
                videoIdle
                  ? vi
                    ? 'Phát MV'
                    : 'Play the music video'
                  : videoHidden
                    ? vi
                      ? 'Hiện video'
                      : 'Show video'
                    : vi
                      ? 'Hiện ảnh bìa'
                      : 'Show cover'
              }
              accessibilityHint={vi ? 'Giữ để mở tuỳ chọn MV' : 'Hold for music video options'}
              style={[
                styles.styleChipBtn,
                flagship && styles.railBtn,
                minimal && styles.quietBtn,
                showVideo && pane === 'artwork' && { backgroundColor: palette.accent },
              ]}
            >
              {!minimal && !editorial && !(showVideo && pane === 'artwork') && buttonFill(18)}
              {video.status === 'searching' || video.status === 'loading' ? (
                <ActivityIndicator
                  size="small"
                  color="#FFFFFF"
                  style={{ transform: [{ scale: 0.7 }] }}
                />
              ) : (
                <Ionicons
                  name={
                    videoReady
                      ? showVideo && pane === 'artwork'
                        ? 'videocam'
                        : 'videocam-outline'
                      : videoIdle
                        ? 'play-circle-outline'
                        : 'videocam-off-outline'
                  }
                  size={16}
                  color={showVideo && pane === 'artwork' ? palette.onAccent : '#FFFFFF'}
                />
              )}
            </Tap>
          )}
          {/* ◐ minimal ⇄ full in one tap; hold: player styles (also in ⋯ and Settings) */}
          <Tap
            hitSlop={flagship?0:8}
            onPress={toggleMinimal}
            onLongPress={() => {
              haptic('medium');
              openStudio();
            }}
            delayLongPress={350}
            accessibilityRole="switch"
            aria-checked={minimal}
            accessibilityState={{ checked: minimal }}
            accessibilityLabel={vi ? 'Giao diện tối giản' : 'Minimal player'}
            accessibilityHint={vi ? 'Giữ để đổi kiểu trình phát' : 'Hold for player styles'}
            style={[
              styles.styleChipBtn,
              flagship && styles.railBtn,
              minimal && styles.quietBtn,
              pane === 'styles' && { backgroundColor: palette.accent },
            ]}
          >
            {!minimal && !editorial && pane !== 'styles' && buttonFill(18)}
            <Animated.View
              style={{
                transform: [
                  {
                    rotate: knob.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['0deg', '180deg'],
                    }),
                  },
                ],
              }}
            >
              <Ionicons
                name="contrast"
                size={flagship?20:17}
                color={pane === 'styles' ? palette.onAccent : '#FFFFFF'}
              />
            </Animated.View>
          </Tap>

          {nativeMenuAvailable ? (
            // native pull-down: the song menu + the player's own doors (lyrics editor,
            // music video, player style); lyrics / queue / sleep have buttons below
            <NativeMenu
              items={playerMenuItems()}
              onSelect={onPlayerMenu}
              title={`${currentTrack.title} · ${currentTrack.artist}`}
              label={vi ? 'Tuỳ chọn bài hát' : 'Song options'}
              style={[styles.topIconBtn,flagship && styles.railBtn,minimal && styles.quietBtn]}
            >
              {!minimal && !editorial && buttonFill(19)}
              <Ionicons name="ellipsis-horizontal" size={21} color="#FFFFFF" />
            </NativeMenu>
          ) : (
            <Tap
              ref={playerOptions}
              hitSlop={flagship?0:8}
              accessibilityRole="button"
              onPress={() =>
                pane==='tools'?dismissSheet():setPane('tools')
              }
              style={[
                styles.topIconBtn,
                flagship && styles.railBtn,
                minimal && styles.quietBtn,
                pane === 'tools' && { backgroundColor: palette.accent + '55' },
              ]}
              accessibilityLabel={vi ? 'Tuỳ chọn bài hát' : 'Song options'}
            >
              {!minimal && !editorial && pane !== 'tools' && buttonFill(19)}
              <Ionicons name="ellipsis-horizontal" size={21} color="#FFFFFF" />
            </Tap>
          )}
        </View>
      </Animated.View>
    </>
  );
  // Idle artwork only. No overlay on video, interactive sleeves, lyrics or dedicated controls.
  const coverPad=canUseCover(look.style)&&!showVideo&&!dial&&pane==='artwork'&&
    (controls.double!=='none'||controls.hold!=='none')&&isPlayerOpen&&onScreen&&!mvFull&&!dragging&&
    !actionTrack&&!isAudioLabOpen&&!collectionTarget ? (
      <CoverPad key={JSON.stringify([rowId,currentTrack.id,queueIndex,controls.revision,winW,winH])}
        run={kind=>{
          switch(controls[kind]){
            case 'like':toggleLike(currentTrack);break;
            case 'lyrics':toggleLyrics();break;
            case 'queue':openQueue();break;
            case 'menu':setActionTrack(currentTrack);break;
          }
        }}/>
    ):null;
  const listeningMotion=allowTilt&&playerVisible&&!ambient.lowPower&&prefs.motionFx!=='off'&&
    !dragging&&!actionTrack&&!isAudioLabOpen&&!collectionTarget;
  const revealCover=listeningMotion&&prefs.motionCover!==false&&!perfSaver.active;
  const sleeve= (side:number,style?:ViewStyle)=><PlayerSleeve uri={currentTrack.artworkUrl}
    trackId={currentTrack.id} recording={currentTrack} title={currentTrack.title} side={side} vi={vi}
    motion={revealCover} level={prefs.motionFx} style={style}/>;
  // Reading retains the real seek rail, passage finder, time preference
  // and stale-gesture fence. Only the surrounding controls change.
  const seekProps = {
    liquid, title: currentTrack.title, fontFamily, active: isPlayerOpen && !mvFull,
    lyrics: timedLyrics, jump: !!passageOpen, openPassage:setPassage,
    preview: look.seekPreview, token: queuePlaybackToken(), currentToken: queuePlaybackToken,
    offset: lyricsOffsetSec, minimal, live: !!currentTrack.isLive,
    meter: radioMeter && !dial, dial, high: palette.accent, genre: currentTrack.genre,
    spectrum: listeningMotion&&!calmScene&&!perfSaver.active&&isPlaying?prefs.playerSeekSpectrum:'off' as const,
    durationSec, color: transportColor, vi, showRemaining: !!prefs.showRemainingTime,
    onToggleRemaining: () => updatePrefs({ showRemainingTime: !prefs.showRemainingTime }),
    seekTo:seekWhileReading, onHaptic: () => haptic('selection'), floatingTitle: cinemaTitle,
    albumView, oneRowSeek,
  };
  const readingDock = ({ seek, follow }: ReaderTransport) => (
    <Reveal style={styles.readerWrap}>
      <SeekSection key={rowId} {...seekProps} minimal seekTo={seek}>
        <View testID="lyrics-reader-dock" style={styles.readerDock} {...dismissPan.panHandlers}>
          <Tap
            style={styles.readerMeta}
            testID={follow ? 'lyrics-follow' : 'lyrics-reader-return'}
            onPress={follow?.go ?? (() => { setReadingToken(undefined); setPane('artwork'); dim.wake(); })}
            onLongPress={() => setActionTrack(currentTrack)}
            accessibilityRole="button"
            accessibilityLabel={follow ? (follow.line ? (vi?'Về dòng đang hát':'Back to the current line')
              : (vi?'Tiếp tục theo lời':'Resume following lyrics'))
              : (vi ? 'Về trình phát: ' : 'Back to player: ') + currentTrack.title + ' · ' + currentTrack.artist}
            accessibilityHint={vi ? 'Giữ để mở tuỳ chọn bài hát' : 'Hold for song options'}
          >
            <View>
              <ArtworkImage source={{uri: currentTrack.artworkUrl}} trackId={currentTrack.id} recording={currentTrack}
                fallbackSeed={currentTrack.title} style={styles.readerCover}/>
              {follow && <View style={styles.readerLocator}>
                <Ionicons name="locate" size={22} color="#fff"/>
              </View>}
            </View>
            <View style={{flex: 1}}>
              <Text numberOfLines={1} style={[styles.readerTitle, {fontFamily}, follow && {color: transportColor}]}>
                {follow ? (follow.line ? (vi?'Dòng đang hát':'Current line') : (vi?'Theo lời hát':'Follow lyrics')) : currentTrack.title}
              </Text>
              <Text numberOfLines={1} style={[styles.readerArtist, {fontFamily}]}>
                {follow ? follow.line || currentTrack.title : currentTrack.artist}
              </Text>
            </View>
          </Tap>
          {contentW >= 340 && fontScale <= 1.3 &&
            <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Bài trước' : 'Previous'}
              accessibilityHint={currentTrack.isLive?undefined:vi?'Giữ để tua lùi':'Hold to rewind'}
              onPressIn={rw.onPressIn} onLongPress={rw.onLongPress} onPressOut={rw.onPressOut}
              delayLongPress={rw.delayLongPress} style={styles.sideCtrl} onPress={rw.guard(()=>playPrevious())}>
              <Ionicons name="play-skip-back" size={20} color="#fff" />
            </Tap>}
          <Tap accessibilityRole="button" accessibilityLabel={isPlaying ? (vi ? 'Tạm dừng' : 'Pause') : (vi ? 'Phát' : 'Play')}
            style={styles.sideCtrl} onPress={togglePlay}>
            {isBuffering ? <ActivityIndicator size="small" color={transportColor}/> :
              (ambient.reduceMotion || ambient.lowPower || !look.motion) ?
              <Ionicons name={isPlaying ? 'pause' : 'play'} size={29} color={transportColor}/> :
              <MorphIcon on={isPlaying} onIcon="pause" offIcon="play" size={29} color={transportColor} offShiftX={2}/>}
          </Tap>
          <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Bài tiếp' : 'Next'}
            accessibilityHint={currentTrack.isLive?undefined:vi?'Giữ để tua nhanh':'Hold to fast-forward'}
            onPressIn={ff.onPressIn} onLongPress={ff.onLongPress} onPressOut={ff.onPressOut}
            delayLongPress={ff.delayLongPress} style={styles.sideCtrl} onPress={ff.guard(()=>playNext())}>
            <Ionicons name="play-skip-forward" size={20} color="#fff" />
          </Tap>
        </View>
      </SeekSection>
    </Reveal>
  );
  const lyricsEnd = {
    offsetPanel, motion:look.motion,
    ending: endings || (curtainAt!==null&&onScreen&&!mvFull&&!mvOnCard),
    vocalTail: endingBlock&&look.vocalTail!=='curtain' ? 'off' as const : look.vocalTail, coverEnd: endings ? look.coverEnd : 'off' as const, curtainAt,curtainReading,
    reader: {
      active: reading,
      place: readingPlace,
      resetOnSeek: resetLyricRead,
      dock: readingDock,
      minimize: closePlayer,
      toggle: () => {
        haptic('selection');
        if (fitOffset) offsetPanel.close();
        setReadingToken(reading ? undefined : queuePlaybackToken());
        dim.wake();
      },
    },
  };
  // All three listening panes share the same fixed dismissal target. The
  // contents, not the track controls or heading, scroll on a short phone.
  const sheet = (title: string, children: React.ReactNode) => (
    <View style={styles.centerStage}>
      <View testID="listening-sheet" style={styles.sheetCard}>
        <GlassFill radius={24} strong />
        <View style={[styles.sheetHeader, tightTimer && {paddingVertical:2}]}>
          <Text accessibilityRole="header" style={[styles.sheetTitle, {fontFamily}]}>{title}</Text>
          <Tap ref={sheetDone} feedback="opacity" accessibilityRole="button" style={styles.sheetDone}
            accessibilityLabel={pane==='tools' ? (vi?'Xong':'Done') : (vi?'Đóng':'Close')}
            onPress={dismissSheet}>
            {pane==='tools' ?
              <Text style={{color:palette.accent,fontWeight:'700'}}>{vi?'Xong':'Done'}</Text> :
              <Ionicons name="close" size={22} color="#fff" />}
          </Tap>
        </View>
        <ScrollView key={pane==='sleep'&&sleepCustom?'custom':pane} style={styles.sheetBody}
          contentContainerStyle={[styles.sheetInset, tightTimer && {paddingTop:1, paddingBottom:5}]}
          alwaysBounceVertical={false}>
          {children}
        </ScrollView>
      </View>
    </View>
  );
  // Same destinations as the header and playback panes, grouped by what
  // someone wants to change. No new state; the current playback owns actions.
  type PlayerTool={id:string;icon:React.ComponentProps<typeof Ionicons>['name'];
    label:string;on:boolean;go:()=>void};
  const playerTools:readonly {id:string;title:string;items:PlayerTool[]}[]=pane!=='tools'?[]:([
    {id:'picture',title:vi?'Màn hình':'On screen',items:[
      {id:'minimal',icon:'contrast',label:minimal?(vi?'Đầy đủ':'Full player'):(vi?'Tối giản':'Minimal'),
        on:false,go:toggleMinimal},
      {id:'look',icon:'color-wand-outline',label:vi?'Kiểu':'Style',on:false,go:openStudio},
      ...(videoMode?[{id:'mv',icon:'film-outline',label:vi?'Video âm nhạc':'Music video',
        on:false,go:()=>openVideoDetails()} satisfies PlayerTool]:[]),
      ...(hiddenMv?[{id:'mv-toggle',icon:showVideo?'image-outline':'play-circle-outline',
        label:videoToggleLabel,on:false,go:()=>{dismissSheet();changeMvView(true)}} satisfies PlayerTool]:[]),
      ...(hiddenPip?[{id:'pip',icon:'copy-outline',label:pipState.active?
        (vi?'Tắt cửa sổ nổi (PiP)':'Close Picture in Picture'):(vi?'Mở cửa sổ nổi (PiP)':'Open Picture in Picture'),
        on:pipState.active,go:()=>{dismissSheet();startPipFromMenu()}} satisfies PlayerTool]:[]),
      {id:'fullscreen',icon:'expand',label:vi?'Toàn màn hình':'Full screen',on:false,go:openMvFull},
      {id:'lyrics',icon:'chatbubble-ellipses-outline',label:vi?'Lời nhạc':'Lyrics',on:false,go:toggleLyrics},
    ]},
    {id:'play',title:vi?'Phát nhạc':'Playback',items:[
      {id:'sleep',icon:'moon-outline',label:vi?'Hẹn giờ':'Sleep',on:sleepActive||sleepEndOfTrack,go:()=>setPane('sleep')},
      {id:'lab',icon:'options-outline',label:'Audio Lab',on:audioLab.enabled,go:()=>setIsAudioLabOpen(true)},
      {id:'shuffle',icon:'shuffle',label:vi?'Trộn bài':'Shuffle',on:shuffle,go:toggleShuffle},
      {id:'repeat',icon:'repeat',label:`${vi?'Lặp':'Repeat'} · ${repeatText}`,on:repeatMode!=='OFF',go:cycleRepeat},
      {id:'info',icon:'pulse',label:vi?'Chất lượng':'Quality',on:false,go:()=>setPane('diagnostics')},
      ...(hiddenOutput?[{id:'out',icon:'radio-outline',label:vi?'Thiết bị phát':'Output',on:false,
        go:()=>{dismissSheet();AudioOutput.showRoutePicker()}} satisfies PlayerTool]:[]),
    ]},
    {id:'record',title:vi?'Bản đang phát':'Current recording',items:[
      {id:'song',icon:'ellipsis-horizontal-circle-outline',label:vi?'Bài hát…':'Song…',
        on:false,go:()=>setActionTrack(currentTrack)},
    ]},
  ] as const).map(section=>({...section,items:[...section.items].filter(it=>
    it.id==='lyrics'?lyricsInMenu:section.id!=='play'||minimal)})).filter(section=>section.items.length>0);
  const stageEl = (
    <>
      {/* Center Stage */}
      <View style={styles.stageArea} {...(pane === 'artwork' && look.style!=='TYPOGRAPHY' ? dismissPan.panHandlers : null)}>
        {(surface==='lyrics'||surface==='queue')&&<View
          style={under?[StyleSheet.absoluteFillObject,{opacity:0}]:{flex:1,minHeight:0}}
          pointerEvents={under?'none':'auto'} accessibilityElementsHidden={!!under}
          importantForAccessibility={under?'no-hide-descendants':'auto'}
          {...(Platform.OS==='web'&&under?{inert:true,'aria-hidden':true}:{})}>
          {surface === 'lyrics' ? (
          <LyricsView {...lyricsEnd} mode={look.style==='TYPOGRAPHY'?look.text:undefined}/>
        ) : reviewingSuggestion ? (
          <ListeningReview key={liveDj.id} dj={liveDj} vi={vi} palette={palette} draft={listeningDraft}
            motion={listeningMotion} compact={compactQueue||landTight} back={backToQueue}/>
        ) : (
          <QueuePane editing={keyboard.editing} inlineFind={keyboard.inline} openPair={()=>setPane('pair')} session={miu.enabled?<MiuSetRow set={miu} motion={listeningMotion}/>:null}
            liveSet={!!miu.j} doneButton={queueDone} arrival={liveDj.phase==='added'?liveDj.arrival:undefined}
            arrivalMotion={listeningMotion} suggestion={queueDj.enabled&&!queueDj.end&&liveDj.phase!=='off'&&liveDj.phase!=='idle'?
            <ListeningRow button={suggestionButton} dj={liveDj} vi={vi} palette={palette} motion={listeningMotion}
              open={()=>{if(canReview)openSuggestion(liveDj.id);}}/>:null} focus={queueFocus} dj={queueDj} onDone={closeQueue}
            paneDraft={queueDraft} back={queueBack} showOrderControls={paneDock||!showSides} />
          )}
        </View>}
        {pane === 'tools' ? (
          sheet(vi ? 'Trình phát' : 'Player',
            <View testID="player-tool-index" style={styles.toolIndex}>
              {playerTools.map(section=>(
                <View key={section.id} style={styles.toolSection}>
                  {(minimal||videoMode)&&section.id!=='record'&&<Text accessibilityRole="header" style={styles.toolHeading}>{section.title}</Text>}
                  <View style={styles.toolGrid}>
                    {section.items.map(it=>(
                      <Tap key={it.id} testID={it.id==='mv'?'player-mv-settings':undefined}
                        {...(it.id==='mv'?trackTap.press:{})}
                        onPress={it.id==='mv'?trackTap.guard(()=>{haptic('selection');it.go()}):
                          ()=>{haptic('selection');it.go()}}
                        feedback="opacity" style={[styles.toolOption,it.id==='song'&&styles.toolWide]}
                        accessibilityRole="button" accessibilityLabel={it.label}
                        accessibilityState={{selected:it.on}}>
                        <Ionicons name={it.icon} size={19} color={it.on?palette.accent:'#FFFFFFCC'}/>
                        <Text style={[styles.toolLabel,it.on&&{color:palette.accent}]}>{it.label}</Text>
                        {it.id==='song'&&<Ionicons name="chevron-forward" size={16} color="#FFFFFFB0"/>}
                        {it.on&&<Ionicons accessible={false} name="checkmark" size={14} color={palette.accent}/>}
                      </Tap>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          )
        ) : pane === 'sleep' ? (
          sheet(vi ? 'Hẹn giờ tắt nhạc' : 'Sleep timer',
            sleepCustom ? (
              <SleepCustomPicker
                vi={vi}
                accent={palette.accent}
                onAccent={palette.onAccent}
                initialMin={prefs.sleepCustomMin || 90}
                onNudge={() => haptic('selection')}
                onBack={() => setSleepCustom(false)}
                onStart={(mins) => {
                  updatePrefs({ sleepCustomMin: mins });
                  setSleepTimer(mins);
                  setSleepCustom(false);
                  dismissSheet();
                }}
              />
            ) : (
              <>
                {(sleepActive || sleepEndOfTrack) && (
                  <View style={[styles.sleepStatus, tightTimer && {marginBottom:4}]}>
                    {sleepActive ?
                      <>
                        <SleepCountdown big />
                        <Tap
                          accessibilityRole="button"
                          onPress={() => setSleepTimer('extend10')}
                          style={styles.sleepExtend}
                          accessibilityLabel={vi ? 'Thêm 10 phút' : 'Add 10 minutes'}
                        >
                          <Ionicons name="add" size={17} color={palette.accent} />
                          <Text style={styles.sleepOptionText}>{vi ? '10 phút' : '10 min'}</Text>
                        </Tap>
                      </> :
                      <Text style={styles.sleepOptionText}>
                        {vi ? 'Sẽ dừng khi hết bài này' : 'Stopping after this song'}
                      </Text>}
                    <Tap accessibilityRole="button" accessibilityLabel={vi?'Tắt hẹn giờ':'Turn off timer'}
                      onPress={() => setSleepTimer(null)} style={styles.turnOffSleepBtn}>
                      <Text style={[styles.sleepOptionText, {color:'#ffb2b2'}]}>
                        {vi ? 'Tắt' : 'Off'}
                      </Text>
                    </Tap>
                  </View>
                )}
                <View style={[styles.sleepGrid, tightTimer && {gap:4, marginBottom:2}]}>
                  {[5, 15, 30, 45, 60, 90].map((mins) => (
                    <Tap
                      key={mins}
                      accessibilityRole="button"
                      accessibilityLabel={formatSleepLength(mins, vi)}
                      onPress={() => {
                        setSleepTimer(mins);
                        dismissSheet();
                      }}
                      style={styles.sleepOption}
                    >
                      <Text style={styles.sleepOptionText}>{mins + (vi ? ' phút' : ' min')}</Text>
                    </Tap>
                  ))}
                </View>
                {!currentTrack.isLive && <Tap
                  accessibilityRole="button"
                  accessibilityState={{ selected: sleepEndOfTrack }}
                  onPress={() => {
                    setSleepTimer('end_of_track');
                    dismissSheet();
                  }}
                  style={styles.sleepRow}
                >
                  <Ionicons name="musical-note" size={18} color={palette.accent} />
                  <Text style={styles.sleepRowText}>{vi ? 'Hết bài này' : 'End of song'}</Text>
                  {sleepEndOfTrack && <Ionicons name="checkmark" size={18} color={palette.accent}/>}
                </Tap>}
                <Tap
                  accessibilityRole="button"
                  ref={customTrigger}
                  onPress={() => {
                    haptic('selection');
                    setSleepCustom(true);
                  }}
                  style={[styles.sleepRow, styles.sleepRowLine]}
                  accessibilityLabel={vi ? 'Tuỳ chỉnh giờ và phút' : 'Custom hours and minutes'}
                >
                  <Ionicons name="time-outline" size={18} color={palette.accent} />
                  <Text style={styles.sleepRowText}>{vi ? 'Tuỳ chỉnh…' : 'Custom…'}</Text>
                  <Ionicons name="chevron-forward" size={16} color="#ffffff96" />
                </Tap>
              </>
            )
          )
        ) : pane === 'diagnostics' ? (
          sheet(vi ? 'Chẩn đoán luồng phát' : 'Stream diagnostics', <>
            <Text style={[styles.subHelper, resolvedStream?.failed && { color: '#FCA5A5' }]}>
              {resolvedStream?.failed
                ? vi
                  ? 'Không phát được — lý do ở các bước đỏ bên dưới'
                  : "Couldn't play — the red steps below say why"
                : resolvedStream
                  ? `${resolvedStream.sourceLabel} · ${qualityText} (${resolvedStream.codec})`
                  : isBuffering
                    ? vi
                      ? 'Đang tìm nguồn phát…'
                      : 'Finding a source…'
                    : vi
                      ? 'Chưa có luồng nào — bấm phát để bắt đầu'
                      : 'Nothing loaded yet — press play'}
            </Text>
            {!!resolvedStream?.diagnostics.length && (
              <View style={styles.diagActions}>
                {resolvedStream.failed && (
                  <Tap
                    onPress={() => {
                      haptic('light');
                      togglePlay();
                    }}
                    accessibilityRole="button"
                    style={[styles.diagBtn, { backgroundColor: palette.accent }]}
                  >
                    <Ionicons name="refresh" size={14} color={palette.onAccent} />
                    <Text style={[styles.diagBtnText, { color: palette.onAccent }]}>
                      {vi ? 'Thử lại' : 'Retry'}
                    </Text>
                  </Tap>
                )}
                <Tap accessibilityRole="button"
                  onPress={async () => {
                    const lines = resolvedStream.diagnostics.map(
                      (d) =>
                        `${d.ok === true ? '✓' : d.ok === false ? '✗' : '•'} ${d.module} · ${d.step}${d.latencyMs !== undefined ? ` (${d.latencyMs}ms)` : ''} — ${d.detail}`
                    );
                    const copied = await Clipboard.setStringAsync(
                      `HolySic · ${currentTrack.title} — ${currentTrack.artist}\n${lines.join('\n')}`
                    ).catch(() => false);
                    if (copied) haptic('selection');
                    showToast(copied ? (vi ? 'Đã chép chẩn đoán' : 'Diagnostics copied') :
                      (vi ? 'Không thể sao chép. Kiểm tra quyền bộ nhớ tạm.' : 'Could not copy. Check clipboard access.'));
                  }}
                  style={styles.diagBtn}
                >
                  <Ionicons name="copy-outline" size={14} color="#FFF" />
                  <Text style={styles.diagBtnText}>{vi ? 'Chép' : 'Copy'}</Text>
                </Tap>
              </View>
            )}
            <View style={{ marginTop: 8 }}>
              {prefs.bitPerfect && (
                <View style={styles.bpBox}>
                  <Text style={styles.bpBoxTitle}>
                    {bitPath.perfect
                      ? vi
                        ? 'Bit-perfect: tín hiệu đi nguyên vẹn'
                        : 'Bit-perfect: the signal is untouched'
                      : vi
                        ? 'Đường tín hiệu (Bit-perfect)'
                        : 'Signal path (bit-perfect)'}
                  </Text>
                  <SignalPathList
                    checks={bitPath.checks}
                    text="#FFFFFF"
                    text2="rgba(255,255,255,0.62)"
                    line="rgba(255,255,255,0.14)"
                  />
                </View>
              )}
              {(resolvedStream?.diagnostics || []).map((d, idx) => (
                <View key={idx} style={styles.diagRow}>
                  <Ionicons
                    name={
                      d.ok === true
                        ? 'checkmark-circle'
                        : d.ok === false
                          ? 'close-circle'
                          : 'ellipse-outline'
                    }
                    size={18}
                    color={d.ok ? '#34D399' : d.ok === false ? '#F87171' : '#94A3B8'}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.diagTitle}>
                      {d.module} · {d.step}
                      {d.latencyMs !== undefined ? ` (${d.latencyMs}ms)` : ''}
                    </Text>
                    <Text style={styles.diagDetail}>{d.detail}</Text>
                  </View>
                </View>
              ))}
            </View>
          </>)
        ) : pane==='lyrics'||pane==='queue' ? null : look.style==='GALLERY' ? (
          <FitStage padding={10}>
            <Animated.View {...coverPan.panHandlers} style={{transform:coverFollow}}>
              <Sleeve finale={finale} closing={coverEnd==='sleeve'?closing:undefined} motion={revealCover} tracks={queue} key={origin(playingRow)?.key||currentTrack.id} track={currentTrack} paper={look.paper} accent={palette.accent} vi={vi}/>
            </Animated.View>
          </FitStage>
        ) : look.style==='TYPOGRAPHY' ? (
          <LyricsView {...lyricsEnd} toolsRequest={lyricsTools} mode={look.text}/>
        ) : look.style==='LIQUID' && !showVideo ? (
          <FitStage padding={12}>
            <Animated.View {...coverPan.panHandlers} style={look.coverEnd==='auto'&&closeArt?settle:{transform:coverFollow}}>
              <Lens size={coverSize+14} track={currentTrack} glass={glass} tilt={glassTilt.on?glassTilt.x:undefined}
                vi={vi} level={revealCover?prefs.motionFx:'off'} motion={revealCover&&!isBuffering}
                breathe={glassTilt.on && ambient.breathing && isPlaying}>
                {finale}
              </Lens>
              {coverPad}
            </Animated.View>
          </FitStage>
        ) : look.style==='CINEMATIC' && !showVideo ? (
          <View style={{flex:1,justifyContent:'flex-end'}} {...coverPan.panHandlers}>
            {twoCol ? (
              <View style={styles.cinemaLandscape}>
                <Tap onPress={openMvFull} accessibilityRole="button" accessibilityLabel={vi?'Toàn màn hình':'Full screen'}
                  style={[styles.cinemaSleeve,{width:cinemaSquare,height:cinemaSquare}]}>
                  {sleeve(cinemaSquare,{borderRadius:12})}
                  {finale}
                </Tap>
              </View>
            ) : (
              <Tap onPress={openMvFull} accessibilityRole="button" accessibilityLabel={vi?'Toàn màn hình':'Full screen'}
                style={StyleSheet.absoluteFill}/>
            )}
            {!twoCol&&<Animated.View style={{marginBottom:14,marginRight:57,transform:[
              {translateY:intro.interpolate({inputRange:[0,1],outputRange:[13,0]})}]}}>
              <Tap onPress={()=>setActionTrack(currentTrack)} accessibilityRole="button" accessibilityLabel={currentTrack.title+' · '+currentTrack.artist}>
                <Text maxFontSizeMultiplier={1.25} numberOfLines={1} style={{color:'#fff9eb',letterSpacing:3,fontSize:11,fontWeight:'600',marginBottom:5}}>{currentTrack.artist.toUpperCase()}</Text>
                <Text adjustsFontSizeToFit minimumFontScale={.64} numberOfLines={winH<660||fontScale>1.3?1:2}
                  style={{fontFamily:serif,fontSize:Math.min(56,winW*.128,winH*.061),letterSpacing:-1.25,color:paperWhite}}>{currentTrack.title}</Text>
              </Tap>
            </Animated.View>}
          </View>
        ) : prefs.playerStyle === 'IPOD' ? (
          <FitStage>
            <IpodClassicView finale={finale}/>
          </FitStage>
        ) : prefs.playerStyle === 'BEDSIDE' ? (
          // swipe the clock ← next · → previous (it slides and fades, no tilt)
          <Animated.View
            {...coverPan.panHandlers}
            style={{
              flex: 1,
              alignSelf: 'stretch',
              opacity: coverX.interpolate({
                inputRange: [-420, 0, 420],
                outputRange: [0.2, 1, 0.2],
              }),
              transform: [{ translateX: Animated.multiply(coverX, 0.5) }],
            }}
          >
            <BedsideClockView wide={landscape} minimal={minimal} finale={finale}/>
          </Animated.View>
        ) : prefs.playerStyle === 'TURNTABLE' ? (
          <FitStage>
            <CoverGlow
              colors={ambientColors}
              level={ambientOn ? ambient.level * 0.8 : 0}
              energy={energy}
              still={calmScene}
              size={300}
              drift={coverTilt.on ? Math.round(10 * reach) : 0}
            >
              {/* the deck turns with the phone; swipe it ← next · → previous */}
              <TiltCard on={coverTilt.on} maxDeg={7 * coverTurn} float={3}>
                <Animated.View
                  {...coverPan.panHandlers}
                  style={{ transform: [{ translateX: coverX }] }}
                >
                  <TurntableVinylStage motion={coverTilt.on} />
                  {coverPad}
                  {finale&&<View pointerEvents="none" style={[StyleSheet.absoluteFill,{borderRadius:18,overflow:'hidden'}]}>{finale}</View>}
                </Animated.View>
              </TiltCard>
            </CoverGlow>
          </FitStage>
        ) : (
          /* Flagship & Poster Cover Stage — wrapped in the ambient glow */
          // 12 pt of air at the stage's edges: the cover / the Poster bars never sit flush
          // against the song title on a short screen (FitStage scales them to leave it)
          <FitStage onMeasure={onStageMeasure} nearCaption={sleeveByCaption}
            minimumScale={compactSleeve && !oneRowSeek ? Math.min(1,56/coverSize) : undefined}
            padding={compactSleeve||splitSleeve?5:sleeveByCaption?2:12}>
            <View style={styles.flagshipCoverCenter}>
              <CoverGlow
                colors={ambientColors}
                level={ambientOn ? ambient.level : 0}
                energy={energy}
                still={calmScene}
                size={coverSize}
                drift={coverTilt.on ? Math.round(12 * reach) : 0}
              >
                {/* turns with the phone (outside the swipe view: the two never share a node) */}
                {/* a playing video doesn't turn: a layer in 3D is resampled every frame (soft
                    picture and buttons) and its straight edges stair-step on iOS, which doesn't
                    antialias them — the depth comes from the light and the page behind it */}
                {/* a fresh card for the cover and for the video (keyed): the switch never reuses
                    the cover's rasterized 3D layer for the video, which could stay blank */}
                <TiltCard
                  key={showVideo ? 'mv' : 'cover'}
                  on={coverTilt.on && !showVideo}
                  maxDeg={(prefs.playerStyle === 'POSTER' ? 8 : 9) * coverTurn}
                  depth={prefs.motionCoverEdge !== false ? (flagship ? 3 : 7) : 0}
                  radius={sleeveRadius}
                  crisp
                  glass={ambientColors.corners}
                  follow={coverFollow}
                >
                  {/* swipe the cover ← next · → previous */}
                  <Animated.View
                    {...coverPan.panHandlers}
                    accessibilityHint={
                      vi ? 'Vuốt trái / phải để chuyển bài' : 'Swipe left or right to change song'
                    }
                    style={[
                      styles.coverShadowWrap,
                      prefs.playerStyle === 'POSTER' && styles.posterCoverWrap,
                      { width: coverSize, height: coverSize,borderRadius:sleeveRadius },
                      showVideo && {
                        width: videoW,
                        height: videoH,
                        borderRadius: 20,
                        // the edge line is drawn over the picture instead (below): under it, its
                        // antialiased rim peeks out around the clipped video as a ragged fringe
                        borderWidth: 0,
                      },
                      coverEnd==='settle' ? settle : {transform:coverFollow},
                    ]}
                  >
                    {/* Unmount the covered decoder surface. The swipe gesture uncovers it
                        before revealing the player underneath. */}
                    {showVideo && mvFull && !onScreen ? null : showVideo ? (
                      <MusicVideoStage
                        trackId={currentTrack.id}
                        artworkUrl={currentTrack.artworkUrl}
                        width={videoW}
                        accent={palette.accent}
                        vi={vi}
                        style={styles.videoInCard}
                        onBadgePress={() => openMvOptions(currentTrack)}
                        onPick={() => openMvOptions(currentTrack, 'pick')}
                        hideBadge={cleanHides(prefs.cleanHide, 'mvBadge')}
                        onExpand={openMvFull}
                        lyricsOn={mvLyricsOn}
                        onToggleLyrics={toggleMvLyrics}
                      />
                    ) : dial ? (
                      <RadioCover key={currentTrack.id} station={currentTrack.title} art={currentTrack.artworkUrl}
                        color={palette.accent} active={radioMeter} size={coverSize}/>
                    ) : (
                      sleeve(coverSize)
                    )}
                    {!showVideo&&!dial&&finale}
                    {coverPad}
                    {showVideo && <View pointerEvents="none" style={styles.videoEdge} />}
                  </Animated.View>
                </TiltCard>
              </CoverGlow>
              {/* the lyrics under the video, in the lyrics effect (tap: the lyrics page;
                      hold: hide — the lyrics button on the video brings them back) */}
              {mvLyricsOn && (
                <View style={styles.mvLyrics}>
                  <LyricsStrip
                    width={videoW}
                    hold={mvFull || !onScreen}
                    motion={look.motion}
                    onPress={() => setPane('lyrics')}
                    onLongPress={hideMvLyrics}
                  />
                </View>
              )}
              {/* Poster: a real 32-band spectrum of what's playing (FFT of the actual PCM) */}
              {posterMeter && (
                // The needle-like meter is part of the sleeve's base, not a second dark card.
                // Keep that line in the layout while another surface covers the player.
                <View testID="poster-spectrum" style={[
                  styles.posterVisualizer,
                  {width:showVideo?videoW:coverSize,minHeight:minimal?46:58},
                  !isPlaying&&{opacity:.55},
                ]}>
                  {bigBars&&<SpectrumBars
                    isPlaying={isPlaying}
                    color={palette.accent}
                    colorHigh={ambientColors.corners[1]}
                    height={minimal ? 32 : 44}
                    bars={32}
                    peaks
                    showStatus
                    language={prefs.language}
                  />}
                </View>
              )}
            </View>
          </FitStage>
        )}
      </View>
    </>
  );
  // Keep transport in the thumb zone while scrolling. The title opens the
  // second row. It never navigates away from a verse or selected queue row.
  const dockRow=<View testID="pane-transport" style={styles.paneTransport}>
    <Tap {...trackTap.press} testID="pane-controls" accessibilityRole="button" accessibilityState={keyboard.editing?undefined:{expanded:extraControls}}
      accessibilityLabel={keyboard.editing?(vi?'Ẩn bàn phím và trở về hàng chờ':'Hide keyboard and return to queue'):(extraControls?(vi?'Thu gọn điều khiển':'Collapse controls'):(vi?'Mở rộng điều khiển':'Expand controls'))+' · '+currentTrack.title+' · '+currentTrack.artist}
      accessibilityHint={vi?'Giữ để mở tuỳ chọn bài hát':'Hold for song options'}
      onLongPress={trackTap.guard(()=>setActionTrack(currentTrack))}
      onPress={()=>keyboard.editing?Keyboard.dismiss():setExtraControls(v=>!v)} style={styles.paneIdentity}>
      {controlsW>=320&&fontScale<=1.3&&<ArtworkImage source={{uri:currentTrack.artworkUrl}} trackId={currentTrack.id} recording={currentTrack}
        accessible={false} fallbackSeed={currentTrack.title} style={styles.paneArt}/>}
      <View style={{flex:1,minWidth:0}}>
        <Text style={[styles.readerTitle,{fontFamily,fontSize:15}]} numberOfLines={1}>{currentTrack.title}</Text>
        <Text style={[styles.readerArtist,{fontFamily}]} numberOfLines={1}>{currentTrack.artist}</Text>
      </View>
      <Ionicons name={keyboard.editing||extraControls?'chevron-down':'chevron-up'} size={16} color="#ffffffad"/>
    </Tap>
    <Tap accessibilityRole="button" accessibilityLabel={vi?'Bài trước':'Previous'} style={styles.sideCtrl}
      accessibilityHint={vi?'Giữ để tua lùi':'Hold to rewind'}
      onPress={rw.guard(()=>playPrevious())} onPressIn={rw.onPressIn} onLongPress={rw.onLongPress}
      delayLongPress={rw.delayLongPress} onPressOut={rw.onPressOut}>
      <Ionicons name="play-skip-back" size={21} color="#fff"/>
    </Tap>
    <Tap accessibilityRole="button" accessibilityLabel={isPlaying?(vi?'Tạm dừng':'Pause'):(vi?'Phát':'Play')}
      style={[styles.sideCtrl,{borderRadius:22,backgroundColor:transportColor}]} onPress={togglePlay}>
      {isBuffering?<ActivityIndicator color={glyph}/>:<Ionicons name={isPlaying?'pause':'play'} size={24} color={glyph}/>}
    </Tap>
    <Tap accessibilityRole="button" accessibilityLabel={vi?'Bài tiếp':'Next'} style={styles.sideCtrl}
      accessibilityHint={vi?'Giữ để tua tới':'Hold to fast-forward'}
      onPress={ff.guard(()=>playNext())} onPressIn={ff.onPressIn} onLongPress={ff.onLongPress}
      delayLongPress={ff.delayLongPress} onPressOut={ff.onPressOut}>
      <Ionicons name="play-skip-forward" size={21} color="#fff"/>
    </Tap>
  </View>;
  const controlsEl = paneDock ? (
    <View style={styles.paneDock}>
      {extraControls&&<View testID="pane-more" style={styles.paneMore}>
        <Tap {...trackTap.press} accessibilityRole="button" accessibilityLabel={vi?'Thích':'Love'}
          accessibilityState={{selected:liked}} onPress={trackTap.guard(()=>toggleLike(currentTrack))} style={styles.sideCtrl}>
          <LikeHeart key={currentTrack.id} liked={liked} size={21} color="#fff" likedColor={HOLYSIC_COLORS.roseLike}/>
        </Tap>
        {surface!=='queue'&&<>
          <Tap accessibilityRole="switch" accessibilityLabel={vi?'Trộn bài':'Shuffle'} style={styles.sideCtrl}
            accessibilityState={{checked:shuffle}} aria-checked={shuffle} onPress={toggleShuffle}>
            <Ionicons name="shuffle" size={21} color={shuffle?palette.accent:quietIcon}/>
          </Tap>
          <Tap accessibilityRole="button" accessibilityLabel={(vi?'Lặp lại: ':'Repeat: ')+repeatText}
            style={styles.sideCtrl} onPress={cycleRepeat}>
            <Ionicons name="repeat" size={21} color={repeatMode!=='OFF'?palette.accent:quietIcon}/>
            {repeatMode==='ONE'&&<Text style={[styles.repeatOneDot,{color:palette.accent}]}>1</Text>}
          </Tap>
        </>}
        <View style={{flex:1,flexDirection:'row',alignItems:'center',gap:5}}>
          {prefs.bitPerfect&&systemVol==null?
            <Tap style={styles.sideCtrl} accessibilityRole="button" accessibilityLabel="Bit-perfect volume"
              onPress={()=>setPane('diagnostics')}><Ionicons name="lock-closed" size={18} color={palette.accent}/></Tap>:
            <VolumeRail value={volValue} adjust={changeVolume} label={vi?'Âm lượng':'Volume'}
              detail ink={quietIcon} tick={()=>haptic('selection')}/>}
        </View>
        <PipButton size={19} style={styles.sideCtrl} hitSlop={0}/>
      </View>}
      <View style={!dockSeek&&{flexDirection:'column-reverse'}}>
        {(dockSeek||extraControls)&&!currentTrack.isLive?
          <SeekSection key={rowId} {...seekProps} albumView oneRowSeek={durationSec<3600&&fontScale<=1.35}
            floatingTitle={false}>{dockRow}</SeekSection>:dockRow}
      </View>
    </View>
  ) : (
    <>
      {/* Hide standard Flagship controls when in self-contained iPod / Bedside view (unless user is on sub-pane) */}
      {((prefs.playerStyle !== 'IPOD' && prefs.playerStyle !== 'BEDSIDE') ||
        pane !== 'artwork' ||
        twoCol) && (
        <View style={[styles.controlsBlock,compactSleeve && styles.shortControls,tightRail && {marginTop:0},liquid && {
          borderRadius:30, overflow:'hidden', paddingHorizontal:controlsW<320?7:15,
          paddingTop:landTight?6:15, paddingBottom:1, marginBottom:6,
        }]}>
          {liquid && <LiquidGlass radius={30} glass={glass} panel/>}
          <SeekSection key={rowId} {...seekProps}>
            {/* Song Info + LikeBurst Heart */}
            <View
              style={[styles.songInfoRow, landTight && styles.songInfoTight,albumView && styles.albumCaption,tightRail && {marginBottom:0},cinemaTitle&&{position:'absolute',bottom:'100%',right:12,marginBottom:18}]}
              {...dismissPan.panHandlers}
            >
              {!cinemaTitle&&<Tap accessibilityLabel={currentTrack.title+' · '+currentTrack.artist}
                accessibilityHint={(editionHint?editionHint+' · ':'')+(currentTrack.album ? 'Album: '+currentTrack.album+'. ' : '')+
                  (vi?'Mở thông tin và tuỳ chọn bài hát':'Open song information and options')}
                {...trackTap.press} accessibilityRole="button" onPress={trackTap.guard(()=>setActionTrack(currentTrack))}
                style={{ flex: 1, minHeight:44, marginRight:pocketCaption?0:12,alignItems:'center',flexDirection:'row' }}>
                {look.style==='TYPOGRAPHY'&&pane==='artwork'&&winH>=640&&<ArtworkImage trackId={currentTrack.id} recording={currentTrack} source={{uri:currentTrack.artworkUrl}} fallbackSeed={currentTrack.title} style={{width:40,height:40,borderRadius:7,marginRight:10}}/>}
                <View style={{flexShrink:1}}>
                <Text
                  testID={tightSong?'player-shallow-title':'player-track-title'}
                  numberOfLines={landTight||(winH<650&&!compactSleeve)?1:2}
                  // long titles step down a little before they ellipsize (as the system does)
                  adjustsFontSizeToFit={!tightSong}
                  minimumFontScale={0.78}
                  style={[
                    styles.trackTitle,
                    flagship && styles.flagshipTitle,
                    sleeveByCaption && styles.albumTitle,
                    pocketCaption && styles.pocketTitle,
                    minimal && styles.trackTitleMin,
                    splitSleeve && !tightSong && styles.wideTitle,
                    landTight && styles.trackTitleTight,
                    { fontFamily:gallery?serif:fontFamily },
                    sleeveByCaption&&!pocketCaption&&!tightSong&&fontScale<=1.25&&
                      {fontFamily:DISPLAY_SERIF,fontSize:30,fontWeight:'600'},
                    gallery&&{color:paperWhite,fontSize:landTight?23:30,fontWeight:'500',letterSpacing:-.7},
                  ]}
                >
                  {currentTrack.title}
                  {tightSong&&!!(editionHint||currentTrack.artist)&&
                    <Text testID={editionHint?'player-current-edition':undefined} style={styles.shallowArtist}>
                      {' · '+(editionHint||currentTrack.artist)}
                    </Text>}
                </Text>
                {!tightSong && <Text
                  numberOfLines={sleeveByCaption?2:1}
                  style={[
                    styles.trackArtist, flagship && styles.flagshipArtist,
                    sleeveByCaption && styles.albumArtist, pocketCaption && styles.pocketArtist,
                    sleeveByCaption && Platform.OS==='web' && ({textWrap:'balance'} as object),
                    minimal && styles.trackArtistMin, { fontFamily }, liquid&&styles.liquidText,
                    gallery&&{fontSize:14,letterSpacing:.6,color:"#d0c5b5"},
                  ]}
                >
                  {!!editionHint&&editionHint!==currentTrack.artist&&editionHint!==currentTrack.album&&
                    <Text testID="player-current-edition">{editionHint+' · '}</Text>}
                  {currentTrack.artist}
                  {currentTrack.album ? ` · ${currentTrack.album}` : ''}
                </Text>}
              </View></Tap>}

              <Tap
                hitSlop={flagship?0:10}
                {...trackTap.press} onPress={trackTap.guard(() => toggleLike(currentTrack))}
                style={[
                  styles.likeCircle,
                  flagship && styles.flagshipLike,
                  minimal && styles.quietBtn,
                  liked && { backgroundColor: 'rgba(255, 77, 121, 0.18)' },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: liked }}
                accessibilityLabel={vi ? 'Thích' : 'Love'}
              >
                {!minimal && !liked && buttonFill(22)}
                <LikeHeart
                  key={currentTrack.id}
                  liked={liked}
                  size={flagship?26:24}
                  likedColor={HOLYSIC_COLORS.roseLike}
                  color="#FFFFFF"
                />
              </Tap>
            </View>

            {statusChips.length > 0 && (
              <View style={styles.statusRow}>
                {statusChips.map((c) => (
                  <Tap
                    key={c.id}
                    disabled={!c.go}
                    onPress={() => {
                      haptic('selection');
                      c.go?.();
                    }}
                    style={styles.statusChip}
                    accessibilityRole={c.go ? 'button' : 'text'}
                  >
                    <Ionicons name={c.icon} size={11} color={palette.accent} />
                    <Text numberOfLines={1} style={styles.statusText}>
                      {c.text}
                    </Text>
                  </Tap>
                ))}
              </View>
            )}
          </SeekSection>

          {/* Primary Transport Row */}
          <View
            style={[
              styles.transportRow,
              !showSides && styles.transportMin,
              controlsW<320&&{paddingHorizontal:0},
              landTight && styles.transportTight,
              compactSleeve && styles.shortTransport,
            ]}
          >
            {showSides && (
              <Tap
                hitSlop={{top: albumView?0:8, bottom: albumView?0:8, left: 0, right: 0}}
                onPress={toggleShuffle}
                style={styles.sideCtrl}
                accessibilityLabel={vi ? 'Trộn bài' : 'Shuffle'}
                accessibilityRole="switch"
                aria-checked={shuffle}
                accessibilityState={{ checked: shuffle }}
              >
                <Ionicons
                  name="shuffle"
                  size={22}
                  color={shuffle ? palette.accent : quietIcon}
                />
                {albumView && shuffle && <View style={[styles.activeDot,{backgroundColor:palette.accent}]}/>}

              </Tap>
            )}

            <Tap
              hitSlop={{top: albumView?0:8, bottom: albumView?0:8, left: 0, right: 0}}
              onPress={rw.guard(() => {
                setNudge((n) => ({ ...n, back: n.back + 1 }));
                playPrevious();
              })}
              onPressIn={rw.onPressIn} onLongPress={rw.onLongPress}
              onPressOut={rw.onPressOut}
              delayLongPress={rw.delayLongPress}
              style={styles.skipBtn}
              accessibilityRole="button"
              accessibilityLabel={vi ? 'Bài trước' : 'Previous'}
              accessibilityHint={vi?'Giữ để tua lùi':'Hold to rewind'}
            >
              <NudgeIcon
                name="play-skip-back"
                size={minimal ? 34 : 30}
                color="#FFFFFF"
                dir={-1}
                pulse={nudge.back}
              />
            </Tap>

            <Tap
              onPress={togglePlay}
              accessibilityRole="button"
              accessibilityLabel={isPlaying ? (vi ? 'Tạm dừng' : 'Pause') : vi ? 'Phát' : 'Play'}
              style={[
                styles.bigPlayBtn,
                flagship && styles.flagshipPlay,
                minimal && styles.bigPlayMin,
                landTight && styles.bigPlayTight,
                glass ? { shadowColor:'#070512',shadowOpacity:.22, shadowRadius:10 } :
                  { backgroundColor: transportColor, shadowColor: editorial?'#000':palette.accent },
              ]}
            >
              {/* a jewel, not a flat disc: light on its upper half */}
              {glass ? <LiquidGlass radius={99} glass play/> : !flagship && <View pointerEvents="none" style={styles.playSheenClip}>
                <LinearGradient
                  colors={['rgba(255,255,255,0.30)', 'rgba(255,255,255,0.06)', 'rgba(0,0,0,0.10)']}
                  locations={[0, 0.5, 1]}
                  style={StyleSheet.absoluteFill}
                />
              </View>}
              {/* loading: the glyph stays (it is still the play button), a spinner over it */}
              <View style={isBuffering && { opacity: 0.3 }}>
                <MorphIcon
                  on={isPlaying}
                  onIcon="pause"
                  offIcon="play"
                  size={minimal ? 34 : 32}
                  color={glyph}
                  offShiftX={3}
                />
              </View>
              {isBuffering && (
                <ActivityIndicator
                  size="small"
                  color={glyph}
                  style={StyleSheet.absoluteFill}
                />
              )}
            </Tap>

            <Tap
              hitSlop={{top: albumView?0:8, bottom: albumView?0:8, left: 0, right: 0}}
              onPress={ff.guard(() => {
                setNudge((n) => ({ ...n, fwd: n.fwd + 1 }));
                playNext();
              })}
              onPressIn={ff.onPressIn} onLongPress={ff.onLongPress}
              onPressOut={ff.onPressOut}
              delayLongPress={ff.delayLongPress}
              style={styles.skipBtn}
              accessibilityRole="button"
              accessibilityLabel={vi ? 'Bài tiếp' : 'Next'}
              accessibilityHint={vi?'Giữ để tua tới':'Hold to fast-forward'}
            >
              <NudgeIcon
                name="play-skip-forward"
                size={minimal ? 34 : 30}
                color="#FFFFFF"
                dir={1}
                pulse={nudge.fwd}
              />
            </Tap>

            {showSides && (
              <Tap
                hitSlop={{top: albumView?0:8, bottom: albumView?0:8, left: 0, right: 0}}
                onPress={cycleRepeat}
                accessibilityRole="button"
                style={styles.sideCtrl}
                accessibilityLabel={`${vi ? 'Lặp lại' : 'Repeat'}: ${repeatText}`}
              >
                <Ionicons
                  name="repeat"
                  size={22}
                  color={repeatMode !== 'OFF' ? palette.accent : quietIcon}
                />
                {albumView && repeatMode==='ALL' && <View style={[styles.activeDot,{backgroundColor:palette.accent}]}/>}
                {repeatMode === 'ONE' && (
                  <Text style={[styles.repeatOneDot, { color: palette.accent }]}>1</Text>
                )}
              </Tap>
            )}
          </View>

          {/* Volume — IPA: the real iPhone volume (side buttons move it too); bit-perfect keeps
                the player at unity gain, so only the hardware volume is offered there */}
          {roomyPane || !keep('volume') ? (
            // minimal: the breathing room where the volume row was
            minimal && !roomyPane ? (
              <View style={{ height: landTight ? 4 : 14 }} />
            ) : null
          ) : prefs.bitPerfect && systemVol == null ? (
            <Tap
              onPress={() => setPane('diagnostics')}
              style={styles.volumeRow}
              accessibilityLabel="Bit-perfect volume"
            >
              <Ionicons name="lock-closed" size={14} color={palette.accent} />
              <Text style={styles.bpVolText} numberOfLines={1}>
                {prefs.language === 'vi'
                  ? 'Bit-perfect · âm lượng 100 % — chỉnh bằng nút âm lượng'
                  : 'Bit-perfect · volume 100 % — use the volume buttons'}
              </Text>
            </Tap>
          ) : (
            <View>
              <View style={[styles.volumeRow,flagship&&styles.railVolume,albumView&&(compactSleeve||landTight)&&styles.shortVolume]}>
                <VolumeRail value={volValue} adjust={changeVolume} label={vi?'Âm lượng':'Volume'}
                  detail={flagship} ink={liquid?quietIcon:flagship?'#ffffff9c':'#ffffff80'}
                  tick={() => haptic('selection')}/>
                <PipButton hitSlop={flagship?0:12} size={flagship?21:19} style={flagship?styles.railBtn:styles.airplayBtn} />
                {output.supported && (
                  <Tap
                    hitSlop={flagship?0:12}
                    onPress={() => {
                      haptic('light');
                      AudioOutput.showRoutePicker();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={
                      vi
                        ? 'Chọn thiết bị phát (AirPlay, Bluetooth)'
                        : 'Output device (AirPlay, Bluetooth)'
                    }
                    style={flagship?styles.railBtn:styles.airplayBtn}
                  >
                    <MaterialIcons
                      name="airplay"
                      size={19}
                      color={outIsExternal ? palette.accent : 'rgba(255,255,255,0.6)'}
                    />
                  </Tap>
                )}
              </View>
              {(outIsExternal || prefs.bitPerfect) && !!outName && (
                <Tap onPress={() => setPane('diagnostics')} style={styles.routeRow}>
                  <Ionicons
                    name={
                      prefs.bitPerfect
                        ? 'lock-closed'
                        : /Bluetooth|AirPlay/i.test(outName.type)
                          ? 'bluetooth'
                          : 'headset'
                    }
                    size={11}
                    color={palette.accent}
                  />
                  <Text numberOfLines={1} style={[styles.routeText, { color: palette.accent }]}>
                    {prefs.bitPerfect ? 'Bit-perfect · ' : ''}
                    {outName.name}
                  </Text>
                </Tap>
              )}
            </View>
          )}
        </View>
      )}
    </>
  );
  const outIcon = !outIsExternal
    ? 'airplay'
    : /AirPlay/i.test(outName?.type || '')
      ? 'airplay'
      : /Bluetooth/i.test(outName?.type || '')
        ? 'bluetooth-audio'
        : 'headset';
  const order=deckOrder(controls.toolbar,minimal,keep)
    .filter(item=>item!=='lyrics'||prefs.playerLyricsShortcut!==false);
  const deckCount=order.length+(keep('pip')&&pipState.supported?1:0)+(keep('output')&&output.supported?1:0);
  // Map logical children, not visual transforms: focus order follows the actual controls.
  const queueHint=canReview?(vi?'Có gợi ý nối tiếp từ nhạc trên máy':'Suggestions from this device are ready'):
    miu.enabled?(vi?'Giữ để mở set nhạc cùng Miu':'Hold for your Miu set'):undefined;
  const queueGlyph=(size:number)=>{
    const color=pane==='queue'?palette.accent:'#FFFFFF';
    return canReview?<ListeningMark key={liveDj.id} id={liveDj.id} seen={seenSuggestion} size={size} color={color}
      motion={listeningMotion&&pane==='artwork'&&!minimal&&!iconsOnly&&!showVideo&&look.style!=='BEDSIDE'}/>
      :<Ionicons name="list" size={size} color={color}/>;
  };
  const deckButton=(tool:Tool)=>{
    if(minimal)switch(tool){
      case 'lyrics': return (
            <Tap key={tool} testID={'hs-personal-deck-'+tool}
              hitSlop={6}
              onPress={toggleLyrics}
              style={[styles.deckIcon, pane === 'lyrics' && styles.deckIconOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: pane === 'lyrics' }}
              accessibilityLabel={vi ? 'Lời nhạc' : 'Lyrics'}
            >
              <Ionicons
                name={pane === 'lyrics' ? 'chatbubble-ellipses' : 'chatbubble-ellipses-outline'}
                size={21}
                color={pane === 'lyrics' ? palette.accent : '#FFFFFF'}
              />
            </Tap>
      );
      case 'queue': return (
            <Tap ref={queueTrigger} key={tool} testID={'hs-personal-deck-'+tool}
              hitSlop={6}
              onPress={toggleQueue}
              style={[styles.deckIcon, pane === 'queue' && styles.deckIconOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: pane === 'queue' }}
              accessibilityLabel={vi ? 'Hàng chờ' : 'Queue'} accessibilityHint={queueHint} onLongPress={miu.enabled?miu.open:undefined}
            >
              {queueGlyph(22)}
            </Tap>
      );
      case 'sleep': return (
            <SleepTap ref={sleepTrigger} key={tool} testID={'hs-personal-deck-'+tool} accessibilityState={{selected:sleepActive||sleepEndOfTrack||pane==='sleep'}}
              hitSlop={6}
              onPress={() => pane==='sleep'?dismissSheet():setPane('sleep')}
              style={[styles.deckIcon, pane === 'sleep' && styles.deckIconOn]}
              accessibilityRole="button"
              accessibilityLabel={vi ? 'Hẹn giờ' : 'Sleep timer'}
            >
              <Ionicons
                name={sleepActive || sleepEndOfTrack ? 'moon' : 'moon-outline'}
                size={20}
                color={
                  sleepActive || sleepEndOfTrack || pane === 'sleep' ? palette.accent : '#FFFFFF'
                }
              />
              {sleepActive && (
                <Text numberOfLines={1} style={[styles.deckIconBadge, { color: palette.accent }]}>
                  <SleepCountdown />
                </Text>
              )}
            </SleepTap>
      );
      case 'audioLab': return (
            <Tap key={tool} testID={'hs-personal-deck-'+tool} accessibilityState={{selected:audioLab.enabled}}
              hitSlop={6}
              onPress={() => setIsAudioLabOpen(true)}
              style={styles.deckIcon}
              accessibilityRole="button"
              accessibilityLabel="Audio Lab"
            >
              <Ionicons
                name="options-outline"
                size={21}
                color={audioLab.enabled ? palette.accent : '#FFFFFF'}
              />
            </Tap>
      );
    }
    switch(tool){
      case 'lyrics': return (
        <Tap key={tool} testID={'hs-personal-deck-'+tool} accessibilityState={{selected:pane==='lyrics'}} accessibilityRole="button" accessibilityLabel={vi?'Lời nhạc':'Lyrics'}
          onPress={toggleLyrics}
          style={[
            styles.deckPill,
            compactDeck && styles.deckPillCompact,
            shortSplit && styles.deckPillShort,
            pane === 'lyrics' && { backgroundColor: palette.container },
          ]}
        >
          <Ionicons name={flagship?'text-outline':'chatbubble-ellipses-outline'}
            size={flagship?21:18} color={pane === 'lyrics' ? palette.accent : '#FFFFFF'}/>
          {!iconsOnly&&<Text
            numberOfLines={deckLines}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={[
              styles.deckLabel,
              tinyDeck && styles.deckLabelTiny,
              pane === 'lyrics' && { color: palette.accent },
            ]}
          >
            {vi ? 'Lời nhạc' : 'Lyrics'}
          </Text>}
        </Tap>
      );
      case 'queue': return (
        <Tap ref={queueTrigger} key={tool} testID={'hs-personal-deck-'+tool} accessibilityState={{selected:pane==='queue'}} accessibilityRole="button" accessibilityLabel={vi?'Hàng chờ':'Queue'} accessibilityHint={queueHint} onLongPress={miu.enabled?miu.open:undefined}
          onPress={toggleQueue}
          style={[
            styles.deckPill,
            compactDeck && styles.deckPillCompact,
            shortSplit && styles.deckPillShort,
            pane === 'queue' && { backgroundColor: palette.container },
          ]}
        >
          {queueGlyph(flagship?21:18)}
          {!iconsOnly&&<Text
            numberOfLines={deckLines}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={[
              styles.deckLabel,
              tinyDeck && styles.deckLabelTiny,
              pane === 'queue' && { color: palette.accent },
            ]}
          >
            {vi ? 'Hàng chờ' : 'Queue'}
          </Text>}
        </Tap>
      );
      case 'audioLab': return (
        <Tap key={tool} testID={'hs-personal-deck-'+tool} accessibilityState={{selected:audioLab.enabled}} accessibilityRole="button" accessibilityLabel={'Audio Lab'}
          onPress={() => setIsAudioLabOpen(true)}
          style={[
            styles.deckPill,
            compactDeck && styles.deckPillCompact,
            shortSplit && styles.deckPillShort,
            audioLab.enabled && { backgroundColor: palette.container },
          ]}
        >
          <Ionicons
            name="options-outline"
            size={flagship?20:18}
            color={audioLab.enabled ? palette.accent : '#FFFFFF'}
          />
          {!iconsOnly&&<Text
            numberOfLines={deckLines}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={[
              styles.deckLabel,
              tinyDeck && styles.deckLabelTiny,
              audioLab.enabled && { color: palette.accent },
            ]}
          >
            Audio Lab
          </Text>}
        </Tap>
      );
      case 'sleep': return (
        <SleepTap ref={sleepTrigger} key={tool} testID={'hs-personal-deck-'+tool} accessibilityState={{selected:sleepActive||sleepEndOfTrack||pane==='sleep'}} accessibilityRole="button" accessibilityLabel={vi?'Hẹn giờ':'Sleep'}
          onPress={() => pane==='sleep'?dismissSheet():setPane('sleep')}
          style={[
            styles.deckPill,
            compactDeck && styles.deckPillCompact,
            shortSplit && styles.deckPillShort,
            (sleepActive || sleepEndOfTrack || pane === 'sleep') && {
              backgroundColor: palette.container,
            },
          ]}
        >
          <Ionicons
            name="moon-outline"
            size={flagship?19:17}
            color={sleepActive || sleepEndOfTrack ? palette.accent : '#FFFFFF'}
          />
          {(!iconsOnly||((sleepActive||sleepEndOfTrack)&&!shortSplit))&&<Text
            numberOfLines={deckLines}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={[styles.deckLabel, tinyDeck && styles.deckLabelTiny]}
          >
            {sleepActive ? <SleepCountdown /> : sleepEndOfTrack ? (vi?'Hết bài':'At end') : vi ? 'Hẹn giờ' : 'Sleep'}
          </Text>}
        </SleepTap>
      );
    }
  };
  const minimalDeck = (
    <Animated.View testID="hs-personal-deck" style={[styles.deckMin, { opacity: dim.opacity,marginTop:4+reachOffset }]}>
      {/* one floating glass capsule, as wide as its icons (like an iOS toolbar) */}
      {deckCount > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={Platform.OS!=='web'&&deckCount>4} style={{maxWidth:'100%',flexGrow:0,borderRadius:30}} contentContainerStyle={styles.deckCapsule}>
          {buttonFill(30)}
          {order.map(deckButton)}
          {keep('pip') && <PipButton size={21} color="#FFFFFF" style={styles.deckIcon} />}
          {keep('output') && output.supported && (
            <Tap
              hitSlop={6}
              onPress={() => {
                haptic('light');
                AudioOutput.showRoutePicker();
              }}
              style={styles.deckIcon}
              accessibilityRole="button"
              accessibilityLabel={
                (vi ? 'Chọn thiết bị phát' : 'Output device') +
                (outIsExternal && outName ? ` · ${outName.name}` : '')
              }
            >
              <MaterialIcons
                name={outIcon}
                size={21}
                color={outIsExternal ? palette.accent : '#FFFFFF'}
              />
            </Tap>
          )}
        </ScrollView>
      )}
    </Animated.View>
  );
  const deckEl = minimal ? (
    minimalDeck
  ) : (
    <>
      {/* Bottom HolySic Action Deck (Lyrics · Queue · Audio Lab · Sleep Timer) */}
      {(!flagship||order.length>0) && <View testID="hs-personal-deck" style={[
        styles.bottomDeck,flagship&&styles.flagshipDeck,{marginTop:4+reachOffset},
        shortSplit && styles.shortDeck,
      ]}>
        {!flagship && (editorial||look.style==='LIQUID'
          ? <View pointerEvents="none" style={{position:'absolute',top:0,left:3,right:3,height:StyleSheet.hairlineWidth,backgroundColor:'#ffffff33'}}/>
          : <GlassFill radius={compactDeck ? 22 : 20} />)}
        {order.map(deckButton)}
      </View>}
    </>
  );

  const back=()=>{
    // A quick Back can arrive before the incoming page sheet has claimed
    // Escape on web. Do not also dismiss the listening screen underneath it.
    if(dismissLyricsEditorIfOpen())return;
    if(passageOpen){closePassage();return;}
    if(miu.visible){miu.close();return;}
    if(mvFull){
      if(dismissFullTray.current) dismissFullTray.current();
      else setMvFull(false);
      return;
    }
    if(!hasSheet&&offsetPanel.active){offsetPanel.close();return;}
    if(extraControls&&paneDock&&!hasSheet&&!reading){setExtraControls(false);return;}
    if(pane==='sleep'&&sleepCustom){setSleepCustom(false);return;}
    if(pane==='pair'){if(!pairBack.current?.())setPane('queue');return;}
    if(pane==='styles'){if(!studioBack.current?.())closeStudio();return;}
    if(reviewingSuggestion){backToQueue();return;}
    if(pane==='queue'){
      if(!queueBack.current?.())closeQueue();
      return;
    }
    if(reading){setReadingToken(undefined);return;}
    if(pane!=='artwork'){dismissSheet();return;}
    closePlayer();
  };

  return (
    <Modal
      visible={playerVisible}
      onShow={focusPipReturn}
      animationType="slide"
      transparent
      statusBarTranslucent
      // iOS: a modal only turns to orientations listed here (Orientation decides when it may)
      supportedOrientations={PLAYER_ORIENTATIONS}
      onRequestClose={back}
    >
      {viewport.probe}
      {/* while swiping down, the app shows through (dimmed) behind the player */}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: '#000',
            opacity: dragY.interpolate({
              inputRange: [0, Math.max(1, screenH)],
              outputRange: [0.55, 0],
              extrapolate: 'clamp',
            }),
          },
        ]}
      />
      <Animated.View
        {...switchKeys}
        onTouchStart={touchStart} onTouchEnd={touchEnd} onTouchCancel={touchEnd}
        // minimal: any touch brings the faded buttons back (it only listens — the touch still
        // reaches what it touched)
        onStartShouldSetResponderCapture={() => {
          if (minimal) dim.wake();
          return false;
        }}
        style={{
          flex: 1,
          overflow: 'hidden',
          ...(dragging
            ? {
                borderTopLeftRadius: 28,
                borderTopRightRadius: 28,
                transform: [{ translateY: dragY }],
              }
            : null),
          // Oversized backdrop art must not turn the player into a scrollable
          // viewport when the browser focuses the style switch or lyrics.
          ...(Platform.OS === 'web' ? ({
            overflow: 'clip',
            userSelect: 'none',
          } as object) : null),
        }}
      >
        <LinearGradient
          testID="player-backdrop"
          colors={pane==='styles'?['#111015','#111015']:gradientColors}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={[
            styles.root,
            {
              paddingTop: padT,
              paddingBottom: padB-reachOffset,
              paddingLeft: padL,
              paddingRight: padR,
            },
          ]}
        >
          {cinemaTitle && <View pointerEvents="none" style={[StyleSheet.absoluteFill,{overflow:'hidden',backgroundColor:coverRoom?coverBase[0]:'#09080c'}]}>
            <Animated.View style={{height:'78%',transform:[{scale:intro.interpolate({inputRange:[0,1],outputRange:[1.065,1]})}]}}>
              {sleeve(Math.min(winW,winH*.7))}
            </Animated.View>
            {closeArt&&<CoverEnding value={closing} effect={coverEnd} full={false}/>}
            <LinearGradient style={StyleSheet.absoluteFill} locations={[0,.19,.38,.64,.775,1]}
              colors={coverRoom?[coverBase[0]+'bf',coverBase[0]+'10',coverBase[0]+'05',coverBase[2]+'cc',coverBase[2],coverBase[2]]:
                ['#060509bf','#06050910','#06050905','#070609ea','#070609','#070609']}/>
          </View>}
          {glass && ambientBackdrop && pane==='artwork' && !videoAmbientOn && !showVideo ? (
            <LiquidScene track={currentTrack} level={ambient.level} wide={twoCol}/>
          ) : pane!=='styles' && ambientBackdrop && (!liquid || glass) && (
            <AmbientBackdrop
              colors={ambientColors}
              level={ambient.level}
              energy={energy}
              focus={lyricSurface||pane==='lyrics'?'words':pane==='artwork'?'sleeve':'utility'}
              wide={twoCol&&!reading}
              still={calmScene}
              rest={videoAmbientOn||mvFull}
              drift={backTilt.on ? Math.round(9 * reach) : 0}
            />
          )}
          {look.style==='TYPOGRAPHY' && pane!=='styles' && <LinearGradient pointerEvents="none" style={StyleSheet.absoluteFill}
            colors={['#09070cb3','#100b16a1','#080710ed']}/>}
          {/* the music video's scenes light the player (moves with the picture — also with Reduce
              Motion and while the camera button hides the picture: the video is content, not a
              decorative animation) */}
          {pane!=='styles' && videoAmbientOn && !mvFull && <VideoAmbient live level={prefs.videoAmbientLevel} />}
          {/* minimal: half the specks (quieter, still alive) */}
          <DustField
            on={dustTilt.on && !mvFull && pane!=='styles' && look.style!=='GALLERY' && look.style!=='CINEMATIC'}
            colors={ambientColors.corners}
            energy={energy}
            sparse={minimal||flagship}
          />
          {pane==='pair'&&<LinearGradient pointerEvents="none" style={StyleSheet.absoluteFill}
            colors={['#09090e61','#09090e8b','#09090ed1']}/>}
          {reading && <LinearGradient pointerEvents="none" style={StyleSheet.absoluteFill}
            colors={['#0a091137', '#0a091127', '#09080dc0']} locations={[0, .55, 1]}/>}
          {miu.visible?null:pane==='pair'? (
            <JukeboxPane video={videoReady||videoPending} close={()=>setPane('queue')} back={pairBack}/>
          ) : pane==='styles'? <StyleStudio close={closeStudio} back={studioBack}/> : (
            // One mounted surface in both geometries. An absolutely positioned
            // stage reserves the left column while the normal vertical rail
            // hugs the right. Rotation therefore doesn't recreate an editor,
            // abandon the current find, or reload the video decoder.
            <View testID={wideRoom?'wide-listening-room':undefined}
              accessibilityElementsHidden={mvFull} importantForAccessibility={mvFull?'no-hide-descendants':'auto'}
              {...(Platform.OS==='web'&&mvFull?{inert:true,'aria-hidden':true}:{})}
              style={[styles.playerRail,twoCol&&!reading&&{paddingLeft:leftW+LAND_GAP},wideRoom&&styles.wideRail]}>
              {!reading && !keyboard.editing && topBarEl}
              <View style={twoCol&&!reading?[styles.stageAside,{width:leftW}]:styles.stageRail}>
                {stageEl}
              </View>
              {!reading && (!keyboard.editing||keyboard.transport) &&
                <View style={twoCol?(wideRoom?styles.wideControls:styles.landControls):undefined}>{keyboard.editing?dockRow:controlsEl}</View>}
              {pane==='artwork' && flagship && !twoCol && !landscape && !showVideo && !dial &&
                !transferVisible && keep('queue') && !miu.j && !mvFull && fontScale<=1.15 &&
                winH-padT-padB>=765 && followingRow && repeatMode!=='ONE' && !sleepEndOfTrack &&
                <Tap testID="player-next-preview" accessibilityRole="button" onPress={toggleQueue}
                  accessibilityLabel={[
                    (vi?'Xem hàng chờ. Tiếp theo: ':'View queue. Next: ')+followingRow.title,
                    followingRow.releaseYear,followingRow.album,followingRow.artist
                  ].filter(Boolean).join(' · ')}
                  style={styles.nextRecord}>
                  <ArtworkImage trackId={followingRow.id} recording={followingRow} source={{uri:followingRow.artworkUrl}}
                    accessible={false} fallbackSeed={followingRow.title} style={styles.nextRecordArt}/>
                  <View pointerEvents="none" style={styles.nextRecordCopy}>
                    <Text style={styles.nextRecordLabel}>{vi?'Tiếp theo':'Up next'}</Text>
                    <Text numberOfLines={1} style={styles.nextRecordName}>
                      {followingRow.title}<Text style={styles.nextRecordNote}>
                        {' · '+(followingRow.releaseYear||followingRow.album||followingRow.artist)}
                      </Text>
                    </Text>
                  </View>
                  <Ionicons name={shuffle?'shuffle':'chevron-forward'} size={17} color="#ffffffb8"/>
                </Tap>}
              {!reading && !keyboard.editing && deckEl}
            </View>
          )}
        </LinearGradient>
        <MvFullscreen dismissTray={dismissFullTray} visible={mvFull} motion={!calmScene} coverEnding={fullscreenEnding}
          vocalTailAt={curtainAt} curtainReading={curtainReading} row={rowId} onClose={() => setMvFull(false)}
          passageVisible={!!passageOpen&&!!passage?.fromFull}
          openPassage={(anchor,token)=>{
            if(!mvFull||!isPlayerOpen||!currentTrack||currentTrack.isLive||token!==queuePlaybackToken())return;
            setPassage({anchor,token,lyrics:timedLyrics,offset:lyricsOffsetSec,seek:seekTo,fromFull:true});
          }} />
      </Animated.View>
      {passage && passageOpen && <LyricsFinder title={currentTrack.title} lyrics={timedLyrics} fontFamily={fontFamily} stagePeek={passage.fromFull}
        jump={{anchor:passage.anchor,onSeek:pickPassage,valid:validPassage,beginAlignment:()=>{
          if(!passage.fromFull||!timedLyrics||!validPassage())return false;
          // This editor owns offset changes for the exact open passage only.
          // Its Finder reprojects result timestamps from the live offset.
          alignPassage.current=passage;
          return true;
        }}} onClose={closePassage}/>}
      {miu.visible&&<MiuSetPanel set={miu} motion={listeningMotion}/>}
      <SheetSlot layer="player"
        toastColumn={twoCol&&hasSheet ? {left:winW-padR-rightW,right:padR} : undefined}
        coverStage={pane==='artwork'&&!miu.visible&&!mvFull&&!passageOpen&&!lyricSurface} />
    </Modal>
  );
};

// The speaker and its numeric readout share a fixed slot. Scrubbing never
// moves the slider, nor does a key repeat need to re-render the cover.
function VolumeRail({value,adjust,label,detail,ink,tick}:{
  value:number;adjust:(v:number)=>void;label:string;detail:boolean;ink:string;tick:()=>void;
}) {
  const [reading,setReading]=useState<number>();
  const held=useRef(false);
  const hide=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const release=()=>{
    held.current=false;
    clearTimeout(hide.current);
    hide.current=setTimeout(()=>setReading(undefined),850);
  };
  useEffect(()=>()=>clearTimeout(hide.current),[]);
  const low=<Ionicons name={value<=0?'volume-mute':'volume-low'} size={detail?18:16} color={ink}/>;
  return <>
    {detail?<View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={styles.volumeReading}>
      {reading===undefined?low:<Text testID="volume-reading" numberOfLines={1} maxFontSizeMultiplier={1.2}
        style={styles.volumePercent}>{reading}%</Text>}
    </View>:low}
    <ScrubBar value={value} onChange={n=>{
        if (detail) {
          setReading(Math.round(n*100));
          if (!held.current) release();
        }
        adjust(n);
      }}
      onScrubStart={detail?()=>{clearTimeout(hide.current);held.current=true;}:undefined}
      onScrubEnd={detail?release:undefined}
      color={detail?'#ffffffac':'#ffffffdb'} trackColor={detail?'#ffffff32':'#ffffff2e'}
      thickness={detail?3:4} haptic={tick} accessibilityLabel={label}
      style={{flex:1,marginVertical:detail?0:-12}}/>
    <Ionicons name="volume-high" size={detail?18:16} color={ink}/>
  </>;
}

const SleepTap = React.forwardRef<View, React.ComponentProps<typeof Tap>>((props,ref)=>{
  const remaining=useSleepRemaining();
  return <Tap {...props} ref={ref} accessibilityValue={remaining===null?undefined:{text:formatSleepLeft(remaining)}}/>;
});
SleepTap.displayName='SleepTap';

/** Live sleep countdown — the only thing that re-renders every second while a timer runs */
const SleepCountdown: React.FC<{ big?: boolean }> = ({ big }) => {
  const left = useSleepRemaining();
  if (left === null) return null;
  return <Text testID={big?'sleep-left':undefined} style={big ? styles.sleepBig : undefined}>{formatSleepLeft(left)}</Text>;
};

/**
 * Seek bar + timestamps. The only part of the player that follows the playback clock, so the
 * position ticking 4×/s re-renders this strip instead of the whole player (cover, glow, SVG).
 */
type PlayerPassage={anchor:number;token:number;lyrics?:LyricsData;offset:number;seek:(sec:number)=>void;fromFull?:true};
const SeekSection: React.FC<{
  jump:boolean; openPassage:(value:PlayerPassage)=>void;
  liquid: boolean;
  children:React.ReactNode; floatingTitle:boolean;
  title:string; fontFamily?:string; active:boolean;
  lyrics?:LyricsData; preview:SeekPreview; offset:number;
  token:number; currentToken:()=>number;
  /** minimal look: a hairline bar (it still thickens under the finger), no thumb */
  minimal?: boolean;
  albumView?:boolean; oneRowSeek?:boolean;
  live: boolean; dial:boolean; meter:boolean; high:string;
  spectrum?: 'off' | 'soft' | 'bars';
  genre?: string;
  durationSec: number;
  color: string;
  vi: boolean;
  showRemaining: boolean;
  onToggleRemaining: () => void;
  seekTo: (sec: number) => void;
  onHaptic: () => void;
}> = React.memo(
  ({
    children,floatingTitle,lyrics,offset,liquid,fontFamily,active,preview,token,currentToken,jump,openPassage,
    minimal,albumView,oneRowSeek,
    live,dial,meter,high,spectrum,
    genre,
    durationSec,
    color,
    vi,
    showRemaining,
    onToggleRemaining,
    seekTo,
    onHaptic,
  }) => {
    const inlineRail=oneRowSeek&&!floatingTitle;
    const timeStyle=[styles.timestampText,liquid&&styles.liquidText,albumView&&styles.albumTime];
    const at=albumView?(sec:number)=>railTime(sec,false,inlineRail&&durationSec>=600):formatTimeSec;
    const visible=useOnScreen();
    // Keep the passage picker on the instant the listener opened it. Audio
    // can continue playing; the list need not rerender on every clock tick.
    const positionSec=usePositionSecWhile(visible&&!jump);
    // while dragging, the timestamps preview the target and the seek happens on release
    const [seekPreview, setSeekPreview] = useState<number | null>(null);
    const [fine, setFine] = useState<boolean>();
    const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(settle.current), []);
    const progress =
      seekPreview != null && durationSec > 0
        ? Math.min(1, Math.max(0, seekPreview / durationSec))
        : durationSec > 0
          ? Math.min(1, Math.max(0, positionSec / durationSec))
          : 0;
    const shownPos = seekPreview ?? positionSec;
    const heldToken=useRef<number | undefined>(undefined);
    const seekable=active&&!live&&Number.isFinite(durationSec)&&durationSec>0;
    const precision = albumView && preview!=='off' && seekable && visible && !jump
      ? {duration:durationSec,setFine,hint:vi?'Kéo lên hoặc xuống để tua mịn':'Drag up or down for fine seeking'}
      : undefined;
    const clockButton=useRef<View>(null);
    const hadJump=useRef(jump);
    useEffect(()=>{
      const restore=hadJump.current&&!jump&&seekable;
      hadJump.current=jump;
      if(restore&&Platform.OS==='web'&&document.activeElement===document.body){
        const frame=requestAnimationFrame(()=>{
          if(document.activeElement===document.body)clockButton.current?.focus();
        });
        return ()=>cancelAnimationFrame(frame);
      }
    },[jump,seekable]);
    useEffect(()=>{
      clearTimeout(settle.current);
      setSeekPreview(null);
      setFine(undefined);
    },[token]);
    const {fontScale}=useWindowDimensions();
    const mapped=albumView&&preview==='lyrics'&&lyrics&&seekable?lyrics.lines:undefined;
    const inlineCue=!!mapped&&!inlineRail&&durationSec<3600&&fontScale<=1.25;
    const line=preview==='lyrics'&&lyrics&&(seekPreview!=null||inlineCue)
      ?lyricAt(lyrics.lines,shownPos,offset)?.text:undefined;
    const caption=seekPreview!=null?line:undefined;
    const lens=seekable&&preview!=='off'&&seekPreview!=null;
    const clockStyle=albumView||inlineRail?[styles.albumClock,albumView&&!inlineRail&&styles.raisedClock]:styles.clockTarget;
    const elapsed=!live && (
      <Tap ref={clockButton} testID="passage-open" accessibilityRole="button" disabled={!seekable} style={[clockStyle,inlineCue&&{flex:1,minWidth:0}]}
        accessibilityHint={inlineCue?line:undefined}
        accessibilityLabel={(vi?'Tìm đoạn nhạc, đã phát ':'Find a passage, elapsed ')+at(shownPos)}
        onPress={()=>{
          if(!seekable||token!==currentToken())return;
          onHaptic();
          openPassage({anchor:shownPos,token,lyrics,offset,seek:seekTo});
        }}>
        <Text style={[timeStyle, seekPreview != null && { color: '#FFFFFF' }]}>
          {at(shownPos)}
        </Text>
        {inlineCue?<View style={styles.cueRow}>
          <Ionicons name="search-outline" size={14} color="#ffffffbb"/>
          <Text testID="player-current-lyric" numberOfLines={1} style={[styles.passageHint,line&&{
            fontFamily:DISPLAY_SERIF,fontSize:16,fontStyle:'italic',color:'#fff5eb'}]}>
            {line||(vi?'Tìm đoạn':'Find a passage')}
          </Text>
        </View>:seekable&&<Ionicons name="search-outline"  size={albumView?15:12} color="#ffffffbf"
          style={albumView&&!inlineRail?{marginLeft:8}:undefined}/>}

        {!inlineCue&&albumView&&!inlineRail&&durationSec<3600&&seekable&&
          <Text numberOfLines={1} style={styles.passageHint}>{vi?'Tìm đoạn':'Find'}</Text>}
      </Tap>
    );
    const total=!live && (
      <Tap onPress={onToggleRemaining} accessibilityRole="button" style={[clockStyle,{justifyContent:'flex-end'}]}
        accessibilityValue={{text:at(showRemaining?Math.max(0,durationSec-shownPos):durationSec)}}
        accessibilityLabel={showRemaining?(vi?'Hiện tổng thời lượng':'Show total duration'):(vi?'Hiện thời gian còn lại':'Show time remaining')}>
        <Text style={timeStyle}>
          {showRemaining
            ? `\u2212${at(Math.max(0, durationSec - shownPos))}`
            : at(durationSec)}
        </Text>
      </Tap>
    );
    // Occupy the title's existing footprint only until release. Its invisible
    // original keeps the rail stationary even if a lyric wraps. Cinema prints
    // its title into the artwork instead, so use the space between clocks.
    return <>
      {floatingTitle?children:<View>
        <View style={lens&&styles.hiddenTitle} pointerEvents={lens?'none':'auto'}
          accessibilityElementsHidden={lens} importantForAccessibility={lens?'no-hide-descendants':'auto'}
          {...(Platform.OS==='web'&&lens?{inert:true,'aria-hidden':true}:{})}>{children}</View>
        {lens&&<View testID="seek-lens" pointerEvents="none" style={[styles.seekLens,albumView&&styles.albumLens]}>
          {precision && fine!=null ?
            <View style={styles.railReadout}>
              <Text testID="seek-digits" numberOfLines={1} style={styles.fineDigits}
                maxFontSizeMultiplier={1.2}>{railTime(shownPos,fine)}</Text>
              <Text testID="seek-precision" numberOfLines={1} maxFontSizeMultiplier={1.18}
                style={[styles.fineHint,fine&&styles.fineOn]}>
                {fine ? (vi?'Tua mịn':'Fine seek') : (vi?'↓ Tua mịn':'↓ Fine seek')}
              </Text>
            </View>
            : <Text style={styles.lensTime} maxFontSizeMultiplier={1.4}>{at(shownPos)}</Text>}
          {caption?<><View style={styles.lensRule}/>
            <Text style={[styles.lensWords,{fontFamily}]} numberOfLines={2} maxFontSizeMultiplier={1.35}>{caption}</Text>
          </>:<Text style={styles.lensTotal} maxFontSizeMultiplier={1.4}>/ {at(durationSec)}</Text>}
        </View>}
      </View>}
      {live ? (
      <View style={styles.seekSection}>
        {!dial&&<View testID="radio-meter" accessibilityElementsHidden style={{height:24,justifyContent:'center'}}>
          {meter?<SpectrumBars bars={30} isPlaying height={18} color={high} colorHigh="#fff0d0" radio/>:
            <View style={{height:2,borderRadius:1,backgroundColor:'#ffffff35'}}/>}
        </View>}
        <View style={[styles.timestampRow,{alignItems:'center',gap:10,marginTop:5}]}>
          <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
            <View style={{backgroundColor:'#ff767e',width:7,height:7,borderRadius:4}}/>
            <Text style={[styles.timestampText,{color:'#ffbdbc',fontWeight:'700',letterSpacing:.7}]}>
              {vi?'TRỰC TIẾP':'LIVE'}
            </Text>
            <Text style={timeStyle}>{formatTimeSec(positionSec)}</Text>
          </View>
          <Text numberOfLines={1} style={[timeStyle,{flexShrink:1}]}>{genre || 'Radio'}</Text>
        </View>
      </View>
    ) : (
      <View style={[albumView||inlineRail?styles.albumSeek:styles.seekSection,inlineRail&&styles.inlineSeek]}>
        {inlineRail&&elapsed}
        <View style={inlineRail?{flex:1,minWidth:44}:undefined}>
        {visible&&seekable&&!jump&&spectrum&&spectrum!=='off'&&<View
          testID="seek-spectrum" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          pointerEvents="none" style={[StyleSheet.absoluteFill,{justifyContent:'center',opacity:spectrum==='soft'?.40:.78}]}>
          <SpectrumBars bars={spectrum==='soft'?18:28} quietLine isPlaying
            height={spectrum==='soft'?12:21} color={high}/>
        </View>}
        <ScrubBar
          value={progress}
          thumb={!minimal}
          thickness={minimal ? 4 : 5}
          color={color}
          trackColor={albumView?'#ffffff4a':'rgba(255,255,255,0.22)'}
          disabled={!seekable||!visible||jump}
          lineMap={mapped?{lines:mapped,offset,duration:durationSec}:undefined}
          gestureOwner={token+':'+durationSec}
          precision={precision}
          onScrubStart={()=>{heldToken.current=token;if(precision)setFine(false);}}
          onScrubEnd={()=>{heldToken.current=undefined;setFine(undefined);}}
          onScrubCancel={()=>setSeekPreview(null)}
          onChange={(r) => {
            clearTimeout(settle.current);
            setSeekPreview(r * durationSec);
          }}
          onCommit={(r) => {
            if(!seekable||currentToken()!==(heldToken.current??token)){setSeekPreview(null);return;}
            seekTo(r * durationSec);
            // keep the preview a beat so the bar doesn't flash back before the seek lands
            settle.current = setTimeout(() => setSeekPreview(null), 250);
          }}
          haptic={onHaptic}
          step={durationSec > 0 ? Math.min(1, 10 / durationSec) : 0.05}
          accessibilityLabel={vi ? 'Tiến độ bài hát' : 'Song position'}
          accessibilityValueText={`${at(shownPos)} / ${at(durationSec)}`}
          style={inlineRail || albumView ? undefined : {marginTop:-10,marginBottom:-4}}
        />
        </View>

        {inlineRail ? total : <View style={[styles.timestampRow,albumView?styles.albumClocks:styles.clockTargets]}>
          {elapsed}
          {lens&&floatingTitle&&<Text testID="seek-lens" numberOfLines={1}
            style={styles.cinemaLens}>{caption||at(shownPos)}</Text>}
          {total}
        </View>}
      </View>
    )}</>;
  }
);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 20,
    justifyContent: 'space-between',
  },
  topBar: {
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  topIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railBtn: { width: 44, height: 44, borderRadius: 22, alignItems:'center', justifyContent:'center' },
  centerSource: { marginLeft:46 },
  sourceOnly: { width:44,height:44,paddingHorizontal:0,marginHorizontal:0,justifyContent:'center' },
  flagshipQuality: { minHeight:44, minWidth:44, paddingVertical:3,paddingHorizontal:4,
    marginHorizontal:2,backgroundColor:'transparent' },
  flagshipQualityText: { fontSize:13, fontWeight:'600',color:'#ffffffd4' },
  flagshipTitle: { fontSize:27,fontWeight:'700',letterSpacing:-.65 },
  nextRecord:{minHeight:44,marginTop:4,flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:3,
    borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'#ffffff2d'},
  nextRecordArt:{width:29,height:29,borderRadius:5},
  nextRecordCopy:{flex:1,minWidth:0,gap:1},
  nextRecordLabel:{fontSize:10.5,fontWeight:'700',letterSpacing:.55,color:'#ffffffc2'},
  nextRecordName:{fontSize:13,fontWeight:'700',color:'#fffffff2'},
  nextRecordNote:{fontWeight:'500',color:'#ffffffbc'},

  flagshipArtist: { fontSize:14,letterSpacing:.1,color:'#ffffffbd' },
  albumTitle: { fontSize:28, letterSpacing:-.72 },
  albumArtist: { fontSize:16 },
  pocketTitle: { fontSize:24, letterSpacing:-.60 },
  pocketArtist: { fontSize:12.5, letterSpacing:-.25, color:'#ffffffcc' },
  flagshipLike: { backgroundColor:'transparent' },
  flagshipPlay: { shadowOpacity:.16,shadowRadius:11,borderWidth:StyleSheet.hairlineWidth,borderColor:'#ffffff38' },
  flagshipDeck: {
    borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'#ffffff27',borderRadius:0,
    paddingTop:4,paddingBottom:4,
  },
  styleChipBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityBadgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    maxWidth: 210,
    flexShrink: 1,
    marginHorizontal: 8,
  },
  qualityBadgeLabel: {
    flexShrink: 1,
    color: 'rgba(255,255,255,0.86)',
    letterSpacing: 0.1,
    fontSize: 11,
    fontWeight: '700',
  },
  paneDock:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:'#ffffff24',paddingTop:5},
  paneTransport:{flexDirection:'row',alignItems:'center',minHeight:50},
  paneIdentity:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:8,minHeight:44,marginRight:5},
  paneArt:{width:40,height:40,borderRadius:8},
  paneMore:{flexDirection:'row',alignItems:'center',minHeight:44,marginBottom:2},
  readerWrap: { width: '100%', alignSelf: 'center', maxWidth: 720, paddingTop: 8 },
  readerLocator: { ...StyleSheet.absoluteFillObject, backgroundColor:'#0709119c', alignItems:'center',
    justifyContent:'center', borderRadius:9 },
  readerDock: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  readerMeta: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 44, marginRight: 6 },
  readerCover: { width: 42, height: 42, borderRadius: 9 },
  readerTitle: { fontSize: 16, fontWeight: '700', color: '#fff' },
  readerArtist: { fontSize: 13, color: '#ffffffc9', marginTop: 3 },
  stageArea: {
    flex: 1,
    justifyContent: 'center',
    marginVertical: 6,
  },
  playerRail: { flex: 1, minHeight: 0, justifyContent: 'space-between' },
  wideRail:{justifyContent:'center',gap:16,paddingTop:54},
  wideControls:{flexGrow:0,flexShrink:0},
  wideTop:{position:'absolute',top:0,right:0},
  stageRail: { flex: 1, minHeight: 0, minWidth: 0 },
  stageAside: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  cinemaLandscape: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  cinemaSleeve: { alignSelf: 'center', overflow: 'hidden', borderRadius: 12 },
  landControls: { flex: 1, justifyContent: 'center' },
  mvLyrics: { marginTop: 10 },
  flagshipCoverCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverShadowWrap: {
    width: 300,
    height: 300,
    borderRadius: 26,
    overflow: 'hidden',
    backgroundColor: '#191922',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  posterCoverWrap: {
    width: 270,
    height: 270,
    borderRadius: 30,
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  // the card's edge line over the video (a hairline, so the rim is clean on every scale)
  videoEdge: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  videoInCard: {
    width: '100%',
    height: '100%',
    borderRadius: 0,
  },
  posterVisualizer: {
    marginTop: 10,
    paddingHorizontal: 8,
    paddingTop: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  visBar: {
    width: 6,
    borderRadius: 3,
  },
  centerStage: { flex: 1, minHeight: 0, justifyContent: 'center' },
  // Keep the intrinsic height on Yoga. Using flex:1 with flexGrow:0
  // collapses a timer that otherwise fits; only the body should shrink.
  sheetCard: {
    width: '100%', alignSelf: 'center', maxWidth: 440, maxHeight: '100%',
    flexShrink: 1, minHeight: 0, borderRadius: 24, overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row', alignItems: 'center', paddingLeft: 17, paddingRight: 6,
    paddingVertical: 5, gap: 8,
  },
  sheetDone: { minWidth: 44, minHeight: 44, paddingHorizontal: 6, justifyContent: 'center', alignItems: 'center' },
  sheetTitle: { flex: 1, color: '#fff', fontSize: 17, fontWeight: '700' },
  sheetBody: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  sheetInset: { paddingHorizontal: 12, paddingTop: 3, paddingBottom: 12 },
  subHelper: { color: HOLYSIC_COLORS.textSecondary, fontSize: 14, lineHeight: 20 },
  toolIndex:{paddingHorizontal:3,paddingBottom:2},
  toolSection:{marginBottom:3,borderTopColor:'#FFFFFF28',borderTopWidth:StyleSheet.hairlineWidth},
  toolHeading:{fontSize:11,fontWeight:'700',letterSpacing:.4,color:'#FFFFFFCA',paddingTop:6,paddingHorizontal:3},
  toolGrid:{flexDirection:'row',flexWrap:'wrap',columnGap:8},
  toolOption:{
    flexBasis:'47%',flexGrow:1,minWidth:0,minHeight:44,gap:7,flexDirection:'row',
    paddingVertical:5,paddingHorizontal:3,alignItems:'center',
  },
  toolWide:{flexBasis:'100%'},
  toolLabel:{flex:1,minWidth:0,color:'#FFFFFF',fontSize:14,fontWeight:'600'},
  sleepStatus: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
    justifyContent: 'space-between', gap: 4, marginBottom: 10,
  },
  sleepBig: {
    color: '#FFFFFF', fontSize: 28, fontWeight: '700',
    fontVariant: ['tabular-nums'], letterSpacing: -0.5,
  },
  sleepExtend: {
    minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent:'center',
    gap: 2, paddingHorizontal: 7, borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  sleepGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  sleepOption: {
    flexBasis: '29%', flexGrow: 1, minHeight: 44, alignItems: 'center',
    justifyContent: 'center', paddingVertical: 6, paddingHorizontal: 3,
    borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.08)',
  },
  sleepOptionText: { color: '#FFFFFF', fontWeight: '600', fontSize: 14, textAlign: 'center', flexShrink: 1 },
  sleepRow: {
    flexDirection: 'row', minHeight: 44, alignItems: 'center', gap: 9,
    paddingVertical: 5, paddingHorizontal: 6,
  },
  sleepRowText: { flex: 1, color: '#fff', fontWeight: '600', fontSize: 15 },
  sleepRowLine: { borderTopColor:'#ffffff26', borderTopWidth:StyleSheet.hairlineWidth },
  turnOffSleepBtn: {
    minHeight: 44, minWidth: 44, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 22,
    backgroundColor: 'rgba(248,113,113,0.13)', alignItems: 'center', justifyContent: 'center',
  },
  diagActions: { flexDirection: 'row', flexWrap:'wrap', gap: 8, marginTop: 10 },
  diagBtn: {
    minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14,
    paddingVertical: 6, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.10)',
  },
  diagBtnText: { color: '#FFF', fontWeight: '600', fontSize: 14 },
  diagRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  diagTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  diagDetail: {
    color: HOLYSIC_COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  styleSelectCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    marginBottom: 9,
  },
  styleCardTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  styleCardDesc: {
    color: HOLYSIC_COLORS.textSecondary,
    fontSize: 12,
    marginTop: 3,
    lineHeight: 17,
  },
  styleCardBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  controlsBlock: {
    marginTop: 4,
  },
  shortControls:{marginTop:1},
  albumCaption:{marginBottom:4},
  shortTransport:{marginTop:4,marginBottom:2},
  shortVolume:{marginTop:0,marginBottom:0},
  songInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  // display type like the system's: tighter tracking as it grows
  trackTitle: {
    color: '#FFFFFF',
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  trackTitleMin: { fontSize: 27, letterSpacing: -0.6 },
  trackArtistMin: { color: 'rgba(255,255,255,0.56)', fontSize: 17 },
  quietBtn: { backgroundColor: 'transparent' },
  statusRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: -6,
    marginBottom: 14,
    overflow: 'hidden',
  },
  statusChip: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  statusText: {
    flexShrink: 1,
    color: 'rgba(255,255,255,0.82)',
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  transportMin: { justifyContent: 'center', gap: 34 },
  deckMin: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 56,
    marginTop: 4,
  },
  deckCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 30,
  },
  deckIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deckIconOn: { backgroundColor: 'rgba(255,255,255,0.1)' },
  deckIconBadge: {
    position: 'absolute',
    bottom: -4,
    fontSize: 9.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  songInfoTight: { marginBottom: 8 },
  trackTitleTight: { fontSize: 19 },
  wideTitle: { fontSize: 22 },
  shallowArtist: { color: '#ffffffb0', fontWeight: '500' },
  transportTight: { marginVertical: 2 },
  bigPlayTight: { width: 60, height: 60, borderRadius: 30 },
  trackArtist: {
    color: 'rgba(255,255,255,0.64)',
    fontSize: 16,
    fontWeight: '500',
    letterSpacing: -0.1,
    marginTop: 3,
  },
  likeCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seekSection: {
    marginBottom: 12,
  },
  hiddenTitle:{opacity:0},
  seekLens: {
    ...StyleSheet.absoluteFillObject,flexDirection:'row',alignItems:'center',gap:13,paddingBottom:11,
  },
  albumLens:{paddingBottom:4},
  railReadout:{flexShrink:0,justifyContent:'center'},
  fineDigits:{fontSize:21,fontWeight:'700',letterSpacing:-.5,color:'#fff',fontVariant:['tabular-nums']},
  fineHint:{fontSize:11.5,color:'#ffffffbe',fontWeight:'500'},
  fineOn:{color:'#fff',fontWeight:'700'},
  lensTime:{fontSize:23,color:'#fff',fontWeight:'700',fontVariant:['tabular-nums'],letterSpacing:-.6},
  lensTotal:{fontSize:18,color:'#ffffffbb',fontWeight:'500',fontVariant:['tabular-nums']},
  lensRule:{height:29,width:1,backgroundColor:'#ffffff55'},
  lensWords:{fontSize:18,lineHeight:22,color:'#fff',fontWeight:'600',letterSpacing:-.2,flex:1},
  cinemaLens:{flex:1,fontSize:13,color:'#fff',fontWeight:'600',textAlign:'center',paddingBottom:10},
  albumSeek:{marginBottom:0},
  inlineSeek:{flexDirection:'row',alignItems:'center',gap:10},
  albumClock:{flexDirection:'row',alignItems:'center',minHeight:44,minWidth:44,gap:4},
  albumClocks:{marginTop:0},
  raisedClock:{paddingBottom:14},
  albumTime:{fontSize:13,color:'#ffffffd4'},
  cueRow:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,paddingHorizontal:7},
  passageHint:{fontSize:13,color:'#ffffffc4',fontWeight:'500',flexShrink:1},
  clockTargets:{marginTop:0,marginBottom:-8,alignItems:'stretch'},
  clockTarget:{flexDirection:'row',alignItems:'center',minWidth:54,minHeight:44,paddingBottom:4,gap:4},
  seekTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.22)',
    marginVertical: 7,
  },
  seekFill: {
    height: '100%',
    borderRadius: 3,
  },
  timestampRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  liquidText: {color:'#fffffff0'},
  timestampText: {
    color: 'rgba(255,255,255,0.76)',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    marginVertical: 8,
  },
  sideCtrl: {
    width: 44, height: 44, alignItems: 'center', justifyContent: 'center',
    position: 'relative',
  },
  activeDot: { position:'absolute', bottom:3, width:4, height:4, borderRadius:2 },
  repeatOneDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    fontSize: 9,
    fontWeight: '900',
  },
  skipBtn: {
    padding: 10,
  },
  bigPlayBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    // a soft glow in the button's own colour (shadowColor is set inline)
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  bigPlayMin: { width: 72, height: 72, borderRadius: 36 },
  playSheenClip: { ...StyleSheet.absoluteFillObject, borderRadius: 99, overflow: 'hidden' },
  grabberWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grabber: { width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.32)' },
  volumeReading:{width:39,height:44,alignItems:'center',justifyContent:'center'},
  volumePercent:{color:'#fff',fontSize:12,fontWeight:'600',fontVariant:['tabular-nums']},
  railVolume:{minHeight:44,paddingHorizontal:0,gap:7,marginTop:0,marginBottom:4},
  volumeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    marginBottom: 10,
    paddingHorizontal: 6,
  },
  bpBox: {
    padding: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.06)',
    marginBottom: 12,
  },
  bpBoxTitle: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800', marginBottom: 10 },
  bpVolText: {
    flex: 1,
    color: 'rgba(255,255,255,0.62)',
    fontSize: 12.5,
    fontWeight: '600',
  },
  airplayBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: -6,
    marginBottom: 6,
  },
  routeText: {
    fontSize: 11.5,
    fontWeight: '700',
    maxWidth: 260,
  },
  // one glass toolbar, the four doors inside it (active one: a tinted lozenge)
  bottomDeck: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    padding: 4,
    marginTop: 4,
    borderRadius: 20,
  },
  deckPill: {
    minHeight:44,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    borderRadius: 16,
  },
  shortDeck: { paddingTop: 1, paddingBottom: 1, marginTop: 0 },
  deckPillShort: { minHeight:44, paddingVertical: 2 },
  deckPillCompact: {
    flexDirection: 'column',
    paddingHorizontal: 4,
    gap: 3,
    paddingVertical: 6,
    minHeight: 48,
  },
  deckLabel: {
    color: '#FFFFFF',
    textAlign:'center',
    fontSize: 11.5,
    fontWeight: '700',
  },
  deckLabelTiny: {
    fontSize: 10,
    letterSpacing: -0.2,
  },
});
