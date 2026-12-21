import type {HolySicPreferences} from '../../constants/preferences';
// The music video, full screen.
//
// A layer inside the player (same modal), so it turns with the player and closes back into it.
//   • the picture: whole ('contain') or filling the screen ('cover') — the choice is remembered
//   • tap: show / hide the controls (they hide by themselves after a few seconds of playing)
//   • double-tap the left / right side: −10 s / +10 s
//   • swipe down or the chevron: back to the player
//   • a wide video turns the screen to landscape (the lock button keeps it upright instead);
//     on iPhone the status bar steps aside in landscape by itself
//   • lyrics as subtitles in the chosen lyrics effect (switch in the top bar)
//   • the screen stays on while it is up
// Song changes keep the layer: the next song's video loads into it; a song without one shows
// its cover with the lyrics, so it works as a full-screen "now playing" too.

import {resolveVideoFit,flipVideoFit} from '../../services/video/mvFit';
import {matchTitle} from '../../services/video/mvDiscovery';
import {MvCache,useMvCache} from '../../services/video/mvCache';
import { Ionicons } from '@expo/vector-icons';
import {useOwnedScreenWake} from '../../services/ui/useOwnedScreenWake';
import { LinearGradient } from 'expo-linear-gradient';
import { VideoView } from './MvPicture';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  PanResponder,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import { ScreenCover, useAppActive } from '../../services/appActivity';
import { usePositionSecWhile } from '../../services/audio/playbackClock';
import { Orientation } from '../../services/ui/orientation';
import { useVideoState, VideoLive, VideoStore } from '../../services/video/videoStore';
import { useAmbientColors } from '../ambient/AmbientLight';
import { lyricType } from '../../services/lyrics/lyricStyle';
import { useCoverDepth } from './useCoverDepth';
import { FullscreenCover, CoverEffects, type CoverKind, type CoverEvidence } from './FullscreenCover';
import { useArtworkUri } from '../ArtworkImage';
import { coverEffect, coverStage } from './coverStage';
import { fullscreenSide, fullscreenTap, FULLSCREEN_TAP_WINDOW, type FullscreenTap } from '../../services/video/fullscreenTap';
import { railTime } from '../player/precisionRail';
import { useClosing } from '../player/Ending';
import { LyricCurtainStage, type CurtainReading } from '../player/LyricCurtain';
import type { EndSurface } from '../../services/playback/ending';
import { LyricsStrip } from '../player/LyricsView';
import { ScrubBar } from '../player/ScrubBar';
import { MorphIcon } from '../ui/MorphIcon';
import { Tap } from '../ui/Tap';
import { openMvOptions,useMvOptionsTarget } from './MvOptionsSheet';

const HIDE_AFTER_MS = 3500;


type Lock = 'landscape' | 'portrait' | 'auto';

type BodyProps = {
  motion: boolean; coverEnding: EndSurface; vocalTailAt?:number|null; curtainReading?:CurtainReading;
  row?: string; onClose: () => void; dismissTray: React.RefObject<(() => void) | null>;
  passageVisible: boolean; openPassage:(anchor:number,turn:number)=>void;
};
export const MvFullscreen: React.FC<BodyProps & { visible: boolean }> = ({visible, ...props}) =>
  visible ? <Body {...props}/> : null;

