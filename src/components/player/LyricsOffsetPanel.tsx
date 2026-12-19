// The lyrics delay of this song, set any way that is quickest:
//   • steps (±0.1 / ±1 / ±5 s) — hold one to keep going
//   • type the exact value (12.5 · −3 · 1:05) — no limit of a few seconds
//   • "tap when it starts": pick the line about to be sung, tap the moment you hear it — the delay
//     is worked out from that tap (the finger's usual lag taken off)
// Opened from the delay label in the lyrics toolbar; the lyrics stay visible above it, so every
// change can be checked at once.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { audioEngine } from '../../services/audio/audioEngine';
import { PlaybackClock } from '../../services/audio/playbackClock';
import { Tap } from '../ui/Tap';
import { lrcTime } from '../../services/lyrics/lyricWords';
import type { LyricsData } from '../../types/music';
import { fmtOffset, parseOffsetInput } from '../../services/lyrics/offsetFormat';

export { fmtOffset };

const STEPS = [[-5, -1, -0.1], [0.1, 1, 5]] as const;

// Owned by the player, not the portrait/landscape trees it swaps on rotation.
// The source reference also retires a selection when a new lyric file replaces it.
type Selection = {
  source: LyricsData;
  token: number;
  lines: LyricsData['lines'];
  index: number;
  draft: React.RefObject<string | null>;
};

export function useOffsetPanel(source: LyricsData | null, token: number) {
  const [selected, select] = useState<Selection>();
  const draft = useRef<string | null>(null);
  const active = selected?.source === source && selected?.token === token ? selected : undefined;
  useEffect(() => {
    if (selected && !active) select(undefined);
  }, [selected, active]);
  const toggle = (playing: boolean, delay: number) => {
    if (active || !source) return select(undefined);
    // Take exactly one reading when opened. The playhead (including a seek
    // or a loop) never moves the target, even after the first tap.
    const lines = source.lines.filter((l) => l.text.trim() && Number.isFinite(l.startSec));
    const now = (audioEngine.positionNow() ?? PlaybackClock.now(playing)) - delay;
    const next = lines.findIndex((l) => l.startSec >= now - 0.4);
    draft.current = null;
    select({ source, token, lines, draft, index: next >= 0 ? next : Math.max(0, lines.length - 1) });
  };
  const move = (delta: number) =>
    select((s) => {
      if (!s || s.source !== source || s.token !== token) return s;
      const index = s.index + delta;
      return index >= 0 && index < s.lines.length ? { ...s, index } : s;
    });
  return { active, toggle, move, close: () => select(undefined) };
}

