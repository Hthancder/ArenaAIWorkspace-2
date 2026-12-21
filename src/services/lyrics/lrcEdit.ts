// Small, pure helpers for editing LRC text (the lyrics editor). The text is the source of truth:
// rows are read from it and every change writes it back, so lines without a time, tags ([ar:],
// [offset:]), duet / backing-vocal marks, word timing and the user's order all survive.
//
// Word timing is enhanced LRC: [00:12.00]<00:12.00>Khi <00:12.40>cầu <00:12.80>vồng<00:13.50>
//  • a word's tag is when it lights up; an empty tag after a word is where it ends
//  • text written straight onto the next tag, without a space, is a syllable of a longer word
//    ("<…>beau<…>ti<…>ful" lights up piece by piece and reads "beautiful")
//  • text with a space inside one tag lights up together ("<…>một hai" = one jump)

import { lrcTime } from './lyricWords';

export interface LrcRow {
  /** index of the line in the text */
  line: number;
  /** the line's (first) time in seconds, null = not timed yet */
  time: number | null;
  /** how many times the line is stamped (a chorus written once: [01:00][02:30]…) */
  stamps: number;
  /** the words as read (no time tags, no voice tag) */
  body: string;
  /** duet voice / backing vocal */
  voice: LrcVoice;
  /** the line has word timing */
  wordTimed: boolean;
  /** words in the line (as the word editor would split it) */
  wordCount: number;
}

export type LrcVoice = 'main' | 'v2' | 'bg';

export interface LrcWordEdit {
  text: string;
  /** when it lights up (null = not timed yet) */
  start: number | null;
  /** where it ends, when written (null = until the next word) */
  end: number | null;
  /** a syllable written straight onto the next word (no space) */
  joined: boolean;
}

export interface LrcLineParts {
  /** the leading [mm:ss.cc] tags, verbatim */
  stamps: string;
  time: number | null;
  stampCount: number;
  /** '{bg}' | '{agent:…}' | '' */
  tag: string;
  /** word timing written in the line (null = none) */
  words: LrcWordEdit[] | null;
  /** the plain text */
  body: string;
}

const LEAD_STAMPS = /^\s*((?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\])+)\s*/;
const FIRST_STAMP = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const ANY_STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META = /^\s*\[[a-z][a-z0-9_-]*:.*\]\s*$/i;
/** an [ar:] / [offset:]-style tag line (not a line to sing) */
export const isMetaLine = (raw: string) => META.test(raw);
const VOICE_TAG = /^\s*(\{bg\}(?:\{agent:[^}]*\})?|\{agent:[^}]*\}(?:\{bg\})?)\s*/i;
const WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
const HAS_WORD_TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/;
/** Chinese / Japanese / Korean: written without spaces, each character is a word to sing */
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;

const toSec = (m: RegExpMatchArray | string[]) =>
  Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(m[3]) / Math.pow(10, m[3].length) : 0);

const r2 = (s: number) => Math.round(s * 100) / 100;

/** [mm:ss.cc] */
export function lrcStamp(sec: number): string {
  return '[' + lrcTime(sec) + ']';
}

/** <mm:ss.cc> */
const wordStamp = (sec: number) => '<' + lrcStamp(sec).slice(1, -1) + '>';

/** m:ss.cc for the screen */
export function fmtLrcTime(sec: number): string {
  // Space in the controls is sized for two decimal places.
  return lrcTime(r2(sec)).replace(/^0(?=\d:)/, '');
}

// ───────────────────────────── one line ─────────────────────────────

