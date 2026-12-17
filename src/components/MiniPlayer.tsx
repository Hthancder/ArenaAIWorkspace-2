import {Reveal} from './ui/Reveal';
// Floating Glass MiniPlayer with HolySic's MiniLyricsTicker & Artwork Tonal Progress

import { usePositionSecWhile } from '../services/audio/playbackClock';
import { useOnScreen } from '../services/appActivity';
import { PlayerPaneBus } from '../services/ui/playerPaneBus';
import { usePlayerCovering } from '../services/ui/playerStack';
import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Animated, PanResponder, Platform, Text, useWindowDimensions, View } from 'react-native';
import { ArtworkImage } from './ArtworkImage';
import { HOLYSIC_COLORS, resolveFontFamily } from '../constants/theme';
import { useHolySic } from '../context/HolySicContext';
import { GlassSurface } from './GlassSurface';
import { useHoldSeek } from '../hooks/useHoldSeek';
import { AmbientSpill, useAmbientColors } from './ambient/AmbientLight';
import { T as UI, themedSheet } from '../theme/ui';
import { LikeHeart } from './ui/LikeHeart';
import { Tap } from './ui/Tap';
import { MorphIcon, NudgeIcon } from './ui/MorphIcon';
import { perfCount } from '../services/perfProbe';
import { useActiveLyricIndex } from '../services/lyrics/lyricClock';
import { NativeMenu, nativeMenuAvailable } from './ui/NativeMenu';
import { useTrackMenu } from './menu/useTrackMenu';

