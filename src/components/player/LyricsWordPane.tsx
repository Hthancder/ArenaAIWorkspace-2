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
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
import { useLyricNow } from './useLyricNow';

const r2 = (s: number) => Math.round(s * 100) / 100;
const rel = (t: number | null, base: number | null) =>
  t === null
    ? '–'
    : base === null
      ? fmtLrcTime(t)
      : `${t - base >= 0 ? '+' : '−'}${Math.abs(t - base).toFixed(2)}`;

export interface WordPaneProps {
  text: string;
  onChange: (next: string) => void;
  rows: LrcRow[];
  cursor: number;
  setCursor: (i: number) => void;
  durationSec: number;
  /** lyrics time now (the song's sync offset taken off); `tap` also takes off the finger lag */
  nowLyr: (tap?: boolean) => number;
  /** jump to a lyrics time */
  seekLyr: (t: number, play?: boolean) => void;
  isPlaying: boolean;
  offset: number;
}

export const LyricsWordPane: React.FC<WordPaneProps> = ({
  text,
  onChange,
  rows,
  cursor,
  setCursor,
  durationSec,
  nowLyr,
  seekLyr,
  isPlaying,
  offset,
}) => {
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

  // the latest text for handlers that run after a re-render (press-out after press-in)
  const textRef = useRef(text);
  textRef.current = text;

  const [sel, setSel] = useState<number | null>(null);
  const [tapAt, setTapAt] = useState(0);
  const [estimated, setEstimated] = useState<Set<number>>(() => new Set());
  const [loop, setLoop] = useState(false);
  const [editing, setEditing] = useState<{ i: number; value: string } | null>(null);
  const [splitting, setSplitting] = useState<{ i: number; value: string } | null>(null);
  const lineKey = row ? row.line : -1;
  useEffect(() => {
    setSel(null);
    setEditing(null);
    setSplitting(null);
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
  const commit = (ws: LrcWordEdit[], base = textRef.current, line = row?.line ?? -1) => {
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
    textRef.current = next;
    onChange(next);
  };

  // ── tapping ──
  const press = useRef<{ i: number; at: number; line: number } | null>(null);
  const tapIn = () => {
    if (!row || !n) return;
    const i = Math.min(tapAt, n - 1);
    const t = r2(Math.max(0, nowLyr(true)));
    let ws = words.map((w) => ({ ...w }));
    // the first word starts a fresh pass over the line
    if (i === 0) ws = ws.map((w, k) => (k === 0 ? w : { ...w, start: null, end: null }));
    ws[i] = { ...ws[i], start: t, end: null };
    const prev = ws[i - 1];
    if (prev && prev.end !== null && prev.end > t) ws[i - 1] = { ...prev, end: null };
    for (let k = i + 1; k < n; k++) {
      const st = ws[k].start;
      if (st !== null && st <= t + 0.04) ws[k] = { ...ws[k], start: null, end: null };
    }
    const est = new Set<number>(i === 0 ? [] : [...estimated].filter((k) => k > i));
    ws.forEach((w, k) => k > i && w.start === null && est.add(k));
    const base = i === 0 ? setLrcTime(textRef.current, row.line, t) : textRef.current;
    commit(ws, base);
    setEstimated(est);
    setSel(null);
    press.current = { i, at: Date.now(), line: row.line };
    setTapAt(i + 1);
    haptic(i + 1 >= n ? 'medium' : 'light');
  };
  const tapOut = () => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    // held on a long note: that word ends where the finger lifts
    if (Date.now() - p.at > 350) {
      const cur = parseLrcLine(textRef.current.split('\n')[p.line] ?? '');
      const ws = editWords(cur);
      const w = ws[p.i];
      const t = r2(nowLyr(true));
      if (w && w.start !== null && t > w.start + 0.1) {
        const next = ws[p.i + 1]?.start;
        ws[p.i] = { ...w, end: next != null && !estimated.has(p.i + 1) ? Math.min(t, next) : t };
        // words after it that were only guessed move out of the way
        for (let k = p.i + 1; k < ws.length; k++)
          if (estimated.has(k) && ws[k].start !== null && (ws[k].start as number) < t)
            ws[k] = { ...ws[k], start: null };
        commit(ws, textRef.current, p.line);
      }
    }
    // the line is done: on to the next one (or round again when looping)
    if (p.i + 1 >= n) {
      if (loop) setTapAt(0);
      else if (at < rows.length - 1) setCursor(at + 1);
    }
  };

  // ── one word ──
  const w = sel !== null ? words[sel] : null;
  const setWord = (i: number, patch: Partial<LrcWordEdit>) => {
    const ws = words.map((x, k) => (k === i ? { ...x, ...patch } : x));
    commit(ws);
  };
  const nudge = (d: number) => {
    if (sel === null || !w) return;
    const st = w.start ?? lineStart ?? 0;
    const lo = sel > 0 ? (words[sel - 1].start ?? -Infinity) + 0.02 : 0;
    const hi = sel < n - 1 ? (words[sel + 1].start ?? Infinity) - 0.02 : Infinity;
    const t = r2(Math.max(lo, Math.min(hi, st + d)));
    haptic('selection');
    setEstimated((e) => {
      const x = new Set(e);
      x.delete(sel);
      return x;
    });
    if (sel === 0 && lineStart !== null && Math.abs(lineStart - st) < 0.02) {
      // the first word and the line start together: move both
      const ws = words.map((x, k) => (k === 0 ? { ...x, start: t } : x));
      commit(ws, setLrcTime(textRef.current, row.line, t));
    } else setWord(sel, { start: t });
  };
  const hear = (t: number | null) => {
    if (t === null) return;
    haptic('selection');
    seekLyr(Math.max(0, t - 0.6), true);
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
          onPress={() => hear(lineStart ?? words[0]?.start ?? null)}
          style={{ flex: 1, alignItems: 'center' }}
          accessibilityLabel={vi ? 'Nghe dòng này' : 'Hear this line'}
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
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.toolScroll}
        contentContainerStyle={s.toolRow}
        keyboardShouldPersistTaps="handled"
      >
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
        onSelect={(i) => {
          haptic('selection');
          setEditing(null);
          setSplitting(null);
          setSel((v) => (v === i ? null : i));
        }}
        onSeek={(t) => seekLyr(Math.max(0, t), false)}
        onDrag={(i, edge, t) => {
          haptic('selection');
          setEstimated((e) => {
            const x = new Set(e);
            x.delete(i);
            return x;
          });
          if (edge === 'start') {
            if (
              i === 0 &&
              lineStart !== null &&
              Math.abs((words[0].start ?? lineStart) - lineStart) < 0.02
            ) {
              const ws = words.map((x, k) => (k === 0 ? { ...x, start: t } : x));
              commit(ws, setLrcTime(textRef.current, row.line, t));
            } else setWord(i, { start: t });
          } else setWord(i, { end: t });
        }}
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
                  onPress={() => hear(w.start)}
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
                contentContainerStyle={s.toolRow}
                keyboardShouldPersistTaps="handled"
              >
                <Chip icon="play" label={vi ? 'Nghe' : 'Hear'} onPress={() => hear(w.start)} />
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
        <Text style={s.smallHint} numberOfLines={2}>
          {lineStart === null
            ? vi
              ? 'Dòng chưa có giờ: chạm chữ đầu khi câu vang lên — giờ của dòng theo chữ đó.'
              : 'Line not timed: tap the first word as it is sung — the line takes its time.'
            : vi
              ? 'Chạm một chữ để chỉnh · kéo mép khối trên dải để dời đầu / cuối chữ.'
              : 'Tap a word to fine-tune · drag a block’s edge on the strip to move it.'}
        </Text>
      )}

      {/* the pad: tap as each word is sung, hold on long notes */}
      <Tap
        feedback="none"
        onPressIn={doneLine || !isPlaying ? undefined : tapIn}
        onPressOut={tapOut}
        onPress={
          // paused: every tap would get the same time — the pad plays the line instead
          !isPlaying && !doneLine
            ? again
            : doneLine
              ? () => {
                  haptic('selection');
                  if (at < rows.length - 1) setCursor(at + 1);
                  else setTapAt(0);
                }
              : undefined
        }
        style={({ pressed }: { pressed: boolean }) => [
          s.pad,
          { backgroundColor: palette.accent },
          pressed && { transform: [{ scale: 0.985 }], opacity: 0.9 },
        ]}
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
      </Tap>
    </View>
  );
};

