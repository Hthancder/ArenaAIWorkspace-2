// Library › Tất cả — everything in one page, in sections (playlists, liked, downloads, on this
// iPhone, tags, recently played), each with a few items and "Xem tất cả".
//
// With a search query (the bar above the tabs) it becomes one search over the whole library,
// accent-insensitive ("son tung" finds "Sơn Tùng"): playlists and tags by name, songs by title /
// artist / album, grouped by where they live. A song shows once, in the first group that has it.

import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { HOLYSIC_COLORS, resolveFontFamily } from '../../constants/theme';
import { foldText, LocalLibrary, playlistCoverOf } from '../../services/local/localLibrary';
import { TagStore, useTags } from '../../services/library/tags';
import { T as UI, themedSheet } from '../../theme/ui';
import { Playlist, Track } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { TrackRow } from '../TrackRow';
import { useLocalLibrary } from '../local/LocalLibraryScreen';
import { EmptyState } from '../ui/EmptyState';
import { Tap } from '../ui/Tap';

export type LibSection = 'playlists' | 'liked' | 'offline' | 'tags' | 'history';

const PREVIEW = 4;
const RESULT_STEP = 8;

const matches = (words: string[], ...fields: (string | undefined)[]) => {
  const hay = foldText(fields.filter(Boolean).join(' '));
  return words.every((w) => hay.includes(w));
};

