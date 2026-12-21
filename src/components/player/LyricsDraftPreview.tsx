// The lyrics editor's "see it for real" card: the draft drawn by the lyrics screen's own renderer
// (same parser, same effect, same font, the song's colours) — the line before, the one being
// sung / edited, the one after. What you see here is exactly what the lyrics screen will do.
//
// Playing: follows the music through the whole song. Paused: shows the line being edited.
// The effect can be switched just for the preview (to see how the timing reads in each).

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { lyricType, phraseMotionDuration, vocalLayout } from '../../services/lyrics/lyricStyle';
import { useLyricFont } from './lyricFonts';
import { QuietLyrics, useSingingVoices } from './LyricMotion';
import { useHolySic } from '../../context/HolySicContext';
import { LrcRow } from '../../services/lyrics/lrcEdit';
import { fileOffsetSec } from '../../services/lyrics/lyricWords';
import { lyricsFromText } from '../../services/lyrics/lyricsService';
import { LyricLine } from '../../types/music';
import { Tap } from '../ui/Tap';
import { effectOf, LyricPreviewRow, LYRICS_EFFECTS } from './LyricsView';
import {useSettledLyricText} from './useSettledLyricText';
import {PlaybackClock} from '../../services/audio/playbackClock';
import {useAppActive} from '../../services/appActivity';
import { useStableTimeEdge } from './useLyricNow';

const noop = () => {};

/** what a line looks like on screen — the same signature keeps the same object (no redraw) */
const sigOf = (l: LyricLine) =>
  [
    l.id,
    l.startSec,
    l.endSec ?? '',
    l.text,
    l.agent ?? '',
    l.isBackground ? 1 : 0,
    l.estimated ? 1 : 0,
    l.words
      ? l.words.map((w) => `${w.text}@${w.startSec}-${w.endSec}${w.joined ? '+' : ''}`).join(' ')
      : '',
  ].join('|');