export function parseLrcLine(raw: string): LrcLineParts {
  const lead = raw.match(LEAD_STAMPS);
  const stamps = lead ? lead[1] : '';
  let rest = lead ? raw.slice(lead[0].length) : raw.trim();
  const first = stamps.match(FIRST_STAMP);
  const stampCount = stamps ? (stamps.match(ANY_STAMP) || []).length : 0;
  const vt = rest.match(VOICE_TAG);
  const tag = vt ? vt[1] : '';
  if (vt) rest = rest.slice(vt[0].length);
  let words: LrcWordEdit[] | null = null;
  if (HAS_WORD_TAG.test(rest)) {
    words = [];
    const raws: string[] = [];
    const firstTag = rest.search(HAS_WORD_TAG);
    if (firstTag > 0 && rest.slice(0, firstTag).trim()) {
      words.push({ text: rest.slice(0, firstTag).trim(), start: null, end: null, joined: false });
      raws.push(rest.slice(0, firstTag));
    }
    const re = new RegExp(WORD_TAG.source + '([^<]*)', 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(rest)) !== null) {
      const t = toSec(m);
      const txt = m[4];
      if (txt.trim()) {
        words.push({ text: txt.trim(), start: t, end: null, joined: false });
        raws.push(txt);
      } else if (words.length) {
        words[words.length - 1].end = t;
        if (txt.length) raws[raws.length - 1] += txt;
      }
    }
    for (let i = 0; i < words.length - 1; i++) {
      if (!/\s$/.test(raws[i]) && !/^\s/.test(raws[i + 1])) words[i].joined = true;
    }
    if (!words.length) words = null;
  }
  const body = words
    ? words.map((w, i) => w.text + (i < words!.length - 1 && !w.joined ? ' ' : '')).join('')
    : rest.trim();
  return { stamps, time: first ? toSec(first) : null, stampCount, tag, words, body };
}

/** the words of a line for the word editor: its word timing, or its text split into words */
export function editWords(parts: LrcLineParts): LrcWordEdit[] {
  if (parts.words) return parts.words.map((w) => ({ ...w }));
  return splitText(parts.body);
}

/** text → words (spaces; Chinese / Japanese / Korean runs one character each) */
export function splitText(body: string): LrcWordEdit[] {
  const out: LrcWordEdit[] = [];
  for (const tok of body.split(/\s+/).filter(Boolean)) {
    if (CJK.test(tok)) {
      // each CJK character on its own, glued to the next; Latin runs inside stay together
      const pieces = tok.match(
        /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af][\p{M}]*|[^\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]+/gu
      ) || [tok];
      pieces.forEach((p, i) =>
        out.push({ text: p, start: null, end: null, joined: i < pieces.length - 1 })
      );
    } else out.push({ text: tok, start: null, end: null, joined: false });
  }
  return out;
}

export function voiceOf(tag: string): LrcVoice {
  if (/\{bg\}/i.test(tag)) return 'bg';
  const a = tag.match(/^\{agent:([^}]*)\}$/i);
  if (a && /2/.test(a[1])) return 'v2';
  return 'main';
}

const tagOf = (v: LrcVoice) => (v === 'bg' ? '{bg}' : v === 'v2' ? '{agent:v2}' : '');

/** the line's text, from its parts (words: null = plain text) */
export function buildLrcLine(
  parts: Pick<LrcLineParts, 'stamps' | 'tag' | 'body'>,
  words: LrcWordEdit[] | null
): string {
  const head = parts.stamps + parts.tag;
  if (!words || !words.length) return head + parts.body;
  let s = '';
  words.forEach((w, i) => {
    const t = w.start ?? 0;
    s += wordStamp(t) + w.text;
    const next = words[i + 1]?.start;
    if (w.end !== null && w.end > t && (next == null || w.end < next - 0.015))
      s += wordStamp(w.end);
    if (i < words.length - 1 && !w.joined) s += ' ';
  });
  return head + s;
}

// ───────────────────────────── the text ─────────────────────────────

