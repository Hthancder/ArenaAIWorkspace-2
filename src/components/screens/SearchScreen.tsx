import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {selected, toggleSource, type Selection} from '../../services/search/sourceSelection';
import { SheetModal } from '../ui/SheetModal';
import { SearchNav } from '../../services/ui/searchNav';
import {Reveal} from '../ui/Reveal';
import {File} from 'expo-file-system';
import {deviceIndex,deviceQueryMode,searchDeviceIndex,remainingCatalogTracks} from '../../services/search/deviceSearch';
// Multi-Source Search & Explore Hub (InnerTube · Monochrome FLAC · JioSaavn 320k · Apple Catalog)

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, Keyboard,
  Platform,
  Animated,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { t } from '../../constants/i18n';
import { DISPLAY_SERIF, resolveFontFamily } from '../../constants/theme';
import { Arch } from '../home/HomeParts';
import { SearchFilter, useHolySic } from '../../context/HolySicContext';
import { looksLikeLink } from '../../services/import/linkImport';
import { searchSourceAccess } from '../../services/discovery/searchBroker';
import { CHART_COUNTRIES, CHART_GENRES } from '../../services/discovery/chartsService';
import { MOOD_CATEGORIES } from '../../data/curatedCatalog';
import { AlbumSummary, Track } from '../../types/music';
import { TrackRow } from '../TrackRow';
import { useLocalLibrary } from '../local/LocalLibraryScreen';
import { LocalLibrary } from '../../services/local/localLibrary';
import { T as UI, themedSheet } from '../../theme/ui';
import { useTabScrollToTop } from '../../services/ui/tabBus';
import { Tap } from '../ui/Tap';
import { NativeMenu, nativeMenuAvailable } from '../ui/NativeMenu';
import { Rise } from '../ui/Rise';
import { ScrollEdgeHairline } from '../ui/ScrollEdgeBar';
import { perfCount } from '../../services/perfProbe';
import { TagStore, useTags } from '../../services/library/tags';
import { TagChip } from '../tags/TagChip';
import { tagQueryOf } from '../tags/TagSheet';

const SOURCE_FILTERS: { id: keyof ReturnType<typeof searchSourceAccess>; vi: string; en: string }[] = [
  { id: 'video', vi: 'Video nhạc', en: 'Music videos' },
  { id: 'innertube', vi: 'YouTube Music', en: 'YouTube Music' },
  { id: 'monochrome', vi: 'Lossless FLAC', en: 'Lossless FLAC' },
  { id: 'zing', vi: 'Zing MP3', en: 'Zing MP3' },
  { id: 'jiosaavn', vi: 'JioSaavn', en: 'JioSaavn' },
  { id: 'itunes', vi: 'Apple Music', en: 'Apple Music' },
  { id: 'soundcloud', vi: 'SoundCloud', en: 'SoundCloud' },
  { id: 'deezer', vi: 'Deezer', en: 'Deezer' },
  { id: 'bandcamp', vi: 'Bandcamp', en: 'Bandcamp' },
  { id: 'audius', vi: 'Audius (indie)', en: 'Audius (indie)' },
  { id: 'radio', vi: 'Radio', en: 'Radio' },
];


const FEATURED_ARTISTS = [
  { name: 'tlinh', tag: 'V-Pop / R&B' },
  { name: 'Sơn Tùng M-TP', tag: 'V-Pop Icon' },
  { name: 'Vũ.', tag: 'Vietnam Indie' },
  { name: 'HIEUTHUHAI', tag: 'Hip-Hop / Pop' },
  { name: 'The Weeknd', tag: 'Synth / R&B' },
  { name: 'YOASOBI', tag: 'J-Pop' },
  { name: 'NewJeans', tag: 'K-Pop' },
  { name: 'Daft Punk', tag: 'Electronic' },
];

