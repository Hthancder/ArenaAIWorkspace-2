import {useDockClearance} from '../ui/BrowseFrame';
import { browseFocus, isKeyboardTarget } from '../library/browseFocus';
import {Sessions} from '../player/SavedSessions';
import {wired} from '../../services/home/wiredResume';
import {AudioOutput} from '../../services/audio/audioOutput';
import {SpaceEntry} from '../settings/Spaces';
import {useSpaces} from '../../services/spaces/runtime';
import {allowed} from '../../services/spaces/model';
import {AdaptiveQuick} from '../home/AdaptiveQuick';
import {useFoldEvidence} from '../home/useFoldEvidence';
import {useHomeMotionLock} from '../home/useHomeMotionLock';
import {fitInk} from '../../services/ui/signature';
import {savedMixPool} from '../../services/home/instantMix';
import {devicePlaybackOnly} from '../../services/audio/devicePlayback';
import {quickPlay} from '../../services/home/quickPlay';
import { PlaylistPinSheet } from '../home/PlaylistPinSheet';
import { isPlaylistDoor, type PlaylistDoor } from '../../services/home/playlistPins';
import { isFolderDoor, type FolderDoor } from '../../services/home/folderPins';
import { useFolderPins } from '../home/useFolderPins';
import {catalogArtistKey} from '../../services/library/deviceArtists';
import {useDeviceArtists} from '../../hooks/useDeviceIndex';
import { savedAlbums } from '../../services/home/savedAlbum';
import { AlbumQueueSheet } from '../home/AlbumQueueSheet';
import { File as HomeFile } from 'expo-file-system';
import { ToastStore as HomeToast } from '../../services/ui/toastStore';
import { homeFeature, coverStyle } from '../../services/home/homeFeature';
import { FeaturedCover } from '../home/FeaturedCover';
import { InlineOfflineStatus } from '../ui/InlineOfflineStatus';
import { ArtworkImage } from '../ArtworkImage';
import { buildListeningReplayStats, newYearReplayDate, replayHistory } from '../../services/home/listeningReplay';
import { useSharedMusicInbox } from '../../services/ai-dj/useSharedMusicInbox';
import { MusicSchedulePanel, type SchedulePanelBack, type SchedulePanelView } from './MusicSchedulePanel';
import { SheetModal } from '../ui/SheetModal';
import { readMusicSchedules, watchMusicSchedules } from '../../services/ai-dj/musicScheduleStore';
import { musicSchedulingEnabled } from '../../services/ai-dj/useMusicScheduleRunner';
import { readCurrentScheduleDraft,readCurrentScheduleResult } from '../../services/ai-dj/scheduleHistoryRead';
import { recoverablePlaybackAt,scheduleSourceTracks, SCHEDULE_DRAFT_TTL, type MusicSchedule } from '../../services/ai-dj/musicSchedule';
import { aiSettingsRepository } from '../../services/ai/appRuntime';
import {onAiOffline,useAiOnline} from '../../services/net/aiAvailability';
import { useAiMasterSwitch, withAiDjEntry } from '../../services/ai-dj/entryVisibility';
import { type AiDjPickedItem } from '../../services/ai-dj/itemPicker';
// HolySic Home — preview 52, "Apple Music × Halo Noir". Opens on you: the date, a serif greeting,
// one line about what you have actually been playing (only with enough history), mood tabs and up to
// four shortcuts pinned from ⋯. Then the blocks you chose, in your order — each in its own form:
// keep listening (glass card), top picks, your library
// (two-row grid), quick picks, typographic mixes, a memory banner, the charts with a big outlined
// "1", featured albums, live radio and explore (genre tiles + a numbered list). Nothing personal is
// shown without the data behind it (services/home/tasteSignals). Folded blocks keep their title;
// hidden ones load nothing.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Animated,
  LayoutAnimation,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { ScrollEdgeBar } from '../ui/ScrollEdgeBar';
import {recordingLength,recordingYear} from '../../services/playback/queueLabels';
import {PlayerPaneBus} from '../../services/ui/playerPaneBus';
import { DISPLAY_SERIF } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import { MOOD_CATEGORIES } from '../../data/curatedCatalog';
import { Track } from '../../types/music';
import { CHART_COUNTRIES, CHART_GENRES } from '../../services/discovery/chartsService';
import { TrackRow } from '../TrackRow';
import { HALO_GOLD } from '../brand/HaloGlow';
import { mix } from '../../theme/colorMath';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HomeAura, Reveal, RevealProvider, useRevealHub } from '../home/HomeMotion';
import { HomePortrait, ProfileSignature } from '../settings/ListenerProfile';
import { useCoverColors } from '../home/useCoverTint';
import { useOpenDoor } from '../home/useOpenDoor';
import { searchStations } from '../../services/discovery/radioBrowser';
import { AUDIUS_GENRES, fetchAudiusTrending } from '../../services/providers/audiusProvider';
import { LocalLibrary } from '../../services/local/localLibrary';
import { useLocalLibrary } from '../local/LocalLibraryScreen';
import {canListen,likedLabel,listeningSet,orderLikes} from '../../services/library/likedListening';
import { forgotten, mostPlayed, recentlyAdded } from '../../services/library/smartShelves';
import { T as UI, themedSheet } from '../../theme/ui';
import { useTabScrollToTop } from '../../services/ui/tabBus';
import { Tap } from '../ui/Tap';
import { perfCount } from '../../services/perfProbe';
import { AiDjComposerModal } from './AiDjComposerModal';
import {mixWorkbench} from '../../services/ai-dj/mixWorkbench';
import {mixHomeLabel,readMixHomeStatus,type MixHomeKind} from '../../services/ai-dj/mixHomeStatus';
import { AiDjMixWorkbench } from './AiDjMixWorkbench';
import { AiDjChatModal } from './AiDjChatModal';
import { openSettingsPage } from './SettingsScreen';
import {
  DEFAULT_HOME,
  DoorId,
  HOME_BLOCKS,
  HomeBlockId,
  toggleIn,
} from '../../services/home/homeLayout';
import { daypartOf, dateLine, greetingParts } from '../../services/home/insight';
import {
  durationText,
  forgottenLiked,
  PEAK_WINDOW_DAYS,
  peakHourOf,
  repeatsOf,
  resumeOf,
  revisitOf,
  tasteLine,
  tasteOf,
} from '../../services/home/tasteSignals';
import { ChartMove } from '../../services/discovery/chartMoves';
import { chartKey, chartMovesFor } from '../../services/discovery/chartMovesStore';
import {
  AlbumRow,
  ChartBlock,
  CoverStrip,
  GenreTiles,
  HeadLink,
  homeStyles,
  LibraryGrid,
  MemoryBanner,
  MixCard,
  MixRow,
  NumberedList,
  PicksRow,
  Pins,
  QuickPages,
  HomeFootprint,
  RadioRow,
  SectionHead,
  ShelfTab,
  TopPick,
} from '../home/HomeParts';
import { HomeEditorStore, useHomeEditorOpen } from '../home/homeEditorStore';
import { memoryFor, memoryKicker, memoryLine } from '../../services/home/memories';
import { appDurable } from '../../services/storage/store';

// "Kỷ niệm" closed for today (× on the card) — the local day number; survives a relaunch
const MEMORY_HIDDEN_KEY = '@holysic/memory_hidden_v1';
let memoryHiddenDay = -1;
appDurable
  .read<number>(MEMORY_HIDDEN_KEY, { fallback: -1, validate: (v) => typeof v === 'number' })
  .then((r) => {
    memoryHiddenDay = r.value;
  })
  .catch(() => undefined);
const localDay = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);

const ago = (ts: number, vi: boolean) => {
  const m = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (m < 60) return vi ? `${m} phút trước` : `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return vi ? `${h} giờ trước` : `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? (vi ? 'Hôm qua' : 'Yesterday') : vi ? `${d} ngày trước` : `${d} days ago`;
};
const homeFocus = browseFocus('home-scroll');
const count = (n: number) => (n <= 0 ? undefined : n > 999 ? '999+' : String(n));

/** the same mix all day, a new one tomorrow: songs you love + suggestions, shuffled by the date */
function dailyMix(pool: Track[], day: number): Track[] {
  const seen = new Set<string>();
  const list = pool.filter((t) => !t.isLive && !seen.has(t.id) && !!seen.add(t.id));
  let s = day * 9301 + 49297;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list.slice(0, 30);
}

/** the hour, re-read every minute while Home is mounted (greeting / date / mood of the hour) */
function useHour(): number {
  const [h, setH] = useState(() => new Date().getHours());
  useEffect(() => {
    const id = setInterval(() => {
      const n = new Date().getHours();
      setH((p) => (p === n ? p : n));
    }, 60000);
    return () => clearInterval(id);
  }, []);
  return h;
}

function useHomeChart(code: string, live: boolean, fetchChart: (cc: string, genre: null) => Promise<Track[]>, retry: number) {
  const [result, setResult] = useState<{
    code: string; list: Track[]; moves: Map<string, ChartMove> | null;
  }>();
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    setLoading(true);
    fetchChart(code, null).catch((): Track[] => []).then(async list => {
      if (cancelled) return;
      setResult({ code, list, moves: null });
      setLoading(false);
      if (!list.length) return;
      const moves = await chartMovesFor(chartKey(code, null), list.map(t => t.id)).catch(() => null);
      if (!cancelled) setResult({ code, list, moves });
    });
    return () => { cancelled = true; };
  }, [code, live, fetchChart, retry]);
  // A country change renders before the previous request's effect is cleaned up.
  return result?.code === code ? { ...result, loading: live && loading }
    : { list: [], moves: null, loading: live };
}