// Rows are read from the text again after every edit — while tapping a fast song that is many
// times a second — but an edit touches one line: each line is read once and remembered (by its
// exact text), and the last whole result is kept too, so reading unchanged text costs nothing.
type RowInfo = Omit<LrcRow, 'line'> & { wordOrderBad: boolean };
const rowCache = new Map<string, RowInfo>();
function rowInfo(raw: string): RowInfo {
  let r = rowCache.get(raw);
  if (r) return r;
  const p = parseLrcLine(raw);
  const ws = p.words;
  let bad = false;
  if (ws)
    for (let k = 1; k < ws.length && !bad; k++) {
      const a = ws[k - 1].start;
      const b = ws[k].start;
      if (a !== null && b !== null && b < a - 0.001) bad = true;
    }
  r = {
    time: p.time,
    stamps: p.stampCount,
    body: p.body,
    voice: voiceOf(p.tag),
    wordTimed: !!ws,
    wordCount: ws ? ws.length : splitText(p.body).length,
    wordOrderBad: bad,
  };
  if (rowCache.size > 6000) rowCache.clear();
  rowCache.set(raw, r);
  return r;
}
let lastRowsText: string | null = null;
let lastRows: LrcRow[] = [];
let lastInfos: RowInfo[] = [];

/** the lines to time (blank lines and [ar:]-style tags skipped). Read-only: shared between calls */
export function lrcRows(text: string): LrcRow[] {
  if (text === lastRowsText) return lastRows;
  const out: LrcRow[] = [];
  const infos: RowInfo[] = [];
  const lines = text.split('\n');
  for (let line = 0; line < lines.length; line++) {
    const raw = lines[line];
    if (!raw.trim() || META.test(raw)) continue;
    const r = rowInfo(raw);
    // an unchanged line keeps its row object (so a list of rows redraws only the edited one)
    const k = out.length;
    if (lastInfos[k] === r && lastRows[k]?.line === line) {
      out.push(lastRows[k]);
      infos.push(r);
      continue;
    }
    infos.push(r);
    out.push({
      line,
      time: r.time,
      stamps: r.stamps,
      body: r.body,
      voice: r.voice,
      wordTimed: r.wordTimed,
      wordCount: r.wordCount,
    });
  }
  lastRowsText = text;
  lastRows = out;
  lastInfos = infos;
  return out;
}

function rewrite(text: string, line: number, f: (raw: string) => string): string {
  const lines = text.split('\n');
  if (line < 0 || line >= lines.length) return text;
  lines[line] = f(lines[line]);
  return lines.join('\n');
}

export function lineParts(text: string, line: number): LrcLineParts | null {
  const raw = text.split('\n')[line];
  return raw === undefined ? null : parseLrcLine(raw);
}

/** Keep source millisecond precision and separators; use integer units for minute carry. */
function editedStamp(original: string, sec: number): string {
  const m = original.match(/^([\[<])(\d+):(\d+)(?:([.:])(\d+))?([\]>])$/);
  if (!m) return original;
  const ms = Math.max(0, Math.round(sec * 1000));
  const digits = Math.max(m[5]?.length ?? 0, ms % 10 ? 3 : ms % 100 ? 2 : ms % 1000 ? 1 : 0);
  return m[1] + String(Math.floor(ms / 60000)).padStart(m[2].length, '0') + ':' +
    String(Math.floor(ms / 1000) % 60).padStart(m[3].length, '0') +
    (digits ? (m[4] ?? '.') + String(ms % 1000).padStart(3, '0').slice(0,digits) : '') + m[6];
}

/** move every word tag in a line by `delta` seconds */
function shiftWordTags(s: string, delta: number): string {
  if (!delta || !HAS_WORD_TAG.test(s)) return s;
  return s.replace(new RegExp(WORD_TAG.source, 'g'), (...m) =>
    editedStamp(m[0], toSec(m as unknown as string[]) + delta)
  );
}

/**
 * Set (or clear, with null) the line's time; extra times of a repeated line are kept. Word timing
 * moves along with the line; clearing the time turns the words back into plain text.
 */
export function setLrcTime(text: string, line: number, sec: number | null): string {
  return rewrite(text, line, (raw) => {
    const lead = raw.match(LEAD_STAMPS);
    let body = lead ? raw.slice(lead[0].length) : raw.trim();
    const rest = lead ? lead[1].replace(FIRST_STAMP, '') : '';
    const old = lead ? lead[1].match(FIRST_STAMP) : null;
    if (sec === null) {
      if (HAS_WORD_TAG.test(body)) {
        const p = parseLrcLine(body);
        body = p.tag + p.body;
      }
      return rest + body;
    }
    if (old) body = shiftWordTags(body, sec - toSec(old));
    if (old && lead) return lead[0].replace(old[0], editedStamp(old[0], sec)) + body;
    return lrcStamp(sec) + rest + body;
  });
}

