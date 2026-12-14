import { shuffledTracks } from '../../services/library/listeningQueue';
import { useAiDjEntries, withAiDjEntry, aiDjEntryTicket } from '../../services/ai-dj/entryVisibility';
import { askAiDjAboutPlaylist } from '../../services/ai-dj/itemPickerActions';
// Library → Playlists: pin to top, sort (recently played / recently added / A–Z / creator /
// your own order) and three layouts (list, compact, grid). Pinned playlists always lead.

import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  Alert, Animated, LayoutAnimation, Platform, ScrollView, type ScrollViewProps,
  Text, useWindowDimensions, View,
} from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { PlaylistSort, PlaylistView } from '../../constants/preferences';
import { resolveFontFamily, SWIPE_COLORS } from '../../constants/theme';
import { compareNames, isLocalTrack, playlistCoverOf } from '../../services/local/localLibrary';
import { T as UI, themedSheet } from '../../theme/ui';
import { DownloadedTrackMeta, ListeningEvent, Playlist, Track } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { NativeMenu, nativeMenuAvailable, MenuItem } from '../ui/NativeMenu';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';
import { swipedRecently, SwipeRow } from '../ui/SwipeRow';
import { openPlaylistEditor } from './PlaylistEditor';
import { TagStore, useTags } from '../../services/library/tags';
import { openTagSheet } from '../tags/TagSheet';

const SORTS: { id: PlaylistSort; vi: string; en: string; icon: string; sf: string }[] = [
  { id: 'recent', vi: 'Nghe gần đây', en: 'Recently played', icon: 'time-outline', sf: 'clock' },
  {
    id: 'added',
    vi: 'Mới thêm gần đây',
    en: 'Recently added',
    icon: 'sparkles-outline',
    sf: 'plus.circle',
  },
  { id: 'alpha', vi: 'Theo tên (A–Z)', en: 'Alphabetical', icon: 'text-outline', sf: 'textformat' },
  { id: 'creator', vi: 'Theo người tạo', en: 'Creator', icon: 'person-outline', sf: 'person' },
  {
    id: 'custom',
    vi: 'Thứ tự của bạn',
    en: 'Your order',
    icon: 'reorder-three-outline',
    sf: 'line.3.horizontal',
  },
];

const VIEWS: { id: PlaylistView; icon: keyof typeof Ionicons.glyphMap; vi: string; en: string }[] =
  [
    { id: 'list', icon: 'list', vi: 'Danh sách', en: 'List' },
    { id: 'compact', icon: 'reorder-four', vi: 'Gọn', en: 'Compact' },
    { id: 'grid', icon: 'grid', vi: 'Lưới', en: 'Grid' },
  ];

/** Last time any song of each playlist was heard — used until a playlist is played as a whole */
function heardIndex(history: ListeningEvent[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const h of history) {
    const prev = m.get(h.track.id) || 0;
    if (h.playedAt > prev) m.set(h.track.id, h.playedAt);
  }
  return m;
}

export function sortPlaylists(
  list: Playlist[],
  sort: PlaylistSort,
  heard?: Map<string, number>
): Playlist[] {
  const pinned = list
    .filter((p) => p.pinnedAt)
    .sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));
  const rest = list.filter((p) => !p.pinnedAt);
  const recentOf = (p: Playlist) => {
    if (p.lastPlayedAt) return p.lastPlayedAt;
    let best = 0;
    if (heard) for (const id of p.trackIds) best = Math.max(best, heard.get(id) || 0);
    return best;
  };
  switch (sort) {
    case 'recent': {
      const r = new Map(rest.map((p) => [p.id, recentOf(p)]));
      rest.sort((a, b) => r.get(b.id)! - r.get(a.id)! || b.updatedAt - a.updatedAt);
      break;
    }
    case 'added':
      rest.sort((a, b) => b.createdAt - a.createdAt);
      break;
    case 'alpha':
      rest.sort((a, b) => compareNames(a.name, b.name));
      break;
    case 'creator':
      rest.sort((a, b) => {
        const ca = (a.creator || '').trim();
        const cb = (b.creator || '').trim();
        if (!ca !== !cb) return ca ? -1 : 1; // no creator → last
        return compareNames(ca, cb) || compareNames(a.name, b.name);
      });
      break;
    case 'custom':
      break;
  }
  return [...pinned, ...rest];
}

