// The lyrics delay of this song, set any way that is quickest:
//   • steps (±0.1 / ±1 / ±5 s) — hold one to keep going
//   • type the exact value (12.5 · −3 · 1:05) — no limit of a few seconds
//   • "tap when it starts": pick the line about to be sung, tap the moment you hear it — the delay
//     is worked out from that tap (the finger's usual lag taken off)
// Opened from the delay label in the lyrics toolbar; the lyrics stay visible above it, so every
// change can be checked at once.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { audioEngine } from '../../services/audio/audioEngine';
import { PlaybackClock } from '../../services/audio/playbackClock';
import { Tap } from '../ui/Tap';
import { fmtOffset, parseOffsetInput } from '../../services/lyrics/offsetFormat';

export { fmtOffset };

const STEPS = [-5, -1, -0.1, 0, 0.1, 1, 5] as const; // 0 = back to zero

export const LyricsOffsetPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    lyrics,
    lyricsOffsetSec,
    setLyricsOffset,
    isPlaying,
    haptic,
    prefs,
    darkPalette: palette,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const offRef = useRef(lyricsOffsetSec);
  offRef.current = lyricsOffsetSec;
  const lines = (lyrics?.lines ?? []).filter((l) => l.text.trim());
  const lead = typeof prefs.lyricsTapLead === 'number' ? prefs.lyricsTapLead : 0.05;
  const songNow = () => audioEngine.positionNow() ?? PlaybackClock.now(isPlaying);

  // ── the line to tap on: the one about to be sung (as the lyrics are timed now) ──
  //  followed while the song plays; the arrows pick another one (when the lyrics are far off,
  //  "about to be sung" by the old delay may not be the line you are hearing)
  const autoLine = () => {
    const lyr = songNow() - offRef.current;
    const k = lines.findIndex((l) => l.startSec >= lyr - 0.4);
    return k >= 0 ? k : Math.max(0, lines.length - 1);
  };
  const [pick, setPick] = useState<number | null>(null);
  const [auto, setAuto] = useState(autoLine);
  useEffect(() => {
    if (!isPlaying || pick !== null) return;
    const id = setInterval(() => setAuto(autoLine()), 300);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, pick, lines.length]);
  const target = Math.min(pick ?? auto, lines.length - 1);
  const line = lines[target];

  // the moment the finger landed is read on touch-down and applied on release
  const downAt = useRef<number | null>(null);
  const tapSync = () => {
    if (!line) return;
    // the moment the finger landed (less its usual lag) is when this line starts in the song
    const landed = downAt.current ?? songNow();
    downAt.current = null;
    const at = landed - (isPlaying ? lead * PlaybackClock.rate() : 0);
    setLyricsOffset(Math.round((at - line.startSec) * 100) * 10);
    haptic('medium');
    setPick(null);
  };

  // ── steps: hold to keep going ──
  const rep = useRef<{ t?: ReturnType<typeof setTimeout>; i?: ReturnType<typeof setInterval> }>({});
  const stopRep = () => {
    if (rep.current.t) clearTimeout(rep.current.t);
    if (rep.current.i) clearInterval(rep.current.i);
    rep.current = {};
  };
  useEffect(() => stopRep, []);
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
  const [typing, setTyping] = useState<string | null>(null);
  const typed = typing !== null ? parseOffsetInput(typing) : null;
  const applyTyped = () => {
    if (typed === null) return;
    setLyricsOffset(typed);
    haptic('light');
    setTyping(null);
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{vi ? 'Lệch lời bài này' : 'Lyrics delay'}</Text>
          <Text style={styles.sub} numberOfLines={1}>
            {vi ? '+ hiện trễ hơn · − sớm hơn' : '+ later · − earlier'}
          </Text>
        </View>
        <Text style={[styles.value, lyricsOffsetSec !== 0 && { color: palette.accent }]}>
          {fmtOffset(lyricsOffsetSec)}
        </Text>
        <Tap
          hitSlop={8}
          onPress={onClose}
          style={styles.close}
          accessibilityLabel={vi ? 'Đóng chỉnh lệch' : 'Close the delay'}
        >
          <Ionicons name="close" size={17} color="#FFF" />
        </Tap>
      </View>

      {/* steps */}
      <View style={styles.steps}>
        {STEPS.map((d) =>
          d === 0 ? (
            <Tap
              key="zero"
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
          ) : (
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
          )
        )}
      </View>

      {/* tap when the line starts */}
      {line && (
        <View style={styles.syncRow}>
          <Tap
            hitSlop={6}
            disabled={target <= 0}
            onPress={() => setPick(Math.max(0, target - 1))}
            style={[styles.arrow, target <= 0 && { opacity: 0.3 }]}
            accessibilityLabel={vi ? 'Câu trước' : 'Previous line'}
          >
            <Ionicons name="chevron-back" size={16} color="#FFF" />
          </Tap>
          <Pressable
            onPressIn={() => (downAt.current = songNow())}
            onPress={tapSync}
            style={({ pressed }) => [
              styles.syncBtn,
              { borderColor: palette.accent + '88' },
              pressed && { backgroundColor: palette.accent + '44' },
            ]}
            accessibilityRole="button"
            accessibilityLabel={
              vi
                ? `Chạm đúng lúc câu “${line.text}” bắt đầu`
                : `Tap the moment “${line.text}” starts`
            }
          >
            <Text style={[styles.syncLabel, { color: palette.accent }]} numberOfLines={1}>
              {vi ? 'Chạm khi câu này bắt đầu' : 'Tap as this line starts'}
            </Text>
            <Text style={styles.syncLine} numberOfLines={1}>
              {line.text}
            </Text>
          </Pressable>
          <Tap
            hitSlop={6}
            disabled={target >= lines.length - 1}
            onPress={() => setPick(Math.min(lines.length - 1, target + 1))}
            style={[styles.arrow, target >= lines.length - 1 && { opacity: 0.3 }]}
            accessibilityLabel={vi ? 'Câu sau' : 'Next line'}
          >
            <Ionicons name="chevron-forward" size={16} color="#FFF" />
          </Tap>
        </View>
      )}

      {/* type it */}
      <View style={styles.typeRow}>
        <TextInput
          value={typing ?? ''}
          onChangeText={setTyping}
          onFocus={() => setTyping((t) => t ?? '')}
          onSubmitEditing={applyTyped}
          placeholder={vi ? 'Nhập: 12.5 · −3 · 1:05' : 'Type: 12.5 · −3 · 1:05'}
          placeholderTextColor="rgba(255,255,255,0.35)"
          keyboardType="numbers-and-punctuation"
          returnKeyType="done"
          style={[styles.input, typing && typed === null && { borderColor: '#F87171' }]}
          accessibilityLabel={vi ? 'Nhập số giây lệch' : 'Type the delay in seconds'}
        />
        <Tap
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
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    padding: 12,
    gap: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(14,14,20,0.95)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.5)', fontSize: 11.5, marginTop: 1 },
  value: { color: '#FFF', fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  close: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  steps: { flexDirection: 'row', gap: 5 },
  zero: { flex: 0.8, backgroundColor: 'rgba(255,255,255,0.05)' },
  step: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  stepText: { color: '#FFF', fontSize: 13.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  arrow: {
    width: 30,
    height: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  syncBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  syncLabel: { fontSize: 11, fontWeight: '700' },
  syncLine: { color: '#FFF', fontSize: 15, fontWeight: '700', marginTop: 2 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  input: {
    flex: 1,
    minWidth: 0,
    width: 0, // web: a text field has a natural width; let the row decide
    height: 36,
    borderRadius: 10,
    paddingHorizontal: 12,
    color: '#FFF',
    fontSize: 14,
    fontWeight: '600',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  pill: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pillText: { color: '#FFF', fontSize: 13.5, fontWeight: '800' },
});
