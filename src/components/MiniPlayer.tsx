import {Reveal} from './ui/Reveal';
// Floating Glass MiniPlayer with HolySic's MiniLyricsTicker & Artwork Tonal Progress

import { usePlaybackText, usePositionSecWhile } from '../services/audio/playbackClock';
import { useOnScreen } from '../services/appActivity';
import { PlayerPaneBus } from '../services/ui/playerPaneBus';
import { usePlayerCovering } from '../services/ui/playerStack';
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Animated, PanResponder, Platform, Text, useWindowDimensions, View } from 'react-native';
import { ArtworkImage } from './ArtworkImage';
import { DISPLAY_SERIF, HOLYSIC_COLORS, resolveFontFamily } from '../constants/theme';
import { useHolySic } from '../context/HolySicContext';
import { GlassSurface } from './GlassSurface';
import { useHoldSeek } from '../hooks/useHoldSeek';
import {usePlaybackTap} from '../hooks/usePlaybackTap';
import { AmbientSpill, useAmbientColors } from './ambient/AmbientLight';
import { T as UI, themedSheet } from '../theme/ui';
import { LikeHeart } from './ui/LikeHeart';
import { Tap } from './ui/Tap';
import { MorphIcon, NudgeIcon } from './ui/MorphIcon';
import { perfCount } from '../services/perfProbe';
import {lyricAt} from '../services/lyrics/passage';
import type { LyricLine } from '../types/music';
import {nowPlayingEdition} from '../services/library/recordingHints';
import { fitInk } from '../services/ui/signature';
import { miniDockEdge } from '../theme/listeningFolio';
import { NativeMenu, nativeMenuAvailable } from './ui/NativeMenu';
import { useTrackMenu } from './menu/useTrackMenu';

