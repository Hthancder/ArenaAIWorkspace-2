import {audioEngine} from '../../services/audio/audioEngine';
import {cueChange} from '../../services/audio/cueModel';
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
  const { prefs, currentTrack } = x;
  const on = !!prefs.trackBanner;
  const ref = useRef(x);
  ref.current = x;

  // Independent of notification permission. The engine emits only after audio starts,
  // not on restoring a queue, resolving a URL or seeking within a song.
  useEffect(()=>{
    let last:string|null=null;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const off=audioEngine.onAudibleChange(id=>{
      const changed=cueChange(last,id);
      last=id;
      clearTimeout(timer);
      const p=ref.current.prefs;
      if(!p.songCueVibrate&&(!p.songCue||p.songCue==='off'))return;
      stopCue();
      if(!changed)return;
      timer=setTimeout(()=>{
        const s=ref.current;
        if(s.currentTrack?.id===id&&s.isPlaying)void playCue(s.prefs,false,audioEngine.sampleVolume()).catch(()=>{});
      },450);
    });
    return ()=>{off();clearTimeout(timer);stopCue()};
  },[]);
  useEffect(()=>{
    if(!x.isPlaying || (!(prefs.songCueVibrate)&&(!prefs.songCue||prefs.songCue==='off')))stopCue();
  },[x.isPlaying,prefs.songCue,prefs.songCueVibrate]);

  // the song after this one: the next in the queue (from the top again on "repeat all")
  const nextOf = (s: typeof x): Track | null => {
    const q = s.queue;
    if (!q.length) return null;
    let i = s.queueIndex + 1;
    if (i >= q.length) {
      if (s.repeatMode !== 'ALL') return null;
      i = 0;
    }
    const n = q[i];
    return n && n.id !== s.currentTrack?.id ? n : null;
  };

  // the song that was there when the app started (restored) is not a change
  const seen = useRef<string | null | undefined>(undefined);
  const id = currentTrack?.id ?? null;
  useEffect(() => {
    if (seen.current === undefined || seen.current === id) {
      seen.current = id;
      return;
    }
    seen.current = id;
    if (!on || !id) return;
    // only with another app in front ('inactive' = Control Center / the switcher over HolySic)
    if (AppState.currentState !== 'background') return;
    const t = setTimeout(() => {
      const s = ref.current;
      const tr = s.currentTrack;
      if (!tr || tr.id !== id || AppState.currentState !== 'background') return;
      showTrackBanner(trackBannerOptions(tr, nextOf(s), s.prefs)).catch(() => {});
    }, SETTLE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, on]);

  // back in HolySic: the banner has done its job
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && !ref.current.prefs.trackBannerKeep) clearTrackBanner();
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!on) clearTrackBanner();
  }, [on]);

  // the banner's buttons (they work without opening HolySic) and its tap
  useEffect(() => {
    const off = subscribeBannerActions((e) => {
      const s = ref.current;
      if (e.action === 'open') s.setIsPlayerOpen(true);
      else if (e.action === 'next') s.playNext();
      else if (e.action === 'like') {
        const tr = s.queue.find((t) => t.id === e.trackId) ?? s.currentTrack;
        // "Like" never un-likes a song that already was
        if (tr && !s.isLiked(tr.id,tr)) s.toggleLike(tr);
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
