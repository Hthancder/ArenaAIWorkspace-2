// Library › Đã tải — the songs downloaded *by HolySic* (kept inside the app), managed like files:
// storage used, sort, group (your own folders / artist / album), select many → play, put in a
// folder, add to a playlist, move to "Trên máy" (Local Files) or delete. Device songs added via
// the Files app live in "Trên máy" — the Library header links there separately.

import { Ionicons } from '@expo/vector-icons';
import React, { memo, useMemo, useState } from 'react';
import { Alert, Animated, Platform, ScrollView, type ScrollViewProps, Text, useWindowDimensions, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { shuffledTracks } from '../../services/library/listeningQueue';
import { sameAudio } from '../../services/download/downloadRecord';
import { useDownloadCovers } from './DownloadCovers';
import { coverBytes, downloadBytes } from '../../services/download/downloadLibrary';
import { SWIPE_COLORS } from '../../constants/theme';
import { LocalLibrary } from '../../services/local/localLibrary';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { DownloadedTrackMeta, Track } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { EmptyState } from '../ui/EmptyState';
import { NativeMenu, nativeMenuAvailable } from '../ui/NativeMenu';
import { Tap } from '../ui/Tap';
import { swipedRecently, SwipeRow } from '../ui/SwipeRow';
import { TrackPlaylistModal } from './TrackPlaylistPicker';
import { PickerItem, PickerSheet } from './PickerSheet';

type SortKey = 'recent' | 'title' | 'artist' | 'size';
type GroupKey = 'folder' | 'artist' | 'album' | 'none';
// remembered while the app runs (switching tabs keeps your view)
const view: { sort: SortKey; group: GroupKey } = { sort: 'recent', group: 'folder' };

export const formatBytes = (b: number) => {
  if (!b || b < 0) return '0 MB';
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(b >= 100 * 1024 ** 2 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
};
const UNGROUPED = '\u0000';

function confirmAsk(title: string, message: string, ok: string, cancel: string, run: () => void) {
  if (Platform.OS === 'web') {
    // eslint-disable-next-line no-alert
    if (typeof window !== 'undefined' && window.confirm(`${title}\n${message}`)) run();
    return;
  }
  Alert.alert(title, message, [
    { text: cancel, style: 'cancel' },
    { text: ok, style: 'destructive', onPress: run },
  ]);
}

type Sheet =
  | { kind: 'group'; ids: string[] }
  | { kind: 'local'; ids: string[] }
  | { kind: 'playlist'; tracks: Track[] }
  | { kind: 'rename'; folder: string }
  | { kind: 'folderActions'; folder: string }
  | null;

type Section = { key: string; title: string; items: DownloadedTrackMeta[] };
type DownloadCell = { key: string; section: Section; queue: Track[]; item?: DownloadedTrackMeta };

export const DownloadsManager: React.FC<{
  scrollRef: React.RefObject<ScrollView | null>;
  onScroll: ScrollViewProps['onScroll'];
  bottomInset: number;
}> = ({ scrollRef, onScroll, bottomInset }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const {
    prefs,
    palette,
    downloads,
    playTrack,
    setActionTrack,
    removeDownloads,
    setDownloadsFolder,
    moveDownloadsToLocal,
    showToast,
    haptic,
    setActiveTab,
    addToQueue,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const [sort, setSortState] = useState<SortKey>(view.sort);
  const [group, setGroupState] = useState<GroupKey>(view.group);
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(new Map<string, DownloadedTrackMeta>());
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState(false);
  const setSort = (v: SortKey) => {
    view.sort = v;
    setSortState(v);
  };
  const setGroup = (v: GroupKey) => {
    if (v !== group) setCollapsed(new Set());
    view.group = v;
    setGroupState(v);
  };

  const all = useMemo(() => Object.values(downloads), [downloads]);
  const totalBytes = useMemo(() => all.reduce((n, d) => n + downloadBytes(d), 0), [all]);
  const artBytes = useMemo(() => all.reduce((n, d) => n + coverBytes(d), 0), [all]);
  const folders = useMemo(
    () =>
      Array.from(new Set(all.map((d) => d.folder).filter(Boolean) as string[])).sort((a, b) =>
        a.localeCompare(b)
      ),
    [all]
  );

  const sorted = useMemo(() => {
    const list = [...all];
    if (sort === 'recent') list.sort((a, b) => b.downloadedAt - a.downloadedAt);
    else if (sort === 'title') list.sort((a, b) => a.track.title.localeCompare(b.track.title));
    else if (sort === 'artist')
      list.sort(
        (a, b) =>
          a.track.artist.localeCompare(b.track.artist) || a.track.title.localeCompare(b.track.title)
      );
    else list.sort((a, b) => downloadBytes(b) - downloadBytes(a));
    return list;
  }, [all, sort]);

  const sections = useMemo(() => {
    if (group === 'none') return [{ key: 'all', title: '', items: sorted }];
    const map = new Map<string, DownloadedTrackMeta[]>();
    for (const d of sorted) {
      const k =
        group === 'folder'
          ? d.folder || UNGROUPED
          : group === 'artist'
            ? d.track.artist || '—'
            : d.track.album || (vi ? 'Không rõ album' : 'Unknown album');
      const arr = map.get(k);
      if (arr) arr.push(d);
      else map.set(k, [d]);
    }
    const keys = Array.from(map.keys()).sort((a, b) =>
      a === UNGROUPED ? 1 : b === UNGROUPED ? -1 : a.localeCompare(b)
    );
    return keys.map((k) => ({
      key: k,
      title: k === UNGROUPED ? (vi ? 'Chưa xếp thư mục' : 'Not in a folder') : k,
      items: map.get(k)!,
    }));
  }, [sorted, group, vi]);

  // Virtualize rows, not sections: one big folder is the common case.
  // Allocate each playback queue once. The mounted viewport never limits playback.
  const cells = useMemo(() => {
    const rows: DownloadCell[] = [];
    for (const section of sections) {
      const queue = section.items.map(d => d.track);
      if (section.title) rows.push({ key: 'section:' + section.key, section, queue });
      if (section.title && collapsed.has(section.key)) continue;
      for (const item of section.items) {
        const key = JSON.stringify(['song', item.track.id, item.audioCopy ?? item.downloadedAt, section.key]);
        rows.push({ key, section, queue, item });
      }
    }
    return rows;
  }, [sections, collapsed]);
  // Without getItemLayout the web list's "end" is just the end of the
  // mounted window. Measure the two row kinds independently, allowing either
  // to grow for large text. Never infer the queue size from rendered rows.
  const { width, fontScale } = useWindowDimensions();
  const layoutKey = [width, fontScale, selecting, group, vi].join(':');
  const [headerHeight, setHeaderHeight] = useState(0);
  const [measured, setMeasured] = useState({ key: '', song: 62, group: 58 });
  const heights = measured.key === layoutKey ? measured : { key: layoutKey, song: 62, group: 58 };
  const layouts = useMemo(() => {
    let offset = selecting ? 0 : headerHeight;
    return cells.map((cell, index) => {
      const length = cell.item ? heights.song : heights.group;
      const frame = { index, length, offset };
      offset += length;
      return frame;
    });
  }, [cells, selecting, headerHeight, heights.song, heights.group]);
  const chosen = useMemo(() => selected.size
    ? sorted.filter(d => sameAudio(selected.get(d.track.id), d)) : [], [sorted, selected]);
  const coverAction = useDownloadCovers(selecting ? chosen : sorted);
  const chosenIds = chosen.map(d => d.track.id);
  const picked = new Set(chosenIds);
  const chosenBytes = chosen.reduce((n, d) => n + downloadBytes(d), 0);
  const chosenTracks = chosen.map(d => d.track);

  const endSelect = () => {
    setSelecting(false);
    setSelected(new Map());
  };
  const toggle = (row: DownloadedTrackMeta) => setSelected(prev => {
    const next = new Map(prev);
    if (sameAudio(prev.get(row.track.id), row)) next.delete(row.track.id);
    else next.set(row.track.id, row);
    return next;
  });

  const askDelete = (ids: string[], label?: string) => {
    const bytes = ids.reduce((n, id) => n + downloadBytes(downloads[id]), 0);
    confirmAsk(
      label ||
        (vi
          ? `Xoá ${ids.length} bản tải?`
          : `Delete ${ids.length} download${ids.length > 1 ? 's' : ''}?`),
      vi
        ? `Bỏ ${formatBytes(bytes)} khỏi bản tải. Bài vẫn còn trong playlist.`
        : `Removes ${formatBytes(bytes)} from downloads. Songs stay in your playlists.`,
      vi ? 'Xoá' : 'Delete',
      vi ? 'Huỷ' : 'Cancel',
      () => {
        removeDownloads(ids);
        endSelect();
      }
    );
  };

  const SORT_LABEL: Record<SortKey, string> = {
    recent: vi ? 'Mới tải' : 'Recent',
    title: vi ? 'Tên A–Z' : 'Title',
    artist: vi ? 'Nghệ sĩ' : 'Artist',
    size: vi ? 'Dung lượng' : 'Size',
  };
  const GROUP_LABEL: Record<GroupKey, string> = {
    folder: vi ? 'Thư mục' : 'Folders',
    artist: vi ? 'Nghệ sĩ' : 'Artist',
    album: 'Album',
    none: vi ? 'Không nhóm' : 'No groups',
  };
  const SORTS: SortKey[] = ['recent', 'title', 'artist', 'size'];
  const GROUPS: GroupKey[] = ['folder', 'artist', 'album', 'none'];

  // ---- sheets ----
  const sheetProps = (): React.ComponentProps<typeof PickerSheet> | null => {
    if (!sheet || sheet.kind === 'playlist') return null;
    const base = {
      visible: true,
      closeLabel: vi ? 'Đóng' : 'Close',
      accent: palette.accent,
      onAccent: palette.onAccent,
      onClose: () => setSheet(null),
    };
    if (sheet.kind === 'group') {
      const cur = sheet.ids.length === 1 ? downloads[sheet.ids[0]]?.folder : undefined;
      const items: PickerItem[] = folders.map((f) => ({
        key: f,
        label: f,
        sub: `${all.filter((d) => d.folder === f).length} ${vi ? 'bài' : 'songs'}`,
        icon: 'folder',
        selected: cur === f,
      }));
      if (sheet.ids.some((id) => downloads[id]?.folder))
        items.push({
          key: UNGROUPED,
          label: vi ? 'Bỏ khỏi thư mục' : 'Take out of folder',
          icon: 'folder-open-outline',
        });
      return {
        ...base,
        title: vi
          ? `Xếp ${sheet.ids.length} bài vào thư mục`
          : `Put ${sheet.ids.length} in a folder`,
        message: vi
          ? 'Chỉ sắp xếp trong HolySic. Tệp nhạc không di chuyển.'
          : 'Groups songs in HolySic without moving the files.',
        items,
        newLabel: vi ? 'Tạo' : 'Create',
        newPlaceholder: vi ? 'Thư mục mới…' : 'New folder…',
        onNew: (name) => {
          setDownloadsFolder(sheet.ids, name);
          setSheet(null);
          endSelect();
        },
        onPick: (k) => {
          setDownloadsFolder(sheet.ids, k === UNGROUPED ? null : k);
          setSheet(null);
          endSelect();
        },
      };
    }
    if (sheet.kind === 'local') {
      const run = async (dir: string) => {
        setSheet(null);
        setBusy(true);
        try {
          // The storage owner reports final results, including partial moves.
          const n = await moveDownloadsToLocal(sheet.ids, dir);
          if (n) endSelect();
          else showToast(vi ? 'Không chuyển được bài nào' : 'Nothing could be moved');
        } catch {
          showToast(vi ? 'Không chuyển được tệp. Thử lại sau.' : 'Could not move files. Try again later.');
        } finally {
          setBusy(false);
        }
      };
      return {
        ...base,
        title: vi
          ? `Chuyển ${sheet.ids.length} bài sang Trên máy`
          : `Move ${sheet.ids.length} to Local Files`,
        message: vi
          ? 'Tệp sẽ thành nhạc trên máy (hiện trong ứng dụng Tệp › HolySic), giữ nguyên tên bài, ảnh bìa, lượt thích và playlist.'
          : 'The files become Local Files (visible in Files › HolySic), keeping titles, covers, likes and playlists.',
        items: [
          {
            key: '',
            label: 'HolySic',
            sub: vi ? 'Thư mục gốc' : 'Top folder',
            icon: 'phone-portrait-outline',
          },
          ...LocalLibrary.allFolders().map((f) => ({
            key: f.path,
            label: f.name,
            sub: `${f.total} ${vi ? 'bài' : 'songs'}`,
            icon: 'folder' as const,
            depth: f.depth + 1,
          })),
        ],
        newLabel: vi ? 'Tạo' : 'Create',
        newPlaceholder: vi ? 'Thư mục mới…' : 'New folder…',
        onNew: async (name) => {
          try {
            const path = await LocalLibrary.createFolder('', name);
            run(path);
          } catch {
            showToast(vi ? 'Không tạo được thư mục' : 'Couldn’t create the folder');
          }
        },
        onPick: (k) => run(k),
      };
    }
    if (sheet.kind === 'rename') {
      const ids = all.filter((d) => d.folder === sheet.folder).map((d) => d.track.id);
      return {
        ...base,
        title: vi ? 'Đổi tên thư mục' : 'Rename folder',
        items: [],
        initialText: sheet.folder,
        newLabel: vi ? 'Lưu' : 'Save',
        newPlaceholder: vi ? 'Tên thư mục' : 'Folder name',
        onNew: (name) => {
          setDownloadsFolder(ids, name);
          setSheet(null);
        },
        onPick: () => {},
      };
    }
    // folder actions (web; iOS uses the native menu)
    const f = sheet.folder;
    return {
      ...base,
      title: f,
      items: folderActions(f).map((a) => ({
        key: a.id,
        label: a.title,
        icon: a.ion,
        danger: a.destructive,
      })),
      onPick: (k) => {
        setSheet(null);
        setTimeout(() => onFolderAction(f, k), 50);
      },
    };
  };

  const folderActions = (_folder?: string) =>
    FOLDER_ACTIONS().filter((x) => Platform.OS !== 'web' || x.id !== 'local');
  const FOLDER_ACTIONS = () => [
    { id: 'rename', title: vi ? 'Đổi tên' : 'Rename', icon: 'pencil', ion: 'pencil' as const },
    {
      id: 'local',
      title: vi ? 'Chuyển cả thư mục sang Trên máy' : 'Move folder to Local Files',
      icon: 'iphone',
      ion: 'phone-portrait-outline' as const,
    },
    {
      id: 'ungroup',
      title: vi ? 'Bỏ thư mục (giữ bài)' : 'Remove folder (keep songs)',
      icon: 'folder.badge.minus',
      ion: 'folder-open-outline' as const,
    },
    {
      id: 'delete',
      title: vi ? 'Xoá thư mục và bài tải' : 'Delete folder & downloads',
      icon: 'trash',
      ion: 'trash-outline' as const,
      destructive: true,
    },
  ];
  const onFolderAction = (f: string, id: string) => {
    const ids = all.filter((d) => d.folder === f).map((d) => d.track.id);
    if (id === 'rename') setSheet({ kind: 'rename', folder: f });
    else if (id === 'local') setSheet({ kind: 'local', ids });
    else if (id === 'ungroup') setDownloadsFolder(ids, null);
    else if (id === 'delete') askDelete(ids, vi ? `Xoá thư mục “${f}”?` : `Delete folder “${f}”?`);
  };

  const summary = (
    <View style={s.summary}>
      <View style={s.splitHead}>
        <Text style={s.splitTitle}>
          {all.length} {vi ? 'bài' : all.length === 1 ? 'song' : 'songs'} · {formatBytes(totalBytes)}
        </Text>
        {artBytes > 0 && (
          <Text style={s.splitSub}>{vi ? 'Gồm ảnh bìa' : 'Includes covers'} · {formatBytes(artBytes)}</Text>
        )}
      </View>
      {coverAction}
    </View>
  );
  if (all.length === 0) {
    return (
      <Animated.ScrollView ref={scrollRef as any} onScroll={onScroll}
        scrollEventThrottle={16} contentContainerStyle={{paddingBottom: bottomInset}}>
        {summary}
        <EmptyState
          icon="cloud-download-outline"
          accent={palette.accent}
          title={vi ? 'Chưa có bài tải về' : 'No downloads yet'}
          message={
            vi
              ? 'Mở menu ⋯ của một bài hát và chọn “Tải xuống để nghe offline”.'
              : 'Open a song’s ⋯ menu and choose “Download for offline”.'
          }
          actionLabel={vi ? 'Tìm nhạc' : 'Find music'}
          actionIcon="search"
          onAction={() => setActiveTab('search')}
        />
      </Animated.ScrollView>
    );
  }

  const sp = sheetProps();
  const header = selecting ? null : (
    <View onLayout={e => {
      const h = e.nativeEvent.layout.height;
      if (h > 0 && h !== headerHeight) setHeaderHeight(h);
    }}>
      {summary}
      {/* toolbar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.toolbar}
      >
        <Tap
          accessibilityRole="button"
          onPress={() => setSelecting(true)}
          style={s.tool}
          accessibilityLabel={vi ? 'Chọn bài tải' : 'Select downloads'}
        >
          <Ionicons name="checkmark-circle-outline" size={15} color={c.icon} />
          <Text style={s.toolText}>{vi ? 'Chọn' : 'Select'}</Text>
        </Tap>
        <Tap
          onPress={() => setSort(SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length])}
          style={s.tool}
          accessibilityRole="button"
          accessibilityValue={{text: SORT_LABEL[sort]}}
          accessibilityLabel={vi ? 'Sắp xếp' : 'Sort'}
        >
          <Ionicons name="swap-vertical" size={15} color={c.icon} />
          <Text style={s.toolText}>{SORT_LABEL[sort]}</Text>
        </Tap>
        <Tap
          onPress={() => setGroup(GROUPS[(GROUPS.indexOf(group) + 1) % GROUPS.length])}
          style={s.tool}
          accessibilityRole="button"
          accessibilityValue={{text: GROUP_LABEL[group]}}
          accessibilityLabel={vi ? 'Nhóm theo' : 'Group by'}
        >
          <Ionicons name="albums-outline" size={15} color={c.icon} />
          <Text style={s.toolText}>{GROUP_LABEL[group]}</Text>
        </Tap>
        <Tap
          onPress={() => {
            const sh = shuffledTracks(sorted.map(d => d.track));
            playTrack(sh[0], sh, 0, undefined, undefined, 'collection');
          }}
          style={s.tool}
          accessibilityRole="button"
          accessibilityLabel={vi ? 'Trộn bài tải' : 'Shuffle downloads'}
        >
          <Ionicons name="shuffle" size={15} color={c.icon} />
          <Text style={s.toolText}>{vi ? 'Trộn' : 'Shuffle'}</Text>
        </Tap>
      </ScrollView>
    </View>
  );
  // Keep the selection tools in reach even when entering via long press
  // hundreds of songs down. All destructive actions start with a selection.
  const selectionBar = selecting ? (
    <View testID="download-selection">
      <View style={s.selBar}>
        <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Xong' : 'Done'}
          feedback="opacity" onPress={endSelect} style={s.secBtn}>
          <Ionicons name="close" size={22} color={c.icon} />
        </Tap>
        <Text numberOfLines={1} style={s.selCount} accessibilityLiveRegion="polite">
          {chosenIds.length} {vi ? 'đã chọn' : 'selected'}
          {chosenIds.length ? ` · ${formatBytes(chosenBytes)}` : ''}
        </Text>
        <Tap feedback="opacity" accessibilityRole="button"
          style={{minHeight: 44, justifyContent: 'center'}}
          onPress={() => setSelected(chosenIds.length === all.length
            ? new Map() : new Map(all.map(d => [d.track.id, d])))}>
          <Text style={[s.selAll, {color: palette.accent}]}>
            {chosenIds.length === all.length ? (vi ? 'Bỏ chọn' : 'None') : (vi ? 'Chọn tất cả' : 'All')}
          </Text>
        </Tap>
      </View>
      {(chosenIds.length > 0 || coverAction) && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.bulkRow}
        >
          {chosenIds.length > 0 && <>
            <Tap
              accessibilityRole="button"
              onPress={() => {
                void playTrack(chosenTracks[0], chosenTracks, 0, undefined, undefined, 'collection')
                  .then(outcome => { if (outcome === 'started') endSelect(); });
              }}
              style={[s.tool, { backgroundColor: palette.accent }]}
            >
              <Ionicons name="play" size={15} color={palette.onAccent} />
              <Text style={[s.toolText, { color: palette.onAccent }]}>{vi ? 'Phát' : 'Play'}</Text>
            </Tap>
            <Tap accessibilityRole="button" onPress={() => setSheet({ kind: 'group', ids: chosenIds })} style={s.tool}>
              <Ionicons name="folder-outline" size={15} color={c.icon} />
              <Text style={s.toolText}>{vi ? 'Vào thư mục' : 'To folder'}</Text>
            </Tap>
            <Tap accessibilityRole="button" onPress={() => setSheet({ kind: 'playlist', tracks: chosenTracks })} style={s.tool}>
              <Ionicons name="add-circle-outline" size={15} color={c.icon} />
              <Text style={s.toolText}>{vi ? 'Vào playlist' : 'To playlist'}</Text>
            </Tap>
            {Platform.OS !== 'web' && (
              <Tap accessibilityRole="button" disabled={busy} onPress={() => setSheet({ kind: 'local', ids: chosenIds })} style={s.tool}>
                <Ionicons name="phone-portrait-outline" size={15} color={c.icon} />
                <Text style={s.toolText}>{vi ? 'Sang Trên máy' : 'To Local Files'}</Text>
              </Tap>
            )}
            <Tap accessibilityRole="button" disabled={busy} onPress={() => askDelete(chosenIds)} style={s.tool}>
              <Ionicons name="trash-outline" size={15} color={c.danger} />
              <Text style={[s.toolText, { color: c.danger }]}>{vi ? 'Xoá' : 'Delete'}</Text>
            </Tap>
          </>}
          {coverAction}
        </ScrollView>
      )}
      {busy && (
        <Text style={[s.hint, { color: palette.accent }]}>
          {vi ? 'Đang chuyển tệp…' : 'Moving files…'}
        </Text>
      )}
    </View>
  ) : null;
  const renderCell = ({item: {section: sec, queue, item: d}}: {item: DownloadCell}) => {
    if (d) {
      return (
        // iOS list swipe: → play next · ← delete (asks first) · move to a folder
        <SwipeRow
          key={d.track.id}
          disabled={selecting}
          haptic={haptic}
          radius={12}
          inset={0}
          style={{ marginHorizontal: 4 }}
          leading={[
            {
              key: 'next',
              icon: 'return-down-forward',
              label: vi ? 'Phát tiếp' : 'Play Next',
              color: SWIPE_COLORS.indigo,
              onPress: () => addToQueue(d.track, true),
            },
          ]}
          trailing={[
            {
              key: 'delete',
              icon: 'trash',
              label: vi ? 'Xoá' : 'Delete',
              color: SWIPE_COLORS.red,
              onPress: () =>
                askDelete(
                  [d.track.id],
                  vi ? `Xoá “${d.track.title}”?` : `Delete “${d.track.title}”?`
                ),
            },
            {
              key: 'folder',
              icon: 'folder',
              label: vi ? 'Thư mục' : 'Folder',
              color: SWIPE_COLORS.blue,
              onPress: () => setSheet({ kind: 'group', ids: [d.track.id] }),
            },
          ]}
        >
          <DownloadRow
            meta={d}
            showFolder={group !== 'folder'}
            selecting={selecting}
            checked={picked.has(d.track.id)}
            accent={palette.accent}
            vi={vi}
            onPress={() => {
              if (selecting) toggle(d);
              else if (!swipedRecently()) playTrack(d.track, queue, 0, undefined, undefined, 'collection');
            }}
            onLongPress={() => {
              haptic('medium');
              setSelecting(true);
              setSelected(new Map([[d.track.id, d]]));
            }}
            onMore={() => setActionTrack(d.track)}
            onFolder={() => setSheet({ kind: 'group', ids: [d.track.id] })}
          />
        </SwipeRow>
      );
    }
    const isCollapsed = collapsed.has(sec.key);
    const secBytes = sec.items.reduce((n, d) => n + downloadBytes(d), 0);
    const isFolder = group === 'folder' && sec.key !== UNGROUPED;
    const allOn = selecting && sec.items.every(d => picked.has(d.track.id));
    return (
      <View style={s.secHead}>
        <Tap
          feedback="opacity"
          accessibilityRole="button"
          accessibilityState={{expanded: !isCollapsed}}
          onPress={() => setCollapsed(prev => {
            const next = new Set(prev);
            if (next.has(sec.key)) next.delete(sec.key);
            else next.add(sec.key);
            return next;
          })}
          style={s.secTitleWrap}
          accessibilityLabel={sec.title}
        >
          <Ionicons
            name={isCollapsed ? 'chevron-forward' : 'chevron-down'}
            size={15}
            color={c.text3}
          />
          {group === 'folder' && (
            <Ionicons
              name={isFolder ? 'folder' : 'file-tray-outline'}
              size={16}
              color={isFolder ? palette.accent : c.text3}
            />
          )}
          <Text numberOfLines={1} style={s.secTitle}>
            {sec.title}
          </Text>
          <Text style={s.secMeta}>
            {sec.items.length} · {formatBytes(secBytes)}
          </Text>
        </Tap>
        {selecting ? (
          <Tap
            feedback="opacity"
            accessibilityRole="checkbox"
            accessibilityLabel={sec.title}
            accessibilityState={{checked: allOn}}
            onPress={() => {
              setSelected((p) => {
                const n = new Map(p);
                for (const row of sec.items) {
                  if (allOn) n.delete(row.track.id);
                  else n.set(row.track.id, row);
                }
                return n;
              });
            }}
            style={s.secBtn}
          >
            <Ionicons
              name={
                allOn
                  ? 'checkmark-circle'
                  : 'ellipse-outline'
              }
              size={20}
              color={palette.accent}
            />
          </Tap>
        ) : (
          <>
            <Tap
              feedback="opacity"
              accessibilityRole="button"
              onPress={() => playTrack(queue[0], queue, 0, undefined, undefined, 'collection')}
              style={s.secBtn}
              accessibilityLabel={vi ? `Phát ${sec.title}` : `Play ${sec.title}`}
            >
              <Ionicons name="play-circle" size={24} color={palette.accent} />
            </Tap>
            {isFolder &&
              (nativeMenuAvailable ? (
                <NativeMenu
                  items={folderActions(sec.key).map((a, i) => ({
                    id: a.id,
                    title: a.title,
                    icon: a.icon,
                    destructive: a.destructive,
                    section: i >= 2 ? 1 : 0,
                  }))}
                  onSelect={(id) => setTimeout(() => onFolderAction(sec.key, id), 350)}
                  title={sec.title}
                  label={vi ? 'Tuỳ chọn thư mục' : 'Folder options'}
                  style={s.secBtn}
                >
                  <Ionicons name="ellipsis-horizontal" size={18} color={c.icon} />
                </NativeMenu>
              ) : (
                <Tap
                  feedback="opacity"
                  accessibilityRole="button"
                  onPress={() => setSheet({ kind: 'folderActions', folder: sec.key })}
                  style={s.secBtn}
                  accessibilityLabel={vi ? 'Tuỳ chọn thư mục' : 'Folder options'}
                >
                  <Ionicons name="ellipsis-horizontal" size={18} color={c.icon} />
                </Tap>
              ))}
          </>
        )}
      </View>
    );
  };

  return (
    <View style={{flex: 1}}>
      {selectionBar}
      <Animated.FlatList
        testID="download-list"
        ref={list => { scrollRef.current = (list?.getScrollResponder() ?? null) as ScrollView | null; }}
        style={{flex: 1}}
        data={cells}
        ListHeaderComponent={header}
        keyExtractor={cell => cell.key}
        getItemLayout={(_, index) => layouts[index]}
        renderItem={({item}) => {
          const kind = item.item ? 'song' : 'group';
          return (
            <View style={{ minHeight: heights[kind], justifyContent: 'center' }} onLayout={e => {
              const h = e.nativeEvent.layout.height;
              if (h > heights[kind] + 0.5) setMeasured(prev => {
                const old = prev.key === layoutKey ? prev : heights;
                return h > old[kind] ? { ...old, [kind]: Math.ceil(h) } : old;
              });
            }}>{renderCell({item})}</View>
          );
        }}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{paddingBottom: Math.max(bottomInset, heights.song + 105)}}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      />
      {sp && <PickerSheet {...sp} />}
      {sheet?.kind === 'playlist' && <TrackPlaylistModal tracks={sheet.tracks}
        onClose={() => setSheet(null)} onAdded={endSelect} />}
    </View>
  );
};

// ---- one download ----

const DownloadRow = memo(
  ({
    meta,
    selecting,
    checked,
    accent,
    vi,
    onPress,
    onLongPress,
    onMore,
    onFolder,
    showFolder,
  }: {
    meta: DownloadedTrackMeta;
    showFolder: boolean;
    selecting: boolean;
    checked: boolean;
    accent: string;
    vi: boolean;
    onPress: () => void;
    onLongPress: () => void;
    onMore: () => void;
    onFolder: () => void;
  }) => {
    const c = useUi();
    const s = useThemedStyles(makeStyles);
    const { currentTrack } = useHolySic();
    const t = meta.track;
    const active = currentTrack?.id === t.id && currentTrack.source === t.source;
    const details = [
      t.artist, t.album, meta.qualityLabel, formatBytes(downloadBytes(meta)), showFolder && meta.folder,
    ].filter(Boolean).join(' · ');
    return (
      <View style={[s.row, active && { backgroundColor: accent + '1F' }]}>
        <Tap
          accessibilityRole={selecting ? 'checkbox' : 'button'}
          accessibilityState={selecting ? { checked } : undefined}
          accessibilityLabel={t.title + ' · ' + details}
          feedback="opacity"
          onPress={onPress}
          onLongPress={selecting ? undefined : onLongPress}
          delayLongPress={380}
          style={s.rowMain}
        >
          {selecting && (
            <Ionicons
              name={checked ? 'checkmark-circle' : 'ellipse-outline'}
              size={22}
              color={checked ? accent : c.text3}
            />
          )}
          <ArtworkImage trackId={t.id} source={{ uri: meta.artworkLocalUri || t.artworkUrl }}
            fallbackSeed={t.title} style={s.art} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={2} style={[s.title, active && { color: accent }]}>
              {t.title}
            </Text>
            <Text numberOfLines={2} style={s.sub}>{details}</Text>
          </View>
        </Tap>
        {!selecting && (
          <>
            <Tap
              feedback="opacity"
              accessibilityRole="button"
              onPress={onFolder}
              style={s.rowBtn}
              accessibilityLabel={vi ? 'Xếp vào thư mục' : 'Put in folder'}
            >
              <Ionicons
                name={meta.folder ? 'folder' : 'folder-outline'}
                size={18}
                color={meta.folder ? accent : c.text3}
              />
            </Tap>
            <Tap
              feedback="opacity"
              accessibilityRole="button"
              onPress={onMore}
              style={s.rowBtn}
              accessibilityLabel={vi ? 'Thêm' : 'More'}
            >
              <Ionicons name="ellipsis-horizontal" size={18} color={c.text3} />
            </Tap>
          </>
        )}
      </View>
    );
  }
);
DownloadRow.displayName = 'DownloadRow';

const makeStyles = (c: UiColors) => ({
  summary: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 10 },
  splitHead: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, flexWrap: 'wrap' as const, columnGap: 10 },
  splitTitle: { color: c.text, fontSize: 15, fontWeight: '700' as const },
  splitSub: { color: c.text2, fontSize: 12, marginTop: 2 },
  toolbar: { gap: 8, paddingHorizontal: 14, paddingBottom: 10 },
  tool: {
    minHeight: 44,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    backgroundColor: c.field,
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  toolText: { color: c.text, fontSize: 12.5, fontWeight: '700' as const },
  selBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingLeft: 6,
    paddingRight: 16,
    paddingVertical: 3,
    gap: 5,
  },
  selAll: { fontWeight: '800' as const, fontSize: 13.5 },
  selCount: { flex: 1, color: c.text, fontWeight: '700' as const, fontSize: 13 },
  bulkRow: { gap: 10, paddingHorizontal: 14, paddingBottom: 8, alignItems: 'center' as const },
  hint: { fontSize: 12, paddingHorizontal: 18, paddingBottom: 6, fontWeight: '600' as const },
  secHead: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
  },
  secTitleWrap: {
    minHeight: 44,
    flexWrap: 'wrap' as const,
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    paddingVertical: 4,
  },
  secTitle: { color: c.text, fontSize: 15, fontWeight: '800' as const, flexShrink: 1 },
  secMeta: { color: c.text3, fontSize: 12, fontWeight: '600' as const, flexShrink: 1 },
  secBtn: {
    width: 44,
    height: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  row: {
    flexDirection: 'row' as const, alignItems: 'center' as const,
    paddingLeft: 12, paddingRight: 4, borderRadius: 12,
  },
  rowMain: {
    flex: 1, flexDirection: 'row' as const, alignItems: 'center' as const,
    gap: 11, paddingVertical: 8,
  },
  art: { width: 46, height: 46, borderRadius: 9 },
  title: { color: c.text, fontSize: 14.5, fontWeight: '700' as const },
  sub: { color: c.text2, fontSize: 12.5, marginTop: 3 },
  rowBtn: {
    width: 44,
    height: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
});
