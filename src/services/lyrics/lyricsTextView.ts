// The lyrics editor's "just the words" view: the LRC text with every code hidden — no [00:12.50],
// no <00:12.80> word times, no {bg} / {agent:…} voice marks, no [ar:] tags — one sung line per
// line, as anyone would type lyrics. Editing that plain text writes back into the LRC and keeps
// everything it can:
//
//  • an unchanged line keeps its raw text exactly (time, voice, word timing)
//  • a line whose words were edited keeps its time and voice; its word timing follows the words
//    (a word fixed in place keeps its time, a removed word takes its time with it, a new word gets
//    an estimated time between its neighbours — reported, so it can be checked)
//  • Enter in the middle of a line splits it: both halves keep their words' timing, the second
//    half starts at its first word's time; joining two lines back does the reverse
//  • a new line has no time yet (the editor spreads it between its timed neighbours)
//  • a line typed with its own codes ([00:12.00]…, {bg}…) is taken exactly as typed
//
// The editor runs this on every change, so each change is small (a letter, a split, a join, a
// paste) — which is exactly what keeps the timing intact.

import {
  buildLrcLine,
  isMetaLine,
  lrcStamp,
  LrcLineParts,
  LrcWordEdit,
  parseLrcLine,
  splitText,
} from './lrcEdit';

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const r2 = (s: number) => Math.round(s * 100) / 100;

const partsCache = new Map<string, LrcLineParts>();
function partsOf(raw: string): LrcLineParts {
  let p = partsCache.get(raw);
  if (!p) {
    p = parseLrcLine(raw);
    if (partsCache.size > 4000) partsCache.clear();
    partsCache.set(raw, p);
  }
  return p;
}

/** a timed line with no words (an instrumental gap / where the line before ends) */
export const GAP_MARK = '♪';

/** how a raw (non-tag) LRC line reads in the words view */
function shownOf(raw: string): string {
  if (!raw.trim()) return '';
  const p = partsOf(raw);
  return p.body || (p.stamps ? GAP_MARK : '');
}

/** the words of the LRC, one line per sung line (tag lines like [ar:] are hidden) */
export function lyricsTextOnly(lrc: string): string {
  if (!lrc) return '';
  const out: string[] = [];
  for (const raw of lrc.split('\n')) if (!isMetaLine(raw)) out.push(shownOf(raw));
  return out.join('\n');
}

/** line `k` of the words view → its line in the LRC text (−1 when there is none) */
export function lrcLineOfTextLine(lrc: string, k: number): number {
  const lines = lrc.split('\n');
  let n = -1;
  for (let i = 0; i < lines.length; i++) {
    if (isMetaLine(lines[i])) continue;
    if (++n === k) return i;
  }
  return -1;
}

export interface TextMergeResult {
  text: string;
  /** new words in word-timed lines that got an estimated time */
  guessed: number;
  /** word-timed lines that lost their word timing (joined with a line that had none) */
  lost: number;
}

interface Entry {
  raw: string;
  key: string;
}

