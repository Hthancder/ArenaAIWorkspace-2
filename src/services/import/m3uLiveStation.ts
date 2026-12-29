import { Track } from '../../types/music';

export function m3uLocationForTrack(track: Track, fallback: string): string {
  return track.isLive && track.source === 'radio' && /^https?:\/\//i.test(track.streamUrl || '')
    ? track.streamUrl!
    : fallback;
}

export function restoreM3uTrack(track: Track, location: string): Track {
  if (!track.isLive || track.source !== 'radio' || !/^https?:\/\//i.test(location)) return track;
  return { ...track, streamUrl: location };
}
