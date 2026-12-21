import {draftAwareDownloadMenu} from '../../services/playback/queueDraftStore';
import {recordingHints} from '../../services/library/recordingHints';
import { confirmAsk } from './confirmAsk';
import { browseFocus } from './browseFocus';
// Library › Đã tải — the songs downloaded *by HolySic* (kept inside the app), managed like files:
// storage used, sort, group (your own folders / artist / album), select many → play, put in a
// folder, add to a playlist, move to "Trên máy" (Local Files) or delete. Device songs added via
// the Files app live in "Trên máy" — the Library header links there separately.

import { Ionicons } from '@expo/vector-icons';
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, Keyboard, Platform, ScrollView, type ScrollViewProps, Text, useWindowDimensions, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { shuffledTracks } from '../../services/library/listeningQueue';
import { currentDownloadCopies, sameAudio } from '../../services/download/downloadRecord';
import {audioRepairSource, AudioIntegrity} from '../../services/download/audioIntegrity';
import { deviceArtwork } from '../../services/audio/devicePlayback';
import { downloadPlaybackTrack, groupDownloads, visibleDownloadGroups, type DownloadGroupMode,
  type DownloadSection } from '../../services/download/downloadGroups';
import { filterDownloaded, indexDownloadedSearch, projectDownloadSelection, toggleDownloadScope,
  type DownloadSelection } from '../../services/download/downloadsScope';
import { foldDeviceText } from '../../services/search/deviceSearch';
import {OfflineHub, OfflineSheet} from '../download/OfflineSheet';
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
import { LibraryViewButton } from './LibraryViewButton';

type SortKey = 'recent' | 'title' | 'artist' | 'size';
type AlbumSort=SortKey|'disc';
type GroupKey = DownloadGroupMode;

export const formatBytes = (b: number) => {
  if (!b || b < 0) return '0 MB';
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(b >= 100 * 1024 ** 2 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
};
const UNGROUPED = '\u0000';

type Action = { copies: readonly DownloadedTrackMeta[]; owner?: DownloadSelection; filtered?: boolean; insideFolder?: string };
type FolderActions = Action & {kind:'folderActions';folder:string};
type Sheet = (Action & { kind: 'group' | 'local' | 'playlist' }) | FolderActions
  | (Action & { kind:'rename'; folder:string; backTo?:FolderActions }) | { kind: 'layout' } | null;
const idsOf = (a: Action) => a.copies.map(d => d.track.id);
const OPEN = new Set<string>();

type DownloadCell = { key: string; section: DownloadSection; item?: DownloadedTrackMeta };

// RN Web Pressable handles Enter but leaves Space to page scrolling for
// role=checkbox. Dispatch through the existing press path exactly once.
const downloadKeys = Platform.OS === 'web' ? {
  ...browseFocus('download-list'),
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== ' ' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    const item = event.target;
    if (!(item instanceof HTMLElement) || !item.matches('[role=checkbox][aria-checked]:not([aria-disabled=true])') || item !== document.activeElement) return;
    event.preventDefault();
    if (!event.repeat) item.click();
  },
} : {};