const Body: React.FC<BodyProps> = ({ motion, coverEnding, vocalTailAt, curtainReading, row, onClose, dismissTray, passageVisible, openPassage }) => {
  const {
    currentTrack,
    isPlaying,
    isBuffering, ambient, perfSaver,
    togglePlay,
    playNext,
    playPrevious,
    seekTo,
    seekBy,
    queuePlaybackToken,
    durationSec,
    prefs,
    updatePrefs,
    darkPalette: palette,
    haptic,
  } = useHolySic();
  const colors = useAmbientColors();
  const vi = prefs.language === 'vi';
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  const landscape = winW > winH;
  const st = useVideoState();
  const turn = queuePlaybackToken();
  const ready =
    st.status === 'ready' &&
    !!VideoStore.player &&
    (!currentTrack || st.trackId === currentTrack.id);
  // the store still describes the previous song (the host hasn't started on this one yet):
  // that is "looking", never "no video"
  const stale = !!currentTrack && st.trackId !== currentTrack.id && st.status !== 'off';
  const loading = stale || st.status === 'searching' || st.status === 'loading';
  const autoPlay = prefs.videoAutoPlay !== false;
  const mvOn = prefs.musicVideo !== false;

  type CoverPatch=Partial<Pick<HolySicPreferences,'fullCoverEffect'|'fullCoverDepth'>>;
  const [coverDraft,setCoverDraft]=useState<{owner:number;patch:CoverPatch}>();
  const localCover=coverDraft?.owner===turn&&!ready&&currentTrack?coverDraft.patch:undefined;
  const choosing=!!localCover;
  const previewEffect=localCover?.fullCoverEffect??prefs.fullCoverEffect;
  const previewDepth=localCover?.fullCoverDepth??prefs.fullCoverDepth;
  const coverDirty=previewEffect!==prefs.fullCoverEffect||previewDepth!==prefs.fullCoverDepth;
  const cancelEffects=useCallback(()=>setCoverDraft(undefined),[]);
  const previewCover=(patch:CoverPatch)=>{
    if(!choosing||queuePlaybackToken()!==turn)return;
    haptic('selection');
    setCoverDraft(previous=>previous?.owner===turn?{owner:turn,patch:{...previous.patch,...patch}}:previous);
  };
  const saveEffects=()=>{
    if(choosing&&queuePlaybackToken()===turn){
      const patch:CoverPatch={};
      if(previewEffect!==prefs.fullCoverEffect)patch.fullCoverEffect=previewEffect;
      if(previewDepth!==prefs.fullCoverDepth)patch.fullCoverDepth=previewDepth;
      if(Object.keys(patch).length)updatePrefs(patch);
    }
    cancelEffects();
  };
  const effectsButton = useRef<View>(null), clockButton=useRef<View>(null);
  const mvOptionsButton=useRef<View>(null),mvChoicesButton=useRef<View>(null);
  const mvOptionsTarget=useMvOptionsTarget();
  const exitButton = useRef<View>(null);
  const tray = useRef<View>(null);
  const focusEffectsDone = useCallback(() => {
    const host = tray.current as unknown as HTMLElement | null;
    host?.querySelector<HTMLElement>('[data-testid="full-effects-done"]')?.focus({preventScroll:true});
  }, []);
  // A sheet in the same Modal: Back peels just this layer. On web, putting
  // the covered controls out of the tab order also needs a place to land.
  useLayoutEffect(() => {
    if(choosing)dismissTray.current=cancelEffects;
    if (Platform.OS === 'web') {
      if (choosing) {
        focusEffectsDone();
      } else {
        (dismissTray.current ? effectsButton.current ?? exitButton.current : exitButton.current)?.focus();
        dismissTray.current = null;
      }
    } else if (!choosing) dismissTray.current = null;
  },[choosing,dismissTray,focusEffectsDone,cancelEffects]);
  useLayoutEffect(() => () => { dismissTray.current = null; }, [dismissTray]);
  const mode=coverEffect(previewEffect,ambient.level);
  const coverUri = useArtworkUri(currentTrack?.artworkUrl,currentTrack?.id,currentTrack??undefined);
  const [coverEvidence,noteCoverEvidence]=useState<{trackId?:string;uri:string;status:CoverEvidence}>();
  const reportCoverEvidence=useCallback((status:CoverEvidence)=>{
    const id=currentTrack?.id;
    noteCoverEvidence(last=>last?.trackId===id&&last?.uri===coverUri&&last.status===status
      ? last : {trackId:id,uri:coverUri,status});
  },[currentTrack?.id,coverUri]);
  const coverKind:CoverKind=!coverUri?'missing':coverUri.startsWith('data:image/svg')?'vector':
    coverEvidence?.uri===coverUri&&coverEvidence?.trackId===currentTrack?.id?coverEvidence.status:'loading';
  const active = useAppActive();
  const ending = active && !ready && !loading && !choosing && isPlaying && !isBuffering &&
    !perfSaver.active ? coverEnding : 'off';
  const closing = useClosing(ending !== 'off', isPlaying, durationSec, row);
  const depthAccent = useCoverDepth(ready ? undefined : currentTrack?.id,
    ready?undefined:currentTrack?.artworkUrl,previewDepth===true,
    loading || ambient.lowPower || perfSaver.active || isBuffering,ready?undefined:currentTrack??undefined);
  useEffect(()=>{
    if(coverDraft&&!choosing)cancelEffects();
  },[coverDraft,choosing,cancelEffects]);

  // ── auto-play off, but a video was being watched here: the next song's video is wanted too
  // (the full screen is a video screen — it must not fall back to "no video" on a song change) ──
  const watching = useRef(false);
  if (ready) watching.current = true;
  const trackIdNow = currentTrack?.id;
  const firstTrack = useRef({ id: trackIdNow, owner: turn });
  useEffect(() => {
    if (!trackIdNow || (trackIdNow === firstTrack.current.id && turn === firstTrack.current.owner)) return;
    firstTrack.current = { id: trackIdNow, owner: turn };
    // Fullscreen viewing explicitly continues while this screen is mounted.
    if (!autoPlay && watching.current && queuePlaybackToken() === turn)
      VideoStore.request(trackIdNow, turn);
  }, [trackIdNow, turn, autoPlay, queuePlaybackToken]);

  useMvCache();
  const savedAlternates=st.status==='offline'&&!stale&&!!currentTrack&&MvCache.savedChoices(currentTrack.id).length>0;
  // what to say while there is no picture (and the button that goes with it)
  const note: {
    text: string;
    action?: { label: string; go: () => void };
    more?: { label: string; go: () => void };
  } = loading
    ? {
        text:
          st.status === 'loading' && !stale
            ? vi
              ? 'Đang tải MV…'
              : 'Loading the video…'
            : vi
              ? 'Đang tìm MV…'
              : 'Finding the video…',
      }
    : st.status === 'idle'
      ? {
          text: vi ? 'Tự phát MV đang tắt' : 'Video autoplay is off',
          action: {
            label: vi ? 'Phát MV bài này' : 'Play this video',
            go: () => currentTrack && queuePlaybackToken() === turn && VideoStore.request(currentTrack.id, turn),
          },
        }
      : st.status === 'error'
        ? {
            text: vi ? 'Không tải được MV' : 'Couldn’t load the video',
            more: {
              label: vi ? 'Chọn MV khác' : 'Pick another',
              go: () => openFullscreenMv('pick'),
            },
            action: {
              label: vi ? 'Thử lại' : 'Try again',
              go: () => currentTrack && queuePlaybackToken() === turn && VideoStore.retry(currentTrack.id, turn),
            },
          }
        : st.status === 'offline'
          ? {
              text: st.videoId
                ? (vi?'Ngoại tuyến · MV đang chọn chưa có trên máy':'Offline · the selected video isn’t downloaded')
                : (vi?'Ngoại tuyến · Chưa có MV dùng được trên máy':'Offline · no usable video on this device'),
              action:savedAlternates&&currentTrack?{
                label:vi?'Xem MV đã tải':'View downloaded videos',
                go:()=>openFullscreenMv('pick'),
              }:undefined,
            }
          : st.status === 'wifi'
            ? { text: vi ? 'MV chỉ tải khi có Wi-Fi' : 'Videos load on Wi-Fi only' }
            : st.status === 'off' || !mvOn
              ? { text: vi ? 'MV đang tắt' : 'Music video is off' }
              : {
                  text: matchTitle(st.issue,vi),
                  action: {
                    label: vi ? 'Chọn MV' : 'Choose a video',
                    go: () => openFullscreenMv('pick'),
                  },
                };
  function openFullscreenMv(page:'main'|'pick'){
    if(!currentTrack||queuePlaybackToken()!==turn)return;
    showControls(true);
    openMvOptions(currentTrack,page,()=>{
      if(queuePlaybackToken()!==turn)return;
      showControls(true);
      const button=page==='main'?mvOptionsButton.current:mvChoicesButton.current;
      (button??exitButton.current)?.focus();
    },()=>queuePlaybackToken()===turn);
  }
  const fit=resolveVideoFit(prefs,landscape);
  const lyricsOn = prefs.mvFullLyrics !== false;
  const wide = (st.aspect || 16 / 9) > 1.05;

  // ── the picture keeps moving while this layer shows it ──
  useEffect(() => {
    if (!ready) return;
    return VideoLive.hold();
  }, [ready]);

  useOwnedScreenWake('holysic-mv-full',active);

  // ── turn the screen: a wide video goes landscape; the lock button keeps it upright ──
  // opened on the cover (no video): the phone decides; a wide video arriving later turns it,
  // unless the lock button was used
  const [lock, setLock] = useState<Lock>(ready && wide ? 'landscape' : 'auto');
  const lockTouched = useRef(false);
  useEffect(() => {
    if (ready && !lockTouched.current) setLock(wide ? 'landscape' : 'auto');
  }, [ready, wide]);
  useEffect(() => {
    Orientation.setTop(lock);
  }, [lock]);
  useEffect(() => () => Orientation.setTop(null), []);

  // Browser fullscreen is an outer layer, not a second owner of the
  // in-app menus. A browser/system exit must not unmount a tray on top.
  const fullscreenUi=useRef({nested:false,lock,onClose});
  fullscreenUi.current={nested:choosing||!!mvOptionsTarget||passageVisible,lock,onClose};
  const revealAfterBrowserExit=useRef<()=>void>(()=>{});
  useEffect(() => {
    if(Platform.OS!=='web'||typeof document==='undefined')return;
    const el=document.documentElement;
    if(!el.requestFullscreen)return;
    let live=true,entered=false,layeredEscape=0;
    const rememberLayer=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&fullscreenUi.current.nested)layeredEscape=Date.now();
    };
    const change=()=>{
      if(!entered||document.fullscreenElement)return;
      entered=false;
      if(fullscreenUi.current.nested||Date.now()-layeredEscape<420){
        revealAfterBrowserExit.current();
      }else fullscreenUi.current.onClose();
    };
    document.addEventListener('keydown',rememberLayer,true);
    document.addEventListener('fullscreenchange',change);
    void el.requestFullscreen().then(()=>{
      if(!live||document.fullscreenElement!==el)return;
      entered=true;
      Orientation.setTop(fullscreenUi.current.lock);
    }).catch(()=>{});
    return ()=>{
      live=false;
      document.removeEventListener('keydown',rememberLayer,true);
      document.removeEventListener('fullscreenchange',change);
      if(entered&&document.fullscreenElement===el)void document.exitFullscreen?.().catch(()=>{});
    };
  },[]);

  // ── controls: up on open, hide after a few seconds while playing ──
  const [controls, setControls] = useState(true);
  const controlsRef = useRef(true);
  const chromeMotion = motion && !ambient.reduceMotion && !ambient.lowPower && !perfSaver.active;
  const fade = useRef(new Animated.Value(1)).current;
  const scrubbing = useRef(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [reader, setReader] = useState(false);
  useEffect(() => {
    // RN Web's screen reader query always resolves true. Keep controls reachable
    // from the keyboard, but don't permanently pin them for mouse and touch.
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const keyboard = (e: KeyboardEvent) => { if (e.key === 'Tab') setReader(true); };
      const pointer = () => setReader(false);
      document.addEventListener('keydown', keyboard, true);
      document.addEventListener('pointerdown', pointer, true);
      return () => {
        document.removeEventListener('keydown', keyboard, true);
        document.removeEventListener('pointerdown', pointer, true);
      };
    }
    let live = true;
    const listener = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    AccessibilityInfo.isScreenReaderEnabled()
      .then(enabled => { if (live) setReader(enabled); })
      .catch(() => undefined);
    return () => { live = false; listener?.remove(); };
  }, []);
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;
  const readerRef = useRef(reader);
  readerRef.current = reader;
  const passageRef=useRef(passageVisible);
  passageRef.current=passageVisible||!!mvOptionsTarget;
  const wasPassage=useRef(false);
  const showControls = useCallback(
    (on: boolean) => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = null;
      if (scrubbing.current || passageRef.current) return;
      if (on && !readerRef.current)
        hideTimer.current = setTimeout(() => {
          if (playingRef.current) showControls(false);
        }, HIDE_AFTER_MS);
      const shown = on || readerRef.current;
      controlsRef.current = shown;
      setControls(shown);
      if (!chromeMotion) { fade.setValue(shown ? 1 : 0); return; }
      Animated.timing(fade, {
        toValue: shown ? 1 : 0,
        duration: on ? 160 : 320,
        useNativeDriver: true,
      }).start();
    },
    [chromeMotion,fade]
  );
  useEffect(() => {
    showControls(true);
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [showControls, reader, choosing]);
  // paused: the controls stay; playing again: they leave after a moment
  useEffect(() => {
    if (!isPlaying) showControls(true);
    else if (controls) showControls(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);
  useEffect(()=>{
    if(mvOptionsTarget){
      if(hideTimer.current)clearTimeout(hideTimer.current);
      return;
    }
    showControls(true);
  },[mvOptionsTarget,showControls]);
  revealAfterBrowserExit.current=()=>showControls(true);
  const poke = () => showControls(true); // any button press keeps the controls up
  // The passage finder is the same reader used in Player. Keep this stage
  // alive while it is open, and return the keyboard to the elapsed clock.
  useLayoutEffect(()=>{
    if(passageVisible){
      wasPassage.current=true;
      if(hideTimer.current)clearTimeout(hideTimer.current);
      hideTimer.current=null;
      return;
    }
    if(!wasPassage.current)return;
    wasPassage.current=false;showControls(true);
    if(Platform.OS==='web'){
      const frame=requestAnimationFrame(()=>(clockButton.current??exitButton.current)?.focus());
      return ()=>cancelAnimationFrame(frame);
    }
  },[passageVisible,showControls]);

  const holdRail = useCallback((held:boolean) => {
    scrubbing.current = held;
    if (held) {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = null;
    } else showControls(true);
  }, [showControls]);

  // ── the note under the cover ("no video…"): up for 5 s, then it leaves the room to the
  // lyrics; it comes back with the controls (a tap) ──
  const noteKey = `${currentTrack?.id}|${note.text}`;
  const [noteFresh, setNoteFresh] = useState(true);
  useEffect(() => {
    setNoteFresh(true);
    if (loading) return; // looking / loading: stays until there is an answer
    const t = setTimeout(() => setNoteFresh(false), 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteKey]);
  const hasNote = !ready && !!currentTrack && (mvOn || currentTrack.id.startsWith('ytv-')) && st.status !== 'off';
  const noteShown = hasNote && !choosing && !passageVisible && (noteFresh || controls);
  const noteOp = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.timing(noteOp, {
      toValue: noteShown ? 1 : 0,
      duration: noteShown ? 180 : 420,
      useNativeDriver: true,
    }).start();
  }, [noteShown, noteOp]);

  // A seek gesture needs two presses on *one* side of *one* playback
  // occurrence. A tap from the preceding song or a centre tap cannot arm it.
  const seekable = !!currentTrack && !currentTrack.isLive && Number.isFinite(durationSec) && durationSec > 0;
  const lastTap = useRef<FullscreenTap | null>(null);
  const surfaceContact=useRef<{turn:number;cancelled?:boolean}|undefined>(undefined);
  const singleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [jump, setJump] = useState<{ dir: -1 | 1; n: number } | null>(null);
  const jumpOp = useRef(new Animated.Value(0)).current;
  const jumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpRevision = useRef(0);
  const clearSingle = () => {
    if (singleTimer.current) clearTimeout(singleTimer.current);
    singleTimer.current = null;
  };
  useLayoutEffect(() => {
    setJump(null);
    jumpOp.setValue(0);
    return () => {
      lastTap.current = null;
      clearSingle();
      if (jumpTimer.current) clearTimeout(jumpTimer.current);
      jumpTimer.current = null;
      jumpRevision.current++;
      jumpOp.stopAnimation();
    };
  }, [turn, seekable, active, jumpOp]);
  const onSurfacePress = (x: number) => {
    if (!active || choosing || passageRef.current || scrubbing.current) return;
    const now = Date.now();
    const token = queuePlaybackToken();
    const side = fullscreenSide(x,winW);
    const previous = lastTap.current;
    clearSingle();
    if (!side || !seekable || turn !== token) {
      lastTap.current = null;
      showControls(!controlsRef.current);
      return;
    }
    const next = fullscreenTap(previous,side,token,now);
    lastTap.current = next;
    if (next.count) {
      haptic('light');
      seekBy(side * 10);
      setJump({ dir: side, n:next.count });
      const revision = ++jumpRevision.current;
      jumpOp.setValue(1);
      if (jumpTimer.current) clearTimeout(jumpTimer.current);
      jumpTimer.current = setTimeout(() => {
        jumpTimer.current = null;
        const finish = () => {
          if (revision === jumpRevision.current && queuePlaybackToken() === token) setJump(null);
        };
        if (!chromeMotion) { jumpOp.setValue(0); finish(); return; }
        Animated.timing(jumpOp, { toValue: 0, duration: 260, useNativeDriver: true })
          .start(({ finished }) => { if (finished) finish(); });
      }, 520);
      return;
    }
    singleTimer.current = setTimeout(() => {
      singleTimer.current = null;
      if (queuePlaybackToken() === token) showControls(!controlsRef.current);
    }, FULLSCREEN_TAP_WINDOW);
  };

  // ── the player under this black screen can't be seen: its decoration (ambient light, dust,
  //    bars, the cover's tilt…) rests. Lifted while you swipe down — the player shows through. ──
  const uncover = useRef<(() => void) | null>(null);
  const cover = useCallback((on: boolean) => {
    if (on && !uncover.current) uncover.current = ScreenCover.push();
    else if (!on && uncover.current) {
      uncover.current();
      uncover.current = null;
    }
  }, []);
  useEffect(() => {
    cover(true);
    return () => cover(false);
  }, [cover]);

  // ── swipe down: back to the player ──
  const dragY = useRef(new Animated.Value(0)).current;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const coverRef = useRef(cover);
  coverRef.current = cover;
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
      onPanResponderGrant: () => coverRef.current(false),
      onPanResponderMove: (_e, g) => dragY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 110 || (g.dy > 40 && g.vy > 0.9)) closeRef.current();
        else
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start(() =>
            coverRef.current(true)
          );
      },
      onPanResponderTerminate: () =>
        Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(() =>
          coverRef.current(true)
        ),
    })
  ).current;

  const close = () => {
    haptic('light');
    onClose();
  };
  const cycleFit = () => {
    haptic('selection');
    poke();
    updatePrefs(flipVideoFit(prefs,landscape));
  };
  const toggleLyrics = () => {
    haptic('selection');
    poke();
    updatePrefs({ mvFullLyrics: !lyricsOn });
  };
  const cycleLock = () => {
    haptic('selection');
    poke();
    // wide video: landscape ⇄ upright; tall video: follow the phone ⇄ upright
    lockTouched.current = true;
    setLock((l) => (l === 'portrait' ? (wide ? 'landscape' : 'auto') : 'portrait'));
  };

  const padL = Math.max(insets.left, 16);
  const padR = Math.max(insets.right, 16);
  const showOptions = !!currentTrack && (ready || mvOn || currentTrack.id.startsWith('ytv-'));
  const minHeader = 296 + (Platform.OS !== 'web' ? 48 : 0) - (showOptions ? 0 : 48);
  const stacked = winW - padL - padR < (ready ? 460 : minHeader) && !landscape;
  const top = Math.max(insets.top, 12) + (stacked ? 100 : 48);
  const bottom = Math.max(insets.bottom, 14);
  const stage = coverStage(winW, winH, padL, padR, top, bottom, lyricsOn, hasNote,
    lyricType(prefs, currentTrack?.id).size);
  const stripW = ready ? Math.min(winW - padL - padR - 24, landscape ? 760 : 520)
    : Math.min(stage.column, 560);
  const skipGap = Math.min(44, Math.max(12, (stage.column - 186) / 2));
  const blockStage=choosing||passageVisible;
  const toolbar = controls && !blockStage;
  const canCurtain = active && !ready && !loading && !choosing && prefs.motionLyrics!==false &&
    !ambient.reduceMotion && !ambient.lowPower && !perfSaver.active;
  const subtitles = <LyricsStrip
    motion={motion}
    width={stripW}
    variant="overlay"
    holdLine={canCurtain ? curtainReading?.line : undefined}
    scale={ready ? (landscape ? 0.84 : 1) : stage.scale}
    // Upright on a tall screen: give a long line more room instead of cutting it.
    rows={ready ? (!landscape && winH >= 700 ? 4 : 3) : stage.rows}
    onPress={() => showControls(!controls)}
  />;

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        styles.root,
        {
          opacity: dragY.interpolate({
            inputRange: [0, 400],
            outputRange: [1, 0.35],
            extrapolate: 'clamp',
          }),
          transform: [
            { translateY: dragY },
            {
              scale: dragY.interpolate({
                inputRange: [0, 400],
                outputRange: [1, 0.86],
                extrapolate: 'clamp',
              }),
            },
          ],
        },
      ]}
      {...(choosing ? {} : pan.panHandlers)}
      accessibilityViewIsModal
    >
      {Platform.OS === 'android' && <StatusBar hidden animated />}

      {/* the picture (or the cover while there is none) */}
      {ready ? (
        <VideoView layer="full"
          player={VideoStore.player!}
          // a <video> on web keeps its own size unless told: width / height, not just the edges
          style={styles.fill}
          contentFit={fit}
          nativeControls={false}
          allowsPictureInPicture={false}
          pointerEvents="none"
        />
      ) : currentTrack ? (
        <FullscreenCover accent={depthAccent} ending={ending} phase={closing} onEvidence={reportCoverEvidence}
          x={stage.artX} y={stage.artY} side={stage.side} depth={stage.depth} colors={colors} effect={mode}
          level={ambient.level || (ambient.lowPower ? .45 : .8)}
          motion={motion && ambient.breathing && isPlaying && !isBuffering &&
            !ambient.reduceMotion && !ambient.lowPower && !perfSaver.active}
          revealLevel={prefs.motionFx}
          revealMotion={mode!=='off' && motion && prefs.motionFx!=='off' &&
            prefs.motionCover!==false && !ambient.reduceMotion && !ambient.lowPower && !perfSaver.active}
          trackId={currentTrack.id} recording={currentTrack} title={currentTrack.title} uri={currentTrack.artworkUrl} vi={vi}
        />
      ) : null}

      <View style={StyleSheet.absoluteFill} pointerEvents={blockStage ? 'none' : 'box-none'}
        {...(Platform.OS==='web'&&blockStage?{inert:true}:{})}
        accessibilityElementsHidden={blockStage} aria-hidden={blockStage} importantForAccessibility={blockStage ? 'no-hide-descendants' : 'auto'}>
      {/* A keyboard user already has visible controls. The RN Web modal
          trap can still programmatically focus tabIndex=-1 when it wraps.
          Keep the tap surface for touch, but land on a visible target. */}
      <Pressable
        {...(Platform.OS==='web' ? {
          focusable:false, tabIndex:-1 as const,
          onFocus:() => {
            if (readerRef.current && controlsRef.current) exitButton.current?.focus();
          },
        } : {})}
        style={StyleSheet.absoluteFill}
        onTouchStart={(event)=>{
          // The transparent tap target is reused when the queue advances.
          // Remember the physical contact even if Pressable later re-enters
          // its press rect; A's release cannot arm a second tap on B.
          surfaceContact.current={turn:queuePlaybackToken(),
            cancelled:(event.nativeEvent.touches?.length??1)>1};
        }}
        onTouchCancel={()=>{surfaceContact.current={turn:queuePlaybackToken(),cancelled:true}}}
        onPressIn={()=>{surfaceContact.current??={turn:queuePlaybackToken()}}}
        onPress={(e)=>{
          const start=surfaceContact.current;
          surfaceContact.current=undefined;
          if(start&&(start.cancelled||start.turn!==queuePlaybackToken()))return;
          onSurfacePress(e.nativeEvent.pageX);
        }}
        accessibilityRole="button"
        accessibilityLabel={vi ? 'Hiện / ẩn điều khiển' : 'Show or hide the controls'}
      />

      {/* why there is no picture (5 s, then the lyrics have the room) + what to do about it */}
      {hasNote && (
        <Animated.View
          testID="full-video-status"
          pointerEvents={noteShown ? 'box-none' : 'none'}
          accessibilityElementsHidden={!noteShown} importantForAccessibility={noteShown?'auto':'no-hide-descendants'}
          {...(Platform.OS==='web'&&!noteShown?{inert:true,'aria-hidden':true}:{})}
          style={[
            styles.noteBox,
            { top: stage.statusY, left: stage.x, width: stage.column, opacity: noteOp,
              height: 48, justifyContent: 'center' },
          ]}
        >
          {!note.action && <View style={styles.waitRow}>
            {loading && <ActivityIndicator color="#fff" size="small" />}
            <Text style={styles.waitText}>{note.text}</Text>
          </View>}
          {(note.action || note.more) && (
            <View style={styles.noteBtns}>
              {note.action && (
                <Tap
                  hitSlop={8}
                  onPress={() => {
                    haptic('selection');
                    poke();
                    note.action?.go();
                  }}
                  accessibilityHint={note.text}
                  style={[styles.noteBtn, { backgroundColor: palette.accent }]}
                  accessibilityRole="button"
                >
                  <Ionicons
                    name={
                      st.status === 'idle'
                        ? 'play'
                        : st.status === 'error'
                          ? 'refresh'
                          : 'swap-horizontal'
                    }
                    size={14}
                    color={palette.onAccent}
                  />
                  <Text style={[styles.noteBtnText, { color: palette.onAccent }]}>
                    {note.action.label}
                  </Text>
                </Tap>
              )}
              {note.more && (
                <Tap
                  hitSlop={8}
                  onPress={() => {
                    haptic('selection');
                    poke();
                    note.more?.go();
                  }}
                  style={[styles.noteBtn, styles.noteBtnGhost]}
                  accessibilityRole="button"
                >
                  <Ionicons name="swap-horizontal" size={14} color="#fff" />
                  <Text style={[styles.noteBtnText, { color: '#fff' }]}>{note.more.label}</Text>
                </Tap>
              )}
            </View>
          )}
        </Animated.View>
      )}

      {/* double-tap feedback */}
      {jump && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.jump,
            jump.dir < 0 ? { left: padL + 24 } : { right: padR + 24 },
            { opacity: jumpOp },
          ]}
        >
          <Ionicons name={jump.dir < 0 ? 'play-back' : 'play-forward'} size={22} color="#fff" />
          <Text style={styles.jumpText}>
            {jump.dir < 0 ? '−' : '+'}
            {jump.n * 10} s
          </Text>
        </Animated.View>
      )}

      {!ready && !lyricsOn && !controls && !choosing && currentTrack && (
        <View style={[styles.subs, { top: stage.textY, left: stage.x, width: stage.column }]}
          pointerEvents="none">
          <Text numberOfLines={1} style={[styles.title, { fontSize: 20 }]}>{currentTrack.title}</Text>
          <Text numberOfLines={1} style={[styles.artist, { fontSize: 15 }]}>{currentTrack.artist}</Text>
        </View>
      )}
      {/* Only video subtitles move down when controls leave. Cover lyrics stay in their lane. */}
      {lyricsOn && !choosing && (
        <View
          pointerEvents="box-none"
          testID="full-subtitles"
          style={[
            styles.subs,
            ready ? { right: 0, bottom: (controls ? (landscape ? 86 : 118) : 18) + Math.max(insets.bottom, 8) }
              : { top: stage.textY, left: stage.x, width: stage.column },
          ]}
        >
          {canCurtain && vocalTailAt!=null ? <LyricCurtainStage compact at={vocalTailAt}
            playing={isPlaying&&!isBuffering} row={row} vi={vi} reading={curtainReading}>{subtitles}</LyricCurtainStage> : subtitles}
        </View>
      )}

      {/* the controls */}
      <Animated.View
        pointerEvents={toolbar ? 'box-none' : 'none'}
        {...(Platform.OS==='web'&&!toolbar?{inert:true}:{})}
        accessibilityElementsHidden={!toolbar} aria-hidden={!toolbar}
        importantForAccessibility={toolbar ? 'auto' : 'no-hide-descendants'}
        style={[StyleSheet.absoluteFill, { opacity: fade }, blockStage && { display: 'none' }]}
      >
        {/* Video needs a broad toolbar scrim; the cover below the toolbar
            keeps its original photograph tones. */}
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(0,0,0,0.72)', 'rgba(0,0,0,0)']}
          style={[styles.topShade,{height:ready?120+insets.top:top}]}
        />
        {ready && <LinearGradient
          pointerEvents="none"
          colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.78)']}
          style={[styles.bottomShade, { height: 170 + insets.bottom }]}
        />}

        {/* top: close · title · switches */}
        <View
          style={[
            styles.topBar,
            stacked && { flexWrap: 'wrap' },
            { paddingTop: Math.max(insets.top, 12), paddingLeft: padL, paddingRight: padR },
          ]}
        >
          <Tap
            ref={exitButton} accessibilityRole="button"
            onPress={close}
            style={styles.roundBtn}
            accessibilityLabel={vi ? 'Thu nhỏ' : 'Exit full screen'}
          >
            <Ionicons name="chevron-down" size={22} color="#fff" />
          </Tap>
          <View style={[styles.titleBox, stacked ? { width: winW - padL - padR - 60 } : { flex: 1 }]}>
            <Text numberOfLines={1} style={[styles.title, stacked && { fontSize: 19 }]}>
              {currentTrack?.title ?? ''}
            </Text>
            <Text numberOfLines={1} style={styles.artist}>
              {currentTrack?.artist ?? ''}
              {ready && st.height ? ` · ${st.height}p` : ''}
              {ready && st.local ? (vi ? ' · đã lưu' : ' · saved') : ''}
            </Text>
          </View>
          <View style={[styles.actions, stacked && { width: '100%', paddingLeft: 44, gap: 12 }]}>
            <Tap
              hitSlop={4}
              onPress={toggleLyrics}
              style={[styles.roundBtn, lyricsOn && { backgroundColor: palette.accent }]}
              accessibilityRole="switch"
              accessibilityState={{ checked: lyricsOn }} aria-checked={lyricsOn}
              accessibilityLabel={vi ? 'Phụ đề lời bài hát' : 'Lyrics subtitles'}
            >
              <Ionicons
                name={lyricsOn ? 'text' : 'text-outline'}
                size={17}
                color={lyricsOn ? palette.onAccent : '#fff'}
              />
            </Tap>
            {!ready ? (
              <Tap ref={effectsButton} hitSlop={4} style={styles.roundBtn} accessibilityRole="button"
                accessibilityLabel={vi ? 'Hiệu ứng bìa' : 'Cover effects'}
                onPress={() => {
                  haptic('selection');
                  if (singleTimer.current) clearTimeout(singleTimer.current);
                  if(queuePlaybackToken()===turn)setCoverDraft({owner:turn,patch:{}});
                }}>
                <Ionicons name="color-wand-outline" size={19} color="#fff" />
              </Tap>
            ) : <Tap
              hitSlop={4}
              accessibilityRole="button"
              onPress={cycleFit}
              accessibilityHint={vi ? 'Ghi nhớ riêng cho màn hình dọc và ngang' : 'Remembered separately for portrait and landscape'}
              style={[styles.roundBtn, fit === 'cover' && { backgroundColor: palette.accent }]}
              accessibilityLabel={
                fit === 'contain'
                  ? vi
                    ? 'Phóng đầy màn hình'
                    : 'Fill the screen'
                  : vi
                    ? 'Xem trọn khung hình'
                    : 'Fit the whole picture'
              }
            >
              <Ionicons
                name={fit === 'contain' ? 'scan-outline' : 'contract'}
                size={17}
                color={fit === 'cover' && ready ? palette.onAccent : '#fff'}
              />
            </Tap>}
            {Platform.OS !== 'web' && (
              <Tap
                hitSlop={4}
                accessibilityRole="button"
                onPress={cycleLock}
                style={[styles.roundBtn, lock === 'portrait' && { backgroundColor: palette.accent }]}
                accessibilityLabel={
                  lock === 'portrait'
                    ? vi
                      ? 'Cho phép xoay màn hình'
                      : 'Allow rotation'
                    : vi
                      ? 'Giữ màn hình dọc'
                      : 'Keep upright'
                }
              >
                <Ionicons
                  name={lock === 'portrait' ? 'phone-portrait' : 'phone-landscape-outline'}
                  size={17}
                  color={lock === 'portrait' ? palette.onAccent : '#fff'}
                />
              </Tap>
            )}
            {showOptions && !!currentTrack && (
              <Tap
                ref={mvOptionsButton} testID="fullscreen-mv-options"
                hitSlop={4}
                onPress={() => {
                  poke();
                  openFullscreenMv('main');
                }}
                accessibilityRole="button"
                style={styles.roundBtn}
                accessibilityLabel={vi ? 'Tuỳ chọn MV' : 'Video options'}
              >
                <Ionicons name="ellipsis-horizontal" size={18} color="#fff" />
              </Tap>
            )}
          </View>
        </View>

        {/* middle: previous · play / pause · next */}
        {/* landscape: a little above the middle, so the subtitles fit under the buttons */}
        <View
          pointerEvents="box-none"
          testID="full-transport"
          style={[styles.middle, ready ? (landscape && { paddingBottom: winH * 0.2, gap: 56 }) :
            { bottom: undefined, right: undefined, top: stage.centerY - 32, height: 64, left: stage.x, width: stage.column, gap: skipGap }]}
        >
          <Tap
            hitSlop={12}
            onPress={() => {
              poke();
              playPrevious();
            }}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Bài trước' : 'Previous'}
          >
            <Ionicons name="play-skip-back" size={30} color="#fff" />
          </Tap>
          <Tap
            onPress={() => {
              poke();
              togglePlay();
            }}
            accessibilityRole="button"
            style={[styles.playBtn, !ready && { width: 60, height: 60, backgroundColor: '#fff' }, !isPlaying && { backgroundColor: palette.accent }]}
            accessibilityLabel={isPlaying ? (vi ? 'Tạm dừng' : 'Pause') : vi ? 'Phát' : 'Play'}
          >
            {isBuffering ? (
              <ActivityIndicator color={ready ? '#fff' : '#151519'} />
            ) : (
              <MorphIcon
                on={isPlaying}
                onIcon="pause"
                offIcon="play"
                size={36}
                color={isPlaying ? (ready ? '#fff' : '#151519') : palette.onAccent}
                offShiftX={3}
              />
            )}
          </Tap>
          <Tap
            hitSlop={12}
            onPress={() => {
              poke();
              playNext();
            }}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Bài tiếp' : 'Next'}
          >
            <Ionicons name="play-skip-forward" size={30} color="#fff" />
          </Tap>
        </View>

        {/* bottom: the seek bar */}
        <View
          style={[
            styles.bottomBar,
            {
              paddingBottom: Math.max(insets.bottom, 14),
              paddingLeft: (!ready && stage.split ? stage.x : padL) + 4,
              paddingRight: padR + 4,
            },
          ]}
        >
          <FullSeek
            visible={toolbar && active}
            turn={turn} currentTurn={queuePlaybackToken}
            hold={holdRail} clockButton={clockButton}
            openPassage={(at,token)=>{lastTap.current=null;clearSingle();haptic('selection');openPassage(at,token);}}
            live={!!currentTrack?.isLive}
            durationSec={durationSec}
            color={palette.accent}
            vi={vi}
            seekTo={seekTo}
            onTouch={poke}
            onHaptic={() => haptic('selection')}
          />
        </View>
      </Animated.View>
      </View>
      {choosing && (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none" accessibilityViewIsModal
          onAccessibilityEscape={cancelEffects}>
          {/* RN Web wraps modal focus through the first programmatically
              focusable child. The outside tap target is not an extra action. */}
          <Pressable style={StyleSheet.absoluteFill} accessible={false}
            {...(Platform.OS==='web' ? {tabIndex:-1 as const, onFocus:focusEffectsDone} : {})}
            onPress={cancelEffects} />
          <View ref={tray} pointerEvents="box-none" style={{ position: 'absolute', left: stage.x - 4,
            width: stage.column + 8, bottom, alignItems: 'center' }}>
            <CoverEffects vi={vi} accent={palette.accent} selected={mode} artwork={coverKind}
              follow={previewEffect==='auto'} changed={coverDirty} done={saveEffects} cancel={cancelEffects}
              depth={depthAccent.state} toggle={()=>previewCover({fullCoverDepth:!previewDepth})}
              maxHeight={stage.trayHeight} choose={id=>previewCover({fullCoverEffect:id})} />
          </View>
        </View>
      )}
    </Animated.View>
  );
};

