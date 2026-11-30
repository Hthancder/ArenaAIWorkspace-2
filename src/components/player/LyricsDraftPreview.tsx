// The lyrics editor's "see it for real" card: the draft drawn by the lyrics screen's own renderer
// (same parser, same effect, same font, the song's colours) — the line before, the one being
// sung / edited, the one after. What you see here is exactly what the lyrics screen will do.
//
// Playing: follows the music through the whole song. Paused: shows the line being edited.
// The effect can be switched just for the preview (to see how the timing reads in each).

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { resolveFontFamily } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import { usePositionSec } from '../../services/audio/playbackClock';
import { LrcRow } from '../../services/lyrics/lrcEdit';
import { lyricsFromText } from '../../services/lyrics/lyricsService';
import { LyricLine } from '../../types/music';
import { Tap } from '../ui/Tap';
import { effectOf, LYRIC_SIZES, LyricPreviewRow, LYRICS_EFFECTS } from './LyricsView';

const noop = () => {};

export const LyricsDraftPreview: React.FC<{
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
}> = ({ text, rows, cursor, durationSec, offset, isPlaying, onSeek, onHide, compact }) => {
  const { palette, prefs, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  const pos = usePositionSec();
  // an effect just for the preview (null = the one in Settings)
  const [fx, setFx] = useState<string | null>(null);
  const effect = effectOf(fx ?? prefs.lyricsEffect);
  const fxInfo = LYRICS_EFFECTS.find((e) => e.id === effect);

  // the draft through the real parser (untimed lines kept, repeats and offsets applied)
  const lines = useMemo<LyricLine[]>(() => {
    const d = text.trim() ? lyricsFromText(text, durationSec || 0, { keepUntimed: true }) : null;
    return d?.synced ? d.lines : [];
  }, [text, durationSec]);

  // which line is in the middle: the sung one while playing, else the edited one
  const row = rows[cursor];
  const edited = useMemo(() => {
    if (!row) return -1;
    let best = -1;
    let bestD = Infinity;
    lines.forEach((l, i) => {
      if (l.text !== (row.body || '•••') && !(row.body === '' && l.text === '•••')) return;
      const d = row.time === null ? (l.estimated ? 0 : 1) : Math.abs(l.startSec - row.time);
      if (d < bestD) {
        best = i;
        bestD = d;
      }
    });
    return best;
  }, [lines, row]);
  const t = pos - offset;
  let sung = -1;
  if (isPlaying) for (let i = 0; i < lines.length && lines[i].startSec <= t + 0.05; i++) sung = i;
  const mid = isPlaying && sung >= 0 ? sung : edited >= 0 ? edited : Math.max(0, sung);
  const shown = lines.slice(Math.max(0, mid - 1), mid + 2);
  const first = Math.max(0, mid - 1);

  const size = LYRIC_SIZES[prefs.lyricsSize || 'M'] ?? LYRIC_SIZES.M;
  const scale = compact ? 0.66 : 0.76;
  const font = Math.round(size.font * scale);
  const lineH = Math.round(size.line * scale);
  const baseAlign =
    prefs.lyricsPosition === 'CENTER'
      ? 'center'
      : prefs.lyricsPosition === 'RIGHT'
        ? 'right'
        : 'left';
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const g = palette.gradient || ['#1a1a24', '#101018', '#0A0A0E'];

  return (
    <View
      style={{
        flex: compact ? undefined : 1,
        minHeight: compact ? 0 : 96,
        maxHeight: compact ? 128 : undefined,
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
          paddingTop: 7,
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
          style={{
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
            const i = LYRICS_EFFECTS.findIndex((e) => e.id === effect);
            const next = LYRICS_EFFECTS[(i + 1) % LYRICS_EFFECTS.length].id;
            setFx(next === prefs.lyricsEffect ? null : next);
          }}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 8,
            height: 22,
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
          <Text
            style={{ color: fx ? palette.onAccent : '#fff', fontSize: 10.5, fontWeight: '800' }}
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
          accessibilityLabel={vi ? 'Ẩn xem thật' : 'Hide the preview'}
        >
          <Ionicons name="eye-off-outline" size={15} color="rgba(255,255,255,0.7)" />
        </Tap>
      </View>
      {/* the lines, as the lyrics screen draws them */}
      <View
        style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 6, paddingBottom: 6 }}
        pointerEvents="box-none"
      >
        {shown.length ? (
          shown.map((line, k) => {
            const idx = first + k;
            const active = idx === mid;
            return (
              <View
                key={line.id}
                // the lyrics screen's rows are roomy; here they sit closer, the others one line high
                style={[
                  { marginVertical: -8 },
                  !active && { maxHeight: lineH + 26, overflow: 'hidden' },
                ]}
              >
                <LyricPreviewRow
                  line={line}
                  idx={idx}
                  isActive={active}
                  isPast={idx < mid}
                  dist={effect === 'depth' ? Math.abs(idx - mid) : 0}
                  endSec={line.endSec ?? lines[idx + 1]?.startSec}
                  effect={effect}
                  accent={palette.accent}
                  offset={offset}
                  playing={active ? isPlaying : false}
                  baseAlign={baseAlign}
                  fontFamily={fontFamily}
                  font={font}
                  lineH={lineH}
                  onRowLayout={noop}
                  onRowPress={(l) => onSeek(Math.max(0, l.startSec - 0.4))}
                />
              </View>
            );
          })
        ) : (
          <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, textAlign: 'center' }}>
            {vi ? 'Gắn giờ cho vài dòng để xem trước' : 'Time a few lines to preview'}
          </Text>
        )}
      </View>
    </View>
  );
};
