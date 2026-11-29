// The sung lyric line on the Lock Screen / Control Center "Now Playing" card (and on whatever
// else reads it: a car's screen, a Bluetooth headset with a display, the web's media controls).
//
// iOS: the HolySicAudioSession module posts the line; expo-audio's MediaController (patched at
// build time by scripts/ios/patch-expo-audio.js) shows it as long as the song it was sent for
// is still the one playing, so a late line can never land on the next song.
// Web: navigator.mediaSession.metadata gets the same title / artist (artwork kept).

import { Platform } from 'react-native';
import type { HolySicAudioSessionNative } from '../../../modules/holysic-audio-session';
import type { Track } from '../../types/music';

export type LockLyricsMode = 'off' | 'sub' | 'title';

let native: HolySicAudioSessionNative | null | undefined;
function mod(): HolySicAudioSessionNative | null {
  if (native !== undefined) return native;
  native = null;
  if (Platform.OS !== 'ios') return null;
  try {
    native = require('../../../modules/holysic-audio-session').HolySicAudioSessionModule ?? null;
  } catch {
    native = null;
  }
  return native ?? null;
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

let lastKey = '';

/** show `line` for `track` on the card (empty line / 'off' = the song's own title back) */
export function setLockLine(
  track: Pick<Track, 'title' | 'artist' | 'album'>,
  line: string,
  mode: LockLyricsMode
): void {
  const card = cardFor(track, line, mode);
  const key = card ? `${track.title}\u0000${card.title}\u0000${card.artist}` : `-${track.title}`;
  if (key === lastKey) return;
  lastKey = key;
  if (Platform.OS === 'ios') {
    const m = mod();
    if (!m?.setNowPlayingLine) return;
    try {
      if (card) m.setNowPlayingLine(track.title, card.title, card.artist);
      else m.setNowPlayingLine(null, null, null);
    } catch {
      // best-effort, like the rest of the Now Playing card
    }
    return;
  }
  if (Platform.OS === 'web') webLine(track, card);
}

function webLine(
  track: Pick<Track, 'title' | 'artist' | 'album'>,
  card: { title: string; artist: string } | null
): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const MM = (globalThis as any).MediaMetadata;
  if (!MM) return;
  try {
    const cur = navigator.mediaSession.metadata;
    // only touch the card while it still describes this song (the engine resets it per song)
    if (cur && cur.album !== (track.album || 'HolySic')) return;
    navigator.mediaSession.metadata = new MM({
      title: card ? card.title : track.title,
      artist: card ? card.artist : track.artist,
      album: track.album || 'HolySic',
      artwork: cur ? [...cur.artwork] : [],
    });
  } catch {
    // ignore
  }
}

/** forget what was sent (the next line is always pushed) — e.g. after the card was rebuilt */
export function resetLockLine(): void {
  lastKey = '';
}
