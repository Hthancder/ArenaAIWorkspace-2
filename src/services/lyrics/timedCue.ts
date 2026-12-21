import type { LyricLine } from '../../types/music';

export type CueSpan = { start: number; end: number; line: LyricLine };
type RankedCue = CueSpan & { rank: number };

const timelines = new WeakMap<readonly LyricLine[], readonly CueSpan[]>();
const validStart = (line: LyricLine) => !line.estimated &&
  Number.isFinite(line.startSec) && line.startSec >= 0;
const gap = (line: LyricLine) => /^[\s•♪♫]*$/u.test(line.text);

// A short overlapping harmony must not replace a lead vocal. Two lead
// entrances can overlap too: show the newest that is genuinely still active.
function push(heap: RankedCue[], cue: RankedCue) {
  let index = heap.length;
  heap.push(cue);
  while (index > 0) {
    const parent = (index - 1) >>> 1;
    if (heap[parent].rank >= cue.rank) break;
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = cue;
}
function expire(heap: RankedCue[], at: number) {
  while (heap.length && heap[0].end <= at) {
    const tail = heap.pop()!;
    if (!heap.length) break;
    let index = 0;
    for (;;) {
      const left = 2 * index + 1;
      if (left >= heap.length) break;
      const best = left + (left + 1 < heap.length && heap[left + 1].rank > heap[left].rank ? 1 : 0);
      if (heap[best].rank <= tail.rank) break;
      heap[index] = heap[best];
      index = best;
    }
    heap[index] = tail;
  }
}

// The saved/editor document publishes a new immutable line array on change.
// Share the index across the miniplayer, passage browser and scrub rail; the
// clock path only needs a binary search, not repeated karaoke scans.
export function timedCueSpans(lines: readonly LyricLine[]): readonly CueSpan[] {
  const cached = timelines.get(lines);
  if (cached) return cached;
  const ordered = lines.filter(validStart).sort((a, b) => a.startSec - b.startSec);
  const cues: RankedCue[] = [];
  let nextLead=Infinity,nextAny=Infinity,nextBreak=Infinity;
  for (let last = ordered.length; last > 0;) {
    const at = ordered[last - 1].startSec;
    let first=last-1,hasLeadOrBreak=false,hardBreak=false;
    while (first > 0 && ordered[first - 1].startSec === at) first--;
    for (let i = last - 1; i >= first; i--) {
      const line = ordered[i], blank = gap(line);
      // For a lead with no trusted stop, a backing entry is not a boundary.
      // Real next entrances/breaks and the existing 12-second tail bound are.
      hasLeadOrBreak ||= blank || !line.isBackground;
      // A deliberately timed, unassigned rest is a display boundary. A
      // backing singer's mark never silences an ongoing lead.
      if(blank){
        hardBreak ||= !line.isBackground&&!line.agent&&/[•♪♫]/u.test(line.text);
        continue;
      }
      const knownEnd = line.endSec != null && Number.isFinite(line.endSec) &&
        line.endSec > at && !line.endEstimated;
      const natural=knownEnd?line.endSec!:Math.min(line.isBackground?nextAny:nextLead,at+12);
      cues.push({start:at,end:Math.min(natural,nextBreak),line,rank:i});
    }
    nextAny = at;
    if(hasLeadOrBreak)nextLead=at;
    if(hardBreak)nextBreak=at;
    last = first;
  }
  cues.reverse();
  const times = Array.from(new Set(cues.flatMap(cue => [cue.start, cue.end]))).sort((a, b) => a - b);
  const main: RankedCue[] = [], harmony: RankedCue[] = [], spans: CueSpan[] = [];
  let index = 0;
  for (let i = 0; i + 1 < times.length; i++) {
    const start = times[i], end = times[i + 1];
    while (index < cues.length && cues[index].start <= start) {
      const cue = cues[index++];
      push(cue.line.isBackground ? harmony : main, cue);
    }
    expire(main, start);
    expire(harmony, start);
    const line = (main[0] ?? harmony[0])?.line;
    if (!line) continue;
    const prev = spans[spans.length - 1];
    if (prev?.line === line && prev.end === start) prev.end = end;
    else spans.push({start, end, line});
  }
  timelines.set(lines, spans);
  return spans;
}

export function timedCueAt(lines: readonly LyricLine[], seconds: number, offset: number) {
  const at = seconds - offset;
  if (!Number.isFinite(at) || at < 0) return;
  const spans = timedCueSpans(lines);
  let lo = 0, hi = spans.length;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    if (spans[middle].start <= at) lo = middle + 1;
    else hi = middle;
  }
  const cue = spans[lo - 1];
  return cue && at < cue.end ? cue.line : undefined;
}
