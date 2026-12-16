import type {MotionLevel} from '../../services/ui/sceneMotion';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { useAppActive } from '../../services/appActivity';
import { ArtworkImage, useArtworkUri } from '../ArtworkImage';
import { CoverEnding } from '../player/Ending';
import { SleeveFace } from '../player/SleeveFace';
import { useArtworkReveal } from '../player/useArtworkReveal';
import type { EndSurface } from '../../services/playback/ending';
import type { AmbientColors } from '../ambient/AmbientLight';
import { LowRes } from '../ui/LowRes';
import { Tap } from '../ui/Tap';
import type { DepthState, useCoverDepth } from './useCoverDepth';
import type { CoverEffect } from './coverStage';

// Reuse the player's sampled corner colours. No second analyser, full-screen image
// blur, pixel reads or JS animation loop. Two low-res light pools give the
// sleeve a key and a bounce; they fade before the neighboring lyric lane.
let lightSerial=0;
const Light = memo(function Light({ colors, level, motion, side, x, y, opacity }: {
  colors: AmbientColors; level: number; motion: boolean; side: number; x: number; y: number;
  opacity?: Animated.AnimatedInterpolation<number>;
}) {
  const visible = useAppActive();
  const [tag]=useState(()=>++lightSerial);
  const box = useRef<View>(null);
  const phase = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!motion || !visible) return;
    if (Platform.OS === 'web') {
      const el = box.current as unknown as HTMLElement | null;
      const anim = el?.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.045)' }],
        { duration: 5800, easing: 'ease-in-out', iterations: Infinity, direction: 'alternate' });
      return () => anim?.cancel();
    }
    // Bake both easing curves into native timing's frame table. Native-driver
    // interpolation supports ranges but does not accept an easing function.
    const ease = Easing.inOut(Easing.sin);
    const cycle = Animated.loop(Animated.timing(phase, {
      toValue: 1, duration: 11600,
      easing: t => t < .5 ? ease(t * 2) / 2 : (1 + ease(t * 2 - 1)) / 2,
      useNativeDriver: true, isInteraction: false,
    }));
    cycle.start();
    return () => { cycle.stop(); phase.setValue(0); };
  }, [motion, visible, phase]);
  const scale = useMemo(() => phase.interpolate({
    inputRange: [0, .5, 1], outputRange: [1, 1.045, 1],
  }), [phase]);
  return (
    <Animated.View ref={box} testID="full-cover-light"
      style={[{ position: 'absolute', left: x - side * .51, top: y - side * .37,
        width: side * 2.02, height: side * 1.60 },
      Platform.OS !== 'web' && motion && visible && { transform: [{ scale }] }]}>
      {/* Keep ending opacity on the small native bitmap, not its scaled wrapper. */}
      <LowRes opacity={opacity}>
        <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
          <Defs>
            <RadialGradient id={'key'+tag} cx="50%" cy="50%" rx="50%" ry="50%" fx="50%" fy="50%">
              <Stop offset="0" stopColor={colors.corners[1]} stopOpacity={Math.min(1,level*.96)}/>
              <Stop offset=".45" stopColor={colors.corners[1]} stopOpacity={Math.min(1,level*.59)}/>
              <Stop offset=".82" stopColor={colors.corners[1]} stopOpacity={level*.075}/>
              <Stop offset=".96" stopColor={colors.corners[1]} stopOpacity={0}/>
              <Stop offset="1" stopColor={colors.corners[1]} stopOpacity={0}/>
            </RadialGradient>
            <RadialGradient id={'fill'+tag} cx="50%" cy="50%" rx="50%" ry="50%" fx="50%" fy="50%">
              <Stop offset="0" stopColor={colors.corners[2]} stopOpacity={Math.min(1,level*.79)}/>
              <Stop offset=".44" stopColor={colors.corners[2]} stopOpacity={Math.min(1,level*.45)}/>
              <Stop offset=".82" stopColor={colors.corners[2]} stopOpacity={level*.075}/>
              <Stop offset=".96" stopColor={colors.corners[2]} stopOpacity={0}/>
              <Stop offset="1" stopColor={colors.corners[2]} stopOpacity={0}/>
            </RadialGradient>
          </Defs>
          <Ellipse cx="49" cy="40" rx="50" ry="40" fill={'url(#key'+tag+')'}/>
          <Ellipse cx="47" cy="63" rx="48" ry="39" fill={'url(#fill'+tag+')'}/>
        </Svg>
      </LowRes>
    </Animated.View>
  );
});

// Only the visible, decoded artwork can admit a reflection. The placeholder is
// useful as an album sleeve but is not a second lamp or a floor photograph.
let sleeveSerial = 0;
export type CoverEvidence = 'ready' | 'failed';
export type CoverKind = 'missing' | 'vector' | 'loading' | CoverEvidence;

