import {BrowseField} from '../ui/BrowseField';
import {folio} from '../../theme/listeningFolio';
import { browseFocus } from '../library/browseFocus';
import {useListeningAvailability} from '../library/ListeningSet';
import {PlaylistJacket} from '../library/PlaylistJacket';
import {useCheckedKeys} from '../ui/useCheckedKeys';
import {ListeningFilters} from '../library/ListeningFilters';
import {PlaylistHomeSheet,homeOption} from '../home/PlaylistHomeSheet';
import {buildFilters,playWindow,listeningFilterLabel,type ListeningFilter} from '../../services/library/playlistView';
import {likedLabel,orderLikes,likedRuntime} from '../../services/library/likedListening';
import { origin as playbackOrigin } from '../../services/playback/playerLook';
import { collectionCursor, shuffledTracks } from '../../services/library/listeningQueue';
import {recordingFacts,recordingHints} from '../../services/library/recordingHints';
import {editionKey} from '../../services/playback/recordingIdentity';
import {newPlaylistTarget} from '../../services/library/playlistSingleAdd';
import {TrackPlaylistModal} from '../library/TrackPlaylistPicker';
import {StyleStudio} from '../player/StyleStudio';
import {useCollectionCoverTone} from '../library/collectionArtMaterial';
import {sleeveBackdrop} from '../../theme/collectionTone';
import {influence as musicColorInfluence} from '../../theme/musicColors';
import {mix} from '../../theme/colorMath';
import {fitInk} from '../../services/ui/signature';
import {albumKey} from '../../services/playback/playerLook';
import {SheetModal} from '../ui/SheetModal';
import { useAiDjEntries, withAiDjEntry } from '../../services/ai-dj/entryVisibility';
import { pickAiDjItem } from '../../services/ai-dj/itemPicker';
import { askAiDjAboutPlaylist } from '../../services/ai-dj/itemPickerActions';
// Dedicated Album / Artist / Playlist / Liked / Offline / Tag Detail View

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArtistBioCard } from '../ArtistBioCard';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  LayoutAnimation,
  Modal,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import {useDeviceArtists} from '../../hooks/useDeviceIndex';
import {albumsOf} from '../../services/library/deviceArtists';
import { ArtworkImage, useArtworkUri } from '../ArtworkImage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../../constants/i18n';
import { DISPLAY_SERIF, relativeLuminance, resolveFontFamily } from '../../constants/theme';
import { HALO_GOLD } from '../brand/HaloGlow';
import { type CollectionTarget, useHolySic } from '../../context/HolySicContext';
import { OfflineSheet } from '../download/OfflineSheet';
import { matchingDownload } from '../../services/download/downloadRecord';
import { AlbumSummary, ArtistSummary, Track, type DownloadedTrackMeta } from '../../types/music';
import {originalPositions} from '../../services/ui/handedness';
import {swipeTouchOutside} from '../ui/SwipeRow';
import { TrackRow } from '../TrackRow';
import { SheetSlot, useModalLayer } from '../overlay/ModalLayers';
import { exportPlaylistM3U } from '../../services/import/playlistFiles';
import { playlistCoverOf } from '../../services/local/localLibrary';
import { openPlaylistEditor } from '../library/PlaylistEditor';
import { T as UI, themedSheet } from '../../theme/ui';
import { EmptyState } from '../ui/EmptyState';
import { Tap } from '../ui/Tap';
import { Rise } from '../ui/Rise';
import { GlassSurface } from '../GlassSurface';
import { NativeMenu, nativeMenuAvailable, MenuItem } from '../ui/NativeMenu';
import { MediaBackdrop } from '../ambient/MediaBackdrop';
import { useMotionReach, useTilt } from '../motion/TiltLayers';
import { openBackdropEditor } from '../backdrop/BackdropEditor';
import { pageBgKey } from '../../services/backdrop/backdropMedia';
import { useAppActive } from '../../services/appActivity';
import {useCollectionViewport} from '../../hooks/useCollectionViewport';
import { ToastStore } from '../../services/ui/toastStore';
import { normTag, Tag, TagStore, useTags } from '../../services/library/tags';
import { openTagSheet } from '../tags/TagSheet';
import { TagChip } from '../tags/TagChip';
import { downloadOffer, downloadOfferLabel } from '../../services/download/downloadOffer';
import {foldDeviceText} from '../../services/search/deviceSearch';
import { useDownloadRequest } from '../download/DownloadOptionsSheet';
import { ANY_ORIENTATION } from '../../services/ui/orientations';

type SortOrder = 'default' | 'title' | 'artist' | 'duration' | 'variety';
type Bookmark = {
  query: string; order: SortOrder; filters?: ListeningFilter[];
  top: number; tags: number; items: number; origin?: string;
  album: AlbumSummary | null; artist: ArtistSummary | null; extra: Track[];
};

// A visit stores offsets and identity only for local navigation. A new
// entrance to the same album gets its own bookmark, never another visit's.
function Shelf({ note, slot, ...props }: React.ComponentProps<typeof ScrollView> & {
  note: Bookmark; slot: 'tags' | 'items';
}) {
  const ref = useRef<ScrollView>(null);
  const restore = useRef(note[slot]);
  return <ScrollView ref={ref} horizontal {...props}
    onContentSizeChange={() => {
      if (restore.current) ref.current?.scrollTo({ x: restore.current, animated: false });
      restore.current = 0;
    }}
    scrollEventThrottle={16}
    onScroll={event => { note[slot] = Math.max(0, event.nativeEvent.contentOffset.x); }}
  />;
}

const collectionFocus=browseFocus('collection-scroll','collection-header');

// One native presentation for the entire journey. Unmount the page, not the
// modal, so returning never stacks native players or stale interactive rows.
export const CollectionModal: React.FC = () => {
  const { collectionTarget, collectionDepth } = useHolySic();
  const [visits] = useState(() => new WeakMap<CollectionTarget, Bookmark>());
  const back = useRef<() => void>(() => {});
  useModalLayer('collection', !!collectionTarget);
  if (!collectionTarget) return null;
  return (
    <Modal supportedOrientations={ANY_ORIENTATION} visible animationType="none"
      transparent statusBarTranslucent onRequestClose={() => back.current()}>
      <CollectionPage key={collectionDepth} target={collectionTarget} visits={visits} back={back} />
      <SheetSlot layer="collection" />
    </Modal>
  );
};

