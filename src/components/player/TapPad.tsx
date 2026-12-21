// The editor's big tap button, made for drumming along to fast lyrics:
//  • every finger counts — tap with two fingers in turn (or a second one while holding a long
//    note) and each touch is its own tap; a normal button ignores a touch while it's held
//  • no repeating spring/scale work on the input path; the live word/readout provides feedback
//  • each touch reports when it really landed (see touchAgeSec) and when it was lifted
//  • VoiceOver: activating the button is one tap

import React, { useEffect, useRef } from 'react';
import { GestureResponderEvent, Platform, StyleProp, View, ViewStyle } from 'react-native';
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
  const touchTarget=useRef<View>(null);
  const fingers = useRef(new Map<number, ActiveTouch>());
  // the newest handlers without re-creating the responder callbacks
  const cb = useRef({ onDown, onUp });
  cb.current = { onDown, onUp };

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
  };
  const cancelAll = () => {
    const ids = [...fingers.current.keys()];
    fingers.current.clear();
    ids.forEach((id) => cb.current.onUp?.({ id, ageSec: 0, heldMs: 0, cancelled: true }));
  };

  // A real pointer-down is the time stamp. Don't feed rapid hits through
  // the web responder/Pressability delay or a restarted spring per syllable.
  // Native still uses its own responder and multi-touch IDs.
  useEffect(()=>{
    if(Platform.OS!=='web')return;
    const el=touchTarget.current as unknown as HTMLElement|null;
    if(!el)return;
    const down=(event:PointerEvent)=>{
      if(event.button!==0||fingers.current.has(event.pointerId))return;
      event.preventDefault();
      if(event.pointerType==='mouse')el.focus({preventScroll:true});
      try{el.setPointerCapture(event.pointerId)}catch{/* already released */}
      const age=touchAgeSec({nativeEvent:{timestamp:event.timeStamp}});
      fingers.current.set(event.pointerId,{at:monoNow()-age*1000});
      cb.current.onDown({id:event.pointerId,ageSec:age});
    };
    const up=(event:PointerEvent, cancelled=false)=>{
      const id=event.pointerId,t=fingers.current.get(id);
      if(!t)return;
      fingers.current.delete(id);
      const age=touchAgeSec({nativeEvent:{timestamp:event.timeStamp}});
      cb.current.onUp?.({id,ageSec:age,heldMs:Math.max(0,monoNow()-t.at-age*1000),cancelled});
    };
    const cancel=(event:PointerEvent)=>up(event,true);
    const lift=(event:PointerEvent)=>up(event);
    const keyDown=(event:KeyboardEvent)=>{
      if(event.key!=='Enter'&&event.key!==' ')return;
      event.preventDefault();
      if(event.repeat||fingers.current.has(-1))return;
      const age=touchAgeSec({nativeEvent:{timestamp:event.timeStamp}});
      fingers.current.set(-1,{at:monoNow()-age*1000});
      cb.current.onDown({id:-1,ageSec:age});
    };
    const keyUp=(event:KeyboardEvent)=>{
      if(event.key!=='Enter'&&event.key!==' ')return;
      event.preventDefault();
      if(!fingers.current.delete(-1))return;
      cb.current.onUp?.({id:-1,ageSec:0});
    };
    // Assistive technology may dispatch a virtual click without pointer or
    // keyboard events. Mouse clicks always have a nonzero detail.
    const activate=(event:MouseEvent)=>{
      if(event.detail!==0||fingers.current.has(-1))return;
      cb.current.onDown({id:-1,ageSec:0});
      cb.current.onUp?.({id:-1,ageSec:0});
    };
    const blur=()=>{if(fingers.current.delete(-1))cb.current.onUp?.({id:-1,ageSec:0,cancelled:true})};
    el.addEventListener('pointerdown',down);el.addEventListener('pointerup',lift);
    el.addEventListener('pointercancel',cancel);el.addEventListener('lostpointercapture',cancel);
    el.addEventListener('keydown',keyDown);el.addEventListener('keyup',keyUp);el.addEventListener('blur',blur);el.addEventListener('click',activate);
    return ()=>{
      el.removeEventListener('pointerdown',down);el.removeEventListener('pointerup',lift);
      el.removeEventListener('pointercancel',cancel);el.removeEventListener('lostpointercapture',cancel);
      el.removeEventListener('keydown',keyDown);el.removeEventListener('keyup',keyUp);el.removeEventListener('blur',blur);el.removeEventListener('click',activate);
      cancelAll();
    };
  },[]);
  return (
    <View
      ref={touchTarget}
      testID={testID}
      {...(Platform.OS==='web'?{focusable:true,style:[style,({touchAction:'none',userSelect:'none'} as ViewStyle)]}:{
        onStartShouldSetResponder:()=>true,
        onResponderTerminationRequest:()=>false,
        onResponderGrant:start,onResponderStart:start,
        onResponderEnd:end,onResponderRelease:end,onResponderTerminate:cancelAll,
        style,
      })}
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
    </View>
  );
};