type CoverProps = {
  accent: ReturnType<typeof useCoverDepth>;
  effect: CoverEffect; depth: number; side: number; x: number; y: number; colors: AmbientColors;
  level: number; motion: boolean; revealMotion: boolean; revealLevel?:MotionLevel; trackId: string; title: string; uri?: string; vi:boolean;
  ending: EndSurface; phase: Animated.Value; onEvidence?:(state:CoverEvidence)=>void;
};
export const FullscreenCover = memo(function FullscreenCover(props: CoverProps) {
  const uri = useArtworkUri(props.uri, props.trackId);
  // Only the art sleeve resets on an exact source or recording change. The
  // light stays under it, so a queue change doesn't restart its breathing.
  const key = useMemo(() => ++sleeveSerial, [uri, props.trackId]);
  const { colors, level, motion, side, x, y, phase, effect } = props;
  const light = effect === 'light' || effect === 'both';
  const dim = props.ending !== 'off';
  const reductions = useMemo(() => ({
    light: phase.interpolate({ inputRange: [0, .55, 1], outputRange: [1, .89, .50] }),
    floor: phase.interpolate({ inputRange: [0, .65, 1], outputRange: [1, .56, .15] }),
    sleeve: phase.interpolate({ inputRange: [0, .34, 1], outputRange: [1, .98, .56] }),
    size: phase.interpolate({ inputRange: [0, 1], outputRange: [1, .965] }),
  }), [phase]);
  return <View testID="full-cover-stage" pointerEvents="none" accessible={false}
    accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
    {light && <Light {...{ colors, level, motion, side, x, y }} opacity={dim ? reductions.light : undefined} />}
    <Sleeve key={key} {...props} uri={uri} reductions={reductions} />
  </View>;
});

type Dim = {
  floor: Animated.AnimatedInterpolation<number>;
  sleeve: Animated.AnimatedInterpolation<number>;
  size: Animated.AnimatedInterpolation<number>;
};
function Sleeve({
  effect, side, x, y, depth, trackId, title, uri, vi, accent, ending, phase, revealMotion, revealLevel, reductions,onEvidence,
}: CoverProps & { reductions: Dim;uri:string }) {
  const {ready,unavailable,showMatte,appearance,scale,loaded,failed}=useArtworkReveal({
    uri,motion:revealMotion,level:revealLevel,
    reportLoaded:()=>{accent.onLoad?.();onEvidence?.('ready');},
    reportFailed:()=>{accent.onError?.();onEvidence?.('failed');},
  });
  const [mirrorFailed, denyMirror] = useState(false);
  const light = effect === 'light' || effect === 'both';
  const mirror = ready && !mirrorFailed && depth > 0 && (effect === 'mirror' || effect === 'both');
  // Just the lower part of the same crop; detailed covers shouldn't show two
  // faces or repeated text. Bounce no extra passes off the tinted artwork.
  const floorDepth = Math.round(depth*.80);
  const reflectedHeight = floorDepth * (accent.shown ? 4.85 : 3.22);
  const floorInset = Math.round(side*.055);
  const radius = Math.round(Math.min(19, side * .065));
  const size = { width: side, height: side, borderRadius: radius };
  const image = { source: { uri }, trackId, fallbackSeed: title, accessible: false, style: size, fadeDuration: 0 };
  const missing = !uri || unavailable;
  const settling = ending === 'settle' || ending === 'sleeve' || ending === 'lyric-dim';
  const dim = ending !== 'off';
  const floorOpacity = useMemo(() => Animated.multiply(appearance, reductions.floor), [appearance, reductions.floor]);
  // Keep the latest title and the same geometry throughout a slow cover
  // request. No older photograph is composited below a newly playing song.
  return <>
    {mirror && (
      <Animated.View testID="full-cover-reflection" style={{ position: 'absolute', top: y + side + 4,
        left: x+floorInset, width: side-2*floorInset, height: floorDepth, overflow: 'hidden',
        borderRadius:radius+3, opacity: dim ? floorOpacity : appearance }}>
        <View style={{ left:-floorInset, top: (reflectedHeight - side) / 2,
          opacity: accent.shown ? .19 : light ? .37 : .47, ...size,
          transform: [{ scaleY: -reflectedHeight / side }] }}>
          <ArtworkImage {...image} onError={() => denyMirror(true)} />
        </View>
        <LinearGradient style={StyleSheet.absoluteFill} colors={['#0000004a', '#0000003f', '#000000d8', '#000']}
          locations={[0,.17,.70,1]}/>
      </Animated.View>
    )}
    <Animated.View testID="full-cover-art" style={[{ position: 'absolute', left: x, top: y, ...size, overflow: 'hidden' },
      settling && { transform: [{ scale: reductions.size }], opacity: reductions.sleeve }]}>
      {showMatte && <SleeveFace side={side} title={title} vi={vi} waiting id="full-art-wait"/>}
      <Animated.View testID="full-art-image" style={[StyleSheet.absoluteFill,{opacity: appearance,transform:[{scale}]}]}>
        {missing?<SleeveFace side={side} title={title} vi={vi} id="full-cover-sleeve"/>:
          <ArtworkImage key={accent.artworkKey} {...image} onLoad={loaded} onError={failed} />}
        {!missing&&!!accent.overlay && (
          <Image key={accent.artworkKey} testID="full-cover-accent" source={{ uri: accent.overlay }} accessible={false}
            onLoad={accent.overlayLoaded} onError={accent.overlayFailed} fadeDuration={0} style={[StyleSheet.absoluteFill, size]} />
        )}
      </Animated.View>
      {dim && !settling && <CoverEnding value={phase} effect={ending} sheet />}
      <View style={[StyleSheet.absoluteFill, styles.rim, { borderRadius: radius }]} />
    </Animated.View>
  </>;
}

