// One short, foreground-only audition. It never joins the player, queue, history,
// media session or DSP. The main player can reclaim the output synchronously.
import { createAudioPlayer } from 'expo-audio';
import { AppState, Platform } from 'react-native';
import { audioEngine } from './audioEngine';

type End = 'ended' | 'failed' | 'interrupted';
type Options = { signal: AbortSignal; recheck: () => Promise<void> };
const OPEN_MS = 12000;
const SAMPLE_MS = 30000;
let cancelCurrent: (() => void) | null = null;

function foreground() {
  return (AppState.currentState == null || AppState.currentState === 'active') &&
    (typeof document === 'undefined' || !document.hidden);
}

export const mixSampleAudio = {
  stop() { cancelCurrent?.(); },

  play(url: string, onEnd: (reason: End) => void, {signal, recheck}: Options): Promise<void> {
    cancelCurrent?.();
    if (signal.aborted || !foreground()) return Promise.reject(new Error('mix_sample_interrupted'));
    return new Promise<void>((resolve, reject) => {
      let done = false, started = false;
      let release: (() => void) | null = null;
      let disposeMedia: (() => void) | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (reason: End, message?: string) => {
        if (done) return;
        done = true;
        if (cancelCurrent === interrupt) cancelCurrent = null;
        clearTimeout(timer);
        signal.removeEventListener('abort', interrupt);
        try { disposeMedia?.(); } finally {
          release?.();
          if (!started) reject(new Error(message || 'mix_sample_' + reason));
          onEnd(reason);
        }
      };
      const interrupt = () => finish('interrupted');
      const began = () => {
        if (done || started) return;
        started = true;
        clearTimeout(timer);
        timer = setTimeout(() => finish('ended'), SAMPLE_MS);
        resolve();
      };
      release = audioEngine.borrowSilence(() => finish('interrupted', 'mix_primary_active'));
      if (!release) { reject(new Error('mix_primary_active')); return; }
      cancelCurrent = interrupt;
      signal.addEventListener('abort', interrupt);
      timer = setTimeout(() => finish('failed'), OPEN_MS);
      // Authorization is re-read after all prior async work. There is no intervening
      // await between this check and handing the URL to the platform player.
      void (async () => {
        await recheck();
        if (done) return;
        if (signal.aborted || !foreground()) return interrupt();
        const volume = Math.min(1, Math.max(0, audioEngine.sampleVolume()));
        if (Platform.OS === 'web') {
          const el = new Audio();
          disposeMedia = () => {
            el.onplaying = el.onpause = el.onended = el.onerror = null;
            try { el.pause(); el.removeAttribute('src'); el.load(); } catch { /* disposed */ }
          };
          el.onplaying = began;
          el.onended = () => finish('ended');
          el.onerror = () => finish('failed');
          el.onpause = () => { if (started && !el.ended) interrupt(); };
          // Anonymous media load only; no credentialed fallback or refetch.
          el.crossOrigin = 'anonymous';
          el.preload = 'none';
          el.volume = volume;
          el.src = url;
          await el.play();
          began();
        } else {
          const p = createAudioPlayer({uri: url}, {
            updateInterval: 150, downloadFirst: false, preferredForwardBufferDuration: 2,
          });
          let sub: {remove(): void} | undefined;
          disposeMedia = () => {
            try { sub?.remove(); } catch { /* already released */ }
            try { p.pause(); } catch { /* already released */ }
            try { p.remove(); } catch { /* already released */ }
          };
          p.volume = volume;
          sub = p.addListener('playbackStatusUpdate', s => {
            if (s.didJustFinish || s.playbackState === 'ended') return finish('ended');
            if (s.playbackState === 'failed') return finish('failed');
            if (s.mediaServicesDidReset) return interrupt();
            if (s.playing && s.isLoaded && !s.isBuffering) began();
            else if (started && !s.isBuffering && s.timeControlStatus === 'paused') interrupt();
          });
          p.play();
        }
      })().catch(() => finish('failed'));
    });
  },
};
