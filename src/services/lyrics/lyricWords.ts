// Words of a word-synced line, put back together: a word marked `joined` is a syllable written
// straight onto the next one ("beau" "ti" "ful" → "beautiful"), every other word is followed by
// a space. Used by everything that draws word timing (lyrics, PiP, widget) and by the editor.

import type { LyricsData, LyricWord } from '../../types/music';

/** what goes after word i: a space, or nothing (joined syllable / the last word) */
export function wordSep(words: readonly Pick<LyricWord, 'joined'>[], i: number): string {
  return i < words.length - 1 && !words[i].joined ? ' ' : '';
}

/** the line's text from its words */
export function joinWords(words: readonly Pick<LyricWord, 'text' | 'joined'>[]): string {
  let s = '';
  for (let i = 0; i < words.length; i++) s += words[i].text + wordSep(words, i);
  return s;
}

/**
 * Syllables joined into whole words (start of the first piece, end of the last) — for drawings
 * that place every word as its own box with a gap after it and can't glue two boxes together.
 */
export function groupJoined(words: readonly LyricWord[]): LyricWord[] {
  if (!words.some((w) => w.joined)) return words as LyricWord[];
  const out: LyricWord[] = [];
  let cur: LyricWord | null = null;
  for (const w of words) {
    if (cur) {
      cur = { text: cur.text + w.text, startSec: cur.startSec, endSec: w.endSec };
    } else cur = { text: w.text, startSec: w.startSec, endSec: w.endSec };
    if (!w.joined) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** export as LRC text (for the editor) */
export function lyricsToLrc(d: LyricsData): string {
  const ts = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s - m * 60;
    return `${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}`;
  };
  // the user's own text as they left it (lines not timed yet included)
  if (d.editText && d.editText.trim()) return d.editText;
  if (!d.synced) return d.lines.map((l) => l.text).join('\n');
  // everything the lyrics know survives a round trip through the editor: duet voice / backing
  // vocal tags, word timing (enhanced LRC), where a word ends before the next one starts
  return d.lines
    .map((l, idx) => {
      const tag = l.isBackground ? '{bg}' : l.agent ? `{agent:${l.agent}}` : '';
      const w = l.words;
      if (!w || !w.length) return `[${ts(Math.max(0, l.startSec))}]${tag}${l.text}`;
      const nextLine = d.lines[idx + 1]?.startSec;
      let body = '';
      w.forEach((x, i) => {
        body += `<${ts(Math.max(0, x.startSec))}>${x.text}`;
        const next = i < w.length - 1 ? w[i + 1].startSec : nextLine;
        if (x.endSec > x.startSec && (next === undefined || x.endSec < next - 0.05 || (i === w.length - 1 && x.endSec > next)))
          body += `<${ts(x.endSec)}>`;
        body += wordSep(w, i);
      });
      return `[${ts(Math.max(0, l.startSec))}]${tag}${body}`;
    })
    .join('\n');
}

// The LRC offset is subtracted when parsing, while the player adds its own delay.
export function copyTiming(text: string, sourceMs: number, targetMs: number) {
  if (sourceMs === targetMs) return text;
  const tag = /^([ \t]*)\[offset:\s*([+-]?\d+)\s*\]/im;
  const offset = Number(text.match(tag)?.[2] || 0) + targetMs - sourceMs;
  const value = '[offset:' + Math.round(offset) + ']';
  return tag.test(text) ? text.replace(tag, '$1' + value) : value + (text.includes('\r\n') ? '\r\n' : '\n') + text;
}
