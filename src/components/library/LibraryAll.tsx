import {folio} from '../../theme/listeningFolio';
import {recordingFacts,recordingHints} from '../../services/library/recordingHints';
import {recordingTagsConflict} from '../../services/playback/recordingIdentity';
import {deviceMediaUri} from '../../services/audio/devicePlayback';
// Library › Tất cả — everything in one page, in sections (playlists, liked, downloads, on this
// iPhone, tags, recently played), each with a preview and a tappable heading.
//
// With a search query (the bar above the tabs) it becomes one search over the whole library,
// accent-insensitive ("son tung" finds "Sơn Tùng"): playlists and tags by name, songs by title /
// artist / album, grouped by where they live. A song shows once, in the first group that has it.

import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { FlatList, Platform, Text, useWindowDimensions, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { DISPLAY_SERIF, resolveFontFamily } from '../../constants/theme';
import { deviceQueryMode } from '../../services/search/deviceSearch';
import { looksLikeLink } from '../../services/import/musicLinkInput';
import { SearchNav } from '../../services/ui/searchNav';
import { foldText, LocalLibrary } from '../../services/local/localLibrary';
import { TagStore, useTags } from '../../services/library/tags';
import { T as UI, themedSheet } from '../../theme/ui';
import { Playlist, Track } from '../../types/music';
import { NativeMenu, nativeMenuAvailable } from '../ui/NativeMenu';
import { PlaylistArtwork, usePlaylistMenu } from './PlaylistMenu';
import { TrackRow } from '../TrackRow';
import { ResultPlay, useListeningSet } from './ListeningSet';
import { useLocalLibrary } from '../local/LocalLibraryScreen';
import { EmptyState } from '../ui/EmptyState';
import { Tap } from '../ui/Tap';

export type LibSection = 'playlists' | 'liked' | 'offline' | 'tags' | 'history';

const PREVIEW = 4;
const RESULT_STEP = 8;
const CARD = 136;
const GAP = 12;

// Browsers use Home/End for vertical scroll even in a focused horizontal rail.
const railKeys = Platform.OS === 'web' ? {
  tabIndex: 0 as const,
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Home' && event.key !== 'End') return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    event.currentTarget.scrollLeft = event.key === 'Home' ? 0 : event.currentTarget.scrollWidth;
  },
} : {};

const matches = (words: string[], ...fields: (string | undefined)[]) => {
  const hay = foldText(fields.filter(Boolean).join(' '));
  return words.every((w) => hay.includes(w));
};

