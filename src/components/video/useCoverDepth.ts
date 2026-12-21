import type {Track} from '../../types/music';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { coverDepth } from '../../../modules/holysic-cover-depth';
import { useAppActive } from '../../services/appActivity';
import { useArtworkUri } from '../ArtworkImage';

export type DepthState = 'off' | 'waiting' | 'original' | 'active' | 'paused';

let nextSleeve = 0;
type Sleeve = { uri: string; key: number };
type Result = { sleeve: Sleeve; image: string };

// The image load, request and displayed layer each have a distinct owner. In
// particular a spinner can block work, but never make a finished sleeve flash.
export function useCoverDepth(trackId: string | undefined, source: string | undefined,
  enabled: boolean, paused: boolean,recording?:Track) {
  const active = useAppActive();
  const uri = useArtworkUri(source, trackId,recording);
  const sleeve = useMemo(() => ({ uri, key: ++nextSleeve }), [uri, trackId]);
  const owner = useRef<Sleeve | undefined>(undefined);
  useLayoutEffect(() => {
    owner.current = sleeve;
    return () => { owner.current = undefined; };
  }, [sleeve]);
  const [decoded, markDecoded] = useState<{ sleeve: Sleeve; ok: boolean }>();
  const [result, setResult] = useState<Result>();
  const [painted, setPainted] = useState<Result>();
  const onLoad = useCallback(() => {
    if (owner.current === sleeve) markDecoded({ sleeve, ok: true });
  }, [sleeve]);
  const onError = useCallback(() => {
    if (owner.current === sleeve) markDecoded({ sleeve, ok: false });
  }, [sleeve]);

  const candidate = !!trackId && !!uri && !uri.startsWith('data:image/svg') &&
    !(decoded?.sleeve === sleeve && !decoded.ok);
  const eligible = !!coverDepth && enabled && candidate;
  const current = eligible && result?.sleeve === sleeve ? result : undefined;
  const needsWork = eligible && !current && active && !paused && decoded?.sleeve === sleeve && decoded.ok;
  useEffect(() => {
    // Keep exactly the one finished visible result. Never resurrect it after
    // off or after switching sources/recordings, even A → B → A.
    setResult(value => eligible && value?.sleeve === sleeve ? value : undefined);
    setPainted(value => eligible && value?.sleeve === sleeve ? value : undefined);
  }, [eligible, sleeve]);

  useEffect(() => {
    const bridge = coverDepth;
    if (!bridge || !needsWork) return;
    let live = true;
    let job: number | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      if (job !== undefined) bridge.cancel(job);
      job = undefined;
    };
    const settle = (png: string) => {
      if (live && owner.current === sleeve)
        setResult({ sleeve, image: png ? 'data:image/png;base64,' + png : '' });
    };
    const run = setTimeout(async () => {
      try {
        job = bridge.begin();
        watchdog = setTimeout(() => {
          settle('');
          live = false;
          cancel();
        }, 7500);
        settle(await bridge.accent(job, sleeve.uri));
      } catch {
        settle('');
      } finally {
        job = undefined;
        clearTimeout(watchdog);
      }
    }, 420);
    return () => {
      live = false;
      clearTimeout(run);
      clearTimeout(watchdog);
      cancel();
    };
  }, [needsWork, sleeve]);

  const overlayLoaded = useCallback(() => {
    if (current?.image && owner.current === sleeve) setPainted(current);
  }, [current, sleeve]);
  const overlayFailed = useCallback(() => {
    if (owner.current !== sleeve) return;
    setPainted(value => value === current ? undefined : value);
    setResult(value => value === current ? { sleeve, image: '' } : value);
  }, [current, sleeve]);

  const shown = !!current?.image && current === painted;
  const state: DepthState = !enabled ? 'off' : !candidate || current?.image === '' ? 'original'
    : shown ? 'active' : paused ? 'paused' : 'waiting';
  return useMemo(() => ({
    state: coverDepth ? state : undefined,
    artworkKey: coverDepth ? sleeve.key : trackId,
    overlay: current?.image || '',
    shown,
    onLoad: coverDepth ? onLoad : undefined,
    onError: coverDepth ? onError : undefined,
    overlayLoaded,
    overlayFailed,
  }), [state, sleeve, trackId, current, shown, onLoad, onError, overlayLoaded, overlayFailed]);
}