/** write an edit of the words view back into the LRC */
export function mergeTextEdit(prevLrc: string, nextPlain: string): TextMergeResult {
  const meta: string[] = [];
  const entries: Entry[] = [];
  for (const raw of prevLrc.length ? prevLrc.split('\n') : []) {
    if (isMetaLine(raw)) meta.push(raw);
    else entries.push({ raw, key: norm(shownOf(raw)) });
  }
  const next = nextPlain.length ? nextPlain.replace(/\r\n?/g, '\n').split('\n') : [];
  const keys = next.map(norm);

  // the unchanged lines at both ends (a keystroke touches one place: the middle is tiny)
  let a = 0;
  while (a < entries.length && a < next.length && entries[a].key === keys[a]) a++;
  let b = 0;
  while (
    b < entries.length - a &&
    b < next.length - a &&
    entries[entries.length - 1 - b].key === keys[next.length - 1 - b]
  )
    b++;
  if (a === entries.length && a === next.length) return { text: prevLrc, guessed: 0, lost: 0 };

  const D = entries.slice(a, entries.length - b);
  const I = next.slice(a, next.length - b);
  const IK = keys.slice(a, keys.length - b);

  // lines that stayed the same in the middle (moved lines, edits in two places at once)
  const pairs =
    D.length * I.length <= 160000
      ? lcsPairs(
          D.map((e) => e.key),
          IK
        )
      : [];

  // a line cut and pasted somewhere else (same words, another place) keeps its raw text
  const keptD = new Set(pairs.map((x) => x[0]));
  const keptI = new Set(pairs.map((x) => x[1]));
  const loose = new Map<string, number[]>();
  D.forEach((e, k) => {
    if (keptD.has(k) || !e.key) return;
    const q = loose.get(e.key);
    if (q) q.push(k);
    else loose.set(e.key, [k]);
  });
  const moved = new Map<number, number>(); // new index → old index
  IK.forEach((key, k) => {
    if (keptI.has(k) || !key) return;
    const q = loose.get(key);
    if (q?.length) moved.set(k, q.shift() as number);
  });
  const movedFrom = new Set(moved.values());

  const mid: string[] = [];
  let guessed = 0;
  let lost = 0;
  let di = 0;
  let ii = 0;
  const gap = (dEnd: number, iEnd: number) => {
    // the old lines of this gap (moved ones are placed where they went), handed out in order to
    // the runs of new lines between the moved ones; the last run takes whatever is left
    const old: Entry[] = [];
    for (let k = di; k < dEnd; k++) if (!movedFrom.has(k)) old.push(D[k]);
    let dp = 0;
    let i0 = ii;
    const run = (iTo: number, last: boolean) => {
      const take = last ? old.length - dp : Math.min(iTo - i0, old.length - dp);
      const res = resolveBlock(old.slice(dp, dp + take), I.slice(i0, iTo));
      dp += take;
      mid.push(...res.lines);
      guessed += res.guessed;
      lost += res.lost;
    };
    for (let k = ii; k < iEnd; k++) {
      const from = moved.get(k);
      if (from === undefined) continue;
      run(k, false);
      mid.push(D[from].raw);
      i0 = k + 1;
    }
    run(iEnd, true);
  };
  for (const [pd, pi] of pairs) {
    gap(pd, pi);
    mid.push(D[pd].raw);
    di = pd + 1;
    ii = pi + 1;
  }
  gap(D.length, I.length);

  const out = [
    ...meta,
    ...entries.slice(0, a).map((e) => e.raw),
    ...mid,
    ...entries.slice(entries.length - b).map((e) => e.raw),
  ];
  return { text: out.join('\n'), guessed, lost };
}

/** longest common run of equal lines, as [old index, new index] pairs in order */
function lcsPairs(x: string[], y: string[]): [number, number][] {
  const n = x.length;
  const m = y.length;
  if (!n || !m) return [];
  const w = m + 1;
  const dp = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i * w + j] =
        x[i] === y[j]
          ? dp[(i + 1) * w + j + 1] + 1
          : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
  const out: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push([i, j]);
      i++;
      j++;
    } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++;
    else j++;
  }
  return out;
}

/** a line typed with its own codes is taken as typed */
const typedCoded = (line: string) => {
  const p = parseLrcLine(line);
  return !!(p.stamps || p.tag || p.words);
};

/** a new line from the words view (no time yet) */
const newLine = (line: string) => (typedCoded(line) ? line : norm(line));

interface Res {
  lines: string[];
  guessed: number;
  lost: number;
}

/** old lines D became new lines I (none of them equal) */
function resolveBlock(D: Entry[], I: string[]): Res {
  if (!I.length) return { lines: [], guessed: 0, lost: 0 };
  if (!D.length) return { lines: I.map(newLine), guessed: 0, lost: 0 };
  if (!I.some(typedCoded)) {
    const re = regroup(D, I);
    if (re) return re;
  }
  // line by line: the first lines keep their old line's time, the rest are new
  const lines: string[] = [];
  let guessed = 0;
  for (let k = 0; k < I.length; k++) {
    if (k < D.length && !typedCoded(I[k])) {
      const r = editLine(D[k].raw, I[k]);
      lines.push(r.line);
      guessed += r.guessed;
    } else lines.push(newLine(I[k]));
  }
  return { lines, guessed, lost: 0 };
}

interface FlatWord {
  w: LrcWordEdit;
  d: number;
  first: boolean;
  timed: boolean;
}

