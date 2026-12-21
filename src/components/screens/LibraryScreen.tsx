import {BrowseField} from '../ui/BrowseField';
import {folio} from '../../theme/listeningFolio';
import {InlineOfflineStatus} from '../ui/InlineOfflineStatus';
import {recordingHints} from '../../services/library/recordingHints';
import { browseFocus } from '../library/browseFocus';
import {LikedListening} from '../library/LikedListening';
import {useListeningSet} from '../library/ListeningSet';
import {orderLikes} from '../../services/library/likedListening';
import {Sessions} from '../player/SavedSessions';
import {FilterRail} from '../ui/FilterRail';
import {Reveal} from '../ui/Reveal';
// HolySic Library Hub — Playlists, Liked Songs, Offline Downloads, Tags, History & Playlist Importer

import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {PickerSheet} from '../library/PickerSheet';
import { LibraryActions } from '../library/LibraryActions';
import {useBrowseInputViewport} from '../../hooks/useBrowseInputViewport';
import { t } from '../../constants/i18n';
import { DISPLAY_SERIF, resolveFontFamily } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import { newPlaylistTarget } from '../../services/library/playlistSingleAdd';
import { HISTORY_SHOWN } from '../../constants/limits';
import { TrackRow } from '../TrackRow';
import { LocalLibrary } from '../../services/local/localLibrary';
import { DownloadsManager } from '../library/DownloadsManager';
import { ListeningJournal } from '../library/ListeningJournal';
import { focusJournal } from '../library/JournalActions';
import { StartQueuedPlayback } from '../library/ListeningDayReplay';
import { LibraryAll, LibSection } from '../library/LibraryAll';
import { PlaylistShelf } from '../library/PlaylistShelf';
import { TagShelf } from '../library/TagShelf';
import { LibraryNav } from '../../services/ui/libraryNav';
import { T as UI, themedSheet } from '../../theme/ui';
import { useTabScrollToTop } from '../../services/ui/tabBus';
import { Tap } from '../ui/Tap';
import { EmptyState } from '../ui/EmptyState';
import { PopIn } from '../ui/PopIn';
import { ScrollEdgeHairline } from '../ui/ScrollEdgeBar';
import { perfCount } from '../../services/perfProbe';
import { ToastHere } from '../overlay/ToastPill';

import {ArtistShelf} from '../library/ArtistShelf';
import {deviceCollectionIndex,matchDeviceCollections} from '../../services/library/deviceCollectionSearch';
import {LibraryCollectionMatches} from '../library/LibraryCollectionMatches';
import {useDeviceArtists} from '../../hooks/useDeviceIndex';
import {useLocalLibrary} from '../local/LocalLibraryScreen';

const trackFocus = browseFocus('library-track-list');
const overviewFocus = browseFocus('library-scroll');
type LibFilter = 'all' | 'artists' | LibSection;

