import {sceneMotion,type MotionLevel} from '../../services/ui/sceneMotion';
import {useCallback,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,Easing,Platform} from 'react-native';
import {useAppActive} from '../../services/appActivity';


const HOT_FRAME_MS = 95;

/** One source per mounted sleeve. Key its owner by the exact resolved URI
 * and recording, so late events cannot reveal a previous album. This only
 * uses one native value for image opacity and crop; it never seeks, delays audio, manages files or samples pixels. */
export function useArtworkReveal({uri,motion,level,reportLoaded,reportFailed}:{
  uri:string;motion:boolean;level?:MotionLevel;reportLoaded?:()=>void;reportFailed?:()=>void;
}) {
  // Inline SVGs render synchronously through ArtworkImage; they have no image
  // load event to wait for. Truly missing covers retain the usual fallback.
  const waits = !!uri && !uri.startsWith('data:image/svg');
  const [ready, setReady] = useState(false);
  const [unavailable,setUnavailable]=useState(false);
  const [showMatte, setMatte] = useState(waits);
  const [appearance] = useState(() => new Animated.Value(waits ? 0 : 1));
  const [opened] = useState(Date.now);
  const startFrame=useRef<number | undefined>(undefined);
  const committed = useRef(false);
  const live = useRef(true);
  const fade = useRef<Animated.CompositeAnimation | undefined>(undefined);
  const rhythm=sceneMotion(level,!motion);
  const quiet = !useAppActive() || !rhythm.artMs;
  // The crop only affects the incoming frame, inside its existing clip.
  // No duplicate texture, snapshots, or continuous cover movement.
  const scale=useMemo(()=>appearance.interpolate({
    inputRange:[0,.32,1],outputRange:[rhythm.crop,rhythm.crop,1],
  }),[appearance,rhythm]);
  const settle = useCallback(() => {
    if(startFrame.current!==undefined)cancelAnimationFrame(startFrame.current);
    startFrame.current=undefined;
    fade.current?.stop();
    fade.current = undefined;
    appearance.setValue(1);
    setMatte(false);
  }, [appearance]);
  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if(startFrame.current!==undefined)cancelAnimationFrame(startFrame.current);
      fade.current?.stop(); fade.current = undefined;
    };
  }, []);
  useLayoutEffect(() => {
    // No unfinished fade if playback stalls, power/motion is turned down, or
    // the app hides. The decoded image is already available; settle it.
    if (quiet && fade.current) settle();
  }, [quiet, settle]); // settle only on policy changes, not every playback report
  const loaded = () => {
    if (!live.current) return;
    reportLoaded?.();
    if (committed.current) return;
    committed.current = true;
    setReady(true);
    if (quiet) { settle(); return; }
    // A local photograph is often decoded during the first audio buffer.
    // It still deserves the selected transition, but not a waiting card.
    if (Date.now() - opened < HOT_FRAME_MS) setMatte(false);
    // Put a decoded frame on screen before starting the clock. Otherwise
    // a busy album hand-off can consume the whole reveal while re-laying out.
    appearance.setValue(.32);
    const transition = Animated.timing(appearance, {
      toValue: 1, duration: rhythm.artMs, easing: Easing.out(Easing.quad),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    });
    fade.current = transition;
    startFrame.current=requestAnimationFrame(()=>{
      startFrame.current=undefined;
      if(!live.current||fade.current!==transition)return;
      transition.start(({ finished }) => {
        if (finished && live.current && fade.current === transition) {
          fade.current = undefined;
          setMatte(false);
        }
      });
    });
  };
  const failed = () => {
    if (!live.current) return;
    reportFailed?.();
    committed.current = true;
    setReady(false);
    setUnavailable(true);
    settle();
  };
  return {ready,unavailable,showMatte,appearance,scale,loaded,failed};
}