/** the seek bar + times: the only part that follows the clock (4×/s) */
const FullSeek: React.FC<{
  visible: boolean;
  turn: number;
  currentTurn: () => number;
  hold: (held: boolean) => void;
  clockButton: React.RefObject<View|null>; openPassage:(anchor:number,turn:number)=>void;
  live: boolean;
  durationSec: number;
  color: string;
  vi: boolean;
  seekTo: (s: number) => void;
  onTouch: () => void;
  onHaptic: () => void;
}> = React.memo(({ visible, turn, currentTurn, hold, clockButton, openPassage, live, durationSec, color, vi, seekTo, onTouch, onHaptic }) => {
  const pos = usePositionSecWhile(visible);
  const [preview, setPreview] = useState<number | null>(null);
  const origin = useRef<number | undefined>(undefined);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const enabled = visible && !live && Number.isFinite(durationSec) && durationSec>0;
  const ownsSeek = () => enabled && currentTurn()===(origin.current ?? turn);
  // The surface stays mounted across A → B. Never apply A's final touch,
  // preview or delayed timer to B (even a second occurrence of the same ID).
  useLayoutEffect(() => {
    clearTimeout(settle.current);
    setPreview(null);
    if (origin.current != null && (origin.current!==turn || !enabled)) {
      hold(false);
      if (live) origin.current=undefined; // the slider unmounts on live radio
    }
    return () => clearTimeout(settle.current);
  }, [turn, durationSec, enabled, live, hold]);
  const shown = preview ?? pos;
  const ratio = durationSec > 0 ? Math.min(1, Math.max(0, shown / durationSec)) : 0;
  if (live)
    return (
      <View style={styles.timeRow}>
        <Text style={[styles.time, { color: '#FCA5A5' }]}>● LIVE · {railTime(pos)}</Text>
      </View>
    );
  return (
    <View style={styles.fullSeekRow}>
      <Tap ref={clockButton} testID="fullscreen-passage-open" accessibilityRole="button"
        accessibilityLabel={(vi?'Tìm đoạn nhạc, đã phát ':'Find a passage, elapsed ')+railTime(shown)}
        disabled={!enabled} feedback="opacity" style={styles.fullClock}
        onPress={()=>{if(ownsSeek())openPassage(shown,turn);}}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={styles.time}>{railTime(shown)}</Text>
        <Ionicons name="search-outline" size={13} color="rgba(255,255,255,.72)"/>
      </Tap>
      <View style={{flex:1,minWidth:38}}>
      <ScrubBar
        value={ratio}
        thumb
        thickness={4}
        color={color}
        trackColor="rgba(255,255,255,0.25)"
        gestureOwner={turn+':'+durationSec}
        disabled={!enabled || (origin.current != null && origin.current!==turn)}
        onScrubStart={() => { origin.current=turn; hold(true); }}
        onScrubCancel={() => setPreview(null)}
        onScrubEnd={() => { origin.current=undefined; hold(false); }}
        onChange={(r) => {
          if (!ownsSeek()) return;
          clearTimeout(settle.current);
          if (origin.current == null) onTouch(); // keyboard / VoiceOver
          setPreview(r * durationSec);
        }}
        onCommit={(r) => {
          if (!ownsSeek()) { setPreview(null); return; }
          seekTo(r * durationSec);
          settle.current = setTimeout(() => setPreview(null), 250);
        }}
        haptic={onHaptic}
        step={durationSec > 0 ? Math.min(1, 10 / durationSec) : 0.05}
        accessibilityLabel={vi ? 'Tiến độ bài hát' : 'Song position'}
        accessibilityValueText={`${railTime(shown)} / ${railTime(durationSec)}`}
      />
      </View>
      <Text pointerEvents="none" numberOfLines={1} maxFontSizeMultiplier={1.4}
        style={styles.time}>-{railTime(Math.max(0, durationSec - shown))}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { backgroundColor: '#000', zIndex: 50, elevation: 50 },
  fill: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  waitRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  noteBox: { position: 'absolute', alignItems: 'center', gap: 10 },
  noteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 44,
    borderRadius: 99,
  },
  noteBtnText: { fontSize: 13, fontWeight: '800' },
  noteBtns: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' },
  noteBtnGhost: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  waitText: { color: 'rgba(255,255,255,0.7)', fontSize: 13.5, fontWeight: '600' },
  topShade: { position: 'absolute', left: 0, right: 0, top: 0 },
  bottomShade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  topBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  titleBox: { minWidth: 0, marginHorizontal: 4 },
  title: { color: '#fff', fontSize: 17, fontWeight: '700', letterSpacing:-.23 },
  artist: { color: 'rgba(255,255,255,0.76)', fontSize: 13, fontWeight: '500', marginTop: 2 },
  roundBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(12,12,16,0.5)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.23)',
  },
  middle: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 44,
  },
  skipBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  playBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.38)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  bottomBar: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 5 },
  fullSeekRow:{flexDirection:'row',alignItems:'center',gap:8},
  fullClock:{minWidth:44,minHeight:44,flexDirection:'row',alignItems:'center',gap:4},
  time: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  subs: { position: 'absolute', left: 0, alignItems: 'center' },
  jump: {
    position: 'absolute',
    top: '30%',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 40,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  jumpText: { color: '#fff', fontWeight: '800', fontSize: 13 },
});
