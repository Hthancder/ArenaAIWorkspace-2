import {origin} from '../services/playback/playerLook';
// Song Row Component with active equalizer bars, Offline/FLAC badges, Like & Menu, iOS swipe actions

import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useRef } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { NowPlayingBars } from './ui/NowPlayingBars';
import { ArtworkImage } from './ArtworkImage';
import { HOLYSIC_COLORS, resolveFontFamily, SWIPE_COLORS } from '../constants/theme';
import { jobFraction, useDownloadJob } from '../services/download/downloadJobs';
import { ProgressRing } from './ui/ProgressRing';
import { useHolySic } from '../context/HolySicContext';
import { cleanHides } from '../constants/preferences';
import { Track } from '../types/music';
import { formatTimeSec } from './HolySicIcons';
import { T as UI, themedSheet } from '../theme/ui';
import { Tap } from './ui/Tap';
import { MenuItem, NativeMenu, nativeMenuAvailable } from './ui/NativeMenu';
import { useTrackMenu } from './menu/useTrackMenu';
import { perfCount } from '../services/perfProbe';
import { useTrackTagColors } from '../services/library/tags';
import { TagDots } from './tags/TagChip';
import { swipedRecently, SwipeAction, SwipeRow } from './ui/SwipeRow';

interface TrackRowProps {
  track: Track;
  queueContext?: Track[];
  sourcePlaylist?:string;
  indexBadge?: number;
  titleLines?: number;
  /** chart movement under the rank: places up (+) / down (−), 0 = same, 'new' = new entry */
  rankMove?: number | 'new';
  compact?: boolean;
  onRemove?: () => void;
  /** what the ⊗ button does, for VoiceOver (default: remove from playlist) */
  removeLabel?: string;
  /** iOS swipe actions: → like · download, ← play next · play last (off in horizontal carousels) */
  swipeable?: boolean;
}

interface RowActions {
  press: () => void;
  like: () => void;
  next: () => void;
  sheet: () => void;
  remove: () => void;
  menu: (id: string) => void;
  haptic: (k: 'light' | 'medium' | 'selection') => void;
}

/**
 * Reads the app state and hands the row only what it shows (plain values) plus one stable
 * actions object. The row body is memoized, so a context change (a toast, the next song, a
 * download finishing…) re-renders just the rows it actually changes — not every row of every
 * list on every tab.
 */
export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  queueContext, sourcePlaylist,
  indexBadge,
  titleLines = 1,
  rankMove,
  compact = false,
  onRemove,
  removeLabel,
  swipeable = true,
}) => {
  const {
    currentTrack,queue,queueIndex,
    isPlaying,
    playTrack,
    togglePlay,
    isLiked,
    toggleLike,
    setActionTrack,
    downloads,
    downloadingIds,
    palette,
    prefs,
    haptic,
    addToQueue,
    isOnline,
  } = useHolySic();
  const trackMenu = useTrackMenu();
  const tagColors = useTrackTagColors(track.id);
  const active = currentTrack?.id === track.id;
  const sameSource = !queueContext || sourcePlaylist===origin(queue[queueIndex])?.playlist;
  const isOffline = Boolean(downloads[track.id]);
  const rowTrack = useMemo(() => {
    const artworkLocalUri = downloads[track.id]?.artworkLocalUri;
    return artworkLocalUri ? { ...track, artworkUrl: artworkLocalUri } : track;
  }, [track, downloads[track.id]?.artworkLocalUri]);
  const unavailable =
    !isOnline &&
    !isOffline &&
    track.source !== 'local' &&
    track.source !== 'synth' &&
    !track.synthPreset;
  const menuItems = useMemo(
    () => (nativeMenuAvailable ? trackMenu.itemsFor(track) : EMPTY_MENU),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trackMenu.itemsFor, track]
  );
  const actions = useRef<RowActions>(null as unknown as RowActions);
  actions.current = {
    press: () => (active && sameSource ? togglePlay() : playTrack(track, queueContext,0,undefined,sourcePlaylist)),
    like: () => toggleLike(track),
    next: () => addToQueue(track, true),
    sheet: () => setActionTrack(track),
    remove: () => onRemove?.(),
    menu: (id) => trackMenu.select(track, id),
    haptic,
  };
  return (
    <TrackRowBody
      track={rowTrack}
      indexBadge={indexBadge}
      titleLines={titleLines}
      rankMove={rankMove}
      compact={compact}
      removable={!!onRemove}
      removeLabel={removeLabel}
      swipeable={swipeable}
      active={active}
      playing={active && isPlaying}
      liked={isLiked(track.id)}
      isOffline={isOffline}
      marks={
        (cleanHides(prefs.cleanHide, 'rowOffline') ? 0 : 1) |
        (cleanHides(prefs.cleanHide, 'rowQuality') ? 0 : 2)
      }
      isDownloading={Boolean(downloadingIds[track.id])}
      tagColors={tagColors}
      unavailable={unavailable}
      accent={palette.accent}
      container={palette.container}
      fontFamily={resolveFontFamily(prefs.fontStyle)}
      vi={prefs.language === 'vi'}
      menuItems={menuItems}
      actions={actions}
    />
  );
};