export const DownloadsManager: React.FC<{
  query: string;
  onChoosingChange: (active: boolean) => void;
  scrollRef: React.RefObject<ScrollView | null>;
  onScroll: ScrollViewProps['onScroll'];
  bottomInset: number;
}> = ({ query, onChoosingChange, scrollRef, onScroll, bottomInset }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const {
    prefs,
    palette,
    ambient,
    isOnline,
    activeTab,
    downloads,
    playTrack,
    setActionTrack,
    removeDownloads,
    setDownloadsFolder,
    moveDownloadsToLocal,
    showToast,
    haptic,
    setActiveTab,
    addToQueue,updatePrefs,
  } = useHolySic();
  const vi = prefs.language === 'vi';
  const group=prefs.downloadGrouping;
  const currentSort:AlbumSort=group==='album'?prefs.downloadAlbumSort:prefs.downloadSort;
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const filterKey = foldDeviceText(query);
  const filtered = !!filterKey;
  const [filterCollapsed, setFilterCollapsed] = useState({ key: '', keys: OPEN });
  useEffect(() => {
    setFilterCollapsed(prev => prev.key && prev.key !== filterKey ? { key: '', keys: OPEN } : prev);
  }, [filterKey]);
  const closedGroups = filtered ? (filterCollapsed.key === filterKey ? filterCollapsed.keys : OPEN) : collapsed;
  const toggleGroup = (key: string) => {
    const toggle = (prev: Set<string>) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    };
    if (filtered) setFilterCollapsed(prev => ({
      key: filterKey, keys: toggle(prev.key === filterKey ? prev.keys : OPEN),
    }));
    else setCollapsed(toggle);
  };
  const [selecting, setSelecting] = useState(false);
  const [repairOpen,setRepairOpen]=useState(false);
  const damaged=useSyncExternalStore(AudioIntegrity.subscribe,AudioIntegrity.entries,AudioIntegrity.entries);
  const repairable=useMemo(()=>damaged.filter(meta=>{
    if(downloads[meta.track.id])return false;
    if(!filterKey)return true;
    const hay=foldDeviceText([meta.track.title,meta.track.artist,meta.track.album,meta.track.releaseYear,meta.folder].filter(Boolean).join(' '));
    return filterKey.split(/\s+/).every(word=>hay.includes(word));
  }),[damaged,downloads,filterKey]);
  useLayoutEffect(() => {
    if (!selecting) return;
    onChoosingChange(true);
    return () => onChoosingChange(false);
  }, [selecting, onChoosingChange]);
  const [selected, setSelected] = useState(new Map<string, DownloadedTrackMeta>());
  const [sheet, setSheet] = useState<Sheet>(null);
  const shownSheet=useRef<Sheet>(null);
  shownSheet.current=sheet;
  const [busy, setBusy] = useState(false);
  const [offline,setOffline]=useState<{action:Action;history:boolean}|null>(null);
  const live = useRef({ downloads, selected, filtered });
  live.current = { downloads, selected, filtered };
  const folderRequest = useRef<Sheet>(null);
  const layoutOpener=useRef<View>(null);
  const folderOpener=useRef<View>(null);
  const playlistOpener=useRef<View>(null);
  const returnPickerFocus=useRef<View|null>(null);
  const folderDoors=useRef(new Map<string,View>());
  const returnFolder=useRef<string|undefined>(undefined);
  const layoutVisible=sheet?.kind==='layout'&&activeTab==='library';
  useLayoutEffect(()=>{
    if(activeTab!=='library'){
      if(sheet?.kind==='layout'||sheet?.kind==='folderActions'||sheet?.kind==='rename')setSheet(null);
      returnPickerFocus.current=null;
      returnFolder.current=undefined;
      return;
    }
    const folder=returnFolder.current;
    if(sheet||(!returnPickerFocus.current&&!folder)||Platform.OS!=='web')return;
    const node=returnPickerFocus.current as unknown as HTMLElement|null;
    returnPickerFocus.current=null;
    returnFolder.current=undefined;
    const frame=requestAnimationFrame(()=>{
      const door=folder?(folderDoors.current.get(folder) as unknown as HTMLElement|null):node;
      if(door?.isConnected)door.focus({preventScroll:true});
      else if(folder)document.querySelector<HTMLElement>('[data-testid="library-search"]')?.focus({preventScroll:true});
    });
    return ()=>cancelAnimationFrame(frame);
  },[activeTab,sheet]);
  const closeLayout=()=>{
    if(Platform.OS==='web')returnPickerFocus.current=layoutOpener.current;
    setSheet(old=>old?.kind==='layout'?null:old);
  };
  const closePicker=()=>{
    if(sheet?.kind==='rename'&&sheet.backTo){setSheet(sheet.backTo);return;}
    if(Platform.OS==='web'&&sheet?.kind==='folderActions')returnFolder.current=sheet.folder;
    if(Platform.OS==='web'&&sheet&&'owner' in sheet&&sheet.owner){
      if(sheet.kind==='group')returnPickerFocus.current=folderOpener.current;
      if(sheet.kind==='playlist')returnPickerFocus.current=playlistOpener.current;
    }
    setSheet(null);
  };
  const setSort=(v:AlbumSort)=>{
    if(group==='album')updatePrefs({downloadAlbumSort:v});
    else if(v!=='disc')updatePrefs({downloadSort:v});
  };
  const setGroup = (v: GroupKey) => {
    if (v !== group) {
      setCollapsed(new Set());
      setFilterCollapsed({ key: '', keys: OPEN });
    }
    updatePrefs({downloadGrouping:v});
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
    if (currentSort==='recent'||currentSort==='disc') list.sort((a, b) => b.downloadedAt - a.downloadedAt);
    else if (currentSort==='title') list.sort((a, b) => a.track.title.localeCompare(b.track.title));
    else if (currentSort==='artist')
      list.sort(
        (a, b) =>
          a.track.artist.localeCompare(b.track.artist) || a.track.title.localeCompare(b.track.title)
      );
    else list.sort((a, b) => downloadBytes(b) - downloadBytes(a));
    return list;
  }, [all,currentSort]);

  const hints=useMemo(()=>recordingHints(all.map(d=>d.track)),[all]);
  const searchIndex = useMemo(() => indexDownloadedSearch(all), [all]);
  const results = useMemo(() => filterDownloaded(sorted, searchIndex, filterKey), [sorted, searchIndex, filterKey]);
  const resultBytes = useMemo(() => filtered ? results.reduce((n, d) => n + downloadBytes(d), 0) : totalBytes,
    [results, filtered, totalBytes]);

  const groups=useMemo(()=>groupDownloads(sorted,group,vi,currentSort==='disc'),[sorted,group,vi,currentSort]);
  const sections=useMemo(()=>filtered?visibleDownloadGroups(groups,results):groups,[filtered,groups,results]);

  // Virtualize rows, not albums. Section actions are fenced to the
  // complete or filtered on-device set, not just the mounted window.
  const cells = useMemo(() => {
    const rows: DownloadCell[] = [];
    for (const section of sections) {
      if (section.title) rows.push({ key: 'section:' + section.key, section });
      if (section.title && closedGroups.has(section.key)) continue;
      for (const item of section.items) {
        const key = JSON.stringify(['song', item.track.id, item.audioCopy ?? item.downloadedAt, section.key]);
        rows.push({ key, section, item });
      }
    }
    return rows;
  }, [sections, closedGroups]);
  // Without getItemLayout the web list's "end" is just the end of the
  // mounted window. Measure the two row kinds independently, allowing either
  // to grow for large text. Never infer the queue size from rendered rows.
  const { width, height, fontScale } = useWindowDimensions();
  const shortLandscape = width >= 520 && height < 390 && width >= height * 1.35;
  const layoutKey = [width, fontScale, shortLandscape, selecting, group, vi].join(':');
  const [headerHeight, setHeaderHeight] = useState(0);
  const [measured, setMeasured] = useState({ key: '', song: 62, group: 58 });
  const heights = measured.key === layoutKey ? measured : { key: layoutKey, song: shortLandscape ? 52 : 62, group: 58 };
  const layouts = useMemo(() => {
    let offset = selecting ? 0 : headerHeight;
    return cells.map((cell, index) => {
      const length = cell.item ? heights.song : heights.group;
      const frame = { index, length, offset };
      offset += length;
      return frame;
    });
  }, [cells, selecting, headerHeight, heights.song, heights.group]);
  // Play and Add to playlist must follow the order the listener just
  // checked, including verified multi-disc releases, not raw download age.
  // Use every matching section, never the mounted rows or a hidden pick.
  const { matching: chosen, hidden } = useMemo(() => projectDownloadSelection(sorted,
    selected.size && group !== 'none' ? sections.flatMap(s => s.items) : results, selected),
    [sorted, sections, results, selected, group]);
  const compactTools = shortLandscape || width < 480 || fontScale > 1.3;
  const compactSummary = shortLandscape || fontScale > 1.25;
  const compactBrowse = shortLandscape || width < 360 || fontScale > 1.3;
  const coverAction = useDownloadCovers(selecting ? chosen : results,
    shortLandscape || (!selecting && results.length > 0 && (width < 525 || fontScale > 1.25)) || (selecting && compactTools));
  const picked = useMemo(() => new Set(chosen.map(d => d.track.id)), [chosen]);
  const chosenBytes = chosen.reduce((n, d) => n + downloadBytes(d), 0);
  const selection: Action = { copies: chosen, owner: selected, filtered };
  const fullSelection = results.length > 0 && chosen.length === results.length;
  const allAction = fullSelection ? (filtered ? (vi ? 'Bỏ chọn kết quả' : 'Deselect results') : (vi ? 'Bỏ chọn' : 'None'))
    : (filtered ? (vi ? 'Chọn mọi kết quả' : 'Select results') : (vi ? 'Chọn tất cả' : 'All'));

  const closeSelection = () => {
    setSelecting(false);
    setSelected(new Map());
  };
  const finish = (action: Action) => {
    if (!action.owner) return;
    if (!action.filtered && !live.current.filtered && live.current.selected === action.owner) {
      closeSelection();
      return;
    }
    // Successful operations consume only the chosen results. Never erase picks
    // that were hidden by the filter, or replace a newer file after closing a sheet.
    setSelected(prev => {
      const next = new Map(prev);
      for (const row of action.copies) {
        if (sameAudio(prev.get(row.track.id), row)) next.delete(row.track.id);
      }
      return next;
    });
  };
  const unavailable = () => showToast(vi
    ? 'Bản tải đã thay đổi. Chọn lại bài cần thao tác.'
    : 'Downloads changed. Select the copies again.');
  const currentCopies = (action: Action) => {
    const copies = currentDownloadCopies(live.current.downloads, idsOf(action), action.copies, action.insideFolder);
    if (!copies?.length) unavailable();
    return copies;
  };
  const playbackTracks=(action:Action)=>{
    const copies=currentCopies(action);
    return copies?.map(downloadPlaybackTrack).filter((track):track is Track=>!!track);
  };
  const playCopies=(action:Action,startId?:string,shuffle=false)=>{
    const tracks=playbackTracks(action);
    if(!tracks?.length){
      if(tracks)unavailable();
      return;
    }
    const queue=shuffle?shuffledTracks(tracks):tracks;
    const track=startId?queue.find(t=>t.id===startId):queue[0];
    if(!track){unavailable();return;}
    void playTrack(track,queue,0,undefined,undefined,'collection')
      .then(outcome=>{if(outcome==='started')finish(action);});
  };
  const askDelete = (action: Action, label?: string) => {
    const bytes = action.copies.reduce((n, d) => n + downloadBytes(d), 0);
    const count = action.copies.length;
    if (!count) return;
    const first=action.copies[0].track;
    const edition=count===1?hints.get(first.id):undefined;
    const identity=edition?[first.title,edition,first.artist].join(' · ')+'\n':'';
    confirmAsk(
      label || (vi ? `Xoá ${count} bản tải?` : `Delete ${count} download${count === 1 ? '' : 's'}?`),
      identity+(vi
        ? `Bỏ ${formatBytes(bytes)} khỏi bản tải. Bài vẫn còn trong playlist.`
        : `Removes ${formatBytes(bytes)} from downloads. Songs stay in your playlists.`),
      vi ? 'Xoá' : 'Delete',
      vi ? 'Huỷ' : 'Cancel',
      () => { void removeDownloads(idsOf(action), action.copies, action.insideFolder).then(ok => { if (ok) finish(action); }); }
    );
  };
  const saveFolder = async (action: Action, name: string | null, modal?: Sheet) => {
    if (modal && folderRequest.current === modal) return;
    if (modal) folderRequest.current = modal;
    try {
      if (await setDownloadsFolder(idsOf(action), name, action.copies, action.insideFolder)) {
        if (modal && shownSheet.current===modal) {
          if(Platform.OS==='web'&&modal.kind==='rename'&&modal.backTo&&name?.trim())returnFolder.current=name.trim();
          setSheet(old=>old===modal?null:old);
        }
        finish(action);
      }
    } finally {
      if (modal && folderRequest.current === modal) folderRequest.current = null;
    }
  };

  const SORT_LABEL:Record<AlbumSort,string>={
    disc:vi?'Thứ tự đĩa':'Disc and track order',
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
  const SORTS:AlbumSort[]=group==='album'?['disc','recent','title','artist','size']:['recent','title','artist','size'];
  const GROUPS: GroupKey[] = ['folder', 'artist', 'album', 'none'];
  const layoutTitle=vi?'Cách xem':'View options';
  const shortSort=currentSort==='disc'?(vi?'Theo đĩa':'Disc order'):SORT_LABEL[currentSort];
  const count = filtered
    ? results.length + (vi ? ' kết quả' : results.length === 1 ? ' result' : ' results')
    : all.length + (vi ? ' bài' : all.length === 1 ? ' song' : ' songs');
  const storage = count + (results.length || !filtered ? ' · ' + formatBytes(resultBytes) : '');
  const artStorage = !filtered && artBytes > 0
    ? (vi ? 'Gồm ảnh bìa' : 'Includes covers') + ' · ' + formatBytes(artBytes)
    : '';
  const offlineActionLabel = isOnline
    ? (vi ? 'Bổ sung lời, bìa và MV' : 'Add lyrics, artwork and videos')
    : (vi ? 'Xem lời, bìa và MV đã lưu' : 'View saved lyrics, artwork and videos');
  const sortTitle=vi?'Sắp xếp bài':'Sort songs';
  const groupTitle=vi?'Nhóm theo':'Group by';
  const sortIcons:Record<AlbumSort,PickerItem['icon']>={disc:'disc-outline',recent:'time-outline',title:'text-outline',
    artist:'person-outline',size:'pie-chart-outline'};
  const groupIcons:Record<GroupKey,NonNullable<PickerItem['icon']>>={folder:'folder-outline',artist:'people-outline',
    album:'albums-outline',none:'list-outline'};


  // ---- sheets ----
  const sheetProps = (): React.ComponentProps<typeof PickerSheet> | null => {
    if (!sheet || sheet.kind === 'playlist') return null;
    const base = {
      visible: true,
      closeLabel: vi ? 'Đóng' : 'Close',
      accent: palette.accent,
      onAccent: palette.onAccent,
      onClose: closePicker,
      still: ambient.reduceMotion || ambient.lowPower,
    };
    if(sheet.kind==='layout')return layoutVisible?{
      ...base,title:layoutTitle,onClose:closeLayout,wrapItems:true,navigateChoices:true,
      message:shortLandscape?[storage,artStorage].filter(Boolean).join(' · '):undefined,
      testID:'download-view-options',
      items:[
        ...GROUPS.map(key=>({key:'group:'+key,label:GROUP_LABEL[key],section:groupTitle,
          icon:groupIcons[key],selected:group===key})),
        ...SORTS.map(key=>({key:'sort:'+key,label:SORT_LABEL[key],section:sortTitle,
          icon:sortIcons[key],selected:currentSort===key,
          sub:key==='disc'?(vi?'Album thiếu số bài thì xếp mới tải trước.'
            :'Albums without complete positions show newest downloads first.'):undefined})),
      ],
      onPick:key=>{
        const groupChoice=GROUPS.find(g=>key==='group:'+g);
        const sortChoice=SORTS.find(v=>key==='sort:'+v);
        if(groupChoice)setGroup(groupChoice);
        else if(sortChoice)setSort(sortChoice);
        else return;
        closeLayout();
      },
    }:null;
    if (sheet.kind === 'group') {
      const cur = sheet.copies.length === 1 ? sheet.copies[0].folder : undefined;
      const items: PickerItem[] = folders.map((f) => ({
        key: f,
        label: f,
        sub: `${all.filter((d) => d.folder === f).length} ${vi ? 'bài' : 'songs'}`,
        icon: 'folder',
        selected: cur === f,
      }));
      if (sheet.copies.some(d => d.folder))
        items.push({
          key: UNGROUPED,
          label: vi ? 'Bỏ khỏi thư mục' : 'Take out of folder',
          icon: 'folder-open-outline',
        });
      return {
        ...base,
        title: vi
          ? `Xếp ${sheet.copies.length} bài vào thư mục`
          : `Put ${sheet.copies.length} in a folder`,
        message: vi
          ? 'Chỉ sắp xếp trong HolySic. Tệp nhạc không di chuyển.'
          : 'Groups songs in HolySic without moving the files.',
        items,
        newLabel: vi ? 'Tạo' : 'Create',
        newPlaceholder: vi ? 'Thư mục mới…' : 'New folder…',
        onNew: (name) => { void saveFolder(sheet, name, sheet); },
        onPick: (k) => { void saveFolder(sheet, k === UNGROUPED ? null : k, sheet); },
      };
    }
    if (sheet.kind === 'local') {
      const run = async (dir: string) => {
        setSheet(null);
        setBusy(true);
        try {
          // The storage owner reports final results, including partial moves.
          const n = await moveDownloadsToLocal(idsOf(sheet), dir, sheet.copies, sheet.insideFolder);
          if (n === sheet.copies.length) finish(sheet);
        } catch {
          showToast(vi ? 'Không chuyển được tệp. Thử lại sau.' : 'Could not move files. Try again later.');
        } finally {
          setBusy(false);
        }
      };
      return {
        ...base,
        title: vi
          ? `Chuyển ${sheet.copies.length} bài sang Trên máy`
          : `Move ${sheet.copies.length} to Local Files`,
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
            if (!currentCopies(sheet)?.length) return;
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
      return {
        ...base,
        title: vi ? 'Đổi tên thư mục' : 'Rename folder',
        back:!!sheet.backTo,
        closeLabel:sheet.backTo?(vi?'Về tuỳ chọn thư mục':'Back to folder options'):base.closeLabel,
        message:vi?`Đổi tên cho ${sheet.copies.length} bản tải trong thư mục. Tệp nhạc giữ nguyên.`:
          `Renames the folder for ${sheet.copies.length} downloads. The music files stay where they are.`,
        items: [],
        initialText: sheet.folder,
        newLabel: vi ? 'Lưu' : 'Save',
        newPlaceholder: vi ? 'Tên thư mục' : 'Folder name',
        onNew: (name) => { void saveFolder(sheet, name, sheet); },
        onPick: () => {},
      };
    }
    // folder actions (web; iOS uses the native menu)
    if (sheet.kind !== 'folderActions') return null;
    const f = sheet.folder;
    return {
      ...base,
      title: f,
      message: vi ? `Áp dụng cho cả thư mục · ${sheet.copies.length} bản tải`
        : `Applies to the entire folder · ${sheet.copies.length} downloads`,
      navigateChoices:true,
      items: folderActions().map((a) => ({
        key: a.id,
        label: a.title,
        icon: a.ion,
        danger: a.destructive,
      })),
      onPick: (k) => {
        if(k==='rename'){
          setSheet({...sheet,kind:'rename',backTo:sheet});
          return;
        }
        closePicker();
        onFolderAction(f,k,sheet);
      },
    };
  };

  const folderActions = () =>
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
  const entireFolder = (f: string): Action => ({ copies: all.filter(d => d.folder === f), insideFolder: f });
  const onFolderAction = (f: string, id: string, action: Action) => {
    if (!action.copies.length) return;
    if (id === 'rename') setSheet({ ...action, kind: 'rename', folder: f });
    else if (id === 'local') setSheet({ ...action, kind: 'local' });
    else if (id === 'ungroup') void saveFolder(action, null);
    else if (id === 'delete') askDelete(action, vi
      ? `Xoá cả thư mục “${f}” · ${action.copies.length} bản tải?`
      : `Delete all ${action.copies.length} downloads in “${f}”?`);
  };

  const hub=<OfflineHub compact={compactSummary} empty={!results.length} vi={vi}
    onPress={history=>{Keyboard.dismiss();setOffline({action:{copies:results,filtered},history})}}/>;
  const repairCard=!selecting&&repairable.length>0?<View style={s.repairCard}>
        <Tap testID="damaged-downloads" accessibilityRole="button" accessibilityState={{expanded:repairOpen}}
          style={s.repairRow} onPress={()=>setRepairOpen(open=>!open)}>
          <Ionicons name="alert-circle-outline" size={19} color={palette.accent}/>
          <Text style={s.repairLabel}>{vi
            ? repairable.length+' bản tải cần kiểm tra'
            : repairable.length+' audio file'+(repairable.length===1?' needs':'s need')+' attention'}</Text>
          <Ionicons name={repairOpen?'chevron-up':'chevron-down'} size={17} color={c.text2}/>
        </Tap>
        {repairOpen&&<View>
          <Text style={s.repairHint}>{isOnline?
            (vi?'Chọn bài để xem lựa chọn tải lại đúng nguồn.':'Choose a song to review options for its original source.'):
            (vi?'Kết nối mạng để tải lại. Những bài tải đủ vẫn phát được.':'Connect to restore. Complete downloads still play.')}</Text>
          {repairable.map(meta=>{
            const known=audioRepairSource(meta.track,prefs.enabledModules);
            return <Tap key={meta.audioCopy} testID={'repair-download-'+meta.track.id} accessibilityRole="button"
              style={s.repairRow} accessibilityLabel={(vi?'Xem bản tải ':'Review download ')+meta.track.title}
              onPress={()=>{
                const current=AudioIntegrity.find(meta.track.id);
                if(!current||live.current.downloads[meta.track.id]||!sameAudio(meta,current)){unavailable();return;}
                setActionTrack(current.track);
              }}>
              <View style={s.repairName}>
                <Text style={s.repairLabel}>{meta.track.title}</Text>
                <Text style={s.repairHint}>{[meta.track.artist,meta.track.album,meta.track.releaseYear].filter(Boolean).join(' · ')}</Text>
                {isOnline&&!known&&<Text style={s.repairHint}>{vi?'Chưa có nguồn đúng bản':'No exact source available'}</Text>}
              </View>
              <Ionicons name="chevron-forward" size={17} color={c.text2}/>
            </Tap>;
          })}
        </View>}
    </View>:null;
  const summary = (
    <View style={[s.summary,shortLandscape&&s.shortSummary]}>
      <View testID="download-summary" style={[s.hubLine,shortLandscape&&s.shortHubLine]}>
        <View style={s.splitHead}>
          <Text style={s.splitTitle} numberOfLines={shortLandscape ? 1 : undefined}
            accessibilityLabel={shortLandscape ? [storage,artStorage].filter(Boolean).join('. ') : undefined}>
            {shortLandscape ? count : storage}
          </Text>
          {!shortLandscape && !!artStorage && <Text style={s.splitSub}>{artStorage}</Text>}
        </View>
        {hub}
        {coverAction}
      </View>
    </View>
  );
  const empty = filtered ? (
    <View style={s.noMatches}>
      <Text accessibilityLiveRegion="polite" style={s.splitTitle}>
        {repairable.length?(vi?'Không có bản phát được trong kết quả này':'No playable copies in these results'):
          vi?'Không tìm thấy trong Đã tải':'No matching downloads'}
      </Text>
      <Text style={s.noMatchesHint}>{vi ? 'Thử tên bài, nghệ sĩ, album hoặc thư mục khác.'
        : 'Try a different song, artist, album or folder.'}</Text>
    </View>
  ) : (
    <EmptyState icon="cloud-download-outline" accent={palette.accent}
      title={repairable.length?(vi?'Chưa có bài tải phát được':'No playable downloads'):(vi?'Chưa tải phần nhạc':'No downloaded audio yet')}
      message={repairable.length?(vi?'Xem mục cần kiểm tra phía trên. Nhạc chỉ phát khi tệp đã tải đủ.':'Review the affected download above. Audio only plays after the file is complete.'):
        vi ? 'Mở menu ⋯ của một bài hát và chọn “Tải xuống để nghe offline”.'
        : 'Open a song’s ⋯ menu and choose “Download for offline”.'}
      actionLabel={vi ? 'Tìm nhạc' : 'Find music'} actionIcon="search" onAction={() => setActiveTab('search')} />
  );

  const sp = sheetProps();
  const header = selecting ? null : !results.length ? <>{hub}{repairCard&&<View style={s.onlyRepair}>{repairCard}</View>}{coverAction}</> : (
    <View onLayout={e => {
      const h = e.nativeEvent.layout.height;
      if (h > 0 && h !== headerHeight) setHeaderHeight(h);
    }}>
      <View style={shortLandscape?s.shortHeader:undefined}>
      {summary}
      <View testID="download-tools" style={[s.toolbar,shortLandscape&&s.shortToolbar]}>
        <Tap
          accessibilityRole="button"
          disabled={!results.length}
          onPress={() => setSelecting(true)}
          style={[s.tool,s.lightTool,compactBrowse&&s.shortIconTool]}
          accessibilityLabel={vi ? 'Chọn bài tải' : 'Select downloads'}
        >
          <Ionicons name="checkmark-circle-outline" size={19} color={c.icon} />
          {!compactBrowse&&<Text style={s.toolText}>{vi ? 'Chọn' : 'Select'}</Text>}
        </Tap>
        <LibraryViewButton ref={layoutOpener} testID="download-view-launcher"
          onPress={()=>{Keyboard.dismiss();setSheet({kind:'layout'});}}
          style={[s.tool,s.layoutTool,shortLandscape&&s.shortViewTool]}
          label={layoutTitle} primary={GROUP_LABEL[group]} detail={SORT_LABEL[currentSort]}
          compactCaption={shortLandscape?shortSort:undefined} icon={groupIcons[group]}
          expanded={layoutVisible}/>
        <Tap
          disabled={!results.length}
          onPress={()=>playCopies({copies:results},undefined,true)}
          style={[s.tool,s.lightTool,compactBrowse&&s.shortIconTool]}
          accessibilityRole="button"
          accessibilityLabel={filtered ? (vi ? 'Trộn kết quả' : 'Shuffle results') : (vi ? 'Trộn bài tải' : 'Shuffle downloads')}
        >
          <Ionicons name="shuffle" size={19} color={c.icon} />
          {!compactBrowse&&<Text style={s.toolText}>{vi ? 'Trộn' : 'Shuffle'}</Text>}
        </Tap>
      </View>
      </View>
      {repairCard&&<View style={s.onlyRepair}>{repairCard}</View>}
    </View>
  );
  // Keep the selection tools in reach even when entering via long press
  // hundreds of songs down. All destructive actions start with a selection.
  const countText = chosen.length + (vi ? ' đã chọn' : ' selected');
  const selectionLabel = countText + (chosen.length ? ' · ' + formatBytes(chosenBytes) : '');
  const excluded = vi ? `${hidden} đã chọn ngoài kết quả · Không áp dụng thao tác`
    : `${hidden} selected outside results · Actions don’t include them`;
  const movingLabel = vi ? 'Đang chuyển tệp…' : 'Moving files…';
  const actionStyle = [s.tool, compactTools && s.selectionTool];
  const selectionBar = selecting ? (
    <View testID="download-selection" style={shortLandscape && s.selectionStrip}>
      <View style={[s.selBar, shortLandscape && s.stripSummary]}>
        <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Xong' : 'Done'}
          feedback="opacity" onPress={closeSelection} style={s.secBtn}>
          <Ionicons name="close" size={22} color={c.icon} />
        </Tap>
        <Text style={s.selCount} accessibilityLiveRegion="polite"
          accessibilityLabel={shortLandscape && busy ? movingLabel + ' · ' + selectionLabel : selectionLabel}
          numberOfLines={shortLandscape ? 1 : undefined}>
          {shortLandscape ? (busy ? movingLabel : countText) : selectionLabel}
        </Text>
        {hidden > 0 && shortLandscape && <Text testID="download-hidden-picks" accessibilityLiveRegion="polite"
          accessibilityLabel={excluded} numberOfLines={1} style={s.stripHidden}>
          {hidden}{vi ? ' ẩn' : ' hidden'}
        </Text>}
        {results.length > 0 && <Tap feedback="opacity" accessibilityRole="button"
          accessibilityLabel={allAction} style={shortLandscape ? s.secBtn : s.selAllButton}
          onPress={() => setSelected(prev => toggleDownloadScope(prev, results))}>
          {shortLandscape ?
            <Ionicons name={fullSelection ? 'checkbox' : 'checkmark-done-outline'} size={21} color={c.icon} /> :
            <Text style={[s.selAll, {color: palette.accent}]}>{allAction}</Text>}
        </Tap>}
      </View>
      {hidden > 0 && !shortLandscape && <Text testID="download-hidden-picks" style={s.selectionHint} accessibilityLiveRegion="polite">
        {excluded}
      </Text>}
      {(chosen.length > 0 || coverAction) && (
        <View style={[s.bulkRow, compactTools && s.compactTools, shortLandscape && s.stripTools]}>
          {chosen.length > 0 && <>
            <Tap
              accessibilityRole="button"
              accessibilityLabel={vi ? 'Phát' : 'Play'}
              onPress={() => playCopies(selection)}
              style={[...actionStyle, { backgroundColor: palette.accent }]}
            >
              <Ionicons name="play" size={compactTools ? 19 : 15} color={palette.onAccent} />
              {!compactTools && <Text style={[s.toolText, { color: palette.onAccent }]}>{vi ? 'Phát' : 'Play'}</Text>}
            </Tap>
            <Tap testID="offline-add" accessibilityRole="button" accessibilityLabel={offlineActionLabel}
              onPress={()=>{Keyboard.dismiss();setOffline({action:selection,history:false})}} style={actionStyle}>
              <Ionicons name={isOnline?'download-outline':'file-tray-outline'} size={compactTools?20:15} color={c.icon}/>
              {!compactTools&&<Text style={s.toolText}>{isOnline ? (vi?'Bổ sung':'Add extras') : (vi?'Phần đã lưu':'Saved extras')}</Text>}
            </Tap>
            <Tap ref={folderOpener} accessibilityRole="button" accessibilityLabel={vi ? 'Vào thư mục' : 'To folder'}
              onPress={() => { Keyboard.dismiss(); setSheet({ kind: 'group', ...selection }); }} style={actionStyle}>
              <Ionicons name="folder-outline" size={compactTools ? 19 : 15} color={c.icon} />
              {!compactTools && <Text style={s.toolText}>{vi ? 'Thư mục' : 'Folder'}</Text>}
            </Tap>
            <Tap ref={playlistOpener} accessibilityRole="button" accessibilityLabel={vi ? 'Vào playlist' : 'To playlist'}
              onPress={() => { Keyboard.dismiss(); setSheet({ kind: 'playlist', ...selection }); }} style={actionStyle}>
              <Ionicons name="add-circle-outline" size={compactTools ? 20 : 15} color={c.icon} />
              {!compactTools && <Text style={s.toolText}>Playlist</Text>}
            </Tap>
            {Platform.OS !== 'web' && (
              <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Sang Trên máy' : 'To Local Files'}
                disabled={busy} onPress={() => setSheet({ kind: 'local', ...selection })} style={actionStyle}>
                <Ionicons name="phone-portrait-outline" size={compactTools ? 19 : 15} color={c.icon} />
                {!compactTools && <Text style={s.toolText}>{vi ? 'Sang Trên máy' : 'To Local Files'}</Text>}
              </Tap>
            )}
            <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Xoá' : 'Delete'}
              disabled={busy} onPress={() => askDelete(selection)} style={actionStyle}>
              <Ionicons name="trash-outline" size={compactTools ? 19 : 15} color={c.danger} />
              {!compactTools && <Text style={[s.toolText, { color: c.danger }]}>{vi ? 'Xoá' : 'Delete'}</Text>}
            </Tap>
          </>}
          {coverAction}
        </View>
      )}
      {busy && !shortLandscape && (
        <Text style={[s.hint, { color: palette.accent }]}>
          {movingLabel}
        </Text>
      )}
    </View>
  ) : null;
  const renderCell = ({item: {section: sec, item: d}}: {item: DownloadCell}) => {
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
              onPress:()=>{
                const next=playbackTracks({copies:[d]})?.[0];
                if(next)addToQueue(next,true);
              },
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
                  { copies: [d] },
                  vi ? `Xoá “${d.track.title}”?` : `Delete “${d.track.title}”?`
                ),
            },
            {
              key: 'folder',
              icon: 'folder',
              label: vi ? 'Thư mục' : 'Folder',
              color: SWIPE_COLORS.blue,
              onPress: () => setSheet({ kind: 'group', copies: [d] }),
            },
          ]}
        >
          <DownloadRow
            meta={d} edition={hints.get(d.track.id)}
            showFolder={group !== 'folder'}
            shortLandscape={shortLandscape}
            selecting={selecting}
            checked={picked.has(d.track.id)}
            accent={palette.accent}
            vi={vi}
            onPress={() => {
              if (selecting) setSelected(prev => toggleDownloadScope(prev, [d]));
              else if (!swipedRecently())
                playCopies({copies:sec.kind==='unknown-album'?[d]:sec.play},d.track.id);
            }}
            onLongPress={() => {
              haptic('medium');
              setSelecting(true);
              setSelected(new Map([[d.track.id, d]]));
            }}
            onMore={() => setActionTrack(draftAwareDownloadMenu(d))}
            onFolder={() => setSheet({ kind: 'group', copies: [d] })}
          />
        </SwipeRow>
      );
    }
    const isCollapsed = closedGroups.has(sec.key);
    const secBytes = sec.items.reduce((n, d) => n + downloadBytes(d), 0);
    const isFolder=!!sec.folder;
    const isAlbum=sec.kind==='album';
    const jacket=sec.items[0];
    const sectionLabel=sec.detail?sec.title+' · '+sec.detail:sec.title;
    const marked = selecting ? sec.items.filter(d => picked.has(d.track.id)).length : 0;
    const allOn = marked === sec.items.length;
    const groupChecked = marked > 0 && !allOn ? 'mixed' : allOn;
    return (
      <View style={[s.secHead,shortLandscape&&s.shortSection]}>
        <Tap
          feedback="opacity"
          accessibilityRole="button"
          accessibilityState={{expanded: !isCollapsed}}
          aria-expanded={!isCollapsed}
          onPress={() => toggleGroup(sec.key)}
          style={s.secTitleWrap}
          accessibilityLabel={sectionLabel}
        >
          <Ionicons
            name={isCollapsed ? 'chevron-forward' : 'chevron-down'}
            size={15}
            color={c.text3}
          />
          {group==='folder'&&<Ionicons name={isFolder?'folder':'file-tray-outline'} size={16}
            color={isFolder?palette.accent:c.text3}/>}
          {isAlbum&&<ArtworkImage trackId={jacket.track.id}
            source={{uri:deviceArtwork(jacket.track,jacket.artworkLocalUri)}} fallbackSeed={sec.title} style={s.albumArt}/>}
          <View style={[s.secNames,shortLandscape&&{flexDirection:'row',alignItems:'center',gap:9}]}>
            <Text numberOfLines={shortLandscape?1:2} style={s.secTitle}>{sec.title}</Text>
            {!shortLandscape && sec.detail && <Text numberOfLines={2} style={s.secDetail}>{sec.detail}</Text>}
            <Text numberOfLines={1} style={s.secMeta}>
              {shortLandscape && sec.detail ? sec.detail + ' · ' : ''}{sec.items.length} · {formatBytes(secBytes)}
            </Text>
          </View>
        </Tap>
        {selecting ? (
          <Tap
            feedback="opacity"
            accessibilityRole="checkbox"
            accessibilityLabel={sectionLabel}
            accessibilityState={{checked: groupChecked}}
            aria-checked={groupChecked}
            onPress={() => setSelected(prev => toggleDownloadScope(prev, sec.items))}
            style={s.secBtn}
          >
            <Ionicons
              name={
                allOn
                  ? 'checkmark-circle'
                  : marked ? 'remove-circle-outline' : 'ellipse-outline'
              }
              size={20}
              color={palette.accent}
            />
          </Tap>
        ) : (
          <>
            {sec.kind!=='unknown-album'&&<Tap
              feedback="opacity"
              accessibilityRole="button"
              onPress={()=>playCopies({copies:sec.play,insideFolder:sec.folder})}
              style={s.secBtn}
              accessibilityHint={sec.discOrder?(vi?'Phát theo thứ tự đĩa và số bài':'Plays in disc and track order'):undefined}
              accessibilityLabel={filtered ? (vi ? `Phát kết quả trong ${sectionLabel}` : `Play results in ${sectionLabel}`)
                : (vi ? `Phát ${sectionLabel}` : `Play ${sectionLabel}`)}
            >
              <Ionicons name="play-circle" size={24} color={palette.accent} />
            </Tap>}
            {isFolder &&
              (nativeMenuAvailable ? (
                <NativeMenu
                  items={folderActions().map((a, i) => ({
                    id: a.id,
                    title: a.title,
                    icon: a.icon,
                    destructive: a.destructive,
                    section: i >= 2 ? 1 : 0,
                  }))}
                  onSelect={(id) => {
                    const f=sec.folder!;
                    const scope=entireFolder(f);
                    setTimeout(()=>onFolderAction(f,id,scope),350);
                  }}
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
                  ref={node=>{const f=sec.folder!;if(node)folderDoors.current.set(f,node);else folderDoors.current.delete(f);}}
                  onPress={()=>{const f=sec.folder!;setSheet({kind:'folderActions',folder:f,...entireFolder(f)});}}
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
        {...downloadKeys}
        ref={list => { scrollRef.current = (list?.getScrollResponder() ?? null) as ScrollView | null; }}
        style={{flex: 1}}
        data={cells}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        keyExtractor={cell => cell.key}
        getItemLayout={(_, index) => layouts[index]}
        renderItem={({item}) => {
          const kind = item.item ? 'song' : 'group';
          return (
            <View style={{ minHeight: heights[kind], justifyContent: shortLandscape ? 'flex-start' : 'center' }} onLayout={e => {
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
        contentContainerStyle={{paddingBottom: Platform.OS==='ios'?bottomInset:Math.max(bottomInset, heights.song + 105)}}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      />
      {offline&&<OfflineSheet copies={offline.action.copies} history={offline.history}
        onClose={()=>setOffline(null)} onQueued={()=>finish(offline.action)}/>}
      {sp && <PickerSheet {...sp} />}
      {sheet?.kind === 'playlist' && <TrackPlaylistModal tracks={sheet.copies.map(d => d.track)}
        canAdd={() => !!currentCopies(sheet)?.length}
        onClose={closePicker} onAdded={() => finish(sheet)} />}
    </View>
  );
};

// ---- one download ----

const DownloadRow = memo(
  ({
    meta,edition,
    selecting,
    checked,
    accent,
    vi,
    onPress,
    onLongPress,
    onMore,
    onFolder,
    showFolder,
    shortLandscape,
  }: {
    meta: DownloadedTrackMeta;
    edition?:string;
    showFolder: boolean;
    shortLandscape: boolean;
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
    const active=currentTrack?.id===t.id&&currentTrack.source===t.source&&
      (currentTrack.savedAlbumAt===undefined||currentTrack.savedAlbumAt===meta.downloadedAt);
    const details = [
      t.artist, t.album&&edition&&(edition===t.album||edition.endsWith(' · '+t.album))?undefined:t.album, meta.qualityLabel, formatBytes(downloadBytes(meta)), showFolder && meta.folder,
    ].filter(Boolean).join(' · ');
    return (
      <View style={[s.row, active && { backgroundColor: accent + '1F' }]}>
        <Tap
          accessibilityRole={selecting ? 'checkbox' : 'button'}
          accessibilityState={selecting ? { checked } : undefined}
          aria-checked={selecting ? checked : undefined}
          accessibilityLabel={[t.title,edition,details].filter(Boolean).join(' · ')}
          feedback="opacity"
          onPress={onPress}
          onLongPress={selecting ? undefined : onLongPress}
          delayLongPress={380}
          style={[s.rowMain,shortLandscape&&s.shortRowMain]}
        >
          {selecting && (
            <Ionicons
              name={checked ? 'checkmark-circle' : 'ellipse-outline'}
              size={22}
              color={checked ? accent : c.text3}
            />
          )}
          <ArtworkImage trackId={t.id} source={{ uri: meta.artworkLocalUri || t.artworkUrl }}
            fallbackSeed={t.title} style={[s.art,shortLandscape&&s.shortArt]} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={2} style={[s.title, active && { color: accent }]}>
              {t.title}
            </Text>
            {edition&&<Text style={[s.sub,{color:c.text,fontWeight:'600',fontVariant:['tabular-nums']}]}>{edition}</Text>}
            <Text numberOfLines={shortLandscape || edition ? 1 : 2} style={s.sub}>{details}</Text>
          </View>
        </Tap>
        {!selecting && (
          <>
            <Tap
              feedback="opacity"
              accessibilityRole="button"
              onPress={onFolder}
              style={[s.rowBtn,shortLandscape&&s.shortRowBtn]}
              accessibilityLabel={(vi?'Xếp vào thư mục':'Put in folder')+(edition?' · '+t.title+' · '+edition:'')}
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
              style={[s.rowBtn,shortLandscape&&s.shortRowBtn]}
              accessibilityLabel={(vi?'Thêm':'More')+(edition?' · '+t.title+' · '+edition:'')}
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
  summary: { paddingHorizontal: 16, paddingTop: 5, paddingBottom: 5 },
  onlyRepair:{paddingHorizontal:18,paddingTop:4},
  repairCard:{marginTop:8,borderWidth:1,borderColor:c.border,borderRadius:12,paddingHorizontal:10},
  repairRow:{minHeight:44,paddingVertical:5,flexDirection:'row' as const,alignItems:'center' as const,gap:8},
  repairName:{flex:1,minWidth:0},
  repairLabel:{flexShrink:1,flexGrow:1,color:c.text,fontSize:13,fontWeight:'600' as const},
  repairHint:{color:c.text2,fontSize:12},
  hubLine:{flexGrow:1,flexShrink:1,minWidth:0,minHeight:44,flexDirection:'row' as const,alignItems:'center' as const,gap:4},
  splitHead: { flex:1, minWidth:0, flexDirection: 'column' as const, alignItems: 'flex-start' as const, justifyContent: 'center' as const },
  splitTitle: { color: c.text, fontSize: 15, fontWeight: '700' as const },
  splitSub: { color: c.text2, fontSize: 12, marginTop: 2 },
  toolbar:{flexDirection:'row' as const,alignItems:'center' as const,gap:5,paddingHorizontal:14,paddingBottom:5},
  // The mini-player / tab dock share the short viewport. Keep this single strip
  // the same height at large text sizes; view options retain storage details.
  // Keep the same summary children mounted so keyboard focus survives rotation.
  shortHeader:{flexDirection:'row' as const,alignItems:'center' as const,gap:5,paddingHorizontal:12,paddingVertical:4},
  shortSummary:{flex:1,minWidth:0,flexDirection:'row' as const,alignItems:'center' as const,
    gap:5,paddingHorizontal:0,paddingTop:0,paddingBottom:0},
  shortHubLine:{flex:1,gap:4},
  shortToolbar:{gap:5,paddingHorizontal:0,paddingBottom:0},
  shortIconTool:{width:44,paddingHorizontal:0,justifyContent:'center' as const},
  shortSection:{paddingTop:0,paddingBottom:0},
  shortViewTool:{flexGrow:0,flexShrink:1,minWidth:98,maxWidth:176,
    minHeight:44,height:44,paddingHorizontal:9,paddingVertical:0,gap:5},
  layoutTool:{flexGrow:1,flexShrink:1,minWidth:44,justifyContent:'center' as const},
  toolFlex:{flexShrink:1},
  toolSecondary:{color:c.text2,fontSize:11.5,fontWeight:'600' as const},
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
  lightTool:{backgroundColor:'transparent'},
  toolText: { color: c.text, fontSize: 12.5, fontWeight: '700' as const },
  selBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingLeft: 6,
    paddingRight: 16,
    paddingVertical: 3,
    gap: 5,
  },
  selAllButton: { minHeight: 44, justifyContent: 'center' as const, maxWidth: '48%' as const, alignItems: 'flex-end' as const },
  noMatches: {paddingHorizontal: 18, paddingTop: 12, gap: 5},
  noMatchesHint: {color: c.text2, fontSize: 13.5},
  selectionStrip: {flexDirection: 'row' as const, alignItems: 'center' as const, paddingRight: 6},
  stripSummary: {flex: 1, minWidth: 0, paddingRight: 4, paddingLeft: 0, gap: 3},
  stripHidden: {color: c.text2, fontSize: 12, maxWidth: '37%' as const},
  compactTools: {justifyContent: 'space-between' as const, paddingHorizontal: 12, gap: 4},
  stripTools: {paddingHorizontal: 0, paddingBottom: 0, flexWrap: 'nowrap' as const},
  selectionTool: {minWidth: 44, flexGrow: 1, paddingHorizontal: 0, justifyContent: 'center' as const},
  selectionHint: { fontSize: 12, color: c.text2, paddingHorizontal: 18, paddingBottom: 8 },
  selAll: { textAlign: 'right' as const, fontWeight: '800' as const, fontSize: 13.5 },
  selCount: { flex: 1, minWidth: 0, color: c.text, fontWeight: '700' as const, fontSize: 13 },
  bulkRow: {
    flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 7,
    paddingHorizontal: 14, paddingBottom: 8, alignItems: 'center' as const,
  },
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
    flex:1,minWidth:0,
    flexDirection:'row' as const,alignItems:'center' as const,gap:7,
    paddingVertical: 4,
  },
  secNames:{flex:1,minWidth:0,gap:2},
  secDetail:{color:c.text2,fontSize:12,fontWeight:'600' as const},
  albumArt:{width:36,height:36,borderRadius:7},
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
  shortRowMain:{paddingVertical:6},
  art: { width: 46, height: 46, borderRadius: 9 },
  shortArt:{width:40,height:40},
  shortRowBtn:{alignSelf:'flex-start' as const,marginTop:4},
  title: { color: c.text, fontSize: 14.5, fontWeight: '700' as const },
  sub: { color: c.text2, fontSize: 12.5, marginTop: 3 },
  rowBtn: {
    width: 44,
    height: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
});
