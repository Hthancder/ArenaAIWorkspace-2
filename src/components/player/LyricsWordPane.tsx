// Word-by-word timing ("nhảy chữ") for one line of the lyrics editor.
//
//  • the line as karaoke chips that light up with the music (exactly how the lyrics will play)
//  • a timeline strip of the line: every word as a block, a playhead; drag a word's edges to move
//    where it starts / ends, tap the strip to hear from there
//  • the big pad: tap it each time a word is sung — press-in is the start (no waiting for the
//    finger to lift), holding it on a long note writes where that word ends; the last word moves
//    on to the next line, so a whole song can be timed word by word from nothing
//  • per word: nudge, set to now, hear it, end here, split into syllables, merge, glue / space,
//    rename, start tapping from it; per line: spread evenly / by length, tap again, loop, clear
//
// The text stays the source of truth: everything is written straight back as enhanced LRC.

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, {
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Animated,
  LayoutChangeEvent,
  PanResponder,
  PanResponderInstance,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import {
  distributeWords,
  editWords,
  fmtLrcTime,
  guessSyllables,
  LrcRow,
  LrcWordEdit,
  lineEndOf,
  lineEndForStamp,
  lrcRows,
  mergeWords,
  parseLrcLine,
  setLineWords,
  setLrcTime,
  sortWordTimes,
  splitRepeats,
  splitWord,
  toggleJoin,
} from '../../services/lyrics/lrcEdit';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { AppActivity } from '../../services/appActivity';
import { PlaybackClock } from '../../services/audio/playbackClock';
import type { NowLyr } from './LyricsTimingPane';
import { PadTouch, TapPad } from './TapPad';
import { useNowValue, useStableTimeEdge } from './useLyricNow';
import {
  applyTaps,
  chipLive,
  createTapLive,
  TapEvent,
  TapFlush,
  TapLive,
  TapLiveStore,
} from '../../services/lyrics/tapBatch';
import { discardWordEditDraft } from '../../services/lyrics/wordEditDraft';

/** when a run of taps is written into the text */
type TapCommitMode = 'rest' | 'pause' | 'line';
/** 'rest': written once the hand has rested this long */
const REST_MS = 1600;

const r2 = (s: number) => Math.round(s * 100) / 100;
const rel = (t: number | null, base: number | null) =>
  t === null
    ? '–'
    : base === null
      ? fmtLrcTime(t)
      : `${t - base >= 0 ? '+' : '−'}${Math.abs(t - base).toFixed(2)}`;

export interface WordPaneProps {
  text: string;
  /** `kind`: a run of the same quick edit (tapping, nudging) is one undo step */
  onChange: (next: string, kind?: string) => void;
  rows: LrcRow[];
  cursor: number;
  setCursor: (i: number) => void;
  durationSec: number;
  /** lyrics time now (the song's sync offset taken off); `tap` also takes off the finger lag */
  nowLyr: NowLyr;
  /** jump to a lyrics time */
  seekLyr: (t: number, play?: boolean) => void;
  /** hear a piece and stop by itself */
  playRange: (from: number, to: number) => void;
  isPlaying: boolean;
  offset: number;
  /** the live preview card (null = hidden) */
  preview: React.ReactNode;
}

export const LyricsWordPane = React.memo<WordPaneProps>(function LyricsWordPane({
  text,
  onChange,
  rows,
  cursor,
  setCursor,
  durationSec,
  nowLyr,
  seekLyr,
  playRange,
  isPlaying,
  offset,
  preview,
}) {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette, prefs, updatePrefs, haptic, showToast } = useHolySic();
  const vi = prefs.language === 'vi';
  const dur = durationSec > 0 ? durationSec : 0;

  const dragStore = useMemo(createDragPreview, []);
  const [compact, setCompact] = useState(false);
  const at = Math.max(0, Math.min(cursor, rows.length - 1));
  const row = rows[at];
  const raw = useMemo(() => row ? text.split('\n')[row.line] ?? '' : '', [text, row]);
  const parts = useMemo(() => parseLrcLine(raw), [raw]);
  const words = useMemo(() => editWords(parts), [parts]);
  const lineStart = parts.time;
  const lineEnd = row ? lineEndOf(rows, at, dur) : 0;
  const n = words.length;

  // the latest text for handlers that run after a re-render (press-out after press-in).
  //  A written run of taps goes up to the editor as a low-priority update, so a render can
  //  briefly show an older text than the one already written here. Those are recognised and
  //  never taken back: only a text from elsewhere (an undo, another tab) replaces this one.
  //  Tracked at commit time — a render can be thrown away, a commit can't.
  const textRef = useRef(text);
  const inFlight = useRef<Set<string> | null>(null);
  const lastSent = useRef<string | null>(null);
  if (!lastSent.current) textRef.current = text; // nothing of ours on the way: follow at once
  // One line index per text revision. Advancing into the next line during a
  // burst must not split the complete score on every line.
  const sourceLines=useRef({text:'',lines:[] as string[]});
  const linesFor=(value:string)=>{
    if(sourceLines.current.text!==value)
      sourceLines.current={text:value,lines:value.split('\n')};
    return sourceLines.current.lines;
  };
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // ── the tapping engine ──
  //  A tap writes a checkpoint and moves the live store on — nothing else (see tapBatch.ts).
  //  The checkpoints are written into the text in one go when the tapping rests.
  const live = useMemo(() => createTapLive(fn => requestAnimationFrame(fn)), []);
  const queue = useRef<TapEvent[]>([]);
  /** where the taps go: the row, its text line, how many words, the next word */
  const eng = useRef({ ri: -1, line: -1, n: 0, i: 0, words: [] as string[] });
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;
  const commitMode: TapCommitMode =
    prefs.lyricsTapCommit === 'line' || prefs.lyricsTapCommit === 'pause'
      ? prefs.lyricsTapCommit
      : 'rest';
  const modeRef = useRef(commitMode);
  modeRef.current = commitMode;
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownLine = useRef(-1);

  useEffect(() => {
    const f = inFlight.current;
    if (f && f.has(text)) {
      // ours arriving: the last one in means the run has landed (the chips read the text again)
      if (text === lastSent.current) {
        inFlight.current = null;
        lastSent.current = null;
        if (!queue.current.length) {
          const st = live.get();
          if (st.times.some((x) => x !== null) || st.fresh)
            live.set({ times: st.words.map(() => null), fresh: false });
        }
      }
      return;
    }
    inFlight.current = null;
    lastSent.current = null;
    textRef.current = text;
  }, [text, live]);

  /** hand a new text to the editor (`low`: as a low-priority update — a written run of taps) */
  const send = (next: string, kind?: string, low = false) => {
    if (low) {
      const f = inFlight.current ?? (inFlight.current = new Set([textRef.current]));
      f.add(next);
      lastSent.current = next;
      textRef.current = next;
      startTransition(() => onChange(next, kind));
    } else {
      inFlight.current = null;
      lastSent.current = null;
      textRef.current = next;
      onChange(next, kind);
    }
  };

  const [estimated, setEstimatedRaw] = useState<Set<number>>(() => new Set());
  const estRef = useRef<Set<number>>(estimated);
  const setEstimated = (v: Set<number> | ((e: Set<number>) => Set<number>)) => {
    const next = typeof v === 'function' ? v(estRef.current) : v;
    estRef.current = next;
    setEstimatedRaw(next);
  };

  /** write every waiting checkpoint into the text — one change, one undo step */
  //  `now`: someone is about to read the text (a tool, undo, save): written at full priority
  const flush = (now = false) => {
    if (idle.current) {
      clearTimeout(idle.current);
      idle.current = null;
    }
    const evs = queue.current;
    if (!evs.length) return;
    queue.current = [];
    TapFlush.setPending(false);
    const res = applyTaps(textRef.current, evs, dur);
    live.set({ pending: 0 });
    if (res.text !== textRef.current) send(res.text, 'tap', !now);
    const e = res.estimated.get(shownLine.current);
    if (e) setEstimated(e);
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  // the editor (undo, save, other tabs) asks for the waiting taps through this
  useEffect(() => {
    const off = TapFlush.register(() => flushRef.current(true));
    return () => {
      off();
      flushRef.current(true);
    };
  }, []);
  // the song stops: the run is over
  useEffect(() => {
    if (!isPlaying) flushRef.current();
  }, [isPlaying]);
  const armIdle = () => {
    if (idle.current) clearTimeout(idle.current);
    idle.current =
      modeRef.current === 'rest' ? setTimeout(() => flushRef.current(), REST_MS) : null;
  };

  /** point the engine at a row (its words read from the text as it is now) */
  const aim = (ri: number, i: number, pending = 0) => {
    const rs = rowsRef.current;
    const r = rs[ri];
    const ws = r ? editWords(parseLrcLine(linesFor(textRef.current)[r.line] ?? '')) : [];
    const words = ws.map((x) => x.text);
    eng.current = { ri, line: r ? r.line : -1, n: ws.length, i, words };
    live.set({
      line: r ? r.line : -1,
      row: ri,
      next: i,
      words,
      times: words.map(() => null),
      fresh: false,
      pending,
      last: ri >= rs.length - 1,
    });
  };
  /** the word the next tap stamps */
  const setTapAt = (i: number) => {
    eng.current.i = i;
    const st = live.get();
    live.set({ next: i, times: st.words.map(() => null), fresh: false });
  };

  const [sel, setSel] = useState<number | null>(null);
  const [loop, setLoop] = useState(false);
  const loopRef = useRef(loop);
  loopRef.current = loop;
  // nudging a word carries the words after it along
  const [ripple, setRipple] = useState(false);
  type WordEdit = { i: number; value: string };
  const [editing, showEdit] = useState<WordEdit | null>(null);
  const wordDraft = useRef<WordEdit | null>(null);
  const setEditing = (edit: WordEdit | null) => {
    wordDraft.current = edit;
    showEdit(edit);
  };
  const [splitting, setSplitting] = useState<{ i: number; value: string } | null>(null);
  const [tray, setTray] = useState<null | 'line' | 'word'>(null);
  const lineKey = row ? row.line : -1;
  shownLine.current = lineKey;
  useEffect(() => {
    setSel(null);
    setEditing(null);
    setSplitting(null);
    setTray(null);
    // the tapping moved here by itself: it already knows where it is
    if (eng.current.ri === at && eng.current.line === lineKey) return;
    flushRef.current();
    setEstimated(new Set());
    // tapping starts at the first word without a time (or the first word)
    const first = words.findIndex((w) => w.start === null);
    aim(at, first >= 0 ? first : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineKey]);

  // where every word ends (as the lyrics will play it)
  const ends = useMemo(
    () =>
      words.map((w, i) => {
        const st = w.start ?? lineStart ?? 0;
        if (w.end !== null) return w.end;
        const next = words[i + 1]?.start;
        if (next != null) return Math.max(st + 0.08, next);
        return Math.min(Math.max(lineEnd, st + 0.05), st + 0.45);
      }),
    [words, lineStart, lineEnd]
  );

  // loop the line while practising
  useEffect(() => {
    if (!loop || !isPlaying) return;
    const from = lineStart ?? words.find((w) => w.start !== null)?.start;
    if (from == null) return;
    const until = Math.max(lineEnd, ends[n - 1] ?? lineEnd);
    const id = setInterval(() => {
      if (nowLyr() > until + 0.45) seekLyr(Math.max(0, from - 1.2));
    }, 120);
    return () => clearInterval(id);
  }, [loop, isPlaying, lineStart, lineEnd, ends, n, words, nowLyr, seekLyr]);

  /** write the line's words (an untimed line gets its time from its first word) */
  const commit = (
    ws: LrcWordEdit[],
    base = textRef.current,
    line = row?.line ?? -1,
    kind?: string
  ) => {
    if (line < 0) return;
    let t = base;
    const p = parseLrcLine(t.split('\n')[line] ?? '');
    if (p.time === null) {
      const first = ws.find((w) => w.start !== null)?.start;
      if (first == null) return;
      t = setLrcTime(t, line, first);
    }
    const rs = lrcRows(t);
    const ri = rs.findIndex((r) => r.line === line);
    send(setLineWords(t, line, ws, lineEndOf(rs, ri, dur)), kind);
  };

  // ── tapping ──
  // every finger on the pad: which word it stamped (a hold writes that word's end on release)
  const presses = useRef(
    new Map<number,{i:number;at:number;line:number;t:number;lastWord:boolean}>()
  );
  const lastTapHaptic = useRef(0);
  // Only the responder deduplicates a physical pointer. JS processing time is not touch time:
  const lastStamp = useRef({ line: -1, i: -1, t: -1 });
  const tapIn = (touch: PadTouch) => {
    const t0 = nowLyr(true, touch.ageSec); // first thing: the time the finger landed
    const E = eng.current;
    const rs = rowsRef.current;
    // paused: every tap would get the same time — the pad plays the line instead
    if (!playingRef.current) {
      flush(true);
      if (E.i < E.n) again();
      else {
        // a finished line: on to the next one (or round again on the last)
        haptic('selection');
        if (E.ri < rs.length - 1) setCursor(E.ri + 1);
        else setTapAt(0);
      }
      return;
    }
    if (E.ri < 0 || E.ri >= rs.length) return;
    if (E.i >= E.n) {
      // the line is done (the last one, or looping): start it again / the next one
      if (E.ri < rs.length - 1 && !loopRef.current) {
        aim(E.ri + 1, 0);
        const ri = E.ri + 1;
        startTransition(() => setCursor(ri));
      } else setTapAt(0);
      if (!eng.current.n) return;
    }
    const G = eng.current;
    const nowMs = Date.now();
    const ls = lastStamp.current;
    const i = G.i;
    let t = r2(Math.max(0, t0));
    // never before the word just stamped (two quick taps can't swap)
    if (i > 0 && ls.line === G.line && ls.i === i - 1 && t <= ls.t) t = r2(ls.t + 0.02);
    queue.current.push({ k: 'word', line: G.line, i, t });
    if (queue.current.length === 1) TapFlush.setPending(true);
    lastStamp.current = { line: G.line, i, t };
    const done = i + 1 >= G.n;
    // At most the currently held fingers. The first word starts a clean
    // pass, so a later lift from the old pass cannot edit this new draft.
    for(const [id,press] of presses.current){
      if(press.line===G.line&&(i===0||press.i===i))presses.current.delete(id);
    }
    presses.current.set(touch.id,{i,at:nowMs,line:G.line,t,lastWord:done});
    const st = live.get();
    const times = i === 0 ? G.words.map(() => null as number | null) : st.times.slice();
    times[i] = t;
    const fresh = i === 0 ? true : st.fresh;
    const pending = queue.current.length;
    // A haptic request per syllable can queue native work behind rapid taps. Keep the pad tactile,
    // but cap ordinary feedback to about 16 Hz; the line-finished accent is never suppressed.
    if (done || nowMs - lastTapHaptic.current >= 60) {
      lastTapHaptic.current = nowMs;
      haptic(done ? 'medium' : 'light');
    }
    if (!done) {
      G.i = i + 1;
      live.set({ next: i + 1, times, fresh, pending });
    } else if (loopRef.current || G.ri >= rs.length - 1) {
      // looping: round again · the last line: done
      G.i = loopRef.current ? 0 : G.n;
      live.set({ next: G.i, times, fresh, pending });
    } else {
      // the line is done: the very next tap is the next line's first word
      const ri = G.ri + 1;
      aim(ri, 0, pending);
      // the screen follows when it has a moment (the taps never wait for it)
      startTransition(() => setCursor(ri));
    }
    if (done && modeRef.current === 'line') setTimeout(() => flushRef.current(), 0);
    else armIdle();
  };
  const tapOut = (touch: PadTouch) => {
    const p = presses.current.get(touch.id);
    presses.current.delete(touch.id);
    if(!p||touch.cancelled)return;
    // Use the responder's monotonic press duration. This remains reliable when iOS omits touch
    // identifiers on release (TapPad resolves the active finger) or the wall clock changes.
    const heldMs = touch.heldMs ?? Date.now() - p.at;
    if (heldMs <= 350) return;
    const release = nowLyr(true, touch.ageSec);
    const span = (heldMs / 1000) * PlaybackClock.rate();
    queue.current.push({ k: 'hold', line: p.line, i: p.i, t:r2(Math.max(release,p.t+span)),start:p.t });
    TapFlush.setPending(true);
    live.set({ pending: queue.current.length });
    // In line-commit mode the final tap flushes on press-in, before a held final word is released.
    // Flush that release checkpoint too, or the long-note end would sit pending forever.
    if (modeRef.current === 'line' && p.lastWord) flushRef.current();
    else armIdle();
  };

  // ── one word ──
  const w = sel !== null ? words[sel] : null;
  const setWord = (i: number, patch: Partial<LrcWordEdit>, kind?: string) => {
    const ws = words.map((x, k) => (k === i ? { ...x, ...patch } : x));
    commit(ws, textRef.current, row?.line ?? -1, kind);
  };
  const nudge = (d: number) => {
    if (sel === null || !row || !w) return;
    flush(true);
    const base=textRef.current, lines=linesFor(base);
    const raw=lines[row.line]??'', current=parseLrcLine(raw);
    const fresh=editWords(current), selected=fresh[sel];
    if(!selected)return;
    const st=selected.start??current.time??0;
    const lo=Math.max(0,(fresh[sel-1]?.start??-Infinity)+.02);
    const hi=ripple?Infinity:(fresh[sel+1]?.start??Infinity)-.02;
    const t=r2(Math.max(lo,Math.min(hi,st+d)));
    if(t===st&&selected.start!==null)return;
    const movesLine=current.time===null||sel===0&&Math.abs(current.time-st)<.02;
    let nextRaw=movesLine?setLrcTime(raw,0,t):raw;
    const nextWords=fresh.map((word,i)=>{
      if(i===sel)return {...word,start:t,end:ripple&&word.end!==null?r2(word.end+t-st):word.end};
      if(i<sel||!ripple)return word;
      return {...word,start:word.start===null?null:r2(word.start+t-st),
        end:word.end===null?null:r2(word.end+t-st)};
    });
    // Other line times are unchanged; replace the selected row only.
    const target= movesLine?t:current.time!;
    const end=lineEndForStamp(rows,row.line,target,fresh.length,dur);
    nextRaw=setLineWords(nextRaw,0,nextWords,end);
    if(nextRaw===raw)return;
    const copy=lines.slice();
    copy[row.line]=nextRaw;
    send(copy.join('\n'),'nudge'+sel,true);
    setEstimated(previous=>{
      if(!previous.has(sel))return previous;
      const next=new Set(previous);next.delete(sel);return next;
    });
    const now=Date.now();
    if(now-lastTapHaptic.current>=60){lastTapHaptic.current=now;haptic('selection');}
  };
  const hear = (t: number | null) => {
    if (t === null) return;
    haptic('selection');
    seekLyr(Math.max(0, t - 0.6), true);
  };
  /** just this word (a breath around it), then stop */
  const hearWord = (i: number) => {
    const st = words[i]?.start;
    if (st == null) return;
    haptic('selection');
    playRange(st - 0.3, ends[i] + 0.2);
  };
  /** just this line, then stop */
  const hearLine = () => {
    const from = lineStart ?? words[0]?.start;
    if (from == null) return;
    haptic('selection');
    playRange(from - 0.6, Math.max(lineEnd, ends[n - 1] ?? lineEnd) + 0.3);
  };

  // ── the line ──
  const spread = (mode: 'even' | 'length') => {
    const from = lineStart ?? words[0]?.start;
    if (from == null) {
      showToast(vi ? 'Gắn giờ cho dòng trước đã' : 'Time the line first');
      return;
    }
    haptic('light');
    commit(distributeWords(words, from, lineEnd, mode));
    setEstimated(new Set());
  };
  const again = () => {
    flush(true);
    haptic('selection');
    setTapAt(0);
    setSel(null);
    const prevT = rows
      .slice(0, at)
      .reverse()
      .find((r) => r.time !== null)?.time;
    const from = lineStart ?? prevT ?? 0;
    seekLyr(Math.max(0, from - 1.5), true);
  };
  const clearWords = () => {
    if (!parts.words) return;
    haptic('selection');
    send(setLineWords(textRef.current, row.line, null, lineEnd));
    setTapAt(0);
  };

  // the strip's actions: the same functions every render (the stage is memoised), always
  // acting on the newest words
  const stageNow = useRef<StageActions | null>(null);
  stageNow.current = {
    onSelect: (i) => {
      flush(true);
      haptic('selection');
      saveWordEdit();
      setSplitting(null);
      setSel((v) => (v === i ? null : i));
    },
    onSeek: (t) => seekLyr(Math.max(0, t), false),
    onHearWord: hearWord,
    onDrag: (i, edge, t) => {
      haptic('selection');
      setEstimated((e) => {
        const x = new Set(e);
        x.delete(i);
        return x;
      });
      if (edge === 'move') {
        // the whole word slides (its end, when written, goes with it)
        const old = words[i].start ?? t;
        const dd = t - old;
        const ws = words.map((x, k) =>
          k === i ? { ...x, start: t, end: x.end === null ? null : r2(x.end + dd) } : x
        );
        if (i === 0 && lineStart !== null && Math.abs(old - lineStart) < 0.02)
          commit(ws, setLrcTime(textRef.current, row.line, t));
        else commit(ws);
      } else if (edge === 'start') {
        if (
          i === 0 &&
          lineStart !== null &&
          Math.abs((words[0].start ?? lineStart) - lineStart) < 0.02
        ) {
          const ws = words.map((x, k) => (k === 0 ? { ...x, start: t } : x));
          commit(ws, setLrcTime(textRef.current, row.line, t));
        } else setWord(i, { start: t });
      } else setWord(i, { end: t });
    },
  };
  const stageAct = useMemo<StageActions>(
    () => ({
      onSelect: (i) => stageNow.current?.onSelect(i),
      onSeek: (t) => stageNow.current?.onSeek(t),
      onHearWord: (i) => stageNow.current?.onHearWord(i),
      onDrag: (i, e, t) => stageNow.current?.onDrag(i, e, t),
    }),
    []
  );
  const nextLineAt = useMemo(() => {
    for (let i = at + 1; i < rows.length; i++) {
      if (rows[i].time !== null) return rows[i].time;
    }
    return null;
  }, [rows, at]);

  const saveWordEdit = () => {
    const pending = wordDraft.current;
    if (!pending) return;
    const v = pending.value.trim();
    // a space typed: the word becomes words lighting up together
    if (v && v !== words[pending.i]?.text) setWord(pending.i, { text: v.replace(/\s+/g, ' ') });
    setEditing(null);
  };

  const finishWord = useRef(saveWordEdit);
  finishWord.current = saveWordEdit;
  useEffect(() => TapFlush.register(() => finishWord.current()), []);

  if (!row) return null;
  const wordOrderBad = words.some(
    (x, k) =>
      k > 0 &&
      x.start !== null &&
      words[k - 1].start !== null &&
      x.start < (words[k - 1].start as number)
  );

  // ── tools: a few pinned outside, the rest one tap away in the tray (pins are the user's) ──
  const pinned: string[] = Array.isArray(prefs.lyricsPinned) ? prefs.lyricsPinned : DEFAULT_PINS;
  const togglePin = (id: string) => {
    haptic('selection');
    updatePrefs({
      lyricsPinned: pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id],
    });
  };
  const lineTools: ToolDef[] = [
    { id: 'l:hear', icon: 'play', label: vi ? 'Nghe dòng' : 'Hear line', onPress: hearLine },
    { id: 'l:again', icon: 'refresh', label: vi ? 'Chạm lại' : 'Tap again', onPress: again },
    {
      id: 'l:loop',
      icon: 'repeat',
      label: vi ? 'Lặp dòng' : 'Loop line',
      on: loop,
      keep: true,
      onPress: () => {
        haptic('selection');
        setLoop((v) => !v);
      },
    },
    {
      id: 'l:even',
      icon: 'reorder-four-outline',
      label: vi ? 'Rải đều' : 'Spread evenly',
      onPress: () => spread('even'),
    },
    {
      id: 'l:length',
      icon: 'analytics-outline',
      label: vi ? 'Rải theo độ dài' : 'Spread by length',
      onPress: () => spread('length'),
    },
  ];
  if (row.stamps > 1)
    lineTools.push({
      id: 'l:split',
      icon: 'copy-outline',
      label: vi ? 'Tách từng lần hát' : 'Split repeats',
      onPress: () => {
        haptic('light');
        send(splitRepeats(textRef.current, row.line));
        showToast(
          vi
            ? 'Mỗi lần hát giờ là một dòng riêng — gắn chữ riêng được'
            : 'Each repeat is its own line now'
        );
      },
    });
  if (parts.words)
    lineTools.push({
      id: 'l:clear',
      icon: 'close-circle-outline',
      label: vi ? 'Bỏ giờ chữ' : 'Clear words',
      onPress: clearWords,
    });
  const wordTools: ToolDef[] =
    w && sel !== null
      ? [
          {
            id: 'w:hear',
            icon: 'play',
            label: vi ? 'Nghe chữ' : 'Hear word',
            onPress: () => hearWord(sel),
          },
          {
            id: 'w:ripple',
            icon: 'git-commit-outline',
            label: vi ? 'Kéo theo chữ sau' : 'Carry words after',
            on: ripple,
            keep: true,
            onPress: () => {
              haptic('selection');
              setRipple((v) => !v);
            },
          },
          {
            id: 'w:start',
            icon: 'locate',
            label: vi ? 'Bắt đầu = bây giờ' : 'Start = now',
            onPress: () => {
              haptic('light');
              const t = r2(Math.max(0, nowLyr(true)));
              if (sel === 0) {
                const ws = words.map((x, k) => (k === 0 ? { ...x, start: t } : x));
                commit(ws, setLrcTime(textRef.current, row.line, t));
              } else setWord(sel, { start: t });
            },
          },
          w.end === null
            ? {
                id: 'w:end',
                icon: 'stop-circle-outline',
                label: vi ? 'Kết thúc = bây giờ' : 'End = now',
                onPress: () => {
                  const t = r2(nowLyr(true));
                  if (w.start !== null && t > w.start + 0.05) {
                    haptic('light');
                    setWord(sel, { end: t });
                  } else showToast(vi ? 'Phải sau lúc chữ bắt đầu' : 'Must be after the start');
                },
              }
            : {
                id: 'w:end',
                icon: 'stop-circle',
                label: vi ? 'Bỏ điểm kết thúc' : 'Clear end',
                onPress: () => {
                  haptic('selection');
                  setWord(sel, { end: null });
                },
              },
          {
            id: 'w:from',
            icon: 'hand-left-outline',
            label: vi ? 'Chạm tiếp từ đây' : 'Tap from here',
            onPress: () => {
              haptic('selection');
              setTapAt(sel);
              setSel(null);
              hear(sel > 0 ? words[sel - 1].start : w.start);
            },
          },
          {
            id: 'w:edit',
            icon: 'pencil',
            label: vi ? 'Sửa chữ' : 'Edit',
            onPress: () => setEditing({ i: sel, value: w.text }),
          },
          {
            id: 'w:syll',
            icon: 'cut-outline',
            label: vi ? 'Tách âm tiết' : 'Syllables',
            onPress: () => setSplitting({ i: sel, value: guessSyllables(w.text).join('.') }),
          },
          ...(sel < n - 1
            ? ([
                {
                  id: 'w:merge',
                  icon: 'git-merge-outline',
                  label: vi ? 'Gộp chữ sau' : 'Merge next',
                  onPress: () => {
                    haptic('light');
                    commit(mergeWords(words, sel));
                  },
                },
                {
                  id: 'w:glue',
                  icon: w.joined ? 'resize-outline' : 'link-outline',
                  label: w.joined
                    ? vi
                      ? 'Cách chữ sau'
                      : 'Space after'
                    : vi
                      ? 'Dính chữ sau'
                      : 'Glue to next',
                  onPress: () => {
                    haptic('selection');
                    commit(toggleJoin(words, sel));
                  },
                },
              ] as ToolDef[])
            : []),
        ]
      : [];
  const outside = (list: ToolDef[]) => list.filter((x) => pinned.includes(x.id));
  const trayList = tray === 'line' ? lineTools : tray === 'word' ? wordTools : [];

  return (
    <View style={{ flex: 1 }} onLayout={e => setCompact(e.nativeEvent.layout.height < 426)}>
      {/* everything above the pad: touching any of it first writes the waiting taps, so every
          button acts on the newest text */}
      <View
        style={{ flex: 1 }}
        onStartShouldSetResponderCapture={() => {
          if (queue.current.length) flush(true);
          return false;
        }}
      >
        {/* which line */}
        <View style={s.nav}>
          <Tap
            feedback="opacity"
            disabled={at === 0}
            onPress={() => {
              haptic('selection');
              saveWordEdit();
              setCursor(at - 1);
            }}
            style={[s.navBtn, at === 0 && { opacity: 0.3 }]}
            accessibilityLabel={vi ? 'Dòng trước' : 'Previous line'}
          >
            <Ionicons name="chevron-back" size={18} color={c.text} />
          </Tap>
          <Tap
            feedback="opacity"
            onPress={hearLine}
            onLongPress={() => hear(lineStart ?? words[0]?.start ?? null)}
            style={{ flex: 1, alignItems: 'center' }}
            accessibilityLabel={vi ? 'Nghe dòng này' : 'Hear this line'}
            accessibilityHint={vi ? 'Giữ để phát tiếp không dừng' : 'Hold to keep playing'}
          >
            <Text style={s.navTitle}>
              {vi ? `Dòng ${at + 1}/${rows.length}` : `Line ${at + 1}/${rows.length}`}
              <Text style={s.navDim}>
                {'  ·  '}
                {lineStart === null ? (vi ? 'chưa có giờ' : 'not timed') : fmtLrcTime(lineStart)}
              </Text>
            </Text>
            <Text style={s.navSub} numberOfLines={1}>
              {parts.words
                ? vi
                  ? `${n} chữ · đã có giờ từng chữ`
                  : `${n} words · word-timed`
                : vi
                  ? `${n} chữ · chưa có giờ chữ`
                  : `${n} words · no word timing yet`}
              {row.stamps > 1 ? (vi ? ` · hát ${row.stamps} lần` : ` · sung ${row.stamps}×`) : ''}
            </Text>
          </Tap>
          <Tap
            feedback="opacity"
            disabled={at >= rows.length - 1}
            onPress={() => {
              haptic('selection');
              saveWordEdit();
              setCursor(at + 1);
            }}
            style={[s.navBtn, at >= rows.length - 1 && { opacity: 0.3 }]}
            accessibilityLabel={vi ? 'Dòng sau' : 'Next line'}
          >
            <Ionicons name="chevron-forward" size={18} color={c.text} />
          </Tap>
        </View>

        {/* line tools: the pinned ones + "more" (a warning shows itself when it matters) */}
        {sel === null && <View style={s.toolScroll}>
          <ScrollView
            horizontal
            style={{ flex: 1 }}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.toolRow}
            keyboardShouldPersistTaps="handled"
          >
            {wordOrderBad && (
              <Chip
                icon="swap-vertical"
                label={vi ? 'Sắp lại giờ' : 'Fix order'}
                tint="#F87171"
                onPress={() => {
                  haptic('light');
                  commit(sortWordTimes(words));
                }}
              />
            )}
            {outside(lineTools).map((x) => (
              <Chip key={x.id} icon={x.icon} label={x.label} on={x.on} onPress={x.onPress} />
            ))}
          </ScrollView>
          <LinearGradient
            pointerEvents="none"
            colors={[c.sheet + '00', c.sheet]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={s.toolFade}
          />
          <MoreChip
            vi={vi}
            count={lineTools.length - outside(lineTools).length}
            onPress={() => {
              haptic('selection');
              setTray('line');
            }}
          />
        </View>}

        {/* the karaoke preview + the strip (the only part redrawn with the music) */}
        <WordStage
          dragStore={dragStore}
          words={words}
          ends={ends}
          lineStart={lineStart}
          lineEnd={lineEnd}
          line={row.line}
          sel={editing || splitting ? null : sel}
          live={live}
          estimated={estimated}
          offset={offset}
          isPlaying={isPlaying}
          act={stageAct}
          preview={preview}
          compact={compact}
          nextLineAt={nextLineAt}
        />
      </View>

      {/* the selected word */}
      {w && sel !== null ? (
        <View style={s.wordBox}>
          {editing ? (
            <View>
              <Text style={s.smallHint}>
                {vi
                  ? 'Sửa chữ này — giờ của nó được giữ. Gõ dấu cách để thành nhiều chữ sáng cùng lúc.'
                  : 'Edit this word — it keeps its time. A space makes words that light up together.'}
              </Text>
              <View style={s.editRow}>
                <TextInput
                  defaultValue={editing.value}
                  onChangeText={(value) => {
                    if (wordDraft.current) wordDraft.current = { i: editing.i, value };
                  }}
                  autoFocus
                  autoCorrect={false}
                  autoCapitalize="none"
                  style={s.editInput}
                  returnKeyType="done"
                  onSubmitEditing={saveWordEdit}
                  accessibilityLabel={vi ? 'Sửa chữ' : 'Edit word'}
                />
                <Tap
                  feedback="opacity"
                  onPress={() => {
                    discardWordEditDraft(wordDraft);
                    setEditing(null);
                  }}
                  hitSlop={8}
                >
                  <Text style={[s.linkText, { color: c.text2 }]}>{vi ? 'Huỷ' : 'Cancel'}</Text>
                </Tap>
                <Tap
                  feedback="opacity"
                  onPress={saveWordEdit}
                  style={[s.wordDone, { backgroundColor: palette.accent }]}
                  accessibilityLabel={vi ? 'Xong sửa chữ' : 'Done editing the word'}
                >
                  <Ionicons name="checkmark" size={15} color={palette.onAccent} />
                  <Text style={[s.wordDoneText, { color: palette.onAccent }]}>
                    {vi ? 'Xong' : 'Done'}
                  </Text>
                </Tap>
              </View>
            </View>
          ) : splitting ? (
            <View>
              <Text style={s.smallHint}>
                {vi
                  ? 'Đặt dấu chấm giữa các âm tiết — mỗi phần sẽ sáng lần lượt, vẫn đọc liền một chữ.'
                  : 'Put dots between syllables — each part lights up in turn, still read as one word.'}
              </Text>
              <View style={s.editRow}>
                <TextInput
                  value={splitting.value}
                  onChangeText={(v) => setSplitting({ ...splitting, value: v })}
                  autoFocus
                  autoCorrect={false}
                  autoCapitalize="none"
                  style={s.editInput}
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    const pieces = splitting.value.split(/[.·]/);
                    if (pieces.filter((p) => p.trim()).length > 1) {
                      haptic('light');
                      commit(splitWord(words, splitting.i, pieces));
                    }
                    setSplitting(null);
                    setSel(null);
                  }}
                  accessibilityLabel={vi ? 'Tách âm tiết' : 'Split syllables'}
                />
                <Tap feedback="opacity" onPress={() => setSplitting(null)} hitSlop={8}>
                  <Text style={[s.linkText, { color: c.text2 }]}>{vi ? 'Huỷ' : 'Cancel'}</Text>
                </Tap>
              </View>
            </View>
          ) : (
            <>
              <View style={s.nudgeRow}>
                {(
                  [
                    [-0.1, '−.1'],
                    [-0.02, '−.02'],
                  ] as const
                ).map(([d, l]) => (
                  <NudgeBtn key={l} label={l} onPress={() => nudge(d)} vi={vi} d={d} />
                ))}
                <Tap
                  feedback="opacity"
                  onPress={() => hearWord(sel)}
                  style={s.timeChip}
                  accessibilityLabel={vi ? 'Nghe từ chữ này' : 'Hear from this word'}
                >
                  <Text style={[s.timeChipText, estimated.has(sel) && { color: c.text3 }]}>
                    <WordTime store={dragStore} start={w.start} />
                  </Text>
                </Tap>
                {(
                  [
                    [0.02, '+.02'],
                    [0.1, '+.1'],
                  ] as const
                ).map(([d, l]) => (
                  <NudgeBtn key={l} label={l} onPress={() => nudge(d)} vi={vi} d={d} />
                ))}
              </View>
              <View style={s.wordTools}>
                <Chip
                  icon="checkmark"
                  label={vi ? 'Xong' : 'Done'}
                  tint={palette.accent}
                  onPress={() => {
                    haptic('selection');
                    setSel(null);
                  }}
                />
                <ScrollView
                  horizontal
                  style={{ flex: 1 }}
                  contentContainerStyle={s.pinStrip}
                  keyboardShouldPersistTaps="handled"
                  showsHorizontalScrollIndicator={false}
                >
                  {outside(wordTools).map((x) => (
                    <Chip key={x.id} small icon={x.icon} label={x.label} on={x.on} onPress={x.onPress} />
                  ))}
                </ScrollView>
                <Tap
                  feedback="opacity"
                  style={[s.tool, s.smallTool]}
                  accessibilityRole="button"
                  accessibilityLabel={vi ? 'Thêm công cụ' : 'More tools'}
                  onPress={() => {
                    haptic('selection');
                    setTray('word');
                  }}
                >
                  <Ionicons name="ellipsis-horizontal" size={18} color={c.text} />
                </Tap>
              </View>
            </>
          )}
        </View>
      ) : (
        /* the pad: tap as each word is sung, hold on long notes (a selected word takes its
           place with the fine-tuning tools — one or the other, never both squeezed in) */
        <TapPad
          testID="lyrics-word-tap-pad"
          onDown={tapIn}
          onUp={tapOut}
          style={[s.pad, { backgroundColor: palette.accent }]}
          accessibilityLabel={
            isPlaying
              ? vi
                ? 'Chạm khi từng chữ vang lên'
                : 'Tap as each word is sung'
              : vi
                ? 'Phát dòng này để chạm theo'
                : 'Play this line to tap along'
          }
          accessibilityHint={vi ? 'Giữ để kéo dài chữ đến khi thả' : 'Hold to stretch the word'}
        >
          <PadFace live={live} isPlaying={isPlaying} vi={vi} />
        </TapPad>
      )}

      {/* the tray: every tool, one tap to use · pin one to keep it outside */}
      {tray && (
        <ToolTray
          title={
            tray === 'line'
              ? vi
                ? 'Công cụ dòng'
                : 'Line tools'
              : vi
                ? `Công cụ chữ “${w?.text ?? ''}”`
                : `Word tools “${w?.text ?? ''}”`
          }
          tools={trayList}
          pinned={pinned}
          onPin={togglePin}
          onClose={() => setTray(null)}
          vi={vi}
          footer={
            tray === 'line' ? (
              <CommitModePicker
                mode={commitMode}
                vi={vi}
                onPick={(m) => {
                  haptic('selection');
                  updatePrefs({ lyricsTapCommit: m });
                }}
              />
            ) : null
          }
        />
      )}
    </View>
  );
});