export const LibraryScreen: React.FC<{
  onCompactKeyboard:(visible:boolean)=>void;
  onReadingChange:(reading:boolean)=>void;
}> = ({onCompactKeyboard,onReadingChange}) => {
  perfCount('render:Library');
  const {
    prefs,
    palette,
    likedTracks,
    playlists,
    downloads,
    history,
    createPlaylist,
    openImport,
    activeTab,
    ambient,
    isOnline,
    showToast,
    setActiveTab,
    updatePrefs,
  } = useHolySic();
  // one queue array for the whole history list (it used to be rebuilt for every row)
  // Every visible history item must exist in this queue. Otherwise a tap past
  // the old 300-song cut could play the right sound but restore row zero.
  const historyTracks = useMemo(() => {
    const seen = new Set<string>();
    return history
      .slice(0, HISTORY_SHOWN)
      .filter(({track})=>{
        const key=track.source+'|'+track.id;
        if(seen.has(key))return false;
        seen.add(key);return true;
      })
      .map((h) => h.track);
  }, [history]);

  const [{tab,dayReplay},setLocation]=useState<{tab:LibFilter;dayReplay:boolean}>({tab:'all',dayReplay:false});
  const setTab=(tab:LibFilter)=>setLocation({tab,dayReplay:false});
  const journalProtected=useRef(false);
  const protectJournal=useCallback((locked:boolean)=>{journalProtected.current=locked;},[]);
  const setDayReplay=(dayReplay:boolean)=>{
    if(!dayReplay)journalProtected.current=false;
    setLocation(previous=>({...previous,dayReplay}));
  };
  const daysButton=useRef<View>(null);
  const [query, setQuery] = useState('');
  const [showSections,setShowSections]=useState(false);
  const sectionButton=useRef<View>(null);
  const closeSections=()=>{
    setShowSections(false);
    if(Platform.OS==='web')requestAnimationFrame(()=>sectionButton.current?.focus());
  };
  useEffect(()=>{if(activeTab!=='library')setShowSections(false)},[activeTab]);
  const {clearance,input,width,fontScale,compact,short,availableHeight,focused,onFocus,onBlur}=useBrowseInputViewport(activeTab==='library',onCompactKeyboard);
  const searching = query.trim().length > 0;
  const reading=activeTab==='library'&&(focused||searching);
  useLayoutEffect(()=>{onReadingChange(reading);},[reading,onReadingChange]);
  const inDownloads = tab === 'offline';
  const [downloadEntry,setDownloadEntry]=useState(0);
  const [choosingDownloads,setChoosingDownloads]=useState(false);
  // Below 620pt, two-line counters at large text can leave less than
  // one tappable row between the selection bar and MiniPlayer.
  const shortSelection=availableHeight < 620 && inDownloads && choosingDownloads;
  // The dock and one actual song need to coexist. Reclaim the repeated
  // title on short phones; in landscape let Search and shelves share a line.
  const keyboardStrip=compact && availableHeight<=240;
  const shortHeader=short || shortSelection || width<520 || availableHeight < 650;
  const landscape=short && width>=480 && !compact && !shortSelection;
  const inlineRail=landscape && !searching && !focused;
  // Long translated labels or large type should not be squeezed into
  // equal-width pills. This is the same library picker, not a second menu.
  const useSectionName=width<310 || fontScale>1.25;

  const local=useLocalLibrary();
  const offerArtists=tab==='artists'||local.files.length>0||Object.keys(downloads).length>0;
  const artists=useDeviceArtists(offerArtists&&(tab==='artists'||(searching&&!inDownloads)));
  const collectionIndex=useMemo(()=>searching&&!inDownloads?deviceCollectionIndex(artists,downloads):[],
    [searching,inDownloads,artists,downloads]);
  const collectionHits=useMemo(()=>matchDeviceCollections(collectionIndex,query),[collectionIndex,query]);
  // A shortcut can arrive while this tab is frozen or before it has
  // ever mounted. Read pending navigation from the active surface only.
  useLayoutEffect(()=>{
    if(activeTab!=='library')return;
    const open=()=>{
      const target=LibraryNav.take();
      if(!target)return;
      if(journalProtected.current){
        if(target!=='journal')showToast(prefs.language==='vi'
          ?'Nhật ký đang chỉnh sửa. Giữ nháp hoặc đóng bản sửa trước khi đổi mục.'
          :'Your journal is still open. Keep or close the edit before switching sections.');
        return;
      }
      setQuery('');
      // Explicit shortcuts open a fresh browse view. Never unhide old
      // bulk picks merely by clearing their filter from a frozen tab.
      if(target==='offline')setDownloadEntry(n=>n+1);
      setLocation({tab:target==='journal'?'history':target,dayReplay:target==='journal'});
    };
    open();
    return LibraryNav.subscribe(open);
  },[activeTab,prefs.language,showToast]);
  // A playback queue is not a render window. Keep exact occurrences for History
  // and the complete liked list for playback even when only a few cells mount.
  const historyRows = useMemo(() => tab === 'history' && !dayReplay && !searching
    ? history.slice(0, HISTORY_SHOWN).map(event => event.track) : [],
    [tab, dayReplay, searching, history]);
  const likedRows=useMemo(()=>orderLikes(likedTracks,history,prefs.likedOrder),[likedTracks,history,prefs.likedOrder]);
  const listening=useListeningSet(likedRows);
  const tracks = tab === 'liked' ? likedRows : historyRows;
  const hints=useMemo(()=>recordingHints(tracks),[tracks]);
  const showTracks = !searching && tracks.length > 0;
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [plName, setPlName] = useState('');
  const [plDesc, setPlDesc] = useState('');
  const [plCreator, setPlCreator] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const submitting = useRef(false);
  const draftTarget = useRef<ReturnType<typeof newPlaylistTarget> | null>(null);
  const nameField = useRef<TextInput>(null);
  const descField = useRef<TextInput>(null);
  const creatorField = useRef<TextInput>(null);
  const closeNew = () => {
    if (!submitting.current) setShowCreateModal(false);
  };
  const saveNew = async () => {
    if (submitting.current || !plName.trim()) return;
    submitting.current = true;
    setCreating(true);
    try {
      const creator = (plCreator ?? prefs.playlistCreator ?? '').trim();
      if (draftTarget.current?.name !== plName.trim()) draftTarget.current = newPlaylistTarget(plName);
      if (!await createPlaylist(plName, plDesc, creator, draftTarget.current)) return;
      // Only a verified write changes the default byline or clears a draft.
      if (creator !== (prefs.playlistCreator || '')) updatePrefs({ playlistCreator: creator });
      draftTarget.current = null;
      setPlName('');
      setPlDesc('');
      setPlCreator(null);
      setShowCreateModal(false);
    } finally {
      submitting.current = false;
      setCreating(false);
    }
  };

  const vi = prefs.language === 'vi';
  const searchLabel = inDownloads ? (vi ? 'Tìm trong Đã tải' : 'Search downloads')
    : (vi ? 'Tìm trong thư viện' : 'Search your library');
  const fontFamily = resolveFontFamily(prefs.fontStyle);

  const scrollRef = useTabScrollToTop('library');
  // TrackRow has single-line title and artist. Learn its row height rather
  // than assuming a fixed font scale, and include the optional replay header.
  // This also gives large jumps a real end before any other cells mount.
  const [trackHeight, setTrackHeight] = useState(70);
  const [replayHeight, setReplayHeight] = useState(0);
  const bottomInset = clearance ?? (compact ? Math.max(82, Math.ceil(86+24*(fontScale-1)))
    : Math.max(175, trackHeight + 105, Math.ceil(175 + 28 * (fontScale - 1))));
  const scrollY = useRef(new Animated.Value(0)).current;
  const onScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true }
  ), [scrollY]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    scrollY.setValue(0);
  }, [tab, query, dayReplay, scrollRef, scrollY]);
  const replayLabel=vi?'Theo ngày · Nhật ký và nghe lại':'By day · Journal and replay';
  const historyHeader = tab === 'history' && !dayReplay && !searching ?
    <View onLayout={e => setReplayHeight(e.nativeEvent.layout.height)}>
      <View style={landscape&&styles.replayRow}>
        <Tap ref={daysButton} testID="library-day-replay" accessibilityRole="button" accessibilityLabel={replayLabel}
          style={[styles.replay,landscape&&styles.shortReplay]} onPress={() => setDayReplay(true)}>
          <Ionicons name="calendar-outline" size={21} color={palette.accent} />
          <Text style={styles.replayText}>{landscape?(vi?'Nhật ký theo ngày':'Daily journal'):replayLabel}</Text>
          <Ionicons name="chevron-forward" size={17} color={UI.text2} />
        </Tap>
        <View style={landscape&&{flex:1,minWidth:0}}><Sessions place="library"/></View>
      </View>
      <StartQueuedPlayback />
  </View> : null;
  const listHeader=tab==='liked'&&!searching&&tracks.length?
    <View onLayout={e=>setReplayHeight(e.nativeEvent.layout.height)}>
      <LikedListening ordered={likedRows} set={listening.playable} returnToTop={()=>scrollRef.current?.scrollTo({y:0,animated:false})}/>
    </View>:historyHeader;
  // Replace the Library list, not the bottom dock. Never stack editors or expose a note in Chat.
  if(tab==='history'&&dayReplay&&!searching)return <ListeningJournal onProtectJump={protectJournal} onClose={()=>{
    setDayReplay(false);
    requestAnimationFrame(()=>focusJournal(daysButton.current));
  }}/>;
  const sections:{id:LibFilter;label:string;caption?:string}[]=[
          {id:'all', label:vi?'Tất cả':'All'},
          {id:'playlists', label:t(prefs.language,'playlists'), caption:vi?'Playlist':undefined},
          {id:'liked', label:t(prefs.language,'likedSongs'), caption:vi?'Đã thích':'Liked'},
          {id:'offline', label:vi?'Đã tải':'Downloads'},
          ...(offerArtists?[{id:'artists' as const,label:vi?'Nghệ sĩ':'Artists'}]:[]),
          {id:'tags', label:vi?'Thẻ':'Tags'},
          {id:'history', label:t(prefs.language,'history'),caption:vi?'Lịch sử':'History'},
  ];
  const icons:Record<LibFilter,keyof typeof Ionicons.glyphMap>={
    all:'albums-outline',playlists:'list',liked:'heart-outline',offline:'arrow-down-circle-outline',
    artists:'people-outline',tags:'pricetag-outline',history:'time-outline'
  };
  const chooseSection=(id:LibFilter)=>{
    Keyboard.dismiss();setQuery('');setTab(id);
    scrollRef.current?.scrollTo?.({y:0,animated:false});
  };
  const section=sections.find(s=>s.id===tab);
  const filters = !compact && !shortSelection && (!searching || inDownloads) &&
    <View style={{flexDirection:'row',alignItems:'center',paddingRight:inlineRail?0:6}}>
      {!useSectionName&&<View style={{flex:1,minWidth:0}}>
        <FilterRail<LibFilter> selected={tab} compact={inlineRail||width<380}
          cellMin={inlineRail||width<360?undefined:(vi?67:87)*Math.max(1,fontScale)} items={sections} onSelect={chooseSection}/>
      </View>}
      <Tap ref={sectionButton} testID="library-sections" accessibilityRole="button"
        accessibilityLabel={vi?'Các mục thư viện':'Library sections'} accessibilityState={{expanded:showSections}}
        accessibilityValue={useSectionName&&section?{text:section.label}:undefined}
        onPress={()=>{Keyboard.dismiss();setShowSections(true)}} style={useSectionName?styles.sectionDoor:styles.iconBtn}>
        <Ionicons name={useSectionName?icons[tab]:'grid-outline'} size={19} color={UI.text2}/>
        {useSectionName&&<>
          <Text testID="library-current-section" style={styles.sectionName}>{section?.caption??section?.label}</Text>
          <Ionicons name="chevron-down" size={16} color={UI.text2}/>
        </>}
      </Tap>
    </View>;
  return (
    <View style={styles.container}>
      {showSections && <PickerSheet visible={activeTab==='library'} testID="library-sections-sheet"
        title={vi?'Thư viện':'Library'} closeLabel={vi?'Đóng':'Close'} wrapItems
        accent={palette.accent} onAccent={palette.onAccent} still={ambient.reduceMotion||ambient.lowPower}
        items={sections.map(s=>({key:s.id,label:s.label,selected:tab===s.id,icon:icons[s.id]}))}
        onClose={closeSections} onPick={key=>{
          const section=sections.find(s=>s.id===key);
          closeSections();
          if(section)chooseSection(section.id);
        }}/>}
      <View testID="library-chrome" style={[styles.header, shortHeader && styles.shortHeader,(landscape&&!searching||keyboardStrip)&&styles.inlineHeader]}>
        {!shortHeader && <Text style={styles.pageTitle} accessibilityRole="header">
          {vi ? 'Thư viện' : 'Library'}
        </Text>}
        {inlineRail && <View style={{flex:1,minWidth:0}}>{filters}</View>}
        {/* Downloads keeps its own search and active selection. Elsewhere the
            field is a library-wide query; the user's last shelf stays parked. */}
        <BrowseField style={inlineRail?styles.searchTrigger:styles.searchBox} trigger={inlineRail}
          accent={palette.accent} focused={focused}>
          <TextInput
            ref={input}
            testID="library-search"
            value={query}
            onChangeText={setQuery}
            onFocus={onFocus} onBlur={onBlur}
            placeholder={inlineRail?'':shortHeader?(inDownloads?(vi?'Tìm bản tải':'Find downloads'):(vi?'Tìm thư viện':'Find in library')):searchLabel}
            placeholderTextColor={UI.text3}
            returnKeyType="search"
            submitBehavior="blurAndSubmit"
            autoCorrect={false}
            clearButtonMode="never"
            style={[styles.searchInput,folio.searchText,{fontFamily},inlineRail&&styles.triggerInput]}
            onKeyPress={e=>{if(Platform.OS==='web'&&short&&e.nativeEvent.key==='Escape')input.current?.blur();}}
            accessibilityLabel={searchLabel}
          />
          {query.length > 0 && (
            <Tap
              feedback="opacity"
              style={styles.iconBtn}
              accessibilityRole="button"
              onPress={() => {setQuery('');input.current?.focus();}}
              accessibilityLabel={vi ? 'Xoá tìm kiếm' : 'Clear search'}
            >
              <Ionicons name="close-circle" size={17} color={UI.text3} />
            </Tap>
          )}
        </BrowseField>
        <View style={[styles.headerRight, (compact || shortSelection) && {display:'none'}]}>
          {!isOnline&&prefs.offlinePill!==false&&
            <InlineOfflineStatus testID="library-network-status" vi={vi} compact={shortHeader}/>}
          <Tap style={styles.iconBtn} accessibilityRole="button"
            accessibilityLabel={vi?'Nhạc trên máy':'Local Files'}
            onPress={()=>{Keyboard.dismiss();LocalLibrary.open();}}>
            <Ionicons name="folder-open-outline" size={20} color={UI.text2}/>
          </Tap>
          <LibraryActions vi={vi} active={activeTab==='library'}
            onNew={()=>setShowCreateModal(true)} onImport={()=>openImport('link')} />
        </View>

      </View>

      {!landscape && filters}
      {/* scroll-edge hairline under the pinned header */}
      <View style={{ zIndex: 2 }}>
        <ScrollEdgeHairline scrollY={scrollY} />
      </View>
      {!searching && tab === 'playlists' && playlists.length > 0 ? (
        <Reveal key="playlists" style={{flex:1}}>
          <PlaylistShelf bottomInset={clearance} downloads={downloads} scrollRef={scrollRef} onScroll={onScroll} />
        </Reveal>
      ) : inDownloads ? (
        <Reveal key="offline" style={{flex:1}}>
          <DownloadsManager key={downloadEntry} query={query} scrollRef={scrollRef} onScroll={onScroll}
            onChoosingChange={setChoosingDownloads} bottomInset={bottomInset}/>
        </Reveal>
      ) : showTracks ? (
        <Reveal key={tab} style={{flex:1}}>
          <Animated.FlatList
            testID="library-track-list" {...trackFocus}
            ref={list => { scrollRef.current = (list?.getScrollResponder() ?? null) as ScrollView | null; }}
            style={{flex:1}}
            data={tracks}
            ListHeaderComponent={listHeader}
            keyExtractor={(item, i) => tab === 'history' ? history[i].id : item.id}
            getItemLayout={hints.size?undefined:(_, index) => ({
              length:trackHeight, index, offset:index * trackHeight + (listHeader ? replayHeight : 0),
            })}
            renderItem={({item, index}) => (
              <View onLayout={index === 0 ? e => { if (e.nativeEvent.layout.height) setTrackHeight(e.nativeEvent.layout.height); } : undefined}>
                <TrackRow roomyActions track={item} edition={hints.get(item.id)} compact={shortHeader} {...(tab==='history'?{queueContext:historyTracks}:listening.row(item))} />
              </View>
            )}
            keyboardDismissMode={Platform.OS==='web'?'none':'on-drag'}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{paddingBottom:bottomInset}}
            initialNumToRender={12}
            maxToRenderPerBatch={8}
            windowSize={5}
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={onScroll}
          />
        </Reveal>
      ) : (
      <Animated.ScrollView
        testID="library-scroll" {...overviewFocus}
        ref={scrollRef as any}
        style={{ flex: 1 }}
        keyboardDismissMode={Platform.OS==='web'?'none':'on-drag'}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{paddingBottom:bottomInset}}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
      >
        <Reveal key={searching?'search':tab}>
        {searching&&collectionHits.length>0&&<LibraryCollectionMatches
          key={query} compact={compact} hits={collectionHits}/>}
        {!searching&&tab==='artists'&&(artists.length
          ?<ArtistShelf artists={artists}/>
          :<EmptyState icon="albums-outline" accent={palette.accent}
            title={vi?'Chưa có nghệ sĩ trên máy':'No artists on this device'}
            message={vi?'Bản tải về hoặc tệp nhạc có tên nghệ sĩ sẽ xuất hiện ở đây.':'Downloaded songs or files with artist credits appear here.'}
            actionLabel={vi?'Xem bản tải về':'View downloads'} actionIcon="download-outline" onAction={()=>setTab('offline')}/>)}
        {(searching || tab === 'all') && (
          <LibraryAll keyboardStrip={keyboardStrip}
            historyQueue={historyTracks} likedOrder={likedRows} likedQueue={listening}
            query={query} hasCollectionMatches={collectionHits.length>0}
            first={tab==='artists'?'offline':tab}
            onSection={(s) => {
              Keyboard.dismiss();
              setQuery('');
              setTab(s);
              scrollRef.current?.scrollTo?.({ y: 0, animated: false });
            }}
          />
        )}
        {!searching && tab === 'playlists' && playlists.length === 0 && (
          <EmptyState
            icon="albums-outline"
            accent={palette.accent}
            title={vi ? 'Chưa có danh sách phát' : 'No playlists yet'}
            message={
              vi
                ? 'Tạo playlist mới hoặc nhập từ Spotify, YouTube, Apple Music, Deezer, SoundCloud.'
                : 'Make a new playlist or import one from Spotify, YouTube, Apple Music, Deezer or SoundCloud.'
            }
            actionLabel={vi ? 'Tạo playlist' : 'New playlist'}
            actionIcon="add"
            onAction={() => setShowCreateModal(true)}
          />
        )}
        {!searching && tab === 'liked' && (
          <EmptyState
            icon="heart-outline"
            accent={palette.accent}
            title={vi ? 'Chưa có bài hát đã thích' : 'No liked songs yet'}
            message={
              vi
                ? 'Chạm trái tim trong trình phát để lưu bài hát vào đây.'
                : 'Tap the heart in the player to keep a song here.'
            }
            actionLabel={isOnline?(vi?'Tìm nhạc':'Find music'):(vi?'Xem bản tải về':'View downloads')}
            actionIcon={isOnline?'search':'download-outline'}
            onAction={()=>isOnline?setActiveTab('search'):setTab('offline')}
          />
        )}

        {!searching && tab === 'tags' && <TagShelf />}

        {historyHeader}
        {!searching && tab === 'history' && !dayReplay && (
          <EmptyState
            icon="time-outline"
            accent={palette.accent}
            title={vi ? 'Chưa nghe bài nào' : 'Nothing played yet'}
            message={
              vi
                ? 'Những bài bạn vừa nghe sẽ tự hiện ở đây.'
                : 'Songs you play show up here automatically.'
            }
            actionLabel={vi ? 'Về Trang chủ' : 'Go Home'}
            actionIcon="home-outline"
            onAction={() => setActiveTab('home')}
          />
        )}

        </Reveal>
      </Animated.ScrollView>
      )}

      {/* Create Playlist Modal */}
      <Modal
        visible={showCreateModal}
        transparent
        animationType={ambient.reduceMotion||ambient.lowPower?'none':'fade'}
        onShow={()=>{requestAnimationFrame(()=>nameField.current?.focus());}}
        onRequestClose={closeNew}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} accessible={false} focusable={false}
              onPress={closeNew} disabled={creating}/>
            <PopIn visible={showCreateModal} style={{ width: '100%', maxHeight: '100%', alignItems: 'center' }}>
              <View style={styles.modalBox}>
                <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  <Text accessibilityRole="header" style={styles.modalTitle}>{t(prefs.language, 'createPlaylist')}</Text>
                  <TextInput
                    ref={nameField}
                    value={plName}
                    editable={!creating}
                    accessibilityLabel={vi ? 'Tên danh sách phát' : 'Playlist title'}
                    submitBehavior="submit" onSubmitEditing={() => descField.current?.focus()}
                    onChangeText={setPlName}
                    placeholder={vi ? 'Tên danh sách phát…' : 'Playlist title…'}
                    returnKeyType="next"
                    placeholderTextColor={UI.text3}
                    style={styles.modalInput}
                  />
                  <TextInput
                    ref={descField}
                    value={plDesc}
                    accessible accessibilityLabel={vi ? 'Mô tả' : 'Description'}
                    returnKeyType="next" editable={!creating}
                    submitBehavior="submit" onSubmitEditing={() => creatorField.current?.focus()}
                    onChangeText={setPlDesc}
                    placeholder={vi ? 'Mô tả ngắn (tuỳ chọn)…' : 'Optional description…'}
                    placeholderTextColor={UI.text3}
                    style={styles.modalInput}
                  />
                  <View style={styles.creatorRow}>
                    <Ionicons name="person-circle-outline" size={20} color={UI.text2} />
                    <TextInput
                      ref={creatorField}
                      returnKeyType="done" editable={!creating} onSubmitEditing={saveNew}
                      value={plCreator ?? prefs.playlistCreator ?? ''}
                      onChangeText={setPlCreator}
                      placeholder={vi ? 'Người tạo (tuỳ chọn)…' : 'Creator (optional)…'}
                      placeholderTextColor={UI.text3}
                      autoCapitalize="words"
                      style={[styles.modalInput, styles.creatorInput]}
                      accessibilityLabel={vi ? 'Tên người tạo playlist' : 'Playlist creator name'}
                    />
                    {(plCreator ?? prefs.playlistCreator) ? (
                      <Tap
                        feedback="opacity"
                        hitSlop={8}
                        disabled={creating} onPress={() => setPlCreator('')}
                        accessibilityLabel={vi ? 'Xoá tên người tạo' : 'Clear creator'}
                      >
                        <Ionicons name="close-circle" size={18} color={UI.text3} />
                      </Tap>
                    ) : null}
                  </View>
                </ScrollView>
                <View style={styles.modalActions}>
                  <Tap accessibilityRole="button" disabled={creating} onPress={closeNew} style={styles.cancelModalBtn}>
                    <Text style={{ color: UI.text, fontWeight: '600' }}>
                      {vi ? 'Huỷ' : 'Cancel'}
                    </Text>
                  </Tap>
                  <Tap
                    accessibilityRole="button"
                    aria-busy={creating} aria-disabled={creating || !plName.trim()}
                    accessibilityState={{ busy: creating, disabled: creating || !plName.trim() }}
                    onPress={saveNew}
                    disabled={creating || !plName.trim()}
                    style={[
                      styles.confirmModalBtn,
                      { backgroundColor: palette.accent, opacity: plName.trim() ? 1 : 0.45 },
                    ]}
                  >
                    <Text style={{ color: palette.onAccent, fontWeight: '800' }}>
                      {vi ? 'Tạo ngay' : 'Create'}
                    </Text>
                  </Tap>
                </View>
              </View>
            </PopIn>
          </View>
        </KeyboardAvoidingView>
        <ToastHere visible={showCreateModal} />
      </Modal>
    </View>
  );
};