export const MiniPlayer: React.FC<{inline?:boolean;visible?:boolean}> = ({inline=false,visible=true}) => {
  perfCount('render:MiniPlayer');
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    durationSec,
    togglePlay,
    playNext,
    playPrevious,
    haptic,
    setIsPlayerOpen, isPlayerOpen,
    isLiked,
    toggleLike,
    lyrics, lyricsOffsetSec,
    queuePlaybackToken, listeningOrder,queue,
    isLoadingLyrics,
    palette,
    prefs,
    seekBy,
    ambient,
    setActionTrack,
  } = useHolySic();
  // touch and hold: the song's menu, lifted out of the bar (like Music's mini player)
  const trackMenu = useTrackMenu();

  const ambientColors = useAmbientColors();
  const covered = usePlayerCovering();
  const onScreen = useOnScreen();
  const blocked = !visible || covered || isPlayerOpen || !onScreen;
  const interactive = !!currentTrack && !blocked;
  const edition=useMemo(()=>interactive&&currentTrack?nowPlayingEdition(currentTrack,queue):'',
    [interactive,currentTrack,queue]);
  const hasTicker = prefs.showMiniLyricsTicker && !!lyrics?.synced && !!lyrics.lines.length &&
    lyrics.trackId === currentTrack?.id && !currentTrack?.isLive;
  // Keep the route reachable even when the next lyric hasn't started. The
  // caption is paint only; it must not replace a fragment of the Player hit target.
  const ticker = hasTicker && !isLoadingLyrics ? lyrics?.lines : undefined;
  const showLyrics = prefs.miniPlayerAction === 'lyrics' && !currentTrack?.isLive;
  const previous = !showLyrics && prefs.miniPlayerAction !== 'like';
  const rw = useHoldSeek(seekBy, -1, queuePlaybackToken, interactive && previous);
  const token = queuePlaybackToken();
  const ff = useHoldSeek(seekBy, 1, queuePlaybackToken, interactive);
  const trackTap=usePlaybackTap(queuePlaybackToken,interactive);
  const motionOff = ambient.reduceMotion || ambient.lowPower || prefs.motionFx === 'off';
  const {width:viewportWidth,fontScale} = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const usableWidth = (Platform.OS==='web'?Math.min(520,viewportWidth):viewportWidth)-insets.left-insets.right;
  const small = inline || usableWidth < 352 || fontScale >= 1.45;
  const keepLike = prefs.miniPlayerAction === 'like' || (showLyrics && !inline && usableWidth >= 444 && fontScale < 1.35);

  // Swipe gestures, like the iOS Music mini player: ← next song · → previous · ↑ open the player
  const [nudge, setNudge] = useState(0);
  const dragX = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  // A swipe owns the occurrence at responder grant until it is committed.
  // The pending animation must not re-read a newly advanced queue as its target.
  const swipedAt = useRef(0);
  const acts = useRef({
    playNext, playPrevious, open: () => setIsPlayerOpen(true), haptic,
    skip: prefs.swipeToSkip !== false, motionOff, interactive, queuePlaybackToken,
  });
  acts.current = {
    playNext, playPrevious, open: () => setIsPlayerOpen(true), haptic,
    skip: prefs.swipeToSkip !== false, motionOff, interactive, queuePlaybackToken,
  };
  const tapOk = () => acts.current.interactive && Date.now() - swipedAt.current > 400;
  const firstTouch = useRef<number|undefined>(undefined);
  const swipe = useRef<{ token: number|undefined; axis: 'x' | 'y' | null; released: boolean } | null>(null);
  const resetDrag = useCallback(() => {
    swipe.current = null;
    dragX.stopAnimation(); dragY.stopAnimation();
    dragX.setValue(0); dragY.setValue(0);
  }, [dragX, dragY]);
  const [pan] = useState(() => {
    const valid = (owner: NonNullable<typeof swipe.current>) => swipe.current === owner &&
      acts.current.interactive && (owner.axis !== 'x' || acts.current.queuePlaybackToken() === owner.token);
    const back = () => {
      if (acts.current.motionOff || !acts.current.interactive) { resetDrag(); return; }
      Animated.spring(dragX, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
      Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
    };
    const axisOf = (dx: number, dy: number): 'x' | 'y' => Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    return PanResponder.create({
      // Authorize the occurrence at contact, not after a 12px motion claim.
      // Let the child own stationary taps and long presses as before.
      onStartShouldSetPanResponderCapture: (event) => {
        firstTouch.current=acts.current.interactive && (event.nativeEvent.touches?.length??1)<=1
          ? acts.current.queuePlaybackToken() : undefined;
        return false;
      },
      onMoveShouldSetPanResponderCapture: (_e, g) =>
        acts.current.interactive && (
          (acts.current.skip && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy)) ||
          (g.dy < -9 && Math.abs(g.dy) > Math.abs(g.dx))),
      onPanResponderGrant: (_e, g) => {
        swipedAt.current = Date.now();
        resetDrag();
        if (acts.current.interactive) swipe.current = {
          token:firstTouch.current,
          axis: Math.abs(g.dx) + Math.abs(g.dy) < 6 ? null : axisOf(g.dx,g.dy),
          released: false,
        };
      },
      onPanResponderMove: (_e, g) => {
        const owner = swipe.current;
        if (!owner || owner.released) return;
        if(g.numberActiveTouches>1){firstTouch.current=undefined;resetDrag();return;}
        if (!owner.axis) {
          if (Math.abs(g.dx) + Math.abs(g.dy) < 6) return;
          owner.axis = axisOf(g.dx,g.dy);
        }
        if (!valid(owner)) { resetDrag(); return; }
        if (acts.current.motionOff) return;
        if (owner.axis === 'x') dragX.setValue(g.dx * 0.9);
        else dragY.setValue(Math.max(-60, Math.min(0, g.dy * 0.6)));
      },
      onPanResponderRelease: (_e, g) => {
        firstTouch.current=undefined;
        swipedAt.current = Date.now();
        const owner = swipe.current;
        if (!owner || owner.released) { resetDrag(); return; }
        owner.axis ??= axisOf(g.dx,g.dy);
        if (!valid(owner)) { resetDrag(); return; }
        owner.released = true;
        if (owner.axis === 'y') {
          swipe.current = null;
          if (g.dy < -40 || g.vy < -0.6) {
            acts.current.haptic('light');
            acts.current.open();
          }
          back();
          return;
        }
        if (!acts.current.skip || !(Math.abs(g.dx) > 80 || (Math.abs(g.dx) > 30 && Math.abs(g.vx) > 0.6))) {
          swipe.current = null;
          back();
          return;
        }
        const dir = g.dx < 0 ? -1 : 1;
        const commit = (withSlide: boolean) => {
          if (!valid(owner) || !acts.current.skip) {
            if (swipe.current === owner) resetDrag();
            return;
          }
          swipe.current = null;
          acts.current.haptic('medium');
          if (dir < 0) acts.current.playNext();
          else acts.current.playPrevious();
          if (withSlide) dragX.setValue(-dir * 90);
          back();
        };
        if (acts.current.motionOff) { commit(false); return; }
        Animated.timing(dragX, {
          toValue: dir * 140, duration: 120, useNativeDriver: true,
        }).start(({finished}) => {
          if (finished) commit(true);
          else if (swipe.current === owner) resetDrag();
        });
      },
      onPanResponderTerminate: () => {
        firstTouch.current=undefined;
        swipedAt.current = Date.now();
        resetDrag();
      },
    });
  });
  useLayoutEffect(() => {
    if(!interactive)firstTouch.current=undefined;
    if (!interactive || (swipe.current?.axis === 'x' && swipe.current.token !== token)) resetDrag();
  }, [interactive, token, resetDrag]);
  useLayoutEffect(() => {
    if (motionOff) resetDrag();
  }, [motionOff, resetDrag]);
  useLayoutEffect(() => resetDrag, [resetDrag]);

  if (!currentTrack) return null;
  // OpenSpot-style floating capsule vs. HolySic card
  const capsule = prefs.miniPlayerStyle === 'capsule';

  const liked = isLiked(currentTrack.id,currentTrack);
  const fontFamily = resolveFontFamily(prefs.fontStyle);

  const holdSong = () => {
    if (nativeMenuAvailable || !tapOk() || token!==queuePlaybackToken()) return;
    haptic('medium');
    setActionTrack(currentTrack);
  };

  const vi=prefs.language==='vi';
  const artSide=capsule?(small?34:40):(small?36:42);
  const edge=miniDockEdge();
  const lyricInk=fitInk(palette.accent,palette.surface);
  const pad=small?8:10;
  const Meta=motionOff?View:Reveal;
  const open=()=>{if(tapOk())setIsPlayerOpen(true)};
  const pauseGlyph=isPlaying?'pause':'play';
  return (
    <Animated.View
      testID="mini-player"
      {...pan.panHandlers}
      pointerEvents={blocked?'none':'auto'}
      accessibilityElementsHidden={blocked}
      importantForAccessibility={blocked?'no-hide-descendants':'auto'}
      {...(Platform.OS==='web'&&blocked?{inert:true,'aria-hidden':true}:{})}
      style={{
        transform: motionOff?undefined:[
          { translateX: dragX },
          { translateY: dragY },
          { scale: dragY.interpolate({inputRange:[-60,0],outputRange:[1.03,1],extrapolate:'clamp'}) },
        ],
        // Keep the gap above the tab bar out of this player's touch area.
        marginBottom: inline?0:capsule?6:0,
        ...(Platform.OS === 'web' ? ({ userSelect: 'none', overflowX: 'clip' } as object) : null),
        opacity: motionOff?1:dragX.interpolate({
          inputRange: [-160, 0, 160], outputRange: [0.35, 1, 0.35], extrapolate: 'clamp',
        }),
      }}
    >
        <View style={{paddingLeft:inline?8:insets.left+pad,paddingRight:inline?5:insets.right+pad}}>
          {ambient.spill && !prefs.pureBlack && (
            <AmbientSpill colors={ambientColors} still={blocked || motionOff}
              level={ambient.level * (isPlaying ? 1 : 0.55)}
              style={capsule ? styles.spillCapsule : styles.spill} />
          )}
          <GlassSurface intensity={capsule ? 68 : 46} tintColor={palette.surface + 'F2'}
            style={[styles.card,!inline&&!capsule&&styles.joined,capsule&&styles.capsuleCard,capsule&&!small&&styles.roomyCapsule,
              capsule?{borderColor:palette.accent+'2E'}:{borderColor:edge,borderTopColor:edge}]}>
            {capsule&&<MiniProgress active={interactive} live={!!currentTrack.isLive} durationSec={durationSec}
              style={styles.capsuleFill} color={palette.accent+'22'}/>}
            <View style={[styles.row,small&&styles.smallRow,(capsule||inline)&&styles.capsuleRow]}>
              {/* The native song menu belongs to the artwork and text, not
                  to the independent transports (Next holds to fast-forward). */}
              <NativeMenu
                style={[styles.media,small&&styles.compactMedia]}
                trigger="longPress"
                previewRadius={capsule ? 99 : 20}
                previewBackground={palette.surface}
                items={trackMenu.itemsFor(currentTrack).filter((it) => it.id !== 'next' && it.id !== 'queue')}
                onSelect={(id) => trackMenu.select(currentTrack, id)}
              >
              <Tap {...trackTap.press} testID="mini-queue" accessibilityRole="button"
                accessibilityLabel={vi?'Mở hàng chờ':'Open queue'}
                accessibilityHint={queue[listeningOrder[0]]?.title}
                onPress={trackTap.guard(()=>{
                  if(!tapOk()||token!==queuePlaybackToken())return;
                  PlayerPaneBus.request('queue');setIsPlayerOpen(true);
                })} onLongPress={trackTap.guard(holdSong)} delayLongPress={420}
                feedback="opacity" style={styles.artTap}>
                <ArtworkImage source={{uri:currentTrack.artworkUrl}} trackId={currentTrack.id} recording={currentTrack}
                  fallbackSeed={currentTrack.title} accessible={false}
                  style={[styles.cover,{width:artSide,height:artSide,borderRadius:capsule?artSide/2:8}]}/>
                <View pointerEvents="none" style={[styles.queueMark,{borderColor:palette.surface}]}>
                  <Ionicons name="list" size={12} color="#fff"/>
                </View>
              </Tap>
              <Meta key={currentTrack.id} style={styles.meta}>
                <Tap {...trackTap.press} testID="mini-player-open" accessibilityRole="button"
                  accessibilityLabel={vi?'Mở trình phát':'Open player'}
                  accessibilityHint={[currentTrack.title,currentTrack.artist,
                    edition&&edition!==currentTrack.artist?edition:undefined,
                    vi?'Giữ để xem tuỳ chọn bài hát':'Hold for song options'].filter(Boolean).join(' · ')}
                  accessibilityActions={[{name:'songOptions',label:vi?'Tuỳ chọn bài hát':'Song options'}]}
                  onAccessibilityAction={event=>{
                    // A VoiceOver custom action is independent of the native
                    // long-press recognizer; both open the same song controls.
                    if(event.nativeEvent.actionName==='songOptions'&&tapOk()&&token===queuePlaybackToken())
                      setActionTrack(currentTrack);
                  }}
                  {...(Platform.OS==='web'?{onKeyDown:(event:React.KeyboardEvent)=>{
                    if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){
                      event.preventDefault();event.stopPropagation();holdSong();
                    }
                  }}:{})}
                  style={styles.openTitle}
                  onPress={open} onLongPress={trackTap.guard(holdSong)} delayLongPress={420} feedback="opacity">
                  <Text testID="mini-title" numberOfLines={1} style={[styles.title,{fontFamily}]}>
                    {currentTrack.title}
                  </Text>
                  <MiniCaption active={interactive&&!!ticker} lines={ticker} offset={lyricsOffsetSec}
                    artist={(currentTrack.isLive?'● LIVE · ':'')+currentTrack.artist}
                    accent={palette.accent} fontFamily={fontFamily} edition={edition}/>
                </Tap>
              </Meta>
              </NativeMenu>
              {previous&&<Tap testID="mini-previous" accessibilityRole="button" feedback="opacity"
                accessibilityLabel={vi?'Bài trước':'Previous'} style={styles.ctrlBtn}
                accessibilityHint={currentTrack.isLive?undefined:vi?'Giữ để tua lùi':'Hold to rewind'}
                onPressIn={rw.onPressIn} onLongPress={rw.onLongPress} onPressOut={rw.onPressOut}
                delayLongPress={rw.delayLongPress} onPress={rw.guard(()=>{if(tapOk())playPrevious('skip')})}>
                <Ionicons name="play-skip-back" size={20} color={UI.text}/>
              </Tap>}
              {showLyrics&&<Tap {...trackTap.press} testID="mini-lyrics" accessibilityRole="button"
                accessibilityLabel={vi?'Đọc lời':'Read lyrics'} feedback="opacity"
                onPress={trackTap.guard(()=>{
                  if(!tapOk()||token!==queuePlaybackToken())return;
                  PlayerPaneBus.request({kind:'lyrics',readingToken:token});setIsPlayerOpen(true);
                })} style={styles.ctrlBtn}>
                <View pointerEvents="none" style={styles.lyricsShortcut}>
                  <Text numberOfLines={1} maxFontSizeMultiplier={1.17} style={[styles.lyricsWord,{color:lyricInk}]}>
                    {vi?'Lời':'Lyrics'}
                  </Text>
                </View>
              </Tap>}
              {keepLike&&<Tap {...trackTap.press} onPress={trackTap.guard(()=>{if(tapOk()&&token===queuePlaybackToken())toggleLike(currentTrack)})} style={styles.ctrlBtn}
                accessibilityRole="button" accessibilityState={{selected:liked}}
                {...(Platform.OS==='web'?{'aria-pressed':liked}:{})}
                feedback="opacity"
                accessibilityLabel={vi?(liked?'Bỏ thích':'Thích'):(liked?'Unlike':'Like')}>
                {motionOff?<Ionicons name={liked?'heart':'heart-outline'} size={21}
                  color={liked?HOLYSIC_COLORS.roseLike:UI.fg(1)}/> :
                  <LikeHeart key={currentTrack.id} liked={liked} size={21}
                    likedColor={HOLYSIC_COLORS.roseLike} color={UI.fg(1)}/>}
              </Tap>}
              <Tap onPress={()=>{if(tapOk())togglePlay()}} style={styles.ctrlBtn}
                accessibilityRole="button" feedback="opacity"
                accessibilityLabel={vi?(isPlaying?'Tạm dừng':'Phát'):(isPlaying?'Pause':'Play')}>
                <View pointerEvents="none" style={[styles.playPill,{backgroundColor:palette.accent}]}>
                  {isBuffering?<ActivityIndicator size="small" color={palette.onAccent}/> :
                    motionOff?<Ionicons name={pauseGlyph} size={19} color={palette.onAccent}
                      style={!isPlaying&&styles.playShift}/> :
                      <MorphIcon on={isPlaying} onIcon="pause" offIcon="play" size={19}
                        color={palette.onAccent} offShiftX={2}/>}
                </View>
              </Tap>
              <Tap onPress={()=>{
                    if(tapOk())ff.guard(()=>{
                      if(!motionOff)setNudge(n=>n+1);
                      playNext();
                    })();
                  }}
                onPressIn={ff.onPressIn} onLongPress={ff.onLongPress} onPressOut={ff.onPressOut} delayLongPress={ff.delayLongPress}
                style={styles.ctrlBtn} feedback="opacity" accessibilityRole="button"
                accessibilityLabel={vi?'Bài tiếp':'Next'} accessibilityHint={currentTrack.isLive?undefined:vi?'Giữ để tua nhanh':'Hold to fast-forward'}>
                {motionOff?<Ionicons name="play-skip-forward" size={20} color={UI.text}/> :
                  <NudgeIcon name="play-skip-forward" size={20} color={UI.text} dir={1} pulse={nudge}/>}
              </Tap>
            </View>
            {!capsule&&<View style={styles.progressTrack}>
              <MiniProgress active={interactive} live={!!currentTrack.isLive} durationSec={durationSec}
                style={styles.progressFill} color={palette.accent}/>
            </View>}
          </GlassSurface>
        </View>
    </Animated.View>
  );
};