export const MiniPlayer: React.FC = () => {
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
    lyrics,
    queuePlaybackToken,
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
  const blocked = covered || isPlayerOpen || !onScreen;
  const interactive = !!currentTrack && !blocked;
  const showLine = prefs.showMiniLyricsTicker && !isLoadingLyrics &&
    !!lyrics?.synced && lyrics.trackId === currentTrack?.id;
  const activeLyricIndex = useActiveLyricIndex(interactive && showLine);
  const token = queuePlaybackToken();
  const ff = useHoldSeek(seekBy, 1, queuePlaybackToken, interactive);
  const motionOff = ambient.reduceMotion || ambient.lowPower || prefs.motionFx === 'off';
  const {width:viewportWidth,fontScale} = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const usableWidth = (Platform.OS==='web'?Math.min(520,viewportWidth):viewportWidth)-insets.left-insets.right;
  const small = usableWidth < 352 || fontScale >= 1.45;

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
  const swipe = useRef<{ token: number; axis: 'x' | 'y' | null; released: boolean } | null>(null);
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
      onMoveShouldSetPanResponder: (_e, g) =>
        acts.current.interactive && (
          (acts.current.skip && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy)) ||
          (g.dy < -12 && Math.abs(g.dy) > Math.abs(g.dx))),
      onPanResponderGrant: (_e, g) => {
        swipedAt.current = Date.now();
        resetDrag();
        if (acts.current.interactive) swipe.current = {
          token: acts.current.queuePlaybackToken(),
          axis: Math.abs(g.dx) + Math.abs(g.dy) < 6 ? null : axisOf(g.dx,g.dy),
          released: false,
        };
      },
      onPanResponderMove: (_e, g) => {
        const owner = swipe.current;
        if (!owner || owner.released) return;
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
        swipedAt.current = Date.now();
        resetDrag();
      },
    });
  });
  useLayoutEffect(() => {
    if (!interactive || (swipe.current?.axis === 'x' && swipe.current.token !== token)) resetDrag();
  }, [interactive, token, resetDrag]);
  useLayoutEffect(() => {
    if (motionOff) resetDrag();
  }, [motionOff, resetDrag]);
  useLayoutEffect(() => resetDrag, [resetDrag]);

  if (!currentTrack) return null;
  // OpenSpot-style floating capsule vs. HolySic card
  const capsule = prefs.miniPlayerStyle === 'capsule';

  const liked = isLiked(currentTrack.id);
  const fontFamily = resolveFontFamily(prefs.fontStyle);

  const activeLine =
    showLine &&
    activeLyricIndex >= 0 && lyrics.lines[activeLyricIndex]
      ? lyrics.lines[activeLyricIndex].text
      : null;
  const holdSong = () => {
    if (nativeMenuAvailable || !tapOk()) return;
    haptic('medium');
    setActionTrack(currentTrack);
  };

  const vi=prefs.language==='vi';
  const artSide=capsule?(small?34:40):(small?36:44);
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
        marginBottom: 10,
        ...(Platform.OS === 'web' ? ({ userSelect: 'none', overflowX: 'clip' } as object) : null),
        opacity: motionOff?1:dragX.interpolate({
          inputRange: [-160, 0, 160], outputRange: [0.35, 1, 0.35], extrapolate: 'clamp',
        }),
      }}
    >
        <View style={{paddingLeft:insets.left+pad,paddingRight:insets.right+pad}}>
          {ambient.spill && !prefs.pureBlack && (
            <AmbientSpill colors={ambientColors} still={blocked || motionOff}
              level={ambient.level * (isPlaying ? 1 : 0.55)}
              style={capsule ? styles.spillCapsule : styles.spill} />
          )}
          <GlassSurface intensity={68} tintColor={palette.surface + 'D8'}
            style={[styles.card,capsule&&styles.capsuleCard,capsule&&!small&&styles.roomyCapsule,
              {borderColor:palette.accent+'2E'}]}>
            {capsule&&<MiniProgress live={!!currentTrack.isLive} durationSec={durationSec}
              style={styles.capsuleFill} color={palette.accent+'22'}/>}
            <View style={[styles.row,small&&styles.smallRow,capsule&&styles.capsuleRow]}>
              {/* The native song menu belongs to the artwork and text, not
                  to the independent transports (Next holds to fast-forward). */}
              <NativeMenu
                style={styles.media}
                trigger="longPress"
                previewRadius={capsule ? 99 : 20}
                previewBackground={palette.surface}
                items={trackMenu.itemsFor(currentTrack).filter((it) => it.id !== 'next' && it.id !== 'queue')}
                onSelect={(id) => trackMenu.select(currentTrack, id)}
              >
              {/* Artwork is a touch shortcut to the same destination, not another
                  keyboard / VoiceOver stop. Every real action is a sibling. */}
              <Tap accessible={false} focusable={false}
                onPress={open} onLongPress={holdSong} delayLongPress={420}
                feedback="opacity" style={[styles.artTap,{paddingRight:small?8:10}]}>
                <ArtworkImage source={{uri:currentTrack.artworkUrl}} trackId={currentTrack.id}
                  fallbackSeed={currentTrack.title} accessible={false}
                  style={[styles.cover,{width:artSide,height:artSide,borderRadius:capsule?artSide/2:10}]}/>
              </Tap>
              <Meta key={currentTrack.id} style={styles.meta}>
                <Tap testID="mini-player-open" accessibilityRole="button"
                  accessibilityLabel={vi?'Mở trình phát':'Open player'}
                  accessibilityHint={[currentTrack.title,currentTrack.artist,
                    vi?'Giữ để xem tuỳ chọn bài hát':'Hold for song options'].filter(Boolean).join(' · ')}
                  style={[styles.openTitle,activeLine&&styles.titleWithLyrics]}
                  onPress={open} onLongPress={holdSong} delayLongPress={420} feedback="opacity">
                  <Text testID="mini-title" numberOfLines={1} style={[styles.title,{fontFamily}]}>
                    {currentTrack.title}
                  </Text>
                  {!activeLine&&<Text numberOfLines={1} style={[styles.artist,{fontFamily}]}>
                    {currentTrack.isLive?'● LIVE · ':''}{currentTrack.artist}
                  </Text>}
                </Tap>
                {activeLine&&<Tap testID="mini-lyrics" accessibilityRole="button"
                  accessibilityLabel={(vi?'Đọc lời: ':'Read lyrics: ')+activeLine} feedback="opacity"
                  onPress={()=>{
                    if(!tapOk()||token!==queuePlaybackToken())return;
                    PlayerPaneBus.request({kind:'lyrics',readingToken:token});setIsPlayerOpen(true);
                  }}
                  onLongPress={holdSong} delayLongPress={420}>
                  <Text numberOfLines={1} style={[styles.lyricTicker,{color:palette.accent,fontFamily}]}>
                    ♪ {activeLine}
                  </Text>
                </Tap>}
              </Meta>
              </NativeMenu>
              <Tap onPress={()=>{if(tapOk())toggleLike(currentTrack)}} style={styles.ctrlBtn}
                accessibilityRole="button" accessibilityState={{selected:liked}}
                {...(Platform.OS==='web'?{'aria-pressed':liked}:{})}
                feedback="opacity"
                accessibilityLabel={vi?(liked?'Bỏ thích':'Thích'):(liked?'Unlike':'Like')}>
                {motionOff?<Ionicons name={liked?'heart':'heart-outline'} size={21}
                  color={liked?HOLYSIC_COLORS.roseLike:UI.fg(1)}/> :
                  <LikeHeart key={currentTrack.id} liked={liked} size={21}
                    likedColor={HOLYSIC_COLORS.roseLike} color={UI.fg(1)}/>}
              </Tap>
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
                accessibilityLabel={vi?'Bài tiếp':'Next'} accessibilityHint={vi?'Giữ để tua nhanh':'Hold to fast-forward'}>
                {motionOff?<Ionicons name="play-skip-forward" size={20} color={UI.text}/> :
                  <NudgeIcon name="play-skip-forward" size={20} color={UI.text} dir={1} pulse={nudge}/>}
              </Tap>
            </View>
            {!capsule&&<View style={styles.progressTrack}>
              <MiniProgress live={!!currentTrack.isLive} durationSec={durationSec}
                style={styles.progressFill} color={palette.accent}/>
            </View>}
          </GlassSurface>
        </View>
    </Animated.View>
  );
};