/** move the line's time by `delta` s — and, with `ripple`, every timed line written after it */
export function shiftLrcTimes(text: string, line: number, delta: number, ripple: boolean): string {
  const lines = text.split('\n');
  for (const row of lrcRows(text)) {
    if (row.time === null || row.line < line || (!ripple && row.line !== line)) continue;
    lines[row.line] = setLrcTime(lines[row.line], 0, Math.max(0, row.time + delta));
  }
  return lines.join('\n');
}

/** every time in the text (all stamps of every line and its words) moved by `delta` s */
export function shiftAllTimes(text: string, delta: number): string {
  return text
    .split('\n')
    .map((raw) => {
      if (META.test(raw)) return raw;
      const lead = raw.match(LEAD_STAMPS);
      if (!lead) return raw;
      const stamps = lead[0].replace(new RegExp(ANY_STAMP.source, 'g'), (...m) =>
        editedStamp(m[0], toSec(m as unknown as string[]) + delta)
      );
      return stamps + shiftWordTags(raw.slice(lead[0].length), delta);
    })
    .join('\n');
}

/** all times taken out (plain lyrics again, voice marks kept) */
export function stripAllTimes(text: string): string {
  return text
    .split('\n')
    .filter((raw) => !META.test(raw) || /^\s*\[(ar|ti|al|by):/i.test(raw))
    .map((raw) => {
      if (META.test(raw)) return raw;
      const p = parseLrcLine(raw);
      return p.tag + p.body;
    })
    .join('\n');
}

/** tidy up: trims lines, single spaces, at most one blank line in a row, no blank ends */
export function cleanLrcText(text: string): string {
  const out: string[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/[\t ]+/g, ' ').trim();
    if (!line && (!out.length || out[out.length - 1] === '')) continue;
    out.push(line);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}

/** change the words of a line; its word timing is kept when the words still line up */
export function setLineBody(text: string, line: number, body: string): string {
  return rewrite(text, line, (raw) => {
    const p = parseLrcLine(raw);
    const nb = body.replace(/\s+/g, ' ').trim();
    if (p.words) {
      const next = splitText(nb);
      if (next.length === p.words.length) {
        const words = p.words.map((w, i) => ({ ...w, text: next[i].text, joined: next[i].joined }));
        return buildLrcLine(p, words);
      }
    }
    return p.stamps + p.tag + nb;
  });
}

export function setLineVoice(text: string, line: number, voice: LrcVoice): string {
  return rewrite(text, line, (raw) => {
    const p = parseLrcLine(raw);
    return buildLrcLine({ ...p, tag: tagOf(voice) }, p.words);
  });
}

/** a new line after `line` (−1 = at the top); returns the text and the new line's index */
export function insertLine(
  text: string,
  line: number,
  body: string,
  sec: number | null = null
): { text: string; line: number } {
  const lines = text.length ? text.split('\n') : [];
  const at = Math.max(0, Math.min(lines.length, line + 1));
  lines.splice(at, 0, (sec !== null ? lrcStamp(sec) : '') + body);
  return { text: lines.join('\n'), line: at };
}

export function deleteLine(text: string, line: number): string {
  const lines = text.split('\n');
  if (line < 0 || line >= lines.length) return text;
  lines.splice(line, 1);
  return lines.join('\n');
}

/** join a line with the next lyric line (the first one's time stays) */
export function mergeWithNext(text: string, line: number): string {
  const rows = lrcRows(text);
  const i = rows.findIndex((r) => r.line === line);
  const next = rows[i + 1];
  if (i < 0 || !next) return text;
  const a = parseLrcLine(text.split('\n')[line]);
  const b = parseLrcLine(text.split('\n')[next.line]);
  let merged: string;
  if (a.words && b.words) merged = buildLrcLine(a, [...a.words, ...b.words]);
  else merged = a.stamps + a.tag + (a.body + ' ' + b.body).trim();
  const lines = text.split('\n');
  lines[line] = merged;
  lines.splice(next.line, 1);
  return lines.join('\n');
}

/** a line written once with several times ([01:00][02:30]…) → one line per time, each placed
 *  in order among the others (so every repeat can get its own word timing) */
export function splitRepeats(text: string, line: number): string {
  const raw = text.split('\n')[line];
  if (raw === undefined) return text;
  const lead = raw.match(LEAD_STAMPS);
  if (!lead) return text;
  const times = [...lead[1].matchAll(new RegExp(ANY_STAMP.source, 'g'))].map((m) => toSec(m));
  if (times.length < 2) return text;
  const first = times[0];
  const body = raw.slice(lead[0].length);
  let lines = text.split('\n');
  lines.splice(line, 1);
  for (const t of [...times].sort((x, y) => x - y)) {
    const copy = lrcStamp(t) + shiftWordTags(body, t - first);
    const rows = lrcRows(lines.join('\n'));
    const after = rows.find((r) => r.time !== null && r.time > t);
    const at = after ? after.line : lines.length;
    lines = [...lines.slice(0, at), copy, ...lines.slice(at)];
  }
  return lines.join('\n');
}

/** All explicit starts on one row, including a chorus written only once. */
export function lrcStampTimes(raw:string):number[] {
  const tags=raw.match(LEAD_STAMPS)?.[1];
  return tags ? Array.from(tags.matchAll(ANY_STAMP),toSec) : [];
}

/** Equivalent to splitting each repeated row left-to-right. Keep opaque
 * metadata, untimed rows, equal times and user-authored order intact. The
 * max tree finds the first greater time without re-parsing the whole draft
 * between copies. Each bucket is just the copies before one surviving row. */
export function splitEveryRepeat(text:string):string {
  const lines=text.split('\n');
  const repeats:{slot:number;times:number[];body:string}[]=[];
  const initial=lines.map((line,slot)=>{
    const lead=line.match(LEAD_STAMPS);
    if(!lead)return -Infinity;
    const times=Array.from(lead[1].matchAll(ANY_STAMP),toSec);
    if(times.length>1)repeats.push({slot,times,body:line.slice(lead[0].length)});
    return times[0]??-Infinity;
  });
  if(!repeats.length)return text;
  let size=1;
  while(size<lines.length+1)size*=2;
  const max=new Float64Array(size*2).fill(-Infinity);
  max.set(initial,size);
  for(let i=size-1;i>0;i--)max[i]=Math.max(max[i*2],max[i*2+1]);
  const removed=new Set<number>();
  const buckets=new Map<number,{time:number;raw:string}[]>();
  const update=(slot:number,time:number)=>{
    let i=size+slot;
    max[i]=time;
    while(i>1){
      i>>>=1;
      const next=Math.max(max[i*2],max[i*2+1]);
      if(max[i]===next)break;
      max[i]=next;
    }
  };
  const nextSlot=(time:number)=>{
    if(max[1]<=time)return lines.length;
    let i=1;
    while(i<size)i=i*2+(max[i*2]>time?0:1);
    return i-size;
  };
  for(const r of repeats) {
    removed.add(r.slot);
    update(r.slot,buckets.get(r.slot)?.at(-1)?.time??-Infinity);
    const first=r.times[0];
    for(const time of r.times.sort((a,b)=>a-b)) {
      const slot=nextSlot(time);
      const bucket=buckets.get(slot)??[];
      if(!buckets.has(slot))buckets.set(slot,bucket);
      let lo=0,hi=bucket.length;
      while(lo<hi){
        const m=(lo+hi)>>>1;
        if(bucket[m].time<=time)lo=m+1;else hi=m;
      }
      bucket.splice(lo,0,{time,raw:lrcStamp(time)+shiftWordTags(r.body,time-first)});
      update(slot,Math.max(removed.has(slot)?-Infinity:initial[slot]??-Infinity,bucket[bucket.length-1].time));
    }
  }
  const out:string[]=[];
  for(let slot=0;slot<=lines.length;slot++) {
    for(const copy of buckets.get(slot)??[])out.push(copy.raw);
    if(slot<lines.length&&!removed.has(slot))out.push(lines[slot]);
  }
  return out.join('\n');
}

/** the row being sung at `sec` (latest time not after it), -1 before the first */
export function lrcRowAt(rows: LrcRow[], sec: number): number {
  let best = -1;
  let bestT = -Infinity;
  rows.forEach((r, i) => {
    if (r.time !== null && r.time <= sec && r.time >= bestT) {
      best = i;
      bestT = r.time;
    }
  });
  return best;
}

/** Prefer unfinished lines after the current playhead; wrap to the first only when needed. */
export function nextUntimedRow(rows: LrcRow[], after = -1): number {
  for (let i = Math.max(-1, after) + 1; i < rows.length; i++) {
    if (rows[i].time === null) return i;
  }
  return rows.findIndex((r) => r.time === null);
}

/** where the line ends: the next later line's time (or an estimate after the last line) */
const sortedLineTimes=new WeakMap<LrcRow[],{time:number;line:number}[]>();
/** Next distinct timestamp, excluding the edited row's previous stamp.
 * Duets, non-monotonic editor rows and equal starts keep their original semantics. */
export function lineEndForStamp(rows:LrcRow[],line:number,time:number,wordCount:number,durationSec:number):number {
  let index=sortedLineTimes.get(rows);
  if(!index){
    index=rows.flatMap(row=>row.time===null?[]:[{time:row.time,line:row.line}]).sort((a,b)=>a.time-b.time);
    sortedLineTimes.set(rows,index);
  }
  let lo=0,hi=index.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(index[mid].time<=time+.01)lo=mid+1;else hi=mid;
  }
  if(index[lo]?.line===line)lo++;
  if(index[lo])return index[lo].time;
  const guess=time+Math.max(2.5,wordCount*.55);
  return durationSec>time?Math.min(durationSec,guess):guess;
}
export function lineEndOf(rows: LrcRow[], i: number, durationSec: number): number {
  const r=rows[i];
  return r?.time==null?0:lineEndForStamp(rows,r.line,r.time,r.wordCount,durationSec);
}