// ───────────────────────────── the live part ─────────────────────────────
//
// Built so that the music moving on costs (almost) nothing: the chip fills and the playhead glide
// on the UI thread (useNowValue), the chips change colour only as a word starts / ends
// (useTimeEdge), and every piece is memoised — a tap redraws the words it changed, a drag redraws
// the dragged block (at most once a frame), the clock redraws nothing.

type Edge = 'start' | 'end' | 'move';
// The playhead and the untouched words keep their existing animation graph while
// dragging. Only the selected chip, strip block and time readout see these updates.
type DragPreview = { edge: Edge; t: number; t0: number };
function createDragPreview() {
  let current: DragPreview | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => current,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    set(value: DragPreview | null) {
      if (current === value) return;
      current = value;
      listeners.forEach(fn => fn());
    },
  };
}
type DragStore = ReturnType<typeof createDragPreview>;
const inactiveDrag = createDragPreview();

const ZOOMS = [1, 2, 4] as const;
// remembered while the app runs
let lastZoom = 1;

interface StageActions {
  onSelect: (i: number) => void;
  onSeek: (t: number) => void;
  onDrag: (i: number, edge: Edge, t: number) => void;
  onHearWord: (i: number) => void;
}

const WordStage = React.memo<{
  dragStore: DragStore;
  words: LrcWordEdit[];
  ends: number[];
  lineStart: number | null;
  lineEnd: number;
  /** the text line shown (the live taps are matched to it) */
  line: number;
  sel: number | null;
  live: TapLiveStore;
  estimated: Set<number>;
  offset: number;
  isPlaying: boolean;
  act: StageActions;
  preview: React.ReactNode;
  compact: boolean;
  /** when the next line starts (null = none / not timed) */
  nextLineAt: number | null;
}>(function WordStage({
  dragStore,
  words,
  ends,
  lineStart,
  lineEnd,
  line,
  sel,
  live: tapLive,
  estimated,
  offset,
  isPlaying,
  act,
  preview,
  compact,
  nextLineAt,
}) {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette, prefs, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  const hasPreview = !!preview || compact;
  const nowV = useNowValue(offset, isPlaying);

  // what the strip shows: a little before the line to a little after its last word
  const firstT = words.find((w) => w.start !== null)?.start ?? lineStart;
  const s0 = Math.min(lineStart ?? Infinity, firstT ?? Infinity, Infinity) - 0.35;
  const base = Number.isFinite(s0) ? s0 : -0.35;
  const s1 = Math.max(lineEnd, ends[ends.length - 1] ?? lineEnd, base + 1.5) + 0.35;
  const span = s1 - base;
  const timed = firstT != null;
  // no word timing yet: where the lyrics screen would guess each word (faint, dashed)
  const anyWord = words.some((x) => x.start !== null);
  const ghosts = useMemo(
    () =>
      !anyWord && lineStart !== null
        ? distributeWords(words, lineStart, lineEnd, 'length').map((g, i, a) => ({
            text: g.text,
            start: g.start as number,
            end:
              i < a.length - 1 ? (a[i + 1].start as number) : (g.end ?? (g.start as number) + 0.4),
          }))
        : [],
    [anyWord, words, lineStart, lineEnd]
  );

  // ── zoom: the strip can be 2× / 4× wider than the screen, scrolling with the music ──
  const [zoom, setZoomRaw] = useState(lastZoom);
  const setZoom = (z: number) => {
    lastZoom = z;
    setZoomRaw(z);
  };
  const [w, setW] = useState(0);
  const W = Math.max(1, w * zoom);
  const px = (t: number) => ((t - base) / span) * W;
  const hScroll = useRef<ScrollView>(null);
  const scrollX = useRef(0);
  const resumeFollow = useRef(0);
  // the chip row follows the word to tap next (or the selected one)
  const chipScroll = useRef<ScrollView>(null);
  const chipX = useRef<number[]>([]);
  const chipW = useRef<number[]>([]);
  const chipViewW = useRef(0);
  const chipOffset = useRef(0);
  const scrollToChip = (i: number) => {
    const x = chipX.current[i];
    if (x === undefined) return;
    const cw = chipW.current[i] ?? 0;
    if (x >= chipOffset.current && x + cw <= chipOffset.current + chipViewW.current) return;
    // keep a word of the past on the left, so you see where you came from
    chipScroll.current?.scrollTo({
      x: Math.max(0, x - Math.max(12, (chipViewW.current - cw) * 0.3)),
      animated: sel !== null,
    });
  };
  const follow = useRef({ hasPreview, sel, line, next: -1, scrollToChip });
  follow.current.hasPreview = hasPreview;
  follow.current.sel = sel;
  follow.current.line = line;
  follow.current.scrollToChip = scrollToChip;
  // the selected word…
  useEffect(() => {
    if (hasPreview && sel !== null) follow.current.scrollToChip(sel);
  }, [sel, hasPreview]);
  // …or the word to tap next — followed straight from the taps, without a render
  useEffect(() => {
    const go = () => {
      const f = follow.current;
      const st = tapLive.get();
      if (!f.hasPreview || f.sel !== null || st.line !== f.line || st.next === f.next) return;
      f.next = st.next;
      if (st.next < st.words.length) f.scrollToChip(st.next);
    };
    follow.current.next = -1;
    go();
    return tapLive.subscribe(go);
  }, [tapLive, line, hasPreview, words.length]);
  // the selected word stays in view
  useEffect(() => {
    if (zoom === 1 || sel === null || !w) return;
    const st = words[sel]?.start;
    if (st == null) return;
    hScroll.current?.scrollTo({ x: Math.max(0, px(st) - w * 0.4), animated: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, zoom, w]);
  // …and so does the playhead while the music plays (nothing selected) — checked on a timer,
  // without redrawing anything
  const geo = useRef({ base, span, W, w });
  geo.current = { base, span, W, w };
  useEffect(() => {
    if (zoom === 1 || sel !== null || !isPlaying || !w) return;
    const id = setInterval(() => {
      if (!AppActivity.isActive() || Date.now() < resumeFollow.current) return;
      const g = geo.current;
      const x = ((PlaybackClock.now(true) - offset - g.base) / g.span) * g.W;
      if (x >= scrollX.current + g.w * 0.12 && x <= scrollX.current + g.w * 0.8) return;
      const target = Math.max(0, Math.min(g.W - g.w, x - g.w * 0.3));
      if (Math.abs(target - scrollX.current) > 1)
        hScroll.current?.scrollTo({ x: target, animated: false });
    }, 120);
    return () => clearInterval(id);
  }, [zoom, sel, isPlaying, w, offset]);

  // ── drag: a word's edges, or the whole word ──
  const [stageHeight, setStageHeight] = useState(0);
  const live = useRef({ words, ends, span, W, act });
  live.current = { words, ends, span, W, act };
  const dragRef = useRef<{ i: number; edge: Edge; t0: number; t: number; moved: boolean } | null>(
    null
  );
  // a drag redraws at most once per frame, however fast the finger reports
  const frame = useRef<number | null>(null);
  const showDrag = () => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const d = dragRef.current;
      dragStore.set(d ? { edge: d.edge, t: d.t, t0: d.t0 } : null);
    });
  };
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    []
  );
  React.useLayoutEffect(() => {
    dragRef.current = null;
    dragStore.set(null);
  }, [dragStore, words, sel, line, W, span]);
  const responders = useRef<Record<string, PanResponderInstance>>({});
  const handle = (i: number, edge: Edge) => {
    const key = `${i}:${edge}`;
    if (!responders.current[key]) {
      responders.current[key] = PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          const L = live.current;
          if (!L.words[i]) return;
          const t0 = edge === 'end' ? L.ends[i] : (L.words[i].start ?? 0);
          dragRef.current = { i, edge, t0, t: t0, moved: false };
          dragStore.set({ edge, t: t0, t0 });
        },
        onPanResponderMove: (_e, g) => {
          const L = live.current;
          const d = dragRef.current;
          if (!d || d.i !== i || d.edge !== edge || !L.W) return;
          if (!d.moved && Math.abs(g.dx) <= 3) return;
          d.moved = true;
          let t = d.t0 + (g.dx / L.W) * L.span;
          const prevS = i > 0 ? (L.words[i - 1].start ?? 0) : null;
          const nextS = i < L.words.length - 1 ? L.words[i + 1].start : null;
          if (edge === 'start') {
            const lo = prevS !== null ? prevS + 0.03 : 0;
            const hi = Math.min(L.ends[i] - 0.03, nextS !== null ? nextS - 0.03 : Infinity);
            t = Math.max(lo, Math.min(hi, t));
          } else if (edge === 'end') {
            const lo = (L.words[i].start ?? 0) + 0.05;
            const hi = nextS !== null ? nextS : Infinity;
            t = Math.max(lo, Math.min(hi, t));
          } else {
            const w0 = L.words[i];
            const len = w0.end !== null && w0.start !== null ? w0.end - w0.start : 0.05;
            const lo = prevS !== null ? prevS + 0.03 : 0;
            const hi = nextS !== null ? nextS - len : Infinity;
            t = Math.max(lo, Math.min(hi, t));
          }
          const t2 = r2(t);
          if (t2 === d.t) return;
          d.t = t2;
          showDrag();
        },
        onPanResponderRelease: () => {
          const d = dragRef.current;
          dragRef.current = null;
          dragStore.set(null);
          if (!d) return;
          // a tap on the selected word (no drag): hear it
          if (!d.moved && d.edge === 'move') live.current.act.onHearWord(d.i);
          else if (d.moved && Math.abs(d.t - d.t0) >= 0.00999) live.current.act.onDrag(d.i, d.edge, d.t);
        },
        onPanResponderTerminate: () => {
          dragRef.current = null;
          dragStore.set(null);
        },
      });
    }
    return responders.current[key].panHandlers;
  };

  const { starts, durs, maxDur, short, shortCount, boundaries } = useMemo(() => {
    const starts = words.map(word => word.start);
    const durs = starts.map((start, i) => start === null ? 0 : Math.max(0, ends[i] - start));
    const short = starts.map((start, i) => start !== null && durs[i] < 0.1);
    return {
      starts, durs, short, maxDur: Math.max(0.3, ...durs),
      shortCount: short.filter(Boolean).length,
      boundaries: [...starts, ...ends],
    };
  }, [words, ends]);
  const edge = useStableTimeEdge(boundaries, offset, isPlaying);

  // ruler: ticks every ¼ / ½ / 1 s depending on room, labels every second (or two)
  const ref0 = lineStart ?? firstT ?? 0;
  const ticks = useMemo(() => {
    const out: { x: number; label: string | null }[] = [];
    if (!timed || !w) return out;
    const pps = W / span;
    const step = pps > 170 ? 0.25 : pps > 70 ? 0.5 : 1;
    const labelEvery = pps > 45 ? 1 : 2;
    const startK = Math.ceil((base - ref0) / step);
    const endK = Math.floor((s1 - ref0) / step);
    for (let k = startK; k <= endK && out.length < 400; k++) {
      const rel0 = k * step;
      const isLabel = Math.abs(rel0 / labelEvery - Math.round(rel0 / labelEvery)) < 1e-6;
      out.push({
        x: ((ref0 + rel0 - base) / span) * W,
        label: isLabel ? (rel0 === 0 ? '0' : `${rel0 > 0 ? '+' : '−'}${Math.abs(rel0)}s`) : null,
      });
    }
    return out;
  }, [timed, w, W, span, base, s1, ref0]);

  // the playhead: slides on the UI thread, hidden outside the strip's time span
  const headX = useMemo(() => nowV.interpolate({
    inputRange: [base, s1],
    outputRange: [px(base), px(s1)],
    extrapolate: 'clamp',
  }), [nowV, base, s1, W]);
  const headOn = useMemo(() => nowV.interpolate({
    inputRange: [base - 0.002, base, s1, s1 + 0.002],
    outputRange: [0, 1, 1, 0],
    extrapolate: 'clamp',
  }), [nowV, base, s1]);

  const showPreview = !!preview && stageHeight >= 234;
  return (
    <View style={{ flex: 1 }} onLayout={e => setStageHeight(e.nativeEvent.layout.height)}>
      {showPreview && (
        <View style={{ flex: 1, maxHeight: 250, marginBottom: 6 }}>{preview}</View>
      )}

      {/* karaoke chips: one row that scrolls with the tapping under the preview (any line
          length, same height), or the whole line wrapped when the preview is hidden */}
      <ScrollView
        ref={chipScroll}
        onScroll={e => { chipOffset.current = e.nativeEvent.contentOffset.x; }}
        scrollEventThrottle={32}
        horizontal={hasPreview}
        showsHorizontalScrollIndicator={false}
        style={hasPreview ? s.chipRow : s.stage}
        contentContainerStyle={hasPreview ? s.chipRowIn : s.stageIn}
        keyboardShouldPersistTaps="handled"
        onLayout={(e) => (chipViewW.current = e.nativeEvent.layout.width)}
      >
        {words.map((wd, i) => {
          const st = starts[i];
          const en = ends[i];
          return (
            <View
              key={i}
              onLayout={(e) => {
                chipX.current[i] = e.nativeEvent.layout.x;
                chipW.current[i] = e.nativeEvent.layout.width;
              }}
            >
              <WordChip
                dragStore={sel === i ? dragStore : inactiveDrag}
                i={i}
                text={wd.text}
                start={st}
                end={en}
                phase={st === null || st > edge ? 0 : en > edge ? 1 : 2}
                rel={rel(st, lineStart)}
                estimated={estimated.has(i)}
                durPct={st === null ? -1 : Math.max(10, Math.min(100, (durs[i] / maxDur) * 100))}
                short={short[i]}
                selected={sel === i}
                live={tapLive}
                line={line}
                lineStart={lineStart}
                joinedR={wd.joined && i < words.length - 1}
                joinedL={i > 0 && words[i - 1].joined}
                small={hasPreview}
                nowV={nowV}
                onSelect={act.onSelect}
                vi={vi}
              />
            </View>
          );
        })}
      </ScrollView>

      {/* strip header: warnings · zoom */}
      <View style={s.stripHead}>
        <Text style={[s.stripHeadText, shortCount > 0 && { color: '#F87171' }]} numberOfLines={1}>
          {shortCount > 0
            ? vi
              ? `${shortCount} chữ quá ngắn (< 0.1s)`
              : `${shortCount} word${shortCount > 1 ? 's' : ''} too short (< 0.1s)`
            : sel !== null && words[sel]
              ? words[sel].text
              : ghosts.length
                ? vi
                  ? 'Mờ = giờ đoán · chạm nút lớn để gắn'
                  : 'Faint = guessed · tap the pad to time it'
                : vi
                  ? 'Chọn chữ để chỉnh giờ'
                  : 'Select a word to edit'}
        </Text>
        <View style={s.zoomSeg}>
          {ZOOMS.map((z) => (
            <Tap
              key={z}
              feedback="opacity"
              onPress={() => {
                haptic('selection');
                setZoom(z);
              }}
              style={[s.zoomBtn, zoom === z && { backgroundColor: c.sheet }]}
              accessibilityLabel={vi ? `Phóng ${z} lần` : `Zoom ${z}×`}
              accessibilityState={{ selected: zoom === z }}
            >
              <Text style={[s.zoomText, zoom === z && { color: palette.accent }]}>{z}×</Text>
            </Tap>
          ))}
        </View>
      </View>

      {/* the timeline strip of the line */}
      <View style={s.strip} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
        <ScrollView
          ref={hScroll}
          horizontal
          scrollEnabled={zoom > 1 && sel === null}
          showsHorizontalScrollIndicator={zoom > 1}
          onScrollBeginDrag={() => { resumeFollow.current = Date.now() + 5000; }}
          onScrollEndDrag={() => { resumeFollow.current = Date.now() + 2200; }}
          onScroll={(e) => (scrollX.current = e.nativeEvent.contentOffset.x)}
          scrollEventThrottle={32}
          contentContainerStyle={{ width: W }}
        >
          <View style={{ width: W, height: '100%' }}>
            <Tap
              feedback="none"
              style={StyleFill}
              onPress={(e) => {
                if (!W) return;
                act.onSeek(base + (e.nativeEvent.locationX / W) * span);
              }}
              accessibilityLabel={
                vi
                  ? 'Dải thời gian của dòng — chạm để nghe từ đó'
                  : 'Line timeline — tap to hear from there'
              }
            />
            <Ruler ticks={ticks} />
            {/* the taps waiting to be written: a tick each, straight from the taps */}
            <TapMarks live={tapLive} line={line} base={base} span={span} W={W} />
            {ghosts.map((g, i) => (
              <View
                key={`g${i}`}
                pointerEvents="none"
                style={[
                  s.block,
                  s.ghost,
                  { left: px(g.start), width: Math.max(3, px(g.end) - px(g.start)) },
                ]}
              >
                <Text style={[s.blockText, { color: c.text3 }]} numberOfLines={1}>
                  {g.text}
                </Text>
              </View>
            ))}
            {!timed ? (
              <Text style={s.stripEmpty} pointerEvents="none">
                {vi
                  ? 'Chưa có giờ — chạm nút dưới khi câu bắt đầu'
                  : 'No times yet — tap the pad as the line starts'}
              </Text>
            ) : (
              words.map((wd, i) => {
                const st = starts[i];
                if (st === null) return null;
                const isSel = sel === i;
                const left = px(st);
                return (
                  <StripBlock
                    dragStore={isSel ? dragStore : inactiveDrag}
                    pixelsPerSecond={W / span}
                    key={i}
                    i={i}
                    text={wd.text}
                    left={left}
                    width={Math.max(3, px(ends[i]) - left)}
                    bg={
                      isSel
                        ? palette.accent
                        : short[i]
                          ? '#F8717199'
                          : palette.accent + (estimated.has(i) ? '30' : '66')
                    }
                    selected={isSel}
                    moveHandlers={isSel ? handle(i, 'move') : null}
                    startHandlers={isSel ? handle(i, 'start') : null}
                    endHandlers={isSel ? handle(i, 'end') : null}
                    onSelect={act.onSelect}
                    vi={vi}
                  />
                );
              })
            )}
            {lineStart !== null && (
              <View pointerEvents="none" style={[s.lineMark, { left: px(lineStart) }]} />
            )}
            {/* where the next line takes over */}
            {nextLineAt !== null && nextLineAt <= s1 && (
              <View pointerEvents="none" style={[s.nextMark, { left: px(nextLineAt) }]}>
                <Text style={s.nextLabel} numberOfLines={1}>
                  {vi ? 'câu sau ▸' : 'next ▸'}
                </Text>
              </View>
            )}
            <Animated.View
              pointerEvents="none"
              style={[
                s.playhead,
                {
                  left: 0,
                  backgroundColor: palette.accent,
                  opacity: headOn,
                  transform: [{ translateX: headX }],
                },
              ]}
            />
            <DragReadout store={dragStore} base={base} width={W} span={span} />
          </View>
        </ScrollView>
      </View>
    </View>
  );
});

