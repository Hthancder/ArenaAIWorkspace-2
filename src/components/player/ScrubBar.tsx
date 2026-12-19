/*
 * HolySic — iOS music player. Based on Mochy Music by realidkroo (GPL-3.0).
 * https://github.com/realidkroo/Mochy-Music
 */
import {lyricRail} from '../../services/lyrics/lyricRail';
import type {LyricLine} from '../../types/music';
import { TouchGuardOverlay } from '../ui/TouchGuard';
import { ScrollLock } from '../../services/ui/scrollLock';
import { beginRail, moveRail, type RailDrag } from './precisionRail';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityActionEvent,
  Animated,
  LayoutChangeEvent,
  PanResponder,
  Platform,
  StyleProp,
  View,
  ViewStyle,
} from 'react-native';

/**
 * A draggable slider in the Apple Music style: touch anywhere on the bar and drag. The bar thickens
 * while held, the value follows the finger 1:1 (it starts from where you touched, so
 * dragging to the very end is easy), and a light haptic marks hitting 0 % or 100 %.
 *
 *  • onChange — live, on every move (volume)
 *  • onCommit — once, on release (seeking: avoids hammering the player with seeks)
 *
 * The pan responder refuses to hand the touch over while dragging, so the player's
 * swipe-down-to-close never steals a scrub. VoiceOver: adjustable, swipe up / down = ±step.
 */
