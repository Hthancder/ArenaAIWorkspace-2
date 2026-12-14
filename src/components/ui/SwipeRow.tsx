// iOS list swipe actions (UITableView / Mail): drag a row sideways and its buttons come out from
// under it, glued to the row's edge. Let go past halfway and the row stays open on its buttons —
// tap one, or tap the row to close it. Keep pulling (a full swipe) and the outermost action grows
// over the others with a tick: let go and it runs. Only one row is open at a time; touching
// another row closes it. Everything moves on the native driver (no JS per frame).
//
//   leading  → revealed by swiping right; leading[0] sits at the screen edge, the full-swipe one
//   trailing → revealed by swiping left;  trailing[0] sits at the screen edge, the full-swipe one

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';

export interface SwipeAction {
  key: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  /** Optional short caption for compact previews; keep the full accessible name. */
  shortLabel?: string;
  /** system colour of the button (Mail: red delete, orange flag, blue…) */
  color: string;
  onPress: () => void;
  /** deletes the row: a full swipe slides it away before running */
  destructive?: boolean;
}

/** width of one button */
const BTN = 78;
/** how far a full swipe must reach (share of the row) */
const FULL_SHARE = 0.58;
/** iOS-like settle: quick, no bounce */
const SPRING = { stiffness: 380, damping: 36, mass: 1, useNativeDriver: true } as const;

// ── one open row at a time ──
let openRow: { id: number; close: () => void } | null = null;
let nextId = 1;
let lastSwipeAt = 0;
/** a swipe just ended: callers ignore the tap the browser / Pressable may still deliver */
export const swipedRecently = () => Date.now() - lastSwipeAt < 420;
export const closeOpenSwipeRow = () => {
  openRow?.close();
  openRow = null;
};
/** the row a touch began in (set as the touch bubbles up through it) */
let touchedRow = 0;
/** root onTouchStart: a touch that began outside the open row closes it */
export const swipeTouchOutside = () => {
  if (openRow && touchedRow !== openRow.id) {
    lastSwipeAt=Date.now();
    closeOpenSwipeRow();
  }
  touchedRow = 0;
};

// overflow:hidden still lets a browser scroll a clipped action into view
// while focus is moving during a page push. Only a real swipe should reveal it.
const webGestureStyle = Platform.OS === 'web' ? {
  userSelect: 'none', touchAction: 'pan-y',
  ...(typeof CSS !== 'undefined' && CSS.supports?.('overflow', 'clip') ? { overflow: 'clip' } : {}),
} as object : null;