function WordTime({ store, start }: { store: DragStore; start: number | null }) {
  const drag = useSyncExternalStore(store.subscribe, store.read);
  const time = drag && drag.edge !== 'end' ? drag.t : start;
  return <Text>{time === null ? '–' : fmtLrcTime(time)}</Text>;
}

function DragReadout({ store, base, width, span }: {
  store: DragStore; base: number; width: number; span: number;
}) {
  const s = useThemedStyles(makeStyles);
  const drag = useSyncExternalStore(store.subscribe, store.read);
  if (!drag) return null;
  const left = Math.max(2, Math.min(width - 70, (drag.t - base) * width / span - 34));
  return (
    <View pointerEvents="none" style={[s.dragTip, { left }]}>
      <Text style={s.dragTipText}>{fmtLrcTime(drag.t)}</Text>
    </View>
  );
}

/** one karaoke chip: its fill glides with the music on the UI thread */
const WordChip = React.memo<{
  dragStore: DragStore;
  i: number;
  text: string;
  start: number | null;
  end: number;
  /** 0 not sung yet · 1 being sung · 2 sung */
  phase: 0 | 1 | 2;
  rel: string;
  estimated: boolean;
  /** duration bar width in % (−1 = no time) */
  durPct: number;
  short: boolean;
  selected: boolean;
  live: TapLiveStore;
  line: number;
  lineStart: number | null;
  joinedR: boolean;
  joinedL: boolean;
  small: boolean;
  nowV: Animated.Value;
  onSelect: (i: number) => void;
  vi: boolean;
}>(function WordChip({
  dragStore,
  i,
  text,
  start,
  end,
  phase,
  rel: relText,
  estimated,
  durPct,
  short,
  selected,
  live,
  line,
  lineStart,
  joinedR,
  joinedL,
  small,
  nowV,
  onSelect,
  vi,
}) {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette } = useHolySic();
  const drag = useSyncExternalStore(dragStore.subscribe, dragStore.read);
  if (drag) {
    if (drag.edge === 'move') end += drag.t - drag.t0;
    if (drag.edge === 'end') end = drag.t;
    else start = drag.t;
    relText = rel(start, lineStart);
  }
  // the taps not written yet: "next" · a waiting time · losing its time (re-renders only this chip)
  const lv = useSyncExternalStore(live.subscribe, () => chipLive(live.get(), line, i));
  const next = lv.startsWith('n');
  const lt = lv.indexOf('t') >= 0 ? parseFloat(lv.slice(lv.indexOf('t') + 1)) : null;
  const lost = lv.endsWith('x');
  const lb = lt !== null ? live.get().times[0] : null;
  const shownRel =
    lt !== null ? rel(lt, live.get().fresh && lb != null ? lb : lineStart) : lost ? '–' : relText;
  const fill = useMemo(
    () =>
      start === null
        ? null
        : nowV.interpolate({
            inputRange: [start, Math.max(start + 0.05, end)],
            outputRange: [0, 1],
            extrapolate: 'clamp',
          }),
    [nowV, start, end]
  );
  return (
    <Tap
      feedback="opacity"
      onPress={() => onSelect(i)}
      style={[
        s.chipW,
        small && s.chipSmall,
        joinedR && s.chipJoined,
        joinedL && s.chipJoinedL,
        next && { borderColor: palette.accent, borderStyle: 'dashed' },
        selected && { borderColor: palette.accent, borderStyle: 'solid', borderWidth: 2 },
      ]}
      accessibilityLabel={`${text}, ${start === null ? (vi ? 'chưa có giờ' : 'not timed') : fmtLrcTime(start)}`}
      accessibilityState={{ selected }}
    >
      {fill && (
        <Animated.View
          pointerEvents="none"
          style={[
            s.chipFill,
            {
              right: 0,
              backgroundColor: palette.accent + '40',
              transformOrigin: 'left',
              transform: [{ scaleX: fill }],
            },
          ]}
        />
      )}
      <Text
        style={[
          s.chipText,
          small && { fontSize: 17 },
          { color: phase === 0 ? c.text2 : phase === 1 ? c.text : palette.accent },
        ]}
      >
        {text}
      </Text>
      <Text
        style={[
          s.chipTime,
          estimated && lt === null && { fontStyle: 'italic', opacity: 0.6 },
          lt !== null && { color: palette.accent },
        ]}
      >
        {estimated && lt === null && !lost ? '~' : ''}
        {shownRel}
      </Text>
      {/* how long it lasts, next to the others (red = too short to read) */}
      {durPct >= 0 && (
        <View style={s.durTrack} pointerEvents="none">
          <View
            style={[
              s.durBar,
              { width: `${durPct}%`, backgroundColor: short ? '#F87171' : palette.accent },
            ]}
          />
        </View>
      )}
    </Tap>
  );
});

