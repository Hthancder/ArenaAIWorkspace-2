import {audioEngine} from '../../services/audio/audioEngine';
import {samePlaybackRecording} from '../../services/playback/recordingIdentity';
import {bannerNext, createBannerReceipt} from '../../services/notify/bannerPlayback';
import {playCue,stopCue} from '../../services/audio/trackCue';
// Settings › Controls & Extras › Song banner: a new song while another app is in front → a small
// notification with the cover. Headless. Waits a moment after a change, so skipping through
// three songs shows one banner (the song you landed on), and takes the banner away again when
// HolySic comes to the front (unless it should stay in Notification Centre).

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { HolySicPreferences } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import {
  clearTrackBanner,
  onWebBannerTap,
  showTrackBanner,
  subscribeBannerActions,
} from '../../services/notify/trackBanner';
import type { BannerOptions } from '../../../modules/holysic-notify';
import type { Track } from '../../types/music';

/** a skip-skip-skip shows only the song it stopped on */
const SETTLE_MS = 900;
/** how long it stays in Notification Centre when it shouldn't stay */
const CLEAR_AFTER_SEC = 8;

/** the banner's text for `track` (`next`: the song after it, if any) */
export function trackBannerOptions(
  track: Track,
  next: Track | null,
  prefs: Pick<
    HolySicPreferences,
    'language' | 'trackBannerNext' | 'trackBannerKeep' | 'trackBannerLocked'
  >,
  test = false
): BannerOptions {
  const vi = prefs.language === 'vi';
  const album = track.album && track.album !== track.title ? track.album : '';
  const body =
    prefs.trackBannerNext !== false && next
      ? `${vi ? 'Tiếp theo' : 'Up next'} · ${next.title} — ${next.artist}`
      : album
        ? `${vi ? 'Album' : 'Album'} · ${album}`
        : '';
  return {
    trackId: track.id,
    title: track.title,
    subtitle: track.artist,
    body,
    artwork: track.artworkUrl || '',
    test,
    clearAfter: prefs.trackBannerKeep ? 0 : CLEAR_AFTER_SEC,
    unlockedOnly: !prefs.trackBannerLocked,
    nextLabel: vi ? 'Bài tiếp' : 'Next',
    likeLabel: vi ? 'Thích' : 'Like',
  };
}

export const TrackBanner: React.FC = () => {
  const x = useHolySic();
  const { prefs } = x;
  const on = !!prefs.trackBanner;
  const ref = useRef(x);
  ref.current = x;

  // The same audible signal drives sound and the live card, but their
  // settings/time windows are independent. Resolving a URL or restoring
  // a paused row is not evidence that the song ever started.
  const receipt = useRef(createBannerReceipt());
  const cancelCue = useRef(() => {});
  useEffect(() => {
    let heard: Track | null = null;
    let cue: ReturnType<typeof setTimeout> | undefined;
    let banner: ReturnType<typeof setTimeout> | undefined;
    cancelCue.current = () => clearTimeout(cue);
    const off = audioEngine.onAudibleChange(track => {
      const previous = heard;
      heard = track;
      clearTimeout(cue);
      clearTimeout(banner);
      const owner = receipt.current.advance();
      if (!track || (previous && samePlaybackRecording(previous, track))) return;
      const state = () => {
        const s = ref.current;
        return s.isPlaying && s.currentTrack && samePlaybackRecording(s.currentTrack, track) ? s : undefined;
      };
      // No synthetic announcement or vibration when the first song starts.
      if (previous) {
        stopCue();
        if (ref.current.prefs.songCueVibrate || (ref.current.prefs.songCue && ref.current.prefs.songCue !== 'off')) {
          cue = setTimeout(() => {
            const s = state();
            if (s) void playCue(s.prefs, false, audioEngine.sampleVolume()).catch(() => {});
          }, 450);
        }
      }
      if (AppState.currentState !== 'background' || !ref.current.prefs.trackBanner) return;
      banner = setTimeout(() => {
        const s = state(), current = s?.currentTrack;
        if (!s || !current || !s.prefs.trackBanner || AppState.currentState !== 'background') return;
        const actionKey = receipt.current.bind(owner, current);
        if (actionKey) void showTrackBanner({
          ...trackBannerOptions(current, bannerNext(s), s.prefs),
          trackId: actionKey,
        }).catch(() => {});
      }, SETTLE_MS);
    });
    return () => { off(); clearTimeout(cue); clearTimeout(banner); stopCue(); receipt.current.advance(); };
  }, []);
  useEffect(() => {
    if (!x.isPlaying || (!prefs.songCueVibrate && (!prefs.songCue || prefs.songCue === 'off'))) {
      cancelCue.current();
      stopCue('automatic');
    }
  }, [x.isPlaying, prefs.songCue, prefs.songCueVibrate]);

  // back in HolySic: the banner has done its job
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && !ref.current.prefs.trackBannerKeep) clearTrackBanner();
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!on) {
      receipt.current.advance();
      clearTrackBanner();
    }
  }, [on]);

  // the banner's buttons (they work without opening HolySic) and its tap
  useEffect(() => {
    const off = subscribeBannerActions((e) => {
      const s = ref.current;
      if (e.action === 'open') s.setIsPlayerOpen(true);
      else {
        if (!s.prefs.trackBanner || s.isBuffering) return;
        const tr = receipt.current.take(e.trackId, s.currentTrack, e.action);
        if (!tr) return;
        if (e.action === 'next') s.playNext();
        else if (e.action === 'like' && !s.isLiked(tr.id, tr)) s.toggleLike(tr);
      }
    });
    onWebBannerTap(() => ref.current.setIsPlayerOpen(true));
    return () => {
      off();
      onWebBannerTap(null);
    };
  }, []);

  return null;
};