/** Progress fill: follows the playback clock without re-rendering the whole mini player. */
const MiniProgress: React.FC<{
  live: boolean;
  durationSec: number;
  color: string;
  style: object;
}> = ({ live, durationSec, color, style }) => {
  // under the open player (or a full-screen editor) the bar can't be seen: it holds still
  const covered = usePlayerCovering();
  const positionSec = usePositionSecWhile(useOnScreen() && !covered && !live);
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
  capsuleCard: {borderRadius:99,borderWidth:1},
  roomyCapsule: {marginHorizontal:6},
  capsuleFill: {position:'absolute',left:0,top:0,bottom:0},
  row:{flexDirection:'row',alignItems:'center',paddingHorizontal:8,paddingVertical:9},
  smallRow:{paddingHorizontal:6},
  capsuleRow:{paddingVertical:6},
  media:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center'},
  artTap:{minHeight:44,alignItems:'center',justifyContent:'center'},
  cover:{backgroundColor:'#222'},
  meta:{flex:1,minWidth:0,marginRight:3},
  openTitle:{justifyContent:'center',minHeight:44},
  titleWithLyrics:{minHeight:23,paddingBottom:4,justifyContent:'flex-end'},
  title:{color:UI.text,fontSize:14.5,fontWeight:'700'},
  artist:{color:UI.text2,fontSize:12.5,marginTop:2},
  lyricTicker:{fontSize:12,fontWeight:'600'},
  ctrlBtn:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  playPill:{width:36,height:36,borderRadius:18,alignItems:'center',justifyContent:'center'},
  playShift:{marginLeft:2},
  progressTrack: {
    height: 2.5,
    backgroundColor: UI.fg(0.12),
    width: '100%',
  },
  progressFill: {
    height: '100%',
  },
}));
