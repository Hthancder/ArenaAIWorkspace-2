import {FilterRail} from '../ui/FilterRail';
import {Reveal} from '../ui/Reveal';
import {File} from 'expo-file-system';
import {deviceIndex,deviceQueryMode,searchDeviceIndex,remainingCatalogTracks} from '../../services/search/deviceSearch';
// Multi-Source Search & Explore Hub (InnerTube · Monochrome FLAC · JioSaavn 320k · Apple Catalog)

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState,
  Platform,
  Animated,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ArtworkImage } from '../ArtworkImage';
import { t } from '../../constants/i18n';
import { DISPLAY_SERIF, resolveFontFamily } from '../../constants/theme';
import { Arch } from '../home/HomeParts';
import { SearchFilter, useHolySic } from '../../context/HolySicContext';
import { looksLikeLink } from '../../services/import/linkImport';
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

const SOURCE_FILTERS: { id: SearchFilter; vi: string; en: string }[] = [
  { id: 'all', vi: 'Tất cả', en: 'All' },
  { id: 'video', vi: 'Video MV', en: 'Music videos' },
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

export const SearchScreen: React.FC = () => {
  perfCount('render:Search');
  const [allArtists, setAllArtists] = useState(false);
  const {
    prefs,
    palette,
    searchTracks, downloads, isBlocked, activeTab,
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
  const [draft, setDraft] = useState({text:'', onDevice:false});
  const query = draft.text;
  const [deviceScope, setDeviceScope] = useState(false);
  const onlineNow = () => isOnline && !(Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false);
  const pendingLink=useRef<AbortController|null>(null);
  const cancelLink=()=>{pendingLink.current?.abort();pendingLink.current=null;setLinkBusy(false);setLinkMsg(null);};
  const setQuery = (text:string) => {
    cancelLink();
    const local = deviceScope || !onlineNow();
    setDraft(old => ({text, onDevice: Boolean(text) && (old.onDevice || local)}));
  };
  useEffect(() => {
    if (!isOnline) setDraft(old => old.text && !old.onDevice ? {...old, onDevice:true} : old);
    if (activeTab !== 'search' || !isOnline) cancelLink();
    return () => {pendingLink.current?.abort();};
  }, [activeTab,isOnline]);
  const chooseAll = () => {
    if (!onlineNow()) return;
    setDeviceScope(false);
    setDraft(old => old.onDevice ? {...old, onDevice:false} : old);
  };
  const [sourceFilter, setSourceFilter] = useState<SearchFilter>('all');
  const [results, setResults] = useState<Track[]>([]);
  const [albumResults, setAlbumResults] = useState<AlbumSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [catalogStatus,setCatalogStatus]=useState<'ok'|'partial'|'unavailable'|'skipped'>('ok');
  const [completedKey,setCompletedKey]=useState('');
  const [retryTick, setRetryTick] = useState(0);
  const inferredMode = deviceQueryMode(query, looksLikeLink(query));
  const localOnly = deviceScope || draft.onDevice || !isOnline;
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
  const deviceHits=useMemo(()=>mode==='normal'||mode==='device'?searchDeviceIndex(index,query,deviceFilter,isBlocked):[],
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
    () => (tagQ !== null && tagHits.length ? TagStore.tracksWithAny(tagHits.map((x) => x.id)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tagQ, tagHits, tagsVersion]
  );
  const allTags = useMemo(
    () => TagStore.list(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tagsVersion]
  );
  const listCount=mode==='bulk'?query.split(/[\r\n]+/).filter(x=>x.trim()).length:0;
  const remoteAllowed=mode==='normal'&&isOnline&&activeTab==='search';
  const resultKey=JSON.stringify([query,sourceFilter,retryTick]);
  const [suggestKey,setSuggestKey]=useState('');
  const liveResults=useMemo(()=>remoteAllowed&&completedKey===resultKey?remainingCatalogTracks(results,deviceHits):[],[remoteAllowed,completedKey,resultKey,results,deviceHits]);
  const liveAlbums=remoteAllowed&&completedKey===resultKey?albumResults:[];
  const vi = prefs.language === 'vi';
  const fontFamily = resolveFontFamily(prefs.fontStyle);

  // Suggestions as you type (Musike)
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || !remoteAllowed || q === submitted) {
      setSuggestions([]);
      return;
    }
    const controller=new AbortController();
    let cancelled = false;
    const timer = setTimeout(() => {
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
  }, [query,remoteAllowed,sourceFilter,resultKey,searchSuggestions,submitted]);

  const runLink = async () => {
    if (localOnly && isOnline) return;
    if(!onlineNow()){setLinkMsg(vi?'Cần kết nối mạng để mở liên kết.':'A connection is required to open this link.');return;}
    if(pendingLink.current)return;
    const owner=new AbortController();pendingLink.current=owner;setLinkBusy(true);setLinkMsg(null);
    try{
      const res=await openMusicLink(query.trim(),undefined,owner.signal);
      if(owner.signal.aborted)return;
      if(res.kind==='playlist')openCollection({kind:'playlist',playlistId:res.playlist.id});
      else if(res.kind==='none')setLinkMsg(res.message);else setDraft({text:'',onDevice:false});
    }catch{if(!owner.signal.aborted)setLinkMsg(vi?'Không mở được liên kết. Hãy thử lại.':'Could not open the link. Try again.');}
    finally{if(pendingLink.current===owner){pendingLink.current=null;setLinkBusy(false);}}
  };

  useEffect(() => {
    const trimmed = query.trim();
    if(!remoteAllowed){setResults([]);setAlbumResults([]);setLoading(false);setCompletedKey('');return;}
    let stale=false;const controller=new AbortController();setLoading(true);setCompletedKey('');setCatalogStatus('ok');
    const timer=setTimeout(async()=>{try{
      const res=await searchTracks(trimmed,sourceFilter,controller.signal);if(stale)return;
      setResults(res.tracks);setAlbumResults(res.albums);setCatalogStatus(res.status);setCompletedKey(resultKey);
    }catch{if(stale)return;setResults([]);setAlbumResults([]);setCatalogStatus('unavailable');setCompletedKey(resultKey);}
    if(!stale)setLoading(false);},320);
    return ()=>{stale=true;controller.abort();clearTimeout(timer);};
  }, [query,remoteAllowed,searchTracks,sourceFilter,resultKey]);

  const submitQuery = (q: string) => {
    setQuery(q);
    setSubmitted(q.trim());
    setSuggestions([]);
    if(!localOnly && onlineNow() && deviceQueryMode(q,looksLikeLink(q))==='normal')addSearchHistory(q);
  };

  const scrollRef = useTabScrollToTop('search');
  const scrollY = useRef(new Animated.Value(0)).current;
  return (
    <View style={styles.container}>

      {/* Sticky Search Input */}
      <View style={styles.searchHeader}>
        <Text style={styles.pageTitle} accessibilityRole="header">
          {vi ? 'Tìm kiếm' : 'Search'}
        </Text>
        <View style={[styles.searchBox, { borderColor: palette.accent + '35' }]}>
          <Ionicons name="search" size={19} color={UI.text2} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => submitQuery(query)}
            accessibilityLabel={vi ? 'Tìm nhạc' : 'Search music'}
            placeholder={localOnly ? (vi ? 'Tìm tệp và bài đã tải' : 'Search files and downloads') : t(prefs.language, 'searchPlaceholder')}
            placeholderTextColor={UI.text3}
            returnKeyType="search" multiline blurOnSubmit={Platform.OS === "web"} submitBehavior="submit" testID="music-search-input"
            style={[styles.searchInput, { fontFamily }]}
          />
          {query.length > 0 && (
            <Tap hitSlop={8} accessibilityRole="button" accessibilityLabel={vi?'Xoá tìm kiếm':'Clear search'} onPress={() => { setQuery(''); setSubmitted(''); }}>
              <Ionicons name="close-circle" size={19} color={UI.text3} />
            </Tap>
          )}
        </View>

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
                numberOfLines={2}
              >
                {(localOnly && isOnline ? (vi?'Chọn Mọi nguồn để mở liên kết qua mạng.':'Choose All sources to open the link online.') : linkMsg) ||
                  (vi
                    ? 'Bài hát sẽ phát ngay; playlist/album được nhập vào Thư viện'
                    : 'Songs play now; playlists/albums are imported')}
              </Text>
            </View>
            <Tap
              onPress={runLink} testID="music-link-open" accessibilityRole="button" accessibilityLabel={vi?'Mở liên kết nhạc':'Open music link'}
              disabled={linkBusy || (localOnly && isOnline)}
              style={[styles.linkBtn, { backgroundColor: palette.accent }]}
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

        {mode==='bulk'&&isOnline&&localOnly&&<Text style={{marginHorizontal:16,color:UI.text2}}>{vi?'Chọn Mọi nguồn để tìm danh sách qua mạng.':'Choose All sources to search this list online.'}</Text>}
        {mode==='bulk'&&!isOnline&&<Text style={{marginHorizontal:16,color:UI.text2}}>{vi?'Nhập danh sách cần kết nối mạng.':'Importing the list requires a connection.'}</Text>}
        {/* Suggestions while typing */}
        {remoteAllowed && submitted!==query.trim() && suggestKey===resultKey && suggestions.length > 0 && (
          <Reveal style={styles.suggestBox}>
            {suggestions.map((s) => (
              <Tap key={s} onPress={() => submitQuery(s)} style={styles.suggestRow}>
                <Ionicons name="search-outline" size={14} color={UI.text3} />
                <Text numberOfLines={1} style={{ color: UI.fg(0.88), flex: 1, fontSize: 14 }}>
                  {s}
                </Text>
                <Tap hitSlop={8} onPress={() => setQuery(s + ' ')}>
                  <Ionicons
                    name="arrow-up-outline"
                    size={14}
                    color={UI.text3}
                    style={{ transform: [{ rotate: '-45deg' }] }}
                  />
                </Tap>
              </Tap>
            ))}
          </Reveal>
        )}

        <View style={[styles.scopeRow,isOnline && styles.segmented]} accessibilityRole={isOnline ? 'radiogroup' : undefined} accessibilityLabel={isOnline ? (vi ? 'Phạm vi tìm kiếm' : 'Search scope') : undefined}>
          {isOnline && <Tap testID="search-scope-all" accessibilityRole="radio" aria-checked={!localOnly} accessibilityState={{checked:!localOnly}}
            onPress={chooseAll} style={[styles.scopeChip,styles.segment,!localOnly && {backgroundColor:palette.accent}]}>
            <Ionicons name="globe-outline" size={16} color={!localOnly?palette.onAccent:UI.text2}/>
            <Text style={[styles.filterPillText, {color:!localOnly?palette.onAccent:UI.text}]} >{vi?'Mọi nguồn':'All sources'}</Text>
          </Tap>}
          {isOnline ? <Tap testID="search-scope-device" accessibilityRole="radio" aria-checked={localOnly} accessibilityState={{checked:localOnly}}
            onPress={() => {cancelLink(); setDeviceScope(true);}} style={[styles.scopeChip,styles.segment,localOnly && {backgroundColor:palette.accent}]}>
            <Ionicons name="phone-portrait-outline" size={14} color={localOnly?palette.onAccent:UI.text2}/>
            <Text style={[styles.filterPillText, {color:localOnly?palette.onAccent:UI.text}]}>{vi?'Trên máy':'On device'}</Text>
          </Tap> : <View style={styles.scopeChip} testID="search-offline-status">
            <Ionicons name="cloud-offline-outline" size={14} color={UI.text2}/>
            <Text style={styles.scopeHint}>{vi?'Ngoại tuyến · Chỉ tìm trên máy':'Offline · Searching on device'}</Text>
          </View>}
        </View>
        {/* Network source filters apply only to searches across online sources. */}
        {!localOnly && (mode === 'empty' || mode === 'normal') &&
          <Reveal style={{marginTop:6}}>
            <FilterRail<SearchFilter> selected={sourceFilter} onSelect={setSourceFilter}
              items={SOURCE_FILTERS.map(f=>({id:f.id,label:vi?f.vi:f.en}))}/>
          </Reveal>}

      </View>

      <View style={{ zIndex: 2 }}>
        <ScrollEdgeHairline scrollY={scrollY} />
      </View>
      <Animated.ScrollView
        ref={scrollRef as any}
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
      >
        {query.trim().length > 0 ? (
          <>
            {remoteAllowed && loading && (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={palette.accent} />
                <Text style={styles.loadingText}>
                  {vi ? 'Đang tìm trên các module nguồn nhạc…' : 'Searching enabled modules…'}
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
                  {tagHits.slice(0, 12).map((tg) => (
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
                    {tagTracks.slice(0, 50).map((song) => (
                      <TrackRow key={song.id} track={song} queueContext={tagTracks} />
                    ))}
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

            {tagQ === null && localTracks.length > 0 && (
              <>
                <View style={styles.localHead}>
                  <Ionicons name="phone-portrait-outline" size={16} color={palette.accent} />
                  <Text style={[styles.subHeading, styles.localTitle]}>
                    {vi
                      ? `Trên máy (${localTracks.length})`
                      : `On this device (${localTracks.length})`}
                  </Text>
                  {deviceHits.some(x=>x.origin==='import') && <Tap
                    onPress={() => LocalLibrary.open('')}
                    hitSlop={8}
                    accessibilityLabel={vi ? 'Mở Nhạc trên máy' : 'Open Local Files'}
                  >
                    <Text style={[styles.localMore, { color: palette.accent }]}>
                      {vi ? 'Mở tệp trên máy' : 'Open local files'}
                    </Text>
                  </Tap>}
                </View>
                {deviceHits.map(hit=><View key={hit.track.id} testID={'search-device-'+hit.origin}>
                  <Text style={[styles.localMore,{paddingHorizontal:18,color:UI.text2}]}>{hit.origin==='import'?(vi?'Tệp đã nhập':'Imported file'):(vi?'Bản tải về':'Download')}</Text>
                  <TrackRow track={hit.track} queueContext={localTracks}/>
                </View>)}
              </>
            )}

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
                <TrackRow track={song} queueContext={liveResults} />
              </Rise>
            ))}

            {remoteAllowed&&completedKey===resultKey&&(catalogStatus==='partial'||catalogStatus==='unavailable'||catalogStatus==='skipped')&&
              <View style={styles.emptyWrap} testID={'search-status-'+catalogStatus}><Text style={styles.emptyText} accessibilityLiveRegion="polite">
              {catalogStatus==='partial'?(vi?'Một số nguồn không phản hồi. Kết quả từ các nguồn khác vẫn được giữ.':'Some sources did not respond. Results from other sources are retained.'):
                catalogStatus==='unavailable'?(vi?'Không kết nối được tới các nguồn đã chọn.':'Could not reach the selected sources.'):
                (vi?'Nguồn đã chọn không khả dụng trên thiết bị hoặc đang tắt.':'The selected source is disabled or unavailable on this device.')}</Text>
              {catalogStatus!=='skipped'&&<Tap testID="search-retry" accessibilityRole="button" style={styles.emptyAction} onPress={()=>setRetryTick(n=>n+1)}>
                <Text style={[styles.emptyActionText,{color:palette.accent}]}>{vi?'Thử lại':'Try again'}</Text></Tap>}</View>}
            {(mode==='normal'||mode==='device')&&localTracks.length===0&&(!isOnline||mode==='device'||completedKey===resultKey&&!loading&&catalogStatus==='ok'&&!liveResults.length&&!liveAlbums.length)&&
              <View testID="search-status-empty" style={styles.emptyWrap}><Text accessibilityLiveRegion="polite" style={styles.emptyText}>
                {!isOnline||mode==='device'?(vi?'Không tìm thấy tệp đã nhập hoặc bản tải về khớp trên thiết bị.':'No matching imports or downloads were found on this device.'):
                (vi?'Không tìm thấy kết quả cho từ khoá này.':'No matches for this search.')}</Text>
                {mode === 'device' && <Tap accessibilityRole="button" onPress={() => LocalLibrary.open()} style={styles.emptyAction}>
                  <Text style={[styles.emptyActionText,{color:palette.accent}]}>{vi?'Mở tệp trên máy':'Open local files'}</Text>
                </Tap>}
              </View>}
          </>
        ) : localOnly ? (
          <View style={styles.emptyWrap}>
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
                  <Text style={[styles.subHeading, { marginHorizontal: 0 }]}>
                    {vi ? 'Tìm kiếm gần đây' : 'Recent Searches'}
                  </Text>
                  <Tap onPress={clearSearchHistory}>
                    <Text style={{ color: UI.text3, fontSize: 12.5 }}>{vi ? 'Xoá' : 'Clear'}</Text>
                  </Tap>
                </View>
                <View style={styles.historyChips}>
                  {searchHistory.map((item) => (
                    // touch and hold: the iOS context menu — search again, or forget this one
                    <NativeMenu
                      key={item}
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
                        <Text style={styles.historyChipText}>{item}</Text>
                      </Tap>
                    </NativeMenu>
                  ))}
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
            {/* Moods & Genres Bento Grid */}
            <Text style={styles.subHeading}>{t(prefs.language, 'moodsAndGenres')}</Text>
            <View style={styles.genreGrid}>
              {MOOD_CATEGORIES.map((cat) => (
                <Tap key={cat.id} onPress={() => submitQuery(cat.query)} style={styles.genreCell}>
                  <Ionicons name={cat.icon as keyof typeof Ionicons.glyphMap} size={18} color={palette.accent}/>
                  <Text style={styles.genreTitle}>{vi ? cat.labelVi : cat.labelEn}</Text>
                </Tap>
              ))}
            </View>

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
          </>
        )}
      </Animated.ScrollView>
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
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: UI.fg(0.06),
  },
  container: {
    flex: 1,
  },
  searchHeader: {
    paddingTop: 10,
    paddingBottom: 8,
  },
  pageTitle: {
    color: UI.text,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '500',
    letterSpacing: -0.5,
    fontFamily: DISPLAY_SERIF,
    paddingHorizontal: 16,
    marginTop: 4,
    marginBottom: 12,
  },
  chartCard:{flexDirection:'row',alignItems:'center',gap:14,marginHorizontal:16,marginBottom:12,
    paddingHorizontal:16,paddingVertical:15,borderRadius:14,backgroundColor:UI.fg(.07)},
  chartTitle:{color:UI.text,fontSize:17,fontWeight:'600'},
  chartSub:{color:UI.text2,fontSize:13,marginTop:4},
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    paddingHorizontal: 14,
    height: 46,
    borderRadius: 16,
    backgroundColor: UI.fg(0.065),
    borderWidth: 1,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    color: UI.text,
    fontSize: 15,
    paddingVertical: 0,
    maxHeight: 42,
  },
  scopeRow: {flexDirection:'row', flexWrap:'wrap', alignItems:'center', gap:8, marginHorizontal:16, marginTop:10},
  scopeChip: {flexDirection:'row', alignItems:'center', minHeight:36, gap:7, borderRadius:16, paddingHorizontal:11, borderWidth:1, borderColor:UI.fg(0.18)},
  scopeHint: {color:UI.text2, fontSize:13},
  segmented:{backgroundColor:UI.fg(.065),padding:3,borderRadius:17,gap:3},
  segment:{flex:1,minHeight:44,justifyContent:'center',borderWidth:0,borderRadius:14,paddingHorizontal:6},
  filterPillText: {
    flexShrink:1,
    fontSize: 12,
    fontWeight: '700',
  },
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
    gap: 8,
    paddingHorizontal: 16,
    marginTop: 10,
    marginBottom: 10,
  },
  localTitle: { flex: 1, marginHorizontal: 0, marginTop: 0, marginBottom: 0 },
  localMore: { fontSize: 13, fontWeight: '800' },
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
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: UI.fg(0.07),
  },
  historyChipText: {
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
    borderRadius: 999,
    borderWidth: 1,
  },
  emptyActionText: { fontSize: 13.5, fontWeight: '700' },
  emptyText: {
    color: UI.text2,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
}));
