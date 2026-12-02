// The editor's big tap button, made for drumming along to fast lyrics:
//  • every finger counts — tap with two fingers in turn (or a second one while holding a long
//    note) and each touch is its own tap; a normal button ignores a touch while it's held
//  • the press look is an animation on the UI side: tapping never re-renders anything by itself
//  • each touch reports when it really landed (see touchAgeSec) and when it was lifted
//  • VoiceOver: activating the button is one tap

import React, { useRef } from 'react';
import { Animated, GestureResponderEvent, StyleProp, ViewStyle } from 'react-native';
import { touchAgeSec } from './tapTime';

export interface PadTouch {
  /** which finger (to match the lift with its press) */
  id: number;
  /** how long ago it really landed, in seconds */
  ageSec: number;
  /** monotonic time between press-in and release; wall-clock changes cannot affect a hold */
  heldMs?: number;
  /** responder was cancelled (for example, the app took the gesture) rather than released */
  cancelled?: boolean;
}

type ActiveTouch = { at: number };
const monoNow = () => globalThis.performance?.now?.() ?? Date.now();

export const TapPad: React.FC<{
  onDown: (t: PadTouch) => void;
  onUp?: (t: PadTouch) => void;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}> = ({ onDown, onUp, style, children, accessibilityLabel, accessibilityHint, testID }) => {
  const pressed = useRef(new Animated.Value(0)).current;
  const fingers = useRef(new Map<number, ActiveTouch>());
  // the newest handlers without re-creating the responder callbacks
  const cb = useRef({ onDown, onUp });
  cb.current = { onDown, onUp };

  const look = (on: boolean) => {
    Animated.timing(pressed, {
      toValue: on ? 1 : 0,
      duration: on ? 40 : 120,
      useNativeDriver: true,
    }).start();
  };
  const changed = (e: GestureResponderEvent, ending = false) => {
    const list = e.nativeEvent.changedTouches;
    if (list && list.length) return list.map((t) => Number(t.identifier));
    const id = e.nativeEvent.identifier;
    if (typeof id === 'number' && Number.isFinite(id)) {
      if (!ending || fingers.current.has(id)) return [id];
      // Some iOS release callbacks report a default identifier (often 0) instead of the touch's
      // real ID. Recover from the active touch map instead of leaving its hold unmatched.
      if (fingers.current.size === 1) return [[...fingers.current.keys()][0]];
    }
    // Some native responder events omit both changedTouches and identifier. With one finger,
    // the active touch is unambiguous; never invent ID 0 and strand the real press in the map.
    if (ending) return [...fingers.current.keys()];
    return [0];
  };
  const start = (e: GestureResponderEvent) => {
    const age = touchAgeSec(e);
    for (const id of changed(e)) {
      if (fingers.current.has(id)) continue; // already counted (grant + start of the same touch)
      fingers.current.set(id, { at: monoNow() });
      look(true);
      cb.current.onDown({ id, ageSec: age });
    }
  };
  const end = (e: GestureResponderEvent) => {
    const age = touchAgeSec(e);
    for (const id of changed(e, true)) {
      const touch = fingers.current.get(id);
      if (!touch) continue; // release callback may follow responder-end for the same touch
      fingers.current.delete(id);
      cb.current.onUp?.({ id, ageSec: age, heldMs: Math.max(0, monoNow() - touch.at) });
    }
    if (!fingers.current.size) look(false);
  };
  const cancelAll = () => {
    const ids = [...fingers.current.keys()];
    fingers.current.clear();
    ids.forEach((id) => cb.current.onUp?.({ id, ageSec: 0, heldMs: 0, cancelled: true }));
    look(false);
  };

  return (
    <Animated.View
      testID={testID}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={start}
      onResponderStart={start}
      onResponderEnd={end}
      onResponderRelease={end}
      onResponderTerminate={cancelAll}
      style={[
        style,
        {
          opacity: pressed.interpolate({ inputRange: [0, 1], outputRange: [1, 0.9] }),
          transform: [
            { scale: pressed.interpolate({ inputRange: [0, 1], outputRange: [1, 0.985] }) },
          ],
        },
      ]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(ev) => {
        if (ev.nativeEvent.actionName !== 'activate') return;
        cb.current.onDown({ id: -1, ageSec: 0 });
        cb.current.onUp?.({ id: -1, ageSec: 0 });
      }}
    >
      {children}
    </Animated.View>
  );
};
