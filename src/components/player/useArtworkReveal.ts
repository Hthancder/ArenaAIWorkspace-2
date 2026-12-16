import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import {Animated,Easing,Platform} from 'react-native';
import {useAppActive} from '../../services/appActivity';

const REVEAL_MS = 235;
const HOT_FRAME_MS = 95;

/** One source per mounted sleeve. Key its owner by the exact resolved URI
 * and recording, so late events cannot reveal a previous album. This only
 * controls opacity; it never seeks, delays audio, manages files or samples pixels. */
export function useArtworkReveal({uri,motion,reportLoaded,reportFailed}:{
  uri:string;motion:boolean;reportLoaded?:()=>void;reportFailed?:()=>void;
}) {
  // Inline SVGs render synchronously through ArtworkImage; they have no image
  // load event to wait for. Truly missing covers retain the usual fallback.
  const waits = !!uri && !uri.startsWith('data:image/svg');
  const [ready, setReady] = useState(false);
  const [unavailable,setUnavailable]=useState(false);
  const [showMatte, setMatte] = useState(waits);
  const [appearance] = useState(() => new Animated.Value(waits ? 0 : 1));
  const [opened] = useState(Date.now);
  const committed = useRef(false);
  const live = useRef(true);
  const fade = useRef<Animated.CompositeAnimation | undefined>(undefined);
  const quiet = !useAppActive() || !motion;
  const settle = useCallback(() => {
    fade.current?.stop();
    fade.current = undefined;
    appearance.setValue(1);
    setMatte(false);
  }, [appearance]);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; fade.current?.stop(); fade.current = undefined; };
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
    if (quiet || Date.now() - opened < HOT_FRAME_MS) { settle(); return; }
    const transition = Animated.timing(appearance, {
      toValue: 1, duration: REVEAL_MS, easing: Easing.out(Easing.quad),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    });
    fade.current = transition;
    transition.start(({ finished }) => {
      if (finished && live.current && fade.current === transition) {
        fade.current = undefined;
        setMatte(false);
      }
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
  return {ready,unavailable,showMatte,appearance,loaded,failed};
}