/** the ruler under the strip (redrawn only when the zoom or the line's span changes) */
const Ruler = React.memo<{ ticks: { x: number; label: string | null }[] }>(function Ruler({
  ticks,
}) {
  const s = useThemedStyles(makeStyles);
  return (
    <>
      {ticks.map((t, k) => (
        <View
          key={k}
          pointerEvents="none"
          style={[s.rTick, { left: t.x }, t.label !== null && s.rTickBig]}
        >
          {t.label !== null && <Text style={s.rLabel}>{t.label}</Text>}
        </View>
      ))}
    </>
  );
});

type Handlers = ReturnType<typeof PanResponder.create>['panHandlers'];

/** one word on the strip; the selected one has its drag handles */
const StripBlock = React.memo<{
  dragStore: DragStore;
  pixelsPerSecond: number;
  i: number;
  text: string;
  left: number;
  width: number;
  bg: string;
  selected: boolean;
  moveHandlers: Handlers | null;
  startHandlers: Handlers | null;
  endHandlers: Handlers | null;
  onSelect: (i: number) => void;
  vi: boolean;
}>(function StripBlock({
  dragStore,
  pixelsPerSecond,
  i,
  text,
  left,
  width,
  bg,
  selected,
  moveHandlers,
  startHandlers,
  endHandlers,
  onSelect,
  vi,
}) {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette } = useHolySic();
  const drag = useSyncExternalStore(dragStore.subscribe, dragStore.read);
  if (drag) {
    const delta = (drag.t - drag.t0) * pixelsPerSecond;
    if (drag.edge !== 'end') left += delta;
    if (drag.edge === 'start') width -= delta;
    if (drag.edge === 'end') width += delta;
  }
  return (
    <View pointerEvents="box-none" style={[s.block, { left, width: Math.max(3, width), zIndex: selected ? 1 : 0 }]}>
      {selected && moveHandlers ? (
        <View
          {...moveHandlers}
          style={[s.blockIn, { backgroundColor: bg }]}
          accessible
          accessibilityLabel={vi ? `${text} — kéo để dời cả chữ` : `${text} — drag to move`}
        >
          <Text style={[s.blockText, { color: palette.onAccent }]} numberOfLines={1}>
            {text}
          </Text>
        </View>
      ) : (
        <Tap
          feedback="none"
          onPress={() => onSelect(i)}
          style={[s.blockIn, { backgroundColor: bg }]}
          accessibilityLabel={text}
        >
          <Text style={[s.blockText, { color: c.text }]} numberOfLines={1}>
            {text}
          </Text>
        </Tap>
      )}
      {selected && startHandlers && endHandlers && (
        <>
          <View
            {...startHandlers}
            style={[s.handle, { left: -11 }]}
            hitSlop={8}
            accessible
            accessibilityLabel={vi ? 'Kéo để dời lúc chữ bắt đầu' : 'Drag to move the start'}
          >
            <View style={[s.handleBar, { backgroundColor: c.text }]} />
          </View>
          <View
            {...endHandlers}
            style={[s.handle, { right: -11 }]}
            hitSlop={8}
            accessible
            accessibilityLabel={vi ? 'Kéo để dời lúc chữ kết thúc' : 'Drag to move the end'}
          >
            <View style={[s.handleBar, { backgroundColor: c.text }]} />
          </View>
        </>
      )}
    </View>
  );
});