const EMPTY_MENU: MenuItem[] = [];

const moveText = (m: number | 'new', vi: boolean) =>
  m === 'new' ? (vi ? 'MỚI' : 'NEW') : m > 0 ? `▲${m}` : m < 0 ? `▼${-m}` : '–';
const moveColor = (m: number | 'new') =>
  m === 'new'
    ? UI.gold
    : m > 0
      ? UI.dark
        ? '#34D399'
        : '#059669'
      : m < 0
        ? UI.dark
          ? '#FB7185'
          : '#E11D48'
        : UI.text3;
const moveLabel = (m: number | 'new', vi: boolean) =>
  m === 'new'
    ? vi
      ? 'mới vào bảng'
      : 'new entry'
    : m > 0
      ? vi
        ? `lên ${m} hạng`
        : `up ${m}`
      : m < 0
        ? vi
          ? `xuống ${-m} hạng`
          : `down ${-m}`
        : vi
          ? 'giữ hạng'
          : 'no change';

interface BodyProps {
  track: Track;
  indexBadge?: number;
  titleLines?: number;
  rankMove?: number | 'new';
  compact: boolean;
  removable: boolean;
  removeLabel?: string;
  swipeable: boolean;
  active: boolean;
  playing: boolean;
  liked: boolean;
  isOffline: boolean;
  /** Settings › Clean look: 1 = the ↓ on downloaded songs, 2 = the quality pill */
  marks: number;
  isDownloading: boolean;
  /** this song's tag colours ("#a,#b"), shown as small dots after the title */
  tagColors: string;
  unavailable: boolean;
  accent: string;
  container: string;
  fontFamily: string | undefined;
  vi: boolean;
  menuItems: MenuItem[];
  actions: React.MutableRefObject<RowActions>;
}