// Only the subtitle commits on a sung-line boundary. The artwork, NativeMenu,
// gesture and transport tree keep their identity while the audio advances.
const MiniCaption = React.memo(function MiniCaption({active,lines,offset,artist,accent,fontFamily,edition}:{
  active:boolean;lines?:readonly LyricLine[];offset:number;artist:string;accent:string;fontFamily?:string;edition?:string;
}){
  perfCount('render:MiniCaption');
  const line=usePlaybackText(active,seconds=>lines?lyricAt(lines,seconds,offset)?.text:undefined);
  return <View pointerEvents="none" style={styles.caption} testID="mini-caption">
    {!!edition&&<Text testID="mini-edition" style={[styles.edition,{fontFamily}]} numberOfLines={1}>{edition}</Text>}
    {line&&<View style={[styles.captionInk,{backgroundColor:accent}]}/>}
    {(line||edition!==artist)&&<Text numberOfLines={1} style={line?styles.lyricTicker:[styles.artist,{fontFamily}]}>
      {line||artist}
    </Text>}
  </View>;
});

/** Progress fill: follows the playback clock without re-rendering the whole mini player. */
const MiniProgress: React.FC<{
  active:boolean;
  live: boolean;
  durationSec: number;
  color: string;
  style: object;
}> = ({active,live,durationSec,color,style}) => {
  // The hidden dock (keyboard, editor, full player or background) has no
  // playback-clock subscribers. On reveal, the shared clock catches up once.
  const positionSec=usePositionSecWhile(active&&!live);
  const progress = live
    ? 1
    : durationSec > 0
      ? Math.min(1, Math.max(0, positionSec / durationSec))
      : 0;
  return (
    <View
      pointerEvents="none"
      style={[style, { width: `${progress * 100}%`, backgroundColor: color }]}
    />
  );
};

