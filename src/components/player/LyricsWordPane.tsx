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
import React, { startTransition, useEffect, useMemo, useRef, useState } from 'react';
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
import { useNowValue, useTimeEdge } from './useLyricNow';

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
  const { palette, prefs, haptic, showToast } = useHolySic();
  const vi = prefs.language === 'vi';
  const dur = durationSec > 0 ? durationSec : 0;

  const at = Math.max(0, Math.min(cursor, rows.length - 1));
  const row = rows[at];
  const raw = row ? (text.split('\n')[row.line] ?? '') : '';
  const parts = useMemo(() => parseLrcLine(raw), [raw]);
  const words = useMemo(() => editWords(parts), [parts]);
  const lineStart = parts.time;
  const lineEnd = row ? lineEndOf(rows, at, dur) : 0;
  const n = words.length;

  // the latest text for handlers that run after a re-render (press-out after press-in).
  //  While tapping, the text goes up to the editor as a low-priority update (the screen catches up
  //  between taps instead of holding the next one back), so a render can briefly show an older
  //  text than the one already written here. Those are recognised and never taken back: only a
  //  text from elsewhere (an undo, another tab) replaces this one. Tracked at commit time —
  //  a render can be thrown away, a commit can't.
  const textRef = useRef(text);
  const inFlight = useRef<Set<string> | null>(null);
  const lastSent = useRef<string | null>(null);
  if (!lastSent.current) textRef.current = text; // nothing of ours on the way: follow at once
  useEffect(() => {
    const f = inFlight.current;
    if (f && f.has(text)) {
      // ours arriving: the last one in means the run has landed
      if (text === lastSent.current) {
        inFlight.current = null;
        lastSent.current = null;
      }
      return;
    }
    inFlight.current = null;
    lastSent.current = null;
    textRef.current = text;
  }, [text]);

  const [sel, setSel] = useState<number | null>(null);
  // Tapping state lives in refs first (the screen follows): taps closer together than the screen
  // can redraw — a rap verse — each go to the right word, and a line finished by a tap hands the
  // very next tap to the next line straight away.
  const [tapAt, setTapAtRaw] = useState(0);
  const tapRef = useRef(0);
  const setTapAt = (i: number) => {
    tapRef.current = i;
    setTapAtRaw(i);
  };
  const [estimated, setEstimatedRaw] = useState<Set<number>>(() => new Set());
  const estRef = useRef<Set<number>>(estimated);
  const setEstimated = (v: Set<number> | ((e: Set<number>) => Set<number>)) => {
    const next = typeof v === 'function' ? v(estRef.current) : v;
    estRef.current = next;
    setEstimatedRaw(next);
  };
  /** the row the tapping is on (moves ahead of `at` for a moment when a tap finishes a line) */
  const engRow = useRef(-1);
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;
  const [loop, setLoop] = useState(false);
  // nudging a word carries the words after it along
  const [ripple, setRipple] = useState(false);
  const [editing, setEditing] = useState<{ i: number; value: string } | null>(null);
  const [splitting, setSplitting] = useState<{ i: number; value: string } | null>(null);
  const lineKey = row ? row.line : -1;
  useEffect(() => {
    setSel(null);
    setEditing(null);
    setSplitting(null);
    // the tapping moved here by itself: it already knows where it is
    if (engRow.current === at) return;
    engRow.current = at;
    setEstimated(new Set());
    // tapping starts at the first word without a time (or the first word)
    const first = words.findIndex((w) => w.start === null);
    setTapAt(first >= 0 ? first : 0);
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
    const next = setLineWords(t, line, ws, lineEndOf(rs, ri, dur));
    if (kind === 'tap') {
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

  // ── tapping ──
  // every finger on the pad: which word it stamped (a hold writes that word's end on release)
  const presses = useRef(
    new Map<number, { i: number; at: number; line: number; est: Set<number> }>()
  );
  // the last stamp (a second touch landing within a few ms is the same tap, not a new word)
  const lastStamp = useRef({ at: 0, line: -1, i: -1, t: -1 });
  const tapIn = (touch: PadTouch) => {
    const t0 = nowLyr(true, touch.ageSec); // first thing: the time the finger landed
    // paused: every tap would get the same time — the pad plays the line instead
    if (!playingRef.current) {
      if (tapRef.current < n) again();
      else {
        // a finished line: on to the next one (or round again on the last)
        haptic('selection');
        if (at < rows.length - 1) setCursor(at + 1);
        else setTapAt(0);
      }
      return;
    }
    const rs = lrcRows(textRef.current);
    let ri = Math.min(engRow.current, rs.length - 1);
    let r = rs[ri];
    if (!r) return;
    let ws = editWords(parseLrcLine(textRef.current.split('\n')[r.line] ?? ''));
    let i = tapRef.current;
    if (i >= ws.length) {
      // the line is done (the last one, or looping is off with nowhere to go): start it again
      haptic('selection');
      if (ri < rs.length - 1) {
        ri += 1;
        r = rs[ri];
        ws = editWords(parseLrcLine(textRef.current.split('\n')[r.line] ?? ''));
        engRow.current = ri;
        estRef.current = new Set();
        setCursor(ri);
      }
      i = 0;
      setTapAt(0);
      if (!ws.length) return;
    }
    const wn = ws.length;
    const nowMs = Date.now();
    const ls = lastStamp.current;
    if (nowMs - ls.at < 35 && ls.line === r.line) return; // a bounce / two fingers at once
    let t = r2(Math.max(0, t0));
    // never before the word just stamped (two quick taps can't swap)
    if (i > 0 && ls.line === r.line && ls.i === i - 1 && t <= ls.t) t = r2(ls.t + 0.02);
    // the first word starts a fresh pass over the line
    if (i === 0) ws = ws.map((w, k) => (k === 0 ? w : { ...w, start: null, end: null }));
    ws[i] = { ...ws[i], start: t, end: null };
    const prev = ws[i - 1];
    if (prev && prev.end !== null && prev.end > t) ws[i - 1] = { ...prev, end: null };
    for (let k = i + 1; k < wn; k++) {
      const st = ws[k].start;
      if (st !== null && st <= t + 0.04) ws[k] = { ...ws[k], start: null, end: null };
    }
    const est = new Set<number>(i === 0 ? [] : [...estRef.current].filter((k) => k > i));
    ws.forEach((w, k) => k > i && w.start === null && est.add(k));
    const base = i === 0 ? setLrcTime(textRef.current, r.line, t) : textRef.current;
    commit(ws, base, r.line, 'tap');
    lastStamp.current = { at: nowMs, line: r.line, i, t };
    presses.current.set(touch.id, { i, at: nowMs, line: r.line, est });
    setSel(null);
    haptic(i + 1 >= wn ? 'medium' : 'light');
    if (i + 1 < wn) {
      setEstimated(est);
      setTapAt(i + 1);
      return;
    }
    // the line is done: round again when looping, else the next tap is the next line's first word
    if (loop) {
      setEstimated(est);
      setTapAt(0);
    } else if (ri < rs.length - 1) {
      engRow.current = ri + 1;
      estRef.current = new Set();
      tapRef.current = 0;
      setCursor(ri + 1);
      setTapAtRaw(0);
      setEstimatedRaw(estRef.current);
    } else {
      setEstimated(est);
      setTapAt(wn);
    }
  };
  const tapOut = (touch: PadTouch) => {
    const p = presses.current.get(touch.id);
    presses.current.delete(touch.id);
    if (!p) return;
    // held on a long note: that word ends where the finger lifts
    if (Date.now() - p.at <= 350) return;
    const cur = parseLrcLine(textRef.current.split('\n')[p.line] ?? '');
    const ws = editWords(cur);
    const w = ws[p.i];
    const t = r2(nowLyr(true, touch.ageSec));
    if (!w || w.start === null || t <= w.start + 0.1) return;
    const next = ws[p.i + 1]?.start;
    ws[p.i] = { ...w, end: next != null && !p.est.has(p.i + 1) ? Math.min(t, next) : t };
    // words after it that were only guessed move out of the way
    for (let k = p.i + 1; k < ws.length; k++)
      if (p.est.has(k) && ws[k].start !== null && (ws[k].start as number) < t)
        ws[k] = { ...ws[k], start: null };
    commit(ws, textRef.current, p.line, 'tap');
  };

  // ── one word ──
  const w = sel !== null ? words[sel] : null;
  const setWord = (i: number, patch: Partial<LrcWordEdit>, kind?: string) => {
    const ws = words.map((x, k) => (k === i ? { ...x, ...patch } : x));
    commit(ws, textRef.current, row?.line ?? -1, kind);
  };
  const nudge = (d: number) => {
    if (sel === null || !w) return;
    const st = w.start ?? lineStart ?? 0;
    const lo = sel > 0 ? (words[sel - 1].start ?? -Infinity) + 0.02 : 0;
    const hi = ripple
      ? Infinity
      : sel < n - 1
        ? (words[sel + 1].start ?? Infinity) - 0.02
        : Infinity;
    const t = r2(Math.max(lo, Math.min(hi, st + d)));
    if (ripple) {
      // this word and every one after it move together
      const dd = t - st;
      const ws = words.map((x, k) =>
        k < sel
          ? x
          : {
              ...x,
              start: x.start === null ? null : r2(x.start + dd),
              end: x.end === null ? null : r2(x.end + dd),
            }
      );
      haptic('selection');
      if (sel === 0 && lineStart !== null && Math.abs(lineStart - st) < 0.02)
        commit(ws, setLrcTime(textRef.current, row.line, t), row.line, `nudge${sel}`);
      else commit(ws, textRef.current, row.line, `nudge${sel}`);
      return;
    }
    haptic('selection');
    setEstimated((e) => {
      const x = new Set(e);
      x.delete(sel);
      return x;
    });
    if (sel === 0 && lineStart !== null && Math.abs(lineStart - st) < 0.02) {
      // the first word and the line start together: move both
      const ws = words.map((x, k) => (k === 0 ? { ...x, start: t } : x));
      commit(ws, setLrcTime(textRef.current, row.line, t), row.line, `nudge${sel}`);
    } else setWord(sel, { start: t }, `nudge${sel}`);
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
    const next = setLineWords(textRef.current, row.line, null, lineEnd);
    onChange(next);
    setTapAt(0);
  };

  // the strip's actions: the same functions every render (the stage is memoised), always
  // acting on the newest words
  const stageNow = useRef<StageActions | null>(null);
  stageNow.current = {
    onSelect: (i) => {
      haptic('selection');
      setEditing(null);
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
  const nextLineAt = rows.slice(at + 1).find((r) => r.time !== null)?.time ?? null;

  if (!row) return null;
  const wordOrderBad = words.some(
    (x, k) =>
      k > 0 &&
      x.start !== null &&
      words[k - 1].start !== null &&
      x.start < (words[k - 1].start as number)
  );
  const doneLine = tapAt >= n;
  const nextWord = words[Math.min(tapAt, n - 1)];

  return (
    <View style={{ flex: 1 }}>
      {/* which line */}
      <View style={s.nav}>
        <Tap
          feedback="opacity"
          disabled={at === 0}
          onPress={() => {
            haptic('selection');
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
            setCursor(at + 1);
          }}
          style={[s.navBtn, at >= rows.length - 1 && { opacity: 0.3 }]}
          accessibilityLabel={vi ? 'Dòng sau' : 'Next line'}
        >
          <Ionicons name="chevron-forward" size={18} color={c.text} />
        </Tap>
      </View>

      {/* line tools: one scrollable row, never wraps into a wall of buttons */}
      {/* (more tools further along: the right edge fades to show the row goes on) */}
      <View style={s.toolScroll}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.toolRow}
          keyboardShouldPersistTaps="handled"
        >
          <Chip icon="play" label={vi ? 'Nghe dòng' : 'Hear line'} onPress={hearLine} />
          <Chip icon="refresh" label={vi ? 'Chạm lại dòng' : 'Tap again'} onPress={again} />
          <Chip
            icon="repeat"
            label={vi ? 'Lặp dòng' : 'Loop line'}
            on={loop}
            onPress={() => {
              haptic('selection');
              setLoop((v) => !v);
            }}
          />
          <Chip
            icon="reorder-four-outline"
            label={vi ? 'Rải đều' : 'Even'}
            onPress={() => spread('even')}
          />
          <Chip
            icon="analytics-outline"
            label={vi ? 'Theo độ dài' : 'By length'}
            onPress={() => spread('length')}
          />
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
          {row.stamps > 1 && (
            <Chip
              icon="copy-outline"
              label={vi ? 'Tách từng lần hát' : 'Split repeats'}
              onPress={() => {
                haptic('light');
                onChange(splitRepeats(textRef.current, row.line));
                showToast(
                  vi
                    ? 'Mỗi lần hát giờ là một dòng riêng — gắn chữ riêng được'
                    : 'Each repeat is its own line now'
                );
              }}
            />
          )}
          {parts.words && (
            <Chip
              icon="close-circle-outline"
              label={vi ? 'Bỏ giờ chữ' : 'Clear words'}
              onPress={clearWords}
            />
          )}
        </ScrollView>
        <LinearGradient
          pointerEvents="none"
          colors={[c.sheet + '00', c.sheet]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={s.toolFade}
        />
      </View>

      {/* the karaoke preview + the strip (the only part redrawn with the music) */}
      <WordStage
        words={words}
        ends={ends}
        lineStart={lineStart}
        lineEnd={lineEnd}
        sel={sel}
        tapAt={doneLine ? -1 : tapAt}
        estimated={estimated}
        offset={offset}
        isPlaying={isPlaying}
        act={stageAct}
        preview={preview}
        nextLineAt={nextLineAt}
      />

      {/* the selected word */}
      {w && sel !== null ? (
        <View style={s.wordBox}>
          {editing ? (
            <View style={s.editRow}>
              <TextInput
                value={editing.value}
                onChangeText={(v) => setEditing({ ...editing, value: v })}
                autoFocus
                autoCorrect={false}
                autoCapitalize="none"
                style={s.editInput}
                returnKeyType="done"
                onSubmitEditing={() => {
                  const v = editing.value.trim();
                  if (v && !/\s/.test(v)) setWord(editing.i, { text: v });
                  else if (v) {
                    // typed a space: the word becomes words lighting up together
                    setWord(editing.i, { text: v.replace(/\s+/g, ' ') });
                  }
                  setEditing(null);
                }}
                accessibilityLabel={vi ? 'Sửa chữ' : 'Edit word'}
              />
              <Tap feedback="opacity" onPress={() => setEditing(null)} hitSlop={8}>
                <Text style={[s.linkText, { color: c.text2 }]}>{vi ? 'Huỷ' : 'Cancel'}</Text>
              </Tap>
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
                <Text style={s.wordName} numberOfLines={1}>
                  {w.text}
                </Text>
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
                    {w.start === null ? '–' : fmtLrcTime(w.start)}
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
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.wordTools}
                keyboardShouldPersistTaps="handled"
              >
                <Chip
                  icon="checkmark"
                  label={vi ? 'Xong · chạm tiếp' : 'Done · tap on'}
                  tint={palette.accent}
                  onPress={() => {
                    haptic('selection');
                    setSel(null);
                  }}
                />
                <Chip
                  icon="play"
                  label={vi ? 'Nghe chữ' : 'Hear word'}
                  onPress={() => hearWord(sel)}
                />
                <Chip
                  icon="git-commit-outline"
                  label={vi ? 'Kéo theo chữ sau' : 'Carry words after'}
                  on={ripple}
                  onPress={() => {
                    haptic('selection');
                    setRipple((v) => !v);
                  }}
                />
                <Chip
                  icon="locate"
                  label={vi ? 'Bắt đầu = bây giờ' : 'Start = now'}
                  onPress={() => {
                    haptic('light');
                    const t = r2(Math.max(0, nowLyr(true)));
                    if (sel === 0) {
                      const ws = words.map((x, k) => (k === 0 ? { ...x, start: t } : x));
                      commit(ws, setLrcTime(textRef.current, row.line, t));
                    } else setWord(sel, { start: t });
                  }}
                />
                {w.end === null ? (
                  <Chip
                    icon="stop-circle-outline"
                    label={vi ? 'Kết thúc = bây giờ' : 'End = now'}
                    onPress={() => {
                      const t = r2(nowLyr(true));
                      if (w.start !== null && t > w.start + 0.05) {
                        haptic('light');
                        setWord(sel, { end: t });
                      } else showToast(vi ? 'Phải sau lúc chữ bắt đầu' : 'Must be after the start');
                    }}
                  />
                ) : (
                  <Chip
                    icon="stop-circle"
                    label={vi ? 'Bỏ điểm kết thúc' : 'Clear end'}
                    onPress={() => {
                      haptic('selection');
                      setWord(sel, { end: null });
                    }}
                  />
                )}
                <Chip
                  icon="hand-left-outline"
                  label={vi ? 'Chạm tiếp từ đây' : 'Tap from here'}
                  onPress={() => {
                    haptic('selection');
                    setTapAt(sel);
                    setSel(null);
                    hear(sel > 0 ? words[sel - 1].start : w.start);
                  }}
                />
                <Chip
                  icon="cut-outline"
                  label={vi ? 'Tách âm tiết' : 'Syllables'}
                  onPress={() => setSplitting({ i: sel, value: guessSyllables(w.text).join('.') })}
                />
                {sel < n - 1 && (
                  <Chip
                    icon="git-merge-outline"
                    label={vi ? 'Gộp chữ sau' : 'Merge next'}
                    onPress={() => {
                      haptic('light');
                      commit(mergeWords(words, sel));
                    }}
                  />
                )}
                {sel < n - 1 && (
                  <Chip
                    icon={w.joined ? 'resize-outline' : 'link-outline'}
                    label={
                      w.joined
                        ? vi
                          ? 'Cách chữ sau'
                          : 'Space after'
                        : vi
                          ? 'Dính chữ sau'
                          : 'Glue to next'
                    }
                    onPress={() => {
                      haptic('selection');
                      commit(toggleJoin(words, sel));
                    }}
                  />
                )}
                <Chip
                  icon="pencil"
                  label={vi ? 'Sửa chữ' : 'Edit'}
                  onPress={() => setEditing({ i: sel, value: w.text })}
                />
              </ScrollView>
            </>
          )}
        </View>
      ) : (
        /* the pad: tap as each word is sung, hold on long notes (a selected word takes its
           place with the fine-tuning tools — one or the other, never both squeezed in) */
        <TapPad
          onDown={tapIn}
          onUp={tapOut}
          style={[s.pad, { backgroundColor: palette.accent }]}
          accessibilityLabel={
            !isPlaying && !doneLine
              ? vi
                ? 'Phát dòng này để chạm theo'
                : 'Play this line to tap along'
              : doneLine
                ? vi
                  ? 'Sang dòng kế'
                  : 'Next line'
                : vi
                  ? `Chạm khi chữ “${nextWord?.text || ''}” vang lên`
                  : `Tap as “${nextWord?.text || ''}” is sung`
          }
          accessibilityHint={vi ? 'Giữ để kéo dài chữ đến khi thả' : 'Hold to stretch the word'}
        >
          {!isPlaying && !doneLine ? (
            <>
              <Ionicons name="play-circle" size={26} color={palette.onAccent} />
              <View style={{ flex: 1 }}>
                <Text style={[s.padLabel, { color: palette.onAccent }]} numberOfLines={1}>
                  {vi ? 'ĐANG DỪNG' : 'PAUSED'}
                </Text>
                <Text
                  style={[s.padWord, { color: palette.onAccent, fontSize: 17 }]}
                  numberOfLines={1}
                >
                  {vi ? 'Phát dòng này để chạm' : 'Play the line to tap'}
                </Text>
              </View>
              <Text style={[s.padCount, { color: palette.onAccent }]}>
                {Math.min(tapAt + 1, n)}/{n}
              </Text>
            </>
          ) : doneLine ? (
            <>
              <Ionicons name="checkmark-circle" size={22} color={palette.onAccent} />
              <Text style={[s.padWord, { color: palette.onAccent, fontSize: 16 }]}>
                {at < rows.length - 1
                  ? vi
                    ? 'Xong dòng · chạm để sang dòng kế'
                    : 'Line done · tap for the next'
                  : vi
                    ? 'Xong dòng cuối 🎉 chạm để làm lại'
                    : 'Last line done 🎉 tap to redo'}
              </Text>
            </>
          ) : (
            <>
              <View style={{ flex: 1 }}>
                <Text style={[s.padLabel, { color: palette.onAccent }]} numberOfLines={1}>
                  {vi
                    ? 'CHẠM khi chữ vang lên · giữ = ngân dài'
                    : 'TAP as it’s sung · hold = long note'}
                </Text>
                <Text style={{ color: palette.onAccent }} numberOfLines={1}>
                  <Text style={s.padWord}>{nextWord?.text || '♪'}</Text>
                  <Text style={s.padNext}>
                    {'  '}
                    {words
                      .slice(tapAt + 1, tapAt + 4)
                      .map((x) => x.text)
                      .join(' ')}
                  </Text>
                </Text>
              </View>
              <Text style={[s.padCount, { color: palette.onAccent }]}>
                {Math.min(tapAt + 1, n)}/{n}
              </Text>
            </>
          )}
        </TapPad>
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
  words: LrcWordEdit[];
  ends: number[];
  lineStart: number | null;
  lineEnd: number;
  sel: number | null;
  tapAt: number;
  estimated: Set<number>;
  offset: number;
  isPlaying: boolean;
  act: StageActions;
  preview: React.ReactNode;
  /** when the next line starts (null = none / not timed) */
  nextLineAt: number | null;
}>(function WordStage({
  words,
  ends,
  lineStart,
  lineEnd,
  sel,
  tapAt,
  estimated,
  offset,
  isPlaying,
  act,
  preview,
  nextLineAt,
}) {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette, prefs, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  const hasPreview = !!preview;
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
  // the chip row follows the word to tap next (or the selected one)
  const chipScroll = useRef<ScrollView>(null);
  const chipX = useRef<number[]>([]);
  const chipW = useRef<number[]>([]);
  const chipViewW = useRef(0);
  const focusChip = sel ?? (tapAt >= 0 ? tapAt : null);
  useEffect(() => {
    if (!hasPreview || focusChip === null) return;
    const x = chipX.current[focusChip];
    if (x === undefined) return;
    const cw = chipW.current[focusChip] ?? 0;
    // keep a word of the past on the left, so you see where you came from
    chipScroll.current?.scrollTo({
      x: Math.max(0, x - Math.max(12, (chipViewW.current - cw) * 0.3)),
      animated: true,
    });
  }, [focusChip, hasPreview, words.length]);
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
      if (!AppActivity.isActive()) return;
      const g = geo.current;
      const x = ((PlaybackClock.now(true) - offset - g.base) / g.span) * g.W;
      if (x < scrollX.current + g.w * 0.12 || x > scrollX.current + g.w * 0.8)
        hScroll.current?.scrollTo({ x: Math.max(0, x - g.w * 0.3), animated: false });
    }, 120);
    return () => clearInterval(id);
  }, [zoom, sel, isPlaying, w, offset]);

  // ── drag: a word's edges, or the whole word ──
  const [drag, setDrag] = useState<{ i: number; edge: Edge; t: number } | null>(null);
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
      setDrag(d ? { i: d.i, edge: d.edge, t: d.t } : null);
    });
  };
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    []
  );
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
          const t0 = edge === 'end' ? L.ends[i] : (L.words[i].start ?? 0);
          dragRef.current = { i, edge, t0, t: t0, moved: false };
          setDrag({ i, edge, t: t0 });
        },
        onPanResponderMove: (_e, g) => {
          const L = live.current;
          const d = dragRef.current;
          if (!d || !L.W) return;
          if (Math.abs(g.dx) > 3) d.moved = true;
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
          setDrag(null);
          if (!d) return;
          // a tap on the selected word (no drag): hear it
          if (!d.moved && d.edge === 'move') live.current.act.onHearWord(d.i);
          else if (Math.abs(d.t - d.t0) >= 0.01) live.current.act.onDrag(d.i, d.edge, d.t);
        },
        onPanResponderTerminate: () => {
          dragRef.current = null;
          setDrag(null);
        },
      });
    }
    return responders.current[key].panHandlers;
  };

  const startOf = (i: number) => {
    if (drag && drag.i === i && (drag.edge === 'start' || drag.edge === 'move')) return drag.t;
    return words[i].start ?? null;
  };
  const endOf = (i: number) => {
    if (drag && drag.i === i) {
      if (drag.edge === 'end') return drag.t;
      if (drag.edge === 'move') return ends[i] + (drag.t - (words[i].start ?? drag.t));
    }
    return ends[i];
  };

  // every word's start / end as drawn (the dragged one where the finger is)
  const starts = words.map((_, i) => startOf(i));
  const endsNow = words.map((_, i) => endOf(i));
  // how long each word lasts (for the rhythm bars) and which ones are too short to see
  const durs = words.map((_, i) =>
    starts[i] === null ? 0 : Math.max(0, endsNow[i] - (starts[i] as number))
  );
  const maxDur = Math.max(0.3, ...durs);
  const short = words.map((_, i) => starts[i] !== null && durs[i] < 0.1);
  const shortCount = short.filter(Boolean).length;
  // the colour of the chips changes only when the music passes a start or an end
  const edge = useTimeEdge([...starts, ...endsNow], offset, isPlaying);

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
  const headX = nowV.interpolate({
    inputRange: [base, s1],
    outputRange: [px(base), px(s1)],
    extrapolate: 'clamp',
  });
  const headOn = nowV.interpolate({
    inputRange: [base - 0.002, base, s1, s1 + 0.002],
    outputRange: [0, 1, 1, 0],
    extrapolate: 'clamp',
  });

  return (
    <View style={{ flex: 1, minHeight: preview ? 0 : 120 }}>
      {/* the preview takes what's left (it shrinks first on a small screen; never under 64) */}
      {preview ? (
        <View style={{ flex: 1, minHeight: 64, maxHeight: 190, marginBottom: 6 }}>{preview}</View>
      ) : null}

      {/* karaoke chips: one row that scrolls with the tapping under the preview (any line
          length, same height), or the whole line wrapped when the preview is hidden */}
      <ScrollView
        ref={chipScroll}
        horizontal={hasPreview}
        showsHorizontalScrollIndicator={false}
        style={hasPreview ? s.chipRow : s.stage}
        contentContainerStyle={hasPreview ? s.chipRowIn : s.stageIn}
        keyboardShouldPersistTaps="handled"
        onLayout={(e) => (chipViewW.current = e.nativeEvent.layout.width)}
      >
        {words.map((wd, i) => {
          const st = starts[i];
          const en = endsNow[i];
          return (
            <View
              key={i}
              onLayout={(e) => {
                chipX.current[i] = e.nativeEvent.layout.x;
                chipW.current[i] = e.nativeEvent.layout.width;
              }}
            >
              <WordChip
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
                next={tapAt === i}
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
              ? `${shortCount} chữ quá ngắn (< 0.1s) — khó thấy chữ nhảy`
              : `${shortCount} word${shortCount > 1 ? 's' : ''} too short (< 0.1s)`
            : drag
              ? `${fmtLrcTime(drag.t)}`
              : ghosts.length
                ? vi
                  ? 'Mờ = giờ tự đoán · chạm nút dưới để gắn thật'
                  : 'Faint = guessed · tap the pad to time it'
                : vi
                  ? 'Dải thời gian · kéo khối để dời'
                  : 'Timeline · drag a block to move it'}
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
          scrollEnabled={zoom > 1 && sel === null && !drag}
          showsHorizontalScrollIndicator={zoom > 1}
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
                    key={i}
                    i={i}
                    text={wd.text}
                    left={left}
                    width={Math.max(3, px(endsNow[i]) - left)}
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
            {drag && (
              <View
                pointerEvents="none"
                style={[s.dragTip, { left: Math.max(2, Math.min(W - 62, px(drag.t) - 30)) }]}
              >
                <Text style={s.dragTipText}>{fmtLrcTime(drag.t)}</Text>
              </View>
            )}
          </View>
        </ScrollView>
      </View>
    </View>
  );
});

/** one karaoke chip: its fill glides with the music on the UI thread */
const WordChip = React.memo<{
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
  next: boolean;
  joinedR: boolean;
  joinedL: boolean;
  small: boolean;
  nowV: Animated.Value;
  onSelect: (i: number) => void;
  vi: boolean;
}>(function WordChip({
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
  next,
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
      <Text style={[s.chipTime, estimated && { fontStyle: 'italic', opacity: 0.6 }]}>
        {estimated ? '~' : ''}
        {relText}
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
  return (
    <View pointerEvents="box-none" style={[s.block, { left, width }]}>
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
}> = ({ icon, label, onPress, on, tint }) => {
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
        on && { borderColor: palette.accent, backgroundColor: palette.accent + '1A' },
        tint && { borderColor: tint + '88' },
      ]}
      accessibilityRole={on !== undefined ? 'switch' : 'button'}
      accessibilityState={on !== undefined ? { checked: on } : undefined}
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={13} color={col} />
      <Text style={[s.toolText, { color: col }]}>{label}</Text>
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

const makeStyles = (c: UiColors) => ({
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
  toolScroll: { flexGrow: 0, flexShrink: 0, marginHorizontal: -14, marginBottom: 6 },
  toolRow: { gap: 6, paddingLeft: 14, paddingRight: 28, alignItems: 'center' as const },
  toolFade: { position: 'absolute' as const, right: 0, top: 0, bottom: 0, width: 28 },
  wordTools: { gap: 6, alignItems: 'center' as const },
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
  nudgeRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 5 },
  wordName: { flex: 1, color: c.text, fontSize: 14, fontWeight: '800' as const },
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