const TrackRowBody = React.memo(function TrackRowBody({
  track,
  indexBadge,
  titleLines = 1,
  rankMove,
  compact,
  removable,
  removeLabel,
  swipeable,
  active,
  playing,
  liked,
  isOffline,
  marks,
  isDownloading,
  tagColors,
  unavailable,
  accent,
  container,
  fontFamily,
  vi,
  menuItems,
  actions,
}: BodyProps) {
  perfCount('render:TrackRow');
  const haptic = (k: 'light' | 'medium' | 'selection') => actions.current.haptic(k);

  const onMenu = (id: string) => actions.current.menu(id);

  const { width: winW } = useWindowDimensions();
  // 4" phones: drop the secondary bits (quality pill, duration in grids) so the title gets room
  const narrow = winW < 360;

  const handlePress = () => {
    // a swipe must never also count as a tap on the row (web delivers the click anyway)
    if (swipedRecently()) return;
    actions.current.press();
  };

  // Local Files carry their real codec ("MP3 · 44.1 kHz · Trên máy") — show it, not a guess
  const qb = track.qualityBadge || '';
  const badgeLabel =
    track.source === 'local'
      ? qb.split(' · ')[0] || 'Local'
      : track.id.startsWith('ytv-')
        ? 'MV'
        : qb.includes('FLAC')
          ? 'FLAC'
          : qb.includes('320')
            ? '320k'
            : track.source === 'synth'
              ? 'LAB'
              : 'AAC';
  const lossless = /FLAC|ALAC|WAV|AIFF/.test(track.source === 'local' ? badgeLabel : qb);

  const row = (
    <Pressable
      onPress={handlePress}
      // touch and hold → the song menu, with a haptic tap (like Music's context menu)
      onLongPress={() => {
        // the native context menu takes the hold (and keeps the release from counting as a tap)
        if (nativeMenuAvailable) return;
        if (swipedRecently()) return;
        haptic('medium');
        actions.current.sheet();
      }}
      delayLongPress={380}
      style={({ pressed }) => [
        styles.row,
        compact && styles.rowCompact,
        active && { backgroundColor: container + '55' },
        unavailable && { opacity: 0.38 },
        pressed && { opacity: 0.78 },
      ]}
    >
      {indexBadge !== undefined && rankMove === undefined && (
        <Text style={[styles.indexNum, { color: active ? accent : UI.text3, fontFamily }]}>
          {indexBadge}
        </Text>
      )}
      {indexBadge !== undefined && rankMove !== undefined && (
        <View
          style={styles.rankCol}
          accessible
          accessibilityLabel={`${vi ? 'Hạng' : 'Rank'} ${indexBadge}, ${moveLabel(rankMove, vi)}`}
        >
          <Text style={[styles.rankNum, { color: active ? accent : UI.text2, fontFamily }]}>
            {indexBadge}
          </Text>
          <Text style={[styles.rankMove, { color: moveColor(rankMove) }]}>
            {moveText(rankMove, vi)}
          </Text>
        </View>
      )}

      <View style={styles.artWrap}>
        <ArtworkImage
          source={{ uri: track.artworkUrl }}
          fallbackSeed={track.title}
          style={styles.art}
        />
        {active && (
          <View style={styles.playingOverlay}>
            <NowPlayingBars playing={playing} color={accent} size={16} />
          </View>
        )}
      </View>

      <View style={styles.meta}>
        <View style={styles.titleRow}>
          <Text
            numberOfLines={titleLines}
            style={[
              styles.title,
              {
                color: active ? accent : UI.text,
                fontFamily,
              },
            ]}
          >
            {track.title}
          </Text>
          {track.explicit && (
            <View style={styles.explicitBadge}>
              <Text style={styles.explicitText}>E</Text>
            </View>
          )}
          <TagDots colors={tagColors} />
        </View>

        <View style={styles.subRow}>
          {isOffline && marks & 1 ? (
            <Ionicons
              name="arrow-down-circle"
              size={13}
              color={HOLYSIC_COLORS.flacEmerald}
              style={{ marginRight: 4 }}
            />
          ) : null}
          {isDownloading && <RowDownloadMark id={track.id} />}
          {track.qualityBadge && !compact && marks & 2 ? (
            <View
              style={[
                styles.qualityPill,
                lossless && {
                  borderColor: 'rgba(52, 211, 153, 0.4)',
                  backgroundColor: 'rgba(52, 211, 153, 0.10)',
                },
              ]}
            >
              <Text style={[styles.qualityText, lossless && { color: HOLYSIC_COLORS.flacEmerald }]}>
                {badgeLabel}
              </Text>
            </View>
          ) : null}
          <Text numberOfLines={1} style={[styles.subtitle, { fontFamily }]}>
            {track.artist}
            {track.album ? ` · ${track.album}` : ''}
          </Text>
          {/* compact (shelves, grids): the length rides on the artist line, like Music's grids,
              so the title gets the column the duration used to take */}
          {compact && !track.isLive && !narrow && track.durationSec > 0 && (
            <Text style={[styles.subDuration, { fontFamily }]}>
              {' · '}
              {formatTimeSec(track.durationSec)}
            </Text>
          )}
        </View>
      </View>

      {/* no length known (chart rows until a source is found): no empty column eating the title */}
      {((!compact && track.durationSec > 0) || track.isLive) && (
        <Text
          style={[
            styles.duration,
            { fontFamily },
            track.isLive && { color: '#F87171', fontWeight: '900' },
          ]}
        >
          {track.isLive ? 'LIVE' : track.durationSec > 0 ? formatTimeSec(track.durationSec) : ''}
        </Text>
      )}

      <Tap
        feedback="opacity"
        hitSlop={8}
        onPress={(e) => {
          e.stopPropagation?.();
          actions.current.like();
        }}
        style={styles.iconBtn}
        accessibilityRole="button"
        accessibilityLabel={`${liked ? (vi ? 'Bỏ thích' : 'Unlike') : (vi ? 'Thích' : 'Like')}: ${track.title}`}
      >
        <Ionicons
          name={liked ? 'heart' : 'heart-outline'}
          size={19}
          color={liked ? HOLYSIC_COLORS.roseLike : UI.text3}
        />
      </Tap>

      {removable ? (
        <Tap
          feedback="opacity"
          hitSlop={8}
          onPress={(e) => {
            e.stopPropagation?.();
            actions.current.remove();
          }}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel={
            (removeLabel || (vi ? 'Xoá khỏi playlist' : 'Remove from playlist')) +
            ': ' +
            track.title
          }
        >
          <Ionicons name="close-circle-outline" size={19} color={UI.text3} />
        </Tap>
      ) : nativeMenuAvailable ? (
        <NativeMenu
          items={menuItems}
          onSelect={onMenu}
          title={`${track.title} · ${track.artist}`}
          label={(vi ? 'Tuỳ chọn ' : 'Options for ') + track.title}
          style={styles.iconBtn}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={UI.text2} />
        </NativeMenu>
      ) : (
        <Tap
          feedback="opacity"
          hitSlop={8}
          onPress={(e) => {
            e.stopPropagation?.();
            actions.current.sheet();
          }}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel={(vi ? 'Tuỳ chọn ' : 'Options for ') + track.title}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={UI.text2} />
        </Tap>
      )}
    </Pressable>
  );

  const lifted = nativeMenuAvailable ? (
    <NativeMenu
      trigger="longPress"
      items={menuItems}
      onSelect={onMenu}
      previewRadius={14}
      previewBackground={UI.surface('#14141B')}
    >
      {row}
    </NativeMenu>
  ) : (
    row
  );

  if (!swipeable) return lifted;
  // iOS list actions: → like · download, ← play next · play last (in a playlist: ← delete first)
  const canDownload =
    !isOffline &&
    !isDownloading &&
    !track.isLive &&
    track.source !== 'local' &&
    track.source !== 'synth' &&
    track.source !== 'radio' &&
    !track.synthPreset;
  const leading: SwipeAction[] = [
    {
      key: 'like',
      icon: liked ? 'heart-dislike' : 'heart',
      label: liked ? (vi ? 'Bỏ thích' : 'Unlike') : vi ? 'Thích' : 'Love',
      color: SWIPE_COLORS.pink,
      onPress: () => actions.current.like(),
    },
    ...(canDownload
      ? [
          {
            key: 'download',
            icon: 'arrow-down' as const,
            label: vi ? 'Tải về' : 'Download',
            color: SWIPE_COLORS.green,
            onPress: () => actions.current.menu('download'),
          },
        ]
      : []),
  ];
  const queueActs: SwipeAction[] = [
    {
      key: 'next',
      icon: 'return-down-forward',
      label: vi ? 'Phát tiếp' : 'Play Next',
      color: SWIPE_COLORS.indigo,
      onPress: () => actions.current.next(),
    },
    {
      key: 'last',
      icon: 'list',
      label: vi ? 'Cuối hàng' : 'Play Last',
      color: SWIPE_COLORS.orange,
      onPress: () => actions.current.menu('queue'),
    },
  ];
  const trailing: SwipeAction[] = removable
    ? [
        {
          key: 'remove',
          icon: 'trash',
          label: vi ? 'Xoá' : 'Delete',
          color: SWIPE_COLORS.red,
          destructive: true,
          onPress: () => actions.current.remove(),
        },
        queueActs[0],
      ]
    : queueActs;
  return (
    <SwipeRow leading={leading} trailing={trailing} haptic={haptic} radius={14} inset={2}>
      {lifted}
    </SwipeRow>
  );
});

