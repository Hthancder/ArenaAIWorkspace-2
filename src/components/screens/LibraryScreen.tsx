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
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { t } from '../../constants/i18n';
import { DISPLAY_SERIF, resolveFontFamily } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import { HISTORY_SHOWN } from '../../constants/limits';
import { TrackRow } from '../TrackRow';
import { LocalLibrary } from '../../services/local/localLibrary';
import { DownloadsManager } from '../library/DownloadsManager';
import { ListeningDayReplay,StartQueuedPlayback } from '../library/ListeningDayReplay';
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
import { useProgressive } from '../../hooks/useProgressive';
import { ToastHere } from '../overlay/ToastPill';

type LibFilter = 'all' | LibSection;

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
  // tapping a row plays on through the history: each song once, the newest few hundred
  const historyTracks = useMemo(() => {
    const seen = new Set<string>();
    return history
      .filter((h) => !seen.has(h.track.id) && !!seen.add(h.track.id))
      .slice(0, 300)
      .map((h) => h.track);
  }, [history]);

  const [tab, setTab] = useState<LibFilter>(() => LibraryNav.take() || 'all');
  const [dayReplay,setDayReplay]=useState(false);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const searching = query.trim().length > 0;
  useEffect(()=>{if(tab!=='history'||searching)setDayReplay(false);},[tab,searching]);
  // Settings › Storage › "Mở trong Thư viện" switches the section while the screen is mounted
  useEffect(
    () =>
      LibraryNav.subscribe(() => {
        const t = LibraryNav.take();
        if (t) {
          setQuery('');
          setTab(t);
        }
      }),
    []
  );
  const likedShown = useProgressive(likedTracks.length, 30, 40, tab);
  const historyShown = useProgressive(Math.min(history.length, HISTORY_SHOWN), 30, 40, tab);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [plName, setPlName] = useState('');
  const [plDesc, setPlDesc] = useState('');
  const [plCreator, setPlCreator] = useState<string | null>(null);

  const vi = prefs.language === 'vi';
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const {width, fontScale} = useWindowDimensions();
  const narrow = width < 360 || fontScale > 1.25;

  const scrollRef = useTabScrollToTop('library');
  const scrollY = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    scrollRef.current?.scrollTo({y: 0, animated: false});
  }, [query, scrollRef]);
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

      {/* Search the whole library */}
      <View style={[styles.searchBox, focused && {borderColor: palette.accent}]}>
        <Ionicons name="search" size={19} color={UI.text2} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          placeholder={vi ? 'Tìm trong thư viện' : 'Search your library'}
          placeholderTextColor={UI.text3}
          returnKeyType="search"
          autoCorrect={false}
          clearButtonMode="never"
          style={styles.searchInput}
          accessibilityLabel={vi ? 'Tìm trong thư viện' : 'Search your library'}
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

      {!searching && <FilterRail<LibFilter> selected={tab}
        items={[
          {id:'all', label:vi?'Tất cả':'All'},
          {id:'playlists', label:t(prefs.language,'playlists')},
          {id:'liked', label:t(prefs.language,'likedSongs')},
          {id:'offline', label:vi?'Đã tải':'Downloads'},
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
      <Animated.ScrollView
        ref={scrollRef as any}
        style={{ flex: 1 }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
      >
        <Reveal key={searching?'search':tab}>
        {(searching || tab === 'all') && (
          <LibraryAll
            query={query}
            first={tab}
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
        {!searching && tab === 'playlists' && playlists.length > 0 && (
          <PlaylistShelf downloads={downloads} />
        )}

        {!searching && tab === 'liked' && (
          <>
            {likedTracks.length === 0 ? (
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
            ) : (
              likedTracks
                .slice(0, likedShown)
                .map((song) => <TrackRow key={song.id} track={song} queueContext={likedTracks} />)
            )}
          </>
        )}

        {!searching && tab === 'offline' && <DownloadsManager />}

        {!searching && tab === 'tags' && <TagShelf />}

        {!searching && tab === 'history' && (
          <>
            {dayReplay ? <Reveal><ListeningDayReplay onClose={()=>setDayReplay(false)}/></Reveal> :
              <Tap testID="library-day-replay" accessibilityRole="button" style={styles.replay}
                onPress={()=>setDayReplay(true)}>
                <Ionicons name="calendar-outline" size={21} color={palette.accent}/>
                <Text style={styles.replayText}>{vi?'Nghe lại theo ngày':'Replay a listening day'}</Text>
                <Ionicons name="chevron-forward" size={17} color={UI.text2}/>
              </Tap>}
            {!dayReplay&&<StartQueuedPlayback/>}
            {!dayReplay&&(history.length === 0 ? (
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
            ) : (
              history
                .slice(0, historyShown)
                .map((ev) => <TrackRow key={ev.id} track={ev.track} queueContext={historyTracks} />)
            ))}
          </>
        )}
        </Reveal>
      </Animated.ScrollView>

      {/* Create Playlist Modal */}
      <Modal
        visible={showCreateModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateModal(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Tap
            feedback="none"
            style={styles.modalBackdrop}
            onPress={() => setShowCreateModal(false)}
          >
            <PopIn visible={showCreateModal} style={{ width: '100%', alignItems: 'center' }}>
              <Tap feedback="none" style={styles.modalBox} onPress={(e) => e.stopPropagation?.()}>
                <Text style={styles.modalTitle}>{t(prefs.language, 'createPlaylist')}</Text>
                <TextInput
                  value={plName}
                  onChangeText={setPlName}
                  placeholder={vi ? 'Tên danh sách phát…' : 'Playlist title…'}
                  autoFocus
                  returnKeyType="next"
                  placeholderTextColor={UI.text3}
                  style={styles.modalInput}
                />
                <TextInput
                  value={plDesc}
                  onChangeText={setPlDesc}
                  placeholder={vi ? 'Mô tả ngắn (tuỳ chọn)…' : 'Optional description…'}
                  placeholderTextColor={UI.text3}
                  style={styles.modalInput}
                />
                <View style={styles.creatorRow}>
                  <Ionicons name="person-circle-outline" size={20} color={UI.text2} />
                  <TextInput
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
                      onPress={() => setPlCreator('')}
                      accessibilityLabel={vi ? 'Xoá tên người tạo' : 'Clear creator'}
                    >
                      <Ionicons name="close-circle" size={18} color={UI.text3} />
                    </Tap>
                  ) : null}
                </View>
                <View style={styles.modalActions}>
                  <Tap onPress={() => setShowCreateModal(false)} style={styles.cancelModalBtn}>
                    <Text style={{ color: UI.text, fontWeight: '600' }}>
                      {vi ? 'Huỷ' : 'Cancel'}
                    </Text>
                  </Tap>
                  <Tap
                    onPress={() => {
                      if (!plName.trim()) return;
                      const creator = (plCreator ?? prefs.playlistCreator ?? '').trim();
                      createPlaylist(plName, plDesc, creator);
                      if (creator !== (prefs.playlistCreator || ''))
                        updatePrefs({ playlistCreator: creator });
                      setPlName('');
                      setPlDesc('');
                      setPlCreator(null);
                      setShowCreateModal(false);
                    }}
                    disabled={!plName.trim()}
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
              </Tap>
            </PopIn>
          </Tap>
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
    flex: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: UI.shade(0, 0, 0, 0.68),
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalBox: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#16161F',
    borderRadius: 24,
    padding: 20,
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
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: UI.fg(0.08),
  },
  confirmModalBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
  },
}));
