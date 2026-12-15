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

/** The file's positive offset makes lyrics earlier. The Player delay does the opposite.
 * An editor that shows raw tags must convert both; parsed previews already include the file shift. */
export function fileOffsetSec(text: string): number {
  const ms = Number(text.match(/^[^\S\r\n]*\[offset:[^\S\r\n]*([+-]?\d+)[^\S\r\n]*\]/im)?.[1] || 0);
  return Number.isSafeInteger(ms) ? ms / 1000 : 0;
}

/** Round once before splitting minutes, and never demote an authored millisecond to centiseconds. */
export function lrcTime(sec: number): string {
  const ms = Number.isFinite(sec) ? Math.max(0, Math.round(sec * 1000)) : 0;
  const fraction = String(ms % 1000).padStart(3, '0');
  return String(Math.floor(ms / 60000)).padStart(2,'0') + ':' +
    String(Math.floor(ms / 1000) % 60).padStart(2,'0') + '.' + (ms % 10 ? fraction : fraction.slice(0,2));
}

/** Display fallbacks must not turn into a timestamp when a saved lyric is
 * copied into the editor. Old offline files predate the provenance flag. */
export function estimatedVoiceEnd(line: LyricsData['lines'][number], terminal: boolean): boolean {
  if (line.endEstimated !== undefined) return line.endEstimated;
  if (!terminal) return false;
  const last = line.words?.[line.words.length - 1];
  return (/^line-\d+-/.test(line.id) && line.endSec === line.startSec + 6 && last?.endSec !== line.endSec) ||
    (/^ylp-\d+$/.test(line.id) && (line.endSec === line.startSec + 4 || !!last && Math.abs(last.endSec-last.startSec-.35)<.0001));
}

/** export as LRC text (for the editor) */
export function lyricsToLrc(d: LyricsData): string {
  const ts = lrcTime;
  // the user's own text as they left it (lines not timed yet included)
  if (d.editText && d.editText.trim()) return d.editText;
  if (!d.synced) return d.lines.map((l) => l.text).join('\n');
  // everything the lyrics know survives a round trip through the editor: duet voice / backing
  // vocal tags, word timing (enhanced LRC), where a word ends before the next one starts
  return d.lines
    .map((l, idx) => {
      const tag = (l.agent ? `{agent:${l.agent}}` : '') + (l.isBackground ? '{bg}' : '');
      const w = l.words;
      if (!w || !w.length) {
        // A provider may time the whole final phrase without timing words.
        // A standard rest preserves that real end without inventing word tags.
        const stop = !l.estimated && l.endEstimated===false && idx===d.lines.length-1 &&
          l.endSec!==undefined && Number.isFinite(l.endSec) && l.endSec>l.startSec &&
          !/^[•♪♫\s]*$/.test(l.text) ? `\n[${ts(l.endSec)}]♪` : '';
        return `[${ts(Math.max(0, l.startSec))}]${tag}${l.text}${stop}`;
      }
      const tail = w[w.length - 1];
      // An intermediate untagged word is drawn for at most 450 ms even
      // when its line lasts longer. If the next verse is later removed,
      // the freshly exported text must not acquire an artificial end.
      const displayTail = l.endEstimated === undefined && /^line-\d+-/.test(l.id) &&
        (l.endSec !== tail.endSec || (d.lines[idx + 1]?.startSec === tail.endSec && tail.endSec-tail.startSec <= .450001));
      const unknown = l.estimated || displayTail || estimatedVoiceEnd(l, idx === d.lines.length - 1);
      let body = '';
      w.forEach((x, i) => {
        body += `<${ts(Math.max(0, x.startSec))}>${x.text}`;
        // A singer may end exactly on the next voice's entry. Do not
        // discard that mark, or invent one from the display-only 450 ms.
        const last = i === w.length - 1;
        if (x.endSec > x.startSec && (last ? !unknown : x.endSec < w[i + 1].startSec - .05))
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
