import type {Track} from '../../types/music';
import type {MotionLevel} from '../../services/ui/sceneMotion';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { reflectionStrength } from '../../services/artwork/sleeveLighting';
import { SleeveLight } from '../ambient/SleeveLight';
import { useAppActive } from '../../services/appActivity';
import { ArtworkImage, useArtworkUri } from '../ArtworkImage';
import { CoverEnding } from '../player/Ending';
import { SleeveFace } from '../player/SleeveFace';
import { useArtworkReveal } from '../player/useArtworkReveal';
import type { EndSurface } from '../../services/playback/ending';
import { useAmbientColors, type AmbientColors } from '../ambient/AmbientLight';
import { useHolySic } from '../../context/HolySicContext';
import { COVER_EFFECTS, CoverEffectSample } from './CoverEffectSample';
import { LowRes } from '../ui/LowRes';
import { Tap } from '../ui/Tap';
import type { DepthState, useCoverDepth } from './useCoverDepth';
import type { CoverEffect } from './coverStage';

// The same projection as Player; only its small parent breathes. A song
// change swaps the sampled light, not the animation or its timing.
const Light = memo(function Light({ colors, level, motion, side, x, y, opacity }: {
  colors: AmbientColors; level: number; motion: boolean; side: number; x: number; y: number;
  opacity?: Animated.AnimatedInterpolation<number>;
}) {
  const visible = useAppActive();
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
      style={[{ position: 'absolute', left: x - side * .38, top: y - side * .235,
        width: side * 1.76, height: side * 1.47 },
      Platform.OS !== 'web' && motion && visible && { transform: [{ scale }] }]}>
      {/* Keep ending opacity on the small native bitmap, not its scaled wrapper. */}
      <LowRes opacity={opacity}>
        <SleeveLight colors={colors} level={level} />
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
  level: number; motion: boolean; revealMotion: boolean; revealLevel?:MotionLevel; trackId: string; recording?:Track; title: string; uri?: string; vi:boolean;
  ending: EndSurface; phase: Animated.Value; onEvidence?:(state:CoverEvidence)=>void;
};
export const FullscreenCover = memo(function FullscreenCover(props: CoverProps) {
  const uri = useArtworkUri(props.uri, props.trackId,props.recording);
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
  effect, side, x, y, depth, trackId, recording, title, uri, vi, accent, colors, ending, phase, revealMotion, revealLevel, reductions,onEvidence,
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
  const floorDepth = Math.round(depth * .91);
  const reflectedHeight = floorDepth * (accent.shown ? 4.85 : 2.18);
  // Match the sleeve edge. Expose a little more of a night photograph, but
  // step a white one down so it never becomes a second competing rectangle.
  const gain = reflectionStrength(colors, light);
  const radius = Math.round(Math.min(19, side * .065));
  const size = { width: side, height: side, borderRadius: radius };
  const image = { source: { uri }, trackId, recording, fallbackSeed: title, accessible: false, style: size, fadeDuration: 0 };
  const missing = !uri || unavailable;
  const settling = ending === 'settle' || ending === 'sleeve' || ending === 'lyric-dim';
  const dim = ending !== 'off';
  const floorOpacity = useMemo(() => Animated.multiply(appearance, reductions.floor), [appearance, reductions.floor]);
  // Keep the latest title and the same geometry throughout a slow cover
  // request. No older photograph is composited below a newly playing song.
  return <>
    {mirror && (
      <Animated.View testID="full-cover-reflection" style={{ position: 'absolute', top: y + side + 2,
        left: x, width: side, height: floorDepth, overflow: 'hidden',
        borderTopLeftRadius:radius, borderTopRightRadius:radius, opacity: dim ? floorOpacity : appearance }}>
        <View style={{ top: (reflectedHeight - side) / 2,
          opacity: accent.shown ? .19 : gain, ...size,
          transform: [{ scaleY: -reflectedHeight / side }] }}>
          <ArtworkImage {...image} onError={() => denyMirror(true)} />
        </View>
        <LinearGradient style={StyleSheet.absoluteFill} colors={['#0000001a', '#00000042', '#0000009c', '#000']}
          locations={[0,.25,.65,1]}/>
      </Animated.View>
    )}
    <Animated.View testID="full-cover-art" style={[{ position: 'absolute', left: x, top: y, ...size, overflow: 'hidden' },
      settling && { transform: [{ scale: reductions.size }], opacity: reductions.sleeve }]}>
      {showMatte && <SleeveFace side={side} waiting id="full-art-wait"/>}
      <Animated.View testID="full-art-image" style={[StyleSheet.absoluteFill,{opacity: appearance,transform:[{scale}]}]}>
        {missing?<SleeveFace side={side} seed={trackId||title} id="full-cover-sleeve"/>:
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

const status: Record<DepthState, [string, string]> = {
  off: ['Khi chủ thể rõ nét', 'For distinct subjects'],
  paused: ['Ưu tiên phát nhạc', 'Prioritizing playback'],
  original: ['Giữ nguyên bìa này', 'Keeping this cover as is'],
  waiting: ['Đang xem bìa…', 'Checking artwork…'],
  active: ['Chủ thể nổi trên nền', 'Subject in front'],
};

// RN Web handles Enter natively but not Space on a radio. Keep arrow travel
// local to this group; the surrounding modal still owns Tab and Escape.
const coverKeys = Platform.OS !== 'web' ? {} : {
  onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 :
      e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step && e.key !== ' ') return;
    const options = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role=radio]'));
    const index = options.indexOf(e.target as HTMLElement);
    if (index < 0) return;
    e.preventDefault();
    if (e.repeat) return;
    const next = options[(index + step + options.length) % options.length];
    next.focus();
    if (next.getAttribute('aria-checked') !== 'true') next.click();
  },
};

export function CoverEffects({vi,selected,choose,done,cancel,follow,changed,accent,maxHeight,depth,toggle,artwork}:{
  depth?: DepthState; toggle: () => void; artwork:CoverKind;
  vi: boolean; selected: CoverEffect; choose: (v: CoverEffect | 'auto') => void;
  done:()=>void;cancel:()=>void;follow:boolean;changed:boolean;accent:string;maxHeight:number;
}) {
  const {darkPalette}=useHolySic();
  const art = useAmbientColors();
  const { fontScale } = useWindowDimensions();
  const followLabel = vi ? 'Theo ánh sáng trình phát' : 'Follow player light';
  const reflection=selected==='mirror'||selected==='both';
  const help=reflection&&artwork==='missing'?
    (vi?'Bài này chưa có ảnh bìa để phản chiếu. Có thể lưu để dùng cho bìa khác.':'No artwork to reflect on this track. You can save the effect for other covers.') :
    reflection&&artwork==='failed' ?
    (vi?'Chưa tải được ảnh bìa bài này. Có thể lưu để dùng cho bìa khác.':'The artwork did not load. You can save the effect for other covers.') :
    reflection&&artwork==='loading' ?
    (vi?'Phản chiếu sẽ hiện khi ảnh bìa tải xong.':'The reflection appears once the artwork loads.') :
    reflection&&artwork==='vector' ?
    (vi?'Kiểu bìa này không phản chiếu. Có thể lưu để dùng cho bìa khác.':'This type of artwork cannot reflect. You can save the effect for other covers.') :
    selected==='off'?(vi?'Giữ hình bìa, không thêm hiệu ứng nền.':'Keep the artwork without backdrop effects.'):
    selected==='light'?(vi?'Màu bìa lan nhẹ ra xung quanh.':'A soft pool of color around the artwork.'):
    selected==='mirror'?(vi?'Phản chiếu nhẹ bên dưới ảnh bìa đã tải.':'A soft reflection beneath loaded artwork.'):
    (vi?'Tỏa ánh màu và phản chiếu khi có ảnh bìa.':'Color and reflection when artwork is available.');
  return (
    <View testID="full-cover-effects" style={[styles.tray, { maxHeight }]}>
        <View style={styles.header}>
          <Tap testID="full-effects-cancel" accessibilityRole="button"
            accessibilityLabel={vi?'Hủy bản thử':'Discard preview'} onPress={cancel} style={styles.cancel}>
            <Ionicons name="close" size={20} color="#ddd"/>
          </Tap>
          <View style={styles.headerCopy}>
            <Text accessibilityRole="header" style={styles.heading}>{vi?'Hiệu ứng bìa':'Cover effects'}</Text>
            {changed&&<Text accessibilityLiveRegion="polite" style={styles.previewState}>
              {vi?'Xem thử · chưa lưu':'Preview · not saved'}
            </Text>}
          </View>
          <Tap testID="full-effects-done" accessibilityRole="button" onPress={done}
            accessibilityHint={changed?(vi?'Lưu hiệu ứng và đóng':'Save effects and close'):undefined} style={styles.done}>
            <Text style={[styles.label,{color:accent,fontSize:15}]}>{vi?'Xong':'Done'}</Text>
          </Tap>
        </View>
      <ScrollView bounces={false} contentContainerStyle={styles.menuBody}>
        <View {...coverKeys} accessibilityRole="radiogroup" accessibilityLabel={vi ? 'Nền toàn màn hình' : 'Full-screen backdrop'}>
          <View style={styles.options}>
            {COVER_EFFECTS.map(([id, vn, en]) => {
              const active = !follow && id === selected;
              const label = id === 'off' && depth ? (vi ? 'Tắt nền' : 'No backdrop') : (vi ? vn : en);
              return (
                <Tap key={id} testID={'full-option-' + id} accessibilityRole="radio" feedback="opacity"
                  accessibilityLabel={label} accessibilityState={{ checked: active }} aria-checked={active}
                  onPress={() => choose(id)} style={[styles.item, fontScale > 1.3 && { flexBasis: 95 },
                    active && { backgroundColor: accent + '16', borderColor: accent }]}>
                  <CoverEffectSample testID="full-effect-preview" art={art}
                    glow={id === 'light' || id === 'both'} reflection={id === 'mirror' || id === 'both'}/>
                  {active && <View style={[styles.check, { backgroundColor: accent }]}>
                    <Ionicons name="checkmark" size={13} color={darkPalette.onAccent}/>
                  </View>}
                  <Text style={[styles.label, active && { color: accent }]}>{label}</Text>
                </Tap>
              );
            })}
          </View>
          <Tap testID="full-option-auto" accessibilityRole="radio" feedback="opacity"
            accessibilityLabel={followLabel} accessibilityState={{ checked: follow }} aria-checked={follow}
            onPress={() => choose('auto')} style={styles.follow}>
            <Ionicons name={follow ? 'checkmark-circle' : 'ellipse-outline'} size={20}
              color={follow ? accent : '#999'}/>
            <Text style={styles.followLabel}>{followLabel}</Text>
            {follow && <Text style={[styles.depthMode, { color: accent }]}>
              {selected === 'both' ? (vi ? 'Cả hai' : 'Both') : (vi ? 'Tắt' : 'Off')}
            </Text>}
          </Tap>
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
  check: { position: 'absolute', top: 4, right: 3, width: 17, height: 17,
    borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  follow: { minHeight: 44, gap: 7, alignItems: 'center', flexDirection: 'row', paddingHorizontal: 4, marginTop: 3 },
  followLabel: { color: '#eee', flex: 1, fontSize: 14, fontWeight: '600' },
  help: { color:'#cdc3d1', fontSize:12, lineHeight:17, marginHorizontal:4 },
  rim: { borderColor: 'rgba(255,255,255,0.14)', borderWidth: StyleSheet.hairlineWidth },
  tray: { width: '100%', maxWidth: 440, backgroundColor:'rgba(19,19,21,.97)',borderRadius:16,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,.18)', overflow: 'hidden' },
  menuBody: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 12 },
  header:{flexDirection:'row',alignItems:'center',paddingHorizontal:7,paddingVertical:3,gap:4,
    borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#ffffff23'},
  headerCopy:{flex:1,minWidth:0,paddingVertical:4},
  heading:{color:'#fff',fontSize:16,fontWeight:'700'},
  previewState:{color:'#d1cfd4',fontSize:11.5,marginTop:2},
  cancel:{width:44,minHeight:44,alignItems:'center',justifyContent:'center',borderRadius:9},
  done:{minHeight:44,minWidth:44,maxWidth:'36%',alignItems:'center',justifyContent:'center'},

  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  item: { flexGrow: 1, flexBasis: 48, minWidth: 44, maxWidth: '100%', minHeight: 78, gap: 5,
    ...(Platform.OS === 'web' ? { minWidth: 'min-content' } as object : {}),
    paddingTop: 3, paddingHorizontal: 2, paddingBottom: 6, borderRadius: 12, borderColor: 'transparent',
    borderWidth: 1.5, backgroundColor:'#ffffff08' },
  label: { color: '#eee', fontSize: 12, fontWeight: '600', textAlign: 'center', maxWidth: '100%' },
});
