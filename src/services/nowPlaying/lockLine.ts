// The sung lyric line on the Lock Screen / Control Center "Now Playing" card (and on whatever
// else reads it: a car's screen, a Bluetooth headset with a display, the web's media controls).
//
// Written through the audio engine with expo-audio's own `updateLockScreenMetadata`: the text
// becomes the player's metadata, so every later status tick keeps showing it, and it is only
// accepted for the song still playing (a late line can never land on the next song). The cover
// is loaded once per song (scripts/ios/patch-expo-audio.js), so a new line costs no download.
//
// iOS draws the card (font, colours, layout); an app only chooses its text. So the craft is in
// the text: a ♪ marks the sung line, a long line is broken in two at a natural pause so it reads
// whole instead of being cut, the next line waits underneath (karaoke), and an instrumental
// break shows the song again — with the first words of what comes next a few seconds early.

import { useSyncExternalStore } from 'react';
import { audioEngine } from '../audio/audioEngine';
import type { LyricLine, Track } from '../../types/music';

export type LockLyricsMode = 'off' | 'karaoke' | 'sub' | 'title';

/** the card's text: big line, small line, and the album shown after the small line ('' = none) */
export interface LockCard {
  title: string;
  artist: string;
  album?: string;
}

/** what the feature is doing right now (shown in Settings, to tell "no lyrics" from "broken") */
export type LockLineStatus =
  | { state: 'off' }
  | { state: 'idle' } // nothing playing
  | { state: 'noLyrics' }
  | { state: 'untimed' }
  | { state: 'between'; card: LockCard | null } // intro, break, outro
  | { state: 'showing'; line: string; card: LockCard }
  | { state: 'failed' };

let status: LockLineStatus = { state: 'idle' };
const subs = new Set<() => void>();
const cardKey = (c: LockCard | null | undefined) =>
  c ? `${c.title}\u0000${c.artist}\u0000${c.album ?? '\u0001'}` : '';
export function setLockStatus(next: LockLineStatus): void {
  const k = (s: LockLineStatus) =>
    s.state + (s.state === 'showing' || s.state === 'between' ? cardKey(s.card) : '');
  if (k(next) === k(status)) return;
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

/** past this many characters a line no longer fits the card's big line on a phone */
const FITS = 26;
/** wide scripts (CJK, kana, Hangul) fill the line in about half as many characters */
const WIDE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;

/**
 * A line too long for one row, broken in two where it breathes: at the space nearest the middle,
 * preferring one right after a comma / full stop. Null when it fits (or can't be broken).
 */
export function splitLine(text: string): [string, string] | null {
  const wide = WIDE.test(text);
  const limit = wide ? 14 : FITS;
  if (text.length <= limit) return null;
  const mid = text.length / 2;
  let best = -1;
  let bestD = Infinity;
  for (let i = 1; i < text.length - 1; i++) {
    if (text[i] !== ' ') continue;
    let d = Math.abs(i - mid);
    if (/[,;:!?.、，。！？]/.test(text[i - 1])) d -= 5;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best > 0) return [text.slice(0, best).trim(), text.slice(best + 1).trim()];
  // no spaces at all (Chinese, Japanese): halve it
  if (wide) {
    const cut = Math.ceil(text.length / 2);
    return [text.slice(0, cut), text.slice(cut)];
  }
  return null;
}

/** the next line that has words, after `index` */
function nextSung(lines: LyricLine[], index: number): { text: string; at: number } | null {
  for (let i = Math.max(0, index + 1); i < lines.length; i++) {
    const t = cleanLine(lines[i].text);
    if (t && !lines[i].isBackground) return { text: t, at: lines[i].startSec };
  }
  return null;
}

/** how early the next line shows during a break / the intro */
const PREVIEW_SEC = 4;

/**
 * The card for this moment. `pos` is the position on the lyrics' clock (seconds, offset
 * applied). Null = the song's own card (title, artist, album).
 */
export function lockCardFor(
  track: Pick<Track, 'title' | 'artist'>,
  lines: LyricLine[],
  index: number,
  pos: number,
  mode: LockLyricsMode
): LockCard | null {
  if (mode === 'off' || !lines.length) return null;
  const cur = index >= 0 ? cleanLine(lines[index]?.text) : '';
  const next = nextSung(lines, index);
  const song = `${track.title} · ${track.artist}`;
  if (!cur) {
    // intro / instrumental break / outro: the song — and, a few seconds early, what comes next
    const soon = !!next && next.at - pos <= PREVIEW_SEC && next.at - pos > -0.5;
    if (!soon || mode === 'title') return null;
    return { title: track.title, artist: `› ${next!.text}`, album: '' };
  }
  if (mode === 'sub') return { title: track.title, artist: `♪ ${cur}`, album: '' };
  if (mode === 'title') return { title: `♪ ${cur}`, artist: song, album: '' };
  // karaoke: the sung line big, the next one waiting underneath; a long line takes both rows
  const parts = splitLine(cur);
  if (parts) return { title: `♪ ${parts[0]}`, artist: parts[1], album: '' };
  return { title: `♪ ${cur}`, artist: next ? `› ${next.text}` : song, album: '' };
}

/**
 * Put `card` on the Lock Screen for `track` (null = the song's own title back).
 * Returns false when the card couldn't be written (the song hasn't reached the player yet).
 */
export function setLockCard(track: Track, card: LockCard | null): boolean {
  return audioEngine.setLockScreenText(track.id, card);
}

/** sample lines for the Settings preview (when nothing with lyrics is playing) */
export const SAMPLE_LINES_VI = [
  'Khi cầu vồng lên sau cơn bão',
  'Em sẽ thấy nắng ấm trở về',
  'Từng giọt mưa rơi trên phố vắng, như lời thì thầm của đêm',
  'Và anh vẫn ở đây',
];
export const SAMPLE_LINES_EN = [
  'When the rainbow comes after the storm',
  'You will see the sun again',
  'Every drop of rain on the empty street, like the night whispering',
  'And I am still here',
];