function CollectionPage({ target: collectionTarget, visits, back }: {
  target: CollectionTarget;
  visits: WeakMap<CollectionTarget, Bookmark>;
  back: React.RefObject<() => void>;
}) {
  const [initial] = useState(() => visits.get(collectionTarget));
  const note = useRef<Bookmark>({
    query: '', order: 'default', top: 0, tags: 0, items: 0,
    album: null, artist: null, extra: [], ...initial,
  });
  const list = useRef<FlatList<Track>>(null);
  useLayoutEffect(() => {
    if (!initial || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const frame = requestAnimationFrame(() => {
      const origin = initial.origin && document.getElementById(initial.origin);
      (origin || document.getElementById('collection-back'))?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [initial]);
  const pendingOffset = useRef(initial?.top || 0);
  const viewport = useRef(0);
  const restoreScroll = (height: number) => {
    const y = pendingOffset.current;
    if (!y || !list.current) return;
    // Estimated space becomes accurate as variable-height cells are measured.
    // Retry when the viewport actually fits; let the platform clamp a shrunken visit.
    list.current.scrollToOffset({ offset:y, animated:false });
    if (viewport.current && height >= y + viewport.current - 1) pendingOffset.current = 0;
  };
  const djEntries = useAiDjEntries();
  const insets = useSafeAreaInsets();
  const {
    backCollection,
    openCollection,
    loadAlbumFull,
    loadArtistFull,
    playlists,
    likedTracks, history,
    downloads, queue, queueIndex,
    playTrack,
    deletePlaylist,
    prefs,
    addTrackToPlaylist,
    likeTracks,
    queueTracks,stageQueueDraft,
    removeDownloads,
    downloadingIds,
    searchTracks,
    showToast,
    isOnline,
    setActiveTab,
    palette,
    isPlayerOpen,
    isPlaying,
    ambient,
    updatePlaylist,
    togglePinPlaylist,
  } = useHolySic();
  const orderedLikes=React.useMemo(()=>collectionTarget.kind==='liked'?orderLikes(likedTracks,history,prefs.likedOrder):likedTracks,
    [collectionTarget.kind,likedTracks,history,prefs.likedOrder]);
  const scope=collectionTarget.kind==='offline'&&collectionTarget.artistKey?collectionTarget:undefined;
  const artistKeys=React.useMemo(()=>scope?.artistKey?new Set([scope.artistKey]):undefined,[scope?.artistKey]);
  const credits=useDeviceArtists(!!scope,artistKeys);
  const credit=scope?credits.find(a=>a.key===scope.artistKey):undefined;
  const records=React.useMemo(()=>albumsOf(credit,downloads),[credit,downloads]);
  const record=scope?.albumId?records.find(a=>a.id===scope.albumId):undefined;
  const appActive = useAppActive();
  // tag pages, playlist tag chips and the filter follow tag changes
  const tagsVersion=useTags();
  const requestDownload = useDownloadRequest();
  const [reloadTick, setReloadTick] = useState(0);

  // ── iOS navigation feel: the page is pushed in from the right, and a swipe from the left edge
  // (or the back button) slides it away while the app shows through, dimmed, behind it ──
  const { width: screenW, height: screenH, fontScale } = useWindowDimensions();
  const narrow = screenW < 360 || fontScale > 1.25;
  const calmShelf=ambient.reduceMotion||ambient.lowPower||prefs.motionFx==='off';
  const pushX = useRef(new Animated.Value(screenW)).current;
  // scroll offset (native-driven) for the pinned bar that materialises as the hero scrolls away
  const scrollY = useRef(new Animated.Value(initial?.top || 0)).current;
  // a transformed layer only while the page moves; a plain view once it has settled
  const [moving,setMoving]=useState(!initial&&!calmShelf);
  const closing = useRef(false);
  const nav = useRef({ close: () => backCollection(collectionTarget), w:screenW,still:calmShelf });
  nav.current = { close: () => backCollection(collectionTarget), w:screenW,still:calmShelf };
  useLayoutEffect(() => {
    if(initial||calmShelf) {
      pushX.setValue(0);
      setMoving(false);
      return;
    }
    const anim = Animated.timing(pushX, {
      toValue: 0, duration: 300,
      easing: Easing.bezier(0.2, 0.9, 0.25, 1), useNativeDriver: true,
    });
    anim.start(({ finished }) => finished && setMoving(false));
    return () => anim.stop();
  },[initial,pushX,calmShelf]);
  const goBack = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if(calmShelf){nav.current.close();return;}
    setMoving(true);
    Animated.timing(pushX, {
      toValue: nav.current.w, duration: 215,
      easing: Easing.in(Easing.quad), useNativeDriver: true,
    }).start(({ finished }) => {
      closing.current = false;
      if (finished) nav.current.close();
    });
  },[pushX,calmShelf]);
  useLayoutEffect(() => {
    back.current = goBack;
    return () => { back.current = () => {}; pushX.stopAnimation(); };
  }, [back, goBack, pushX]);
  const edgeSwipe = useRef(
    PanResponder.create({
      // only from the left edge, only horizontal — claims it before the lists inside can
      onMoveShouldSetPanResponderCapture: (_e, g) =>
        // x0 is not populated until grant; at capture it reads 0 even mid-page.
        !closing.current && g.numberActiveTouches === 1 && g.moveX - g.dx < 32 &&
          g.dx > 8 && g.dx > Math.abs(g.dy) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => setMoving(true),
      onPanResponderMove: (_e, g) => pushX.setValue(Math.max(0, g.dx)),
      onPanResponderRelease: (_e, g) => {
        if (g.dx > nav.current.w * 0.33 || (g.dx > 40 && g.vx > 0.5)) {
          if (nav.current.still) { nav.current.close(); return; }
          closing.current = true;
          Animated.timing(pushX, {
            toValue: nav.current.w,
            duration: 200,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }).start(({ finished }) => {
            closing.current = false;
            if (finished) nav.current.close();
          });
        } else if(nav.current.still){pushX.setValue(0);setMoving(false);}
        else Animated.spring(pushX,{toValue:0,useNativeDriver:true,bounciness:0}).start(()=>setMoving(false));
      },
      onPanResponderTerminate:()=>{
        if(nav.current.still){pushX.setValue(0);setMoving(false);}
        else Animated.spring(pushX,{toValue:0,useNativeDriver:true,bounciness:0}).start(()=>setMoving(false));
      },
    })
  ).current;

  const [loading, setLoading] = useState(false);
  // Multi-select (Musike): pick songs, then play / like / queue / add to playlist / remove
  const [lookOpen,setLookOpen]=useState(false);
  const [pageOptions, setPageOptions] = useState(false);
  const optionsDoor=useRef<View>(null), notesDoor=useRef<View>(null), sortDoor=useRef<View>(null);
  const returnToDoor=(ref:React.RefObject<View|null>)=>{
    if(Platform.OS!=='web')return;
    requestAnimationFrame(()=>{
      const node=ref.current as unknown as HTMLElement|null;
      if(node?.isConnected)node.focus({preventScroll:true});
    });
  };
  const closeOptions=()=>{setPageOptions(false);returnToDoor(optionsDoor)};
  const closeNotes=()=>{setMoreInfo(false);returnToDoor(notesDoor)};
  const closeSorting=()=>{setSorting(false);returnToDoor(sortDoor)};
  const [pinOpen,setPinOpen]=useState(false);
  const [filters,setFilters]=useState<ListeningFilter[]>(initial?.filters||[]);
  const allowed=useListeningAvailability();
  const matches=React.useMemo(()=>buildFilters(likedTracks,history,allowed),[likedTracks,history,allowed]);
  const [sorting, setSorting] = useState(false);
  const checkedKeys=useCheckedKeys();
  const savingCopy = useRef(false);
  const copyAttempt = useRef<{ scope: string; target: ReturnType<typeof newPlaylistTarget> } | null>(null);
  const [moreInfo,setMoreInfo]=useState(false);
  const [filterFocused,setFilterFocused]=useState(false);
  const filterInput=useRef<TextInput>(null);

  const [loadedSleeve,setLoadedSleeve]=useState('');
  const delayed = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLayoutEffect(() => () => {
    if (delayed.current !== null) clearTimeout(delayed.current);
  }, []);
  const afterMenu = (action: () => void) => {
    if (delayed.current !== null) clearTimeout(delayed.current);
    delayed.current = setTimeout(() => { if (!closing.current) action(); }, Platform.OS==='web'?0:350);
  };
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [pickPlaylist, setPickPlaylist] = useState(false);
  const [extraCopies,setExtraCopies]=useState<DownloadedTrackMeta[]|null>(null);
  // Artist "load more" songs (OpenSpot paginated artist songs)
  const [moreTracks, setMoreTracks] = useState<Track[]>(initial?.extra || []);
  const [loadingMore, setLoadingMore] = useState(false);
  // Filter & sort inside a collection (Spotube / Musike library tools)
  const [filterQ, setFilterQ] = useState(initial?.query || '');
  const [sortBy, setSortBy] = useState<SortOrder>(initial?.order || 'default');
  const [albumData, setAlbumData] = useState<AlbumSummary | null>(
    initial?.album || (collectionTarget.kind === 'album' ? collectionTarget.summary : null) || null);
  const [artistData, setArtistData] = useState<ArtistSummary | null>(
    initial?.artist || (collectionTarget.kind === 'artist' ? collectionTarget.summary : null) || null);

  useLayoutEffect(() => {
    Object.assign(note.current, { query: filterQ, order: sortBy, filters, album: albumData, artist: artistData, extra: moreTracks });
    visits.set(collectionTarget, note.current);
  }, [visits, collectionTarget, filterQ, sortBy, filters, albumData, artistData, moreTracks]);

  useEffect(() => {
    if (initial && !reloadTick && (initial.album || initial.artist)) return;
    let cancelled = false;
    if (collectionTarget.kind === 'album') {
      setLoading(true);
      loadAlbumFull(collectionTarget.id)
        .then((res) => {
          if (!cancelled && res) setAlbumData(res);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else if (collectionTarget.kind === 'artist') {
      setLoading(true);
      loadArtistFull(collectionTarget.id || collectionTarget.name)
        .then((res) => {
          if (!cancelled) setArtistData(res);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      setLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [initial, collectionTarget, loadAlbumFull, loadArtistFull, reloadTick]);

  // Motion effects: the page's picture drifts behind the list.
  const hasPageBg = !!(
      (prefs.pageBackdrops || {})[pageBgKey(collectionTarget as any)] ??
      (prefs.pagesUseAppBg && prefs.appBackdrop === 'media' ? prefs.appBgMedia : null)
    );
  const pageTilt = useTilt(
    hasPageBg &&
      appActive &&
      !isPlayerOpen &&
      !calmShelf &&
      prefs.motionBackdrop !== false
  );
  const pageTravel = useMotionReach();

  const vi = prefs.language === 'vi';
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  // Preserve the whole record sleeve, not a crop shaped like an artist photo.
  const isAlbumPage=collectionTarget.kind==='album'||!!scope?.albumId;
  const sleeveSide=screenW<360||fontScale>1.35?88:108;
  const wideShelf=screenW-insets.left-insets.right>=485&&screenH<445;
  const compactCover=wideShelf?72:sleeveSide;
  const coverShape=collectionTarget.kind==='playlist'?
    {width:compactCover,height:compactCover,borderRadius:12}
    :isAlbumPage?{width:compactCover,height:compactCover,borderRadius:10,backgroundColor:UI.fg(.08)}
    : collectionTarget.kind==='artist'?[styles.coverCircle,wideShelf&&{width:72,height:72,borderRadius:36}]:styles.coverArch;
  let kindKicker =
    {
      album: 'ALBUM',
      artist: vi ? 'NGHỆ SĨ' : 'ARTIST',
      playlist: 'PLAYLIST',
      liked: '',
      offline: '',
      tag: '',
    }[collectionTarget.kind] ?? '';

  let title = '';
  let subtitle = '';
  let creator = '';
  let pinned = false;
  let artworkUrl = '';
  let coverTrackId: string | undefined;
  let tracks: Track[] = [];
  const libraryPlaylist = collectionTarget.kind === 'playlist' ? playlists.find(p =>
    p.id === collectionTarget.playlistId &&
    (collectionTarget.playlistCreatedAt === undefined || p.createdAt === collectionTarget.playlistCreatedAt)
  ) : undefined;
  let removablePlaylistId: string | null = null;
  let tag: Tag | undefined;
  let tagPlaylists: typeof playlists = [];

  // Artist, download and tag sources used to allocate a new row sequence
  // on every render. Preserve a geometry identity until their content changes.
  const artistRows=React.useMemo(()=>{
    if(collectionTarget.kind!=='artist')return [];
    const base=artistData?.topTracks??[];
    const have=new Set(base.map(x=>`${x.title}|${x.artist}`.toLowerCase()));
    return [...base,...moreTracks.filter(x=>!have.has(`${x.title}|${x.artist}`.toLowerCase()))];
  },[collectionTarget.kind,artistData?.topTracks,moreTracks]);
  const offlineRows=React.useMemo(()=>collectionTarget.kind==='offline'&&!scope?
    Object.values(downloads).map(d=>d.track):[],[collectionTarget.kind,scope,downloads]);
  const tagId=collectionTarget.kind==='tag'?collectionTarget.tagId:undefined;
  const taggedRows=React.useMemo(()=>tagId?TagStore.tracksWith(tagId):[],[tagId,tagsVersion]);

  if (collectionTarget.kind === 'album') {
    title = albumData?.title || 'Album';
    subtitle = `${albumData?.artist || ''}${albumData?.year ? ` · ${albumData.year}` : ''}`;
    artworkUrl = albumData?.artworkUrl || '';
    tracks = albumData?.tracks || [];
  } else if (collectionTarget.kind === 'artist') {
    title = artistData?.name || collectionTarget.name;
    subtitle = artistData?.genre
      ? `${vi ? 'Nghệ sĩ' : 'Artist'} · ${artistData.genre}`
      : vi
        ? 'Nghệ sĩ nổi bật'
        : 'Featured Artist';
    artworkUrl = artistData?.artworkUrl || '';
    tracks = artistRows;
  } else if (collectionTarget.kind === 'playlist') {
    const pl = libraryPlaylist;
    title = pl?.name || 'Playlist';
    subtitle = pl?.description || `${pl?.tracks.length || 0} ${vi ? 'bài hát' : 'songs'}`;
    creator = pl?.creator || '';
    pinned = !!pl?.pinnedAt;
    artworkUrl = playlistCoverOf(pl);
    if (!pl?.coverUrl) coverTrackId = pl?.tracks[0]?.id;
    tracks = pl?.tracks || [];
    removablePlaylistId = pl && !pl.isSystem ? pl.id : null;
    // follows a chart (Charts › Save › Follow): its songs refresh by themselves
    if (pl?.chartSource) kindKicker = vi ? 'PLAYLIST · TỰ CẬP NHẬT' : 'PLAYLIST · AUTO-UPDATING';
  } else if (collectionTarget.kind === 'liked') {
    title = t(prefs.language, 'likedSongs');
    subtitle = `${likedTracks.length} ${vi ? 'bài hát đã lưu' : 'saved tracks'}`;
    artworkUrl = orderedLikes[0]?.artworkUrl || '';
    coverTrackId=orderedLikes[0]?.id;
    tracks = orderedLikes;
  } else if (scope) {
    // Never open the whole library when the requested edition disappeared.
    tracks=scope.albumId?record?.tracks??[]:credit?.works??[];
    kindKicker=scope.albumId?(vi?'ALBUM · TRÊN MÁY':'ALBUM · ON DEVICE'):(vi?'NGHỆ SĨ · TRÊN MÁY':'ARTIST · ON DEVICE');
    title=(scope.albumId?record?.title:credit?.name)||scope.name||'';
    const count=record?.trackCount&&record.trackCount!==tracks.length ? tracks.length+'/'+record.trackCount : tracks.length;
    subtitle=[scope.albumId&&credit?.name,count+(vi?'\u00A0bài':'\u00A0tracks'),likedRuntime(tracks,vi)]
      .filter(Boolean).join('\u00A0· ');
    artworkUrl=scope.albumId?record?.artworkUrl||'':credit?.jacket.artworkUrl||'';
    coverTrackId=scope.albumId?tracks.find(t=>t.artworkUrl)?.id:credit?.jacket.id;
  } else if (collectionTarget.kind === 'offline') {
    const dlList = offlineRows;
    title = t(prefs.language, 'offlineDownloads');
    subtitle = `${dlList.length} ${vi ? 'bài hát sẵn sàng nghe offline' : 'offline tracks'}`;
    artworkUrl = dlList[0]?.artworkUrl || '';
    tracks = dlList;
  } else if (collectionTarget.kind === 'tag') {
    tag = TagStore.byId(collectionTarget.tagId);
    const plIds = tag ? TagStore.playlistsWith(tag.id) : [];
    tagPlaylists = playlists.filter((p) => plIds.includes(p.id));
    tracks = tag ? taggedRows : [];
    title = tag ? tag.name : vi ? 'Thẻ đã xoá' : 'Deleted tag';
    subtitle = [
      vi ? `${tracks.length} bài hát` : `${tracks.length} songs`,
      tagPlaylists.length
        ? vi
          ? `${tagPlaylists.length} playlist`
          : `${tagPlaylists.length} playlists`
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
    artworkUrl = tracks[0]?.artworkUrl || '';
  }
  if (!scope && ['liked', 'offline', 'tag'].includes(collectionTarget.kind)) coverTrackId = tracks[0]?.id;
  // Resolve only for display. Saved or exported playlists keep the original source, not a blob URI.
  const heroUri = useArtworkUri(artworkUrl, coverTrackId);
  // the playlist's own tags (chips under its title)
  const plTags = removablePlaylistId ? TagStore.tagsOfPlaylist(removablePlaylistId) : [];

  // The already chosen page photo or shared app background still wins.
  const bgKey = pageBgKey(collectionTarget as any);
  const ownBg = scope?undefined:(prefs.pageBackdrops || {})[bgKey];
  const pageBg =
    ownBg ?? (prefs.pagesUseAppBg && prefs.appBackdrop === 'media' ? prefs.appBgMedia : null);
  const pageBgColor = prefs.pureBlack ? UI.surface('#000') : UI.surface('#0A0A0F');
  const colorWeight=musicColorInfluence(prefs);
  // A playlist jacket can combine several images; do not color the page
  // from only its first song. Direct sleeves tint only after their real image loads.
  const coverTone=useCollectionCoverTone(heroUri,!!heroUri&&loadedSleeve===heroUri&&!removablePlaylistId&&
    appActive&&!isPlayerOpen&&!ambient.lowPower&&!pageBg&&!prefs.pureBlack&&colorWeight>0);
  const pageTone=sleeveBackdrop(pageBgColor,UI.text,coverTone,colorWeight,UI.dark);
  const headerAccent=prefs.accentColor&&/^#[0-9a-f]{6}$/i.test(prefs.accentColor)
    ?fitInk(prefs.accentColor,pageTone):UI.gold;
  const primarySurface=mix(pageBgColor,UI.text,.91);
  const buttonInk=relativeLuminance(primarySurface)>.18?'#08080B':'#fff';
  const allTracks = tracks;
  // A replacement changes React's row key. The departing row can no longer
  // see new props, so expose the last committed list for this visit only.
  const liveSwipeList = useRef<Track[] | undefined>(undefined);
  useLayoutEffect(() => {
    if (collectionTarget.kind !== 'playlist') return;
    liveSwipeList.current = allTracks;
    return () => { liveSwipeList.current = undefined; };
  }, [collectionTarget, allTracks]);
  const canFilter = collectionTarget.kind !== 'album' && allTracks.length > 0;
  // Always label against the whole shelf. A filter hiding the other version
  // must not remove the very facts the listener used to find this recording.
  const editionHints=React.useMemo(()=>recordingHints(allTracks,'',{keyOf:editionKey,compact:true}),[allTracks]);
  // Sorting is independent of filtering: changing a filter must not silently
  // change the order or scope of a manually chosen batch.
  const ordered=React.useMemo(()=>{
    if(!canFilter||sortBy==='default')return allTracks;
    if(sortBy==='variety')return orderLikes(allTracks,history,'variety');
    const rows=allTracks.slice();
    if(sortBy==='title')return rows.sort((a,b)=>a.title.localeCompare(b.title));
    if(sortBy==='artist')return rows.sort((a,b)=>a.artist.localeCompare(b.artist)||a.title.localeCompare(b.title));
    return rows.sort((a,b)=>a.durationSec-b.durationSec);
  },[allTracks,canFilter,sortBy,history]);
  const queryRows=React.useMemo(()=>{
    if(!canFilter||!filterQ.trim())return ordered;
    const q=foldDeviceText(filterQ),tq=normTag(q);
    return ordered.filter(song=>foldDeviceText([song.title,song.artist,song.album,recordingFacts(song)].join(' ')).includes(q)||
      (!!tq&&TagStore.tagsOfTrack(song.id).some(tg=>foldDeviceText(normTag(tg.name)).includes(tq))));
  },[ordered,canFilter,filterQ,tagsVersion]);
  // The listening view has two distinct indices: the stored occurrence to edit
  // and the playable occurrence in the filtered queue. Neither is the visible row.
  const scoped=canFilter&&filters.length>0;
  tracks=React.useMemo(()=>scoped?queryRows.filter(song=>filters.every(k=>matches(song,k))):queryRows,
    [scoped,queryRows,filters,matches]);
  const filtered=canFilter&&(!!filterQ.trim()||scoped);
  const {playable,positions:playIndex}=React.useMemo(()=>playWindow(tracks,allowed,isOnline),[tracks,allowed,isOnline]);
  const cursor = React.useMemo(()=>collectionCursor(playable,queue,queueIndex),[playable,queue,queueIndex]);
  // Match TrackRow's occurrence and playlist identity, not a title or the
  // first copy of a repeated track. Never guess after filtering duplicates.
  const nowRow=React.useMemo(()=>cursor>=0 && libraryPlaylist &&
    playbackOrigin(queue[queueIndex])?.playlist===libraryPlaylist.id ? playIndex.indexOf(cursor) : -1,
    [cursor,libraryPlaylist,playIndex,queue,queueIndex]);
  const partial=playable.length!==tracks.length;
  const partialAlbum=!!record?.trackCount&&record.trackCount>playable.length;
  const count=partial?playable.length+'/'+tracks.length:tracks.length;
  const here=partial&&!isOnline;
  const lengthLabel=React.useMemo(()=>likedRuntime(playable,vi),[playable,vi]);
  const emptyLabel=vi?isOnline?'Chưa phát được':'Chưa có trên máy':isOnline?'Not available':'Not on device';
  const summary=[count+(vi?here?' bài trên máy':' bài':here?' available offline':' tracks'),lengthLabel].filter(Boolean).join(' · ');
  const playlistDescription=libraryPlaylist?.description?.trim();
  const unavailable=()=>showToast(vi?isOnline?'Bản này chưa sẵn sàng phát.':'Bản này chưa có trên máy.':
    isOnline?'This recording isn’t available.':'No offline copy for this recording.');
  const starting=useRef(false);
  const playOwner = useRef<CollectionTarget | null>(null);
  useLayoutEffect(() => {
    playOwner.current = collectionTarget;
    return () => { playOwner.current = null; };
  }, [collectionTarget]);
  const playAndLeave = async (songs: Track[]) => {
    if(starting.current)return;
    if(!songs.length){unavailable();return;}
    starting.current=true;
    try{
      const outcome = await playTrack(songs[0], songs, 0, undefined, libraryPlaylist?.id, 'collection');
      if (outcome === 'started' && !closing.current && playOwner.current === collectionTarget) openCollection(null);
    }finally{starting.current=false;}
  };
  const positions=React.useMemo(()=>removablePlaylistId&&tracks!==allTracks?originalPositions(allTracks,tracks):undefined,
    [removablePlaylistId,tracks,allTracks]);
  const sourceIndex=(i:number)=>positions?.[i]??i;
  const orderPositions=selecting&&removablePlaylistId&&ordered!==allTracks?originalPositions(allTracks,ordered):undefined;
  const listRevision=removablePlaylistId?playlists.find(p=>p.id===removablePlaylistId)?.updatedAt:undefined;
  const selectionKey=(track:Track,i:number)=>removablePlaylistId
    ?JSON.stringify([removablePlaylistId,listRevision,i,track.id]):track.id;
  const keyAt=(track:Track,i:number)=>selectionKey(track,sourceIndex(i));
  const SORT_LABEL = {
    default: collectionTarget.kind==='liked'?likedLabel(prefs.likedOrder,vi):vi ? 'Mặc định' : 'Default',
    title: vi ? 'Tên A–Z' : 'Title A–Z',
    artist: vi ? 'Nghệ sĩ' : 'Artist',
    duration: vi ? 'Thời lượng' : 'Length',
    variety:likedLabel('variety',vi),
  } as const;
  const SORT_ORDER:SortOrder[]=['default','title','artist','duration'];
  if(SORT_LABEL.default!==SORT_LABEL.variety)SORT_ORDER.push('variety');
  const chosenPositions:number[]=[];
  const chosen = selecting ? ordered.filter((x,i)=>{
    const at=orderPositions?.[i]??i;
    if(selected[selectionKey(x,at)]!==true)return false;
    chosenPositions.push(at);return true;
  }) : [];
  const playableChosen=chosen.filter(song=>allowed(song,isOnline));
  const chosenScope=playableChosen.length!==chosen.length?' '+playableChosen.length+'/'+chosen.length:'';
  const visibleSelected = selecting ? tracks.filter((x,i) => selected[keyAt(x,i)] === true).length : 0;
  const hidden = chosen.length - visibleSelected;
  const allVisible = tracks.length > 0 && visibleSelected === tracks.length;
  const countLabel = vi ? `${chosen.length} đã chọn` : `${chosen.length} selected`;
  const scopeLabel = countLabel + (hidden > 0 ? (vi ? ` · ${hidden} ngoài bộ lọc` : ` · ${hidden} hidden`) : '');
  // The bottom commands act on the full selection. Never silently delete
  // songs that a later filter took out of view.
  const removeSelected = (action: () => void) => {
    if (!hidden) return action();
    const question = vi
      ? `Gỡ cả ${chosen.length} bài đã chọn, kể cả ${hidden} bài ngoài bộ lọc?`
      : `Remove all ${chosen.length} selected songs, including ${hidden} hidden by the filter?`;
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(question)) action();
    } else {
      Alert.alert(question, undefined, [
        { text: vi ? 'Huỷ' : 'Cancel', style: 'cancel' },
        { text: vi ? 'Gỡ' : 'Remove', style: 'destructive', onPress: action },
      ]);
    }
  };
  const canSaveAsPlaylist =
    collectionTarget.kind === 'album' ||
    collectionTarget.kind === 'artist' ||
    collectionTarget.kind === 'liked' ||
    collectionTarget.kind === 'tag';
  const loadMoreArtist = async () => {
    if (collectionTarget.kind !== 'artist') return;
    setLoadingMore(true);
    const name = artistData?.name || collectionTarget.name;
    const res = await searchTracks(name, 'all');
    const nameLc = name.toLowerCase();
    const mine = res.tracks.filter((x) => x.artist.toLowerCase().includes(nameLc));
    setMoreTracks((prev) => {
      const ids = new Set([...prev, ...tracks].map((x) => `${x.title}|${x.artist}`.toLowerCase()));
      return [...prev, ...mine.filter((x) => !ids.has(`${x.title}|${x.artist}`.toLowerCase()))];
    });
    setLoadingMore(false);
  };

  // Shared menu actions, in addition to the primary playback controls.
  const saveAsPlaylist = async () => {
    if (savingCopy.current || !tracks.length) return;
    savingCopy.current = true;
    try {
      // Keep an id only for retries of this exact result, never another filter.
      const scope = JSON.stringify([title, subtitle, artworkUrl, tracks.map(t => t.id)]);
      if (copyAttempt.current?.scope !== scope) {
        copyAttempt.current = { scope, target: newPlaylistTarget(title) };
      }
      const saved = await addTrackToPlaylist(copyAttempt.current.target, tracks, {
        description: subtitle, coverUrl: artworkUrl || undefined,
      });
      if (saved.kind === 'added' || saved.kind === 'duplicate') copyAttempt.current = null;
    } finally {
      savingCopy.current = false;
    }
  };
  // asks what comes along (lyrics / video) when the user wants to be asked
  const offer = downloadOffer(tracks, downloads, downloadingIds);
  // A saved edition can acquire missing parts without ever retrying its audio.
  // Preserve the displayed order and collapse repeated playlist occurrences.
  const copiesOf=(rows:Track[])=>{
    const map=new Map<string,DownloadedTrackMeta>();
    for(const track of rows){
      const m=matchingDownload(track,downloads);
      if(m&&!m.ambiguousLegacy)map.set(track.id,m);
    }
    return Array.from(map.values());
  };
  const stored=offer.stored&&!scope?copiesOf(tracks):[];
  const extrasLabel=(vi?'Bổ sung lời, bìa và MV · ':'Add lyrics, artwork and videos · ')+stored.length+
    (vi?(filtered?' bài đã lọc':' bài đã tải'):(filtered?' matching downloads':' downloads'));
  const extrasOnly=!offer.remaining&&stored.length>0;
  const downloadLabel = extrasOnly?extrasLabel:downloadOfferLabel(offer,vi,filtered);
  const downloadEnabled=!!offer.remaining||extrasOnly;
  // Confirm only the exact scoped batch. Opening or dismissing never starts transfers.
  const downloadAll = () => extrasOnly?setExtraCopies(stored):requestDownload(offer.tracks,{confirm:true});
  // tag page: take the tag off songs (undo from the toast)
  const untagWithUndo = (list: Track[]) => {
    if (!tag) return;
    const id = tag.id;
    TagStore.applyToTracks(list, id, false);
    ToastStore.show(
      list.length === 1
        ? vi
          ? `Đã bỏ thẻ “${tag.name}”`
          : `Removed “${tag.name}”`
        : vi
          ? `Đã bỏ thẻ khỏi ${list.length} bài`
          : `Removed the tag from ${list.length} songs`,
      undefined,
      { label: vi ? 'Hoàn tác' : 'Undo', onPress: () => TagStore.applyToTracks(list, id, true) }
    );
  };
  const deleteTag = () => {
    if (!tag) return;
    const name = tag.name;
    const undo = TagStore.remove(tag.id);
    goBack();
    if (undo)
      ToastStore.show(vi ? `Đã xoá thẻ “${name}”` : `Deleted “${name}”`, undefined, {
        label: vi ? 'Hoàn tác' : 'Undo',
        onPress: () => TagStore.restore(undo),
      });
  };
  const tagPlaylist = () =>
    removablePlaylistId &&
    openTagSheet({ kind: 'playlist', playlistId: removablePlaylistId, name: title });
  const exportM3U = async () => {
    const rel = await exportPlaylistM3U(title, allTracks);
    if (!rel) return;
    const fname = rel.split('/').pop();
    showToast(
      Platform.OS === 'web'
        ? vi
          ? `Đã tải ${fname} · bản sao trong Nhạc trên máy › Playlists`
          : `Downloaded ${fname} · a copy is in Local Files › Playlists`
        : vi
          ? `Đã lưu ${fname} vào Tệp › HolySic › Playlists`
          : `Saved ${fname} to Files › HolySic › Playlists`
    );
  };
  const toggleSelecting = () => {
    setSelecting((v) => !v);
    setSelected({});
    setPickPlaylist(false);
  };
  const confirmDelete = () => {
    if (!removablePlaylistId || !libraryPlaylist) return;
    const id = removablePlaylistId;
    const doDelete = async () => {
      if (await deletePlaylist(id, libraryPlaylist) && playOwner.current === collectionTarget) goBack();
    };
    const q = vi ? `Xoá playlist “${title}”?` : `Delete “${title}”?`;
    if (Platform.OS === 'web') {
      // eslint-disable-next-line no-alert
      if (typeof window !== 'undefined' && window.confirm(q)) doDelete();
      return;
    }
    Alert.alert(q, vi ? 'Không thể hoàn tác.' : 'This can’t be undone.', [
      { text: vi ? 'Huỷ' : 'Cancel', style: 'cancel' },
      { text: vi ? 'Xoá' : 'Delete', style: 'destructive', onPress: doDelete },
    ]);
  };
  const removeWithUndo = async (ids: string[], positionsToDrop:number[]) => {
    const before = playlists.find(p => p.id === removablePlaylistId);
    if (!before) return false;
    const drop=new Set(positionsToDrop);
    if(drop.size!==ids.length||positionsToDrop.some((at,i)=>before.tracks[at]?.id!==ids[i])){
      showToast(vi?'Danh sách đã thay đổi':'List changed');return false;
    }
    const kept=before.tracks.filter((_,i)=>!drop.has(i));
    const removed = before.tracks.length - kept.length;
    if (!removed) return false;

    const smooth = () =>
      LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'));
    smooth();
    if (!await updatePlaylist(before.id, { tracks: kept }, before)) {
      showToast(vi ? 'Không thể xoá bài. Hãy kiểm tra playlist rồi thử lại.'
        : 'Could not remove tracks. Check the playlist and try again.');
      return false;
    }

    // Compare the track list against the removal we actually submitted. Taking
    // a new base on tap would authorize overwriting someone else's later edit.
    const after = { ...before, tracks: kept, trackIds: kept.map(track => track.id) };
    ToastStore.show(
      vi ? `Đã xoá ${removed} bài khỏi playlist`
        : `Removed ${removed} ${removed === 1 ? 'track' : 'tracks'} from the playlist`,
      undefined,
      {
        label: vi ? 'Hoàn tác' : 'Undo',
        onPress: async () => {
          smooth();
          if (!await updatePlaylist(before.id, { tracks: before.tracks }, after)) {
            showToast(vi ? 'Không thể hoàn tác. Hãy kiểm tra danh sách bài hiện tại.'
              : 'Could not undo. Check the current track list.');
          }
        },
      }
    );
    return true;
  };
  const hasLook = !!removablePlaylistId || ((collectionTarget.kind === 'album'||!!record) && !!allTracks[0] && !!albumKey(allTracks[0]));
  const titleLines = filtered ? 6 : 2;
  const compactRows=screenW<500||narrow;
  const rowEstimate=(selecting?60:compactRows?64:70)+Math.max(0,fontScale-1)*28;
  const rowLayout=useCollectionViewport(tracks,[screenW,fontScale,selecting,titleLines,fontFamily].join(':'),rowEstimate);
  const pageMenu: MenuItem[] = [];
  // Long collections have measured scroll frames; navigation does not seek,
  // rebuild a queue, or turn on follow mode when the next track starts.
  if(nowRow>=0 && rowLayout.getItemLayout)pageMenu.push({
    id:'locate', title:vi?'Đến bài đang nghe':'Show current track',
    subtitle:[nowRow+1,tracks[nowRow].title,editionHints.get(editionKey(tracks[nowRow]))].filter(Boolean).join(' · '), icon:'waveform',
  });
  if(hasLook)pageMenu.push({id:'appearance',title:vi?'Diện mạo khi phát':'Player style',icon:'paintpalette'});
  if (tracks.length > 0) {
    if(filtered&&playable.length&&queue[queueIndex]){
      pageMenu.push({id:'next-filtered',icon:'text.insert',section:1,
        title:vi?'Phát kế '+playable.length+' bài đã lọc':'Play '+playable.length+' matches next',
        subtitle:vi?'Sau bài đang nghe':'After the current track'});
    }
    if (canSaveAsPlaylist) {
      pageMenu.push({
        id: 'save',
        title: vi ? 'Lưu thành playlist' : 'Save as Playlist',
        subtitle: filtered ? (vi ? `${tracks.length} bài đã lọc` : `${tracks.length} matching`) : undefined,
        icon: 'bookmark',
        section: 1,
      });
    }
    if (collectionTarget.kind !== 'offline') {
      pageMenu.push({
        id: 'download',
        title: downloadLabel, disabled: !downloadEnabled,
        icon: 'arrow.down.circle',
        section: 1,
      });
    }
    if(stored.length&&!extrasOnly)pageMenu.push({id:'extras',title:extrasLabel,icon:'arrow.down.circle',section:1});
    pageMenu.push({
      id: 'm3u',
      title: vi ? 'Xuất M3U vào Tệp' : 'Export M3U to Files',
      subtitle: filtered ? (vi ? 'Toàn bộ danh sách' : 'Entire collection') : undefined,
      icon: 'square.and.arrow.up',
      section: 1,
    });
  }
  if(!scope)pageMenu.push({
    id: 'bg',
    title: vi ? 'Ảnh nền trang…' : 'Page Background…',
    subtitle: ownBg ? (vi ? 'Đang dùng ảnh riêng' : 'Using its own') : undefined,
    icon: 'photo.on.rectangle',
    section: 2,
  });
  if (libraryPlaylist) {
    pageMenu.push(...homeOption(libraryPlaylist,vi,prefs.homeLayout?.doors));
    if(removablePlaylistId&&!plTags.length)pageMenu.push({id:'tags',title:vi?'Gắn thẻ cho playlist':'Tag this playlist',icon:'tag',section:2});
    if(djEntries && pickAiDjItem('playlist', title))pageMenu.push({id:'ask-dj',title:vi?'Hỏi DJ về playlist này':'Ask DJ about this playlist',icon:'bubble.left',section:1});
    pageMenu.push(
      {
        id: 'pin',
        title: pinned
          ? vi
            ? 'Bỏ ghim'
            : 'Unpin'
          : vi
            ? 'Ghim lên đầu Thư viện'
            : 'Pin to Top of Library',
        icon: pinned ? 'pin.slash' : 'pin',
        section: 2,
      }
    );
  }
  if (removablePlaylistId) {
    pageMenu.push(
      {
        id: 'edit',
        title: vi ? 'Sửa playlist…' : 'Edit Playlist…',
        subtitle: vi ? 'Tên, người tạo, mô tả, thứ tự' : 'Name, creator, description, order',
        icon: 'pencil',
        section: 2,
      },
      {
        id: 'cover',
        title: vi ? 'Đổi ảnh bìa…' : 'Change Cover…',
        icon: 'photo',
        section: 2,
      }
    );
    pageMenu.push({
      id: 'delete',
      title: vi ? 'Xoá playlist' : 'Delete Playlist',
      icon: 'trash',
      destructive: true,
      section: 3,
    });
  }
  if (tag) {
    pageMenu.push(
      {
        id: 'tagManage',
        title: vi ? 'Đổi tên, màu thẻ…' : 'Rename / Recolour Tag…',
        icon: 'pencil',
        section: 2,
      },
      {
        id: 'tagDelete',
        title: vi ? 'Xoá thẻ' : 'Delete Tag',
        subtitle: vi ? 'Bài hát và playlist vẫn giữ nguyên' : 'Songs and playlists stay',
        icon: 'trash',
        destructive: true,
        section: 3,
      }
    );
  }
  const inserted=useRef<Track[]|null>(null);
  const target=useRef({queue,queueIndex,playable,nowRow,tracks});
  useLayoutEffect(()=>{target.current={queue,queueIndex,playable,nowRow,tracks};});
  // The menu may stay open across a natural track change, a playlist
  // revision or going offline. A delayed select must not insert twice.

  const onPageMenu = (id: string) => {
    if(id==='locate'){
      const live=target.current;
      if(nowRow!==live.nowRow||nowRow<0||live.queue!==queue||live.queueIndex!==queueIndex||live.tracks!==tracks){
        showToast(vi?'Bài đang nghe đã đổi. Chọn lại nhé.':'Playback changed. Please choose again.');
        return;
      }
      pendingOffset.current=0;
      list.current?.scrollToIndex({index:nowRow,viewPosition:.63,animated:false});
      return;
    }
    if(id==='next-filtered'){
      if(!filtered||!queue[queueIndex]||!playable.length||inserted.current===queue)return;
      const current=target.current;
      if(current.queue!==queue||current.queueIndex!==queueIndex||current.playable.length!==playable.length||
        playable.some((row,i)=>row!==current.playable[i])){
        showToast(vi?'Danh sách đã thay đổi. Chọn lại nhé.':'List changed. Please choose again.');return;
      }
      inserted.current=queue;
      queueTracks(playable,true,libraryPlaylist?.id);
      return;
    }
    if(id==='home'){afterMenu(()=>setPinOpen(true));return;}
    if(id==='tags'){afterMenu(tagPlaylist);return;}
    if(id==='appearance'){setLookOpen(true);return;}
    if(id==='ask-dj' && libraryPlaylist)void withAiDjEntry(()=>askAiDjAboutPlaylist(libraryPlaylist.id,title));
    else if (id === 'tagManage') afterMenu(() => openTagSheet({ kind: 'manage' }));
    else if (id === 'tagDelete') afterMenu(deleteTag);
    else if (id === 'save') void saveAsPlaylist();
    else if (id === 'download') afterMenu(downloadAll);
    else if (id === 'extras') afterMenu(()=>setExtraCopies(stored));
    else if (id === 'm3u') exportM3U();
    else if (id === 'bg')
      afterMenu(
        () =>
          openBackdropEditor({
            scope: 'page',
            key: bgKey,
            title,
            cover: artworkUrl || undefined,
          })
      );
    else if (id === 'pin' && libraryPlaylist) void togglePinPlaylist(libraryPlaylist.id, libraryPlaylist);
    else if (id === 'edit' && removablePlaylistId)
      afterMenu(() => openPlaylistEditor(removablePlaylistId));
    else if (id === 'cover' && removablePlaylistId)
      afterMenu(() => openPlaylistEditor(removablePlaylistId, 'cover'));
    // the alert waits for the menu to finish closing
    else if (id === 'delete') afterMenu(confirmDelete);
  };
  const nativePage = nativeMenuAvailable && pageMenu.length > 0;
  const inlineScope=wideShelf&&!narrow;
  const scopeLabels=filters.map(k=>listeningFilterLabel(k,vi));
  const scopeSummary=scoped&&<Tap testID="clear-listening-filters" accessibilityRole="button"
    accessibilityLabel={(vi?'Bỏ lọc: ' :'Remove filters: ')+scopeLabels.join(', ')}
    style={[styles.filterSummary,inlineScope&&styles.inlineSummary]} onPress={()=>setFilters([])}>
    <Text style={{color:UI.text,flexShrink:1,fontWeight:'600'}}>{scopeLabels.join(' · ')}</Text>
    <Ionicons name="close-circle-outline" size={20} color={UI.text2}/>
  </Tap>;
  // Portrait keeps the cover and notes together. A short landscape viewport
  // needs the *same* metadata and playback controls beside each other even
  // when the playlist has a description, so the first songs aren't off-screen.
  const compactShelf=wideShelf&&(!!libraryPlaylist||isAlbumPage||collectionTarget.kind==='artist');
  const sideActions=compactShelf&&!selecting&&fontScale<=1.22;
  const splitSections=wideShelf&&fontScale<=1.2;
  const libraryTools=new Set(['bg','appearance','tags','home','pin','edit','cover','tagManage']);
  const menuGroups=[
    {id:'listen',caption:vi?'Nghe & lưu':'Listen & save',items:pageMenu.filter(item=>!item.destructive&&!libraryTools.has(item.id))},
    {id:'manage',caption:vi?'Tuỳ chỉnh':'Customize',items:pageMenu.filter(item=>libraryTools.has(item.id))},
    {id:'danger',caption:vi?'Xoá':'Remove',items:pageMenu.filter(item=>item.destructive)},
  ].filter(g=>g.items.length);
  const optionIcon:Record<string,React.ComponentProps<typeof Ionicons>['name']>={
    locate:'locate-outline','next-filtered':'play-forward-outline',save:'bookmark-outline',download:'arrow-down-circle-outline',
    extras:'albums-outline',m3u:'share-outline',bg:'image-outline',appearance:'color-palette-outline',
    tags:'pricetag-outline',home:'home-outline',pin:pinned?'close-circle-outline':'pin-outline',edit:'create-outline',
    cover:'image-outline',tagManage:'pricetag-outline',delete:'trash-outline',tagDelete:'trash-outline','ask-dj':'chatbubble-outline',
  };


  return (
    <>
      {extraCopies&&<OfflineSheet copies={extraCopies} onClose={()=>setExtraCopies(null)}/>}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: '#000',
            opacity: pushX.interpolate({
              inputRange: [0, screenW],
              outputRange: [0.4, 0],
              extrapolate: 'clamp',
            }),
          },
        ]}
      />
      <Animated.View
        onTouchStart={swipeTouchOutside}
        {...edgeSwipe.panHandlers}
        style={[
          styles.root,
          { backgroundColor: pageBgColor },
          moving && styles.pushed,
          moving && { transform: [{ translateX: pushX }] },
        ]}
      >
        {pageBg && (
          <MediaBackdrop
            media={pageBg}
            active={appActive && !isPlayerOpen && !ambient.lowPower}
            scheme={UI.scheme}
            bg={pageBgColor}
            accent={palette.accent}
            isPlaying={isPlaying}
            reduceMotion={ambient.reduceMotion}
            parallax={pageTilt.on ? Math.round(14 * pageTravel) : 0}
          />
        )}
        {/* pinned bar: back stays in reach; once the hero has scrolled away a frosted bar with the
            title fades in behind it (UINavigationBar scroll-edge behaviour) */}
        <View
          pointerEvents="box-none"
          nativeID="collection-header"
          style={[styles.pinnedBar, { paddingTop: Math.max(insets.top, 16) }]}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                opacity: scrollY.interpolate({
                  inputRange: [10, 55],
                  outputRange: [0, 1],
                  extrapolate: 'clamp',
                }),
              },
            ]}
          >
            <GlassSurface
              intensity={70}
              tintColor={UI.shade(12, 12, 18, 0.9)}
              style={[StyleSheet.absoluteFill, styles.pinnedGlass]}
            >
              <View />
            </GlassSurface>
          </Animated.View>
          <Tap
            nativeID="collection-back"
            onPress={goBack}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Quay lại' : 'Back'}
          >
            <Ionicons name="chevron-back" size={22} color={UI.text} />
          </Tap>
          {selecting ? (
            <Text numberOfLines={1} style={[styles.pinnedTitle, { fontFamily }]} accessibilityLabel={scopeLabel}>
              {hidden ? (vi ? `${chosen.length} · ${hidden} ẩn` : `${chosen.length} · ${hidden} hidden`) : countLabel}
            </Text>
          ) : <Animated.Text
            numberOfLines={1}
            pointerEvents="none"
            style={[
              styles.pinnedTitle,
              { fontFamily },
              {
                opacity: scrollY.interpolate({
                  inputRange: [62, 115],
                  outputRange: [0, 1],
                  extrapolate: 'clamp',
                }),
                transform: [
                  {
                    translateY: scrollY.interpolate({
                      inputRange: [62, 115],
                      outputRange: [6, 0],
                      extrapolate: 'clamp',
                    }),
                  },
                ],
              },
            ]}
          >
            {title}
          </Animated.Text>}
          <View style={styles.navBar}>
            {(allTracks.length > 0 || selecting) && (
              <Tap onPress={toggleSelecting} style={styles.backBtn} accessibilityRole="button"
                accessibilityLabel={selecting ? (vi ? 'Xong' : 'Done') : vi ? 'Chọn bài' : 'Select'}>
                <Ionicons name={selecting ? 'close' : 'checkmark-done-outline'} size={20} color={UI.text}/>
              </Tap>
            )}
            {!selecting && pageMenu.length>0 && (nativePage ? (
              <NativeMenu items={pageMenu} onSelect={onPageMenu} title={title}
                label={vi ? 'Tuỳ chọn' : 'Options'} style={styles.backBtn}>
                <Ionicons name="ellipsis-horizontal" size={20} color={UI.text} />
              </NativeMenu>
            ) : (
              <Tap ref={optionsDoor} testID="collection-options-door" accessibilityRole="button" accessibilityLabel={vi ? 'Tuỳ chọn' : 'Options'}
                style={styles.backBtn} onPress={() => setPageOptions(true)}>
                <Ionicons name="ellipsis-horizontal" size={20} color={UI.text} />
              </Tap>
            ))}
          </View>
        </View>
        {/* Keep the whole filtered sequence for playback and selection. Only
            mount nearby cells and measure their real height (including larger text). */}
        <Animated.FlatList
          style={{flex: 1}}
          ref={list}
          data={tracks}
          keyExtractor={(song,idx)=>`${song.id}-${idx}`}
          getItemLayout={rowLayout.getItemLayout}
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          updateCellsBatchingPeriod={24}
          windowSize={5}
          removeClippedSubviews={false}
          testID="collection-scroll" {...collectionFocus}
          onLayout={event=>{
            viewport.current=event.nativeEvent.layout.height;
            collectionFocus.onLayout?.();
          }}
          onContentSizeChange={(_, height) => restoreScroll(height)}
          onScrollBeginDrag={() => { pendingOffset.current = 0; }}
          contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
          showsVerticalScrollIndicator={false}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
          scrollEventThrottle={16}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
            useNativeDriver: true,
            listener: (event: {nativeEvent: {contentOffset: {y: number}}}) => {
              note.current.top = Math.max(0, event.nativeEvent.contentOffset.y);
            },
          })}
          ListHeaderComponent={<View onLayout={rowLayout.header}>
          <LinearGradient
            testID="collection-hero"
            colors={pageBg?['rgba(0,0,0,0)','rgba(0,0,0,0)']:[pageTone,pageBgColor]}
            style={[styles.hero,compactShelf&&styles.shortHero,{paddingTop:Math.max(insets.top,16)}]}
          >
            <View style={{height:compactShelf?43:52}} />
            <View style={[styles.heroContent,sideActions&&styles.sideHero]}>
              <View style={[styles.mast,compactShelf&&styles.compactMast,sideActions&&styles.sideMast]}>
                {/* iOS stretchy header: the cover grows as you pull down, settles back as you scroll */}
                <Animated.View
                  style={calmShelf?undefined:{
                    transform: [
                      {
                        scale: scrollY.interpolate({
                          inputRange: [-240, 0, 240],
                          outputRange: [1.22, 1, 0.9],
                          extrapolate: 'clamp',
                        }),
                      },
                    ],
                    opacity: scrollY.interpolate({
                      inputRange: [0, 260],
                      outputRange: [1, 0.35],
                      extrapolate: 'clamp',
                    }),
                  }}
                >
                  {removablePlaylistId ? (
                    <Tap
                      feedback="scale"
                      onPress={() => openPlaylistEditor(removablePlaylistId, 'cover')}
                      accessibilityLabel={vi ? 'Đổi ảnh bìa' : 'Change cover'}
                    >
                      {libraryPlaylist&&<PlaylistJacket pl={libraryPlaylist} downloads={downloads} style={[styles.heroCover,coverShape]}/>}
                      <View style={styles.coverEditBadge}>
                        <Ionicons name="pencil" size={13} color="#fff" />
                      </View>
                    </Tap>
                  ) : heroUri ? (
                    <ArtworkImage
                      testID="collection-sleeve"
                      source={{ uri: heroUri }}
                      onLoad={()=>setLoadedSleeve(heroUri)}
                      onError={()=>setLoadedSleeve(uri=>uri===heroUri?'':uri)}
                      resizeMode={isAlbumPage?'contain':undefined}
                      style={[styles.heroCover, coverShape]}
                    />
                  ) : (
                    <View
                      style={[
                        styles.heroCover,
                        coverShape,
                        styles.placeholderCover,
                        { backgroundColor: tag ? tag.color + '33' : UI.fg(.08) },
                      ]}
                    >
                      <Ionicons
                        name={tag ? 'pricetag' : 'musical-notes'}
                        size={34}
                        color={tag ? tag.color : headerAccent}
                      />
                    </View>
                  )}
                </Animated.View>

                <View style={styles.identity}>
                  {tag ? (
                    <View style={styles.tagKicker}>
                      <View style={[styles.tagKickerDot, { backgroundColor: tag.color }]} />
                      <Text style={styles.tagKickerText}>{vi ? 'THẺ' : 'TAG'}</Text>
                    </View>
                  ) : kindKicker ? (
                    <Text style={[styles.kindKicker,scope&&{color:UI.text2,letterSpacing:1}]}>{kindKicker}</Text>
                  ) : null}
                  <Text style={[styles.heroTitle,compactShelf&&{fontSize:23,lineHeight:27},prefs.headingFont==='body'&&{fontFamily}]} accessibilityRole="header">
                    {title}
                  </Text>
                  {creator || pinned ? (
                    <View style={styles.creatorLine}>
                      {pinned ? (
                        <Ionicons
                          name="pin"
                          size={12}
                          color={headerAccent}
                          style={{ transform: [{ rotate: '45deg' }] }}
                        />
                      ) : null}
                      {creator ? (
                        <Tap
                          feedback="opacity"
                          disabled={!removablePlaylistId}
                          onPress={() => removablePlaylistId && openPlaylistEditor(removablePlaylistId)}
                          accessibilityLabel={
                            vi
                              ? `Người tạo: ${creator}. Chạm để sửa`
                              : `Creator: ${creator}. Tap to edit`
                          }
                          style={styles.creatorTap}
                        >
                          <Ionicons name="person-circle" size={15} color={UI.text2} />
                          <Text style={styles.creatorText} numberOfLines={1}>
                            {vi ? `Tạo bởi ${creator}` : `By ${creator}`}
                          </Text>
                        </Tap>
                      ) : (
                        <Text style={styles.creatorText}>{vi ? 'Đã ghim' : 'Pinned'}</Text>
                      )}
                    </View>
                  ) : null}
                  {libraryPlaylist ? (
                    <View style={sideActions&&playlistDescription?styles.shortShelfMeta:undefined}>
                      <Text style={styles.heroSub}>{summary}</Text>
                      {sideActions&&!!playlistDescription&&(
                        <Tap ref={notesDoor} testID="playlist-notes" onPress={()=>setMoreInfo(true)}
                          style={styles.shortShelfNotes} accessibilityRole="button"
                          accessibilityLabel={vi?'Mở mô tả playlist':'Read playlist notes'}
                          accessibilityState={{expanded:moreInfo}}>
                          <Ionicons name="document-text-outline" size={15} color={UI.text2}/>
                          <Text style={styles.notesPeek}>{vi?'Mô tả':'Notes'}</Text>
                        </Tap>
                      )}
                    </View>
                  ) : <>
                    <Text style={styles.heroSub} numberOfLines={moreInfo||subtitle.length<=40?undefined:2}>{subtitle}</Text>
                    {(filtered||partial)&&<Text style={styles.heroSub}>{summary}</Text>}
                    {subtitle.length>40&&<Tap onPress={()=>setMoreInfo(!moreInfo)} style={styles.notesTrigger}
                      accessibilityRole="button" accessibilityState={{expanded:moreInfo}} aria-expanded={moreInfo}>
                      <Text style={styles.notesPeek}>{moreInfo?(vi?'Thu gọn':'Less'):(vi?'Xem thêm':'Read more')}</Text>
                    </Tap>}
                  </>}
                  {!sideActions&&!!playlistDescription&&<Tap ref={notesDoor} testID="playlist-notes" onPress={()=>setMoreInfo(true)}
                    style={styles.notesTrigger} accessibilityRole="button"
                    accessibilityLabel={vi?'Mở mô tả playlist':'Read playlist notes'}
                    accessibilityState={{expanded:moreInfo}}>
                    <Text style={styles.notesPeek} numberOfLines={compactShelf?1:2}>
                      {playlistDescription}
                    </Text>
                    <Ionicons name="chevron-forward" size={14} color={UI.text2}/>
                  </Tap>}
                </View>
              </View>
              {tracks.length > 0 && !selecting && (
                <View style={[styles.heroBtns,sideActions&&styles.sideHeroBtns]}>
                  <Tap
                    onPress={() => {
                      void playAndLeave(playable);
                    }}
                    accessibilityRole="button"
                    testID="play-collection"
                    disabled={!playable.length} accessibilityState={{disabled:!playable.length}}
                    accessibilityLabel={!playable.length?emptyLabel:filtered ? (vi ? 'Phát '+playable.length+' bài đã lọc' : 'Play '+playable.length+' matching') :
                      partial||partialAlbum ? (vi ? 'Phát '+playable.length+' bài' : 'Play '+playable.length) : t(prefs.language,'playAll')}
                    style={[styles.primaryBtn,sideActions&&{minWidth:94,maxWidth:126},{backgroundColor:primarySurface,opacity:playable.length?1:.5}]}
                  >
                    {!!playable.length&&<Ionicons name="play" size={18} color={buttonInk} />}
                    <Text style={[styles.primaryText,{color:buttonInk,fontFamily}]}>
                      {!playable.length?emptyLabel:filtered||partial||partialAlbum
                        ? (vi ? 'Phát '+playable.length+' bài' : 'Play '+playable.length)
                        : narrow || sideActions ? (vi ? 'Phát' : 'Play') : t(prefs.language, 'playAll')}
                    </Text>
                  </Tap>
                  <Tap
                    onPress={() => {void playAndLeave(shuffledTracks(playable));}}
                    accessibilityLabel={t(prefs.language, 'shuffle')}
                    disabled={!playable.length} accessibilityState={{disabled:!playable.length}}
                    accessibilityRole="button"
                    style={[styles.secondaryBtn,!playable.length&&{opacity:.5}]}
                  >
                    <Ionicons name="shuffle" size={21} color={UI.text} />
                  </Tap>
                  {collectionTarget.kind !== 'offline' && (
                    <Tap onPress={downloadAll} disabled={!downloadEnabled} accessibilityLabel={downloadLabel}
                      accessibilityState={{disabled: !downloadEnabled}} accessibilityRole="button" style={styles.secondaryBtn}>
                      <Ionicons name={offer.stored === offer.unique ? 'checkmark-circle-outline' : 'arrow-down-circle-outline'}
                        size={22} color={downloadEnabled ? UI.text : UI.text3} />
                    </Tap>
                  )}
                </View>
              )}
              {/* a playlist's tags: tap one to open it, + to add / remove */}
              {removablePlaylistId && plTags.length>0 && !selecting ? (
                <Shelf note={note.current} slot="tags"
                  showsHorizontalScrollIndicator={false}
                  style={[styles.heroTags,sideActions&&styles.sideHeroTags]}
                  contentContainerStyle={styles.tagRow}
                >
                  {plTags.map((tg) => (
                    <TagChip
                      key={tg.id}
                      tag={tg}
                      size="sm"
                      nativeID={'collection-tag-' + tg.id}
                      onPress={() => {
                        note.current.origin = 'collection-tag-' + tg.id;
                        openCollection({ kind: 'tag', tagId: tg.id });
                      }}
                      accessibilityLabel={vi ? `Thẻ ${tg.name}, mở` : `Tag ${tg.name}, open`}
                    />
                  ))}
                  <Tap
                    feedback="scale"
                    onPress={tagPlaylist}
                    style={styles.tagAdd}
                    accessibilityRole="button"
                    accessibilityLabel={vi ? 'Gắn thẻ cho playlist' : 'Tag this playlist'}
                  >
                    <Ionicons
                      name={plTags.length ? 'create-outline' : 'pricetag-outline'}
                      size={12}
                      color={UI.text2}
                    />
                    <Text style={styles.tagAddText}>
                      {plTags.length ? (vi ? 'Sửa thẻ' : 'Edit tags') : vi ? 'Gắn thẻ' : 'Add tag'}
                    </Text>
                  </Tap>
                </Shelf>
              ) : null}


            </View>
          </LinearGradient>

          {scope&&!scope.albumId&&records.length>0&&!selecting&&!filtered&&<View style={{marginTop:4,marginBottom:8}}>
            <Text style={[styles.discographyHeading,{fontFamily}]} accessibilityRole="header">
              {vi?'Album trên máy':'Albums on device'}
            </Text>
            <Shelf note={note.current} slot="items" showsHorizontalScrollIndicator={false}
              contentContainerStyle={{paddingHorizontal:16,gap:14}}>
              {records.map((a,i)=>{
                const count=(a.trackCount&&a.trackCount!==a.tracks.length?a.tracks.length+'/'+a.trackCount:a.tracks.length)+(vi?' bài':' tracks');
                return <Tap key={a.id} testID={'device-album-'+i} nativeID={'device-cover-'+a.id}
                  accessibilityRole="button" accessibilityLabel={a.title+', '+count}
                  style={{width:narrow?106:122}} onPress={()=>{
                    note.current.origin='device-cover-'+a.id;
                    openCollection({...scope,name:a.title,albumId:a.id});
                  }}>
                  <ArtworkImage source={{uri:a.artworkUrl}} fallbackSeed={a.title}
                    style={{width:'100%',aspectRatio:1,borderRadius:9,marginBottom:7}}/>
                  <Text numberOfLines={2} style={{fontSize:14,fontWeight:'600',color:UI.text}}>{a.title}</Text>
                  <Text style={{fontSize:12,marginTop:3,color:UI.text2}}>{count}</Text>
                </Tap>;
              })}
            </Shelf>
          </View>}
          {/* tag page: playlists carrying the tag */}
          {tag && tagPlaylists.length > 0 && !selecting && (
            <View style={{ marginTop: 6, marginBottom: 6 }}>
              <Text style={[styles.discographyHeading, { fontFamily }]}>
                {vi ? 'Playlist' : 'Playlists'}
              </Text>
              <Shelf note={note.current} slot="items"
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
              >
                {tagPlaylists.map((p) => {
                  return (
                    <Tap
                      key={p.id}
                      nativeID={'collection-playlist-' + p.id}
                      onPress={() => {
                        note.current.origin = 'collection-playlist-' + p.id;
                        openCollection({ kind: 'playlist', playlistId: p.id });
                      }}
                      style={{ width: 120 }}
                      accessibilityLabel={p.name}
                    >
                      <PlaylistJacket pl={p} downloads={downloads} style={styles.tagPlCover}/>
                      <Text numberOfLines={2} style={styles.tagPlName}>
                        {p.name}
                      </Text>
                      <Text numberOfLines={1} style={styles.tagPlSub}>
                        {p.tracks.length} {vi ? 'bài' : 'songs'}
                      </Text>
                    </Tap>
                  );
                })}
              </Shelf>
            </View>
          )}

          {loading && (
            <View style={{ paddingVertical: 24 }}>
              <ActivityIndicator size="large" color={headerAccent} />
            </View>
          )}

          {!loading &&
            allTracks.length === 0 &&
            (scope ? (
              <EmptyState icon="albums-outline" accent={headerAccent}
                title={vi?'Không còn bản trên máy':'No copies left on this device'}
                message={vi?'Bản đã lưu không còn trong danh sách phát được.':'These saved recordings are no longer available.'}
                actionIcon="arrow-back" actionLabel={vi?'Trở về':'Go back'} onAction={goBack}/>
            ) : collectionTarget.kind === 'album' || collectionTarget.kind === 'artist' ? (
              <EmptyState
                icon={isOnline ? 'cloud-outline' : 'cloud-offline-outline'}
                accent={headerAccent}
                title={
                  isOnline
                    ? vi
                      ? 'Chưa tải được danh sách bài'
                      : 'Couldn’t load the songs'
                    : vi
                      ? 'Bạn đang ngoại tuyến'
                      : 'You’re offline'
                }
                message={
                  isOnline
                    ? vi
                      ? 'Nguồn nhạc đang chậm hoặc không phản hồi. Thử lại sau giây lát.'
                      : 'The music source is slow or not answering. Try again in a moment.'
                    : vi
                      ? 'Kết nối mạng để xem bài hát của trang này.'
                      : 'Connect to the internet to see this page’s songs.'
                }
                actionLabel={vi ? 'Thử lại' : 'Try again'}
                actionIcon="refresh"
                onAction={() => setReloadTick((n) => n + 1)}
              />
            ) : (
              <EmptyState
                icon={
                  collectionTarget.kind === 'liked'
                    ? 'heart-outline'
                    : collectionTarget.kind === 'offline'
                      ? 'cloud-download-outline'
                      : tag
                        ? 'pricetag-outline'
                        : 'musical-notes-outline'
                }
                accent={headerAccent}
                title={
                  collectionTarget.kind === 'liked'
                    ? vi
                      ? 'Chưa có bài hát đã thích'
                      : 'No liked songs yet'
                    : collectionTarget.kind === 'offline'
                      ? vi
                        ? 'Chưa có bài tải về'
                        : 'No downloads yet'
                      : tag
                        ? vi
                          ? 'Chưa có bài nào mang thẻ này'
                          : 'No songs with this tag yet'
                        : vi
                          ? 'Playlist còn trống'
                          : 'This playlist is empty'
                }
                message={
                  tag
                    ? vi
                      ? 'Mở menu ⋯ của một bài › Gắn thẻ…, hoặc Chọn bài › Gắn thẻ để gắn nhiều bài một lúc.'
                      : 'Open a song’s ⋯ menu › Tags…, or Select songs › Tag to tag many at once.'
                    : vi
                      ? 'Tìm một bài rồi mở menu ⋯ để thêm vào đây.'
                      : 'Find a song, then use its ⋯ menu to add it here.'
                }
                actionLabel={vi ? 'Tìm nhạc' : 'Find music'}
                actionIcon="search"
                onAction={() => {
                  openCollection(null);
                  setActiveTab('search');
                }}
              />
            ))}

          {/* Tracklist */}
          {canFilter && (
            <View style={[styles.filterRow,compactShelf&&styles.shortFilterRow]}>
              <BrowseField focused={filterFocused} accent={headerAccent} style={styles.filterBox}>
                <TextInput
                  ref={filterInput} testID="collection-filter"
                  onFocus={()=>setFilterFocused(true)} onBlur={()=>setFilterFocused(false)}
                  accessibilityLabel={vi ? 'Lọc bài trong danh sách' : 'Filter tracks in this collection'}
                  accessibilityHint={vi?'Lọc theo tên bài, nghệ sĩ, album, năm hoặc thời lượng':
                    'Filter by song, artist, album, year or length'}
                  value={filterQ}
                  onChangeText={setFilterQ}
                  placeholder={
                    editionHints.size?(vi?'Lọc bài, album, năm…':'Filter title, album, year…'):
                    vi ? `Lọc ${allTracks.length} bài…` : `Filter ${allTracks.length} songs…`
                  }
                  placeholderTextColor={UI.text3}
                  style={[styles.filterInput,folio.searchText,{fontFamily}]}
                />
                {filterQ.length > 0 && (
                  <Tap
                    style={styles.backBtn}
                    accessibilityRole="button"
                    accessibilityLabel={vi ? 'Xoá bộ lọc bài' : 'Clear track filter'}
                    onPress={()=>{setFilterQ('');filterInput.current?.focus();}}
                  >
                    <Ionicons name="close-circle" size={16} color={UI.text3} />
                  </Tap>
                )}
              </BrowseField>
              <Tap
                ref={sortDoor} testID="collection-sort-door" onPress={()=>{filterInput.current?.blur();setSorting(true);}}
                accessibilityRole="button"
                accessibilityLabel={`${vi ? 'Sắp xếp' : 'Sort'}: ${SORT_LABEL[sortBy]}`}
                accessibilityHint={vi?'Mở bộ lọc và thứ tự phát':'Filter and change play order'}
                aria-expanded={sorting}
                accessibilityState={{ expanded: sorting }}
                style={[
                  styles.sortChip,inlineScope&&scoped&&{maxWidth:'30%'},
                  (sortBy!=='default'||scoped)&&{borderColor:headerAccent},
                ]}
              >
                <Ionicons name="options-outline" size={17} color={sortBy!=='default'||scoped?UI.gold:UI.text}/>
                <Text numberOfLines={1} style={styles.sortText}>
                  {sortBy==='default'?(screenW>=390&&fontScale<=1.25?(vi?'Lọc & xếp':'Filter & sort'):vi?'Lọc':'Filter'):SORT_LABEL[sortBy]}
                </Text>
              </Tap>
              {inlineScope&&scopeSummary}
            </View>
          )}
          {!inlineScope&&scopeSummary}
          {filtered && tracks.length === 0 && (
            <Text style={styles.filterEmpty}>
              {vi ? 'Không có bài nào khớp bộ lọc' : 'No songs match the filter'}
            </Text>
          )}
          {selecting && (
            <View style={styles.selectBar}>
              {tracks.length > 0 && (
                <Tap accessibilityRole="button" style={{paddingVertical: 8}}
                  onPress={() => setSelected(prev => {
                    const next = { ...prev };
                    tracks.forEach((song,i)=>{
                      if (allVisible) delete next[keyAt(song,i)];
                      else next[keyAt(song,i)] = true;
                    });
                    return next;
                  })}
                >
                  <Text style={{ color: headerAccent, fontWeight: '800' }}>
                    {allVisible ? (vi ? 'Bỏ chọn' : 'Deselect') : (vi ? 'Chọn tất cả' : 'All')}
                    {filtered ? (vi ? ' đã lọc' : ' matching') : ''}
                  </Text>
                </Tap>
              )}
              <Text accessibilityLiveRegion="polite" style={{ color: UI.text, fontWeight: '700' }}>
                {scopeLabel}
              </Text>
            </View>
          )}
          {selecting && pickPlaylist && chosen.length > 0 && (
            <TrackPlaylistModal tracks={chosen} onClose={() => setPickPlaylist(false)}
              onAdded={() => setSelected({})} excludeId={removablePlaylistId ?? undefined} />
          )}

          </View>}
          renderItem={({item:song,index:idx})=>{
            const edition=editionHints.get(editionKey(song));
            const select=()=>{
              const key=keyAt(song,idx);
              setSelected(prev=>({...prev,[key]:prev[key]!==true}));
            };
            return (<View style={{paddingHorizontal:6}} testID={selecting?'collection-selection-row':'collection-song-row'}
              onLayout={rowLayout.row?event=>rowLayout.row?.(idx,event.nativeEvent.layout.height):undefined}>
              {selecting?(
                <Tap
                  onPress={select}
                  {...(Platform.OS==='web'?{onKeyDown:(e:React.KeyboardEvent)=>{
                    if((e.key!==' '&&e.key!=='Spacebar')||e.altKey||e.metaKey||e.ctrlKey)return;
                    e.preventDefault();
                    e.stopPropagation();
                    if(!e.repeat)select();
                  }}:{})}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected[keyAt(song,idx)] === true }}
                  aria-checked={selected[keyAt(song,idx)] === true}
                  accessibilityLabel={[song.title,song.artist,edition].filter(Boolean).join(' · ')}
                  style={styles.selRow}
                >
                  <Ionicons
                    name={selected[keyAt(song,idx)] === true ? 'checkmark-circle' : 'ellipse-outline'}
                    size={22}
                    color={selected[keyAt(song,idx)] ? headerAccent : UI.text3}
                  />
                  <ArtworkImage
                    trackId={song.id} recording={song}
                    source={{ uri: song.artworkUrl }}
                    fallbackSeed={song.title}
                    style={styles.selArt}
                  />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={titleLines} style={{ color: UI.text, fontWeight: '700' }}>
                      {song.title}
                    </Text>
                    <Text numberOfLines={edition?2:1} style={{ color: UI.text3, fontSize: 12 }}>
                      {[edition,song.artist].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </Tap>
              ):(
                <Rise index={idx} level={calmShelf?'off':prefs.motionFx||'medium'}>
                      <TrackRow
                        track={song}
                        compact={compactRows}
                        roomyActions={!!libraryPlaylist}
                        titleLines={titleLines} edition={edition}
                        queueContext={playable} onPlay={playIndex[idx]<0?unavailable:undefined} sourcePlaylist={removablePlaylistId||undefined}
                        collectionRow={{ position: playIndex[idx], current: playIndex[idx]>=0 && playIndex[idx]===cursor }}
                        indexBadge={narrow?undefined:record&&record.trackCount&&sortBy==='default'?song.albumPosition?.number:idx+1}
                        onRemove={
                          removablePlaylistId
                            ? () => removeWithUndo([song.id],[sourceIndex(idx)])
                            : tag
                              ? () => untagWithUndo([song])
                              : undefined
                        }
                        swipeList={removablePlaylistId?allTracks:undefined}
                        liveSwipeList={removablePlaylistId?liveSwipeList:undefined}
                        swipeRow={removablePlaylistId?removablePlaylistId+':'+sourceIndex(idx)+':'+sortBy+':'+filters.join()+':'+filterQ:undefined}
                        removeLabel={tag ? (vi ? 'Bỏ thẻ' : 'Untag') : undefined}
                      />
                </Rise>
              )}
            </View>);
          }}
          ListFooterComponent={<>
          <View style={{paddingHorizontal:6}}>
            {!selecting && collectionTarget.kind === 'artist' && tracks.length > 0 && (
              <Tap onPress={loadMoreArtist} disabled={loadingMore} style={styles.loadMore}>
                {loadingMore ? (
                  <ActivityIndicator color={headerAccent} />
                ) : (
                  <Text style={{ color: headerAccent, fontWeight: '800' }}>
                    {vi ? 'Thêm bài của nghệ sĩ' : 'Load more songs'}
                  </Text>
                )}
              </Tap>
            )}
          </View>

          {collectionTarget.kind === 'artist' && (
            <ArtistBioCard
              name={title}
              language={prefs.language}
              accent={headerAccent}
              fontFamily={fontFamily}
            />
          )}

          {/* Artist Discography Albums if viewing Artist */}
          {collectionTarget.kind === 'artist' &&
            artistData?.albums &&
            artistData.albums.length > 0 && (
              <View style={{ marginTop: 22 }}>
                <Text style={[styles.discographyHeading, { fontFamily }]}>
                  {vi ? 'Album & Đĩa đơn' : 'Discography'}
                </Text>
                <Shelf note={note.current} slot="items"
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
                >
                  {artistData.albums.map((alb) => (
                    <Tap
                      key={alb.id}
                      nativeID={'collection-album-' + alb.id}
                      onPress={() => {
                        note.current.origin = 'collection-album-' + alb.id;
                        openCollection({ kind: 'album', id: alb.id, summary: alb });
                      }}
                      style={{ width: 136 }}
                    >
                      <ArtworkImage
                        source={{ uri: alb.artworkUrl }}
                        style={{ width: 136, height: 136, borderRadius: 16, marginBottom: 6 }}
                      />
                      <Text
                        numberOfLines={1}
                        style={{ color: UI.text, fontWeight: '700', fontSize: 13.5 }}
                      >
                        {alb.title}
                      </Text>
                      {alb.year && (
                        <Text style={{ color: UI.text3, fontSize: 12 }}>{alb.year}</Text>
                      )}
                    </Tap>
                  ))}
                </Shelf>
              </View>
            )}
          </>}
        />
            {pinOpen&&libraryPlaylist&&<PlaylistHomeSheet pl={libraryPlaylist} close={()=>setPinOpen(false)}/>}
            {lookOpen && hasLook && <SheetModal visible still={calmShelf} title={title} closeLabel={vi?'Đóng':'Close'} onClose={()=>setLookOpen(false)}>
              <StyleStudio target={{track:allTracks[0],playlist:removablePlaylistId||undefined}} close={()=>setLookOpen(false)}/>
            </SheetModal>}
            {pageOptions && <SheetModal visible peek="contents" still={calmShelf||Platform.OS==='web'} title={title}
              subtitle={vi?'Tuỳ chọn':'Collection options'} closeLabel={vi?'Đóng':'Close'} onClose={closeOptions}>
              <ScrollView testID="collection-options-list" style={styles.panelScroll} contentContainerStyle={styles.panelContent}>
                <View style={[styles.panelSections,splitSections&&styles.panelSplit]}>
                  {menuGroups.map(group=><View key={group.id} style={[styles.panelGroup,splitSections&&styles.panelColumn]}>
                    {menuGroups.length>1&&<Text accessibilityRole="header" style={styles.panelHeading}>{group.caption}</Text>}
                    {group.items.map(item=>(
                      <Tap key={item.id} disabled={!!item.disabled} accessibilityRole="button" accessibilityLabel={item.title}
                        accessibilityState={{disabled:!!item.disabled}} style={[styles.panelAction,item.disabled&&{opacity:.45}]}
                        onPress={()=>{
                          if(['locate','next-filtered','pin','save','m3u'].includes(item.id))closeOptions();
                          else setPageOptions(false);
                          onPageMenu(item.id);
                        }}>
                        <Ionicons name={optionIcon[item.id]??'ellipsis-horizontal'} size={20} color={item.destructive?UI.danger:UI.icon}/>
                        <View style={styles.panelCopy}>
                          <Text style={[styles.panelLabel,item.destructive&&{color:UI.danger}]}>{item.title}</Text>
                          {item.subtitle&&<Text style={styles.panelNote}>{item.subtitle}</Text>}
                        </View>
                      </Tap>
                    ))}
                  </View>)}
                </View>
              </ScrollView>
            </SheetModal>}
            {moreInfo&&playlistDescription&&<SheetModal visible peek="contents" wrapTitle still={calmShelf||Platform.OS==='web'}
              title={vi?'Mô tả playlist':'Playlist notes'} closeLabel={vi?'Đóng':'Close'}
              onClose={closeNotes}>
              <ScrollView testID="playlist-notes-sheet" style={styles.panelScroll} contentContainerStyle={styles.notesBody}>
                <Text style={[styles.notesTitle,{fontFamily}]}>{title}</Text>
                <Text style={[styles.notesText,{fontFamily}]}>{playlistDescription}</Text>
              </ScrollView>
            </SheetModal>}
          {sorting && (
            <SheetModal visible peek="contents" wrapTitle still={calmShelf||Platform.OS==='web'}
              title={vi?'Lọc & sắp xếp':'Filter & sort'} closeLabel={vi?'Đóng':'Close'} onClose={closeSorting}>
              <ScrollView testID="listening-filters" style={styles.panelScroll} {...checkedKeys}
                contentContainerStyle={styles.panelContent}>
                <View style={[styles.panelSections,splitSections&&styles.panelSplit]}>
                  <View style={[styles.panelGroup,splitSections&&styles.panelColumn]}>
                    <ListeningFilters queryRows={queryRows} active={filters} match={matches} change={setFilters}
                      omit={collectionTarget.kind==='offline'?'local':collectionTarget.kind==='liked'?'liked':undefined}
                      vi={vi} done={closeSorting} count={tracks.length}/>
                  </View>
                  <View style={[styles.sortPanel,splitSections&&styles.panelColumn]}>
                    <Text accessibilityRole="header" style={styles.panelHeading}>{vi?'Thứ tự bài':'Track order'}</Text>
                    {SORT_ORDER.map(order=>(
                      <Tap key={order} accessibilityRole="radio" accessibilityLabel={SORT_LABEL[order]}
                        aria-checked={order===sortBy} accessibilityState={{checked:order===sortBy}}
                        onPress={()=>{setSortBy(order);closeSorting();}} style={styles.orderOption}>
                        <Text style={[styles.panelCopy,{color:UI.text,fontWeight:order===sortBy?'700':'500'}]}>{SORT_LABEL[order]}</Text>
                        {order===sortBy&&<Ionicons name="checkmark" size={20} color={headerAccent}/>}
                      </Tap>
                    ))}
                  </View>
                </View>
              </ScrollView>
            </SheetModal>
          )}
        {selecting && chosen.length > 0 && (
          <View style={{ backgroundColor: UI.surface('#101017'), paddingBottom: Math.max(insets.bottom, 4) }}>
            <ScrollView horizontal testID="collection-actions"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.bulkRow}
            >
              <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Phát' : 'Play'}
                disabled={!playableChosen.length} accessibilityState={{disabled:!playableChosen.length}}
                accessibilityValue={chosen.length!==playableChosen.length?{text:playableChosen.length+'/'+chosen.length}:undefined}
                onPress={() => {
                  void playAndLeave(playableChosen);
                }}
                style={[styles.chipBtn, { backgroundColor: headerAccent }]}
              >
                <Ionicons name="play" size={15} color={buttonInk} />
                <Text style={[styles.chipText, { color: buttonInk }]}>
                  {vi ? 'Phát' : 'Play'}{chosenScope}
                </Text>
              </Tap>
              <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Vào playlist' : 'To playlist'} onPress={() => setPickPlaylist((v) => !v)} style={styles.chipBtn}>
                <Ionicons name="add-circle-outline" size={15} color={UI.text} />
                <Text style={styles.chipText}>{vi ? 'Vào playlist' : 'To playlist'}</Text>
              </Tap>
              <Tap accessibilityRole="button" disabled={!chosen.length}
                accessibilityLabel={vi?'Gom các bài đã chọn vào lượt nghe':'Draft the selected tracks'}
                onPress={()=>stageQueueDraft(chosen,removablePlaylistId||undefined)} style={styles.chipBtn}>
                <Ionicons name="layers-outline" size={16} color={headerAccent}/>
                <Text style={styles.chipText}>{vi?'Gom lượt nghe':'Draft'}</Text>
              </Tap>
              <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Phát kế' : 'Play next'} disabled={!playableChosen.length} accessibilityState={{disabled:!playableChosen.length}}
                onPress={() => queueTracks(playableChosen, true, removablePlaylistId||undefined)} style={styles.chipBtn}>
                <Ionicons name="play-forward-outline" size={15} color={UI.text} />
                <Text style={styles.chipText}>{vi ? 'Phát kế' : 'Play next'}{chosenScope}</Text>
              </Tap>
              <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Hàng chờ' : 'Queue'} disabled={!playableChosen.length} accessibilityState={{disabled:!playableChosen.length}}
                onPress={() => queueTracks(playableChosen, false, removablePlaylistId||undefined)} style={styles.chipBtn}>
                <Ionicons name="list" size={15} color={UI.text} />
                <Text style={styles.chipText}>{vi ? 'Hàng chờ' : 'Queue'}{chosenScope}</Text>
              </Tap>
              {collectionTarget.kind !== 'liked' && (
                <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Thích' : 'Like'} onPress={() => likeTracks(chosen)} style={styles.chipBtn}>
                  <Ionicons name="heart-outline" size={15} color={UI.text} />
                  <Text style={styles.chipText}>{vi ? 'Thích' : 'Like'}</Text>
                </Tap>
              )}

              <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Gắn thẻ' : 'Tag'}
                onPress={() => openTagSheet({ kind: 'tracks', tracks: chosen })}
                style={styles.chipBtn}
              >
                <Ionicons name="pricetag-outline" size={15} color={UI.text} />
                <Text style={styles.chipText}>{vi ? 'Gắn thẻ' : 'Tag'}</Text>
              </Tap>
              {tag && (
                <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Bỏ thẻ' : 'Untag'}
                  onPress={() => removeSelected(() => {
                    untagWithUndo(chosen);
                    setSelected({});
                  })}
                  style={styles.chipBtn}
                >
                  <Ionicons name="close-circle-outline" size={15} color="#F87171" />
                  <Text style={[styles.chipText, { color: '#F87171' }]}>
                    {vi ? 'Bỏ thẻ' : 'Untag'}
                  </Text>
                </Tap>
              )}
              {!scope&&<Tap accessibilityRole="button" accessibilityLabel={vi ? 'Tải' : 'Download'} onPress={() => {
                const old=copiesOf(chosen);
                if(old.length&&!downloadOffer(chosen,downloads,downloadingIds).remaining)setExtraCopies(old);
                else requestDownload(chosen);
              }} style={styles.chipBtn}>
                <Ionicons name="arrow-down-circle-outline" size={15} color={UI.text} />
                <Text style={styles.chipText}>{vi ? 'Tải' : 'Download'}</Text>
              </Tap>}
              {collectionTarget.kind === 'offline' && !scope && (
                <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Xoá bản tải' : 'Delete'}
                  onPress={() => removeSelected(() => {
                    removeDownloads(chosen.map((x) => x.id));
                    setSelected({});
                  })}
                  style={styles.chipBtn}
                >
                  <Ionicons name="trash-outline" size={15} color="#F87171" />
                  <Text style={[styles.chipText, { color: '#F87171' }]}>
                    {vi ? 'Xoá bản tải' : 'Delete'}
                  </Text>
                </Tap>
              )}
              {removablePlaylistId && (
                <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Xoá' : 'Remove'}
                  onPress={() => removeSelected(async () => {
                    if (await removeWithUndo(chosen.map((x) => x.id),chosenPositions)) setSelected({});
                  })}
                  style={styles.chipBtn}
                >
                  <Ionicons name="trash-outline" size={15} color="#F87171" />
                  <Text style={[styles.chipText, { color: '#F87171' }]}>
                    {vi ? 'Xoá' : 'Remove'}
                  </Text>
                </Tap>
              )}
            </ScrollView>
          </View>
        )}
      </Animated.View>
    </>
  );
}