const StyleFill = { position: 'absolute' as const, left: 0, right: 0, top: 0, bottom: 0 };

// ───────────────────────────── bits ─────────────────────────────

const Chip: React.FC<{
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  on?: boolean;
  tint?: string;
  small?: boolean;
}> = ({ icon, label, onPress, on, tint, small }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette } = useHolySic();
  const col = tint || (on ? palette.accent : c.text);
  return (
    <Tap
      feedback="opacity"
      onPress={onPress}
      style={[
        s.tool,
        small && s.smallTool,
        on && { borderColor: palette.accent, backgroundColor: palette.accent + '1A' },
        tint && { borderColor: tint + '88' },
      ]}
      accessibilityRole={on !== undefined ? 'switch' : 'button'}
      accessibilityState={on !== undefined ? { checked: on } : undefined}
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={small ? 17 : 13} color={col} />
      {!small && <Text style={[s.toolText, { color: col }]}>{label}</Text>}
    </Tap>
  );
};

const NudgeBtn: React.FC<{ label: string; onPress: () => void; vi: boolean; d: number }> = ({
  label,
  onPress,
  vi,
  d,
}) => {
  const s = useThemedStyles(makeStyles);
  return (
    <Tap
      feedback="opacity"
      onPress={onPress}
      style={s.nudge}
      accessibilityLabel={
        vi
          ? `${d < 0 ? 'Sớm' : 'Trễ'} ${Math.abs(d)} giây`
          : `${Math.abs(d)} s ${d < 0 ? 'earlier' : 'later'}`
      }
    >
      <Text style={s.nudgeText}>{label}</Text>
    </Tap>
  );
};