export const ScrubBar: React.FC<{
  value: number;
  onChange?: (v: number) => void;
  onCommit?: (v: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  onScrubCancel?: () => void;
  /** Opt in only when a playback preview can show the change in precision. */
  precision?: { duration: number; setFine: (active:boolean) => void; hint:string };
  lineMap?: {lines:readonly LyricLine[];offset:number;duration:number};
  /** A different recording clock must retire even an ordinary deferred seek. */
  gestureOwner?: string;
  /** Non-interactive editorial markings, drawn below the live fill. */
  decorate?: (width:number)=>React.ReactNode;
  color: string;
  trackColor?: string;
  /** resting track thickness (grows by ~70 % while held) */
  thickness?: number;
  /** show the round thumb (seek bar) */
  thumb?: boolean;
  /** Other end of a selected interval. The editor owns the legal boundary,
   * so a drag past the other end must still show its clamped value. */
  opposite?: number;
  disabled?: boolean;
  haptic?: () => void;
  step?: number;
  accessibilityLabel?: string;
  accessibilityValueText?: string;
  style?: StyleProp<ViewStyle>;
}> = ({
  value,
  onChange,
  onCommit,
  onScrubStart,
  onScrubEnd,
  onScrubCancel,
  precision,
  lineMap,
  gestureOwner,
  decorate,
  color,
  trackColor = 'rgba(255,255,255,0.2)',
  thickness = 5,
  thumb = false,
  opposite,
  disabled = false,
  haptic,
  step = 0.05,
  accessibilityLabel,
  accessibilityValueText,
  style,
}) => {
  const [width, setWidth] = useState(0);
  const marks=React.useMemo(()=>lineMap ? lyricRail(lineMap.lines,lineMap.offset,lineMap.duration,width) : '',
    [lineMap?.lines,lineMap?.offset,lineMap?.duration,width]);
  const [drag, setDrag] = useState<number | null>(null);
  const grow = useRef(new Animated.Value(0)).current;

  // latest props for the (stable) responder callbacks
  const live = useRef({ width, value, onChange, onCommit, onScrubStart, onScrubEnd, onScrubCancel, haptic, precision, gestureOwner });
  live.current = { width, value, onChange, onCommit, onScrubStart, onScrubEnd, onScrubCancel, haptic, precision, gestureOwner };
  const held = useRef(false);
  const seekOrigin=useRef<{key?:string;width:number}|undefined>(undefined);
  const stopWatching = useRef<(() => void) | undefined>(undefined);
  const rail = useRef<{ drag:RailDrag; width:number; duration:number }|undefined>(undefined);
  useEffect(() => () => {
    if (held.current) {
      stopWatching.current?.();
      held.current = false;
      ScrollLock.release();
    }
  }, []);
  const startX = useRef(0);
  const lastEdge = useRef<0 | 1 | null>(null);
  const current = useRef(0);
  const disabledRef = useRef(disabled);
  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  const animate = (to: number) =>
    Animated.spring(grow, {
      toValue: to,
      useNativeDriver: true,
      speed: 28,
      bounciness: 0,
    }).start();

  const ratioAt = (x: number) => {
    const w = live.current.width;
    return w > 0 ? Math.max(0, Math.min(1, x / w)) : 0;
  };

  const update = (r: number) => {
    current.current = r;
    setDrag(r);
    live.current.onChange?.(r);
    const edge = r <= 0.0001 ? 0 : r >= 0.9999 ? 1 : null;
    if (edge !== null && lastEdge.current !== edge) live.current.haptic?.();
    lastEdge.current = edge;
  };

  const finish = (cancelled=false) => {
    if (!held.current) return;
    held.current = false;
    stopWatching.current?.();
    stopWatching.current = undefined;
    rail.current = undefined;
    seekOrigin.current=undefined;
    ScrollLock.release();
    animate(0);
    setDrag(null);
    if ((cancelled||disabledRef.current) && live.current.onScrubCancel) live.current.onScrubCancel();
    else if (!disabledRef.current) live.current.onCommit?.(current.current);
    live.current.onScrubEnd?.();
  };

  // A native interruption / background transition can precede the release.
  // Cancelling a deferred seek must also discard its preview and release the
  // outer scroll lock. Live controls (e.g. volume) keep their prior behavior.
  useLayoutEffect(() => {
    if (disabled && held.current && live.current.onScrubCancel) finish(true);
  }, [disabled]);

  // Rotation, a different clock or losing the visible preview invalidate
  // the original coordinate system. A cancelled preview must never commit.
  useLayoutEffect(() => {
    const currentRail=rail.current, origin=seekOrigin.current;
    if((origin&&(origin.width!==width||origin.key!==gestureOwner)) ||
       (currentRail&&currentRail.duration!==precision?.duration)) finish(true);
  },[width,gestureOwner,precision?.duration]);

  // The responder reads live refs; don't allocate it again on each tick.
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => !disabledRef.current,
      onMoveShouldSetPanResponder: () => !disabledRef.current,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (e) => {
        // children have pointerEvents="none", so locationX is relative to the bar itself
        startX.current = e.nativeEvent.locationX;
        lastEdge.current = null;
        live.current.onScrubStart?.();
        held.current = true;
        ScrollLock.hold();
        animate(1);
        const ratio = ratioAt(startX.current);
        const props = live.current;
        if(props.onScrubCancel)seekOrigin.current={key:props.gestureOwner,width:props.width};
        // Window focus/rotation can end a mouse drag before React Native
        // reports a different layout. Listen only for a pending seek.
        if (Platform.OS==='web' && props.onScrubCancel) {
          const cancel = () => finish(true);
          window.addEventListener('blur', cancel);
          window.addEventListener('resize', cancel);
          stopWatching.current = () => {
            window.removeEventListener('blur', cancel);
            window.removeEventListener('resize', cancel);
          };
        }
        if (props.precision) rail.current = {
          drag:beginRail(ratio), width:props.width, duration:props.precision.duration,
        };
        update(ratio);
      },
      onPanResponderMove: (_e, g) => {
        if (!held.current) return;
        if(seekOrigin.current&&seekOrigin.current.key!==live.current.gestureOwner){finish(true);return;}
        const active = rail.current;
        if (!active) { update(ratioAt(startX.current + g.dx)); return; }
        if (g.numberActiveTouches>1) { finish(true); return; }
        const next = moveRail(active.drag, g.dx, g.dy, active.width, active.duration);
        if (next.fine !== active.drag.fine) {
          live.current.precision?.setFine(next.fine);
          live.current.haptic?.();
        }
        active.drag = next;
        update(next.ratio);
      },
      onPanResponderRelease: () => finish(),
      onPanResponderTerminate: () => finish(true),
    })
  );

  const shown = Math.max(0, Math.min(1, opposite==null ? drag ?? value : value));
  const origin = Math.max(0,Math.min(1,opposite??0));
  // native-driven: the track thickens with scaleY (no layout pass per frame)
  const trackScale = grow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] });
  const thumbScale = grow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] });

  const percent = Math.round(shown * 100);
  const valueText = accessibilityValueText ?? `${percent}%`;
  const adjust = (position: number) => {
    if (disabledRef.current || held.current) return;
    const next = Math.max(0, Math.min(1, position));
    live.current.onChange?.(next);
    live.current.onCommit?.(next);
  };
  const onA11y = ({ nativeEvent }: AccessibilityActionEvent) => {
    if (nativeEvent.actionName === 'increment') adjust(shown + step);
    if (nativeEvent.actionName === 'decrement') adjust(shown - step);
  };
  const webInput = Platform.OS === 'web' ? {
    tabIndex: disabled ? -1 as const : 0 as const,
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': percent,
    'aria-valuetext': valueText,
    onKeyDown(event: React.KeyboardEvent) {
      if (disabled || event.altKey || event.metaKey || event.ctrlKey) return;
      let position: number;
      const increment = event.shiftKey && precision ? 1 / precision.duration : step;
      switch (event.key) {
        case 'ArrowUp':
        case 'ArrowRight': position = shown + increment; break;
        case 'ArrowDown':
        case 'ArrowLeft': position = shown - increment; break;
        case 'Home': position = 0; break;
        case 'End': position = 1; break;
        default: return;
      }
      event.preventDefault();
      event.stopPropagation();
      adjust(position);
    },
  } : {};

  return (
    <View
      {...responder.panHandlers}
      {...webInput}
      collapsable={false}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={precision?.hint}
      accessibilityValue={{ min: 0, max: 100, now: percent, text: valueText }}
      accessibilityState={{disabled}}
      accessibilityActions={disabled ? [] : [{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={disabled ? undefined : onA11y}
      style={[
        {
          // 44 pt touch target (Apple HIG) around a thin bar
          height: 44,
          justifyContent: 'center',
          opacity: disabled ? 0.45 : 1,
        },
        // web preview: a mouse drag must not start a text selection (that would end the gesture)
        Platform.OS === 'web'
          ? ({ userSelect: 'none', cursor: 'pointer', touchAction: 'none' } as any)
          : null,
        style,
      ]}
    >
      {decorate?.(width)}
      {!!marks&&<View testID="lyric-rail" pointerEvents="none" accessible={false} accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants" style={{position:'absolute',top:10,width,height:24}}>
        <Ticks path={marks} width={width} color="#ffffff78"/>
        <View style={{position:'absolute',left:0,top:0,width:width*shown,height:24,overflow:'hidden'}}>
          <Ticks path={marks} width={width} color={color}/>
        </View>
      </View>}
      <Animated.View
        pointerEvents="none"
        style={{
          height: marks?2:thickness,
          borderRadius: 99,
          backgroundColor: marks?"#ffffff36":trackColor,
          overflow: 'hidden',
          transform: [{ scaleY: trackScale }],
        }}
      >
        <View
          style={{
            position: 'absolute',
            left: `${Math.min(origin,shown)*100}%`,
            top: 0,
            bottom: 0,
            width: `${Math.abs(shown-origin)*100}%`,
            borderRadius: 99,
            backgroundColor: color,
          }}
        />
      </Animated.View>
      {opposite!=null&&<View pointerEvents="none"
        style={{position:'absolute',left:`${origin*100}%`,height:18,width:3,borderRadius:2,
          marginLeft:-1.5,backgroundColor:color}}/>}
      {thumb && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: `${shown * 100}%`,
            top: marks?10:15,
            width: marks?5:14,
            height: marks?24:14,
            borderRadius: 7,
            marginLeft: marks?-2.5:-7,
            borderWidth: 1.5,
            borderColor: color,
            backgroundColor: '#fff',
            transform: [{ scale: thumbScale }],
            shadowColor: '#000',
            shadowOpacity: 0.3,
            shadowRadius: 3,
            shadowOffset: { width: 0, height: 1 },
          }}
        />
      )}
      {/* a drag here never scrolls the page / pulls the sheet (iOS) */}
      <TouchGuardOverlay enabled={!disabled} />
    </View>
  );
};

// Reuse both static engravings. Only the clip width changes as the clock moves.
const Ticks=React.memo(function Ticks({width,path,color}:{width:number;path:string;color:string}){
  // Plain volume and live controls do not need the SVG renderer.
  const {default:Svg,Path}=require('react-native-svg') as typeof import('react-native-svg');
  return <Svg width={width} height={24} style={{position:'absolute',left:0,top:0}} accessible={false}>
    <Path d={path} stroke={color} strokeWidth={2.3} strokeLinecap="round" fill="none"/>
  </Svg>;
});