const styles = themedSheet(() => ({
  container: {
    flex: 1,
  },
  header: {
    flexDirection:'row',flexWrap:'wrap',alignItems:'center',
    paddingHorizontal:16,paddingTop:9,paddingBottom:6,columnGap:8,rowGap:6,
  },
  shortHeader:{flexWrap:'nowrap',paddingTop:7},
  sectionDoor:{minHeight:44,maxWidth:'100%',marginHorizontal:16,gap:8,flexDirection:'row',
    alignItems:'center',paddingVertical:5},
  sectionName:{flexShrink:1,color:UI.text,fontSize:15,fontWeight:'700'},
  pageTitle: {
    flexBasis:'100%',minWidth:0,
    color:UI.text,fontSize:32,lineHeight:38,
    fontWeight:'500',letterSpacing:-.4,fontFamily:DISPLAY_SERIF,
  },
  headerRight: {flexDirection:'row',flexShrink:0,alignItems:'center',gap:4},
  iconBtn:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  searchBox:{flex:1,minWidth:0},
  inlineHeader:{paddingHorizontal:8,columnGap:0,paddingTop:0,paddingBottom:2},
  searchTrigger:{flex:0,flexBasis:44,minWidth:44},
  triggerInput:{height:44,paddingLeft:0,color:'transparent'},
  searchInput:{
    flex:1,minWidth:0,color:UI.text,fontSize:16,
    ...(Platform.OS==='web'?{outlineWidth:0}:{}),
  },
  replay:{flexDirection:'row',alignItems:'center',gap:12,marginHorizontal:16,marginVertical:8,
    paddingHorizontal:15,paddingVertical:14,borderRadius:16,backgroundColor:UI.fg(.07)},
  replayRow:{flexDirection:'row',alignItems:'center',paddingHorizontal:16,paddingVertical:2},
  shortReplay:{flex:1,minHeight:46,marginHorizontal:0,marginVertical:0,paddingVertical:5,paddingHorizontal:10,gap:8,borderRadius:12},
  replayText:{flex:1,fontSize:15,fontWeight:'600',color:UI.text},
  creatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  creatorInput: {
    flex: 1, minWidth: 0,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: UI.shade(0, 0, 0, 0.68),
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  modalBox: {
    width: '100%',
    maxWidth: 420, maxHeight: '100%',
    backgroundColor: UI.surface('#16161F'),
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: UI.fg(0.14),
  },
  modalTitle: {
    color: UI.text,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 8,
  },
  modalSub: {
    color: UI.text2,
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 12,
  },
  modalInput: {
    backgroundColor: UI.fg(0.07),
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: UI.text,
    fontSize: 14,
    marginBottom: 10,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  cancelModalBtn: {
    minHeight: 44, justifyContent: 'center', alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: UI.fg(0.08),
  },
  confirmModalBtn: {
    minHeight: 44, flex: 1, justifyContent: 'center', alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRadius: 12,
  },
}));