// ───────────────────────────── tools: pinned outside · the rest in the tray ─────────────────────

type IonName = React.ComponentProps<typeof Ionicons>['name'];
interface ToolDef {
  id: string;
  icon: IonName;
  label: string;
  onPress: () => void;
  /** a switch: lit while on */
  on?: boolean;
  /** using it from the tray leaves the tray open (switches) */
  keep?: boolean;
}
/** outside to begin with: what a line / a word needs most often */
const DEFAULT_PINS = ['l:hear', 'l:again', 'l:loop', 'w:hear', 'w:start', 'w:edit'];

const MoreChip: React.FC<{ vi: boolean; count: number; onPress: () => void }> = ({
  vi,
  count,
  onPress,
}) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  return (
    <Tap
      feedback="opacity"
      onPress={onPress}
      style={s.moreTool}
      accessibilityRole="button"
      accessibilityLabel={vi ? 'Thêm công cụ' : 'More tools'}
      accessibilityHint={count ? (vi ? `Còn ${count} công cụ chưa ghim` : `${count} more unpinned tools`) : undefined}
    >
      <View style={s.moreIcon}>
        <Ionicons name="apps-outline" size={17} color={c.text} />
      </View>
    </Tap>
  );
};

/** every tool of a line / a word: tap = use once · the pin keeps it outside */
const ToolTray: React.FC<{
  title: string;
  tools: ToolDef[];
  pinned: string[];
  onPin: (id: string) => void;
  onClose: () => void;
  vi: boolean;
  footer?: React.ReactNode;
}> = ({ title, tools, pinned, onPin, onClose, vi, footer }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette } = useHolySic();
  return (
    <View style={s.trayWrap}>
      <Tap
        feedback="none"
        style={StyleFill}
        onPress={onClose}
        accessibilityLabel={vi ? 'Đóng công cụ' : 'Close tools'}
      />
      <View style={s.tray}>
        <View style={s.trayHead}>
          <Text style={s.trayTitle} numberOfLines={1}>
            {title}
          </Text>
          <Tap
            feedback="opacity"
            onPress={onClose}
            hitSlop={10}
            style={s.trayClose}
            accessibilityLabel={vi ? 'Đóng công cụ' : 'Close tools'}
          >
            <Ionicons name="close" size={18} color={c.text2} />
          </Tap>
        </View>
        <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
        <View style={s.trayGrid}>
          {tools.map((x) => {
            const pin = pinned.includes(x.id);
            return (
              <View key={x.id} style={[s.trayItem, x.on && { borderColor: palette.accent }]}>
                <Tap
                  feedback="opacity"
                  onPress={() => {
                    x.onPress();
                    if (!x.keep) onClose();
                  }}
                  style={s.trayMain}
                  accessibilityRole={x.on !== undefined ? 'switch' : 'button'}
                  accessibilityState={x.on !== undefined ? { checked: x.on } : undefined}
                  accessibilityLabel={x.label}
                >
                  <Ionicons name={x.icon} size={15} color={x.on ? palette.accent : c.text} />
                  <Text style={[s.trayLabel, x.on && { color: palette.accent }]} numberOfLines={2}>
                    {x.label}
                  </Text>
                </Tap>
                <Tap
                  feedback="opacity"
                  onPress={() => onPin(x.id)}
                  accessibilityRole="button"
                  style={s.trayPin}
                  accessibilityLabel={
                    pin
                      ? vi
                        ? `Bỏ ghim ${x.label}`
                        : `Unpin ${x.label}`
                      : vi
                        ? `Ghim ${x.label} ra ngoài`
                        : `Pin ${x.label} outside`
                  }
                  accessibilityState={{ selected: pin }}
                >
                  <Ionicons
                    name={pin ? 'pin' : 'pin-outline'}
                    size={14}
                    color={pin ? palette.accent : c.text2}
                  />
                </Tap>
              </View>
            );
          })}
        </View>
        <Text style={s.trayHint}>
          {vi
            ? 'Chạm để dùng một lần · bấm ghim để luôn có ở ngoài'
            : 'Tap to use once · pin it to keep it outside'}
        </Text>
        {footer}
        </ScrollView>
      </View>
    </View>
  );
};