export interface LrcIssue {
  row: number;
  kind: 'order' | 'untimed' | 'wordOrder';
}

/** what looks wrong: a line timed before the one above it, untimed lines, word times out of
 *  order */
export function lrcIssues(text: string): LrcIssue[] {
  const rows = lrcRows(text);
  const lines = text.split('\n');
  const out: LrcIssue[] = [];
  let prev = -Infinity;
  rows.forEach((r, i) => {
    if (r.time === null) {
      out.push({ row: i, kind: 'untimed' });
      return;
    }
    if (r.time < prev - 0.001) out.push({ row: i, kind: 'order' });
    prev = Math.max(prev, r.time);
    if (r.wordTimed && rowInfo(lines[r.line]).wordOrderBad) out.push({ row: i, kind: 'wordOrder' });
  });
  return out;
}

// ───────────────────────────── words ─────────────────────────────

/** relative length of a word to sing (letters, vowels count a little more) */
const weight = (w: string) =>
  Math.max(
    1,
    w.replace(/[^\p{L}\p{N}]/gu, '').length +
      (w.match(/[aeiouyàáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹ]/giu)
        ?.length || 0) *
        0.5
  );

/**
 * Every word gets a start: the timed ones keep theirs, the untimed ones are spread between their
 * timed neighbours (by length), the first starts with the line. Ends are kept where written.
 */