const options = [
  ['off', 'Tắt', 'Off'],
  ['light', 'Ánh sáng', 'Light'],
  ['mirror', 'Phản chiếu', 'Reflection'],
  ['both', 'Cả hai', 'Both'],
] as const;

function EffectSwatch({effect,accent}:{effect:CoverEffect;accent:string}) {
  const lit=effect==='light'||effect==='both';
  const reflected=effect==='mirror'||effect==='both';
  return <View testID="full-effect-preview" pointerEvents="none" accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" style={styles.swatch}>
    {lit&&<LinearGradient style={styles.swatchGlow} colors={[accent+'10',accent+'73',accent+'10']}
      start={{x:0,y:.12}} end={{x:1,y:.84}}/>}
    <View style={[styles.swatchCover,lit&&{borderColor:accent+'ad'}]}>
      <View style={styles.swatchStripe}/>
    </View>
    {reflected&&<LinearGradient style={styles.swatchFloor} colors={['#aa9eaea9','#a69dbd00']}/>}
  </View>;
}

const status: Record<DepthState, [string, string]> = {
  off: ['Khi chủ thể rõ nét', 'For distinct subjects'],
  paused: ['Ưu tiên phát nhạc', 'Prioritizing playback'],
  original: ['Giữ nguyên bìa này', 'Keeping this cover as is'],
  waiting: ['Đang xem bìa…', 'Checking artwork…'],
  active: ['Chủ thể nổi trên nền', 'Subject in front'],
};