export const LibraryAll: React.FC<{
  keyboardStrip?:boolean;
  query: string;
  historyQueue: Track[];
  likedOrder:Track[];
  likedQueue:ReturnType<typeof useListeningSet>;
  hasCollectionMatches?:boolean;
  /** the section the user was on (its results come first) */
  first?: LibSection | 'all';
  onSection: (s: LibSection) => void;
}> = ({ query, keyboardStrip, historyQueue, likedOrder, likedQueue, hasCollectionMatches = false, first = 'all', onSection }) => {
  const {
    prefs,
    palette,
    playlists,
    downloads,
    isBlocked,
    history,
    openCollection,
    isOnline,
    setActiveTab,
  } = useHolySic();
  const { interactions, sheet } = usePlaylistMenu();
  const {width,height,fontScale}=useWindowDimensions();
  const landscape=height<460 && width>=480;
  const short=!!keyboardStrip||height<650;
  const snug=width<360||fontScale>1.25;
  // One real playlist plus one playable row on a short portrait screen.
  // A landscape rail shows the jacket and title beside each other, not
  // underneath the persistent player.
  const cover=landscape?54:short?108:CARD;
  const tile=landscape?Math.min(291,Math.round(218*Math.min(fontScale,1.35))):cover;
  const vi = prefs.language === 'vi';
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const local = useLocalLibrary();
  const tagsVersion = useTags();
  const tags = TagStore.list();
  const tagCounts = useMemo(() => TagStore.counts(), [tagsVersion]);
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
  const imported = useMemo(() => local.files.map(f => f.track), [local.files]);
  const words = foldText(query).split(/\s+/).filter(Boolean);
  const searching = words.length > 0;

  const sample = useMemo(() => searching ? [] : [...playlists]
    .sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0) ||
      (b.lastPlayedAt || b.updatedAt) - (a.lastPlayedAt || a.updatedAt))
    .slice(0, 12), [searching, playlists]);
  const downloadedTracks = useMemo(() => offline.map((d) => d.track), [offline]);

  // ── search over everything ──
  const results = useMemo(() => {
    if (!searching) return null;
    const taken = new Set<string>();
    const savedMatches=new Map(offline.filter(m=>!m.ambiguousLegacy&&m.sizeBytes>0&&deviceMediaUri(m.localUri)&&
      !isBlocked(m.track)&&matches(words,m.track.title,m.track.artist,m.track.album,recordingFacts(m.track)))
      .map(m=>[m.track.id,m.track]));
    const conflicts=new Set<string>();
    // Scan each playlist directly. Avoid copying the entire library into a
    // temporary array on every keystroke; keep first-matching-source order.
    const pick = (list: Track[], found: Track[] = []) => {
      for (const t of list) {
        if (!matches(words,t.title,t.artist,t.album,recordingFacts(t))) continue;
        const stored=downloads[t.id]?.track;
        const conflict=!!stored&&recordingTagsConflict(t,stored);
        if(conflict)conflicts.add(t.id);
        // If both editions match, let the exact playable copy represent this
        // ID in the broad search. A search naming only the old edition still
        // shows it, never quietly replacing it with the download.
        if(taken.has(t.id)||(conflict&&savedMatches.has(t.id)))continue;
        taken.add(t.id);
        found.push(t);
      }
      return found;
    };
    const groups: { id: string; title: string; tracks: Track[] }[] = [];
    const order: [LibSection | 'local' | 'inPl', () => void][] = [
      [
        'liked',
        () =>
          groups.push({
            id: 'liked',
            title: vi ? 'Đã thích' : 'Liked',
            tracks: pick(likedOrder),
          }),
      ],
      [
        'offline',
        () =>
          groups.push({
            id: 'offline',
            title: vi ? 'Đã tải' : 'Downloads',
            tracks: pick(downloadedTracks),
          }),
      ],
      [
        'local',
        () =>
          groups.push({
            id: 'local',
            title: vi ? 'Tệp đã nhập' : 'Imported files',
            tracks: pick(imported),
          }),
      ],
      [
        'inPl',
        () =>
          groups.push({
            id: 'inPl',
            title: vi ? 'Trong playlist' : 'In playlists',
            tracks: playlists.reduce<Track[]>((found, p) => pick(p.tracks, found), []),
          }),
      ],
      [
        'history',
        () =>
          groups.push({
            id: 'history',
            title: vi ? 'Đã nghe' : 'Played',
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
      groups: groups.filter((g) => g.tracks.length > 0), conflicts,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, likedOrder, downloadedTracks, offline, downloads, isBlocked,imported,
    playlists,recent,tagsVersion,first,vi,prefs.blacklist]);

  // A query is one listening sequence in the order shown, not a set of
  // unrelated 8-row pages. The results retain their source labels and menus.
  const orderedResults=useMemo(()=>results?.groups.flatMap(group=>group.tracks)??[],[results]);
  const searchPlayable=useMemo(()=>orderedResults.filter(t=>{
    const stored=downloads[t.id]?.track;
    return !stored||!recordingTagsConflict(t,stored);
  }),[orderedResults,downloads]);
  const searchSet=useListeningSet(searchPlayable);
  const matchesById=useMemo(()=>recordingHints(orderedResults,query),[orderedResults,query]);
  const savedHints=useMemo(()=>recordingHints(downloadedTracks),[downloadedTracks]);
  const overviewHints=useMemo(()=>recordingHints([...likedOrder,...imported,...historyQueue,...downloadedTracks]),
    [likedOrder,imported,historyQueue,downloadedTracks]);

  const [page, setPage] = useState<{ query: string; counts: Record<string, number> }>({ query, counts: {} });
  const more = query === page.query ? page.counts : {};

  // One accessible target per shelf. A title leads straight into the collection;
  // there is no second shortcut list above the music.
  const head = (title: string, count: number | null, onAll?: () => void) => {
    const label = <>
      <Text style={styles.headTitle} accessibilityRole="header">{title}</Text>
      {count !== null && <Text style={styles.headCount}>{count}</Text>}
      {onAll && <Ionicons name="chevron-forward" size={17} color={UI.text2} />}
    </>;
    return onAll ? (
      <Tap feedback="opacity" style={[styles.head,folio.musicRule, short&&{marginTop:0}]} onPress={onAll} accessibilityRole="button"
        accessibilityLabel={vi ? `Xem tất cả: ${title}` : `See all: ${title}`}
        accessibilityValue={count !== null ? {text: String(count)} : undefined}>
        {label}
      </Tap>
    ) : <View style={[styles.head, short&&{marginTop:0}]}>{label}</View>;
  };

  const plCard = (p: Playlist,solo=false) => {
    const {pressProps, nativeProps} = interactions(p);
    const count = `${p.tracks.length} ${vi ? 'bài' : p.tracks.length === 1 ? 'song' : 'songs'}`;
    const mode = p.chartSource && (vi ? 'Tự cập nhật' : 'Auto-updating');
    const label = [p.name, p.pinnedAt ? (vi ? 'đã ghim' : 'pinned') : '', mode, count, p.creator]
      .filter(Boolean).join(', ');
    const row=solo||landscape;
    const size=solo&&!landscape?(snug?64:short?80:101):cover;
    const cell=solo?styles.soloCell:[styles.plCard,{width:tile}];
    const card = (
      <Tap {...pressProps} key={p.id} style={nativeMenuAvailable ? undefined : cell}
        feedback="opacity" accessibilityLabel={label}>
        <View style={row?[styles.sideCard,solo&&styles.soloCard]:undefined}>
          <PlaylistArtwork pl={p} size={size} radius={row?8:13} downloads={downloads} />
          <View style={row?styles.sleeveCopy:undefined}>
            <Text numberOfLines={solo?3:landscape?2:3}
              style={[styles.plName,{fontFamily},row&&styles.sideName,solo&&styles.soloName]}>{p.name}</Text>
            <Text numberOfLines={1} style={[styles.plSub, p.chartSource && {color: UI.gold}]}>
              {mode || [count, p.creator].filter(Boolean).join(' · ')}
            </Text>
          </View>
          {solo&&<Ionicons name="chevron-forward" size={17} color={UI.text2}/>}
        </View>
      </Tap>
    );
    return nativeMenuAvailable ? (
      <NativeMenu key={p.id} trigger="longPress" {...nativeProps} style={cell}
        title={p.name} previewRadius={13} previewBackground={UI.surface('#14141B')}>
        {card}
      </NativeMenu>
    ) : card;
  };

  // Both the overview and result shelf need at most a few adjacent covers.
  // Keep one scroll contract for touch, keyboard and End/Home navigation.
  const playlistRail = (list: Playlist[], id: string) => list.length===1 ?
    // A single wide sleeve reads as one item and leaves the next shelf in
    // view sooner. Keep the exact same press and long-press/menu ownership.
    <View testID={id} style={styles.soloRail}>{plCard(list[0],true)}</View> :
    (<FlatList
      key={query}
      testID={id}
      horizontal
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.hRow}
      data={list}
      keyExtractor={(p) => p.id}
      renderItem={({ item }) => plCard(item)}
      getItemLayout={(_, i) => ({ index: i, length: tile + GAP, offset: 16 + i * (tile + GAP) })}
      initialNumToRender={4}
      maxToRenderPerBatch={3}
      windowSize={3}
      removeClippedSubviews={false}
      {...railKeys}
    />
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
    if (nothing) {
      if(hasCollectionMatches)return null;
      // Local filenames, tags and pasted lists aren't ordinary catalogue requests.
      const canSearch = isOnline && deviceQueryMode(query, looksLikeLink(query)) === 'normal';
      return (
        <EmptyState
          icon="search-outline"
          accent={palette.accent}
          title={
            vi
              ? `Không có “${query.trim()}” trong thư viện`
              : `No “${query.trim()}” in your library`
          }
          message={vi ? 'Thử tên bài, nghệ sĩ hoặc album khác.' : 'Try a different song, artist or album.'}
          actionLabel={canSearch ? (vi ? 'Tìm trên mạng' : 'Search online') : undefined}
          actionIcon="globe-outline"
          onAction={() => {
            if (!canSearch) return;
            SearchNav.open(query.trim());
            setActiveTab('search');
          }}
        />
      );
    }
    const total=orderedResults.length;
    // Put the source and Play action on a single line when the keyboard
    // leaves only one song's worth of space. Never mislabel mixed results.
    const sharedHeading=keyboardStrip && total>1 && !results.playlists.length &&
      !results.tags.length && results.groups.length===1 ? results.groups[0].title : undefined;
    return (
      <View>
        {sheet}
        {total>1&&<ResultPlay heading={sharedHeading} key={query} playable={searchSet.playable} total={total}/>}
        {results.playlists.length > 0 && (
          <>
            {head(vi ? 'Playlist' : 'Playlists', results.playlists.length)}
            {playlistRail(results.playlists,'library-playlist-matches')}
          </>
        )}
        {results.tags.length > 0 && (
          <>
            {head(vi ? 'Thẻ' : 'Tags', results.tags.length)}
            {tagChips(results.tags)}
          </>
        )}
        {results.groups.map((g) => {
          const shown = more[g.id] || RESULT_STEP;
          return (
            <View key={g.id}>
              {!sharedHeading&&head(g.title, g.tracks.length)}
              {g.tracks.slice(0, shown).map((t) => (
                <TrackRow roomyActions compact={short||snug} titleLines={snug?2:1} key={`${g.id}-${t.id}`} track={t}
                  edition={(results.conflicts.has(t.id)?[recordingFacts(t),t.album].filter(Boolean).join(' · '):undefined)||
                    matchesById.get(t.id)||savedHints.get(t.id)||overviewHints.get(t.id)} {...searchSet.row(t)} />
              ))}
              {g.tracks.length > shown && (
                <Tap
                  feedback="opacity"
                  accessibilityRole="button"
                  onPress={() => setPage({ query, counts: { ...more, [g.id]: shown + 20 } })}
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
    !likedOrder.length &&
    !offline.length &&
    !local.files.length &&
    !tags.length &&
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
        actionLabel={isOnline?(vi?'Tìm nhạc':'Find music'):(vi?'Mở tệp trên máy':'Open local files')}
        actionIcon={isOnline?'search':'folder-open-outline'}
        onAction={()=>isOnline?setActiveTab('search'):LocalLibrary.open()}
      />
    );

  return (
    <View>
      {sheet}
      {playlists.length > 0 && <>
        {head(vi ? 'Playlist' : 'Playlists', playlists.length, () => onSection('playlists'))}
        {playlistRail(sample,'library-playlist-overview')}
      </>}

      {likedOrder.length > 0 && (
        <>
          {head(
            vi ? 'Đã thích' : 'Liked',
            likedOrder.length,
            () => onSection('liked')
          )}
          {likedOrder.slice(0, PREVIEW).map((t) => (
            <TrackRow roomyActions compact={short||snug} titleLines={snug?2:1} key={`l-${t.id}`} track={t} edition={overviewHints.get(t.id)} {...likedQueue.row(t)} />
          ))}
        </>
      )}

      {offline.length > 0 && (
        <>
          {head(
            vi ? 'Đã tải' : 'Downloads',
            offline.length,
            () => onSection('offline')
          )}
          {offline.slice(0, PREVIEW).map((d) => (
            <TrackRow roomyActions compact={short||snug} titleLines={snug?2:1}
              key={`d-${d.track.id}`}
              track={d.track} edition={savedHints.get(d.track.id)??overviewHints.get(d.track.id)}
              queueContext={downloadedTracks}
            />
          ))}
        </>
      )}

      {local.files.length > 0 && (
        <>
          {head(
            vi ? 'Tệp đã nhập' : 'Imported files',
            local.files.length,
            () => LocalLibrary.open()
          )}
          {local.files.slice(0, PREVIEW).map((f) => (
            <TrackRow roomyActions compact={short||snug} titleLines={snug?2:1}
              key={`f-${f.track.id}`}
              track={f.track} edition={overviewHints.get(f.track.id)}
              queueContext={imported}
            />
          ))}
        </>
      )}

      {tags.length > 0 && (
        <>
          {head(vi ? 'Thẻ' : 'Tags', tags.length, () => onSection('tags'))}
          {tagChips(tags.slice(0, 14))}
        </>
      )}

      {recent.length > 0 && (
        <>
          {head(vi ? 'Nghe gần đây' : 'Recently played', null, () =>
            onSection('history')
          )}
          {historyQueue.slice(0, PREVIEW).map((t) => (
            <TrackRow roomyActions compact={short||snug} titleLines={snug?2:1} key={`h-${t.id}`} track={t} edition={overviewHints.get(t.id)} queueContext={historyQueue} />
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
    gap:8,
    marginHorizontal:16,
    paddingVertical:6,
    minHeight:44,
    marginTop:8,
  },
  headTitle: { flex: 1, color: UI.text, fontSize: 21, fontFamily: DISPLAY_SERIF, fontWeight: '600' },
  headCount: { color: UI.text2, fontSize: 14, fontVariant: ['tabular-nums'] },
  hRow: { paddingLeft: 16, paddingRight: 16 - GAP, paddingTop: 4 },
  plCard: { marginRight: GAP },
  sideCard:{flexDirection:'row',alignItems:'center',gap:10},
  sleeveCopy:{flex:1,minWidth:0},
  sideName:{marginTop:0},
  soloRail:{paddingHorizontal:16,paddingVertical:8},
  soloCell:{minWidth:0,minHeight:44},
  soloCard:{gap:13,minHeight:44},
  soloName:{fontSize:17,fontWeight:'700',letterSpacing:-.17},

  plName: { color: UI.text, fontSize: 14, fontWeight: '600', marginTop: 7 },
  plSub: { color: UI.text2, fontSize: 12.5, marginTop: 1 },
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
  moreBtn: { alignItems: 'center', paddingVertical: 10 },
  moreText: { fontSize: 13, fontWeight: '700' },
}));