const ago = (t: number, vi: boolean) => {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return vi ? 'vừa xong' : 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return vi ? `${m} phút trước` : `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return vi ? `${h} giờ trước` : `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return vi ? `${d} ngày trước` : `${d}d ago`;
  return new Date(t).toLocaleDateString(vi ? 'vi-VN' : undefined, {
    day: 'numeric',
    month: 'short',
  });
};

const animate = () => {
  if (Platform.OS !== 'web')
    LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
};

export const PlaylistShelf: React.FC<{
  downloads: Record<string, DownloadedTrackMeta>;
  scrollRef: React.RefObject<ScrollView | null>;
  onScroll?: ScrollViewProps['onScroll'];
  bottomInset?: number;
}> = ({ downloads, scrollRef, onScroll, bottomInset = 175 }) => {
  const {
    prefs,
    updatePrefs,
    palette,
    playlists,
    history,
    playTrack,
    openCollection,
    deletePlaylist,
    togglePinPlaylist,
    haptic,
  } = useHolySic();
  const djEntries = useAiDjEntries();
  const vi = prefs.language === 'vi';
  // sub-lines show each playlist's tags
  useTags();
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const sort = prefs.playlistSort || 'custom';
  const view = prefs.playlistView || 'list';
  const [sortOpen, setSortOpen] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const active = menuId ? playlists.find((p) => p.id === menuId) : undefined;
  const { width, fontScale } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [webScale, setWebScale] = useState(1);
  const scale = Platform.OS === 'web' ? webScale : fontScale;
  const largeText = scale > 1.2;
  const shelfWidth = measuredWidth || width;
  const grid = view === 'grid';
  const compact = view === 'compact';
  const columns = grid ? (shelfWidth >= 700 ? 4 : shelfWidth >= 520 ? 3 : 2) : 1;
  const gridW = Math.floor((shelfWidth - 32 - (columns - 1) * 12) / columns);
  const titleLines = !largeText ? 1 : grid && gridW < 85 * scale ? 3 : 2;
  // The shelf scrolls to the true end, even on a scrollbar jump before all rows
  // have mounted. Measure one equal-height row, including the listener's text scaling.
  const [headerHeight, setHeaderHeight] = useState(44);
  const [measured, setMeasured] = useState({ key: '', height: 0 });
  const layoutKey = [view, columns, grid ? gridW : 0, scale, fontFamily].join(':');
  const rowHeight = measured.key === layoutKey ? measured.height : grid ? gridW + 60 : compact ? 52 : 68;

  const heard = useMemo(
    () => (sort === 'recent' ? heardIndex(history) : undefined),
    [history, sort]
  );
  const sorted = useMemo(() => sortPlaylists(playlists, sort, heard), [playlists, sort, heard]);
  const sortMeta = SORTS.find((s) => s.id === sort) || SORTS[4];

  const offlineIn = (list: Track[]) =>
    list.reduce((n, x) => n + (downloads[x.id] || isLocalTrack(x) ? 1 : 0), 0);

  const setSort = (s: PlaylistSort) => {
    animate();
    setSortOpen(false);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    updatePrefs({ playlistSort: s });
  };
  const setView = (v: PlaylistView) => {
    animate();
    setSortOpen(false);
    updatePrefs({ playlistView: v });
  };

  const sortItems: MenuItem[] = SORTS.map((s, i) => ({
    id: s.id,
    title: vi ? s.vi : s.en,
    icon: s.sf,
    checked: s.id === sort,
    section: i === 4 ? 1 : 0,
  }));

  const subLine = (pl: Playlist) => {
    const bits: string[] = [];
    if (pl.creator) bits.push(vi ? `bởi ${pl.creator}` : `by ${pl.creator}`);
    bits.push(`${pl.tracks.length} ${vi ? 'bài' : pl.tracks.length === 1 ? 'song' : 'songs'}`);
    if (sort === 'recent') {
      const t = pl.lastPlayedAt || 0;
      if (t) bits.push(ago(t, vi));
    } else if (sort === 'added') bits.push(ago(pl.createdAt, vi));
    else {
      const off = offlineIn(pl.tracks);
      if (off > 0) bits.push(`${off} offline`);
    }
    const tags = TagStore.tagsOfPlaylist(pl.id);
    if (tags.length) bits.push(tags.map((t) => `#${t.name}`).join(' '));
    return bits.join(' · ');
  };

  const menuFor = (pl: Playlist): MenuItem[] => [
    {
      id: 'play',
      title: vi ? 'Phát' : 'Play',
      icon: 'play.fill',
      disabled: !pl.tracks.length,
      section: 0,
    },
    {
      id: 'shuffle',
      title: vi ? 'Trộn bài' : 'Shuffle',
      icon: 'shuffle',
      disabled: !pl.tracks.length,
      section: 0,
    },
    {
      id: 'pin',
      title: pl.pinnedAt ? (vi ? 'Bỏ ghim' : 'Unpin') : vi ? 'Ghim lên đầu' : 'Pin to Top',
      icon: pl.pinnedAt ? 'pin.slash' : 'pin',
      section: 1,
    },
    {
      id: 'open',
      title: vi ? 'Mở playlist' : 'Open Playlist',
      icon: 'music.note.list',
      section: 1,
    },
    ...(djEntries ? [{
      id: 'ask-dj', title: vi ? 'Hỏi DJ về playlist này' : 'Ask DJ about this playlist',
      icon: 'bubble.left', section: 1,
    }] : []),
    ...(pl.isSystem
      ? []
      : [
          {
            id: 'edit',
            title: vi ? 'Sửa playlist…' : 'Edit Playlist…',
            subtitle: vi ? 'Tên, người tạo, thứ tự' : 'Name, creator, order',
            icon: 'pencil',
            section: 1,
          },
          { id: 'cover', title: vi ? 'Đổi ảnh bìa…' : 'Change Cover…', icon: 'photo', section: 1 },
          {
            id: 'tags',
            title: vi ? 'Gắn thẻ…' : 'Tags…',
            subtitle:
              TagStore.tagsOfPlaylist(pl.id)
                .map((t) => t.name)
                .join(' · ') || undefined,
            icon: 'tag',
            section: 1,
          },
          {
            id: 'delete',
            title: vi ? 'Xoá playlist' : 'Delete Playlist',
            icon: 'trash',
            destructive: true,
            section: 2,
          },
        ]),
  ];

  const onMenu = (pl: Playlist, id: string) => {
    if (id === 'ask-dj') {
      const ticket = aiDjEntryTicket();
      setTimeout(() => void withAiDjEntry(() => askAiDjAboutPlaylist(pl.id, pl.name), ticket), 350);
    } else if (id === 'play' && pl.tracks.length) {
      playTrack(pl.tracks[0], pl.tracks,0,undefined,pl.id,'collection');
    } else if (id === 'shuffle' && pl.tracks.length) {
      const list = shuffledTracks(pl.tracks);
      playTrack(list[0], list,0,undefined,pl.id,'collection');
    } else if (id === 'pin') {
      animate();
      togglePinPlaylist(pl.id);
    } else if (id === 'open') openCollection({ kind: 'playlist', playlistId: pl.id });
    else if (id === 'edit') setTimeout(() => openPlaylistEditor(pl.id), 350);
    else if (id === 'cover') setTimeout(() => openPlaylistEditor(pl.id, 'cover'), 350);
    else if (id === 'tags')
      setTimeout(() => openTagSheet({ kind: 'playlist', playlistId: pl.id, name: pl.name }), 350);
    else if (id === 'delete' && !pl.isSystem) {
      const question = vi ? `Xoá playlist “${pl.name}”?` : `Delete “${pl.name}”?`;
      const warning = vi ? 'Không thể hoàn tác.' : 'This can’t be undone.';
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.confirm(question + '\n' + warning)) {
          deletePlaylist(pl.id);
        }
      } else {
        setTimeout(() => Alert.alert(question, warning, [
          { text: vi ? 'Huỷ' : 'Cancel', style: 'cancel' },
          { text: vi ? 'Xoá' : 'Delete', style: 'destructive', onPress: () => deletePlaylist(pl.id) },
        ]), 350);
      }
    }
  };

  const row = (pl: Playlist, first = false) => {
    const detail = subLine(pl);
    const a11y = `${pl.name}${pl.pinnedAt ? (vi ? ', đã ghim' : ', pinned') : ''}${pl.chartSource ? (vi ? ', tự cập nhật' : ', auto-updating') : ''}, ${detail}`;
    const moreLabel = vi ? `Tuỳ chọn: ${pl.name}` : `Options: ${pl.name}`;
    const showOptions = () => { if (!swipedRecently()) setMenuId(pl.id); };
    const size = grid ? gridW : compact ? 36 : 50;
    const artStyle = { width: size, height: size, borderRadius: grid ? 13 : compact ? 8 : 10 };
    const uri = playlistCoverOf(pl) || (pl.coverUrl ? undefined : downloads[pl.tracks[0]?.id]?.artworkLocalUri);
    const body = (
      <Tap
        onPress={() => !swipedRecently() && openCollection({ kind: 'playlist', playlistId: pl.id })}
        onLongPress={nativeMenuAvailable ? () => {} : showOptions}
        feedback="opacity"
        accessibilityRole="button"
        accessibilityLabel={a11y}
        style={grid ? undefined : [styles.body, compact && { paddingVertical: 8 }]}
      >
        <View>
          {!uri && pl.coverTint ? (
            <View style={[styles.coverFallback, artStyle, { backgroundColor: pl.coverTint }]}>
              <Ionicons name="musical-notes" size={Math.round(size * 0.4)} color="#FFFFFF" />
            </View>
          ) : (
            <ArtworkImage trackId={pl.coverUrl ? undefined : pl.tracks[0]?.id} source={{ uri }} fallbackSeed={pl.name} style={artStyle} />
          )}
          {pl.pinnedAt || pl.chartSource ? (
            <View style={styles.badges}>
              {pl.pinnedAt ? <Ionicons name="pin" size={12} color="#FFFFFF" /> : null}
              {pl.chartSource ? <Ionicons name="sync" size={12} color="#FCD34D" /> : null}
            </View>
          ) : null}
        </View>
        <View style={grid ? styles.gridCaption : styles.caption}>
          <Text
            numberOfLines={titleLines}
            style={[
              compact || grid ? styles.smallName : styles.name, { fontFamily },
              largeText && { minHeight: Math.ceil((compact || grid ? 18 : 21) * titleLines * scale) },
            ]}
          >
            {pl.name}
          </Text>
          <Text numberOfLines={1} style={compact ? styles.compactSub : styles.sub}
            onLayout={first && Platform.OS === 'web' ? (e) => {
              // Browser text scaling is not reported by useWindowDimensions.
              const h = e.nativeEvent.layout.height;
              if (h > 0) setWebScale(h / (compact ? 15 : 17));
            } : undefined}>
            {detail}{!compact && !grid && pl.description ? ` · ${pl.description}` : ''}
          </Text>
        </View>
      </Tap>
    );
    // One discoverable alternative to swipe / hold. Keep it outside the open
    // target so keyboard and screen readers never trigger both actions.
    const dots = (
      <View style={grid ? styles.gridDots : undefined}>
        <Ionicons name="ellipsis-horizontal" size={20} color={grid ? '#FFFFFF' : UI.text2} />
      </View>
    );
    const moreStyle = grid ? styles.gridMore : styles.more;
    const nativeItems = nativeMenuAvailable ? menuFor(pl) : [];
    const tile = (
      <View style={grid ? { width: gridW, paddingBottom: 16 } : styles.row}>
        {nativeMenuAvailable ? (
          <>
            <NativeMenu
              trigger="longPress"
              style={grid ? undefined : styles.caption}
              previewRadius={12}
              previewBackground={UI.surface('#14141B')}
              items={nativeItems}
              onSelect={(id) => onMenu(pl, id)}
            >
              {body}
            </NativeMenu>
            <NativeMenu items={nativeItems} title={pl.name} label={moreLabel}
              style={moreStyle} onSelect={(id) => onMenu(pl, id)}>
              {dots}
            </NativeMenu>
          </>
        ) : (
          <>
            {body}
            <Tap feedback="opacity" onPress={showOptions} accessibilityRole="button"
              accessibilityLabel={moreLabel} style={moreStyle}>
              {dots}
            </Tap>
          </>
        )}
      </View>
    );
    if (grid) return tile;
    // iOS list swipe: → pin · ← delete (asks first) · edit
    return (
      <SwipeRow
        key={pl.id}
        haptic={haptic}
        radius={12}
        inset={3}
        leading={[
          {
            key: 'pin',
            icon: pl.pinnedAt ? 'remove-circle' : 'pin',
            label: pl.pinnedAt ? (vi ? 'Bỏ ghim' : 'Unpin') : vi ? 'Ghim' : 'Pin',
            color: SWIPE_COLORS.orange,
            onPress: () => {
              animate();
              togglePinPlaylist(pl.id);
            },
          },
        ]}
        trailing={
          pl.isSystem
            ? []
            : [
                {
                  key: 'delete',
                  icon: 'trash',
                  label: vi ? 'Xoá' : 'Delete',
                  color: SWIPE_COLORS.red,
                  onPress: () => onMenu(pl, 'delete'),
                },
                {
                  key: 'edit',
                  icon: 'pencil',
                  label: vi ? 'Sửa' : 'Edit',
                  color: SWIPE_COLORS.gray,
                  onPress: () => openPlaylistEditor(pl.id),
                },
              ]
        }
      >
        {tile}
      </SwipeRow>
    );
  };

  const sortButton = (
    <View style={styles.sortBtn}>
      <Ionicons name="swap-vertical" size={14} color={UI.text} />
      <Text style={styles.sortText} numberOfLines={2}>
        {vi ? sortMeta.vi : sortMeta.en}
      </Text>
      <Ionicons name="chevron-down" size={12} color={UI.text2} />
    </View>
  );

  const controls = (
    <View onLayout={(e) => {
      const h = e.nativeEvent.layout.height;
      if (h > 0) setHeaderHeight(h);
    }}>
      <View style={styles.toolbar}>
        {nativeMenuAvailable ? (
          <NativeMenu
            style={styles.sortTarget}
            items={sortItems}
            onSelect={(id) => setSort(id as PlaylistSort)}
            title={vi ? 'Sắp xếp theo' : 'Sort by'}
            label={vi ? `Sắp xếp: ${sortMeta.vi}` : `Sort: ${sortMeta.en}`}
          >
            {sortButton}
          </NativeMenu>
        ) : (
          <Tap
            style={styles.sortTarget}
            accessibilityRole="button"
            onPress={() => setSortOpen((o) => !o)}
            accessibilityLabel={vi ? `Sắp xếp: ${sortMeta.vi}` : `Sort: ${sortMeta.en}`}
            aria-expanded={sortOpen}
            accessibilityState={{ expanded: sortOpen }}
          >
            {sortButton}
          </Tap>
        )}
        <View style={styles.segment} accessibilityRole="tablist">
          {VIEWS.map((v) => {
            const on = v.id === view;
            return (
              <Tap
                key={v.id}
                feedback="opacity"
                onPress={() => setView(v.id)}
                style={styles.segBtn}
                accessibilityRole="tab"
                aria-selected={on}
                accessibilityState={{ selected: on }}
                accessibilityLabel={vi ? `Xem dạng ${v.vi}` : `${v.en} view`}
              >
                <Ionicons name={v.icon} size={18} color={on ? palette.accent : UI.text2} />
              </Tap>
            );
          })}
        </View>
      </View>

      {sortOpen && !nativeMenuAvailable ? (
        <View style={styles.sortSheet}>
          {SORTS.map((s) => {
            const on = s.id === sort;
            return (
              <Tap
                key={s.id}
                feedback="opacity"
                onPress={() => setSort(s.id)}
                accessibilityRole="button"
                accessibilityLabel={vi ? s.vi : s.en}
                style={styles.sortOption}
                accessibilityState={{ selected: on }}
              >
                <Ionicons
                  name={s.icon as keyof typeof Ionicons.glyphMap}
                  size={16}
                  color={on ? palette.accent : UI.text2}
                />
                <Text style={[styles.sortOptionText, on && { color: palette.accent }]}>
                  {vi ? s.vi : s.en}
                </Text>
                {on ? <Ionicons name="checkmark" size={16} color={palette.accent} /> : null}
              </Tap>
            );
          })}
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }} onLayout={(e) => {
      const w = e.nativeEvent.layout.width;
      if (w > 0) setMeasuredWidth(w);
    }}>
      <Animated.FlatList
        key={view + columns}
        testID="library-playlist-list"
        ref={list => { scrollRef.current = (list?.getScrollResponder() ?? null) as ScrollView | null; }}
        style={{ flex: 1 }}
        data={sorted}
        numColumns={columns}
        columnWrapperStyle={grid ? styles.grid : undefined}
        keyExtractor={(pl) => pl.id}
        ListHeaderComponent={controls}
        renderItem={({ item, index }) => index !== 0 ? row(item) : (
          <View onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (h > 0 && h !== rowHeight) setMeasured({ key: layoutKey, height: h });
          }}>{row(item, true)}</View>
        )}
        getItemLayout={(_, i) => ({ index: i, length: rowHeight, offset: headerHeight + rowHeight * i })}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: bottomInset + Math.max(0, scale - 1) * 44,
        }}
        initialNumToRender={grid ? 4 : 9}
        maxToRenderPerBatch={8}
        windowSize={4}
        updateCellsBatchingPeriod={24}
        removeClippedSubviews={false}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
        {...(Platform.OS === 'web' ? { tabIndex: 0 } : {})}
      />
      {active && (
        <SheetModal visible title={active.name} closeLabel={vi ? 'Đóng' : 'Close'}
          onClose={() => setMenuId(null)} fontFamily={fontFamily}>
          <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
            {menuFor(active).map((action) => (
              <Tap key={action.id} feedback="opacity" disabled={!!action.disabled}
                accessibilityRole="button" accessibilityLabel={action.title}
                style={[styles.option, action.disabled && { opacity: 0.4 }]}
                onPress={() => {
                  setMenuId(null);
                  onMenu(active, action.id);
                }}>
                <Text style={[styles.optionTitle, action.destructive && styles.danger]}>{action.title}</Text>
                {action.subtitle ? <Text numberOfLines={1} style={styles.sub}>{action.subtitle}</Text> : null}
              </Tap>
            ))}
          </ScrollView>
        </SheetModal>
      )}
    </View>
  );
};