export function CoverEffects({ vi, selected, choose, done, accent, maxHeight, depth, toggle, artwork }: {
  depth?: DepthState; toggle: () => void; artwork:CoverKind;
  vi: boolean; selected: CoverEffect; choose: (v: CoverEffect) => void;
  done: () => void; accent: string; maxHeight: number;
}) {
  const reflection=selected==='mirror'||selected==='both';
  const help=reflection&&artwork==='missing'?
    (vi?'Bài này chưa có ảnh bìa để phản chiếu. Lựa chọn vẫn được giữ.':'No artwork to reflect on this track. Your choice is kept.') :
    reflection&&artwork==='failed' ?
    (vi?'Chưa tải được ảnh bìa bài này. Lựa chọn vẫn được giữ.':'The artwork did not load. Your choice is kept.') :
    reflection&&artwork==='loading' ?
    (vi?'Phản chiếu sẽ hiện khi ảnh bìa tải xong.':'The reflection appears once the artwork loads.') :
    reflection&&artwork==='vector' ?
    (vi?'Kiểu bìa này không phản chiếu. Lựa chọn vẫn được giữ.':'This type of artwork cannot be reflected. Your choice is kept.') :
    selected==='off'?(vi?'Giữ hình bìa, không thêm hiệu ứng nền.':'Keep the artwork without backdrop effects.'):
    selected==='light'?(vi?'Màu bìa lan nhẹ ra xung quanh.':'A soft pool of color around the artwork.'):
    selected==='mirror'?(vi?'Phản chiếu nhẹ bên dưới ảnh bìa đã tải.':'A soft reflection beneath loaded artwork.'):
    (vi?'Tỏa ánh màu và phản chiếu khi có ảnh bìa.':'Color and reflection when artwork is available.');
  return (
    <View testID="full-cover-effects" style={[styles.tray, { maxHeight }]}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.heading}>{vi ? 'Hiệu ứng bìa' : 'Cover effects'}</Text>
          <Tap accessibilityRole="button" onPress={done} hitSlop={4} style={styles.done}>
            <Text style={[styles.label, { color: accent, fontSize: 15 }]}>{vi ? 'Xong' : 'Done'}</Text>
          </Tap>
        </View>
      <ScrollView bounces={false} contentContainerStyle={styles.menuBody}>
        <View accessibilityRole="radiogroup" accessibilityLabel={vi ? 'Nền toàn màn hình' : 'Full-screen backdrop'}
          style={styles.options}>
          {options.map(([id, vn, en]) => {
            const active = id === selected;
            const label = id === 'off' && depth ? (vi ? 'Tắt nền' : 'No backdrop') : (vi ? vn : en);
            return (
              <Tap key={id} testID={'full-option-' + id} accessibilityRole="radio"
                accessibilityLabel={label} accessibilityState={{ checked: active }} aria-checked={active}
                onPress={() => choose(id)} style={[styles.item, active && {
                  backgroundColor: accent + '16', borderColor: accent + '80',
                }]}>
                <EffectSwatch effect={id} accent={active?accent:'#bbb1c8'}/>
                <Text style={[styles.label, active && { color: accent }]}>{label}</Text>
              </Tap>
            );
          })}
        </View>
        <Text testID="full-effect-help" accessibilityLiveRegion="polite" style={styles.help}>{help}</Text>
        {depth && (
          <Tap testID="full-depth" feedback="opacity" accessibilityRole="switch"
            accessibilityLabel={vi ? 'Bìa nổi' : 'Cover depth'}
            accessibilityHint={status[depth][vi ? 0 : 1]}
            accessibilityState={{ checked: depth !== 'off' }} aria-checked={depth !== 'off'}
            onPress={toggle} style={styles.depth}>
            <View style={{ flex: 1 }}>
              <Text style={styles.depthTitle}>{vi ? 'Bìa nổi' : 'Cover depth'}</Text>
              <Text testID="full-depth-status" accessibilityLiveRegion="polite" style={styles.caption}>{status[depth][vi ? 0 : 1]}</Text>
            </View>
            <Text style={[styles.depthMode, depth !== 'off' && { color: accent }]}>
              {depth === 'off' ? (vi ? 'Tắt' : 'Off') : (vi ? 'Tự động' : 'Auto')}
            </Text>
            <Ionicons name={depth === 'off' ? 'ellipse-outline' : 'checkmark-circle'}
              size={21} color={depth === 'off' ? '#999' : accent} />
          </Tap>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  depth: { marginTop: 9, paddingTop: 9, paddingHorizontal: 7, minHeight: 53, flexDirection: 'row',
    gap: 8, alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#ffffff23' },
  depthTitle: { color: '#fff', fontSize: 15, fontWeight: '600' },
  depthMode: { color: '#ccc', maxWidth: '37%', fontSize: 13, fontWeight: '600', textAlign: 'right' },
  caption: { color: '#b9b9bf', fontSize: 12, marginTop: 2 },
  swatch:{width:47,height:32,alignItems:'center',justifyContent:'center',overflow:'hidden'},
  swatchGlow:{position:'absolute',top:0,left:0,right:0,height:28,borderRadius:9},
  swatchCover:{position:'absolute',top:3,width:22,height:21,borderRadius:4,borderWidth:StyleSheet.hairlineWidth,
    borderColor:'#ffffff5f',backgroundColor:'#24212d',overflow:'hidden'},
  swatchStripe:{position:'absolute',top:11,left:-5,right:-4,height:14,backgroundColor:'#736b7c',transform:[{rotate:'-24deg'}]},
  swatchFloor:{position:'absolute',top:25,height:7,width:17,borderRadius:3},
  help:{color:'#cdc3d1',fontSize:12,lineHeight:17,marginHorizontal:3,marginTop:8,textAlign:'center'},
  rim: { borderColor: 'rgba(255,255,255,0.14)', borderWidth: StyleSheet.hairlineWidth },
  tray: { width: '100%', maxWidth: 440, backgroundColor: 'rgba(19,19,21,.97)', borderRadius: 23,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,.18)', overflow: 'hidden' },
  menuBody: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 12 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 4,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ffffff23', gap: 6 },
  heading: { color: '#fff', fontSize: 17, fontWeight: '700', flex: 1, paddingVertical: 10 },
  done: { minHeight: 44, minWidth: 48, maxWidth: '42%', alignItems: 'flex-end', justifyContent: 'center' },
  options: { flexDirection: 'row', gap: 3 },
  item: { flex: 1, minHeight: 78, gap: 6, justifyContent: 'center', alignItems: 'center',
    paddingVertical: 9, borderRadius: 14, borderColor: 'transparent', borderWidth: 1 },
  label: { color: '#eee', fontSize: 12, fontWeight: '600', textAlign: 'center' },
});