export const LyricsDraftPreview = React.memo<{
  text: string;
  rows: LrcRow[];
  /** the line being edited */
  cursor: number;
  durationSec: number;
  offset: number;
  isPlaying: boolean;
  /** jump to a lyrics time */
  onSeek: (t: number) => void;
  onHide: () => void;
  /** shorter card (the lines list) */
  compact?: boolean;
}>(function LyricsDraftPreview({
  text: liveText,
  rows,
  cursor,
  durationSec,
  offset,
  isPlaying,
  onSeek,
  onHide,
  compact,
}) {
  const { palette, prefs, haptic, currentTrack, ambient } = useHolySic();
  const vi = prefs.language === 'vi';
  // the whole song through the parser takes a moment: it follows the settled text, after the
  // screen has answered the finger (a fast run of taps never waits for it)
  const text = useSettledLyricText(liveText);
  // an effect just for the preview (null = the one in Settings)
  const [fx, setFx] = useState<string | null>(null);
  const effect = effectOf(fx ?? prefs.lyricsEffect);
  const fxInfo = LYRICS_EFFECTS.find((e) => e.id === effect);

  // the draft through the real parser (untimed lines kept, repeats and offsets applied)
  // lines that didn't change keep their objects, so only the edited line redraws
  const prevLines = useRef<Map<string, LyricLine>>(new Map());
  const lines = useMemo<LyricLine[]>(() => {
    const d = text.trim() ? lyricsFromText(text, durationSec || 0, { keepUntimed: true }) : null;
    const fresh = d?.synced ? d.lines : [];
    const keep = new Map<string, LyricLine>();
    const out = fresh.map((l) => {
      const sig = sigOf(l);
      const old = prevLines.current.get(sig);
      keep.set(sig, old ?? l);
      return old ?? l;
    });
    prevLines.current = keep;
    return out;
  }, [text, durationSec]);

  // which line is in the middle: the sung one while playing, else the edited one
  const row = rows[cursor];
  const edited = useMemo(() => {
    if (!row) return -1;
    const shift = fileOffsetSec(text);
    let best = -1;
    let bestD = Infinity;
    lines.forEach((l, i) => {
      if (l.text !== (row.body || '•••') && !(row.body === '' && l.text === '•••')) return;
      const d = row.time === null ? (l.estimated ? 0 : 1) : Math.abs(l.startSec - Math.max(0, row.time - shift));
      if (d < bestD) {
        best = i;
        bestD = d;
      }
    });
    return best;
  }, [lines, row, text]);
  // the sung line changes only when the music reaches another line's start
  const starts = useMemo(() => lines.map((l) => l.startSec - 0.05), [lines]);
  const edge = useStableTimeEdge(starts, offset, isPlaying);
  let lo=0,hi=isPlaying?starts.length:0;
  while(lo<hi){const m=(lo+hi)>>>1;if(starts[m]<=edge)lo=m+1;else hi=m;}
  const sung=lo-1;
  const mid = isPlaying && sung >= 0 ? sung : edited >= 0 ? edited : Math.max(0, sung);
  const shown = lines.slice(Math.max(0, mid - 1), mid + 2);
  const first = Math.max(0, mid - 1);

  const rowPress = useCallback((l: LyricLine) => onSeek(Math.max(0, l.startSec - 0.4)), [onSeek]);

  // the card fills the room its parent gives it; a short card draws the lines a bit smaller
  const [boxH, setBoxH] = useState(0);
  const voices = useMemo(() => vocalLayout(lines), [lines]);
  const appActive=useAppActive();
  const quiet=ambient.lowPower || ambient.reduceMotion || prefs.motionFx==='off';
  const cue=voices.cues[mid]??-1;
  const cueStart=voices.cueStarts[cue];
  const transitionMs=phraseMotionDuration(cueStart,voices.cueStarts[cue+1],PlaybackClock.rate());
  const singing = useSingingVoices(voices, mid, offset, isPlaying, appActive&&isPlaying);
  const type = lyricType(prefs, currentTrack?.id);
  const size = {font:type.size, line:type.size*1.4};
  const scale = compact || (boxH > 0 && boxH < 110) ? 0.62 : boxH > 200 ? 0.82 : 0.74;
  const font = Math.round(size.font * scale);
  const lineH = Math.round(size.line * scale);
  const baseAlign =
    prefs.lyricsPosition === 'CENTER'
      ? 'center'
      : prefs.lyricsPosition === 'RIGHT'
        ? 'right'
        : 'left';
  const {fontFamily} = useLyricFont(type.family, prefs.fontStyle);
  const g = palette.gradient || ['#1a1a24', '#101018', '#0A0A0E'];

  return (
    <QuietLyrics.Provider value={quiet}>
    <View
      onLayout={(e) => setBoxH(Math.round(e.nativeEvent.layout.height))}
      style={{
        flex: 1,
        borderRadius: 16,
        overflow: 'hidden',
        backgroundColor: '#0A0A0E',
      }}
    >
      <LinearGradient
        colors={[g[0], g[1], '#0A0A0E']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: 0.9 }}
      />
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.28)',
        }}
      />
      {/* header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 10,
          paddingTop: 6,
          minHeight: 26,
          zIndex: 2,
        }}
      >
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: isPlaying ? '#F87171' : 'rgba(255,255,255,0.45)',
          }}
        />
        <Text
          numberOfLines={1}
          style={{
            flexShrink: 1,
            color: 'rgba(255,255,255,0.75)',
            fontSize: 10,
            fontWeight: '800',
            letterSpacing: 0.6,
          }}
        >
          {vi ? 'XEM THẬT' : 'LIVE PREVIEW'}
        </Text>
        <View style={{ flex: 1 }} />
        <Tap
          feedback="opacity"
          hitSlop={6}
          onPress={() => {
            haptic('selection');
            const choices = LYRICS_EFFECTS.filter(e => !prefs.hiddenLyricEffects.includes(e.id));
            const i = choices.findIndex(e => e.id === effect);
            const next = choices[(i + 1) % choices.length]?.id ?? prefs.lyricsEffect;
            setFx(next === prefs.lyricsEffect ? null : next);
          }}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 8,
            minHeight: 22,
            flexShrink: 1,
            borderRadius: 99,
            backgroundColor: fx ? palette.accent : 'rgba(255,255,255,0.14)',
          }}
          accessibilityLabel={
            vi
              ? `Hiệu ứng xem thử: ${fxInfo?.vi || effect}. Chạm để đổi`
              : `Preview effect: ${fxInfo?.en || effect}. Tap to change`
          }
        >
          <Ionicons name="color-wand" size={11} color={fx ? palette.onAccent : '#fff'} />
          <Text numberOfLines={1}
            style={{ flexShrink:1, color: fx ? palette.onAccent : '#fff', fontSize: 10.5, fontWeight: '800' }}
          >
            {(vi ? fxInfo?.vi : fxInfo?.en) || effect}
          </Text>
        </Tap>
        <Tap
          feedback="opacity"
          hitSlop={8}
          onPress={() => {
            haptic('selection');
            onHide();
          }}
          style={{ padding: 2 }}
          accessibilityRole="button"
          accessibilityLabel={vi ? 'Ẩn xem thật' : 'Hide the preview'}
        >
          <Ionicons name="eye-off-outline" size={15} color="rgba(255,255,255,0.7)" />
        </Tap>
      </View>
      {/* the lines, as the lyrics screen draws them (clipped to their own box: never over the
          header) */}
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          paddingHorizontal: 6,
          overflow: 'hidden',
        }}
        pointerEvents="box-none"
      >
        {shown.length ? (
          shown.map((line, k) => {
            const idx = first + k;
            const active = singing.includes(idx);
            const distance=voices.cues[idx]-cue;
            return (
              <View
                key={line.id}
                // the lyrics screen's rows are roomy; here they sit closer, the others one line high
                style={[
                  { marginVertical: active ? -6 : -8 },
                  // the others show their first line only (a long line wrapping onto a second
                  // would slip under the sung one)
                  !active && { maxHeight: lineH + 18, overflow: 'hidden' },
                ]}
              >
                <LyricPreviewRow
                  line={line}
                  idx={idx}
                  isActive={active}
                  isPast={idx < mid}
                  endSec={voices.ends[idx]}
                  voiceSide={voices.sides[idx]}
                  distance={distance}
                  transition={isPlaying && sung>=0 && appActive && !quiet &&
                    voices.cueLead[voices.cues[idx]]===idx && (distance>=0 || (!active && distance===-1)) ?
                    prefs.lyricTransition : 'none'}
                  cueStart={cueStart===undefined?undefined:cueStart+offset}
                  transitionMs={transitionMs}
                  effect={effect}
                  accent={palette.accent}
                  offset={offset}
                  playing={active ? isPlaying : false}
                  baseAlign={baseAlign}
                  fontFamily={fontFamily}
                  font={font}
                  lineH={lineH}
                  onRowLayout={noop}
                  onRowPress={rowPress}
                />
              </View>
            );
          })
        ) : (
          <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, textAlign: 'center' }}>
            {vi ? 'Gắn giờ cho vài dòng để xem trước' : 'Time a few lines to preview'}
          </Text>
        )}
        {/* the lines before / after fade out at the edges instead of being cut */}
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(8,8,12,0.9)', 'rgba(8,8,12,0)']}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 16 }}
        />
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(8,8,12,0)', 'rgba(8,8,12,0.9)']}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 16 }}
        />
      </View>
    </View>
    </QuietLyrics.Provider>
  );
});