// ───────────────────────────── the live part ─────────────────────────────

const WordStage: React.FC<{
  words: LrcWordEdit[];
  ends: number[];
  lineStart: number | null;
  lineEnd: number;
  sel: number | null;
  tapAt: number;
  estimated: Set<number>;
  offset: number;
  isPlaying: boolean;
  onSelect: (i: number) => void;
  onSeek: (t: number) => void;
  onDrag: (i: number, edge: 'start' | 'end', t: number) => void;
}> = ({
  words,
  ends,
  lineStart,
  lineEnd,
  sel,
  tapAt,
  estimated,
  offset,
  isPlaying,
  onSelect,
  onSeek,
  onDrag,
}) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { palette, prefs } = useHolySic();
  const vi = prefs.language === 'vi';
  const now = useLyricNow(offset, isPlaying);

  // what the strip shows: a little before the line to a little after its last word
  const firstT = words.find((w) => w.start !== null)?.start ?? lineStart;
  const s0 = (lineStart ?? firstT ?? 0) - 0.35;
  const s1 = Math.max(lineEnd, ends[ends.length - 1] ?? lineEnd, s0 + 1.5) + 0.35;
  const span = s1 - s0;
  const timed = firstT != null;

  // ── drag a word's edge ──
  const [w, setW] = useState(0);
  const [drag, setDrag] = useState<{ i: number; edge: 'start' | 'end'; t: number } | null>(null);
  const live = useRef({ words, ends, span, w, onDrag });
  live.current = { words, ends, span, w, onDrag };
  const dragRef = useRef<{ i: number; edge: 'start' | 'end'; t0: number; t: number } | null>(null);
  const responders = useRef<Record<string, PanResponderInstance>>({});
  const handle = (i: number, edge: 'start' | 'end') => {
    const key = `${i}:${edge}`;
    if (!responders.current[key]) {
      responders.current[key] = PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          const L = live.current;
          const t0 = edge === 'start' ? (L.words[i].start ?? 0) : L.ends[i];
          dragRef.current = { i, edge, t0, t: t0 };
          setDrag({ i, edge, t: t0 });
        },
        onPanResponderMove: (_e, g) => {
          const L = live.current;
          const d = dragRef.current;
          if (!d || !L.w) return;
          let t = d.t0 + (g.dx / L.w) * L.span;
          if (edge === 'start') {
            const lo = i > 0 ? (L.words[i - 1].start ?? 0) + 0.03 : 0;
            const hi = Math.min(
              L.ends[i] - 0.03,
              i < L.words.length - 1 ? (L.words[i + 1].start ?? Infinity) - 0.03 : Infinity
            );
            t = Math.max(lo, Math.min(hi, t));
          } else {
            const lo = (L.words[i].start ?? 0) + 0.05;
            const hi = i < L.words.length - 1 ? (L.words[i + 1].start ?? Infinity) : Infinity;
            t = Math.max(lo, Math.min(hi, t));
          }
          d.t = r2(t);
          setDrag({ i, edge, t: d.t });
        },
        onPanResponderRelease: () => {
          const d = dragRef.current;
          dragRef.current = null;
          setDrag(null);
          if (d && Math.abs(d.t - d.t0) >= 0.01) live.current.onDrag(d.i, d.edge, d.t);
        },
        onPanResponderTerminate: () => {
          dragRef.current = null;
          setDrag(null);
        },
      });
    }
    return responders.current[key].panHandlers;
  };

  const startOf = (i: number) =>
    drag && drag.i === i && drag.edge === 'start' ? drag.t : (words[i].start ?? null);
  const endOf = (i: number) => (drag && drag.i === i && drag.edge === 'end' ? drag.t : ends[i]);
  const x = (t: number) => ((t - s0) / span) * 100;

  return (
    <View style={{ flex: 1, minHeight: 120 }}>
      {/* karaoke chips */}
      <ScrollView
        style={s.stage}
        contentContainerStyle={s.stageIn}
        keyboardShouldPersistTaps="handled"
      >
        {words.map((wd, i) => {
          const st = startOf(i);
          const en = endOf(i);
          const p =
            st === null ? 0 : Math.max(0, Math.min(1, (now - st) / Math.max(0.05, en - st)));
          const isSel = sel === i;
          const isNext = tapAt === i;
          const est = estimated.has(i);
          return (
            <Tap
              key={i}
              feedback="opacity"
              onPress={() => onSelect(i)}
              style={[
                s.chipW,
                wd.joined && i < words.length - 1 && s.chipJoined,
                i > 0 && words[i - 1].joined && s.chipJoinedL,
                isNext && { borderColor: palette.accent, borderStyle: 'dashed' },
                isSel && { borderColor: palette.accent, borderStyle: 'solid', borderWidth: 2 },
              ]}
              accessibilityLabel={`${wd.text}, ${st === null ? (vi ? 'chưa có giờ' : 'not timed') : fmtLrcTime(st)}`}
              accessibilityState={{ selected: isSel }}
            >
              <View
                pointerEvents="none"
                style={[
                  s.chipFill,
                  { width: `${p * 100}%`, backgroundColor: palette.accent + '40' },
                ]}
              />
              <Text
                style={[
                  s.chipText,
                  p > 0 ? { color: c.text } : { color: c.text2 },
                  p >= 1 && { color: palette.accent },
                ]}
              >
                {wd.text}
              </Text>
              <Text style={[s.chipTime, est && { fontStyle: 'italic', opacity: 0.6 }]}>
                {est ? '~' : ''}
                {rel(st, lineStart)}
              </Text>
            </Tap>
          );
        })}
      </ScrollView>

      {/* the timeline strip of the line */}
      <View style={s.strip} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
        <Tap
          feedback="none"
          style={StyleFill}
          onPress={(e) => {
            if (!w) return;
            onSeek(s0 + (e.nativeEvent.locationX / w) * span);
          }}
          accessibilityLabel={
            vi
              ? 'Dải thời gian của dòng — chạm để nghe từ đó'
              : 'Line timeline — tap to hear from there'
          }
        />
        {!timed ? (
          <Text style={s.stripEmpty} pointerEvents="none">
            {vi
              ? 'Chưa có giờ — chạm nút dưới khi câu bắt đầu'
              : 'No times yet — tap the pad as the line starts'}
          </Text>
        ) : (
          words.map((wd, i) => {
            const st = startOf(i);
            if (st === null) return null;
            const en = endOf(i);
            const isSel = sel === i;
            const left = x(st);
            const width = Math.max(0.8, x(en) - left);
            return (
              <View
                key={i}
                pointerEvents="box-none"
                style={[s.block, { left: `${left}%`, width: `${width}%` }]}
              >
                <Tap
                  feedback="none"
                  onPress={() => onSelect(i)}
                  style={[
                    s.blockIn,
                    {
                      backgroundColor: isSel
                        ? palette.accent
                        : palette.accent + (estimated.has(i) ? '30' : '66'),
                    },
                  ]}
                  accessibilityLabel={wd.text}
                >
                  <Text
                    style={[s.blockText, { color: isSel ? palette.onAccent : c.text }]}
                    numberOfLines={1}
                  >
                    {wd.text}
                  </Text>
                </Tap>
                {isSel && (
                  <>
                    <View
                      {...handle(i, 'start')}
                      style={[s.handle, { left: -11 }]}
                      hitSlop={8}
                      accessible
                      accessibilityLabel={
                        vi ? 'Kéo để dời lúc chữ bắt đầu' : 'Drag to move the start'
                      }
                    >
                      <View style={[s.handleBar, { backgroundColor: palette.accent }]} />
                    </View>
                    <View
                      {...handle(i, 'end')}
                      style={[s.handle, { right: -11 }]}
                      hitSlop={8}
                      accessible
                      accessibilityLabel={
                        vi ? 'Kéo để dời lúc chữ kết thúc' : 'Drag to move the end'
                      }
                    >
                      <View style={[s.handleBar, { backgroundColor: c.text }]} />
                    </View>
                  </>
                )}
              </View>
            );
          })
        )}
        {lineStart !== null && (
          <View pointerEvents="none" style={[s.lineMark, { left: `${x(lineStart)}%` }]} />
        )}
        {now >= s0 && now <= s1 && (
          <View
            pointerEvents="none"
            style={[s.playhead, { left: `${x(now)}%`, backgroundColor: palette.accent }]}
          />
        )}
        {drag && (
          <View
            pointerEvents="none"
            style={[s.dragTip, { left: `${Math.max(8, Math.min(78, x(drag.t)))}%` }]}
          >
            <Text style={s.dragTipText}>{fmtLrcTime(drag.t)}</Text>
          </View>
        )}
      </View>
    </View>
  );
};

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
  nav: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, marginBottom: 6 },
  navBtn: {
    width: 36,
    height: 36,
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
  navSub: { color: c.text3, fontSize: 11, fontWeight: '600' as const, marginTop: 1 },
  toolScroll: { flexGrow: 0, marginHorizontal: -18, marginBottom: 6 },
  toolRow: { gap: 6, paddingHorizontal: 18, alignItems: 'center' as const },
  tool: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 99,
    backgroundColor: c.field,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  toolText: { fontSize: 12, fontWeight: '700' as const },
  stage: { flex: 1, borderRadius: 14, backgroundColor: c.field },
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
  strip: {
    height: 46,
    marginTop: 8,
    borderRadius: 12,
    backgroundColor: c.field,
    overflow: 'visible' as const,
  },
  stripEmpty: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    top: 15,
    textAlign: 'center' as const,
    color: c.text3,
    fontSize: 11.5,
    fontWeight: '600' as const,
  },
  block: { position: 'absolute' as const, top: 7, bottom: 7 },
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
    top: -7,
    bottom: -7,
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
    top: -24,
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
  wordBox: { marginTop: 8, gap: 6 },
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
    minHeight: 68,
    marginTop: 10,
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
