// Settings › Lyrics › Lock Screen: keeps the Now Playing card's text on the sung line.
// Headless; listens to the lyric clock directly (not the "visible only" hook), so the card
// keeps following the song while the phone is locked or HolySic is in the background.

import { useEffect, useRef } from 'react';
import { useHolySic } from '../../context/HolySicContext';
import { LyricClock } from '../../services/lyrics/lyricClock';
import { LockLyricsMode, resetLockLine, setLockLine } from '../../services/nowPlaying/lockLine';

export const LockScreenLyrics: React.FC = () => {
  const { prefs, currentTrack, lyrics } = useHolySic();
  const mode: LockLyricsMode = prefs.lockLyrics ?? 'sub';
  const track = currentTrack;
  // lyrics for another song (still loading the new ones) must not drive this song's card
  const lines =
    track && lyrics && lyrics.trackId === track.id && lyrics.synced ? lyrics.lines : null;
  const trackRef = useRef(track);
  trackRef.current = track;

  useEffect(() => {
    const t = trackRef.current;
    if (!t) return;
    // the engine rebuilds the card for each song: always push the first line of a new one
    resetLockLine();
    if (mode === 'off' || !lines || !lines.length) {
      setLockLine(t, '', 'off');
      return;
    }
    const push = () => {
      const i = LyricClock.get();
      setLockLine(t, i >= 0 ? lines[i]?.text || '' : '', mode);
    };
    push();
    return LyricClock.subscribe(push);
  }, [mode, lines, track?.id]);

  return null;
};
