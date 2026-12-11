// HolySic Library Hub — Playlists, Liked Songs, Offline Downloads, Tags, History & Playlist Importer

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { t } from '../../constants/i18n';
import { DISPLAY_SERIF, HOLYSIC_COLORS, resolveFontFamily } from '../../constants/theme';
import { HaloGlow } from '../brand/HaloGlow';
import { useHolySic } from '../../context/HolySicContext';
import { HISTORY_SHOWN } from '../../constants/limits';
import { TrackRow } from '../TrackRow';
import { LocalLibrary } from '../../services/local/localLibrary';
import { DownloadsManager } from '../library/DownloadsManager';
import { ListeningDayReplay,StartQueuedPlayback } from '../library/ListeningDayReplay';
import { LibraryAll, LibSection } from '../library/LibraryAll';
import { PlaylistShelf } from '../library/PlaylistShelf';
import { TagShelf } from '../library/TagShelf';
import { useLocalLibrary } from '../local/LocalLibraryScreen';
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
    openCollection,
    setIsRecapOpen,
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
  const local = useLocalLibrary();
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const offlineList = Object.values(downloads);
  // 4" phones: header pills go icon-only so the title never wraps
  const narrow = useWindowDimensions().width < 360;

  const scrollRef = useTabScrollToTop('library');
  const scrollY = useRef(new Animated.Value(0)).current;
  return (
    <View style={styles.container}>
      <HaloGlow color={palette.accent} height={220} intensity={0.6} />
      {/* Header: what you've gathered, then the serif title */}
      <Text numberOfLines={1} style={styles.kicker}>
        {vi
          ? `${likedTracks.length} BÀI THÍCH · ${playlists.length} PLAYLIST · ${offlineList.length} ĐÃ TẢI`
          : `${likedTracks.length} LIKED · ${playlists.length} PLAYLISTS · ${offlineList.length} OFFLINE`}
      </Text>
      <View style={styles.header}>
        <Text numberOfLines={1} style={styles.pageTitle} accessibilityRole="header">
          {vi ? 'Thư ' : 'Your '}
          <Text style={{ fontStyle: 'italic', color: palette.accent }}>
            {vi ? 'viện' : 'library'}
          </Text>
        </Text>
        <View style={styles.headerRight}>
          <Tap
            onPress={() => LocalLibrary.open()}
            style={styles.iconBtn}
            accessibilityLabel={vi ? 'Nhạc trên máy' : 'Local Files'}
          >
            <Ionicons name="folder-open-outline" size={17} color={UI.text} />
          </Tap>
          <Tap
            onPress={() => openImport('link')}
            style={styles.iconBtn}
            accessibilityLabel={vi ? 'Nhập playlist' : 'Import playlist'}
          >
            <Ionicons name="cloud-upload-outline" size={17} color={UI.text} />
          </Tap>
          <Tap
            onPress={() => setShowCreateModal(true)}
            style={[styles.actionPill, { backgroundColor: palette.accent }]}
            accessibilityLabel={vi ? 'Tạo playlist mới' : 'New playlist'}
          >
            <Ionicons name="add" size={18} color={palette.onAccent} />
            {!narrow && (
              <Text style={[styles.actionPillText, { color: palette.onAccent }]}>
                {vi ? 'Tạo mới' : 'New'}
              </Text>
            )}
          </Tap>
        </View>
      </View>

      {/* Search the whole library */}
      <View style={styles.searchBox}>
        <Ionicons name="search" size={16} color={UI.text3} />
        <TextInput
          value={query}
          onChangeText={setQuery}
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
            hitSlop={10}
            onPress={() => setQuery('')}
            accessibilityLabel={vi ? 'Xoá tìm kiếm' : 'Clear search'}
          >
            <Ionicons name="close-circle" size={17} color={UI.text3} />
          </Tap>
        )}
      </View>

      {/* Top Shelf Cards */}
      {!searching && (
        <View style={[styles.shelfRow, narrow && styles.shelfRowNarrow]}>
          <Tap
            onPress={() => LocalLibrary.open()}
            style={[
              styles.shelfCard,
              narrow && styles.shelfCardNarrow,
              { backgroundColor: 'rgba(244, 114, 182, 0.14)' },
            ]}
            accessibilityLabel={vi ? 'Mở Nhạc trên máy' : 'Open Local Files'}
          >
            <Ionicons name="phone-portrait" size={22} color="#F472B6" />
            <Text style={[styles.shelfCount, narrow && styles.shelfCountNarrow]}>
              {local.ready ? local.files.length : '–'}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={styles.shelfLabel}
            >
              {vi ? 'Trên máy' : 'Local'}
            </Text>
          </Tap>

          <Tap
            onPress={() => openCollection({ kind: 'liked' })}
            style={[
              styles.shelfCard,
              narrow && styles.shelfCardNarrow,
              { backgroundColor: 'rgba(255, 77, 121, 0.14)' },
            ]}
          >
            <Ionicons name="heart" size={22} color={HOLYSIC_COLORS.roseLike} />
            <Text style={[styles.shelfCount, narrow && styles.shelfCountNarrow]}>
              {likedTracks.length}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={styles.shelfLabel}
            >
              {vi ? 'Đã thích' : 'Liked'}
            </Text>
          </Tap>

          <Tap
            onPress={() => setTab('offline')}
            style={[
              styles.shelfCard,
              narrow && styles.shelfCardNarrow,
              { backgroundColor: 'rgba(52, 211, 153, 0.14)' },
            ]}
          >
            <Ionicons name="arrow-down-circle" size={22} color={HOLYSIC_COLORS.flacEmerald} />
            <Text style={[styles.shelfCount, narrow && styles.shelfCountNarrow]}>
              {offlineList.length}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={styles.shelfLabel}
            >
              {vi ? 'Đã tải' : 'Downloads'}
            </Text>
          </Tap>

          <Tap
            onPress={() => setIsRecapOpen(true)}
            style={[
              styles.shelfCard,
              narrow && styles.shelfCardNarrow,
              { backgroundColor: palette.container },
            ]}
          >
            <Ionicons name="sparkles" size={22} color={palette.accent} />
            <Text style={[styles.shelfCount, narrow && styles.shelfCountNarrow]}>
              {history.length}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={styles.shelfLabel}
            >
              Recap
            </Text>
          </Tap>
        </View>
      )}

      {/* Filter Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={styles.tabsRow}
      >
        {(
          [
            { id: 'all', label: vi ? 'Tất cả' : 'All' },
            { id: 'playlists', label: t(prefs.language, 'playlists') },
            { id: 'liked', label: t(prefs.language, 'likedSongs') },
            { id: 'offline', label: vi ? 'Đã tải' : 'Downloads' },
            { id: 'tags', label: vi ? 'Thẻ' : 'Tags' },
            { id: 'history', label: t(prefs.language, 'history') },
          ] as { id: LibFilter; label: string }[]
        ).map((item) => {
          const active = tab === item.id;
          return (
            <Tap
              key={item.id}
              accessibilityRole="button"
              accessibilityState={{selected: active && !searching}}
              onPress={() => {
                setQuery('');
                setTab(item.id);
              }}
              style={[
                styles.tabChip,
                active &&
                  !searching && {
                    backgroundColor: palette.accent,
                    borderColor: palette.accent,
                  },
              ]}
            >
              <Text
                style={[
                  styles.tabChipText,
                  { color: active && !searching ? palette.onAccent : UI.fg(0.88) },
                ]}
              >
                {item.label}
              </Text>
            </Tap>
          );
        })}
      </ScrollView>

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
        {(searching || tab === 'all') && (
          <LibraryAll
            query={query}
            first={tab}
            onSection={(s) => {
              setQuery('');
              setTab(s);
              scrollRef.current?.scrollTo?.({ y: 0, animated: false });
            }}
            onCreate={() => setShowCreateModal(true)}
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
            {dayReplay?<ListeningDayReplay onClose={()=>setDayReplay(false)}/>:<Tap testID="library-day-replay" accessibilityRole="button" style={styles.tabChip} onPress={()=>setDayReplay(true)}>
              <Text style={styles.tabChipText}>{vi?'Nghe lại theo ngày':'Replay a listening day'}</Text>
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
    paddingHorizontal: 18,
    paddingTop: 2,
    paddingBottom: 12,
  },
  kicker: {
    color: UI.gold,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.3,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  pageTitle: {
    flexShrink: 1,
    marginRight: 10,
    color: UI.text,
    fontSize: 31,
    lineHeight: 37,
    fontWeight: '500',
    letterSpacing: -0.4,
    fontFamily: DISPLAY_SERIF,
    marginTop: 2,
  },
  headerRight: {
    flexDirection: 'row',
    gap: 8,
    flexShrink: 0,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 99,
    backgroundColor: UI.fg(0.09),
  },
  // round icon-only header buttons (UIKit bar button style) leave the large title room
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.09),
  },
  actionPillText: {
    color: UI.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  shelfRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  shelfCard: {
    flex: 1,
    borderRadius: 18,
    paddingVertical: 13,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  // 4" phones: 2×2 grid of horizontal tiles ("♥ 12 Đã thích") instead of four cramped columns
  shelfRowNarrow: { flexWrap: 'wrap' },
  shelfCardNarrow: {
    flexBasis: '46%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  shelfCountNarrow: { marginTop: 0, fontSize: 17 },
  shelfLabelNarrow: { marginTop: 0, flexShrink: 1 },
  shelfCount: {
    color: UI.text,
    fontSize: 21,
    fontWeight: '800',
    marginTop: 6,
  },
  shelfLabel: {
    color: UI.text2,
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 2,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 12,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 12,
    backgroundColor: UI.fg(0.07),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  searchInput: { flex: 1, color: UI.text, fontSize: 15, paddingVertical: 0 },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  tabChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: UI.fg(0.06),
    borderWidth: 1,
    borderColor: UI.fg(0.09),
  },
  tabChipText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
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