const styles = themedSheet(() => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 14,
    marginVertical: 2,
  },
  rowCompact: {
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  rankCol: { width: 28, alignItems: 'center', marginRight: 4 },
  rankNum: { fontSize: 14, fontWeight: '800' },
  rankMove: { fontSize: 9.5, fontWeight: '900', marginTop: 1, letterSpacing: 0.2 },
  indexNum: {
    width: 24,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    marginRight: 6,
  },
  artWrap: {
    width: 48,
    height: 48,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#1E1E28',
    marginRight: 12,
  },
  art: {
    width: '100%',
    height: '100%',
  },
  playingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: UI.shade(0, 0, 0, 0.56),
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: {
    flex: 1,
    marginRight: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    flexShrink: 1,
  },
  explicitBadge: {
    marginLeft: 6,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: UI.fg(0.16),
  },
  explicitText: {
    color: '#D8D8E2',
    fontSize: 9,
    fontWeight: '800',
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  subtitle: {
    fontSize: 12.5,
    color: UI.text2,
    flexShrink: 1,
  },
  // inline next to the artist (Apple Music "Lossless" style) so the title keeps its width
  qualityPill: {
    paddingHorizontal: 4,
    paddingVertical: 0.5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: UI.fg(0.12),
    backgroundColor: UI.fg(0.05),
    marginRight: 5,
  },
  qualityText: {
    color: UI.text2,
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  subDuration: {
    fontSize: 12,
    color: UI.text3,
    flexShrink: 0,
    fontVariant: ['tabular-nums'],
  },
  duration: {
    fontSize: 12,
    color: UI.text3,
    marginRight: 6,
    minWidth: 34,
    textAlign: 'right',
  },
  iconBtn: {
    padding: 5,
    marginLeft: 2,
  },
}));

/** "↓ 42%" next to the artist while the song is being saved (only these rows hear progress) */
const RowDownloadMark: React.FC<{ id: string }> = ({ id }) => {
  const job = useDownloadJob(id);
  const f = job ? jobFraction(job) : 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginRight: 5 }}>
      <ProgressRing size={12} stroke={2} fraction={f} color={HOLYSIC_COLORS.iosBlue} />
      <Text style={{ color: HOLYSIC_COLORS.iosBlue, fontSize: 10.5, fontWeight: '800' }}>
        {!job || job.phase === 'finding' ? '…' : `${Math.round(f * 100)}%`}
      </Text>
    </View>
  );
};