export const LibraryAll: React.FC<{
  query: string;
  /** the section the user was on (its results come first) */
  first?: LibSection | 'all';
  onSection: (s: LibSection) => void;
  onCreate: () => void;
}> = ({ query, first = 'all', onSection, onCreate }) => {
  const {
    prefs,
    palette,
    likedTracks,
    playlists,
    downloads,
    history,
    openCollection,
    setActiveTab,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const local = useLocalLibrary();
  useTags();
  const tags = TagStore.list();
  const tagCounts = TagStore.counts();
  const offline = useMemo(
    () => Object.values(downloads).sort((a, b) => b.downloadedAt - a.downloadedAt),
    [downloads]
  );
  const recent = useMemo(() => {
    const seen = new Set<string>();
    return history
      .filter((h) => !seen.has(h.track.id) && !!seen.add(h.track.id))
      .map((h) => h.track);
  }, [history]);
  const words = foldText(query).split(/\s+/).filter(Boolean);
  const searching = words.length > 0;

  // ── search over everything ──
  const results = useMemo(() => {
    if (!searching) return null;
    const taken = new Set<string>();
    const pick = (list: Track[]) =>
      list.filter((t) => {
        if (taken.has(t.id) || !matches(words, t.title, t.artist, t.album)) return false;
        taken.add(t.id);
        return true;
      });
    const groups: { id: string; title: string; icon: string; tint: string; tracks: Track[] }[] = [];
    const order: [LibSection | 'local' | 'inPl', () => void][] = [
      [
        'liked',
        () =>
          groups.push({
            id: 'liked',
            title: vi ? 'Đã thích' : 'Liked',
            icon: 'heart',
            tint: HOLYSIC_COLORS.roseLike,
            tracks: pick(likedTracks),
          }),
      ],
      [
        'offline',
        () =>
          groups.push({
            id: 'offline',
            title: vi ? 'Đã tải' : 'Downloads',
            icon: 'arrow-down-circle',
            tint: HOLYSIC_COLORS.flacEmerald,
            tracks: pick(offline.map((d) => d.track)),
          }),
      ],
      [
        'local',
        () =>
          groups.push({
            id: 'local',
            title: vi ? 'Trên máy' : 'On this iPhone',
            icon: 'phone-portrait',
            tint: '#F472B6',
            tracks: pick(local.files.map((f) => f.track)),
          }),
      ],
      [
        'inPl',
        () =>
          groups.push({
            id: 'inPl',
            title: vi ? 'Trong playlist' : 'In playlists',
            icon: 'albums',
            tint: '#A78BFA',
            tracks: pick(playlists.flatMap((p) => p.tracks)),
          }),
      ],
      [
        'history',
        () =>
          groups.push({
            id: 'history',
            title: vi ? 'Đã nghe' : 'Played',
            icon: 'time',
            tint: '#60A5FA',
            tracks: pick(recent),
          }),
      ],
    ];
    // the section you were on leads
    const lead = order.findIndex(([k]) => k === first);
    if (lead > 0) order.unshift(...order.splice(lead, 1));
    order.forEach(([, run]) => run());
    return {
      playlists: playlists.filter((p) => matches(words, p.name, p.description, p.creator)),
      tags: tags.filter((t) => matches(words, t.name)),
      groups: groups.filter((g) => g.tracks.length > 0),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, likedTracks, offline, local.files, playlists, recent, tags.length, first, vi]);

  const [more, setMore] = useState<Record<string, number>>({});

  const head = (
    title: string,
    count: number | null,
    icon: string,
    tint: string,
    onAll?: () => void,
    allLabel?: string
  ) => (
    <View style={styles.head}>
      <View style={[styles.headIcon, { backgroundColor: tint + '22' }]}>
        <Ionicons name={icon as any} size={14} color={tint} />
      </View>
      <Text style={[styles.headTitle, { fontFamily }]} numberOfLines={1}>
        {title}
        {count !== null ? <Text style={styles.headCount}>{`  ${count}`}</Text> : null}
      </Text>
      {onAll ? (
        <Tap feedback="opacity" hitSlop={8} onPress={onAll} style={styles.headAll}>
          <Text style={[styles.headAllText, { color: palette.accent }]}>
            {allLabel || (vi ? 'Xem tất cả' : 'See all')}
          </Text>
          <Ionicons name="chevron-forward" size={13} color={palette.accent} />
        </Tap>
      ) : null}
    </View>
  );

  const plCard = (p: Playlist) => (
    <Tap
      key={p.id}
      onPress={() => openCollection({ kind: 'playlist', playlistId: p.id })}
      style={styles.plCard}
      accessibilityLabel={`${p.name}, ${p.tracks.length} ${vi ? 'bài' : 'songs'}`}
    >
      <ArtworkImage
        source={{ uri: playlistCoverOf(p) }}
        fallbackSeed={p.name}
        style={styles.plArt}
      />
      <Text numberOfLines={1} style={[styles.plName, { fontFamily }]}>
        {p.name}
      </Text>
      <Text numberOfLines={1} style={[styles.plSub, p.chartSource && { color: UI.gold }]}>
        {p.chartSource
          ? vi
            ? '⟳ Tự cập nhật'
            : '⟳ Auto-updating'
          : `${p.tracks.length} ${vi ? 'bài' : 'songs'}`}
      </Text>
    </Tap>
  );

  const tagChips = (list: typeof tags) => (
    <View style={styles.tagWrap}>
      {list.map((t) => {
        const n = tagCounts[t.id] || { songs: 0, playlists: 0 };
        return (
          <Tap
            key={t.id}
            onPress={() => openCollection({ kind: 'tag', tagId: t.id })}
            style={[
              styles.tagChip,
              { borderColor: t.color + '66', backgroundColor: t.color + '1A' },
            ]}
          >
            <View style={[styles.tagDot, { backgroundColor: t.color }]} />
            <Text style={styles.tagText} numberOfLines={1}>
              {t.name}
            </Text>
            <Text style={styles.tagCount}>{n.songs + n.playlists}</Text>
          </Tap>
        );
      })}
    </View>
  );

  // ───────── search results ─────────
  if (results) {
    const nothing = !results.playlists.length && !results.tags.length && !results.groups.length;
    if (nothing)
      return (
        <EmptyState
          icon="search-outline"
          accent={palette.accent}
          title={
            vi
              ? `Không có “${query.trim()}” trong thư viện`
              : `No “${query.trim()}” in your library`
          }
          message={
            vi
              ? 'Thử tên khác, tên ca sĩ, album — hoặc tìm trên mạng.'
              : 'Try another title, artist or album — or search online.'
          }
          actionLabel={vi ? 'Tìm trên mạng' : 'Search online'}
          actionIcon="globe-outline"
          onAction={() => setActiveTab('search')}
        />
      );
    const total = results.groups.reduce((n, g) => n + g.tracks.length, 0);
    return (
      <View>
        <Text style={styles.summary}>
          {vi
            ? `${total} bài · ${results.playlists.length} playlist · ${results.tags.length} thẻ`
            : `${total} songs · ${results.playlists.length} playlists · ${results.tags.length} tags`}
        </Text>
        {results.playlists.length > 0 && (
          <>
            {head(vi ? 'Playlist' : 'Playlists', results.playlists.length, 'albums', '#A78BFA')}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.hRow}
            >
              {results.playlists.map(plCard)}
            </ScrollView>
          </>
        )}
        {results.tags.length > 0 && (
          <>
            {head(vi ? 'Thẻ' : 'Tags', results.tags.length, 'pricetags', '#FBBF24')}
            {tagChips(results.tags)}
          </>
        )}
        {results.groups.map((g) => {
          const shown = more[g.id] || RESULT_STEP;
          return (
            <View key={g.id}>
              {head(g.title, g.tracks.length, g.icon, g.tint)}
              {g.tracks.slice(0, shown).map((t) => (
                <TrackRow key={`${g.id}-${t.id}`} track={t} queueContext={g.tracks} />
              ))}
              {g.tracks.length > shown && (
                <Tap
                  feedback="opacity"
                  onPress={() => setMore((m) => ({ ...m, [g.id]: shown + 20 }))}
                  style={styles.moreBtn}
                >
                  <Text style={[styles.moreText, { color: palette.accent }]}>
                    {vi
                      ? `Xem thêm ${Math.min(20, g.tracks.length - shown)} bài`
                      : `Show ${Math.min(20, g.tracks.length - shown)} more`}
                  </Text>
                </Tap>
              )}
            </View>
          );
        })}
      </View>
    );
  }

  // ───────── everything, in sections ─────────
  const empty =
    !playlists.length &&
    !likedTracks.length &&
    !offline.length &&
    !local.files.length &&
    !recent.length;
  if (empty)
    return (
      <EmptyState
        icon="library-outline"
        accent={palette.accent}
        title={vi ? 'Thư viện còn trống' : 'Your library is empty'}
        message={
          vi
            ? 'Thích một bài, tải về, tạo playlist hay thêm nhạc trên máy — mọi thứ sẽ gom về đây.'
            : 'Like a song, download it, make a playlist or add files — it all gathers here.'
        }
        actionLabel={vi ? 'Tìm nhạc' : 'Find music'}
        actionIcon="search"
        onAction={() => setActiveTab('search')}
      />
    );

  return (
    <View>
      {/* playlists */}
      {head(
        vi ? 'Playlist' : 'Playlists',
        playlists.length,
        'albums',
        '#A78BFA',
        playlists.length ? () => onSection('playlists') : undefined
      )}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.hRow}
      >
        <Tap
          onPress={onCreate}
          style={styles.plCard}
          accessibilityLabel={vi ? 'Tạo playlist' : 'New playlist'}
        >
          <View style={[styles.plArt, styles.plNew, { borderColor: palette.accent + '66' }]}>
            <Ionicons name="add" size={30} color={palette.accent} />
          </View>
          <Text numberOfLines={1} style={[styles.plName, { fontFamily, color: palette.accent }]}>
            {vi ? 'Tạo mới' : 'New'}
          </Text>
          <Text numberOfLines={1} style={styles.plSub}>
            {vi ? 'playlist' : 'playlist'}
          </Text>
        </Tap>
        {[...playlists]
          .sort(
            (a, b) =>
              (b.pinnedAt || 0) - (a.pinnedAt || 0) ||
              (b.lastPlayedAt || b.updatedAt) - (a.lastPlayedAt || a.updatedAt)
          )
          .slice(0, 12)
          .map(plCard)}
      </ScrollView>

      {likedTracks.length > 0 && (
        <>
          {head(
            vi ? 'Đã thích' : 'Liked',
            likedTracks.length,
            'heart',
            HOLYSIC_COLORS.roseLike,
            () => openCollection({ kind: 'liked' })
          )}
          {likedTracks.slice(0, PREVIEW).map((t) => (
            <TrackRow key={`l-${t.id}`} track={t} queueContext={likedTracks} />
          ))}
        </>
      )}

      {offline.length > 0 && (
        <>
          {head(
            vi ? 'Đã tải' : 'Downloads',
            offline.length,
            'arrow-down-circle',
            HOLYSIC_COLORS.flacEmerald,
            () => onSection('offline')
          )}
          {offline.slice(0, PREVIEW).map((d) => (
            <TrackRow
              key={`d-${d.track.id}`}
              track={d.track}
              queueContext={offline.map((x) => x.track)}
            />
          ))}
        </>
      )}

      {local.files.length > 0 && (
        <>
          {head(
            vi ? 'Trên máy' : 'On this iPhone',
            local.files.length,
            'phone-portrait',
            '#F472B6',
            () => LocalLibrary.open(),
            vi ? 'Mở' : 'Open'
          )}
          {local.files.slice(0, PREVIEW).map((f) => (
            <TrackRow
              key={`f-${f.track.id}`}
              track={f.track}
              queueContext={local.files.slice(0, 200).map((x) => x.track)}
            />
          ))}
        </>
      )}

      {tags.length > 0 && (
        <>
          {head(vi ? 'Thẻ' : 'Tags', tags.length, 'pricetags', '#FBBF24', () => onSection('tags'))}
          {tagChips(tags.slice(0, 14))}
        </>
      )}

      {recent.length > 0 && (
        <>
          {head(vi ? 'Nghe gần đây' : 'Recently played', null, 'time', '#60A5FA', () =>
            onSection('history')
          )}
          {recent.slice(0, PREVIEW).map((t) => (
            <TrackRow key={`h-${t.id}`} track={t} queueContext={recent.slice(0, 100)} />
          ))}
        </>
      )}
    </View>
  );
};