export const SwipeRow: React.FC<{
  leading?: SwipeAction[];
  trailing?: SwipeAction[];
  /** a long pull runs the outermost action (default on) */
  fullSwipe?: boolean;
  /** Optional guards for recyclable rows. Replacing either the list or its action
   * mapping must dismiss the old buttons, never move a new command under a finger. */
  owner?: object;
  liveOwner?: React.RefObject<object | undefined>;
  /** Current occurrence, read lazily to avoid rerendering every list on song changes. */
  readTurn?:()=>string;
  identity?: string;
  intent?: string;
  onChanged?: (list:boolean)=>void;
  closeLabel?: string;
  disabled?: boolean;
  /** corner radius the buttons follow (match the row) */
  radius?: number;
  /** vertical inset of the buttons (match the row's own margin) */
  inset?: number;
  haptic?: (k: 'light' | 'medium' | 'selection') => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}> = ({
  leading = [],
  trailing = [],
  fullSwipe = true,
  owner,liveOwner,identity,intent,readTurn,onChanged,closeLabel='Close',
  disabled,
  radius = 14,
  inset = 2,
  haptic,
  style,
  children,
}) => {
  const id = useRef(nextId++).current;
  const x = useRef(new Animated.Value(0)).current;
  // 0 → 1 while a full swipe is armed: the edge action covers the others
  const full = useRef(new Animated.Value(0)).current;
  const [w, setW] = useState(0);
  const [open, setOpen] = useState<0 | 1 | -1>(0);
  const st = useRef({ open: 0 as 0 | 1 | -1, armed: 0, w: 0, lead: 0, trail: 0 });
  const leadW = leading.length * BTN;
  const trailW = trailing.length * BTN;
  st.current.w = w;
  st.current.lead = leadW;
  st.current.trail = trailW;
  const live = useRef({ leading, trailing, fullSwipe, disabled, haptic });
  live.current = { leading, trailing, fullSwipe, disabled, haptic };

  const active=useRef(false);
  const stale=useRef(false);
  const turn=useRef<string|undefined>(undefined);
  const turnSource=useRef(readTurn);
  turnSource.current=readTurn;
  const startTurn=()=>{
    if(!st.current.open&&!active.current)turn.current=turnSource.current?.();
  };
  const awake=useRef<{remove:()=>void}|null>(null);
  const settle = (to: 0 | 1 | -1) => {
    if(to===0){awake.current?.remove();awake.current=null;}
    st.current.open = to;
    setOpen(to);
    if (to !== 0) {
      if (openRow && openRow.id !== id) openRow.close();
      openRow = { id, close: () => settle(0) };
    } else if (openRow?.id === id) {
      openRow = null;
    }
    Animated.spring(x, {
      toValue: to === 1 ? st.current.lead : to === -1 ? -st.current.trail : 0,
      ...SPRING,
    }).start();
  };
  const arm = (dir: number) => {
    if (dir === st.current.armed) return;
    st.current.armed = dir;
    if (dir !== 0) live.current.haptic?.('medium');
    Animated.timing(full, {
      toValue: dir !== 0 ? 1 : 0,
      duration: 160,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };
  const invalidate=()=>{
    stale.current=true;
    lastSwipeAt=Date.now();
    arm(0);settle(0);
  };
  const changedTurn=()=>{
    if(!turnSource.current||turn.current===turnSource.current())return false;
    invalidate();onChanged?.(false);return true;
  };
  const previous=useRef({owner,identity,intent,w,disabled});
  React.useLayoutEffect(()=>{
    const last=previous.current;
    previous.current={owner,identity,intent,w,disabled};
    if(identity===undefined||(!active.current&&!st.current.open)||stale.current)return;
    const changed=last.owner!==owner||last.identity!==identity;
    if(changed||last.intent!==intent||last.w!==w||disabled){
      invalidate();
      if(changed||last.intent!==intent)onChanged?.(changed);
    }
  },[owner,identity,intent,w,disabled]);
  const run = (a: SwipeAction, dir: 1 | -1) => {
    if(stale.current||changedTurn())return;
    awake.current?.remove();awake.current=null;
    lastSwipeAt = Date.now();
    if (openRow?.id === id) openRow = null;
    st.current.open = 0;
    setOpen(0);
    if (a.destructive) {
      // slide away, then the list drops the row
      Animated.timing(x, {
        toValue: dir * (st.current.w + 40),
        duration: 200,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }).start(() => {
        a.onPress();
        // the row may be recycled for the next item: come back quietly
        setTimeout(() => {
          x.setValue(0);
          full.setValue(0);
        }, 60);
      });
      return;
    }
    a.onPress();
    Animated.spring(x, { toValue: 0, ...SPRING }).start(() => full.setValue(0));
  };

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => {
        const L = live.current;
        if (L.disabled||g.numberActiveTouches>1) return false;
        if(identity!==undefined&&g.dx>0&&g.moveX-g.dx<32)return false;
        if (Math.abs(g.dx) < 12 || Math.abs(g.dx) < Math.abs(g.dy) * 1.8) return false;
        const o = st.current.open;
        return g.dx > 0 ? L.leading.length > 0 || o === -1 : L.trailing.length > 0 || o === 1;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        active.current=true;stale.current=false;
        if(identity!==undefined&&!awake.current){
          awake.current=AppState.addEventListener('change',state=>{if(state!=='active')invalidate();});
        }
        lastSwipeAt = Date.now();
        if (openRow && openRow.id !== id) {
          openRow.close();
          openRow = null;
        }
        x.stopAnimation();
        st.current.armed = 0;
      },
      onPanResponderMove: (_e, g) => {
        if(stale.current)return;
        if(g.numberActiveTouches>1){invalidate();return;}
        const { open: o, lead, trail, w: rw } = st.current;
        const L = live.current;
        let v = (o === 1 ? lead : o === -1 ? -trail : 0) + g.dx;
        // nothing on that side: a stiff little give, like a table row without actions
        if (v > 0 && !L.leading.length) v *= 0.12;
        if (v < 0 && !L.trailing.length) v *= 0.12;
        // past the row's width: rubber band
        const lim = rw || 360;
        if (Math.abs(v) > lim) v = Math.sign(v) * (lim + (Math.abs(v) - lim) * 0.25);
        x.setValue(v);
        const fullAt = Math.max((v > 0 ? lead : trail) + 56, lim * FULL_SHARE);
        arm(L.fullSwipe && Math.abs(v) >= fullAt && (v > 0 ? lead : trail) > 0 ? Math.sign(v) : 0);
      },
      onPanResponderRelease: (_e, g) => {
        active.current=false;
        if(stale.current||changedTurn()){lastSwipeAt=Date.now();settle(0);return;}
        lastSwipeAt = Date.now();
        const { open: o, lead, trail, armed } = st.current;
        const L = live.current;
        if (armed > 0 && L.leading[0]) {
          arm(0);
          return run(L.leading[0], 1);
        }
        if (armed < 0 && L.trailing[0]) {
          arm(0);
          return run(L.trailing[0], -1);
        }
        arm(0);
        const v = (o === 1 ? lead : o === -1 ? -trail : 0) + g.dx;
        if (lead && (v > lead / 2 || (v > 16 && g.vx > 0.45))) return settle(1);
        if (trail && (v < -trail / 2 || (v < -16 && g.vx < -0.45))) return settle(-1);
        settle(0);
      },
      onPanResponderTerminate: () => {
        active.current=false;lastSwipeAt=Date.now();
        arm(0);
        settle(0);
      },
    })
  ).current;

  // unmounting while open
  useEffect(
    () => () => {
      awake.current?.remove();
      if (active.current || openRow?.id === id) {
        lastSwipeAt = Date.now();
        // Passive cleanup follows the parent's layout commit. Leaving a page
        // clears its owner, while filtering/virtualizing keeps the same list.
        const current = liveOwner?.current;
        if (!stale.current && current && previous.current.owner !== current) {
          stale.current = true;
          onChanged?.(true);
        }
      }
      if (openRow?.id === id) openRow = null;
    },
    [id]
  );

  const fullOpacity = full;
  const button = (a: SwipeAction, dir: 1 | -1, i: number) => (
    <Pressable
      key={a.key}
      // Clipping and pointerEvents alone still let Tab reach a concealed action.
      tabIndex={open === dir ? 0 : -1}
      onPress={() => { if (open === dir && st.current.open === dir && !disabled) run(a, dir); }}
      style={[
        styles.btn,
        { backgroundColor: a.color },
        // the outermost button reaches past the screen edge (seen when pulled further)
        i === 0 &&
          (dir === 1
            ? { width: BTN + w, paddingLeft: w, marginLeft: -w }
            : { width: BTN + w, paddingRight: w, marginRight: -w }),
      ]}
      accessibilityRole="button"
      accessibilityLabel={a.label}
    >
      <View style={styles.btnInner}>
        <Ionicons name={a.icon} size={21} color="#FFFFFF" />
        <Text numberOfLines={1} style={styles.btnText}>
          {a.shortLabel??a.label}
        </Text>
      </View>
    </Pressable>
  );

  const hasActions = leading.length > 0 || trailing.length > 0;
  if (!hasActions) return <View style={style}>{children}</View>;
  const shape = { borderRadius: radius, top: inset, bottom: inset };
  return (
    <View
      style={[
        styles.wrap,
        webGestureStyle,
        style,
      ]}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      onPointerDown={()=>{
        startTurn();
        if(Platform.OS==='web'&&openRow&&openRow.id!==id){lastSwipeAt=Date.now();closeOpenSwipeRow();}
      }}
      onTouchStart={() => {
        startTurn();
        touchedRow = id;
      }}
      {...pan.panHandlers}
      accessibilityActions={identity!==undefined?undefined:[...leading, ...trailing].map((a) => ({ name: a.key, label: a.label }))}
      onAccessibilityAction={(e) => {
        const a = [...leading, ...trailing].find((k) => k.key === e.nativeEvent.actionName);
        a?.onPress();
      }}
    >
      {w > 0 && leading.length > 0 && (
        // glued to the row's left edge: its right side follows the row as it slides
        <Animated.View
          style={[
            styles.side,
            shape,
            { left: 0, width: w, transform: [{ translateX: Animated.subtract(x, w) }] },
          ]}
          aria-hidden={open !== 1}
          pointerEvents={open === 1 ? 'box-none' : 'none'}
        >
          <View style={[styles.btnRow, { justifyContent: 'flex-end' }]}>
            {leading.map((a, i) => button(a, 1, i))}
          </View>
          {/* full swipe: the edge action covers the row's whole reveal */}
          {fullSwipe&&<Animated.View
            aria-hidden
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.fullCover,
              { backgroundColor: leading[0].color, opacity: fullOpacity, alignItems: 'flex-end' },
            ]}
          >
            <View style={styles.btnInner}>
              <Ionicons name={leading[0].icon} size={22} color="#FFFFFF" />
              <Text numberOfLines={1} style={styles.btnText}>
                {leading[0].label}
              </Text>
            </View>
          </Animated.View>}
        </Animated.View>
      )}
      {w > 0 && trailing.length > 0 && (
        <Animated.View
          style={[styles.side, shape, { left: w, width: w, transform: [{ translateX: x }] }]}
          aria-hidden={open !== -1}
          pointerEvents={open === -1 ? 'box-none' : 'none'}
        >
          <View style={[styles.btnRow, { justifyContent: 'flex-start' }]}>
            {[...trailing].reverse().map((a, ri) => button(a, -1, trailing.length - 1 - ri))}
          </View>
          {fullSwipe&&<Animated.View
            aria-hidden
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.fullCover,
              {
                backgroundColor: trailing[0].color,
                opacity: fullOpacity,
                alignItems: 'flex-start',
              },
            ]}
          >
            <View style={styles.btnInner}>
              <Ionicons name={trailing[0].icon} size={22} color="#FFFFFF" />
              <Text numberOfLines={1} style={styles.btnText}>
                {trailing[0].label}
              </Text>
            </View>
          </Animated.View>}
        </Animated.View>
      )}
      <Animated.View style={{ transform: [{ translateX: x }] }}>
        {children}
        {/* open: the row's own buttons rest — a tap anywhere on it just closes */}
        {open !== 0 && (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {lastSwipeAt=Date.now();settle(0);}}
            accessibilityLabel={closeLabel}
          />
        )}
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { position: 'relative', overflow: 'hidden' },
  side: { position: 'absolute', overflow: 'hidden' },
  btnRow: { flex: 1, flexDirection: 'row', alignItems: 'stretch' },
  btn: {
    width: BTN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnInner: { width: BTN, alignItems: 'center', justifyContent: 'center', gap: 3 },
  btnText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '700', letterSpacing: -0.1 },
  fullCover: { justifyContent: 'center' },
});