export function fillWordTimes(
  words: LrcWordEdit[],
  lineStart: number,
  lineEnd: number
): LrcWordEdit[] {
  const out = words.map((w) => ({ ...w }));
  const n = out.length;
  if (!n) return out;
  if (out[0].start === null) out[0].start = lineStart;
  let i = 0;
  while (i < n) {
    if (out[i].start !== null) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && out[j].start === null) j++;
    const a = out[i - 1].start as number;
    const aw = weight(out[i - 1].text);
    let b = j < n ? (out[j].start as number) : Math.max(lineEnd, a + 0.3 * (j - i + 1));
    if (j >= n) b = Math.max(a + 0.25 * (j - i + 1), b * 0.9 + a * 0.1);
    if (b <= a) b = a + 0.12 * (j - i + 1);
    const ws = [aw, ...out.slice(i, j).map((w) => weight(w.text))];
    const total = ws.reduce((x, y) => x + y, 0);
    let acc = aw;
    for (let k = i; k < j; k++) {
      out[k].start = r2(a + ((b - a) * acc) / total);
      acc += ws[k - i + 1];
    }
    i = j;
  }
  return out;
}

/** spread the words over the line: evenly, or by how long each one is */
export function distributeWords(
  words: LrcWordEdit[],
  lineStart: number,
  lineEnd: number,
  mode: 'even' | 'length'
): LrcWordEdit[] {
  const n = words.length;
  if (!n) return words;
  // Estimated word starts are useful; a generated trailing <time> would
  // incorrectly certify when the singer stopped. Retain only a real tag.
  const lastEnd = words[n - 1].end;
  const estimate = Math.max(0.2 * n, (lineEnd - lineStart) * 0.9);
  const span = lastEnd !== null && lastEnd > lineStart ? Math.min(lastEnd - lineStart, estimate) : estimate;
  const ws = words.map((w) => (mode === 'even' ? 1 : weight(w.text)));
  const total = ws.reduce((a, b) => a + b, 0);
  let acc = 0;
  return words.map((w, i) => {
    const start = r2(lineStart + (span * acc) / total);
    acc += ws[i];
    return {
      ...w,
      start,
      end: i === n - 1 && lastEnd !== null && lastEnd > start ? lastEnd : null,
    };
  });
}