const styles = themedSheet(() => ({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    marginTop: 18,
    marginBottom: 6,
  },
  headIcon: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headTitle: { flex: 1, color: UI.text, fontSize: 17, fontWeight: '800' },
  headCount: { color: UI.text3, fontSize: 13, fontWeight: '700' },
  headAll: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  headAllText: { fontSize: 13, fontWeight: '700' },
  hRow: { paddingHorizontal: 16, gap: 12, paddingTop: 4 },
  plCard: { width: 112 },
  plArt: { width: 112, height: 112, borderRadius: 14 },
  plNew: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.04),
  },
  plName: { color: UI.text, fontSize: 13, fontWeight: '700', marginTop: 7 },
  plSub: { color: UI.text3, fontSize: 11.5, marginTop: 1 },
  tagWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingTop: 4 },
  tagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    maxWidth: '100%',
  },
  tagDot: { width: 8, height: 8, borderRadius: 4 },
  tagText: { color: UI.text, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  tagCount: { color: UI.text3, fontSize: 11.5, fontWeight: '700' },
  summary: {
    color: UI.text3,
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 16,
    marginTop: 4,
  },
  moreBtn: { alignItems: 'center', paddingVertical: 10 },
  moreText: { fontSize: 13, fontWeight: '700' },
}));