export const SearchScreen: React.FC<{onCompactKeyboard: (visible: boolean) => void}> = ({onCompactKeyboard}) => {
  const insets = useSafeAreaInsets();
  const {width, height, fontScale} = useWindowDimensions();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const input = useRef<TextInput>(null);
  perfCount('render:Search');
  const [allArtists, setAllArtists] = useState(false);
  const {
    prefs,
    palette,
    searchTracks, downloads, isBlocked, activeTab, monochromeServers,
    searchHistory,
    addSearchHistory,
    clearSearchHistory,
    removeSearchHistory,
    featuredAlbums,
    openCollection,
    openMusicLink,
    openImport,
    openCharts,
    searchSuggestions,
    haptic,
    isOnline,
  } = useHolySic();
  const [suggestions, setSuggestions] = useState<string[]>([]);
  // the query you sent with Enter (or by tapping a suggestion): its suggestions stay folded away
  // until you type something else
  const [submitted, setSubmitted] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkMsg, setLinkMsg] = useState<string | null>(null);

  // Keep the text and its audience together. Regaining connectivity must not publish the
  // draft (or later edits to it) while the user last saw “Searching on device”.
  const audience = useMemo(() => JSON.stringify([
    prefs.enabledModules, monochromeServers.map(s => [s.url, s.kind]),
  ]), [prefs.enabledModules, monochromeServers]);
  const [draft, setDraft] = useState({text: '', onDevice: false, libraryRequest: false, audience});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [focusFrame, setFocusFrame] = useState<{width:number; height:number} | null>(null);
  const focused = !!focusFrame;
  useEffect(() => {
    if (activeTab !== 'search') setFocusFrame(null);
    if (Platform.OS !== 'ios' || activeTab !== 'search') {
      setKeyboardHeight(0);
      return;
    }
    const show = Keyboard.addListener('keyboardWillChangeFrame', e =>
      setKeyboardHeight(Math.max(0, height - e.endCoordinates.screenY)));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, [activeTab, height]);
  // RN Web uses the visual viewport (already reduced for the software keyboard).
  const availableHeight = height - keyboardHeight;
  const short = availableHeight < 460;
  const compactKeyboard = activeTab === 'search' && !!focusFrame && focusFrame.height > focusFrame.width &&
    Math.abs(focusFrame.width - width) < 8 && focusFrame.height - availableHeight > 100 && availableHeight <= 400;
  // A tap on a result synthesizes mousedown → input blur → mouseup → click
  // on web. Restoring the dock at blur can steal the very same click. Keep
  // the frame through release, including long holds and refocus via Clear.
  const pressing = useRef(false);
  useLayoutEffect(() => {
    if (Platform.OS !== 'web' || !compactKeyboard) return;
    let frame = 0;
    const down = () => { pressing.current = true; };
    const release = () => {
      pressing.current = false;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!pressing.current && !input.current?.isFocused()) setFocusFrame(null);
      });
    };
    document.addEventListener('mousedown', down, true);
    document.addEventListener('mouseup', release, true);
    window.addEventListener('blur', release);
    return () => {
      pressing.current = false;
      cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('mouseup', release, true);
      window.removeEventListener('blur', release);
    };
  }, [compactKeyboard]);
  useLayoutEffect(() => {
    // Web viewport updates can arrive just after the focus event.
    if (focusFrame && height > focusFrame.height && Math.abs(width - focusFrame.width) < 8) {
      setFocusFrame({width, height});
    }
  }, [focusFrame, width, height]);
  useLayoutEffect(() => {
    onCompactKeyboard(compactKeyboard);
    return () => onCompactKeyboard(false);
  }, [compactKeyboard, onCompactKeyboard]);
  const compactRows = width < 360 || fontScale > 1.25;
  const query = draft.text;
  const [deviceScope, setDeviceScope] = useState(false);
  const onlineNow = () => isOnline && !(Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false);
  const pendingLink=useRef<AbortController|null>(null);
  const cancelLink=()=>{pendingLink.current?.abort();pendingLink.current=null;setLinkBusy(false);setLinkMsg(null);};
  const setQuery = (text:string) => {
    cancelLink();
    // A one-off Library request never opens up future editing of a local draft.
    const local = deviceScope || !onlineNow() || deviceQueryMode(text, looksLikeLink(text)) === 'device';
    setDraft(old => old.text === text ? old : {
      text, onDevice: Boolean(text) && (old.onDevice || old.libraryRequest || local ||
        (!!old.text && old.audience !== audience)), libraryRequest: false, audience,
    });
  };
  useEffect(() => {
    if (!isOnline) setDraft(old => old.text && !old.onDevice ? {...old, onDevice:true} : old);
    if (activeTab !== 'search' || !isOnline) { cancelLink(); setFiltersOpen(false); }
    return () => {pendingLink.current?.abort();};
  }, [activeTab,isOnline]);
  useLayoutEffect(() => {
    if (activeTab !== 'search') return;
    const incoming = SearchNav.take();
    if (!incoming) return;
    cancelLink();
    setSubmitted(incoming);
    setSuggestions([]);
    setFiltersOpen(false);
    setRetryTick(n => n + 1);
    setDraft({text: incoming, onDevice: !onlineNow(), libraryRequest: true, audience});
  }, [activeTab]);
  const [sourceFilter, setSourceFilter] = useState<Selection<SearchFilter>>('all');
  const [pendingLocal, setPendingLocal] = useState(false);
  const [pendingSources, setPendingSources] = useState<SearchFilter[]>([]);
  const [results, setResults] = useState<Track[]>([]);
  const [albumResults, setAlbumResults] = useState<AlbumSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [catalogStatus,setCatalogStatus]=useState<'ok'|'partial'|'unavailable'|'skipped'>('ok');
  const [completedKey,setCompletedKey]=useState('');
  const [retryTick, setRetryTick] = useState(0);
  const inferredMode = deviceQueryMode(query, looksLikeLink(query));
  const localOnly = (deviceScope && !draft.libraryRequest) || draft.onDevice || !isOnline ||
    (!!query && draft.audience !== audience);
  const mode = inferredMode === 'normal' && localOnly ? 'device' : inferredMode;
  const deviceFilter = localOnly ? 'all' : sourceFilter;
  const isLink=mode==='link';
  const localState = useLocalLibrary();
  // Web exposes downloads only after cache restoration into a current blob URL, or after
  // downloading real bytes. Native metadata alone is not proof that its file still exists.
  const [deviceRevision,setDeviceRevision]=useState(0);
  useEffect(()=>{if(activeTab!=='search')return;const sub=AppState.addEventListener('change',state=>{if(state==='active')setDeviceRevision(n=>n+1);});return ()=>sub.remove();},[activeTab]);
  const index=useMemo(()=>activeTab!=='search'?[]:deviceIndex(localState.files,downloads,m=>{
    if(Platform.OS==='web')return m.localUri.startsWith('blob:');
    try{if(!/^file:/i.test(m.localUri))return false;const file=new File(m.localUri);return file.exists&&file.size>0;}catch{return false;}
  },path=>Platform.OS==='web'?undefined:LocalLibrary.fileUri(path)),[downloads,localState.files,activeTab,deviceRevision]);
  // Match first, page the rendering only. An import at #31 must not disappear or
  // come back as an online duplicate. Queue order follows the full local match.
  const deviceHits=useMemo(()=>mode==='normal'||mode==='device'?searchDeviceIndex(index,query,deviceFilter,isBlocked,index.length):[],
    [index,mode,query,deviceFilter,isBlocked]);
  const localTracks=useMemo(()=>deviceHits.map(x=>x.track),[deviceHits]);
  // your tags: "#chill" searches tags only (songs carrying them); plain words also show
  // the tags they name, as chips above the results
  const tagsVersion = useTags();
  const tagQ = mode==='tag'?tagQueryOf(query):null;
  const tagHits = useMemo(
    () => (mode!=='tag'&&mode!=='normal' ? [] : TagStore.search(tagQ ?? (query.trim().length >= 2 ? query : ''))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, mode, tagQ, tagsVersion]
  );
  const tagTracks = useMemo(
    () => (tagQ !== null && tagHits.length ? TagStore.tracksWithAny(tagHits.map((x) => x.id)).filter(t => !isBlocked(t)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tagQ, tagHits, tagsVersion, isBlocked]
  );
  const allTags = useMemo(
    () => TagStore.list(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tagsVersion]
  );
  const listCount=mode==='bulk'?query.split(/[\r\n]+/).filter(x=>x.trim()).length:0;
  const remoteEligible=mode==='normal'&&isOnline;
  const remoteAllowed=remoteEligible&&activeTab==='search';
  const resultKey=JSON.stringify([query,sourceFilter,retryTick]);
  // Keep only this screen's latest response, never a persistent query cache.
  // Revisiting a tab is not consent to send a new request, even if one was
  // still pending when we left. That case gets an explicit retry.
  const [parkedKey, setParkedKey] = useState('');
  const parked = parkedKey === resultKey;
  const paused = remoteAllowed && parked && completedKey !== resultKey;
  const [suggestKey,setSuggestKey]=useState('');
  const liveResults=useMemo(()=>remoteAllowed&&completedKey===resultKey?remainingCatalogTracks(results.filter(t => !isBlocked(t)),deviceHits):[],[remoteAllowed,completedKey,resultKey,results,deviceHits,isBlocked]);
  const liveAlbums=remoteAllowed&&completedKey===resultKey?albumResults:[];
  const vi = prefs.language === 'vi';
  const fontFamily = resolveFontFamily(prefs.fontStyle);

  // Suggestions as you type (Musike)
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || !remoteEligible || q === submitted) {
      setSuggestions([]);
      return;
    }
    if (!remoteAllowed || parked) return;
    const controller=new AbortController();
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!onlineNow()) return;
      searchSuggestions(q,sourceFilter,controller.signal)
        .then((s) => {
          if (!cancelled){setSuggestKey(resultKey);
            setSuggestions(s.filter((x) => x.toLowerCase() !== q.toLowerCase()).slice(0, 6));}
        })
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;controller.abort();
      clearTimeout(timer);
    };
  }, [query,remoteEligible,remoteAllowed,parked,sourceFilter,resultKey,searchSuggestions,submitted]);

  const runLink = async () => {
    if (localOnly && isOnline) return;
    if(!onlineNow()){setLinkMsg(vi?'Cần kết nối mạng để mở liên kết.':'A connection is required to open this link.');return;}
    if(pendingLink.current)return;
    const owner=new AbortController();pendingLink.current=owner;setLinkBusy(true);setLinkMsg(null);
    try{
      const res=await openMusicLink(query.trim(),undefined,owner.signal);
      if(owner.signal.aborted)return;
      if(res.kind==='playlist')openCollection({kind:'playlist',playlistId:res.playlist.id});
      else if(res.kind==='none')setLinkMsg(res.message);else setDraft({text:'',onDevice:false,libraryRequest:false,audience});
    }catch{if(!owner.signal.aborted)setLinkMsg(vi?'Không mở được liên kết. Hãy thử lại.':'Could not open the link. Try again.');}
    finally{if(pendingLink.current===owner){pendingLink.current=null;setLinkBusy(false);}}
  };

  useEffect(() => {
    const trimmed = query.trim();
    if(!remoteEligible){setResults([]);setAlbumResults([]);setLoading(false);setCompletedKey('');setParkedKey('');return;}
    if(!remoteAllowed){setLoading(false);setParkedKey(resultKey);return;}
    if(parked || completedKey===resultKey)return;
    setParkedKey('');
    let stale=false;const controller=new AbortController();setLoading(true);setCompletedKey('');setCatalogStatus('ok');
    const timer=setTimeout(async()=>{try{
      if (!onlineNow()) { setLoading(false); setDraft(old => ({...old,onDevice:true})); return; }
      const res=await searchTracks(trimmed,sourceFilter,controller.signal);if(stale)return;
      setResults(res.tracks);setAlbumResults(res.albums);setCatalogStatus(res.status);setCompletedKey(resultKey);
    }catch{if(stale)return;setResults([]);setAlbumResults([]);setCatalogStatus('unavailable');setCompletedKey(resultKey);}
    if(!stale)setLoading(false);},320);
    return ()=>{stale=true;controller.abort();clearTimeout(timer);};
  }, [query,remoteEligible,remoteAllowed,parked,completedKey,searchTracks,sourceFilter,resultKey]);

  const submitQuery = (q: string) => {
    Keyboard.dismiss();
    if (paused && q === query) setRetryTick(n => n + 1);
    setQuery(q);
    setSubmitted(q.trim());
    setSuggestions([]);
    if(!localOnly && onlineNow() && deviceQueryMode(q,looksLikeLink(q))==='normal')addSearchHistory(q);
  };

  const scrollRef = useTabScrollToTop('search');
  const scrollY = useRef(new Animated.Value(0)).current;
  const [expandedSuggestions, setExpandedSuggestions] = useState(false);
  const [expandedHistory, setExpandedHistory] = useState(false);
  const [shown, setShown] = useState<Partial<Record<'import' | 'download' | 'tag', number>>>({});
  const suggestionCount = availableHeight < 640 || compactRows ? 1 : 2;
  const historyLimit = compactRows ? 2 : 3;
  useEffect(() => {
    setExpandedSuggestions(false);
    setExpandedHistory(false);
    setShown({});
    scrollRef.current?.scrollTo({y: 0, animated: false});
  }, [resultKey, localOnly, scrollRef]);
  const renderMatches = (origin: 'import' | 'download' | 'tag', tracks: Track[], queue: Track[]) => {
    const count = shown[origin] ?? (remoteAllowed ? 6 : 20);
    const step = Math.min(20, tracks.length - count);
    return <>
      {tracks.slice(0, count).map(track => (
        <View key={track.id} testID={'search-device-' + origin}>
          <TrackRow track={track} compact={compactRows} queueContext={queue} />
        </View>
      ))}
      {step > 0 && <Tap testID={'search-more-' + origin} accessibilityRole="button"
        style={styles.showMore} onPress={() => setShown(previous => ({...previous, [origin]: count + step}))}>
        <Text style={[styles.moreText, {color: palette.accent}]}>
          {vi ? `Xem thêm ${step} bài` : `Show ${step} more`}
        </Text>
        <Text style={styles.progress}>{count}/{tracks.length}</Text>
      </Tap>}
    </>;
  };

  const filterTitle = vi ? 'Bộ lọc tìm kiếm' : 'Search filters';
  const access = searchSourceAccess(prefs.enabledModules, Platform.OS);
  const source = SOURCE_FILTERS.find(f => selected(sourceFilter, f.id));
  const multiple = typeof sourceFilter !== 'string' && sourceFilter.length > 1;
  const sourceName = multiple ? sourceFilter.length + (vi ? ' nguồn' : ' sources') : source ? (vi ? source.vi : source.en) : '';
  const activeFilter = localOnly ? (vi ? 'Chỉ trên máy' : 'Device only')
    : mode === 'normal' || mode === 'empty' ? sourceName : '';
  const privateDraft = localOnly && !!query.trim();
  const selectLocal = () => {
    cancelLink();
    setDeviceScope(true);
    setDraft(old => ({...old, onDevice: !!old.text, libraryRequest: false}));
    setFiltersOpen(false);
  };
  const selectOnline = (id: Selection<SearchFilter>) => {
    if (!onlineNow()) return;
    setSourceFilter(current => JSON.stringify(current) === JSON.stringify(id) ? current : id);
    setDeviceScope(false);
    setDraft(old => ({...old, onDevice: false, libraryRequest: false, audience}));
    setFiltersOpen(false);
  };
  const filterRow = (
    id: string, title: string, active: boolean, select: () => void, detail?: string
  ) => (
    <Tap key={id} testID={id} style={styles.filterRow} accessibilityRole={id.startsWith('search-source-') ? 'checkbox' : 'radio'}
      aria-checked={active} accessibilityState={{checked: active}} onPress={select}>
      <View style={{flex: 1}}>
        <Text style={styles.filterName}>{title}</Text>
        {detail && <Text style={styles.filterNote}>{detail}</Text>}
      </View>
      {id.startsWith('search-source-') ? (
        <Ionicons name={active ? 'checkbox' : 'square-outline'} size={22} color={active ? palette.accent : UI.text3}/>
      ) : <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={22} color={active ? palette.accent : UI.text3}/>}
    </Tap>
  );
  return (
    <View style={styles.container}>

      {/* Sticky Search Input */}
      <View style={[styles.searchHeader, short && styles.shortHeader]}>
        <View style={short ? styles.shortHeading : styles.heading}>
          {!short && <Text style={styles.pageTitle} accessibilityRole="header">{vi ? 'Tìm kiếm' : 'Search'}</Text>}
          {isOnline ? (
            <Tap feedback="opacity" style={styles.scopeButton} testID="search-scope-menu"
              accessibilityRole="button" accessibilityLabel={filterTitle}
              accessibilityState={{expanded: filtersOpen}}
              accessibilityValue={{text: activeFilter || (vi ? 'Mặc định' : 'Default')}}
              onPress={() => { Keyboard.dismiss(); haptic('selection'); setPendingLocal(localOnly); setPendingSources(localOnly || sourceFilter === 'all' ? [] : typeof sourceFilter === 'string' ? [sourceFilter] : [...sourceFilter]); setFiltersOpen(true); }}>
              {!!activeFilter && !short && <Text testID="search-active-filter" style={[styles.scopeHint, {color: palette.accent}]}>{activeFilter}</Text>}
              <Ionicons name={short && localOnly ? 'phone-portrait-outline' : 'options-outline'} size={21} color={activeFilter ? palette.accent : UI.text2}/>
            </Tap>
          ) : (
            <View style={styles.scopeButton} testID="search-offline-status" accessibilityLiveRegion="polite"
              accessible accessibilityLabel={vi ? 'Ngoại tuyến' : 'Offline'}>
              <Ionicons name="cloud-offline-outline" size={17} color={UI.text2}/>
              {!short && <Text style={styles.scopeHint}>{vi ? 'Ngoại tuyến' : 'Offline'}</Text>}
            </View>
          )}
        </View>
        <View style={[styles.searchBox, short && styles.shortBox, focused && {borderColor: palette.accent}]}>
          <Ionicons name="search" size={19} color={UI.text2} />
          <TextInput
            ref={input}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => submitQuery(query)}
            accessibilityLabel={vi ? 'Tìm nhạc' : 'Search music'}
            placeholder={short ? (localOnly ? (vi ? 'Trên máy' : 'On device') : (vi ? 'Tìm nhạc' : 'Search music'))
              : localOnly ? (vi ? 'Tìm tệp và bài đã tải' : 'Search files and downloads') : t(prefs.language, 'searchPlaceholder')}
            placeholderTextColor={UI.text3}
            onFocus={() => setFocusFrame(frame => frame ?? {width, height})}
            onBlur={() => { if (!pressing.current) setFocusFrame(null); }}
            returnKeyType="search" multiline numberOfLines={Platform.OS === 'web' ? 1 : undefined}
            blurOnSubmit submitBehavior="blurAndSubmit" testID="music-search-input"
            style={[styles.searchInput, { fontFamily }]}
          />
          {query.length > 0 && (
            <Tap style={styles.clearButton} accessibilityRole="button" accessibilityLabel={vi?'Xoá tìm kiếm':'Clear search'} onPress={() => { setQuery(''); setSubmitted(''); input.current?.focus(); }}>
              <Ionicons name="close-circle" size={19} color={UI.text3} />
            </Tap>
          )}
        </View>
      </View>

      <View style={{ zIndex: 2 }}>
        <ScrollEdgeHairline scrollY={scrollY} />
      </View>
      <Animated.ScrollView
        testID="search-results"
        automaticallyAdjustKeyboardInsets
        ref={scrollRef as any}
        style={{ flex: 1 }}
        contentContainerStyle={[styles.scrollContent, short && {paddingTop: 0, paddingBottom: compactKeyboard ? 120 : 230}]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        // RN Web treats even a programmatic scroll-to-top as a drag. Editing
        // a long list must not blur the input after the first keystroke.
        keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
      >
        {/* Paste a link (Musike / OpenSpot) */}
        {isLink && (
          <View style={styles.linkCard}>
            <Ionicons name="link" size={20} color={palette.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: UI.text, fontWeight: '800' }}>
                {vi ? 'Liên kết nhạc' : 'Music link'}
              </Text>
              <Text
                style={{ color: linkMsg ? '#FCA5A5' : UI.text3, fontSize: 12 }}
              >
                {(localOnly ? (isOnline
                  ? (vi ? 'Bật tìm trực tuyến trong bộ lọc để mở liên kết.' : 'Allow online search in filters to open this link.')
                  : (vi ? 'Cần kết nối mạng để mở liên kết.' : 'Connect to open this link.')) : linkMsg) ||
                  (vi
                    ? 'Bài hát sẽ phát ngay; playlist/album được nhập vào Thư viện'
                    : 'Songs play now; playlists/albums are imported')}
              </Text>
            </View>
            <Tap
              onPress={runLink} testID="music-link-open" accessibilityRole="button" accessibilityLabel={vi?'Mở liên kết nhạc':'Open music link'}
              disabled={linkBusy || localOnly}
              style={[styles.linkBtn, { backgroundColor: palette.accent, opacity: localOnly ? 0.45 : 1 }]}
            >
              {linkBusy ? (
                <ActivityIndicator size="small" color={palette.onAccent} />
              ) : (
                <Text style={{ color: palette.onAccent, fontWeight: '800' }}>
                  {vi ? 'Mở' : 'Open'}
                </Text>
              )}
            </Tap>
          </View>
        )}

        {/* Several songs typed at once → "Search a list" */}
        {listCount > 1 && (
          <Tap testID="search-bulk-import" accessibilityRole="button" disabled={localOnly} onPress={() => {if (!localOnly && onlineNow()) openImport('list', query);}} style={styles.linkCard}>
            <Ionicons name="list" size={20} color="#FBBF24" />
            <Text style={{ color: UI.text, fontWeight: '700', flex: 1 }}>
              {vi
                ? `Tìm từng bài trong danh sách (${listCount})`
                : `Search each song in the list (${listCount})`}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={UI.text3} />
          </Tap>
        )}

        {mode==='bulk'&&isOnline&&localOnly&&<Text style={{marginHorizontal:16,color:UI.text2}}>{vi?'Bật tìm trực tuyến trong bộ lọc để tìm danh sách.':'Allow online search in filters to search this list.'}</Text>}
        {mode==='bulk'&&!isOnline&&<Text style={{marginHorizontal:16,color:UI.text2}}>{vi?'Nhập danh sách cần kết nối mạng.':'Importing the list requires a connection.'}</Text>}
        {/* Suggestions while typing */}
        {remoteAllowed && submitted!==query.trim() && suggestKey===resultKey && suggestions.length > 0 && (
          <Reveal style={styles.suggestBox}>
            {suggestions.slice(0, expandedSuggestions ? undefined : suggestionCount).map((s,i) => (
              <View key={s} style={styles.suggestRow}>
                <Tap accessibilityRole="button" accessibilityLabel={vi ? `Tìm “${s}”` : `Search for “${s}”`}
                  testID="search-suggestion" onPress={() => submitQuery(s)} style={styles.suggestText}>
                  <Ionicons name="search-outline" size={14} color={UI.text3} />
                  <Text numberOfLines={expandedSuggestions ? undefined : 1} style={{ color: UI.fg(0.88), flex: 1, fontSize: 14 }}>{s}</Text>
                </Tap>
                <Tap style={styles.clearButton} accessibilityRole="button" testID="search-suggestion-edit"
                  accessibilityLabel={vi ? `Điền “${s}” để sửa` : `Edit “${s}” in search`}
                  onPress={() => { setQuery(s + ' '); input.current?.focus(); }}>
                  <Ionicons name="arrow-up-outline" size={17} color={UI.text2} style={{ transform: [{rotate:'-45deg'}] }} />
                </Tap>
                {i === 0 && suggestions.length > suggestionCount && (
                  <Tap style={styles.suggestToggle} accessibilityRole="button" testID="search-suggestions-toggle"
                    accessibilityState={{expanded: expandedSuggestions}}
                    accessibilityLabel={expandedSuggestions ? (vi ? 'Thu gọn gợi ý' : 'Collapse suggestions') :
                      (vi ? `Thêm ${suggestions.length - suggestionCount} gợi ý` : `Show ${suggestions.length - suggestionCount} more suggestions`)}
                    onPress={() => setExpandedSuggestions(value => !value)}>
                    {expandedSuggestions ? <Ionicons name="chevron-up" size={18} color={UI.text2} /> :
                      <Text style={[styles.moreText, {color: palette.accent}]}>+{suggestions.length - suggestionCount}</Text>}
                  </Tap>
                )}
              </View>
            ))}
          </Reveal>
        )}

        {query.trim().length > 0 ? (
          <>
            {paused && (
              <Tap testID="search-paused" accessibilityRole="button" style={styles.showMore}
                onPress={() => setRetryTick(n => n + 1)}>
                <Ionicons name="reload" color={palette.accent} size={18}/>
                <Text style={[styles.moreText,{color:palette.accent}]}>
                  {vi ? 'Tiếp tục tìm trên mạng' : 'Resume online search'}
                </Text>
              </Tap>
            )}
            {remoteAllowed && loading && (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={palette.accent} />
                <Text style={styles.loadingText}>
                  {vi ? 'Đang tìm nhạc…' : 'Searching for music…'}
                </Text>
              </View>
            )}

            {tagHits.length > 0 && (
              <>
                <View style={styles.localHead}>
                  <Ionicons name="pricetags-outline" size={16} color={palette.accent} />
                  <Text style={[styles.subHeading, styles.localTitle]}>
                    {vi ? 'Thẻ của bạn' : 'Your tags'}
                  </Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ paddingHorizontal: 16, gap: 8, marginBottom: 12 }}
                >
                  {tagHits.map((tg) => (
                    <TagChip
                      key={tg.id}
                      tag={tg}
                      count={TagStore.tracksWith(tg.id).length}
                      onPress={() => {
                        if (!localOnly) addSearchHistory(`#${tg.name}`);
                        openCollection({ kind: 'tag', tagId: tg.id });
                      }}
                      accessibilityLabel={vi ? `Mở thẻ ${tg.name}` : `Open tag ${tg.name}`}
                    />
                  ))}
                </ScrollView>
                {tagTracks.length > 0 && (
                  <>
                    <Text style={styles.subHeading}>
                      {vi
                        ? `Bài mang thẻ (${tagTracks.length})`
                        : `Tagged songs (${tagTracks.length})`}
                    </Text>
                    {renderMatches('tag', tagTracks, tagTracks)}
                  </>
                )}
              </>
            )}

            {tagQ !== null && tagHits.length === 0 && (
              <View style={styles.emptyWrap}>
                <Ionicons name="pricetag-outline" size={36} color={UI.text3} />
                <Text style={styles.emptyText}>
                  {tagQ
                    ? vi
                      ? `Chưa có thẻ “${tagQ}”. Mở menu ⋯ của một bài › Gắn thẻ… để tạo.`
                      : `No tag “${tagQ}” yet. Open a song’s ⋯ menu › Tags… to make one.`
                    : vi
                      ? 'Gõ tên thẻ sau dấu # để tìm bài theo thẻ.'
                      : 'Type a tag name after # to find songs by tag.'}
                </Text>
              </View>
            )}

            {tagQ === null && localTracks.length > 0 && (['import', 'download'] as const).map(origin => {
              const hits = deviceHits.filter(hit => hit.origin === origin);
              if (!hits.length) return null;
              const imported = origin === 'import';
              return <View key={origin}>
                <View style={[styles.localHead, short && styles.shortLocalHead]}>
                  <Text style={[styles.subHeading, styles.localTitle]} accessibilityRole="header">
                    {imported ? (vi ? 'Tệp đã nhập' : 'Imported files') : (vi ? 'Bản tải về' : 'Downloads')}
                  </Text>
                  {imported && <Tap onPress={() => LocalLibrary.open('')}
                    style={styles.clearButton} accessibilityRole="button"
                    accessibilityLabel={vi ? 'Mở Nhạc trên máy' : 'Open Local Files'}>
                    <Ionicons name="folder-open-outline" size={20} color={UI.text2} />
                  </Tap>}
                </View>
                {renderMatches(origin, hits.map(hit => hit.track), localTracks)}
              </View>;
            })}

            {liveAlbums.length > 0 && (
              <>
                <Text style={styles.subHeading}>Albums</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 16, gap: 12, marginBottom: 14 }}
                >
                  {liveAlbums.map((alb) => (
                    <Tap
                      key={alb.id}
                      onPress={() => openCollection({ kind: 'album', id: alb.id, summary: alb })}
                      style={styles.albumCard}
                    >
                      <Arch
                        uri={alb.artworkUrl}
                        seed={alb.title}
                        w={132}
                        h={150}
                        style={{ marginBottom: 8 }}
                      />
                      <Text numberOfLines={1} style={styles.albumTitle}>
                        {alb.title}
                      </Text>
                      <Text numberOfLines={1} style={styles.albumArtist}>
                        {alb.artist}
                      </Text>
                    </Tap>
                  ))}
                </ScrollView>
              </>
            )}

            {remoteAllowed && liveResults.length>0 && (
              <Text style={styles.subHeading}>
                {vi ? `Kết quả bài hát (${liveResults.length})` : `Songs (${liveResults.length})`}
              </Text>
            )}

            {liveResults.map((song, i) => (
              <Rise key={song.id} index={i}>
                <TrackRow track={song} compact={compactRows} queueContext={liveResults} />
              </Rise>
            ))}

            {remoteAllowed&&completedKey===resultKey&&(catalogStatus==='partial'||catalogStatus==='unavailable'||
              (catalogStatus==='skipped' && !localTracks.length))&&
              <View style={styles.emptyWrap} testID={'search-status-'+catalogStatus}><Text style={styles.emptyText} accessibilityLiveRegion="polite">
              {catalogStatus==='partial'?(vi?'Một số nguồn không phản hồi. Kết quả từ các nguồn khác vẫn được giữ.':'Some sources did not respond. Results from other sources are retained.'):
                catalogStatus==='unavailable'?(vi?'Không kết nối được tới các nguồn đã chọn.':'Could not reach the selected sources.'):
                (vi?'Nguồn đã chọn không khả dụng trên thiết bị hoặc đang tắt.':'The selected source is disabled or unavailable on this device.')}</Text>
              {catalogStatus!=='skipped'&&<Tap testID="search-retry" accessibilityRole="button" style={styles.emptyAction} onPress={()=>setRetryTick(n=>n+1)}>
                <Text style={[styles.emptyActionText,{color:palette.accent}]}>{vi?'Thử lại':'Try again'}</Text></Tap>}</View>}
            {(mode==='normal'||mode==='device')&&localTracks.length===0&&(!isOnline||mode==='device'||completedKey===resultKey&&!loading&&catalogStatus==='ok'&&!liveResults.length&&!liveAlbums.length)&&
              <View testID="search-status-empty" style={[styles.emptyWrap, short && styles.shortEmpty]}><Text accessibilityLiveRegion="polite" style={styles.emptyText}>
                {!isOnline||mode==='device'?(vi?'Không có tệp hay bản tải về phù hợp.':'No matching files or downloads.'):
                (vi?'Không tìm thấy kết quả cho từ khoá này.':'No matches for this search.')}</Text>
                {mode === 'device' && <Tap accessibilityRole="button" onPress={() => LocalLibrary.open()} style={styles.emptyAction}>
                  <Text style={[styles.emptyActionText,{color:palette.accent}]}>{vi?'Mở tệp trên máy':'Open local files'}</Text>
                </Tap>}
              </View>}
          </>
        ) : localOnly ? (
          <View style={[styles.emptyWrap, short && styles.shortEmpty]}>
            <Text style={styles.emptyText}>{vi?'Tìm theo tên bài, nghệ sĩ hoặc tên tệp.':'Search by song, artist or filename.'}</Text>
            <Tap accessibilityRole="button" onPress={() => LocalLibrary.open()} style={styles.emptyAction}>
              <Text style={[styles.emptyActionText,{color:palette.accent}]}>{vi?'Mở tệp trên máy':'Open local files'}</Text>
            </Tap>
          </View>
        ) : (
          /* Explore Hub when query is empty */
          <>
            {searchHistory.length > 0 && (
              <View style={styles.historyBlock}>
                <View style={styles.historyTop}>
                  <Text style={[styles.subHeading, { marginHorizontal: 0, flex: 1 }]}>
                    {vi ? 'Tìm kiếm gần đây' : 'Recent Searches'}
                  </Text>
                  <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Xoá lịch sử tìm kiếm' : 'Clear search history'}
                    style={styles.clearButton} onPress={clearSearchHistory}>
                    <Text style={{ color: UI.text3, fontSize: 12.5 }}>{vi ? 'Xoá' : 'Clear'}</Text>
                  </Tap>
                </View>
                <View style={styles.historyChips}>
                  {searchHistory.slice(0, expandedHistory ? undefined : historyLimit).map((item) => (
                    // touch and hold: the iOS context menu — search again, or forget this one
                    <NativeMenu
                      key={item}
                      style={{maxWidth: '100%'}}
                      trigger="longPress"
                      previewRadius={16}
                      previewBackground={UI.surface('#14141B')}
                      items={[
                        {
                          id: 'go',
                          title: vi ? 'Tìm lại' : 'Search Again',
                          icon: 'magnifyingglass',
                        },
                        {
                          id: 'forget',
                          title: vi ? 'Xoá khỏi lịch sử' : 'Remove from History',
                          icon: 'trash',
                          destructive: true,
                        },
                      ]}
                      onSelect={(id) =>
                        id === 'go' ? submitQuery(item) : removeSearchHistory(item)
                      }
                    >
                      <Tap
                        accessibilityRole="button"
                        onPress={() => submitQuery(item)}
                        // without the native menu a hold simply forgets the search
                        onLongPress={
                          nativeMenuAvailable ? () => {} : () => removeSearchHistory(item)
                        }
                        style={styles.historyChip}
                        accessibilityLabel={item}
                        accessibilityActions={[
                          { name: 'forget', label: vi ? 'Xoá khỏi lịch sử' : 'Remove' },
                        ]}
                        onAccessibilityAction={() => removeSearchHistory(item)}
                      >
                        <Ionicons name="time-outline" size={14} color={UI.text2} />
                        <Text numberOfLines={expandedHistory ? undefined : 1} style={styles.historyChipText}>{item}</Text>
                      </Tap>
                    </NativeMenu>
                  ))}
                  {searchHistory.length > historyLimit && <Tap style={styles.historyChip} testID="search-history-toggle"
                    accessibilityRole="button" accessibilityState={{expanded: expandedHistory}}
                    accessibilityLabel={expandedHistory ? (vi ? 'Thu gọn lịch sử' : 'Collapse history') :
                      (vi ? 'Xem hết lịch sử tìm kiếm' : 'Show all recent searches')}
                    onPress={() => setExpandedHistory(value => !value)}>
                    <Text style={[styles.historyChipText, {color: palette.accent}]}>
                      {expandedHistory ? (vi ? 'Thu gọn' : 'Show less') : '+' + (searchHistory.length - historyLimit)}
                    </Text>
                  </Tap>}
                </View>
              </View>
            )}

            {/* your tags, one tap to their page */}
            {allTags.length > 0 && (
              <>
                <Text style={styles.subHeading}>{vi ? 'Thẻ của bạn' : 'Your tags'}</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 16, gap: 8, marginBottom: 18 }}
                >
                  {allTags.map((tg) => (
                    <TagChip
                      key={tg.id}
                      tag={tg}
                      onPress={() => openCollection({ kind: 'tag', tagId: tg.id })}
                      accessibilityLabel={vi ? `Mở thẻ ${tg.name}` : `Open tag ${tg.name}`}
                    />
                  ))}
                </ScrollView>
              </>
            )}

            <Tap onPress={()=>openCharts()} style={styles.chartCard} accessibilityRole="button"
              accessibilityLabel={vi?'Bảng xếp hạng':'Charts'}>
              <Ionicons name="podium-outline" size={26} color={palette.accent}/>
              <View style={{flex:1}}>
                <Text style={styles.chartTitle}>{vi?'Bảng xếp hạng':'Charts'}</Text>
                <Text style={styles.chartSub}>{vi
                  ? `${CHART_GENRES.length-1} dòng nhạc tại ${CHART_COUNTRIES.length} quốc gia`
                  : `${CHART_GENRES.length-1} genres across ${CHART_COUNTRIES.length} countries`}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={UI.text2}/>
            </Tap>
            {featuredAlbums.length > 0 && (
              <>
                <Text style={[styles.subHeading, { marginTop: 18 }]}>
                  {t(prefs.language, 'featuredAlbums')}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
                >
                  {featuredAlbums.map((alb) => (
                    <Tap
                      key={alb.id}
                      onPress={() => openCollection({ kind: 'album', id: alb.id, summary: alb })}
                      style={styles.albumCard}
                    >
                      <Arch
                        uri={alb.artworkUrl}
                        seed={alb.title}
                        w={132}
                        h={150}
                        style={{ marginBottom: 8 }}
                      />
                      <Text numberOfLines={1} style={styles.albumTitle}>
                        {alb.title}
                      </Text>
                      <Text numberOfLines={1} style={styles.albumArtist}>
                        {alb.artist}
                      </Text>
                    </Tap>
                  ))}
                </ScrollView>
              </>
            )}
            <View style={styles.artists}>
              <View style={styles.historyTop}>
                <Text style={[styles.subHeading,{marginHorizontal:0,flex:1}]}>{t(prefs.language,'topArtists')}</Text>
                <Tap accessibilityRole="button" accessibilityState={{expanded:allArtists}}
                  onPress={()=>setAllArtists(value=>!value)} style={styles.more}>
                  <Text style={{color:palette.accent,fontWeight:'600'}}>{allArtists?(vi?'Thu gọn':'Show less'):(vi?'Xem hết':'Show all')}</Text>
                </Tap>
              </View>
              {FEATURED_ARTISTS.slice(0,allArtists?undefined:4).map(art=>(
                <Tap key={art.name} accessibilityRole="button" style={styles.artistRow}
                  onPress={()=>openCollection({kind:'artist',id:art.name,name:art.name})}>
                  <Text style={styles.artistName}>{art.name}</Text>
                  <Text style={styles.artistTag}>{art.tag}</Text>
                  <Ionicons name="chevron-forward" size={15} color={UI.text3}/>
                </Tap>
              ))}
            </View>
            {/* Moods and genres */}
            <Text style={styles.subHeading}>{t(prefs.language, 'moodsAndGenres')}</Text>
            <View style={styles.genreGrid}>
              {MOOD_CATEGORIES.map((cat) => (
                <Tap key={cat.id} onPress={() => submitQuery(cat.query)} style={styles.genreCell}>
                  <Ionicons name={cat.icon as keyof typeof Ionicons.glyphMap} size={18} color={palette.accent}/>
                  <Text style={styles.genreTitle}>{vi ? cat.labelVi : cat.labelEn}</Text>
                </Tap>
              ))}
            </View>

          </>
        )}
      </Animated.ScrollView>

      {filtersOpen && <SheetModal visible onClose={() => setFiltersOpen(false)} title={filterTitle}
        closeLabel={vi ? 'Đóng' : 'Close'} fontFamily={fontFamily}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.filterList}>
          <View accessibilityLabel={filterTitle}>
            {filterRow('search-scope-device', vi ? 'Chỉ tìm trên máy' : 'Search this device only',
              pendingLocal, privateDraft ? selectLocal : () => { setPendingLocal(true); setPendingSources([]); }, vi ? 'Tệp đã nhập và bài đã tải' : 'Imported files and downloads')}
            {privateDraft ? (
              // Switching filters must not silently send a draft written offline. Links and
              // lists still require their own Open / Import action after enabling the network.
              inferredMode === 'normal' || mode === 'link' || mode === 'bulk'
                ? filterRow('search-scope-all', inferredMode === 'normal'
                    ? (vi ? 'Tìm trên mạng' : 'Search online')
                    : (vi ? 'Bật tìm trực tuyến' : 'Enable online search'),
                  false, () => selectOnline(sourceFilter),
                  inferredMode === 'normal' ? (vi
                    ? `Gửi từ khoá này đến ${sourceName || 'các nguồn đang bật'}`
                    : `Send this search to ${sourceName || 'enabled sources'}`) : undefined)
                : <Text style={styles.filterNote}>{vi
                    ? 'Thẻ và tên tệp chỉ được tìm trên máy. Xoá nội dung tìm kiếm để đổi nguồn.'
                    : 'Tags and files stay on this device. Clear the search to change sources.'}</Text>
            ) : <>
              {filterRow('search-scope-all', vi ? 'Mặc định' : 'Default',
                !pendingLocal && !pendingSources.length, () => { setPendingLocal(false); setPendingSources([]); },
                vi ? 'Tệp trên máy và các nguồn nhạc đang bật' : 'Device files and enabled music sources')}
              <Text style={styles.filterHeading} accessibilityRole="header">
                {vi ? 'Chọn một hoặc nhiều nguồn' : 'Choose one or more sources'}
              </Text>
              {SOURCE_FILTERS.map(f => {
                // A disabled catalogue may still have playable downloads. A disabled
                // selection stays visible rather than silently reverting to a wider search.
                const hasFiles = !access[f.id] && index.some(row => row.track.source === f.id);
                if (!access[f.id] && !hasFiles && !selected(sourceFilter, f.id) && !pendingSources.includes(f.id)) return null;
                const detail = access[f.id] ? undefined : hasFiles
                  ? (vi ? 'Chỉ bản tải về' : 'Downloads only')
                  : (vi ? 'Nguồn đang tắt' : 'Source disabled');
                return filterRow('search-source-' + f.id, vi ? f.vi : f.en,
                  pendingSources.includes(f.id), () => { setPendingLocal(false); setPendingSources(old => toggleSource(old, f.id)); }, detail);
              })}
            </>}
          </View>
        </ScrollView>
        {!privateDraft && <Tap testID="search-apply" accessibilityRole="button"
          style={[styles.apply, {marginBottom: Math.max(insets.bottom, 12), backgroundColor: UI.fg(0.08)}]}
          onPress={() => pendingSources.length ? selectOnline(pendingSources) : pendingLocal ? selectLocal() : selectOnline('all')}>
          <Text style={{color: palette.accent, fontWeight: '700', fontSize: 16}}>
            {pendingSources.length ? (vi ? `Áp dụng · ${pendingSources.length} nguồn` : `Apply · ${pendingSources.length}`)
              : pendingLocal ? (vi ? 'Chỉ trên máy' : 'Device only') : (vi ? 'Dùng mặc định' : 'Use default')}
          </Text>
        </Tap>}
      </SheetModal>}
    </View>
  );
};