export const LyricsOffsetPanel: React.FC<{
  selection: Selection;
  move: (delta: number) => void;
  onClose: () => void;
}> = React.memo(({ selection, move, onClose }) => {
  const {
    lyricsOffsetSec,
    setLyricsOffset: writeOffset,
    isPlaying,
    queuePlaybackToken,
    haptic,
    prefs,
    darkPalette: palette,
  } = useHolySic();
  const [largeType, setLargeType] = useState(false);
  const vi = prefs.language === 'vi';
  const offRef = useRef(lyricsOffsetSec);
  offRef.current = lyricsOffsetSec;
  const { lines, index: target, token } = selection;
  const line = lines[target];
  const lead = typeof prefs.lyricsTapLead === 'number' ? prefs.lyricsTapLead : 0.05;
  // A held step or a touch release must never land on the next recording.
  const mounted = useRef(false);
  const setLyricsOffset = (ms: number) => {
    if (mounted.current && queuePlaybackToken() === token) writeOffset(ms);
  };

  // Measure at touch-down (not release) including the rate and pause state
  // at that instant. Keyboard/assistive activation may have no touch-down.
  const capture = () => (audioEngine.positionNow() ?? PlaybackClock.now(isPlaying)) -
    (isPlaying ? lead * PlaybackClock.rate() : 0);
  const down = useRef<{ at: number; index: number } | null>(null);
  const tapSync = () => {
    const press = down.current;
    down.current = null;
    if (!line || (press && press.index !== target)) return;
    const at = press?.at ?? capture();
    if (!Number.isFinite(at)) return;
    setLyricsOffset(Math.round((at - line.startSec) * 100) * 10);
    haptic('medium');
  };

  // ── steps: hold to keep going ──
  const rep = useRef<{ t?: ReturnType<typeof setTimeout>; i?: ReturnType<typeof setInterval> }>({});
  const stopRep = () => {
    if (rep.current.t) clearTimeout(rep.current.t);
    if (rep.current.i) clearInterval(rep.current.i);
    rep.current = {};
  };
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopRep();
    };
  }, []);
  const step = (d: number) => {
    setLyricsOffset(Math.round((offRef.current + d) * 1000));
    haptic('selection');
  };
  // a tap = one step (on release); held, it keeps going after a moment
  const repeated = useRef(false);
  const startRep = (d: number) => {
    stopRep();
    repeated.current = false;
    rep.current.t = setTimeout(() => {
      repeated.current = true;
      haptic('selection');
      // counted here, not from the last render: steps come faster than renders land
      let ms = Math.round((offRef.current + d) * 1000);
      setLyricsOffset(ms);
      rep.current.i = setInterval(() => {
        ms += Math.round(d * 1000);
        setLyricsOffset(ms);
      }, 110);
    }, 420);
  };

  // ── type it ──
  const [typing, setTyping] = useState(selection.draft.current);
  // Keep the unsubmitted field through a rotation without re-rendering
  // the player on every digit. A new opening gets a blank field.
  useLayoutEffect(() => {
    selection.draft.current = typing;
  }, [typing, selection.draft]);
  const typed = typing !== null ? parseOffsetInput(typing) : null;
  const applyTyped = () => {
    if (typed === null) return;
    setLyricsOffset(typed);
    haptic('light');
    setTyping(null);
  };

  return (
    <View style={styles.card} testID="lyrics-offset-panel">
      <View style={styles.head}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {largeType ? <Ionicons name="timer-outline" size={17} color="#FFF" /> : (
            <>
              <Text style={styles.title} numberOfLines={1}>{vi ? 'Lệch lời' : 'Lyrics delay'}</Text>
              <Text style={styles.sub} numberOfLines={1}>
                {vi ? '+ trễ · − sớm' : '+ later · − earlier'}
              </Text>
            </>
          )}
        </View>
        <Text
          testID="lyrics-offset-value"
          onLayout={(e) => setLargeType(e.nativeEvent.layout.height > 30)}
          accessibilityLabel={(vi ? 'Lệch lời: ' : 'Lyrics delay: ') + fmtOffset(lyricsOffsetSec)}
          style={[styles.value, lyricsOffsetSec !== 0 && { color: palette.accent }]}
        >
          {fmtOffset(lyricsOffsetSec)}
        </Text>
        <Tap
          accessibilityRole="button"
          onPress={onClose}
          style={styles.close}
          accessibilityLabel={vi ? 'Đóng chỉnh lệch' : 'Close the delay'}
        >
          <Ionicons name="close" size={17} color="#FFF" />
        </Tap>
      </View>

      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={styles.body}
        automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" testID="lyrics-offset-scroll">
        {line && (
          <View style={styles.syncRow}>
            <Tap
              accessibilityRole="button"
              disabled={target <= 0}
              onPress={() => move(-1)}
              style={[styles.arrow, target <= 0 && { opacity: 0.3 }]}
              accessibilityLabel={vi ? 'Câu trước' : 'Previous line'}
            >
              <Ionicons name="chevron-back" size={18} color="#FFF" />
            </Tap>
            <Pressable
              testID="lyrics-offset-anchor"
              onPressIn={() => { down.current = { at: capture(), index: target }; }}
              onPressOut={() => {
                // Native Pressability can call onPressOut *before* onPress.
                const pending = down.current;
                requestAnimationFrame(() => {
                  if (down.current === pending) down.current = null;
                });
              }}
              onPress={tapSync}
              {...(Platform.OS === 'web' ? {delayPressIn: 0, onKeyDown: (e: React.KeyboardEvent) => {
                if (e.ctrlKey || e.metaKey || e.altKey) return;
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.preventDefault();
                e.stopPropagation();
                move(e.key === 'ArrowLeft' ? -1 : 1);
              }} : {})}
              style={({ pressed }) => [
                styles.syncBtn,
                { borderColor: palette.accent + '88' },
                pressed && { backgroundColor: palette.accent + '44' },
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                vi
                  ? `Chạm đúng lúc câu “${line.text}” bắt đầu. Đang giữ câu ${target + 1} trên ${lines.length}, ${lrcTime(line.startSec)}`
                  : `Tap the moment “${line.text}” starts. Locked to line ${target + 1} of ${lines.length}, ${lrcTime(line.startSec)}`
              }
            >
              <View style={styles.anchor}>
                <Ionicons name="lock-closed" size={11} color={palette.accent} />
                <Text style={[styles.index, { color: palette.accent }]}>
                  {target + 1} / {lines.length}{largeType ? '\n' : ' · '}{lrcTime(line.startSec).replace(/\.00$/, '')}
                </Text>
              </View>
              <Text style={styles.syncLine} numberOfLines={2}>{line.text}</Text>
              <Text style={styles.syncLabel}>
                {vi ? 'Chạm khi câu này bắt đầu' : 'Tap as this line starts'}
              </Text>
            </Pressable>
            <Tap
              accessibilityRole="button"
              disabled={target >= lines.length - 1}
              onPress={() => move(1)}
              style={[styles.arrow, target >= lines.length - 1 && { opacity: 0.3 }]}
              accessibilityLabel={vi ? 'Câu sau' : 'Next line'}
            >
              <Ionicons name="chevron-forward" size={18} color="#FFF" />
            </Tap>
          </View>
        )}

        {/* Keep each direction together when space/large text requires two rows. */}
        <View style={styles.steps}>
          <View style={styles.stepGroups}>
            {STEPS.map((group) => (
              <View style={styles.direction} key={group[0]}>
                {group.map((d) => (
                  <Pressable
                    key={d}
                    onPressIn={() => startRep(d)}
                    onPressOut={stopRep}
                    onPress={() => {
                      if (!repeated.current) step(d);
                    }}
                    style={({ pressed }) => [
                      styles.step,
                      pressed && { backgroundColor: palette.accent + '55' },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={
                      vi
                        ? `${d < 0 ? 'Sớm' : 'Trễ'} hơn ${Math.abs(d)} giây`
                        : `${Math.abs(d)} s ${d < 0 ? 'earlier' : 'later'}`
                    }
                  >
                    <Text style={styles.stepText} numberOfLines={1}>
                      {d < 0 ? '−' : '+'}
                      {Math.abs(d)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
          <Tap
            accessibilityRole="button"
            onPress={() => {
              setLyricsOffset(0);
              haptic('selection');
            }}
            disabled={lyricsOffsetSec === 0}
            style={[styles.step, styles.zero, lyricsOffsetSec === 0 && { opacity: 0.35 }]}
            accessibilityLabel={vi ? 'Về 0' : 'Reset to 0'}
          >
            <Ionicons name="refresh" size={14} color="#FFF" />
          </Tap>
        </View>

        {/* type it */}
        <View style={styles.typeRow}>
          <TextInput
            value={typing ?? ''}
            onChangeText={setTyping}
            onFocus={() => setTyping((t) => t ?? '')}
            onSubmitEditing={applyTyped}
            placeholder={largeType ? (vi ? 'Số giây' : 'Seconds') : '12.5 · −3 · 1:05'}
            placeholderTextColor="rgba(255,255,255,0.57)"
            keyboardType="numbers-and-punctuation"
            returnKeyType="done"
            style={[styles.input, typing && typed === null && { borderColor: '#F87171' }]}
            accessibilityLabel={vi ? 'Nhập số giây lệch' : 'Type the delay in seconds'}
          />
          <Tap
            accessibilityRole="button"
            onPress={applyTyped}
            disabled={typed === null}
            style={[
              styles.pill,
              { backgroundColor: palette.accent },
              typed === null && { opacity: 0.35 },
            ]}
            accessibilityLabel={vi ? 'Áp dụng' : 'Apply'}
          >
            <Text style={[styles.pillText, { color: palette.onAccent }]}>{vi ? 'Đặt' : 'Set'}</Text>
          </Tap>
        </View>
      </ScrollView>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    width: '98%',
    maxWidth: 480,
    alignSelf: 'center',
    maxHeight: '98%',
    bottom: 2,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
    borderRadius: 20,
    backgroundColor: '#121319',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  body: { gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.68)', fontSize: 11.5, marginTop: 1 },
  value: { color: '#FFF', fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  steps: { flexDirection: 'row', gap: 4 },
  stepGroups: { flex: 1, flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  direction: { flexGrow: 1, flexDirection: 'row', gap: 4 },
  zero: { flexGrow: 0, width: 34, backgroundColor: 'rgba(255,255,255,0.07)' },
  step: {
    flexGrow: 1,
    minWidth: 31,
    paddingHorizontal: 2,
    minHeight: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  stepText: { color: '#FFF', fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  syncRow: { flexDirection: 'row', alignItems: 'stretch', gap: 4 },
  arrow: {
    width: 42,
    minHeight: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  syncBtn: {
    flex: 1,
    minWidth: 0,
    minHeight: 66,
    alignItems: 'center',
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 4,
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  anchor: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  index: { fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'], flexShrink: 1, textAlign: 'center' },
  syncLabel: { color: '#ffffffc9', fontSize: 11.5, fontWeight: '600', textAlign: 'center' },
  syncLine: { color: '#FFF', fontSize: 15, fontWeight: '700', marginVertical: 2, textAlign: 'center' },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  input: {
    flex: 1,
    minWidth: 0,
    width: 0, // web: a text field has a natural width; let the row decide
    minHeight: 36,
    borderRadius: 10,
    paddingHorizontal: 8,
    color: '#FFF',
    fontSize: 14,
    fontWeight: '600',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  pill: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pillText: { color: '#FFF', fontSize: 13.5, fontWeight: '800' },
});