const styles = themedSheet(() => ({
  toolbar: { flexDirection: 'row', alignItems: 'center' },
  sortTarget: { flex: 1, minWidth: 0 },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44 },
  sortText: { flexShrink: 1, color: UI.text, fontSize: 13, fontWeight: '600' },
  segment: { flexDirection: 'row' },
  segBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sortSheet: {
    marginBottom: 8, borderRadius: 14, paddingVertical: 4, backgroundColor: UI.surface('#1A1A24'),
    borderWidth: 1, borderColor: UI.fg(0.1),
  },
  sortOption: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14,
    minHeight: 44, paddingVertical: 6,
  },
  sortOptionText: { flex: 1, color: UI.text, fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center' },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 9, gap: 12 },
  caption: { flex: 1, minWidth: 0 },
  grid: { gap: 12 },
  gridCaption: { marginTop: 7 },
  badges: {
    position: 'absolute', top: 3, left: 3, flexDirection: 'row', gap: 1,
    borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.68)', padding: 2,
  },
  coverFallback: { alignItems: 'center', justifyContent: 'center' },
  name: { color: UI.text, fontSize: 16, lineHeight: 21, fontWeight: '600' },
  smallName: { color: UI.text, fontSize: 14, lineHeight: 18, fontWeight: '600' },
  sub: { color: UI.text2, fontSize: 13, lineHeight: 17, marginTop: 2 },
  compactSub: { color: UI.text2, fontSize: 12, lineHeight: 15, marginTop: 1 },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  gridMore: { position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  gridDots: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.60)' },
  option: { paddingHorizontal: 20, paddingVertical: 14, minHeight: 48 },
  optionTitle: { color: UI.text, fontSize: 16 },
  danger: { color: UI.danger },
}));