const styles = themedSheet(() => ({
  linkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    marginHorizontal: 16,
    padding: 12,
    borderRadius: 16,
    backgroundColor: UI.fg(0.06),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  linkBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 99,
    minWidth: 58,
    alignItems: 'center',
  },
  suggestBox: {
    marginTop: 8,
    marginHorizontal: 16,
    borderRadius: 14,
    backgroundColor: UI.fg(0.05),
    overflow: 'hidden',
  },
  suggestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.06),
  },
  suggestText: { flex: 1, flexDirection:'row', alignItems:'center', paddingLeft:12, paddingVertical:6, minHeight:44, gap:8 },
  suggestToggle: { minWidth:44, minHeight:44, paddingHorizontal:6, justifyContent:'center', alignItems:'center' },
  showMore: { minHeight:48, flexDirection:'row', alignItems:'center', justifyContent:'center', gap:10, paddingHorizontal:16 },
  moreText: { fontSize:14, fontWeight:'600', flexShrink:1 },
  progress: { color:UI.text2, fontSize:13, fontVariant:['tabular-nums'] },
  container: {
    flex: 1,
  },
  searchHeader: {paddingTop: 12, paddingBottom: 8},
  shortHeader: {paddingTop: 0, paddingBottom: 4, flexDirection:'row-reverse', alignItems:'center', paddingHorizontal: 8},
  shortHeading: {width:44, alignItems:'center'},
  shortBox: {marginHorizontal:0, flex:1, gap:6, paddingLeft:10},
  shortLocalHead: {marginVertical:0, minHeight:30},
  shortEmpty: {paddingHorizontal:16, paddingVertical:6, gap:2},
  heading: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
    paddingLeft: 16, paddingRight: 8, marginBottom: 12, columnGap: 8,
  },
  pageTitle: {
    color: UI.text, fontSize: 32, lineHeight: 38, fontWeight: '500', letterSpacing: -0.4,
    fontFamily: DISPLAY_SERIF, marginTop: 2, flexShrink: 1,
  },
  chartCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 16,
    marginBottom: 6, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.14),
  },
  chartTitle:{color:UI.text,fontSize:17,fontWeight:'600'},
  chartSub:{color:UI.text2,fontSize:13,marginTop:4},
  searchBox: {
    flexDirection: 'row', alignItems: 'center', marginHorizontal: 16,
    paddingLeft: 14, paddingRight: 2, minHeight: 46, borderRadius: 14,
    backgroundColor: UI.fg(0.07), borderWidth: 1, borderColor: UI.fg(0.08), gap: 10,
  },
  searchInput: {
    flex: 1, minWidth: 0, color: UI.text, fontSize: 16, paddingVertical: 4, maxHeight: 80,
    ...(Platform.OS === 'web' ? {fieldSizing: 'content', outlineWidth: 0} : {}),
  },
  clearButton: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
  scopeButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44,
    minWidth: 44, maxWidth: '100%', marginLeft: 'auto', paddingHorizontal: 10,
  },
  scopeHint: {flexShrink: 1, color: UI.text2, fontSize: 14, fontWeight: '500'},
  apply: {marginHorizontal: 16, marginVertical: 10, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14},
  filterList: {paddingHorizontal: 20, paddingBottom: 12},
  filterRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: UI.fg(0.13),
  },
  filterName: {fontSize: 16, fontWeight: '500', color: UI.text},
  filterNote: {fontSize: 14, color: UI.text2, marginTop: 4},
  filterHeading: {fontSize: 18, fontWeight: '600', color: UI.text, marginTop: 24, marginBottom: 4},
  scrollContent: {
    paddingBottom: 175,
    paddingTop: 6,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  loadingText: {
    color: UI.text2,
    fontSize: 13,
  },
  subHeading: {
    color: UI.text,
    fontSize: 21,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 10,
  },
  localHead: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: 8,
    paddingLeft: 16,
    paddingRight: 10,
    marginTop: 6,
    marginBottom: 4,
  },
  localTitle: { flex: 1, marginHorizontal: 0, marginTop: 0, marginBottom: 0 },
  historyBlock: {
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  historyTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  historyChip: {
    flexDirection: 'row',
    minHeight: 40,
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: UI.fg(0.07),
  },
  historyChipText: {
    flexShrink: 1,
    color: UI.text,
    fontSize: 13,
    fontWeight: '600',
  },
  artists:{marginHorizontal:16,marginBottom:18},
  more:{minHeight:44,justifyContent:'center',paddingLeft:8},
  artistRow:{minHeight:49,flexDirection:'row',gap:10,alignItems:'center',paddingVertical:9,
    borderBottomWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.14)},
  artistName:{flex:1,fontSize:16,color:UI.text,fontWeight:'500'},
  artistTag:{fontSize:13,color:UI.text2,maxWidth:'42%'},
  genreGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 10,
  },
  genreCell: {
    width: '50%',
    flexDirection:'row',
    alignItems:'center',
    minHeight:50,
    gap:9,
    padding:6,
  },
  genreTitle: {
    flex:1,
    color:UI.text,
    fontSize:14,
    fontWeight:'500',
  },
  albumCard: {
    width: 132,
  },
  albumArt: {
    width: 132,
    height: 132,
    borderRadius: 16,
    backgroundColor: UI.surface('#1B1B24'),
    marginBottom: 6,
  },
  albumTitle: {
    color: UI.text,
    fontSize: 13.5,
    fontWeight: '700',
  },
  albumArtist: {
    color: UI.text2,
    fontSize: 12,
    marginTop: 2,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 32,
    gap: 10,
  },
  emptyAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    paddingHorizontal: 16,
    paddingVertical: 9,
    minHeight: 44,
    justifyContent: 'center',
  },
  emptyActionText: { fontSize: 13.5, fontWeight: '700', flexShrink:1, textAlign:'center' },
  emptyText: {
    color: UI.text2,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
}));