/** when a run of taps is written into the lyrics */
const CommitModePicker: React.FC<{
  mode: TapCommitMode;
  vi: boolean;
  onPick: (m: TapCommitMode) => void;
}> = ({ mode, vi, onPick }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette } = useHolySic();
  const opts: [TapCommitMode, string][] = [
    ['rest', vi ? 'Khi nghỉ tay' : 'When I rest'],
    ['pause', vi ? 'Khi dừng nhạc' : 'When paused'],
    ['line', vi ? 'Mỗi dòng' : 'Every line'],
  ];
  return (
    <View style={{ marginTop: 10, gap: 6 }}>
      <Text style={s.trayLabelDim}>
        {vi
          ? 'Ghi các lần chạm vào lời — chạm chỉ đánh dấu, ghi một lượt sau cho mượt'
          : 'Write the taps into the lyrics — a tap only marks, they are written in one go'}
      </Text>
      <View style={s.zoomSeg}>
        {opts.map(([m, l]) => (
          <Tap
            key={m}
            feedback="opacity"
            onPress={() => onPick(m)}
            style={[s.modeBtn, mode === m && { backgroundColor: c.sheet }]}
            accessibilityState={{ selected: mode === m }}
          >
            <Text style={[s.zoomText, mode === m && { color: palette.accent }]}>{l}</Text>
          </Tap>
        ))}
      </View>
    </View>
  );
};

// ───────────────────────────── the live tapping (read from the store, not from renders) ─────────

/** the pad's face: the word to tap now and the ones after it */
const PadFace: React.FC<{ live: TapLiveStore; isPlaying: boolean; vi: boolean }> = ({
  live,
  isPlaying,
  vi,
}) => {
  const s = useThemedStyles(makeStyles);
  const { palette } = useHolySic();
  const st: TapLive = useSyncExternalStore(live.subscribe, live.get);
  const n = st.words.length;
  const done = st.next >= n;
  const col = palette.onAccent;
  const count = (
    <View style={{ alignItems: 'flex-end' }}>
      <Text style={[s.padCount, { color: col }]}>
        {Math.min(st.next + 1, n)}/{n}
      </Text>
      {st.pending > 0 && (
        <Text style={[s.padPending, { color: col }]} numberOfLines={1}>
          {vi ? `● ${st.pending} chờ ghi` : `● ${st.pending} to write`}
        </Text>
      )}
    </View>
  );
  if (!isPlaying && !done)
    return (
      <>
        <Ionicons name="play-circle" size={26} color={col} />
        <View style={{ flex: 1 }}>
          <Text style={[s.padLabel, { color: col }]} numberOfLines={1}>
            {vi ? 'ĐANG DỪNG' : 'PAUSED'}
          </Text>
          <Text style={[s.padWord, { color: col, fontSize: 17 }]} numberOfLines={1}>
            {vi ? 'Phát dòng này để chạm' : 'Play the line to tap'}
          </Text>
        </View>
        {count}
      </>
    );
  if (done)
    return (
      <>
        <Ionicons name="checkmark-circle" size={22} color={col} />
        <Text style={[s.padWord, { color: col, fontSize: 16, flex: 1 }]} numberOfLines={2}>
          {!st.last
            ? vi
              ? 'Xong dòng · chạm để sang dòng kế'
              : 'Line done · tap for the next'
            : vi
              ? 'Xong dòng cuối 🎉 chạm để làm lại'
              : 'Last line done 🎉 tap to redo'}
        </Text>
        {st.pending > 0 && count}
      </>
    );
  return (
    <>
      <View style={{ flex: 1 }}>
        <Text style={[s.padLabel, { color: col }]} numberOfLines={1}>
          {vi ? 'CHẠM khi chữ vang lên · giữ = ngân dài' : 'TAP as it’s sung · hold = long note'}
        </Text>
        <Text style={{ color: col }} numberOfLines={1}>
          <Text style={s.padWord}>{st.words[st.next] || '♪'}</Text>
          <Text style={s.padNext}>
            {'  '}
            {st.words.slice(st.next + 1, st.next + 4).join(' ')}
          </Text>
        </Text>
      </View>
      {count}
    </>
  );
};

