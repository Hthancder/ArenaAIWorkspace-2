import {useEffect, useRef, useState, type RefObject} from 'react';
import {Platform, type ScrollView, type View} from 'react-native';

// Wheel/trackpad scrolls don't send RN's drag callbacks. Track actual motion,
// not wall-clock throttled animation ticks (the clock can also change time zones).
export function useHomeMotionLock(enabled:boolean, region: RefObject<View | ScrollView | null>) {
  const [moving, setMoving] = useState(false);
  const held = useRef(false);
  const finger = useRef(false);
  const release = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mark = () => {
    if (!enabled) return;
    clearTimeout(release.current);
    if (!held.current) {
      held.current = true;
      setMoving(true);
    }
  };
  const settle = () => {
    if (!held.current || finger.current) return;
    clearTimeout(release.current);
    // Web has no drag-end; give a trackpad coasting through a busy frame
    // time to report its next tick. Native releases after momentum ends.
    release.current = setTimeout(() => {
      held.current = false;
      setMoving(false);
    }, Platform.OS==='web' ? 650 : 180);
  };
  useEffect(() => {
    if (!enabled) {
      finger.current = false;
      held.current = false;
      setMoving(false);
    }
    const el = Platform.OS==='web' && enabled ? region.current as unknown as HTMLElement : null;
    const scroll = () => { mark(); settle(); };
    el?.addEventListener('scroll',scroll,{passive:true,capture:true});
    el?.addEventListener('wheel',scroll,{passive:true,capture:true});
    return () => {
      clearTimeout(release.current);
      el?.removeEventListener('scroll',scroll,true);
      el?.removeEventListener('wheel',scroll,true);
    };
  }, [enabled,region]);
  const touch=()=>{if(enabled){finger.current=true;mark()}};
  const lift=()=>{finger.current=false;settle()};
  return {moving:enabled && moving,mark,settle,touch,lift};
}

// RN Web rounds onLayout, but 200% text often uses fractional line boxes.
// Read only on layout changes, never on scroll or playback ticks.
export function exactHeight(node:View|null, fallback:number) {
  if(Platform.OS==='web' && node)return (node as unknown as HTMLElement).getBoundingClientRect().height || fallback;
  return fallback;
}