const styles = themedSheet(() => ({
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    marginTop: 6,
    marginBottom: 6,
  },
  shortFilterRow:{marginTop:2,marginBottom:4},
  filterBox:{flex:1,minWidth:0},
  filterInput:{flex:1,minWidth:0,color:UI.text,fontSize:14,
    ...(Platform.OS==='web'?{outlineWidth:0}:{})},

  panelScroll:{flexGrow:0,flexShrink:1},
  panelContent:{paddingHorizontal:16,paddingBottom:10},
  panelSections:{gap:9},
  panelSplit:{flexDirection:'row',flexWrap:'wrap',alignItems:'flex-start',gap:14},
  panelGroup:{minWidth:0},
  panelColumn:{flexGrow:1,flexBasis:150,minWidth:0},
  panelHeading:{color:UI.text2,fontSize:12,fontWeight:'800',paddingTop:4,paddingBottom:4},
  panelAction:{minHeight:44,flexDirection:'row',alignItems:'center',gap:9,paddingVertical:5},
  panelCopy:{flex:1,minWidth:0},
  panelLabel:{color:UI.text,fontWeight:'700',fontSize:15},
  panelNote:{color:UI.text2,fontSize:12,marginTop:2},
  sortPanel:{minWidth:0,borderTopWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.1)},
  orderOption:{minHeight:44,flexDirection:'row',alignItems:'center',gap:8,paddingVertical:5,
    borderBottomWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.1)},

  filterSummary:{marginHorizontal:18,minHeight:44,paddingVertical:6,flexDirection:'row',gap:9,
    alignItems:'center',justifyContent:'space-between',borderBottomColor:UI.fg(.09),borderBottomWidth:1},
  inlineSummary:{marginHorizontal:0,paddingHorizontal:5,borderBottomWidth:0,maxWidth:'38%',justifyContent:'center'},
  sortChip: {
    maxWidth: '42%', minWidth: 44, justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius:10,borderWidth:1,borderColor:UI.fg(.10),
  },
  sortText: { flexShrink: 1, color: UI.text, fontSize: 12.5, fontWeight: '700' },
  filterEmpty: { color: UI.text3, textAlign: 'center', marginVertical: 18 },
  root: {
    flex: 1,
  },
  // edge shadow while the page slides (like a pushed UINavigationController page)
  pushed: {
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: -6, height: 0 },
  },
  hero: {
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  shortHero:{paddingBottom:7},
  pinnedBar: {
    zIndex: 2,
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingBottom: 8,
    gap: 10,
  },
  pinnedGlass: {
    borderWidth: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.12),
  },
  pinnedTitle: {
    flex: 1,
    textAlign: 'center',
    color: UI.text,
    fontSize: 16,
    fontWeight: '800',
  },
  navBar: {
    flexDirection: 'row',
    gap: 6,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius:10,
    backgroundColor:UI.shade(0,0,0,.16),
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroContent: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  sideHero:{flexDirection:'row',alignItems:'center',gap:14,flexWrap:'wrap'},
  compactMast:{gap:12},
  sideMast:{flexGrow:1,flexBasis:225,minWidth:0},
  heroTags:{marginTop:10,marginHorizontal:-18,alignSelf:'stretch'},
  shortShelfMeta:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:12},
  shortShelfNotes:{flexDirection:'row',alignItems:'center',gap:5,minHeight:44,minWidth:44,paddingHorizontal:4},
  sideHeroTags:{flexBasis:'100%',marginTop:0,flexGrow:1},
  sideHeroBtns:{alignSelf:'center',marginTop:0,maxWidth:220},

  mast: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'center',
    marginTop: 4,
  },
  identity: {
    flex: 1,
    minWidth: 0,
  },
  heroCover: {
    width: 96,
    height: 108,
    borderRadius: 18,
  },
  coverArch: {
    borderTopLeftRadius: 94,
    borderTopRightRadius: 94,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
  },
  coverCircle: {
    width: 96,
    height: 96,
    borderRadius: 94,
  },
  kindKicker: {
    color: UI.gold,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.6,
    marginBottom: 4,
  },
  placeholderCover: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverEditBadge: {
    position: 'absolute',
    right: 5,
    bottom: 5,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  heroTitle: {
    color: UI.text,
    fontSize: 28,
    lineHeight: 33,
    fontWeight: '500',
    letterSpacing: -0.65,
    fontFamily: DISPLAY_SERIF,
  },
  heroSub: {
    color: UI.text2,
    fontSize: 13.5,
    marginTop: 4,
  },
  notesTrigger:{minHeight:44,flexDirection:'row',alignItems:'center',gap:5,paddingVertical:2},
  notesPeek:{fontSize:13,color:UI.text2,flexShrink:1,lineHeight:18},
  notesBody:{paddingHorizontal:18,paddingBottom:24,gap:12},
  notesTitle:{fontSize:18,fontWeight:'700',color:UI.text},
  notesText:{fontSize:16,lineHeight:23,color:UI.text2},
  creatorLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  creatorTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  creatorText: {
    flexShrink: 1,
    color: UI.text2,
    fontSize: 13,
    fontWeight: '600',
  },
  heroBtns: {
    flexDirection: 'row',
    gap: 8,
    flexWrap:'wrap',
    alignItems: 'center',
    marginTop: 16,
  },
  primaryBtn: {
    flexShrink:1,
    minWidth:124,
    maxWidth:'100%',
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: UI.radius??11,
  },
  primaryText:{fontSize:14,fontWeight:'700',minWidth:0,flexShrink:1},
  secondaryBtn: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius:10,
    backgroundColor:UI.fg(.055),
  },
  chipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9, minHeight: 44,
    borderRadius: 99,
    backgroundColor: UI.fg(0.12),
  },
  chipText: { color: UI.text, fontWeight: '700', fontSize: 13 },
  selectBar: {
    flexWrap: 'wrap',
    columnGap: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  bulkRow: { gap: 8, paddingHorizontal: 14, paddingVertical: 10 },
  selRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  selArt: { width: 44, height: 44, borderRadius: 8 },
  loadMore: { alignItems: 'center', paddingVertical: 16 },
  discographyHeading: {
    color: UI.text,
    fontSize: 18,
    fontWeight: '800',
    marginHorizontal: 18,
    marginBottom: 12,
  },
  // tags: the kicker on a tag page, a playlist's chips, the tag page's playlists
  tagKicker: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  tagKickerDot: { width: 8, height: 8, borderRadius: 4 },
  tagKickerText: { color: UI.text2, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  tagRow: {
    flexGrow: 1,
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 18,
  },
  tagAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    minHeight: 32,
    paddingVertical: 3,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: UI.fg(0.28),
  },
  tagAddText: { color: UI.text2, fontSize: 12, fontWeight: '600' },
  tagPlCover: { width: 120, height: 120, borderRadius: 12 },
  tagPlName: { color: UI.text, fontSize: 13.5, fontWeight: '700', marginTop: 6 },
  tagPlSub: { color: UI.text2, fontSize: 12, marginTop: 1 },
}));