/** times sorted back into reading order (the words keep their places, the times swap) */
export function sortWordTimes(words: LrcWordEdit[]): LrcWordEdit[] {
  const ts = words
    .map((w) => w.start)
    .filter((t): t is number => t !== null)
    .sort((a, b) => a - b);
  let k = 0;
  return words.map((w) => (w.start === null ? w : { ...w, start: ts[k++] }));
}

/** word i cut into pieces that light up one after another (the first keeps the start) */
export function splitWord(words: LrcWordEdit[], i: number, pieces: string[]): LrcWordEdit[] {
  const w = words[i];
  const ps = pieces.map((p) => p.trim()).filter(Boolean);
  if (!w || ps.length < 2) return words;
  const next =
    words[i + 1]?.start ?? w.end ?? (w.start !== null ? w.start + 0.4 * ps.length : null);
  const made: LrcWordEdit[] = ps.map((text, k) => ({
    text,
    start: k === 0 ? w.start : null,
    end: k === ps.length - 1 ? w.end : null,
    joined: k < ps.length - 1 ? true : w.joined,
  }));
  // spread the new pieces inside the old word's time
  if (w.start !== null && next !== null && next > w.start) {
    const total = ps.reduce((a, p) => a + weight(p), 0);
    let acc = 0;
    made.forEach((m, k) => {
      m.start = r2(w.start! + ((next - w.start!) * acc) / total);
      acc += weight(ps[k]);
    });
  }
  return [...words.slice(0, i), ...made, ...words.slice(i + 1)];
}

/** word i and the next light up together as one (a space kept unless they were syllables) */
export function mergeWords(words: LrcWordEdit[], i: number): LrcWordEdit[] {
  const a = words[i];
  const b = words[i + 1];
  if (!a || !b) return words;
  const m: LrcWordEdit = {
    text: a.text + (a.joined ? '' : ' ') + b.text,
    start: a.start ?? b.start,
    end: b.end,
    joined: b.joined,
  };
  return [...words.slice(0, i), m, ...words.slice(i + 2)];
}

