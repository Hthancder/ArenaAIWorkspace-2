// Settings › Lyrics › Lock Screen: keeps the Now Playing card's text on the sung line.
// Headless; listens to the lyric clock and the playback clock directly (not the "visible only"
// hooks), so the card keeps following the song while the phone is locked or HolySic is in the
// background. Work per tick is a few comparisons: the engine only writes when the text changes.

import { useEffect, useRef } from 'react';
import { useHolySic } from '../../context/HolySicContext';
import { PlaybackClock } from '../../services/audio/playbackClock';
import { LyricClock } from '../../services/lyrics/lyricClock';
import {
  cleanLine,
  lockCardFor,
  LockLyricsMode,
  setLockCard,
  setLockStatus,
} from '../../services/nowPlaying/lockLine';

export const LockScreenLyrics: React.FC = () => {
  const { prefs, currentTrack, lyrics, lyricsOffsetSec } = useHolySic();
  const mode: LockLyricsMode = prefs.lockMode ?? 'karaoke';
  const track = currentTrack;
  // lyrics for another song (still loading the new ones) must not drive this song's card
  const own = track && lyrics && lyrics.trackId === track.id ? lyrics : null;
  const lines = own && own.synced && own.lines.length ? own.lines : null;
  const hasText = !!own && (own.lines.length > 0 || !!own.plainText);
  const trackRef = useRef(track);
  trackRef.current = track;
  const offsetRef = useRef(lyricsOffsetSec);
  offsetRef.current = lyricsOffsetSec;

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
      const back = () => setLockCard(t, null);
      if (back()) return;
      const iv = setInterval(() => {
        if (back() || ++tries > 20) clearInterval(iv);
      }, 1000);
      return () => clearInterval(iv);
    }
    let ok = true;
    const push = () => {
      const i = LyricClock.get();
      const pos = PlaybackClock.get() - offsetRef.current;
      const card = lockCardFor(t, lines, i, pos, mode);
      ok = setLockCard(t, card);
      const line = i >= 0 ? cleanLine(lines[i]?.text) : '';
      setLockStatus(
        !ok
          ? { state: 'failed' }
          : line && card
            ? { state: 'showing', line, card }
            : { state: 'between', card }
      );
    };
    push();
    const offLine = LyricClock.subscribe(push);
    // the playback clock (4×/s): only matters for the "next line in a moment" preview in breaks
    const offClock = PlaybackClock.subscribe(push);
    // lyrics often arrive before the stream reaches the player: retry until the card takes it
    const iv = setInterval(() => {
      if (!ok) push();
    }, 1000);
    return () => {
      offLine();
      offClock();
      clearInterval(iv);
    };
  }, [mode, lines, hasText, track?.id]);

  return null;
};
