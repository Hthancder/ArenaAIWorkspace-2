// Drag to reorder a list of equal-height rows (the queue's gesture, shared): press the grip,
// the row lifts and follows your finger, the others glide out of the way, and on release the
// new order is committed in the same frame the offsets reset — no jump.

import { useLayoutEffect, useRef, useState } from 'react';
import { Animated, PanResponder, PanResponderInstance } from 'react-native';

export function useDragReorder(opts: {
  count: number;
  /** row height + any gap: one slot */
  rowH: number;
  /** a key that changes when the list's order changes (resets the offsets after a commit) */
  orderKey: unknown;
  onMove: (from: number, to: number) => void;
  haptic?: (k: 'medium' | 'selection') => void;
}) {
  const { count, rowH, orderKey } = opts;
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const dragY = useRef(new Animated.Value(0)).current;
  const shifts = useRef<Animated.Value[]>([]);
  while (shifts.current.length < count) shifts.current.push(new Animated.Value(0));
  const live = useRef({ len: count, to: -1, from: -1, rowH });
  live.current.len = count;
  const fns = useRef(opts);
  fns.current = opts;

  const resetPending = useRef(false);
  useLayoutEffect(() => {
    if (!resetPending.current || dragFrom !== null) return;
    resetPending.current = false;
    shifts.current.forEach((v) => v.setValue(0));
    dragY.setValue(0);
  }, [orderKey, dragFrom, dragY]);

  const settle = (from: number, to: number) => {
    const { rowH } = live.current;
    shifts.current.forEach((v, i) => {
      let target = 0;
      if (i !== from) {
        if (from < to && i > from && i <= to) target = -rowH;
        else if (from > to && i >= to && i < from) target = rowH;
      }
      Animated.spring(v, {
        toValue: target,
        useNativeDriver: true,
        speed: 22,
        bounciness: 2,
      }).start();
    });
  };
  const finish = () => {
    const { from, to, rowH } = live.current;
    if (from < 0) return;
    Animated.spring(dragY, {
      toValue: (to - from) * rowH,
      useNativeDriver: true,
      speed: 24,
      bounciness: 0,
    }).start(() => {
      live.current.from = -1;
      if (to !== from) {
        resetPending.current = true;
        fns.current.onMove(from, to);
      } else {
        shifts.current.forEach((v) => v.setValue(0));
        dragY.setValue(0);
      }
      setDragFrom(null);
    });
  };
  const responders = useRef<Record<number, PanResponderInstance>>({});
  const grip = (idx: number) => {
    if (!responders.current[idx]) {
      responders.current[idx] = PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          // Cached responders outlive the original measurements. Freeze the
          // current row size for this gesture, including Dynamic Type changes.
          live.current.rowH = fns.current.rowH;
          live.current.from = idx;
          live.current.to = idx;
          dragY.setValue(0);
          setDragFrom(idx);
          fns.current.haptic?.('medium');
        },
        onPanResponderMove: (_e, g) => {
          dragY.setValue(g.dy);
          const to = Math.max(0, Math.min(live.current.len - 1, idx + Math.round(g.dy / live.current.rowH)));
          if (to !== live.current.to) {
            live.current.to = to;
            fns.current.haptic?.('selection');
            settle(idx, to);
          }
        },
        onPanResponderRelease: () => finish(),
        onPanResponderTerminate: () => finish(),
      });
    }
    return responders.current[idx].panHandlers;
  };

  /** the transform + lift for row i */
  const rowStyle = (i: number) =>
    dragFrom === i
      ? { transform: [{ translateY: dragY }, { scale: 1.02 }], zIndex: 10, elevation: 6 }
      : { transform: [{ translateY: shifts.current[i] }] };

  return { dragFrom, grip, rowStyle };
}