/** the same words, broken into lines differently (a split or a join): every word keeps its time */
function regroup(D: Entry[], I: string[]): Res | null {
  const flat: FlatWord[] = [];
  D.forEach((e, d) => {
    const p = partsOf(e.raw);
    const ws = p.words ? p.words : splitText(p.body);
    ws.forEach((w, k) => flat.push({ w, d, first: k === 0, timed: !!p.words }));
  });
  const split = I.map((l) => (norm(l) === GAP_MARK ? [] : splitText(l)));
  const total = split.reduce((n, x) => n + x.length, 0);
  if (total !== flat.length || !total) return null;
  let k = 0;
  for (const ws of split) for (const w of ws) if (w.text !== flat[k++].w.text) return null;

  const lines: string[] = [];
  let lost = 0;
  let pos = 0;
  const usedFirst = new Set<number>();
  // the timed gaps (♪) and blank lines go back in order
  const gaps = D.filter((e) => shownOf(e.raw) === GAP_MARK).map((e) => e.raw);
  split.forEach((ws, j) => {
    if (!ws.length) {
      lines.push(norm(I[j]) === GAP_MARK ? (gaps.shift() ?? GAP_MARK) : '');
      return;
    }
    const slice = flat.slice(pos, pos + ws.length);
    pos += ws.length;
    const src = partsOf(D[slice[0].d].raw);
    // the line's time: its old line's (chorus repeats too) when it starts where that line did;
    // otherwise when its first word is sung
    let stamps = '';
    if (slice[0].first && !usedFirst.has(slice[0].d)) {
      stamps = src.stamps;
      usedFirst.add(slice[0].d);
    } else if (slice[0].timed && slice[0].w.start !== null) stamps = lrcStamp(slice[0].w.start);
    const allTimed = slice.every((x) => x.timed);
    if (!allTimed && slice.some((x) => x.timed)) lost++;
    const body = norm(I[j]);
    const words = allTimed
      ? slice.map((x, i) => ({
          ...x.w,
          joined: ws[i].joined && i < slice.length - 1,
          // a word that now ends its line keeps its end only when it had one
          end: x.w.end,
        }))
      : null;
    lines.push(buildLrcLine({ stamps, tag: src.tag, body }, words));
  });
  return { lines, guessed: 0, lost };
}

/** one line's words edited: its time and voice stay; word timing follows the words */
export function editLine(raw: string, typed: string): { line: string; guessed: number } {
  const p = partsOf(raw);
  const body = norm(typed);
  // ♪ on a timed line is its instrumental gap; on an untimed one it is just a note to show
  if (body === GAP_MARK) return { line: p.stamps ? p.stamps + p.tag : p.tag + body, guessed: 0 };
  // emptied, it keeps its time: words typed into it next are sung then (retyping a line)
  if (!p.words) return { line: p.stamps + p.tag + body, guessed: 0 };
  const nw = splitText(body);
  if (!nw.length) return { line: p.stamps + p.tag, guessed: 0 };
  const ow = p.words;
  // words that stayed: the longest common run; between them, words pair up in place
  const pairs = lcsPairs(
    ow.map((w) => w.text),
    nw.map((w) => w.text)
  );
  const out: LrcWordEdit[] = nw.map((w) => ({ ...w, start: null, end: null }));
  const fill = (o0: number, o1: number, n0: number, n1: number) => {
    // a run of old words became a run of new ones: the same count keeps every time (fixes in
    // place); otherwise the overlap keeps its times and the extra new words are estimated below
    for (let k = 0; k < n1 - n0 && k < o1 - o0; k++) {
      out[n0 + k].start = ow[o0 + k].start;
      out[n0 + k].end = n1 - n0 === o1 - o0 ? ow[o0 + k].end : null;
    }
  };
  let po = 0;
  let pn = 0;
  for (const [o, n] of pairs) {
    fill(po, o, pn, n);
    out[n].start = ow[o].start;
    out[n].end = ow[o].end;
    po = o + 1;
    pn = n + 1;
  }
  fill(po, ow.length, pn, nw.length);
  // new words: evenly between the words around them
  const lineT = p.time;
  let guessed = 0;
  for (let k = 0; k < out.length; k++) {
    if (out[k].start !== null) continue;
    let e = k;
    while (e < out.length && out[e].start === null) e++;
    const runLen = e - k;
    const left = k > 0 ? (out[k - 1].start as number) : lineT;
    const right = e < out.length ? (out[e].start as number) : null;
    const L = left ?? (right !== null ? Math.max(0, right - 0.3 * (runLen + 1)) : 0);
    const R = right ?? L + 0.3 * (runLen + 1);
    for (let j = 0; j < runLen; j++) out[k + j].start = r2(L + ((R - L) * (j + 1)) / (runLen + 1));
    guessed += runLen;
    k = e - 1;
  }
  return { line: buildLrcLine(p, out), guessed };
}

/** change the words of LRC line `line` (its time, voice and word timing follow, as above) */
export function setLineText(
  text: string,
  line: number,
  typed: string
): { text: string; guessed: number } {
  const lines = text.split('\n');
  if (line < 0 || line >= lines.length) return { text, guessed: 0 };
  if (norm(typed) === norm(shownOf(lines[line]))) return { text, guessed: 0 };
  const r = editLine(lines[line], typed);
  lines[line] = r.line;
  return { text: lines.join('\n'), guessed: r.guessed };
}