export function toggleJoin(words: LrcWordEdit[], i: number): LrcWordEdit[] {
  if (i < 0 || i >= words.length - 1) return words;
  return words.map((w, k) => (k === i ? { ...w, joined: !w.joined } : w));
}

/** a guess at the syllables of a word (Latin script); CJK one character each */
export function guessSyllables(word: string): string[] {
  if (CJK.test(word)) return splitText(word).map((w) => w.text);
  const V = /[aeiouyàáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹ]/i;
  const chars = [...word];
  const isV = chars.map((c) => V.test(c));
  // vowel groups; the consonants between two of them are shared out
  const groups: [number, number][] = [];
  for (let i = 0; i < chars.length; i++) {
    if (!isV[i]) continue;
    const st = i;
    while (i + 1 < chars.length && isV[i + 1]) i++;
    groups.push([st, i]);
  }
  if (groups.length < 2) return [word];
  const KEEP = /^(th|ch|sh|ph|wh|gh|ng|nh|kh|tr|br|cr|dr|fr|gr|pr|bl|cl|fl|gl|pl|sl|qu)$/i;
  const cuts: number[] = [];
  for (let g = 0; g < groups.length - 1; g++) {
    const from = groups[g][1] + 1;
    const to = groups[g + 1][0]; // consonants are chars[from..to-1]
    const n = to - from;
    if (n <= 1) cuts.push(from);
    else {
      const tail = chars.slice(to - 2, to).join('');
      cuts.push(KEEP.test(tail) && n >= 2 ? to - 2 : to - 1);
    }
  }
  const out: string[] = [];
  let at = 0;
  for (const c of cuts) {
    if (c > at) out.push(chars.slice(at, c).join(''));
    at = c;
  }
  out.push(chars.slice(at).join(''));
  return out.filter(Boolean);
}

/** write the line's words back (untimed ones spread between their neighbours) */
export function setLineWords(
  text: string,
  line: number,
  words: LrcWordEdit[] | null,
  lineEnd: number
): string {
  return rewrite(text, line, (raw) => {
    const p = parseLrcLine(raw);
    if (!words) return p.stamps + p.tag + p.body;
    if (p.time === null) return raw;
    const filled = fillWordTimes(words, p.time, lineEnd);
    // a first word sung before the line's own time pulls the line earlier with it
    const first = filled[0]?.start ?? p.time;
    const stamps =
      first < p.time - 0.005 ? p.stamps.replace(FIRST_STAMP, lrcStamp(first)) : p.stamps;
    return buildLrcLine({ ...p, stamps }, filled);
  });
}

/** Estimate or remove word marks in a single pass, rather than rebuilding the entire
 * score twice for every line. Times need not be ordered (duets, replies, repeated cues). */
export function batchWordTiming(text: string, duration: number, mode: 'estimate' | 'clear') {
  const rows = lrcRows(text);
  const lines = text.split('\n');
  const starts = mode === 'clear' ? [] :
    rows.flatMap(r => r.time === null ? [] : [r.time]).sort((a,b) => a-b);
  let count = 0;
  for (const row of rows) {
    const raw = lines[row.line];
    if (mode === 'clear') {
      if (!row.wordTimed) continue;
      lines[row.line] = setLineWords(raw, 0, null, 0);
    } else {
      if (row.time === null || row.wordTimed || row.wordCount < 2) continue;
      // Same next-distinct-time rule as lineEndOf, including the 10 ms tolerance.
      let lo=0, hi=starts.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (starts[mid] <= row.time + 0.01) lo = mid + 1;
        else hi = mid;
      }
      const end = starts[lo] ?? lineEndOf([row], 0, duration);
      const words = distributeWords(editWords(parseLrcLine(raw)), row.time, end, 'length');
      lines[row.line] = setLineWords(raw, 0, words, end);
    }
    if (raw.endsWith('\r') && !lines[row.line].endsWith('\r')) lines[row.line] += '\r';
    count++;
  }
  return { text: count ? lines.join('\n') : text, count };
}
