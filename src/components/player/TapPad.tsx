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
}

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
  const fingers = useRef(new Set<number>());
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
  const changed = (e: GestureResponderEvent) => {
    const list = e.nativeEvent.changedTouches;
    if (list && list.length) return list.map((t) => Number(t.identifier));
    return [Number(e.nativeEvent.identifier ?? 0)];
  };
  const start = (e: GestureResponderEvent) => {
    const age = touchAgeSec(e);
    for (const id of changed(e)) {
      if (fingers.current.has(id)) continue; // already counted (grant + start of the same touch)
      fingers.current.add(id);
      look(true);
      cb.current.onDown({ id, ageSec: age });
    }
  };
  const end = (e: GestureResponderEvent) => {
    const age = touchAgeSec(e);
    for (const id of changed(e)) {
      if (!fingers.current.delete(id)) continue;
      cb.current.onUp?.({ id, ageSec: age });
    }
    if (!fingers.current.size) look(false);
  };
  const cancelAll = () => {
    const ids = [...fingers.current];
    fingers.current.clear();
    ids.forEach((id) => cb.current.onUp?.({ id, ageSec: 0 }));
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
