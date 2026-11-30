// The playing position, in lyrics time, redrawn smoothly while the song plays — for the lyrics
// editor's live previews (karaoke chips, the playhead). Paused: follows seeks only.

import { useEffect, useState } from 'react';
import { PlaybackClock, usePositionSec } from '../../services/audio/playbackClock';

export function useLyricNow(offsetSec: number, isPlaying: boolean, fps = 30): number {
  const pos = usePositionSec();
  const [t, setT] = useState(() => PlaybackClock.now(isPlaying));
  useEffect(() => {
    if (!isPlaying) return;
    setT(PlaybackClock.now(true));
    const id = setInterval(() => setT(PlaybackClock.now(true)), 1000 / fps);
    return () => clearInterval(id);
  }, [isPlaying, fps]);
  return (isPlaying ? t : pos) - offsetSec;
}
