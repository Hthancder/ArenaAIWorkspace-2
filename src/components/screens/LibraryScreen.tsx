import {LikedListening} from '../library/LikedListening';
import {useListeningSet} from '../library/ListeningSet';
import {orderLikes} from '../../services/library/likedListening';
import {Sessions} from '../player/SavedSessions';
import {FilterRail} from '../ui/FilterRail';
import {Reveal} from '../ui/Reveal';
// HolySic Library Hub — Playlists, Liked Songs, Offline Downloads, Tags, History & Playlist Importer

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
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

type LibFilter = 'all' | 'artists' | LibSection;

export const LibraryScreen: React.FC = () => {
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
      .filter((h) => !seen.has(h.track.id) && !!seen.add(h.track.id))
      .map((h) => h.track);
  }, [history]);

  const [initialSection]=useState(()=>LibraryNav.take());
  const [tab, setTab] = useState<LibFilter>(initialSection==='journal'?'history':initialSection||'all');
  const [dayReplay,setDayReplay]=useState(initialSection==='journal');
  const daysButton=useRef<View>(null);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const searching = query.trim().length > 0;
  const inDownloads = tab === 'offline';
  const local=useLocalLibrary();
  const offerArtists=tab==='artists'||local.files.length>0||Object.keys(downloads).length>0;
  const artists=useDeviceArtists(offerArtists&&(tab==='artists'||(searching&&!inDownloads)));
  const collectionIndex=useMemo(()=>searching&&!inDownloads?deviceCollectionIndex(artists,downloads):[],
    [searching,inDownloads,artists,downloads]);
  const collectionHits=useMemo(()=>matchDeviceCollections(collectionIndex,query),[collectionIndex,query]);
  useEffect(()=>{if(tab!=='history'||searching)setDayReplay(false);},[tab,searching]);
  // Settings › Storage › "Mở trong Thư viện" switches the section while the screen is mounted
  useEffect(
    () =>
      LibraryNav.subscribe(() => {
        const t = LibraryNav.take();
        if (t) {
          setQuery('');
          setTab(t==='journal'?'history':t);
          setDayReplay(t==='journal');
        }
      }),
    []
  );
  // A playback queue is not a render window. Keep exact occurrences for History
  // and the complete liked list for playback even when only a few cells mount.
  const historyRows = useMemo(() => tab === 'history' && !dayReplay && !searching
    ? history.slice(0, HISTORY_SHOWN).map(event => event.track) : [],
    [tab, dayReplay, searching, history]);
  const likedRows=useMemo(()=>orderLikes(likedTracks,history,prefs.likedOrder),[likedTracks,history,prefs.likedOrder]);
  const listening=useListeningSet(likedRows);
  const tracks = tab === 'liked' ? likedRows : historyRows;
  const showTracks = !searching && tracks.length > 0;
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [plName, setPlName] = useState('');
  const [plDesc, setPlDesc] = useState('');
  const [plCreator, setPlCreator] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const submitting = useRef(false);
  const draftTarget = useRef<ReturnType<typeof newPlaylistTarget> | null>(null);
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
  const {width, fontScale} = useWindowDimensions();
  const narrow = width < 360 || fontScale > 1.25;

  const scrollRef = useTabScrollToTop('library');
  // TrackRow has single-line title and artist. Learn its row height rather
  // than assuming a fixed font scale, and include the optional replay header.
  // This also gives large jumps a real end before any other cells mount.
  const [trackHeight, setTrackHeight] = useState(70);
  const [replayHeight, setReplayHeight] = useState(0);
  const bottomInset = Math.max(175, trackHeight + 105, Math.ceil(175 + 28 * (fontScale - 1)));
  const scrollY = useRef(new Animated.Value(0)).current;
  const onScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true }
  ), [scrollY]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    scrollY.setValue(0);
  }, [tab, query, dayReplay, scrollRef, scrollY]);
  const historyHeader = tab === 'history' && !dayReplay && !searching ?
    <View onLayout={e => setReplayHeight(e.nativeEvent.layout.height)}>
    <Tap ref={daysButton} testID="library-day-replay" accessibilityRole="button" style={styles.replay}
      onPress={() => setDayReplay(true)}>
      <Ionicons name="calendar-outline" size={21} color={palette.accent} />
      <Text style={styles.replayText}>{vi ? 'Theo ngày · Nhật ký và nghe lại' : 'By day · Journal and replay'}</Text>
      <Ionicons name="chevron-forward" size={17} color={UI.text2} />
    </Tap>
    <Sessions place="library"/>
    <StartQueuedPlayback />
  </View> : null;
  const listHeader=tab==='liked'&&!searching&&tracks.length?
    <View onLayout={e=>setReplayHeight(e.nativeEvent.layout.height)}>
      <LikedListening ordered={likedRows} set={listening.playable}/>
    </View>:historyHeader;
  // Replace the Library list, not the bottom dock. Never stack editors or expose a note in Chat.
  if(tab==='history'&&dayReplay&&!searching)return <ListeningJournal onClose={()=>{
    setDayReplay(false);
    requestAnimationFrame(()=>focusJournal(daysButton.current));
  }}/>;
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.pageTitle} accessibilityRole="header">
          {vi ? 'Thư viện' : 'Library'}
        </Text>
        <View style={styles.headerRight}>
          <Tap
            onPress={() => LocalLibrary.open()}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Nhạc trên máy' : 'Local Files'}
          >
            <Ionicons name="folder-open-outline" size={20} color={UI.text2} />
          </Tap>
          <Tap
            onPress={() => openImport('link')}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Nhập playlist' : 'Import playlist'}
          >
            <Ionicons name="cloud-upload-outline" size={20} color={UI.text2} />
          </Tap>
          <Tap
            onPress={() => setShowCreateModal(true)}
            accessibilityRole="button"
            style={styles.newAction}
            accessibilityLabel={vi ? 'Tạo playlist mới' : 'New playlist'}
          >
            <Ionicons name="add" size={23} color={palette.accent} />
            {!narrow && (
              <Text style={[styles.newLabel, { color: palette.accent }]}>
                {vi ? 'Tạo mới' : 'New'}
              </Text>
            )}
          </Tap>
        </View>
      </View>

      {/* Downloads keeps its own filters and active selection; other tabs use library search. */}
      <View style={[styles.searchBox, focused && {borderColor: palette.accent}]}>
        <Ionicons name="search" size={19} color={UI.text2} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          placeholder={searchLabel}
          placeholderTextColor={UI.text3}
          returnKeyType="search"
          autoCorrect={false}
          clearButtonMode="never"
          style={styles.searchInput}
          accessibilityLabel={searchLabel}
        />
        {searching && (
          <Tap
            feedback="opacity"
            style={styles.iconBtn}
            accessibilityRole="button"
            onPress={() => setQuery('')}
            accessibilityLabel={vi ? 'Xoá tìm kiếm' : 'Clear search'}
          >
            <Ionicons name="close-circle" size={17} color={UI.text3} />
          </Tap>
        )}
      </View>

      {(!searching || inDownloads) && <FilterRail<LibFilter> selected={tab}
        items={[
          {id:'all', label:vi?'Tất cả':'All'},
          {id:'playlists', label:t(prefs.language,'playlists')},
          {id:'liked', label:t(prefs.language,'likedSongs')},
          {id:'offline', label:vi?'Đã tải':'Downloads'},
          ...(offerArtists?[{id:'artists' as const,label:vi?'Nghệ sĩ':'Artists'}]:[]),
          {id:'tags', label:vi?'Thẻ':'Tags'},
          {id:'history', label:t(prefs.language,'history')},
        ]}
        onSelect={id=>{
          setQuery('');
          setTab(id);
          scrollRef.current?.scrollTo?.({y:0,animated:false});
        }}/>}
      {/* scroll-edge hairline under the pinned header */}
      <View style={{ zIndex: 2 }}>
        <ScrollEdgeHairline scrollY={scrollY} />
      </View>
      {!searching && tab === 'playlists' && playlists.length > 0 ? (
        <Reveal key="playlists" style={{flex:1}}>
          <PlaylistShelf downloads={downloads} scrollRef={scrollRef} onScroll={onScroll} />
        </Reveal>
      ) : inDownloads ? (
        <Reveal key="offline" style={{flex:1}}>
          <DownloadsManager query={query} scrollRef={scrollRef} onScroll={onScroll} bottomInset={bottomInset} />
        </Reveal>
      ) : showTracks ? (
        <Reveal key={tab} style={{flex:1}}>
          <Animated.FlatList
            testID="library-track-list"
            ref={list => { scrollRef.current = (list?.getScrollResponder() ?? null) as ScrollView | null; }}
            style={{flex:1}}
            data={tracks}
            ListHeaderComponent={listHeader}
            keyExtractor={(item, i) => tab === 'history' ? history[i].id : item.id}
            getItemLayout={(_, index) => ({
              length:trackHeight, index, offset:index * trackHeight + (listHeader ? replayHeight : 0),
            })}
            renderItem={({item, index}) => (
              <View onLayout={index === 0 ? e => { if (e.nativeEvent.layout.height) setTrackHeight(e.nativeEvent.layout.height); } : undefined}>
                <TrackRow track={item} {...(tab==='history'?{queueContext:historyTracks}:listening.row(item))} />
              </View>
            )}
            keyboardDismissMode="interactive"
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
        ref={scrollRef as any}
        style={{ flex: 1 }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
      >
        <Reveal key={searching?'search':tab}>
        {searching&&collectionHits.length>0&&<LibraryCollectionMatches
          key={query} hits={collectionHits}/>}
        {!searching&&tab==='artists'&&(artists.length
          ?<ArtistShelf artists={artists}/>
          :<EmptyState icon="albums-outline" accent={palette.accent}
            title={vi?'Chưa có nghệ sĩ trên máy':'No artists on this device'}
            message={vi?'Bản tải về hoặc tệp nhạc có tên nghệ sĩ sẽ xuất hiện ở đây.':'Downloaded songs or files with artist credits appear here.'}
            actionLabel={vi?'Xem bản tải về':'View downloads'} actionIcon="download-outline" onAction={()=>setTab('offline')}/>)}
        {(searching || tab === 'all') && (
          <LibraryAll
            historyQueue={historyTracks} likedOrder={likedRows} likedQueue={listening}
            query={query} hasCollectionMatches={collectionHits.length>0}
            first={tab==='artists'?'offline':tab}
            onSection={(s) => {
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
            actionLabel={vi ? 'Tìm nhạc' : 'Find music'}
            actionIcon="search"
            onAction={() => setActiveTab('search')}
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
        animationType="fade"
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
                    value={plName}
                    editable={!creating}
                    accessibilityLabel={vi ? 'Tên danh sách phát' : 'Playlist title'}
                    submitBehavior="submit" onSubmitEditing={() => descField.current?.focus()}
                    onChangeText={setPlName}
                    placeholder={vi ? 'Tên danh sách phát…' : 'Playlist title…'}
                    autoFocus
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    paddingLeft: 16,
    paddingRight: 10,
    paddingTop: 12,
    paddingBottom: 12,
  },
  pageTitle: {
    flexShrink: 1,
    marginRight: 10,
    color: UI.text,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '500',
    letterSpacing: -0.4,
    fontFamily: DISPLAY_SERIF,
    marginTop: 2,
  },
  headerRight: {
    flexDirection: 'row',
    marginLeft: 'auto',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    maxWidth: '100%',
  },
  newAction: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    minHeight: 44, minWidth: 44, paddingHorizontal: 6, maxWidth: '100%',
  },
  iconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newLabel: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 6,
    paddingLeft: 14,
    paddingRight: 2,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: UI.fg(0.07),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  searchInput: {
    flex: 1, minWidth: 0, color: UI.text, fontSize: 16, paddingVertical: 4,
    ...(Platform.OS === 'web' ? {outlineWidth: 0} : {}),
  },
  replay:{flexDirection:'row',alignItems:'center',gap:12,marginHorizontal:16,marginVertical:8,
    paddingHorizontal:15,paddingVertical:14,borderRadius:16,backgroundColor:UI.fg(.07)},
  replayText:{flex:1,fontSize:15,fontWeight:'600',color:UI.text},
  scrollContent: {
    paddingBottom: 175,
  },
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
