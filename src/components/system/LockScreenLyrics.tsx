// Settings › Lyrics › Lock Screen: keeps the Now Playing card's text on the sung line.
// Headless; listens to the lyric clock directly (not the "visible only" hook), so the card
// keeps following the song while the phone is locked or HolySic is in the background.

import { useEffect, useRef } from 'react';
import { useHolySic } from '../../context/HolySicContext';
import { LyricClock } from '../../services/lyrics/lyricClock';
import {
  cleanLine,
  LockLyricsMode,
  setLockLine,
  setLockStatus,
} from '../../services/nowPlaying/lockLine';

export const LockScreenLyrics: React.FC = () => {
  const { prefs, currentTrack, lyrics } = useHolySic();
  const mode: LockLyricsMode = prefs.lockLyrics ?? 'sub';
  const track = currentTrack;
  // lyrics for another song (still loading the new ones) must not drive this song's card
  const own = track && lyrics && lyrics.trackId === track.id ? lyrics : null;
  const lines = own && own.synced && own.lines.length ? own.lines : null;
  const hasText = !!own && (own.lines.length > 0 || !!own.plainText);
  const trackRef = useRef(track);
  trackRef.current = track;

  useEffect(() => {
    const t = trackRef.current;
    if (!t) {
      setLockStatus({ state: 'idle' });
      return;
    }
    if (mode === 'off' || !lines) {
      setLockStatus(
        mode === 'off' ? { state: 'off' } : { state: hasText ? 'untimed' : 'noLyrics' }
      );
      // give the card its own title back (retried: the song may not have reached the player)
      let tries = 0;
      const back = () => setLockLine(t, '', 'off');
      if (back()) return;
      const iv = setInterval(() => {
        if (back() || ++tries > 20) clearInterval(iv);
      }, 1000);
      return () => clearInterval(iv);
    }
    let ok = true;
    const push = () => {
      const i = LyricClock.get();
      const line = i >= 0 ? lines[i]?.text || '' : '';
      ok = setLockLine(t, line, mode);
      const shown = cleanLine(line);
      setLockStatus(
        !ok ? { state: 'failed' } : shown ? { state: 'showing', line: shown } : { state: 'between' }
      );
    };
    push();
    const off = LyricClock.subscribe(push);
    // lyrics often arrive before the stream reaches the player: retry until the card takes it
    const iv = setInterval(() => {
      if (!ok) push();
    }, 1000);
    return () => {
      off();
      clearInterval(iv);
    };
  }, [mode, lines, hasText, track?.id]);

  return null;
};
