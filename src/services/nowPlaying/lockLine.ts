// The sung lyric line on the Lock Screen / Control Center "Now Playing" card (and on whatever
// else reads it: a car's screen, a Bluetooth headset with a display, the web's media controls).
//
// Written through the audio engine with expo-audio's own `updateLockScreenMetadata`: the line
// becomes the player's metadata, so every later status tick keeps showing it, and it is only
// accepted for the song still playing (a late line can never land on the next song). The cover
// is loaded once per song (scripts/ios/patch-expo-audio.js), so a new line costs no download.

import { useSyncExternalStore } from 'react';
import { audioEngine } from '../audio/audioEngine';
import type { Track } from '../../types/music';

export type LockLyricsMode = 'off' | 'sub' | 'title';

/** what the feature is doing right now (shown in Settings, to tell "no lyrics" from "broken") */
export type LockLineStatus =
  | { state: 'off' }
  | { state: 'idle' } // nothing playing
  | { state: 'noLyrics' }
  | { state: 'untimed' }
  | { state: 'between' } // timed lyrics, but no line is being sung (intro, gap, outro)
  | { state: 'showing'; line: string }
  | { state: 'failed' };

let status: LockLineStatus = { state: 'idle' };
const subs = new Set<() => void>();
export function setLockStatus(next: LockLineStatus): void {
  const same =
    next.state === status.state &&
    (next.state !== 'showing' || (status.state === 'showing' && status.line === next.line));
  if (same) return;
  status = next;
  subs.forEach((f) => f());
}
export function useLockLineStatus(): LockLineStatus {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => status,
    () => status
  );
}

/** a line worth showing: has letters or digits (not just "♪", "…", "(instrumental)" dashes) */
export function cleanLine(text: string | undefined | null): string {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (!t.replace(/[\s♪♫♩♬…·.,\-–—~*()[\]{}'"`]+/g, '')) return '';
  return t.length > 120 ? t.slice(0, 117) + '…' : t;
}

/** what the card should say for this line (null = the song's own title and artist) */
export function cardFor(
  track: Pick<Track, 'title' | 'artist'>,
  line: string,
  mode: LockLyricsMode
): { title: string; artist: string } | null {
  const text = cleanLine(line);
  if (mode === 'off' || !text) return null;
  if (mode === 'title') return { title: text, artist: `${track.title} · ${track.artist}` };
  return { title: track.title, artist: text };
}

/**
 * Show `line` for `track` on the card (empty line / 'off' = the song's own title back).
 * Returns false when the card couldn't be written (the song hasn't reached the player yet).
 */
export function setLockLine(track: Track, line: string, mode: LockLyricsMode): boolean {
  return audioEngine.setLockScreenText(track.id, cardFor(track, line, mode));
}