/** the taps waiting to be written, as ticks on the strip */
const TapMarks: React.FC<{
  live: TapLiveStore;
  line: number;
  base: number;
  span: number;
  W: number;
}> = ({ live, line, base, span, W }) => {
  const s = useThemedStyles(makeStyles);
  const { palette } = useHolySic();
  const key = useSyncExternalStore(live.subscribe, () => {
    const st = live.get();
    return st.line === line && st.pending > 0
      ? st.times.map((t) => (t === null ? '' : t)).join(',')
      : '';
  });
  if (!key) return null;
  return (
    <>
      {key
        .split(',')
        .map((x, k) =>
          x === '' ? null : (
            <View
              key={k}
              pointerEvents="none"
              style={[
                s.tapMark,
                { left: ((parseFloat(x) - base) / span) * W - 1, backgroundColor: palette.accent },
              ]}
            />
          )
        )}
    </>
  );
};

const makeStyles = (c: UiColors) => ({
  wordDone: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 17,
  },
  wordDoneText: { fontSize: 13, fontWeight: '800' as const },
  nav: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, marginBottom: 5 },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: c.field,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  navTitle: {
    color: c.text,
    fontSize: 13.5,
    fontWeight: '800' as const,
    fontVariant: ['tabular-nums' as const],
  },
  navDim: { color: c.text2, fontWeight: '600' as const },
  navSub: { color: c.text3, fontSize: 10.5, fontWeight: '600' as const, marginTop: 1 },
  // Only pinned shortcuts scroll. The full tray is always reachable at the trailing edge.
  toolScroll: { flexDirection:'row' as const, flexShrink: 0, marginRight: -4 },
  toolRow: { gap: 6, paddingRight: 12, alignItems: 'center' as const },
  moreTool: { width: 44, height: 44, justifyContent: 'center' as const, alignItems: 'center' as const },
  moreIcon: { backgroundColor: c.field, width: 36, height: 30, borderRadius: 12,
    justifyContent: 'center' as const, alignItems: 'center' as const },
  trayWrap: {
    position: 'absolute' as const,
    left: -14,
    right: -14,
    top: -6,
    bottom: -8,
    justifyContent: 'flex-end' as const,
    backgroundColor: c.scrim,
    zIndex: 20,
  },
  tray: {
    maxHeight: '100%' as const,
    backgroundColor: c.sheet,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 14,
    paddingBottom: 18,
    borderTopWidth: 1,
    borderColor: c.border,
  },
  trayHead: { flexDirection: 'row' as const, alignItems: 'center' as const, marginBottom: 10 },
  trayTitle: { flex: 1, color: c.text, fontSize: 15, fontWeight: '800' as const },
  trayClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: c.field,
  },
  trayGrid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 },
  trayItem: {
    width: '48.6%' as const,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.field,
  },
  trayMain: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    paddingVertical: 10,
    paddingLeft: 10,
  },
  trayLabel: { flex: 1, color: c.text, fontSize: 12.5, fontWeight: '700' as const },
  trayLabelDim: { color: c.text3, fontSize: 11.5, fontWeight: '600' as const },
  trayPin: { width: 44, minHeight: 44, alignItems: 'center' as const, justifyContent: 'center' as const },
  trayHint: { color: c.text2, fontSize: 11, marginTop: 10, textAlign: 'center' as const },
  modeBtn: {
    flex: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingVertical: 7,
    borderRadius: 8,
  },
  padPending: { fontSize: 10, fontWeight: '700' as const, opacity: 0.85, marginTop: 1 },
  tapMark: {
    position: 'absolute' as const,
    top: 2,
    bottom: 2,
    width: 2,
    borderRadius: 1,
    opacity: 0.9,
  },
  toolFade: { position: 'absolute' as const, right: 44, top: 0, bottom: 0, width: 10 },
  wordTools: { flexDirection: 'row' as const, gap: 5, alignItems: 'center' as const },
  pinStrip: { flexGrow: 1, flexDirection: 'row' as const, gap: 5, justifyContent: 'space-evenly' as const },
  smallTool: { minWidth: 42, height: 36, justifyContent: 'center' as const },
  tool: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    paddingHorizontal: 10,
    height: 29,
    borderRadius: 99,
    backgroundColor: c.field,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  toolText: { fontSize: 12, fontWeight: '700' as const },
  stage: { flex: 1, borderRadius: 14, backgroundColor: c.field },
  chipRow: {
    flexGrow: 0,
    flexShrink: 0,
    borderRadius: 14,
    backgroundColor: c.field,
  },
  chipRowIn: { padding: 7, gap: 6, alignItems: 'center' as const },
  // the line sits in the middle like on the lyrics screen; long lines scroll
  stageIn: {
    flexGrow: 1,
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
    alignContent: 'center' as const,
    justifyContent: 'center' as const,
    padding: 10,
    gap: 8,
  },
  chipW: {
    minWidth: 44,
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 5,
    borderRadius: 12,
    backgroundColor: c.sheet,
    borderWidth: 1.5,
    borderColor: 'transparent',
    overflow: 'hidden' as const,
    alignItems: 'center' as const,
  },
  // syllables of one word sit together
  chipJoined: { marginRight: -7, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  chipJoinedL: { borderTopLeftRadius: 3, borderBottomLeftRadius: 3 },
  chipFill: { position: 'absolute' as const, left: 0, top: 0, bottom: 0 },
  chipText: { fontSize: 20, fontWeight: '800' as const },
  chipTime: {
    color: c.text3,
    fontSize: 10,
    fontWeight: '700' as const,
    marginTop: 1,
    fontVariant: ['tabular-nums' as const],
  },
  stripHead: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginTop: 6,
    marginBottom: 4,
    flexShrink: 0,
  },
  stripHeadText: {
    flex: 1,
    color: c.text3,
    fontSize: 11,
    fontWeight: '700' as const,
    fontVariant: ['tabular-nums' as const],
  },
  zoomSeg: {
    flexDirection: 'row' as const,
    padding: 2,
    gap: 2,
    borderRadius: 8,
    backgroundColor: c.field,
  },
  zoomBtn: {
    paddingHorizontal: 8,
    height: 22,
    borderRadius: 6,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  zoomText: { color: c.text2, fontSize: 11, fontWeight: '800' as const },
  strip: {
    flexShrink: 0,
    height: 60,
    borderRadius: 12,
    backgroundColor: c.field,
    overflow: 'hidden' as const,
  },
  rTick: {
    position: 'absolute' as const,
    top: 0,
    height: 5,
    width: 1,
    backgroundColor: c.text3,
    opacity: 0.6,
  },
  rTickBig: { height: 9, opacity: 0.9 },
  rLabel: {
    position: 'absolute' as const,
    top: 7,
    left: 2,
    width: 34,
    color: c.text3,
    fontSize: 8.5,
    fontWeight: '700' as const,
    fontVariant: ['tabular-nums' as const],
  },
  nextMark: {
    position: 'absolute' as const,
    top: 0,
    bottom: 0,
    width: 0,
    borderLeftWidth: 1.5,
    borderStyle: 'dashed' as const,
    borderColor: c.text2,
  },
  nextLabel: {
    position: 'absolute' as const,
    bottom: 2,
    left: 3,
    width: 60,
    color: c.text2,
    fontSize: 9,
    fontWeight: '800' as const,
  },
  durTrack: { alignSelf: 'stretch' as const, height: 3, marginTop: 3, borderRadius: 2 },
  durBar: { height: 3, borderRadius: 2, alignSelf: 'center' as const },
  chipSmall: { paddingTop: 4, paddingBottom: 4 },
  stripEmpty: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    top: 24,
    textAlign: 'center' as const,
    color: c.text3,
    fontSize: 11.5,
    fontWeight: '600' as const,
  },
  block: { position: 'absolute' as const, top: 18, bottom: 6 },
  ghost: {
    borderWidth: 1,
    borderStyle: 'dashed' as const,
    borderColor: c.text3,
    borderRadius: 6,
    justifyContent: 'center' as const,
    paddingHorizontal: 3,
    opacity: 0.8,
  },
  blockIn: {
    flex: 1,
    marginHorizontal: 0.5,
    borderRadius: 6,
    justifyContent: 'center' as const,
    paddingHorizontal: 3,
    overflow: 'hidden' as const,
  },
  blockText: { fontSize: 10.5, fontWeight: '800' as const },
  handle: {
    position: 'absolute' as const,
    top: -4,
    bottom: -4,
    width: 22,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    zIndex: 2,
  },
  handleBar: { width: 5, height: 30, borderRadius: 3 },
  lineMark: {
    position: 'absolute' as const,
    top: 2,
    bottom: 2,
    width: 1,
    backgroundColor: c.text3,
  },
  playhead: { position: 'absolute' as const, top: 0, bottom: 0, width: 2, marginLeft: -1 },
  dragTip: {
    zIndex: 3,
    position: 'absolute' as const,
    top: 0,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: c.text,
  },
  dragTipText: {
    color: c.sheet,
    fontSize: 11,
    fontWeight: '800' as const,
    fontVariant: ['tabular-nums' as const],
  },
  // the selected word's tools, where the pad was
  wordBox: {
    marginTop: 8,
    gap: 7,
    padding: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    flexShrink: 0,
  },
  nudgeRow: { justifyContent: 'space-between' as const, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 5 },
  nudge: {
    minWidth: 40,
    height: 32,
    paddingHorizontal: 6,
    borderRadius: 9,
    backgroundColor: c.field,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  nudgeText: {
    color: c.text,
    fontSize: 12,
    fontWeight: '800' as const,
    fontVariant: ['tabular-nums' as const],
  },
  timeChip: {
    minWidth: 66,
    height: 32,
    paddingHorizontal: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: c.border,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  timeChipText: {
    color: c.text,
    fontSize: 12,
    fontWeight: '800' as const,
    fontVariant: ['tabular-nums' as const],
  },
  editRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10 },
  editInput: {
    flex: 1,
    minWidth: 0,
    color: c.text,
    fontSize: 15,
    fontWeight: '700' as const,
    backgroundColor: c.field,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  linkText: { fontSize: 13.5, fontWeight: '700' as const },
  smallHint: {
    color: c.text3,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 8,
    fontWeight: '600' as const,
  },
  pad: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    borderRadius: 18,
    paddingHorizontal: 16,
    minHeight: 62,
    marginTop: 8,
    flexShrink: 0,
  },
  padLabel: { fontSize: 10.5, fontWeight: '800' as const, letterSpacing: 0.4, opacity: 0.85 },
  padWord: { fontSize: 21, fontWeight: '900' as const },
  padNext: { fontSize: 14, fontWeight: '600' as const, opacity: 0.6 },
  padCount: {
    fontSize: 13,
    fontWeight: '800' as const,
    opacity: 0.85,
    fontVariant: ['tabular-nums' as const],
  },
});