export const HomeScreen: React.FC<{
  pickedItem?:AiDjPickedItem;clearPickedItem:()=>void;onDjRunning?:(running:boolean)=>void;
  alertDraft?:{id:string;at:number;anchor:number};clearAlertDraft?:()=>void;
}> = ({pickedItem,clearPickedItem,onDjRunning,alertDraft,clearAlertDraft}) => {
  perfCount('render:Home');
  const {
    prefs,
    updatePrefs,saveAppearance,
    palette,
    artColors,
    quickPicks,
    vnTrending,
    globalTrending,
    featuredAlbums,
    history,
    refreshHomeFeeds,
    haptic,
    playTrack,
    isOnline,networkReady,
    startInstantMix,
    openCollection,
    setIsRecapOpen,
    setIsPlayerOpen,
    setActiveTab,activeTab,isPlayerOpen,
    searchTracks,
    fetchChart,
    openCharts,
    openRadio,
    openImport,
    toggleFavoriteStation,
    currentTrack,togglePlay,queue,queueIndex,sleepEndOfTrack,listeningOrder,jumpToQueueIndex,queuePlaybackToken,shuffle,repeatMode,
    ambient,
    likedTracks,
    isBlocked,
    downloads,
    playlists,
    showToast,
  } = useHolySic();
  const openDoor = useOpenDoor();
  const insets = useSafeAreaInsets();
  const clearance=useDockClearance();
  const vi = prefs.language === 'vi';
  const master=useAiMasterSwitch(), aiOnline=useAiOnline();
  const djEntries=master && aiOnline;
  const [aiDjVisible, setAiDjVisible] = useState(false);
  const [queueAlbum,setQueueAlbum]=useState<import('../../types/music').AlbumSummary>();
  const [workbenchOpen,setWorkbenchOpen]=useState(false);
  const [aiDjChatVisible, setAiDjChatVisible] = useState(false);
  // A link loss is not an erase. Preserve in-memory, unsent text on a warm
  // disconnect, but do not mount the editors on a cold offline launch.
  const [warmEditors,setWarmEditors]=useState(false);
  useEffect(()=>{if(!master)setWarmEditors(false);else if(aiDjChatVisible||aiDjVisible)setWarmEditors(true);},
    [master,aiDjChatVisible,aiDjVisible]);
  const [mixState,setMixState]=useState<MixHomeKind>('idle');
  useEffect(()=>{
    if(!djEntries||!aiDjChatVisible||activeTab!=='home'||workbenchOpen)return;
    let closed=false,seq=0,timer:ReturnType<typeof setTimeout>|undefined;
    setMixState('idle');
    const refresh=()=>{
      const n=++seq;clearTimeout(timer);
      void readMixHomeStatus().then(s=>{
        if(closed||n!==seq)return;
        setMixState(s.kind);
        if(s.refreshAt)timer=setTimeout(refresh,Math.max(1,s.refreshAt-Date.now()+1));
      });
    };
    const off=mixWorkbench.subscribe(refresh);
    const sub=AppState.addEventListener('change',state=>{if(state==='active')refresh();});
    refresh();
    return ()=>{closed=true;clearTimeout(timer);off();sub.remove();};
  },[djEntries,aiDjChatVisible,activeTab,prefs.blacklist,workbenchOpen]);
  const [scheduleRows,setScheduleRows] = useState<MusicSchedule[]>([]);
  const [scheduleOpen,setScheduleOpen] = useState<{id:string;at:number;anchor?:number}>();
  const [scheduleView,setScheduleView]=useState<SchedulePanelView>('schedules');
  const scheduleBack=useRef<SchedulePanelBack>(null),scheduleLauncher=useRef<View>(null);
  const closeSchedule=()=>{
    if(scheduleBack.current?.back())return;
    setScheduleOpen(undefined);
    if(Platform.OS==='web')requestAnimationFrame(()=>scheduleLauncher.current?.focus());
  };
  useEffect(()=>{
    if (!alertDraft) return;
    if (djEntries && activeTab==='home') setScheduleOpen(alertDraft);
    clearAlertDraft?.();
  },[alertDraft,clearAlertDraft,djEntries,activeTab]);
  const [dismissedPlay,setDismissedPlay]=useState<string[]>([]);
  const [scheduleReadAt,setScheduleReadAt] = useState(0);
  useEffect(() => {
    if (!djEntries || activeTab !== 'home') { setScheduleRows([]); setScheduleOpen(undefined); return; }
    let generation = 0;
    let active = true;
    let refreshAt: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const current = ++generation;
      clearTimeout(refreshAt);
      setScheduleRows([]);
      if (Platform.OS==='web' && document.hidden) return;
      try {
        if (!await musicSchedulingEnabled()) {
          if (active && generation===current) { setScheduleRows([]); setScheduleOpen(undefined); }
          return;
        }
        const stored = await readMusicSchedules();
        if (!active || generation!==current) return;
        const now = Date.now();
        const candidates=stored.filter(row=>!row.paused && row.receipt?.state==='ready' && row.receipt.at+SCHEDULE_DRAFT_TTL>now);
        const eligible=await Promise.all(candidates.map(async row=>
          await (row.receipt?.result?readCurrentScheduleResult(row,isBlocked,vi):readCurrentScheduleDraft(row,isBlocked)).catch(()=>undefined) ? row : undefined));
        if (!await musicSchedulingEnabled() || !active || generation!==current) return;
        const recovery=stored.filter(row=>recoverablePlaybackAt(row,now)!==undefined);
        setScheduleRows([...eligible.filter((row):row is MusicSchedule=>!!row),...recovery]);
        setScheduleReadAt(now);
        const nextExpiry = Math.min(...stored.flatMap(item => item.receipt && item.receipt.at+SCHEDULE_DRAFT_TTL>now
          ? [item.receipt.at+SCHEDULE_DRAFT_TTL] : []));
        if (Number.isFinite(nextExpiry)) refreshAt=setTimeout(() => void refresh(),nextExpiry-now);
      } catch { if (active && generation===current) { setScheduleRows([]); setScheduleOpen(undefined); } }
    };
    const off = watchMusicSchedules(() => void refresh());
    const settings = aiSettingsRepository.subscribe(() => void refresh());
    const foreground = AppState.addEventListener('change', event => { if (event==='active') void refresh(); else {generation++;setScheduleRows([]);} });
    const storage=(event:StorageEvent)=>{if(!event.key || /^@holysic\/(liked_tracks|playlists|preferences|ai\/settings)/.test(event.key)) void refresh();};
    const visibility=()=>void refresh();
    // React Native aliases window to global without browser storage events.
    if(Platform.OS==='web'){
      window.addEventListener('storage',storage);
      document.addEventListener('visibilitychange',visibility);
    }
    void refresh();
    return () => { active=false; clearTimeout(refreshAt); off(); settings(); foreground.remove();
      if(Platform.OS==='web'){
        window.removeEventListener('storage',storage);
        document.removeEventListener('visibilitychange',visibility);
      }
    };
  },[djEntries,activeTab,likedTracks,playlists,isBlocked]);
  const latestScheduledDraft = scheduleRows.reduce<{id:string;at:number;anchor:number;text?:boolean;retry?:string}|undefined>((latest,row) => {
    const receipt = row.receipt;
    if(row.job?.kind==='play' && receipt){
      const retry=JSON.stringify([row.id,row.anchor,receipt.at]);
      if(dismissedPlay.includes(retry) || recoverablePlaybackAt(row,scheduleReadAt)===undefined || latest && latest.at>=receipt.at)return latest;
      return {id:row.id,anchor:row.anchor,at:receipt.at,retry};
    }
    const usable = receipt?.state==='ready' && !receipt.result ?
      new Set(scheduleSourceTracks(row,likedTracks,playlists)?.filter(track=>!isBlocked(track)).map(track=>track.id)) : undefined;
    if (row.paused || receipt?.state!=='ready' || receipt.at+SCHEDULE_DRAFT_TTL<=scheduleReadAt ||
        (!receipt.result && !receipt.trackIds.length) || receipt.trackIds.some(id=>!usable?.has(id)) || (latest && latest.at>=receipt.at)) return latest;
    return {id:row.id,at:receipt.at,anchor:row.anchor,text:!!receipt.result};
  },undefined);
  const mixStatus=mixHomeLabel(mixState,vi);


  const {incoming:musicShare,dismiss:dismissMusicShare}=useSharedMusicInbox(djEntries,networkReady);
  const openedMusicShare=useRef<number|undefined>(undefined);
  const [chatWorking,setChatWorking]=useState(false);
  const [composerWorking,setComposerWorking]=useState(false);
  useEffect(()=>{onDjRunning?.(chatWorking||composerWorking);},[chatWorking,composerWorking,onDjRunning]);
  useEffect(()=>()=>{onDjRunning?.(false);},[onDjRunning]);
  useEffect(()=>onAiOffline(()=>{
    setAiDjChatVisible(false);setAiDjVisible(false);setWorkbenchOpen(false);
    setScheduleOpen(undefined);setScheduleRows([]);setMixState('idle');
    setChatWorking(false);setComposerWorking(false);
  }),[]);
  useEffect(()=>{
    if(!djEntries){setAiDjChatVisible(false);setAiDjVisible(false);setWorkbenchOpen(false);setChatWorking(false);setComposerWorking(false);}
    else if(pickedItem){setWorkbenchOpen(false);setAiDjChatVisible(true);}
  },[djEntries,pickedItem]);
  useEffect(()=>{
    if(!djEntries || !musicShare || openedMusicShare.current===musicShare.id ||
      pickedItem || chatWorking || aiDjVisible || composerWorking || workbenchOpen || scheduleOpen)return;
    openedMusicShare.current=musicShare.id;
    setIsPlayerOpen(false);
    setActiveTab('home');
    setAiDjChatVisible(true);
  },[djEntries,musicShare,pickedItem,chatWorking,aiDjVisible,composerWorking,workbenchOpen,scheduleOpen,setActiveTab,setIsPlayerOpen]);
  const L = prefs.homeLayout || DEFAULT_HOME;
  // Do not merge presentation overrides into the persisted Home draft.
  const spaces=useSpaces();
  const spaceView=allowed(spaces.result.item?.visual??{});
  const artistPins=useMemo(()=>new Set(L.doors.filter(d=>d.startsWith('artist:')).map(d=>catalogArtistKey(d.slice(7)))),[L.doors]);
  const pinnedArtists=useDeviceArtists(!isOnline&&activeTab==='home'&&artistPins.size>0,artistPins);
  const localAlbums=useMemo(()=>isOnline ? [] : savedAlbums(downloads,isBlocked),
    [isOnline,downloads,isBlocked,prefs.blacklist]);
  const albums=isOnline ? (prefs.enabledModules.itunes?featuredAlbums:[]) : localAlbums;
  const localState = useLocalLibrary();
  const editorOpen=useHomeEditorOpen();
  const folders=useFolderPins(L.doors.some(isFolderDoor),localState);
  const [repair,setRepair]=useState<{id:PlaylistDoor;slot:number}>();
  const openRequest=useRef(0);
  const [lostPin,setLostPin]=useState<FolderDoor>();
  const [retrying,setRetrying]=useState(false);
  const removing=useRef(false);
  const dismissLost=()=>{
    openRequest.current++;
    setLostPin(undefined);
    setRetrying(false);
  };
  useEffect(()=>{
    dismissLost();
    return ()=>{openRequest.current++;};
  },[activeTab,editorOpen,isPlayerOpen,aiDjChatVisible,localState.openNonce,L.doors]);
  const removeLost=async()=>{
    if(!lostPin || removing.current || !L.doors.includes(lostPin))return;
    removing.current=true;
    const request=++openRequest.current;
    const ok=await saveAppearance({homeLayout:{...L,doors:L.doors.filter(x=>x!==lostPin)}});
    removing.current=false;
    if(request!==openRequest.current)return;
    if(ok)dismissLost();
    else HomeToast.show(vi?'Chưa lưu được. Ghim vẫn còn.':'Could not save. Shortcut kept.');
  };
  const openHomeDoor=async(id:DoorId,reconnect=false)=>{
    if(removing.current)return;
    if(!reconnect)dismissLost();
    const request=++openRequest.current;
    if(isPlaylistDoor(id) && !playlists.some(p=>p.id===id.slice(9))){
      setRepair({id,slot:L.doors.indexOf(id)});
      return;
    }
    if(isFolderDoor(id)){
      if(folders.loading || retrying){
        HomeToast.show(vi?'Đang kiểm tra thư mục…':'Checking folders…');
        return;
      }
      if(reconnect){
        setRetrying(true);
        await LocalLibrary.scan();
        if(request!==openRequest.current)return;
      }
      const folder=await LocalLibrary.checkPin(id);
      if(request!==openRequest.current)return;
      setRetrying(false);
      if(folder){
        setLostPin(undefined);
        LocalLibrary.open(folder.path);
      }else setLostPin(id);
      return;
    }
    if(!isOnline && id.startsWith('artist:')){
      const saved=pinnedArtists.find(a=>a.key===catalogArtistKey(id.slice(7)));
      if(saved){openCollection({kind:'offline',artistKey:saved.key,name:saved.name});return;}
    }
    if(!isOnline && id.startsWith('album:')){
      const local=localAlbums.find(a=>a.id===id.slice(6));
      if(local){setQueueAlbum(local);return;}
    }
    openDoor(id);
  };
  const labels=useMemo(()=>{
    const out={...L.sourceLabels};
    const names=new Set<string>();
    const duplicates=new Set<string>();
    for(const id of L.doors)if(isFolderDoor(id)){
      const name=folders.index.get(id)?.name;
      if(!name)continue;
      if(names.has(name))duplicates.add(name);
      names.add(name);
    }
    for(const id of L.doors) {
      if(isFolderDoor(id)){
        const node=folders.index.get(id);
        out[id]={name:node ? (duplicates.has(node.name)?node.path:node.name)
          : folders.loading ? (vi?'Đang tìm…':'Checking…') : (vi?'Mất kết nối':'Unavailable')};
        continue;
      }
      if(!isOnline && id.startsWith('artist:') && out[id])
        out[id]={...out[id],art:pinnedArtists.find(a=>a.key===catalogArtistKey(id.slice(7)))?.jacket.artworkUrl};
      if(!isOnline && id.startsWith('album:') && out[id])
        out[id]={...out[id],art:localAlbums.find(a=>a.id===id.slice(6))?.artworkUrl};
      if(!id.startsWith('playlist:')) continue;
      const found=playlists.find(p=>p.id===id.slice(9));
      if(found)out[id]={name:found.name,art:!isOnline && /^https?:/i.test(found.coverUrl||'')?undefined:found.coverUrl};
      else out[id]={name:vi?'Thiếu playlist':'Missing playlist'};
    }
    return out;
  },[L,playlists,isOnline,localAlbums,pinnedArtists,folders.index,folders.loading,vi]);
  const shown = (id: HomeBlockId) => !L.hidden.includes(id);
  const isFolded = (id: HomeBlockId) => L.folded.includes(id);
  const fold = (id: HomeBlockId) => {
    haptic('selection');
    updatePrefs({ homeLayout: { ...L, folded: toggleIn(L.folded, id, !isFolded(id)) } });
  };
  const live = (id: HomeBlockId) => shown(id) && !isFolded(id);
  const still = !L.motion || ambient.reduceMotion;
  const hour = useHour();
  const { width: windowWidth, height: winH, fontScale } = useWindowDimensions();
  const winW=windowWidth-insets.left-insets.right;
  const low = winH <= 440 && winW > winH;
  const small = winW < 360;
  const name = (prefs.profileName || '').trim();

  // ── Kỷ niệm: on this day a year / month / week ago (stable for the day) ──
  const [dismissedDay, setDismissedDay] = useState(memoryHiddenDay);
  const [, refreshCalendar] = useState(0);
  useEffect(() => {
    if (activeTab !== 'home') return;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const next = new Date();
      next.setHours(24, 0, 0, 0);
      refreshCalendar(n => n + 1);
      timer = setTimeout(refresh, Math.max(100, next.getTime() - Date.now() + 50));
    };
    refresh();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [activeTab]);
  const memDay = localDay();
  const memHidden = dismissedDay === memDay;
  // Anchor the memory window at local noon: same card all day, but refresh when history changes.
  const memNow = (memDay + 0.5) * 86400000 + new Date().getTimezoneOffset() * 60000;
  const memoriesVisible = !L.hidden.includes('memories');
  const year = memoriesVisible ? newYearReplayDate(new Date()) : undefined;
  const [hiddenYear, setHiddenYear] = useState<number>();
  useEffect(() => {
    if (!year) return;
    let alive = true;
    appDurable.read<number>('@holysic/replay_dismissed', {fallback: 0, validate: v => typeof v === 'number'})
      .then(row => { if (alive) setHiddenYear(row.value); })
      .catch(() => { if (alive) setHiddenYear(0); });
    return () => { alive = false; };
  }, [year]);
  const annual = useMemo(() => year && hiddenYear !== undefined && hiddenYear !== year
    ? buildListeningReplayStats(replayHistory(history, year)).topSongs[0] : undefined,
    [year, hiddenYear, history]);
  const memory = useMemo(
    () => (memoriesVisible && !memHidden ? memoryFor(history, memNow) : null),
    [history, memNow, memHidden, memoriesVisible]
  );

  // ── what Home may say about you: only from real listening, only above its threshold ──
  const sig = useMemo(() => {
    const now = Date.now();
    return {
      taste: tasteOf(history, now),
      repeats: repeatsOf(history, now),
      peak: peakHourOf(history, now),
      forgot: forgottenLiked(history, likedTracks, now),
      resume: resumeOf(history),
      revisit: revisitOf(history, now),
    };
    // hour: the windows move with the clock
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, likedTracks, hour]);
  const { taste, peak } = sig;

  // ── the aura: what's playing, else the covers of what you play most, else the house colours ──
  // It follows the app-wide light settings: music colours only with "Ánh sáng tràn ra ngoài"
  // (Settings › Effects; the accent otherwise, like the old glow), none over a full app backdrop
  // (a photo / the cover / the visualizer is already the art), softer on pure black and when the
  // Home tab scene already draws its aurora behind.
  const backdropFree = prefs.appBackdrop === 'plain' || prefs.appBackdrop === 'color';
  const musicAura = L.hero === 'aura' && ambient.spill && (prefs.musicColorMode === 'legacy' || !!artColors);
  const tasteC1 = useCoverColors(musicAura && !artColors ? taste?.topTracks[0]?.artworkUrl : null);
  const tasteC2 = useCoverColors(musicAura && !artColors ? taste?.topTracks[1]?.artworkUrl : null);
  const tasteC3 = useCoverColors(musicAura && !artColors ? taste?.topTracks[2]?.artworkUrl : null);
  const auraColors: [string, string, string] | null =
    L.hero === 'calm' || !backdropFree
      ? null
      : !musicAura
        ? [
            palette.accent,
            mix(palette.accent, HALO_GOLD, 0.45),
            mix(palette.accent, '#2A1030', 0.5),
          ]
        : currentTrack && artColors
          ? [artColors.primary, artColors.secondary, artColors.corners[3]]
          : tasteC1 && tasteC2 && tasteC3
            ? [tasteC1.primary, tasteC2.primary, tasteC3.primary]
            : ['#3F6F6A', '#5B4F8F', '#7A3B5C'];

  const sceneOn =
    prefs.motionTabs !== false &&
    prefs.motionTabScenes?.home !== false &&
    !ambient.lowPower &&
    !ambient.reduceMotion;
  const auraStrength = (UI.dark ? 0.28 : 0.24) * (prefs.pureBlack ? 0.6 : 1) * (sceneOn ? 0.75 : 1);
  // the drift stops with Motion off, Reduce Motion, Low Power, or the saver turning effects off

  const [background,setBackground]=useState(AppState.currentState==='background');
  const quickActive=activeTab==='home' && !background && !isPlayerOpen && !editorOpen &&
    localState.openAt===null && !aiDjChatVisible && !queueAlbum && !scheduleOpen && !workbenchOpen;
  const adaptive=!!L.habits && live('quick');
  const scrollRef = useTabScrollToTop('home');
  const scrollLock=useHomeMotionLock(quickActive && adaptive,scrollRef);
  useFoldEvidence(quickActive && adaptive && !aiDjVisible && !repair,scrollRef);
  const [gliding,setGliding]=useState(false);
  useEffect(()=>{
    const sub=AppState.addEventListener('change',s=>setBackground(s!=='active'));
    return ()=>sub.remove();
  },[]);
  const auraStill = !!repair || background || gliding || editorOpen || aiDjChatVisible || !!scheduleOpen || activeTab!=='home' || isPlayerOpen || !!queueAlbum || still || ambient.lowPower || prefs.motionFx === 'off';

  // ── your library, on the device ──

  // each song on one shelf only: Nghe nhiều claims first, then Mới thêm, then Lâu chưa nghe
  const { shelfTop, shelfNew, shelfOld } = useMemo(() => {
    const top = mostPlayed(history, vi);
    const taken = new Set(top.map((x) => x.track.id));
    const fresh = recentlyAdded(
      {
        local: localState.files.map((f) => ({ track: f.track, addedAt: f.meta.addedAt })),
        downloads,
        liked: likedTracks,
      },
      vi
    ).filter((x) => !taken.has(x.track.id));
    fresh.forEach((x) => taken.add(x.track.id));
    const old = forgotten(history, likedTracks, vi).filter((x) => !taken.has(x.track.id));
    return { shelfTop: top, shelfNew: fresh, shelfOld: old };
  }, [history, likedTracks, localState.files, downloads, vi]);
  // newest play of each song once
  const recentUnique = useMemo(() => {
    const seen = new Set<string>();
    return history
      .filter((ev) => !ev.track.isLive && !seen.has(ev.track.id) && !!seen.add(ev.track.id))
      .slice(0, 12);
  }, [history]);

  // ── the line under the greeting ──
  const [g1, g2] = greetingParts(vi, hour);
  const shortName=name.split(/\s+/).pop() || '';
  const useName=name.length>0;
  const hello=useName ? (vi?'Chào':'Hello') : vi && g1==='Khuya rồi'?'Ngủ':g1;
  const address=useName ? (name.length<=12?name:shortName.length<=12?shortName:vi?'bạn':'there')
    : vi && g1==='Khuya rồi'?'ngon nhé':g2;
  // Keep actual listening insights. Don't spend a row on an empty question
  // when music and direct shortcuts are already available.
  const line = L.insight && (taste || (!currentTrack && !L.doors.length)) ? tasteLine(taste, vi) : null;
  const greeting = (
    <Text style={[styles.greet,small && styles.greetNarrow,low && styles.greetLow]} accessibilityRole="header">
      {hello} <Text style={{ color:fitInk(palette.accent,UI.dark?UI.bg:mix(UI.bg,'#000000',.09)),fontStyle:'italic' }}>{address}</Text>
    </Text>
  );

  // ── charts (only while the block is open) ──
  const country = CHART_COUNTRIES.find((c) => c.code === prefs.chartCountry) || CHART_COUNTRIES[0];
  const globalCode = country.code === 'us' ? 'gb' : 'us';
  const otherCountry = CHART_COUNTRIES.find(c => c.code === globalCode)!;
  const chartsLive = networkReady && isOnline && live('charts');
  const [chartRetry, retryCharts] = useState(0);
  const local = useHomeChart(country.code, chartsLive, fetchChart, chartRetry);
  const secondary = useHomeChart(globalCode, chartsLive, fetchChart, chartRetry);
  const chartLocal = useMemo(() => local.list.filter(t => !isBlocked(t)), [local.list, isBlocked]);
  const chartGlobal = useMemo(() => secondary.list.filter(t => !isBlocked(t)), [secondary.list, isBlocked]);

  // ── radio (loads when the block is first shown) ──
  const radioLive = networkReady && isOnline && live('radio');
  const [stationResult, setStations] = useState<{code:string; list:Track[]}>();
  const stations = stationResult?.code === country.code ? stationResult.list : [];
  const [stationsTry, setStationsTry] = useState(0);
  const [stationsLoading, setStationsLoading] = useState(false);
  useEffect(() => {
    if (!radioLive) return;
    let cancelled = false;
    setStationsLoading(true);
    searchStations({ countrycode: country.code, limit: 14 })
      .then((list) => !cancelled && setStations({code: country.code, list}))
      .catch(() => {})
      .finally(() => !cancelled && setStationsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [country.code, radioLive, stationsTry]);
  const radioShelf = [
    ...(prefs.favoriteStations || []),
    ...stations.filter((x) => !(prefs.favoriteStations || []).some((f) => f.id === x.id)),
  ].filter(t => !isBlocked(t)).slice(0, 16);

  // ── explore: indie (Audius) opens in place; genres ──
  const [indieOpen, setIndieOpen] = useState(false);
  const [allGenres, setAllGenres] = useState(false);
  const [audiusGenre, setAudiusGenre] = useState('');
  const [indieResult, setAudius] = useState<{genre:string; list:Track[]}>();
  const audius = indieResult?.genre === audiusGenre ? indieResult.list.filter(t => !isBlocked(t)) : [];
  const [audiusLoading, setAudiusLoading] = useState(false);
  const [audiusTry, setAudiusTry] = useState(0);
  const indieLive = networkReady && isOnline && live('explore') && indieOpen;
  useEffect(() => {
    if (!indieLive) return;
    let cancelled = false;
    setAudiusLoading(true);
    fetchAudiusTrending(audiusGenre, 'week', 20)
      .then((list) => !cancelled && setAudius({genre: audiusGenre, list}))
      .catch(() => {})
      .finally(() => !cancelled && setAudiusLoading(false));
    return () => {
      cancelled = true;
    };
  }, [audiusGenre, indieLive, audiusTry]);

  // ── mood tabs → a strip of songs right under them (hidden until you pick one) ──
  const [mood, setMood] = useState<string | null>(null);
  type MoodRead = { id:string; status:'loading'|'ok'|'partial'|'unavailable'|'skipped'|'paused'; tracks:Track[] };
  const [moodRead,setMoodRead]=useState<MoodRead>();
  const moodRequest=useRef<AbortController|null>(null);
  const moodShelf=useRef<View>(null);
  const moodHeading=useRef<Text>(null);
  const moodReveal=useRef<string|undefined>(undefined);
  const revealMoodShelf=()=>{
    if(Platform.OS!=='web'||!low||activeTab!=='home'||!mood||moodReveal.current!==mood)return;
    const shelf=moodShelf.current as unknown as HTMLElement|null;
    const list=shelf?.closest<HTMLElement>('[data-testid="home-scroll"]');
    const dock=document.querySelector('[data-testid="app-bottom-dock"]');
    if(!shelf||!list||!dock)return;
    moodReveal.current=undefined;
    const bounds=list.getBoundingClientRect();
    const bottom=Math.min(bounds.bottom,dock.getBoundingClientRect().top)-5;
    // Just once, for the chip the listener pressed. Leave room for its
    // eventual two-line status or first row, not just the loading line.
    const reserve=Math.min(112,bottom-bounds.top-5);
    if(reserve<=0)return;
    const shift=shelf.getBoundingClientRect().top+reserve-bottom;
    if(shift>2)list.scrollTop+=shift;
  };
  const cancelMood=React.useCallback(()=>{
    const request=moodRequest.current;
    moodRequest.current=null;
    request?.abort();
    return !!request;
  },[]);
  useEffect(()=>{
    if(activeTab!=='home'||!isOnline||!L.moods){
      moodReveal.current=undefined;
      if(cancelMood())setMoodRead(read=>read?.status==='loading'?{...read,status:'paused'}:read);
    }
  },[activeTab,isOnline,L.moods,cancelMood]);
  useEffect(()=>()=>{cancelMood();},[cancelMood]);
  const loadMood=async(id:string)=>{
    const category=MOOD_CATEGORIES.find(m=>m.id===id);
    if(!category||activeTab!=='home'||!isOnline||
      (Platform.OS==='web'&&typeof navigator!=='undefined'&&navigator.onLine===false))return;
    cancelMood();
    const owner=new AbortController();
    moodRequest.current=owner;
    setMoodRead(read=>({id,status:'loading',tracks:read?.id===id?read.tracks:[]}));
    try {
      const report=await searchTracks(category.query,'all',owner.signal);
      if(moodRequest.current!==owner||owner.signal.aborted)return;
      const tracks=report.tracks.filter(t=>!t.isLive).slice(0,14);
      setMoodRead(read=>({id,status:report.status,tracks:tracks.length||report.status==='ok'?tracks:read?.id===id?read.tracks:[]}));
    } catch {
      if(moodRequest.current===owner&&!owner.signal.aborted){
        setMoodRead(read=>({id,status:'unavailable',tracks:read?.id===id?read.tracks:[]}));
      }
    } finally {if(moodRequest.current===owner)moodRequest.current=null;}
  };
  const retryMood=()=>{
    if(!mood||moodRequest.current)return;
    // The Retry button becomes unavailable while the request runs. Keep a
    // keyboard listener in this shelf, without moving pointer/touch focus.
    if(Platform.OS==='web'&&isKeyboardTarget(document.activeElement)){
      (moodHeading.current as unknown as HTMLElement|null)?.focus({preventScroll:true});
    }
    void loadMood(mood);
  };
  const pickMood=(id:string|null)=>{
    haptic('selection');
    if(!still)LayoutAnimation.configureNext(LayoutAnimation.create(260,'easeInEaseOut','opacity'));
    if(!id||id===mood){
      moodReveal.current=undefined;
      cancelMood();setMood(null);setMoodRead(undefined);return;
    }
    moodReveal.current=low&&Platform.OS==='web'?id:undefined;
    setMood(id);
    void loadMood(id);
  };
  const moodCat=MOOD_CATEGORIES.find(m=>m.id===mood);
  const moodResult=moodRead?.id===mood?moodRead:undefined;
  const moodTracks=moodResult?.tracks??[];
  const moodState=moodResult?.status??'loading';
  const canRetryMood=(moodState==='partial'||moodState==='unavailable'||moodState==='paused')&&!!mood;
  const moodMessage=moodState==='loading'?(vi?'Đang tìm nhạc…':'Finding music…'):
    moodState==='partial'?(moodTracks.length?(vi?'Một số nguồn chưa phản hồi.':'Some sources did not respond.'):
      (vi?'Chưa có bài từ những nguồn phản hồi.':'No songs from the sources that replied.')):
    moodState==='unavailable'?(vi?'Chưa kết nối được nguồn nhạc.':'Could not reach the music sources.'):
    moodState==='skipped'?(vi?'Chưa có nguồn nhạc bật cho mục này.':'No music source is enabled here.'):
    moodState==='paused'?(vi?'Lượt tìm đang tạm dừng.':'This search is paused.'):
    !moodTracks.length?(vi?'Chưa tìm được bài nào':'Nothing found'):undefined;

  const scrollY = useRef(new Animated.Value(0)).current;
  const reveal = useRevealHub(!still, winH);
  // the greeting drifts up and fades as the page scrolls (the bar's "Trang chủ" takes over)
  const helloStyle = still
    ? null
    : {
        opacity: scrollY.interpolate({
          inputRange: [0, 170],
          outputRange: [1, 0],
          extrapolate: 'clamp',
        }),
        transform: [
          {
            translateY: scrollY.interpolate({
              inputRange: [0, 200],
              outputRange: [0, -30],
              extrapolate: 'clamp',
            }),
          },
        ],
      };
  const pageW = Math.min(380, Math.max(250, winW - 64));

  const [refreshQuick,bumpQuick] = useState(0);
  const [pulling, setPulling] = useState(false);
  const pullRefresh = () => {
    if (pulling) return;
    haptic('light');
    if (L.habits) bumpQuick(n=>n+1);
    if (chartsLive) retryCharts(n => n + 1);
    setPulling(true);
    refreshHomeFeeds()
      .catch(() => {})
      .finally(() => setPulling(false));
  };

  const play = (list: Track[], i = 0) => {
    if (!list.length) return;
    playTrack(list[i], list);
  };
  const shuffled = (list: Track[]) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  // ── Dành riêng cho bạn: each card says why it is here; none claims what the data can't show ──
  const day = localDay();
  const mixPool = useMemo(
    () =>
      dailyMix(
        [
          ...(taste ? taste.topTracks.slice(0, 30) : []),
          ...shelfTop.map((x) => x.track),
          ...likedTracks.slice(0, 60),
          ...recentUnique.map((e) => e.track),
          ...quickPicks,
        ],
        day
      ),
    [taste, shelfTop, likedTracks, recentUnique, quickPicks, day]
  );
  const [quickTurn,rotateQuick]=useState(0);
  const quick=useMemo(()=>quickPlay({
    history,liked:likedTracks,downloads,online:isOnline,blocked:isBlocked,current:currentTrack?.id,
    local:localState.files.filter(f=>f.size>0).map(f=>f.track),
    catalog:prefs.enabledModules.itunes?[...quickPicks,...vnTrending,...globalTrending]:[],
    now:Date.now(),turn:quickTurn
  }),[history,likedTracks,downloads,isOnline,isBlocked,currentTrack?.id,localState.files,prefs.enabledModules.itunes,
      quickPicks,vnTrending,globalTrending,quickTurn,day]);
  const loved=useMemo(()=>listeningSet(orderLikes(likedTracks,history,prefs.likedOrder),isOnline,downloads,localState.files,isBlocked),
    [likedTracks,history,prefs.likedOrder,isOnline,downloads,localState.files,isBlocked,prefs.blacklist]);
  const hourMood =
    MOOD_CATEGORIES.find(
      (m) =>
        m.id ===
        { night: 'chill', morning: 'indie-vn', noon: 'chill', afternoon: 'focus', evening: 'rnb' }[
          daypartOf(hour)
        ]
    ) || MOOD_CATEGORIES[0];
  const partName = vi
    ? {
        night: 'Đêm khuya',
        morning: 'Buổi sáng',
        noon: 'Buổi trưa',
        afternoon: 'Buổi chiều',
        evening: 'Buổi tối',
      }[daypartOf(hour)]
    : {
        night: 'Late night',
        morning: 'Morning',
        noon: 'Midday',
        afternoon: 'Afternoon',
        evening: 'Evening',
      }[daypartOf(hour)];
  // the songs you really play in your peak hours (for "Bạn hay nghe lúc 22–24h")
  const peakTracks = useMemo(() => {
    if (!peak) return [];
    const n = new Map<string, { t: Track; c: number }>();
    const since = Date.now() - PEAK_WINDOW_DAYS * 86400000;
    for (const e of history) {
      if (e.playedAt < since) continue;
      const h = new Date(e.playedAt).getHours();
      if (e.track.isLive || (h !== peak.hour && h !== (peak.hour + 1) % 24)) continue;
      const x = n.get(e.track.id);
      if (x) x.c++;
      else n.set(e.track.id, { t: e.track, c: 1 });
    }
    return [...n.values()].sort((a, b) => b.c - a.c).map((x) => x.t);
  }, [history, peak]);

  // Retain personal recommendations with available audio when the catalogue
  // is off. A named mix must not start a different, unrelated recording.
  const localMix=!isOnline||!prefs.enabledModules.itunes;
  const localCandidate=useMemo(()=>localMix?canListen(downloads,localState.files,isBlocked):undefined,
    [localMix,downloads,localState.files,isBlocked]);
  const playablePick=(song:Track)=>!localCandidate||localCandidate(song,false);
  const dailyRows=localMix?mixPool.filter(playablePick):mixPool;
  const nightRows=localMix?peakTracks.filter(playablePick):peakTracks;
  const revisitRows=localMix?sig.revisit.filter(playablePick):sig.revisit;
  const picks: TopPick[] = [];
  const personal = !!taste || likedTracks.length >= 5;
  if (personal && dailyRows.length >= 4) {
    picks.push({
      id: 'daily',
      label: vi ? 'Mix hằng ngày' : 'Daily mix',
      kicker: vi ? 'Mix 01 · đổi mỗi sáng' : 'Mix 01 · new each morning',
      title: name ? (vi ? `Mix của ${name}` : `${name}’s mix`) : vi ? 'Mix của bạn' : 'Your mix',
      sub: localMix ? dailyRows.length+(vi?' bài trên máy':' songs on device') : taste
        ? vi
          ? `${taste.artists
              .slice(0, 3)
              .map((a) => a.name)
              .join(', ')} và những bài bạn hay nghe`
          : `${taste.artists
              .slice(0, 3)
              .map((a) => a.name)
              .join(', ')} and the songs you play most`
        : vi
          ? `${mixPool.length} bài từ những bài bạn đã thích`
          : `${mixPool.length} songs from what you liked`,
      // the faces of the mix are your own songs (the suggestions only fill the queue)
      art: {
        kind: 'mosaic',
        tracks: (!localMix && taste && taste.topTracks.length >= 4 ? taste.topTracks : dailyRows).slice(0, 4),
      },
      tint: '#2A1E30',
      onPress: () => play(dailyRows),
    });
  }
  const artistRows=taste?.artists[0].tracks.filter(playablePick)??[];
  if (taste && artistRows.length) {
    const a1 = taste.artists[0];
    picks.push({
      id: 'artist',
      label: vi ? `Vì bạn nghe nhiều ${a1.name}` : `Because you play ${a1.name}`,
      kicker: vi ? 'Nghệ sĩ của bạn' : 'Your artist',
      title: a1.name,
      sub: vi
        ? `${durationText(a1.sec, true)} trong ${taste.windowDays} ngày qua · phát các bài bạn nghe nhiều nhất`
        : `${durationText(a1.sec, false)} in ${taste.windowDays} days · your most played`,
      art: { kind: 'cover', track: artistRows[0] },
      tint: '#24161F',
      onPress: () => (localMix || artistRows.length >= 2 || devicePlaybackOnly(artistRows[0],true) ? play(artistRows) : startInstantMix(a1.name)),
    });
  }
  // Only prune Home recommendations. Preserve the history, queue and library.
  // Check only the candidate, never scan the whole downloads directory during playback.
  const recent = sig.resume?.track;
  const existsHere = React.useCallback(() => {
    if (!recent) return false;
    try {
      const local = recent.source === 'local'
        ? localState.files.find(f => f.track.id === recent.id && f.size > 0) : undefined;
      const saved = downloads[recent.id];
      if (local && Platform.OS === 'web') return true;
      const uri = local ? LocalLibrary.fileUri(local.path) :
        saved?.track.source === recent.source && saved.sizeBytes > 0 ? saved.localUri : '';
      if (Platform.OS === 'web') return uri.startsWith('blob:');
      if (!uri.startsWith('file:')) return false;
      const file = new HomeFile(uri);
      return file.exists && file.size > 0;
    } catch { return false; }
  }, [recent, localState.files, downloads]);
  const available = useMemo(() => !currentTrack && activeTab === 'home' &&
    (!isOnline || recent?.source === 'local') && existsHere(), [currentTrack, activeTab, isOnline, recent, existsHere]);
  const feature = homeFeature(L, currentTrack, recent, albums, isOnline, isBlocked, available, spaceView.preferAlbum);
  const featuredId = currentTrack?.id ?? (feature?.kind === 'replay' ? feature.track.id : undefined);
  const otherAlbums = albums.filter(item =>
    (feature?.kind!=='album' || item.id!==feature.album.id) && !L.doors.includes(`album:${item.id}` as const));
  const repeatPicks = sig.repeats.filter(row => row.track.id !== featuredId && playablePick(row.track));
  if (repeatPicks.length) {
    const r = repeatPicks[0];
    picks.push({
      id: 'repeat',
      label: vi ? 'Bạn đang nghe đi nghe lại' : 'On repeat',
      kicker: vi ? `${r.count} lần trong 30 ngày` : `${r.count} plays in 30 days`,
      title: r.track.title,
      sub: r.track.artist,
      art: { kind: 'cover', track: r.track },
      tint: '#1C1A2A',
      onPress: () => play(repeatPicks.map((x) => x.track)),
    });
  }
  const forgottenRows=sig.forgot.map(x=>x.track).filter(playablePick).slice(0,8);
  if (forgottenRows.length) {
    const f = forgottenRows;
    picks.push({
      id: 'forgot',
      label: vi ? 'Lâu rồi chưa nghe' : 'It’s been a while',
      kicker: vi ? 'Đã thích · hơn 30 ngày chưa mở' : 'Liked · not played in 30+ days',
      title: vi ? 'Gặp lại bài cũ' : 'Old favourites',
      sub: f
        .slice(0, 4)
        .map((t) => t.title)
        .join(', '),
      art: { kind: 'mosaic', tracks: f.slice(0, 4) },
      tint: '#1E2224',
      onPress: () => play(f),
    });
  }
  const savedCount=useMemo(()=>localMix?savedMixPool(downloads,isBlocked).length:0,
    [localMix,downloads,isBlocked]);
  const [makingMix,setMakingMix]=useState(false);
  const peakEnd=peak?(peak.hour+2)%24||24:0;
  const peakMix=!localMix&&peak&&peakTracks.length>=5?peak:null;
  const mixArtist=currentTrack&&!devicePlaybackOnly(currentTrack,true)?currentTrack.artist:'';
  const browse=localMix&&!savedCount;
  const mixPick:TopPick={
    id:'mixit',label:'Mix It',kicker:'Mix It',art:{kind:'record',part:daypartOf(hour)},tint:'#361C2C',
    busy:makingMix,browse,
    title:localMix?(vi?'Nhạc đã tải':'Downloads')
      :peakMix?(vi?'Giờ nghe quen':'Your listening hour'):(vi?'Trộn nhạc':'Shuffle mix'),
    sub:makingMix?(vi?'Đang chuẩn bị…':'Preparing…')
      :browse?(vi?'Mở thư viện để chọn nhạc':'Browse your library')
      :localMix?(vi?'Phát ngẫu nhiên '+savedCount+' bài':'Shuffle '+savedCount+(savedCount===1?' song':' songs'))
      :peakMix?(vi?'Bạn hay nghe lúc ':'Often played at ')+peakMix.hour+'–'+peakEnd+'h'
      :mixArtist?(vi?'Gợi ý từ ':'Inspired by ')+mixArtist:'V-Pop, Lo-Fi & R&B',
    onPress:async()=>{
      if(browse)return setActiveTab('library');
      if(peakMix)return play(peakTracks);
      if(makingMix)return;
      setMakingMix(true);
      try{await startInstantMix();}finally{setMakingMix(false);}
    },
    secondaryAction: djEntries ? {
      label: vi ? 'Mô tả mix' : 'Describe a mix',
      onPress: () => void withAiDjEntry(()=>setAiDjVisible(true)),
    } : undefined,
    // the conversational entry: a different door, not a replacement for the form
    tertiaryAction: djEntries ? {
      label: vi ? 'Nói với DJ' : 'Talk to the DJ',
      onPress: () => void withAiDjEntry(()=>setAiDjChatVisible(true)),
    } : undefined,
  };
  if(localMix&&savedCount)picks.unshift(mixPick);
  else if(!localMix||!picks.length||djEntries)picks.push(mixPick);
  if (!localMix && !taste && chartLocal.length >= 4) {
    picks.push({
      id: 'trending',
      label: vi ? 'Đang thịnh hành' : 'Trending',
      kicker: `Top 50 ${vi ? country.vi : country.en}`,
      title: vi ? 'Nghe gì hôm nay' : 'What’s playing today',
      sub: vi
        ? 'Khi bạn nghe nhiều hơn, chỗ này sẽ thành mix của riêng bạn'
        : 'Play more and this becomes your own mix',
      art: { kind: 'mosaic', tracks: chartLocal.slice(0, 4) },
      tint: '#2A0F1A',
      onPress: () => play(chartLocal),
    });
  }

  // ── Mix của bạn: typographic covers; each one only with the data behind it ──
  const mixes: MixCard[] = [];
  if (loved.length >= 5)
    mixes.push({
      id: 'liked',
      word: vi ? 'Yêu thích' : 'Loved',
      title: vi ? 'Mix Yêu thích' : 'Loved mix',
      sub: loved.length+(vi?' bài · ':' songs · ')+(prefs.likedOrder==='saved'?(vi?'Phát trộn':'Shuffle'):likedLabel(prefs.likedOrder,vi)),
      colors: ['#D0587B', '#3A0D1F'],
      onPress: () => play(prefs.likedOrder==='saved'?shuffled(loved):loved),
    });
  if (taste)
    mixes.push({
      id: 'discover',
      word: vi ? 'Khám phá' : 'Discover',
      title: vi ? 'Mix Khám phá' : 'Discovery mix',
      sub: vi
        ? `Mix It mở rộng từ ${taste.artists[0].name}`
        : `Mix It, out from ${taste.artists[0].name}`,
      colors: ['#3F9088', '#0B2A27'],
      onPress: () => startInstantMix(taste.artists[0].name),
    });
  mixes.push({
    id: 'hour',
    word: partName,
    title: vi ? hourMood.labelVi : hourMood.labelEn,
    sub: vi ? 'Hợp với giờ này' : 'Right for the hour',
    colors: hourMood.colors as [string, string],
    onPress: () => startInstantMix(hourMood.query),
  });
  if (hourMood.id !== 'chill') {
    const chill = MOOD_CATEGORIES.find((m) => m.id === 'chill')!;
    mixes.push({
      id: 'chill',
      word: vi ? 'Thư giãn' : 'Chill',
      title: vi ? 'Mix Thư giãn' : 'Chill mix',
      sub: vi ? 'Nhẹ, chậm, ít lời' : 'Soft, slow, few words',
      colors: ['#6F8C6A', '#16210F'],
      onPress: () => startInstantMix(chill.query),
    });
  }
  if (peak && (!localMix || nightRows.length>=5) && (peak.hour >= 21 || peak.hour <= 2))
    mixes.push({
      id: 'night',
      word: vi ? 'Đêm khuya' : 'Late night',
      title: vi ? 'Mix Đêm khuya' : 'Late-night mix',
      sub: vi
        ? `Vì bạn hay nghe lúc ${peak.hour}–${peakEnd}h`
        : `You listen at ${peak.hour}–${peakEnd}h`,
      colors: ['#5B4FBF', '#120F2C'],
      onPress: () =>
        nightRows.length >= 5 ? play(shuffled(nightRows)) : startInstantMix('lofi chill night'),
    });
  if (revisitRows.length >= 5)
    mixes.push({
      id: 'revisit',
      word: vi ? 'Hồi tưởng' : 'Throwback',
      title: vi ? 'Mix Hồi tưởng' : 'Throwback mix',
      sub: vi ? 'Những bài từng nghe nhiều' : 'Songs you used to play a lot',
      colors: ['#B1915A', '#2A1D08'],
      onPress: () => play(revisitRows),
    });

  const shownMixes=localMix?mixes.filter(m=>['liked','night','revisit'].includes(m.id)):mixes;

  const libTabs: ShelfTab[] = [
    {
      id: 'recent',
      label: vi ? 'Gần đây' : 'Recent',
      items: recentUnique
        .filter(e => e.track.id !== featuredId && (!live('picks') || e.track.id !== repeatPicks[0]?.track.id))
        .map(e => ({track: e.track, note: ago(e.playedAt, vi)})),
    },
    { id: 'top', label: vi ? 'Nghe nhiều' : 'Most played', items: shelfTop },
    { id: 'new', label: vi ? 'Mới thêm' : 'New', items: shelfNew },
    { id: 'old', label: vi ? 'Lâu chưa nghe' : 'Forgotten', items: shelfOld },
  ].filter((t) => t.items.length >= (t.id === 'recent' ? 1 : t.id === 'top' ? 4 : 2));

  const head = (
    id: HomeBlockId,
    title: [string, string],
    sub?: string,
    more?: { label: string; onPress: () => void },
    right?: React.ReactNode
  ) => (
    <SectionHead
      title={title}
      sub={sub}
      folded={isFolded(id)}
      onToggle={() => fold(id)}
      more={more}
      right={right}
      accent={palette.accent}
      vi={vi}
    />
  );

  const turn=queuePlaybackToken();
  const [collapsedNext,setCollapsedNext]=useState(true);
  // When physical order already describes playback, use the existing shelf
  // so the listener's Mix It and library shortcuts keep their positions.
  const preview=currentTrack && queue[queueIndex] && listeningOrder.length>0 && repeatMode!=='ONE' && !sleepEndOfTrack;
  const useShelf=preview && !shuffle && live('library');
  if(useShelf)libTabs.push({id:'upcoming',label:vi?'Sắp phát':'Up next',
    items:listeningOrder.slice(0,12).map((slot,i)=>({
      track:queue[slot],note:[String(i+1),recordingYear(queue[slot]),recordingLength(queue[slot])].filter(Boolean).join(' · ')
    }))});
  const upNext=preview && !useShelf && !isFolded('resume') && (
    <View testID="home-upcoming" style={{marginHorizontal:small?16:20,marginTop:13,
      borderTopWidth:1,borderColor:UI.fg(.12),paddingTop:6}}>
      <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
        <Tap accessibilityRole="button" accessibilityState={{expanded:!collapsedNext}}
          accessibilityLabel={vi?'Sắp phát':'Up next'} onPress={()=>setCollapsedNext(v=>!v)}
          style={{flex:1,minWidth:0,minHeight:44,flexDirection:'row',gap:8,alignItems:'center'}}>
          {collapsedNext?<>
            <View style={{width:58,height:44,justifyContent:'center'}}>
              {listeningOrder.slice(0,3).map((slot,i)=>{
                const t=queue[slot];
                return <ArtworkImage key={slot} trackId={t.id} source={{uri:t.artworkUrl}} fallbackSeed={t.title}
                  accessible={false} style={{position:'absolute',left:i*10,zIndex:3-i,
                    width:40-i*3,height:40-i*3,borderRadius:8,borderWidth:1,borderColor:UI.sheet}}/>;
              })}
            </View>
            <View style={{flex:1,minWidth:0,gap:3}}>
              <Text numberOfLines={1} style={{fontSize:12,fontWeight:'700',color:palette.accent}}>
                {vi?'Sắp phát':'Up next'}{'  ·  '}{listeningOrder.length}{vi?' bài':' tracks'}
              </Text>
              <Text numberOfLines={1} style={{fontWeight:'600',fontSize:15,color:UI.text}}>
                {queue[listeningOrder[0]].title}
                {!small&&<Text style={{color:UI.text2,fontSize:13,fontWeight:'400'}}>{' · '+queue[listeningOrder[0]].artist}</Text>}
              </Text>
            </View>
          </>:<Text numberOfLines={1} style={{flex:1,fontFamily:DISPLAY_SERIF,fontSize:24,color:UI.text,fontWeight:'700'}}>
            {vi?'Sắp ': 'Up '}<Text style={{color:palette.accent,fontStyle:'italic',fontWeight:'400'}}>{vi?'phát':'next'}</Text>
          </Text>}
          <Ionicons name={collapsedNext?'chevron-down':'chevron-up'} size={16} color={UI.text2}/>
        </Tap>
        <Tap accessibilityRole="button" testID="home-open-queue" accessibilityLabel={vi?'Xem hàng chờ':'View queue'}
          style={{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'}}
          onPress={()=>{PlayerPaneBus.request('queue');setIsPlayerOpen(true)}}>
          <Ionicons name="list" size={21} color={UI.text}/>
        </Tap>
      </View>
      {!collapsedNext && listeningOrder.slice(0,3).map((i,rank)=>{
        const track=queue[i];
        const info=[recordingYear(track),track.artist,track.album].filter(Boolean).join(' · ');
        return <Tap key={i} testID={'home-next-'+i} accessibilityRole="button"
          accessibilityLabel={(vi?'Phát ngay':'Play now')+' · '+track.title+' · '+info+' · #'+(i+1)}
          onPress={()=>{if(turn===queuePlaybackToken())jumpToQueueIndex(i)}}
          style={{minHeight:58,flexDirection:'row',gap:12,alignItems:'center',paddingVertical:6}}>
          <ArtworkImage trackId={track.id} source={{uri:track.artworkUrl}} fallbackSeed={track.title}
            accessible={false} style={{width:46,height:46,borderRadius:9}}/>
          <View style={{flex:1,minWidth:0,gap:3}}>
            <Text numberOfLines={1} style={{color:UI.text,fontSize:16,fontWeight:'600'}}>{track.title}</Text>
            <Text numberOfLines={1} style={{color:UI.text2,fontSize:13}}>{info}</Text>
          </View>
          <Text style={{fontVariant:['tabular-nums'],fontSize:13,color:UI.text2}}>
            {track.isLive?'LIVE':recordingLength(track)}
          </Text>
          <Ionicons name="play" size={14} color={rank===0?palette.accent:UI.text2}/>
        </Tap>
      })}
    </View>
  );

  const block = (id: HomeBlockId): React.ReactNode => {
    switch (id) {
      case 'resume': {
        if (!feature) return upNext;
        const replay = feature.kind === 'replay';
        const item = replay ? feature.track : feature.album;
        return <><FeaturedCover vi={vi} size={L.coverSize} mode={spaceView.homeCover??coverStyle(L.coverStyle)} title={item.title}
          artist={item.artist} uri={item.artworkUrl} trackId={replay ? feature.track.id : undefined} replay={replay}
          label={replay ? (vi ? 'Nghe lại' : 'Listen again') : !isOnline ? (vi?'Album trên máy':'Downloaded album') : (vi ? 'Album nổi bật' : 'Featured album')}
          onEdit={HomeEditorStore.open}
          onQueue={feature.kind==='album' && currentTrack && (prefs.enabledModules.itunes || !isOnline)
            ? ()=>setQueueAlbum(feature.album) : undefined}
          onOpen={() => {
            if (feature.kind === 'replay') {
              if ((!isOnline || feature.track.source === 'local') && !existsHere()) {
                HomeToast.show(vi ? 'Không tìm thấy tệp trên máy.' : 'File no longer available.');
                return;
              }
              if (!isBlocked(feature.track)) playTrack(feature.track, [feature.track], 0);
            } else if(!isOnline)setQueueAlbum(feature.album);
            else openCollection({ kind: 'album', id: feature.album.id, summary: feature.album });
          }} />{upNext}</>;
      }
      case 'picks':
        return (
          <>
            {head(
              id,
              vi ? ['Dành riêng', 'cho bạn'] : ['Top picks', 'for you']
            )}
            {!isFolded(id) && <PicksRow picks={picks} />}
          </>
        );
      case 'library':
        if (!libTabs.length) return null;
        return (
          <>
            {head(id, vi ? ['Thư viện', 'của bạn'] : ['Your', 'library'], undefined, {
              label: vi ? 'Mở' : 'Open',
              onPress: () => setActiveTab('library'),
            })}
            {!isFolded(id) && (
              <LibraryGrid
                tabs={libTabs}
                accent={palette.accent}
                playingId={currentTrack?.id}
                onPlay={(tab,i)=>{
                  if(tab.id==='upcoming'){
                    if(turn===queuePlaybackToken()&&queue[listeningOrder[i]]===tab.items[i].track)
                      jumpToQueueIndex(listeningOrder[i]);
                    return;
                  }
                  const chosen=tab.items[i].track;
                  if(currentTrack?.id===chosen.id&&currentTrack.source===chosen.source){
                    setIsPlayerOpen(true);
                    return;
                  }
                  const list=listeningSet(tab.items.map(x=>x.track),isOnline,downloads,localState.files,isBlocked);
                  if(!list.includes(chosen)){
                    showToast(vi?'Bản này chưa sẵn sàng phát.':'This recording is unavailable.');
                    return;
                  }
                  void playTrack(chosen,list,0,undefined,undefined,'quick');
                }}
              />
            )}
          </>
        );
      case 'quick':
        if (L.habits && live(id)) return <AdaptiveQuick
          active={quickActive}
          scrolling={scrollLock.moving} original={quick.tracks} local={localState.files}
          featured={feature?.kind==='replay'?feature.track:undefined}
          rotate={()=>{haptic('light');rotateQuick(n=>n+1)}} turn={quickTurn} refresh={refreshQuick}
          onFold={()=>fold(id)} pageW={pageW}/>;
        return (
          <>
            {head(
              id,
              vi ? ['Chọn', 'nhanh'] : ['Quick', 'picks'],
              !quick.tracks.length ? (vi?'Bắt đầu từ một bài yêu thích':'Start with a favourite')
                :quick.reason==='recent'?(vi?'Theo gu nghe gần đây':'From recent listening')
                :quick.reason==='library'?(vi?'Từ thư viện của bạn':'From your library'):(vi?'Khám phá âm nhạc':'Discover music'),
              quick.tracks.length>1 ? {label:vi?'Đổi gợi ý':'Shuffle picks',onPress:()=>{haptic('light');rotateQuick(n=>n+1)}}
                :undefined
            )}
            {!isFolded(id) && (quick.tracks.length ?
              <QuickPages key={quickTurn} tracks={quick.tracks} pageW={pageW}/> :
              <Tap accessibilityRole="button" onPress={()=>setActiveTab(isOnline?'search':'library')}
                style={{marginHorizontal:20,paddingVertical:12,flexDirection:'row',alignItems:'center',gap:12}}>
                <Ionicons name={isOnline?'search':'musical-notes-outline'} size={21} color={palette.accent}/>
                <Text style={{flex:1,color:UI.text,fontSize:15}}>{isOnline?(vi?'Tìm bài hát để nghe':'Find a song to play'):(vi?'Thêm nhạc trên máy':'Add music from this device')}</Text>
                <Ionicons name="chevron-forward" size={17} color={palette.accent}/>
              </Tap>)}
          </>
        );
      case 'mixes':
        if(!shownMixes.length)return null;
        return (
          <>
            {head(
              id,
              vi ? ['Mix', 'của bạn'] : ['Your', 'mixes'],
              vi ? 'Mix It trộn sẵn · chạm là phát' : 'Ready-made by Mix It · tap to play'
            )}
            {!isFolded(id) && <MixRow mixes={shownMixes} />}
          </>
        );
      case 'memories': {
        if (!memory || annual) return null;
        const d = new Date(memory.at);
        const quote: [string, string, string] = memory.topArtist
          ? vi
            ? ['Bạn nghe ', memory.topArtist, ` suốt ${durationText(memory.minutes * 60, true)}.`]
            : ['You played ', memory.topArtist, ` for ${durationText(memory.minutes * 60, false)}.`]
          : ['', '', memoryLine(memory, vi)];
        return (
          <MemoryBanner
            kicker={`${memoryKicker(memory, vi)} · ${d.getDate()}/${d.getMonth() + 1}`}
            quote={quote}
            detail={memoryLine(memory, vi)}
            tracks={memory.tracks}
            vi={vi}
            onPlay={() => play(memory.tracks)}
            onShuffle={() => play(shuffled(memory.tracks))}
            onDismiss={() => {
              haptic('selection');
              LayoutAnimation.configureNext(
                LayoutAnimation.create(240, 'easeInEaseOut', 'opacity')
              );
              memoryHiddenDay = localDay();
              appDurable.write(MEMORY_HIDDEN_KEY, memoryHiddenDay).catch(() => undefined);
              setDismissedDay(memoryHiddenDay);
              showToast(
                vi
                  ? 'Đã ẩn kỷ niệm hôm nay · tắt hẳn trong nút ⋯'
                  : 'Hidden for today · turn off in ⋯'
              );
            }}
          />
        );
      }
      case 'charts':
        return (
          <>
            {head(
              id,
              vi ? ['Bảng', 'xếp hạng'] : ['The', 'charts'],
              vi ? 'Apple Music · hôm nay' : 'Apple Music · today',
              { label: vi ? 'Tất cả' : 'See all', onPress: () => openCharts() }
            )}
            {!isFolded(id) && (
              <ChartBlock
                segs={[
                  {
                    id: 'local',
                    label: vi ? country.vi : country.en,
                    list: chartLocal,
                    moves: local.moves,
                    loading: local.loading,
                  },
                  {
                    id: 'global',
                    label: vi ? otherCountry.vi : otherCountry.en,
                    list: chartGlobal,
                    moves: secondary.moves,
                    loading: secondary.loading,
                  },
                ]}
                chips={CHART_GENRES.filter((g) => g.id === 18 || g.id === 51 || g.id === 20).map(
                  (g) => ({ label: vi ? g.vi : g.en, onPress: (seg) => openCharts(g.id, seg === 'global' ? globalCode : country.code) })
                )}
                accent={palette.accent}
                playingId={currentTrack?.id}
                onPlay={(t, list) => playTrack(t, list)}
                onAll={(seg) => openCharts(null, seg === 'global' ? globalCode : country.code)}
                vi={vi}
              />
            )}
          </>
        );
      case 'albums':
        if (!otherAlbums.length) return null;
        return (
          <>
            {head(
              id,
              !isOnline ? (vi?['Album','trên máy']:['Saved','albums']) : vi ? ['Album', 'nổi bật'] : ['Featured', 'albums'],
              !isOnline ? (vi?'Chọn những bài đã tải':'Choose downloaded songs') : vi ? 'Album mới đáng nghe' : 'New albums worth a listen'
            )}
            {!isFolded(id) && (
              <AlbumRow
                albums={otherAlbums}
                onOpen={(alb) => !isOnline ? setQueueAlbum(alb) : openCollection({ kind: 'album', id: alb.id, summary: alb })}
              />
            )}
          </>
        );
      case 'radio':
        return (
          <>
            {head(
              id,
              vi ? ['Radio', 'trực tiếp'] : ['Live', 'radio'],
              vi ? 'Đài bạn lưu ở đầu · giữ lâu để lưu' : 'Saved stations first · hold to save',
              { label: vi ? 'Tất cả đài' : 'All stations', onPress: openRadio }
            )}
            {!isFolded(id) &&
              (radioShelf.length ? (
                <RadioRow
                  stations={radioShelf}
                  playingId={currentTrack?.id}
                  accent={palette.accent}
                  still={still}
                  onPlay={(st) => st.id===currentTrack?.id?togglePlay():playTrack(st, radioShelf)}
                  onLong={toggleFavoriteStation}
                />
              ) : stationsLoading ? (
                <ActivityIndicator style={{ marginVertical: 24 }} color={palette.accent} />
              ) : (
                <Tap onPress={() => setStationsTry((n) => n + 1)} style={styles.retry}>
                  <Text style={styles.emptyInline}>
                    {vi ? 'Chưa tải được danh sách đài' : 'Couldn’t load stations'}
                  </Text>
                  <Text style={[styles.linkText, { color: palette.accent, marginTop: 4 }]}>
                    {vi ? 'Thử lại' : 'Try again'}
                  </Text>
                </Tap>
              ))}
          </>
        );
      case 'explore': {
        const genres = CHART_GENRES.filter((g) => g.id !== null).slice(0, allGenres ? 12 : 6);
        return (
          <>
            {head(id, vi ? ['Khám phá', 'thêm'] : ['Explore', 'more'], undefined, {
              label: allGenres ? (vi ? 'Thu gọn' : 'Less') : vi ? 'Thêm' : 'More',
              onPress: () => {
                LayoutAnimation.configureNext(
                  LayoutAnimation.create(260, 'easeInEaseOut', 'opacity')
                );
                setAllGenres((v) => !v);
              },
            })}
            {!isFolded(id) && (
              <>
                <GenreTiles
                  genres={genres.map((g) => ({
                    id: String(g.id),
                    label: vi ? g.vi : g.en,
                    icon: g.icon,
                    tint: g.tint,
                    onPress: () => openCharts(g.id),
                  }))}
                />
                <NumberedList
                  items={[
                    {
                      id: 'indie',
                      title: 'Indie · Audius',
                      sub: vi ? 'Nghệ sĩ độc lập đang lên' : 'Independent artists on the rise',
                      open: indieOpen,
                      onPress: () => setIndieOpen((v) => !v),
                    },
                    {
                      id: 'local',
                      title: vi ? 'Nhạc trên máy' : 'On this iPhone',
                      sub: vi ? 'MP3, FLAC từ thư mục của bạn' : 'MP3, FLAC from your folders',
                      onPress: () => LocalLibrary.open(),
                    },
                    {
                      id: 'list',
                      title: vi ? 'Tìm cả danh sách' : 'Find a whole list',
                      sub: vi ? 'Dán nhiều tên bài một lúc' : 'Paste many song names at once',
                      onPress: () => openImport('list'),
                    },
                  ]}
                >
                  <View style={styles.indie}>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.indieChips}
                      accessibilityRole="tablist"
                    >
                      {AUDIUS_GENRES.map((g) => {
                        const on = audiusGenre === g.id;
                        return (
                          <Tap
                            key={g.id || 'all'}
                            onPress={() => setAudiusGenre(g.id)}
                            accessibilityRole="tab"
                            style={[
                              homeStyles.chip,
                              on && { backgroundColor: UI.text, borderColor: 'transparent' },
                            ]}
                            accessibilityState={{ selected: on }}
                          >
                            <Text style={[homeStyles.chipText, on && { color: UI.inv }]}>
                              {vi ? g.vi : g.en}
                            </Text>
                          </Tap>
                        );
                      })}
                    </ScrollView>
                    {audiusLoading && audius.length === 0 ? (
                      <ActivityIndicator style={{ marginVertical: 18 }} color={palette.accent} />
                    ) : audius.length === 0 ? (
                      <Tap onPress={() => setAudiusTry((n) => n + 1)} style={styles.retry}>
                        <Text style={styles.emptyInline}>
                          {vi ? 'Chưa tải được nhạc indie' : 'Couldn’t load indie tracks'}
                        </Text>
                        <Text style={[styles.linkText, { color: palette.accent, marginTop: 4 }]}>
                          {vi ? 'Thử lại' : 'Try again'}
                        </Text>
                      </Tap>
                    ) : (
                      audius
                        .slice(0, 5)
                        .map((song, idx) => (
                          <TrackRow
                            key={song.id}
                            track={song}
                            queueContext={audius}
                            indexBadge={idx + 1}
                          />
                        ))
                    )}
                    {audius.length > 0 && (
                      <Tap onPress={() => play(audius)} style={styles.retry}>
                        <Text style={[styles.linkText, { color: palette.accent }]}>
                          {vi
                            ? `Phát cả ${audius.length} bài · Audius`
                            : `Play all ${audius.length} · Audius`}
                        </Text>
                      </Tap>
                    )}
                  </View>
                </NumberedList>
              </>
            )}
          </>
        );
      }
    }
  };

  const visible = L.order.filter(id=>shown(id) && (isOnline ||
    (id!=='charts' && id!=='radio' && id!=='explore')));
  const output=adaptive && !currentTrack && spaces.confirmedPort==='Headphones' ? AudioOutput.snapshot():undefined;
  const headphones=!!output && wired(spaces.confirmedPort,output.supported,output.route?.outputs);
  const holdFrame = adaptive ? scrollLock.moving : undefined;
  const allHidden = !L.order.some(shown);
  const badges: Partial<Record<DoorId, string>> = {
    liked: count(likedTracks.length),
    downloads: count(Object.keys(downloads).length),
    playlists: count(playlists.length),
    local: count(localState.files.length),
  };

  return (
    <RevealProvider value={reveal}>
      <View style={{ flex: 1 }}>
        {repair && <PlaylistPinSheet {...repair} close={()=>setRepair(undefined)}/>}
        {queueAlbum && <AlbumQueueSheet saved={localAlbums.find(a=>a.id===queueAlbum.id)} album={queueAlbum} close={()=>setQueueAlbum(undefined)}/>}
        {auraColors && (
          <HomeAura
            colors={auraColors}
            scrollY={scrollY}
            still={auraStill}
            strength={auraStrength}
            top={insets.top}
          />
        )}
        <Animated.ScrollView testID="home-scroll" {...(holdFrame?{}:homeFocus)}
          onTouchStart={scrollLock.touch} onTouchEnd={scrollLock.lift} onTouchCancel={scrollLock.lift}
          onMomentumScrollBegin={()=>{setGliding(true);scrollLock.mark()}}
          onMomentumScrollEnd={()=>{setGliding(false);scrollLock.settle()}}
          onScrollBeginDrag={()=>{setGliding(!!L.habits);scrollLock.mark()}}
          onScrollEndDrag={()=>{setGliding(false);scrollLock.settle()}}
          ref={scrollRef as any}
          style={{ flex: 1 }}
          contentContainerStyle={[styles.content,clearance!=null&&{paddingBottom:clearance}]}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
            useNativeDriver: true,
            listener: reveal
              ? (e: any) => reveal.onScroll(e.nativeEvent.contentOffset.y)
              : undefined,
          })}
          refreshControl={
            <RefreshControl
              refreshing={pulling}
              onRefresh={pullRefresh}
              tintColor={palette.accent}
              colors={[palette.accent]}
              progressBackgroundColor="#1A1A24"
            />
          }
        >
          <HomeFootprint hold={holdFrame}>
          {/* ── masthead: date · greeting · what you've been playing ── */}
          <Animated.View style={[styles.mast,small&&{paddingHorizontal:16},low&&{paddingTop:0},helloStyle]}>
            <View style={styles.mastTop}>
              <View style={{flex:1,minWidth:0}}>
                <View style={styles.stamp}>
                  <Text testID="home-date" accessibilityLabel={dateLine(vi)} style={styles.date}>
                    {dateLine(vi,undefined,small||fontScale>1.25)}
                  </Text>
                  {!isOnline&&prefs.offlinePill!==false&&
                    <InlineOfflineStatus vi={vi} testID="home-network-status" compact={small||fontScale>1.25}/>}
                </View>
                {low && !annual && greeting}
              </View>
              {/* The conversation is the primary door; the form is one tap inside it. Two
                  half-width buttons in the masthead made neither findable. */}
              {djEntries && <Tap
                onPress={() => void withAiDjEntry(()=>setAiDjChatVisible(true))}
                style={styles.aiDjEntry}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={vi ? 'Nói với AI DJ' : 'Talk to AI DJ'}
              >
                <Ionicons name="sparkles" size={13} color={UI.gold} />
                <Text style={styles.aiDjEntryText}>{chatWorking ? (vi?'DJ đang trả lời…':'DJ is working…') : (vi ? 'Hỏi DJ' : 'Ask DJ')}</Text>
              </Tap>}
              <Tap
                accessibilityRole="button" testID="home-options" onPress={HomeEditorStore.open}
                style={styles.iconBtn}
                hitSlop={6}
                accessibilityLabel={
                  vi ? 'Lối tắt và tuỳ chỉnh trang chủ' : 'Shortcuts and Home options'
                }
              >
                <Ionicons name="ellipsis-horizontal" size={19} color={UI.text} />
              </Tap>
              <Tap accessibilityRole="button"
                onPress={() => setIsRecapOpen(true)}
                onLongPress={HomeEditorStore.open}
                style={styles.avatar}
                hitSlop={6}
                accessibilityLabel={vi ? 'Thẻ nghe nhạc của bạn' : 'Your listening card'}
              >
                <HomePortrait name={name} />
              </Tap>
            </View>
            {annual && year ? <View style={styles.annual}>
              <Tap testID="annual-replay" accessibilityRole="button" style={styles.annualLink}
                onPress={() => setIsRecapOpen(true, year)}>
                <ArtworkImage trackId={annual.track.id} source={{uri: annual.track.artworkUrl}} fallbackSeed={annual.track.title} style={styles.annualCover}/>
                <View style={{flex: 1}}>
                  <Text style={styles.dateSmall}>{vi ? 'NHÌN LẠI' : 'REPLAY'} · {year}</Text>
                  <Text style={styles.annualTitle}>{vi ? 'Cảm ơn bạn đã cùng nghe.' : 'Thanks for listening.'}</Text>
                  <Text numberOfLines={1} style={styles.insight}>{vi ? 'Nghe lại' : 'Revisit'} · {annual.track.title}  ›</Text>
                </View>
              </Tap>
              <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Ẩn lời chúc năm mới' : 'Dismiss New Year greeting'}
                style={styles.dismissYear} onPress={() => {
                  setHiddenYear(year);
                  void appDurable.write('@holysic/replay_dismissed', year).catch(() => undefined);
                }}><Ionicons name="close" size={18} color={UI.text2}/></Tap>
            </View> : <>
            {!low && greeting}
            <ProfileSignature home />
            {line ? (
              <Text numberOfLines={2} style={styles.insight}>
                {line[0]}
                {line[1] ? <Text style={styles.insightBold}>{line[1]}</Text> : null}
                {line[2]}
              </Text>
            ) : null}
            </>}
            <SpaceEntry home />
            {djEntries && latestScheduledDraft && <View style={{flexDirection:'row',alignItems:'center',maxWidth:'100%'}}>
            <Tap ref={scheduleLauncher} testID={latestScheduledDraft.retry?'schedule-home-playback':latestScheduledDraft.text?'schedule-home-result':'schedule-home-draft'} accessibilityRole="button" feedback="opacity"
              onPress={() => void withAiDjEntry(() => setScheduleOpen(latestScheduledDraft))}
              style={{alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:7,minHeight:44,flexShrink:1,maxWidth:'100%'}}>
              <Ionicons name="calendar-outline" size={16} color={UI.gold}/>
              <Text style={{color:UI.text2,fontSize:13,fontWeight:'600',flexShrink:1}}>{latestScheduledDraft.retry?(vi?'Bài hẹn chưa phát · Xem lý do':'Scheduled song did not play · Review'):latestScheduledDraft.text?(vi?'Kết quả từ Lịch DJ':'DJ schedule result'):(vi?'Bản nháp từ Lịch DJ':'Scheduled DJ draft')}</Text>
              <Ionicons name="chevron-forward" size={12} color={UI.text3}/>
            </Tap>
            {!!latestScheduledDraft.retry&&<Tap testID="schedule-home-dismiss" accessibilityRole="button"
              accessibilityLabel={vi?'Ẩn nhắc lịch phát':'Hide playback notice'} feedback="opacity"
              style={{width:44,height:44,alignItems:'center',justifyContent:'center'}}
              onPress={()=>setDismissedPlay(seen=>[...seen.slice(-34),latestScheduledDraft.retry!])}>
              <Ionicons name="close" size={16} color={UI.text2}/>
            </Tap>}
            </View>}
          </Animated.View>

          </HomeFootprint>
          <HomeFootprint hold={holdFrame}>
          {isOnline && L.moods && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.moodRow,low&&{paddingTop:0}]}
              accessibilityRole="tablist"
            >
              {[{ id: null as string | null, vi: 'Dành cho bạn', en: 'For you' }]
                .concat(MOOD_CATEGORIES.map((m) => ({ id: m.id, vi: m.labelVi, en: m.labelEn })))
                .map((m) => {
                  const on = mood === m.id;
                  return (
                    <Tap
                      key={m.id || 'you'}
                      feedback="opacity"
                      onPress={() => pickMood(m.id)}
                      style={styles.mood}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[styles.moodText, on && { color: UI.text }]}>
                        {vi ? m.vi : m.en}
                      </Text>
                      <View
                        style={[
                          styles.moodDot,
                          { backgroundColor: palette.accent },
                          !on && { opacity: 0, transform: [{ scale: 0 }] },
                        ]}
                      />
                    </Tap>
                  );
                })}
            </ScrollView>
          )}
          {isOnline && L.moods && moodCat && (
            <View ref={moodShelf} onLayout={revealMoodShelf}
              style={[styles.moodStrip,low&&styles.shortMoodStrip]} testID="home-mood-results">
              <View style={[styles.moodHead,low&&styles.shortMoodHead]}>
                <Text ref={moodHeading} accessibilityRole="header" {...(Platform.OS==='web'?{tabIndex:-1}:{})}
                  style={styles.moodTitle}>{vi?moodCat.labelVi:moodCat.labelEn}</Text>
                {moodTracks.length>0&&<Tap feedback="opacity" accessibilityRole="button"
                  onPress={()=>play(moodTracks)} style={styles.moodAction}>
                  <Text style={[styles.moodActionText,{color:palette.accent}]}>{vi?'Phát tất cả':'Play all'}</Text>
                </Tap>}
                <Tap onPress={()=>pickMood(null)} feedback="opacity" style={styles.moodDismiss}
                  accessibilityRole="button" testID="home-mood-close"
                  accessibilityLabel={vi?'Đóng danh sách theo tâm trạng':'Close mood results'}>
                  <Ionicons name="close" size={18} color={UI.text2}/>
                </Tap>
              </View>
              {moodTracks.length>0&&<CoverStrip tracks={moodTracks} onPlay={i=>play(moodTracks,i)}/>}
              {!!moodMessage&&<View style={[styles.moodStatus,low&&styles.shortMoodStatus]}>
                {moodState==='loading'&&<ActivityIndicator size="small" color={palette.accent}/>}
                <Text style={styles.moodStatusText} accessibilityLiveRegion="polite">{moodMessage}</Text>
                {canRetryMood&&<Tap testID="home-mood-retry" accessibilityRole="button" feedback="opacity"
                  style={[styles.moodAction,low&&styles.shortMoodAction]} onPress={retryMood}>
                  <Ionicons name="reload" size={15} color={palette.accent}/>
                  <Text style={[styles.moodActionText,{color:palette.accent}]}>
                    {moodState==='paused'?(vi?'Tiếp tục':'Resume'):(vi?'Thử lại':'Try again')}
                  </Text>
                </Tap>}
              </View>}
            </View>
          )}

          </HomeFootprint>
          <HomeFootprint hold={holdFrame}>
            <Pins playlists={playlists} downloads={downloads} labels={labels} doors={L.doors} badges={badges} onDoor={openHomeDoor} vi={vi} />
          </HomeFootprint>

          {lostPin && L.doors.includes(lostPin) && (
            <View style={{marginHorizontal:18,marginTop:14,gap:6}}>
              <View style={{flexDirection:'row',alignItems:'center'}}>
                <Text accessibilityRole="alert" style={{flex:1,color:UI.text,fontSize:15,fontWeight:'600'}}>
                  {vi?`Không tìm thấy thư mục ở ô ${L.doors.indexOf(lostPin)+1}.`
                    :`Folder unavailable in slot ${L.doors.indexOf(lostPin)+1}.`}
                </Text>
                <Tap onPress={dismissLost} accessibilityRole="button" accessibilityLabel={vi?'Đóng':'Close'}
                  style={{width:44,height:44,alignItems:'center',justifyContent:'center'}}>
                  <Ionicons name="close" size={20} color={UI.text2}/>
                </Tap>
              </View>
              <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
                <Tap onPress={()=>openHomeDoor(lostPin,true)} accessibilityRole="button"
                  disabled={retrying || folders.loading}
                  style={{minHeight:44,justifyContent:'center',paddingHorizontal:14,borderRadius:14,backgroundColor:palette.accent}}>
                  <Text accessibilityLiveRegion="polite" style={{color:palette.onAccent,fontWeight:'600'}}>
                    {retrying || folders.loading ? (vi?'Đang tìm…':'Checking…') : (vi?'Kết nối lại thư mục':'Reconnect folder')}
                  </Text>
                </Tap>
                <Tap onPress={removeLost} accessibilityRole="button" disabled={retrying}
                  style={{minHeight:44,justifyContent:'center',paddingHorizontal:14}}>
                  <Text style={{color:UI.text,fontWeight:'600'}}>{vi?'Bỏ ghim':'Unpin'}</Text>
                </Tap>
              </View>
            </View>
          )}
          {(adaptive ? L.order.filter(shown) : visible).map((id) => (
            <Reveal key={id} id={id}>
              <HomeFootprint hold={holdFrame} region={live(id)?id:undefined}>
                {visible.includes(id) && block(id)}
                {id==='resume'&&!isFolded(id)&&<Sessions place="home" headphones={headphones} scrolling={scrollLock.moving}/>}
              </HomeFootprint>
            </Reveal>
          ))}

          {allHidden && (
            <Tap onPress={HomeEditorStore.open} style={styles.emptyCard}>
              <Ionicons name="eye-off-outline" size={20} color={UI.text3} />
              <Text style={styles.empty}>
                {vi
                  ? 'Bạn đã ẩn mọi mục — chạm để chọn lại'
                  : 'Every block is hidden — tap to choose'}
              </Text>
            </Tap>
          )}

          <Tap onPress={HomeEditorStore.open} style={styles.editFoot}>
            <Ionicons name="color-wand-outline" size={14} color={UI.text2} />
            <Text style={styles.editFootText}>
              {vi ? 'Sửa trang chủ' : 'Edit Home'}
              <Text style={{ color: UI.text3, fontWeight: '500' }}>
                {'  ·  '}
                {visible.length}/{HOME_BLOCKS.length} {vi ? 'mục' : 'blocks'}
              </Text>
            </Text>
          </Tap>
        </Animated.ScrollView>
        <ScrollEdgeBar
          scrollY={scrollY}
          title={vi ? 'Trang chủ' : 'Home'}
          from={80}
          to={130}
          fontFamily={DISPLAY_SERIF}
        />
        {djEntries && scheduleOpen && <SheetModal visible title={vi?'Lịch DJ':'DJ schedules'}
          closeLabel={scheduleView==='schedules'?(vi?'Đóng':'Close'):(vi?'Về lịch':'Back to schedules')} onClose={closeSchedule}>
          <MusicSchedulePanel key={scheduleOpen.id+':'+scheduleOpen.at+':'+scheduleOpen.anchor} vi={vi} request="" initialDraft={scheduleOpen}
            navigation={scheduleBack} onViewChange={setScheduleView}/>
        </SheetModal>}
        {master && (aiOnline || warmEditors) && <>
        {djEntries && workbenchOpen && <AiDjMixWorkbench vi={vi} onClose={()=>{setWorkbenchOpen(false);setAiDjChatVisible(true);}}
          onOpenSettings={()=>{setWorkbenchOpen(false);openSettingsPage('ai',undefined,{source:'workbench',open:()=>{setActiveTab('home');setWorkbenchOpen(true);}});setActiveTab('settings');}}/>}
        <AiDjChatModal
          visible={djEntries && aiDjChatVisible} onBusyChange={setChatWorking}
          pickedItem={pickedItem} clearPickedItem={clearPickedItem}
          incomingMusicShare={musicShare} dismissMusicShare={dismissMusicShare}
          onClose={() => {clearPickedItem();setAiDjChatVisible(false);}}
          onOpenSettings={(door) => {
            clearPickedItem();setAiDjChatVisible(false);
            // land on the AI page itself, not whichever settings page was last open
            openSettingsPage('ai',door,{source:'chat',open:()=>{setActiveTab('home');setAiDjChatVisible(true);}});
            setActiveTab('settings');
          }}
          mixStatus={mixStatus}
          onOpenWorkbench={() => {
            setAiDjChatVisible(false);
            setWorkbenchOpen(true);
          }}
          onOpenComposer={() => {
            clearPickedItem();setAiDjChatVisible(false);
            setAiDjVisible(true);
          }}
        />
        <AiDjComposerModal
          visible={djEntries && aiDjVisible} onRunningChange={setComposerWorking}
          onClose={() => setAiDjVisible(false)}
          onUseStandardMix={() => {
            setAiDjVisible(false);
            void startInstantMix();
          }}
          onOpenSettings={(door) => {
            setAiDjVisible(false);
            openSettingsPage('ai',door,{source:'composer',open:()=>{setActiveTab('home');setAiDjVisible(true);}});
            setActiveTab('settings');
          }}
          onOpenChat={() => {
            setAiDjVisible(false);
            setAiDjChatVisible(true);
          }}
        />
        </>}
      </View>
    </RevealProvider>
  );
};