const styles = themedSheet(() => ({
  spill: { position: 'absolute', left: -6, right: -6, top: -18, bottom: -4 },
  spillCapsule: { position: 'absolute', left: 8, right: 8, top: -16, bottom: -2 },
  card: {borderRadius:20,overflow:'hidden'},
  joined:{borderBottomLeftRadius:0,borderBottomRightRadius:0,borderBottomWidth:0},
  capsuleCard: {borderRadius:99,borderWidth:1},
  roomyCapsule: {marginHorizontal:6},
  capsuleFill: {position:'absolute',left:0,top:0,bottom:0},
  row:{flexDirection:'row',alignItems:'center',paddingHorizontal:8,paddingVertical:4},
  smallRow:{paddingHorizontal:4},
  capsuleRow:{paddingVertical:6},
  media:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:8},
  compactMedia:{gap:4},
  queueMark:{position:'absolute',right:0,bottom:0,width:17,height:17,borderRadius:5,
    borderWidth:1.5,alignItems:'center',justifyContent:'center',backgroundColor:'#121115ee'},
  artTap:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  cover:{backgroundColor:'#222'},
  meta:{flex:1,minWidth:0,marginRight:3},
  openTitle:{justifyContent:'center',minHeight:44},
  title:{color:UI.text,fontSize:14.5,fontWeight:'700'},
  caption:{flexDirection:'row',alignItems:'center',gap:5,minWidth:0,minHeight:18,marginTop:2},
  edition:{maxWidth:'52%',flexShrink:0,color:UI.text2,fontSize:11,fontWeight:'700',
    borderRightWidth:1,borderRightColor:UI.fg(.15),paddingRight:5},
  captionInk:{width:2,height:10,borderRadius:1},
  artist:{color:UI.text2,fontSize:12.5,flexShrink:1},
  lyricTicker:{flexShrink:1,fontFamily:DISPLAY_SERIF,fontStyle:'italic',color:UI.text,fontSize:14},
  lyricsShortcut:{maxWidth:'100%',alignItems:'center',justifyContent:'center'},
  lyricsWord:{fontWeight:'700',fontSize:12,letterSpacing:.05},
  ctrlBtn:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  playPill:{width:36,height:36,borderRadius:18,alignItems:'center',justifyContent:'center'},
  playShift:{marginLeft:2},
  progressTrack: {
    height: 2,
    backgroundColor: UI.fg(0.12),
    width: '100%',
  },
  progressFill: {
    height: '100%',
  },
}));
