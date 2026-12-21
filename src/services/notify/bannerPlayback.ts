import type { Track } from '../../types/music';
import { samePlaybackRecording } from '../playback/recordingIdentity';

type Projection = {
  currentTrack: Track | null;
  repeatMode: 'OFF' | 'ALL' | 'ONE';
  sleepEndOfTrack: boolean;
  queue: readonly Track[];
  listeningOrder: readonly number[];
};

// Same playable order the queue shows, including shuffle, an offline-only
// slot and set boundaries. In repeat-one no automatic next song is promised.
export function bannerNext(s: Projection): Track | null {
  const next = s.queue[s.listeningOrder[0]];
  return !s.currentTrack || !next || s.repeatMode === 'ONE' || s.sleepEndOfTrack ||
    samePlaybackRecording(s.currentTrack, next) ? null : next;
}

export function createBannerReceipt(now = Date.now) {
  let epoch = 0;
  let issued: { key: string; track: Track; liked: boolean } | undefined;
  return {
    advance() {
      issued = undefined;
      return ++epoch;
    },
    bind(owner: number, track: Track) {
      if (owner !== epoch) return undefined;
      const key = 'now:' + now() + ':' + owner;
      issued = { key, track, liked:false };
      return key;
    },
    take(key: string, current: Track | null, action: 'next' | 'like') {
      if (!issued || key !== issued.key || !current || !samePlaybackRecording(current, issued.track)) return undefined;
      if (action === 'next') issued = undefined;
      else if (issued.liked) return undefined;
      else issued.liked = true;
      return current;
    },
  };
}