const styles = themedSheet(() => ({
  content: { paddingBottom: 180 },
  center: { textAlign: 'center', paddingVertical: 16 },
  annual: {flexDirection: 'row', alignItems: 'flex-start', marginTop: 16},
  annualLink: {flex: 1, flexDirection: 'row', gap: 16, alignItems: 'center'},
  annualCover: {width: 76, height: 88, borderRadius: 7, transform: [{rotate: '-4deg'}]},
  annualTitle: {fontFamily: DISPLAY_SERIF, fontSize: 26, lineHeight: 30, color: UI.text, marginTop: 5},
  dateSmall: {color: UI.gold, fontSize: 11, fontWeight: '700', letterSpacing: 1.4},
  dismissYear: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
  mast: { paddingHorizontal: 20, paddingTop: 8 },
  mastTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stamp: {minWidth:0,flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:5,rowGap:0},
  date: {
    color: UI.text2,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.8,
    flexShrink:1,
  },
  aiDjEntry: {
    minHeight: 44,
    maxWidth: '46%',
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,

  },
  aiDjEntryText: { flexShrink:1,color: UI.text2, fontSize: 13, fontWeight: '600' },
  iconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: UI.fg(.15),
    backgroundColor: UI.fg(0.05),
  },
  greet: {
    color: UI.text,
    fontSize: 39,
    lineHeight: 43,
    fontStyle: 'normal',
    fontWeight: '500',
    letterSpacing: -0.5,
    fontFamily: DISPLAY_SERIF,
    marginTop: 4,
  },
  greetLow: {fontSize: 25, lineHeight: 29, marginTop: 1},
  greetNarrow: { fontSize: 32, lineHeight: 36 },
  insight: { color: UI.text2, fontSize: 14, lineHeight: 21, marginTop: 8 },
  insightBold: { color: UI.text, fontWeight: '600' },
  moodRow: { paddingHorizontal: 20, gap: 20, paddingTop: 6 },
  mood: { alignItems: 'center', minHeight:44,justifyContent:'center' },
  moodText: { color: UI.text2, fontSize: 13.5, fontWeight: '600' },
  moodDot: { width: 4, height: 4, borderRadius: 2, marginTop: 6 },
  moodStrip: { paddingTop: 12 },
  moodHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  moodTitle: { flex:1,minWidth:0,color:UI.text,fontSize:22,lineHeight:27,
    fontStyle:'italic',fontFamily:DISPLAY_SERIF },
  moodStatus:{marginHorizontal:20,paddingVertical:8,flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:10,
    borderTopWidth:1,borderColor:UI.fg(.12)},
  shortMoodStrip:{paddingTop:0},
  shortMoodHead:{marginBottom:0},
  shortMoodStatus:{paddingTop:3,paddingBottom:5},
  shortMoodAction:{alignSelf:'flex-start'},
  moodStatusText:{flexGrow:1,flexShrink:1,flexBasis:155,color:UI.text2,fontSize:13.5,lineHeight:19},
  moodAction:{minWidth:44,minHeight:44,maxWidth:'52%',paddingHorizontal:6,gap:6,flexDirection:'row',alignItems:'center',justifyContent:'center'},
  moodActionText:{fontSize:14,lineHeight:19,fontWeight:'600',flexShrink:1},
  moodDismiss:{width:44,height:44,flexShrink:0,alignItems:'center',justifyContent:'center'},
  empty: { color: UI.text3, fontSize: 13.5, paddingHorizontal: 20, paddingVertical: 10 },
  emptyCard: {
    margin: 20,
    marginTop: 30,
    padding: 18,
    borderRadius: 18,
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: UI.fg(0.16),
  },
  editFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    gap: 8,
    marginTop: 48,
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.05),
  },
  editFootText: { color: UI.text2, fontSize: 13, fontWeight: '600' },
  retry: { alignItems: 'center', paddingVertical: 12 },
  emptyInline: { color: UI.text3, fontSize: 13.5 },
  linkText: { fontSize: 13, fontWeight: '700' },
  indie: { paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: UI.fg(0.1) },
  indieChips: { gap: 7, paddingTop: 4, paddingBottom: 10 },
}));
