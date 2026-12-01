// HolySic Home — "Halo Noir Aura". Opens on you: the date, a serif greeting by name, one line about
// your own listening, then the blocks you chose, in your order (Sửa trang chủ): keep listening,
// four shortcuts + "Thêm", made-for-you arch cards, quick picks, your library, the charts with
// today's number one, featured albums, and discover (radio · indie · genres). Folded blocks keep
// just their title; hidden ones don't load anything.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  LayoutAnimation,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { ArtworkImage } from '../ArtworkImage';
import { ScrollEdgeBar } from '../ui/ScrollEdgeBar';
import { DISPLAY_SERIF, resolveFontFamily } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import { MOOD_CATEGORIES } from '../../data/curatedCatalog';
import { Track } from '../../types/music';
import { CHART_COUNTRIES, CHART_GENRES } from '../../services/discovery/chartsService';
import { TrackRow } from '../TrackRow';
import { HALO_GOLD, HaloGlow } from '../brand/HaloGlow';
import { AmbientSpill, useAmbientColors } from '../ambient/AmbientLight';
import { searchStations } from '../../services/discovery/radioBrowser';
import { AUDIUS_GENRES, fetchAudiusTrending } from '../../services/providers/audiusProvider';
import { LocalLibrary } from '../../services/local/localLibrary';
import { useLocalLibrary } from '../local/LocalLibraryScreen';
import { forgotten, mostPlayed, recentlyAdded } from '../../services/library/smartShelves';
import { T as UI, themedSheet } from '../../theme/ui';
import { useTabScrollToTop } from '../../services/ui/tabBus';
import { Tap } from '../ui/Tap';
import { perfCount } from '../../services/perfProbe';
import {
  DEFAULT_HOME,
  DoorId,
  HOME_BLOCKS,
  HomeBlockId,
  toggleIn,
} from '../../services/home/homeLayout';
import { daypartOf, dateLine, greetingParts, insightLine } from '../../services/home/insight';
import { LibraryNav } from '../../services/ui/libraryNav';
import { ChartMove } from '../../services/discovery/chartMoves';
import { chartKey, chartMovesFor } from '../../services/discovery/chartMovesStore';
import {
  Arch,
  ChartBlock,
  CuratedCard,
  CuratedRow,
  Doors,
  HeadLink,
  homeStyles,
  LibraryCircles,
  MemoryCard,
  QuickPages,
  ResumeHero,
  SectionHead,
  ShelfTab,
  StartHero,
} from '../home/HomeParts';
import { HomeEditorStore } from '../home/homeEditorStore';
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

export const HomeScreen: React.FC = () => {
  perfCount('render:Home');
  const {
    prefs,
    updatePrefs,
    palette,
    artColors,
    quickPicks,
    vnTrending,
    globalTrending,
    featuredAlbums,
    history,
    isLoadingHome,
    refreshHomeFeeds,
    haptic,
    playTrack,
    togglePlay,
    isPlaying,
    durationSec,
    startInstantMix,
    openCollection,
    setIsAudioLabOpen,
    setIsRecapOpen,
    setIsPlayerOpen,
    setActiveTab,
    searchTracks,
    fetchChart,
    openCharts,
    openRadio,
    openImport,
    toggleFavoriteStation,
    currentTrack,
    ambient,
    likedTracks,
    downloads,
    playlists,
    showToast,
  } = useHolySic();

  const ambientColors = useAmbientColors();
  const vi = prefs.language === 'vi';
  const L = prefs.homeLayout || DEFAULT_HOME;
  const shown = (id: HomeBlockId) => !L.hidden.includes(id);
  const isFolded = (id: HomeBlockId) => L.folded.includes(id);
  const fold = (id: HomeBlockId) => {
    haptic('selection');
    updatePrefs({ homeLayout: { ...L, folded: toggleIn(L.folded, id, !isFolded(id)) } });
  };
  const live = (id: HomeBlockId) => shown(id) && !isFolded(id);
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  // ── Kỷ niệm: on this day a year / month / week ago (stable for the day) ──
  const [memHidden, setMemHidden] = useState(() => memoryHiddenDay === localDay());
  const memDay = localDay();
  const memory = useMemo(
    () => (shown('memories') && !memHidden ? memoryFor(history) : null),
    // the day, not every history write: the windows are days back
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [memDay, memHidden, history.length > 0, L.hidden.includes('memories')]
  );
  const hour = useHour();
  const { width: winW } = useWindowDimensions();

  // ── your library, on the device ──
  const localState = useLocalLibrary();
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
    return history.filter((ev) => !seen.has(ev.track.id) && !!seen.add(ev.track.id)).slice(0, 12);
  }, [history]);

  // ── the personal line (one a day; pull to refresh shows another) ──
  const [seed, setSeed] = useState(0);
  const insight = useMemo(
    () => (L.insight ? insightLine(history, vi, { seed }) : ''),
    // re-read when you play something new, not on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [L.insight, history.length, vi, seed, hour]
  );
  const [g1, g2] = greetingParts(vi, hour);
  const name = (prefs.profileName || '').trim();

  // ── charts (only while the block is open) ──
  const country = CHART_COUNTRIES.find((c) => c.code === prefs.chartCountry) || CHART_COUNTRIES[0];
  const globalCode = country.code === 'us' ? 'gb' : 'us';
  const [localChart, setLocalChart] = useState<Track[]>([]);
  const [globalChart, setGlobalChart] = useState<Track[]>([]);
  const chartsLive = live('charts');
  const [chartsPending, setChartsPending] = useState(0);
  useEffect(() => {
    if (!chartsLive) return;
    let cancelled = false;
    const done = () => !cancelled && setChartsPending((n) => Math.max(0, n - 1));
    setChartsPending(2);
    fetchChart(country.code, null)
      .then((l) => !cancelled && setLocalChart(l))
      .catch(() => {})
      .finally(done);
    fetchChart(globalCode, null)
      .then((l) => !cancelled && setGlobalChart(l))
      .catch(() => {})
      .finally(done);
    return () => {
      cancelled = true;
    };
  }, [country.code, globalCode, fetchChart, chartsLive]);
  // up / down arrows (compared on the device with the order seen last time)
  const [moves, setMoves] = useState<{
    local: Map<string, ChartMove> | null;
    global: Map<string, ChartMove> | null;
  }>({ local: null, global: null });
  useEffect(() => {
    let cancelled = false;
    const ids = (l: Track[]) => l.map((t) => t.id);
    Promise.all([
      localChart.length ? chartMovesFor(chartKey(country.code, null), ids(localChart)) : null,
      globalChart.length ? chartMovesFor(chartKey(globalCode, null), ids(globalChart)) : null,
    ])
      .then(([local, global]) => !cancelled && setMoves({ local, global }))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [localChart, globalChart, country.code, globalCode]);
  const chartLocal = localChart.length > 0 ? localChart : vnTrending;
  const chartGlobal = globalChart.length > 0 ? globalChart : globalTrending;

  // ── discover: radio · indie · genres (each loads when first shown) ──
  const [discoverTab, setDiscoverTab] = useState<'radio' | 'indie' | 'genres'>('radio');
  const discoverLive = live('discover');
  const [stations, setStations] = useState<Track[]>([]);
  const [stationsTry, setStationsTry] = useState(0);
  const [stationsLoading, setStationsLoading] = useState(false);
  useEffect(() => {
    if (!discoverLive || discoverTab !== 'radio') return;
    let cancelled = false;
    setStationsLoading(true);
    searchStations({ countrycode: country.code, limit: 14 })
      .then((l) => !cancelled && setStations(l))
      .catch(() => {})
      .finally(() => !cancelled && setStationsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [country.code, discoverLive, discoverTab, stationsTry]);
  const radioShelf = [
    ...(prefs.favoriteStations || []),
    ...stations.filter((x) => !(prefs.favoriteStations || []).some((f) => f.id === x.id)),
  ].slice(0, 16);
  const [audiusGenre, setAudiusGenre] = useState('');
  const [audius, setAudius] = useState<Track[]>([]);
  const [audiusLoading, setAudiusLoading] = useState(false);
  useEffect(() => {
    if (!discoverLive || discoverTab !== 'indie') return;
    let cancelled = false;
    setAudiusLoading(true);
    fetchAudiusTrending(audiusGenre, 'week', 20)
      .then((l) => !cancelled && setAudius(l))
      .catch(() => {})
      .finally(() => !cancelled && setAudiusLoading(false));
    return () => {
      cancelled = true;
    };
  }, [audiusGenre, discoverLive, discoverTab]);

  // ── mood chips → a strip of songs right under them (hidden until you pick one) ──
  const [mood, setMood] = useState<string | null>(null);
  const [moodTracks, setMoodTracks] = useState<Track[]>([]);
  const [loadingMood, setLoadingMood] = useState(false);
  const moodReq = useRef(0);
  const pickMood = async (id: string | null) => {
    haptic('selection');
    LayoutAnimation.configureNext(LayoutAnimation.create(200, 'easeInEaseOut', 'opacity'));
    if (!id || id === mood) {
      setMood(null);
      return;
    }
    const m = MOOD_CATEGORIES.find((x) => x.id === id)!;
    setMood(id);
    setMoodTracks([]);
    setLoadingMood(true);
    const req = ++moodReq.current;
    try {
      const res = await searchTracks(m.query, 'all');
      if (req === moodReq.current) setMoodTracks(res.tracks);
    } finally {
      if (req === moodReq.current) setLoadingMood(false);
    }
  };
  const moodCat = MOOD_CATEGORIES.find((x) => x.id === mood);

  const scrollRef = useTabScrollToTop('home');
  const scrollY = useRef(new Animated.Value(0)).current;
  const pageW = Math.min(380, Math.max(250, winW - 44));

  const [pulling, setPulling] = useState(false);
  const pullRefresh = () => {
    if (pulling) return;
    haptic('light');
    setPulling(true);
    setSeed((s) => s + 1);
    refreshHomeFeeds()
      .catch(() => {})
      .finally(() => setPulling(false));
  };

  // ── glow at the top: the cover's colour, your accent, or none ──
  const glow =
    L.hero === 'calm'
      ? null
      : L.hero === 'aura' && currentTrack && artColors
        ? artColors.primary
        : palette.accent;

  const openDoor = (id: DoorId) => {
    haptic('light');
    switch (id) {
      case 'liked':
        return openCollection({ kind: 'liked' });
      case 'downloads':
        return openCollection({ kind: 'offline' });
      case 'mixit':
        return startInstantMix();
      case 'radio':
        return openRadio();
      case 'local':
        return LocalLibrary.open();
      case 'charts':
        return openCharts();
      case 'recap':
        return setIsRecapOpen(true);
      case 'lab':
        return setIsAudioLabOpen(true);
      case 'history':
      case 'playlists':
        LibraryNav.open(id);
        return setActiveTab('library');
      case 'list':
        return openImport('list');
      case 'search':
        return setActiveTab('search');
    }
  };

  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  const mix = useMemo(
    () =>
      dailyMix(
        [
          ...shelfTop.map((x) => x.track),
          ...likedTracks.slice(0, 60),
          ...recentUnique.map((e) => e.track),
          ...quickPicks,
        ],
        day
      ),
    [shelfTop, likedTracks, recentUnique, quickPicks, day]
  );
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
  const curated: CuratedCard[] = [
    ...(mix.length >= 4
      ? [
          {
            id: 'daily',
            kicker: 'MIX 01',
            title: vi ? 'Mix hằng ngày' : 'Daily mix',
            sub: vi ? `${mix.length} bài · đổi mỗi sáng` : `${mix.length} songs · new each morning`,
            colors: [palette.accent + 'AA', '#120C16'] as [string, string],
            mosaic: mix.filter((t) => !!t.artworkUrl).map((t) => t.artworkUrl!),
            onPress: () => {
              haptic('light');
              playTrack(mix[0], mix);
            },
          },
        ]
      : []),
    {
      id: 'mixit',
      kicker: 'MIX IT',
      title: vi ? 'DJ tự động' : 'Auto DJ',
      sub: vi ? 'Nối bài liền mạch theo gu' : 'Seamless, to your taste',
      colors: ['#3B2A12', '#120C08'],
      icon: 'sparkles',
      onPress: () => startInstantMix(),
    },
    {
      id: 'hour',
      kicker: partName.toUpperCase(),
      title: vi ? hourMood.labelVi : hourMood.labelEn,
      sub: vi ? 'Hợp với giờ này' : 'Right for the hour',
      colors: hourMood.colors,
      icon: hourMood.icon,
      onPress: () => startInstantMix(hourMood.query),
    },
    {
      id: 'recap',
      kicker: 'ID CARD',
      title: vi ? 'Thẻ nghe nhạc' : 'Your ID card',
      sub: vi ? 'Thống kê của riêng bạn' : 'Your own stats',
      colors: ['#0F3B2E', '#08120E'],
      icon: 'id-card',
      onPress: () => setIsRecapOpen(true),
    },
  ];

  const libTabs: ShelfTab[] = [
    {
      id: 'recent',
      label: vi ? 'Gần đây' : 'Recent',
      items: recentUnique.map((e) => ({ track: e.track, note: ago(e.playedAt, vi) })),
    },
    { id: 'new', label: vi ? 'Mới thêm' : 'New', items: shelfNew },
    { id: 'top', label: vi ? 'Nghe nhiều' : 'Most played', items: shelfTop },
    { id: 'old', label: vi ? 'Lâu chưa nghe' : 'Forgotten', items: shelfOld },
  ].filter((t) => t.items.length >= (t.id === 'recent' ? 1 : 2));

  const head = (
    id: HomeBlockId,
    title: [string, string],
    sub?: string,
    right?: React.ReactNode
  ) => (
    <SectionHead
      title={title}
      sub={sub}
      folded={isFolded(id)}
      onToggle={() => fold(id)}
      right={right}
      accent={palette.accent}
      vi={vi}
    />
  );

  const block = (id: HomeBlockId): React.ReactNode => {
    switch (id) {
      case 'resume': {
        const last = recentUnique[0];
        const tr = currentTrack || last?.track;
        if (!tr)
          return (
            <StartHero
              title={vi ? 'Bắt đầu bằng một bản mix' : 'Start with a mix'}
              sub={
                vi
                  ? 'Càng nghe, trang này càng hiểu bạn'
                  : 'The more you play, the more Home knows you'
              }
              cta="Mix It"
              accent={HALO_GOLD}
              onPress={() => startInstantMix()}
            />
          );
        const isLive = !!currentTrack;
        return (
          <ResumeHero
            track={tr}
            vi={vi}
            label={
              isLive
                ? isPlaying
                  ? vi
                    ? 'ĐANG PHÁT'
                    : 'NOW PLAYING'
                  : vi
                    ? 'TIẾP TỤC NGHE'
                    : 'KEEP LISTENING'
                : vi
                  ? `NGHE GẦN NHẤT · ${ago(last!.playedAt, vi).toUpperCase()}`
                  : `LAST PLAYED · ${ago(last!.playedAt, vi).toUpperCase()}`
            }
            sub={tr.artist}
            live={isLive}
            playing={isLive && isPlaying}
            dur={durationSec || tr.durationSec || 0}
            frac={
              !isLive && last && last.track.durationSec
                ? Math.min(1, last.listenedSec / last.track.durationSec)
                : 0
            }
            accent={palette.accent}
            fontFamily={fontFamily}
            onPlay={() => {
              haptic('light');
              if (isLive) togglePlay();
              else
                playTrack(
                  tr,
                  recentUnique.map((e) => e.track)
                );
            }}
            onOpen={() => {
              if (isLive) setIsPlayerOpen(true);
              else
                playTrack(
                  tr,
                  recentUnique.map((e) => e.track)
                );
            }}
          />
        );
      }
      case 'doors':
        return (
          <Doors
            doors={L.doors}
            badges={{
              liked: count(likedTracks.length),
              downloads: count(Object.keys(downloads).length),
              playlists: count(playlists.length),
            }}
            onDoor={openDoor}
            onEdit={HomeEditorStore.open}
            accent={palette.accent}
            vi={vi}
          />
        );
      case 'curated':
        return (
          <>
            {head(
              id,
              vi ? ['Tuyển chọn', 'cho bạn'] : ['Made', 'for you'],
              vi ? 'Làm mới mỗi sáng' : 'Fresh every morning'
            )}
            {!isFolded(id) && <CuratedRow cards={curated} fontFamily={fontFamily} />}
          </>
        );
      case 'quick':
        return (
          <>
            {head(
              id,
              vi ? ['Chọn', 'nhanh'] : ['Quick', 'picks'],
              vi ? 'Theo gu nghe gần đây' : 'From what you play lately',
              isLoadingHome ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : (
                <HeadLink
                  label={vi ? 'Làm mới' : 'Refresh'}
                  onPress={pullRefresh}
                  color={palette.accent}
                />
              )
            )}
            {!isFolded(id) &&
              (quickPicks.length ? (
                <QuickPages tracks={quickPicks} pageW={pageW} />
              ) : (
                <Text style={styles.empty}>
                  {vi ? 'Đang tìm gợi ý cho bạn…' : 'Finding picks for you…'}
                </Text>
              ))}
          </>
        );
      case 'memories': {
        if (!memory) return null;
        const d = new Date(memory.at);
        const date = vi
          ? `${['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][d.getDay()]}, ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`
          : d.toDateString();
        return (
          <MemoryCard
            kicker={memoryKicker(memory, vi)}
            title={
              memory.kind === 'year'
                ? vi
                  ? ['Một năm', 'trước']
                  : ['One year', 'ago']
                : vi
                  ? ['Bạn đã', 'nghe']
                  : ['You were', 'playing']
            }
            line={memoryLine(memory, vi)}
            date={date}
            tracks={memory.tracks}
            accent={palette.accent}
            vi={vi}
            onPlay={() => {
              haptic('light');
              playTrack(memory.tracks[0], memory.tracks);
            }}
            onShuffle={() => {
              haptic('light');
              const s = [...memory.tracks].sort(() => Math.random() - 0.5);
              playTrack(s[0], s);
            }}
            onDismiss={() => {
              haptic('selection');
              memoryHiddenDay = localDay();
              appDurable.write(MEMORY_HIDDEN_KEY, memoryHiddenDay).catch(() => undefined);
              setMemHidden(true);
              showToast(
                vi
                  ? 'Đã ẩn kỷ niệm hôm nay · tắt hẳn trong Sửa trang chủ'
                  : 'Hidden for today · turn off in Edit Home'
              );
            }}
          />
        );
      }
      case 'library':
        if (!libTabs.length) return null;
        return (
          <>
            {head(
              id,
              vi ? ['Thư viện', 'của bạn'] : ['Your', 'library'],
              undefined,
              <HeadLink
                label={vi ? 'Mở' : 'Open'}
                onPress={() => setActiveTab('library')}
                color={palette.accent}
              />
            )}
            {!isFolded(id) && (
              <LibraryCircles
                tabs={libTabs}
                accent={palette.accent}
                onAccent={palette.onAccent}
                fontFamily={fontFamily}
                onPlay={(tab, i) =>
                  playTrack(
                    tab.items[i].track,
                    tab.items.map((x) => x.track)
                  )
                }
              />
            )}
          </>
        );
      case 'charts':
        return (
          <>
            {head(
              id,
              vi ? ['Bảng', 'xếp hạng'] : ['The', 'charts'],
              `${vi ? country.vi : country.en} · Apple Music`,
              <HeadLink
                label={vi ? 'Tất cả' : 'See all'}
                onPress={() => openCharts()}
                color={palette.accent}
              />
            )}
            {!isFolded(id) && (
              <ChartBlock
                segs={[
                  {
                    id: 'local',
                    label: vi ? country.vi : country.en,
                    list: chartLocal,
                    moves: localChart.length ? moves.local : null,
                  },
                  {
                    id: 'global',
                    label: vi ? 'Toàn cầu' : 'Global',
                    list: chartGlobal,
                    moves: globalChart.length ? moves.global : null,
                  },
                ]}
                accent={palette.accent}
                onAccent={palette.onAccent}
                fontFamily={fontFamily}
                playingId={currentTrack?.id}
                onPlay={(t, list) => playTrack(t, list)}
                onAll={(seg) => openCharts(null, seg === 'global' ? 'global' : undefined)}
                loading={chartsPending > 0 || isLoadingHome}
                vi={vi}
              />
            )}
          </>
        );
      case 'albums':
        if (!featuredAlbums.length) return null;
        return (
          <>
            {head(id, vi ? ['Album', 'nổi bật'] : ['Featured', 'albums'])}
            {!isFolded(id) && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={homeStyles.hRow}
              >
                {featuredAlbums.map((alb) => (
                  <Tap
                    key={alb.id}
                    onPress={() => openCollection({ kind: 'album', id: alb.id, summary: alb })}
                    style={homeStyles.squareCard}
                    accessibilityLabel={`${alb.title}, ${alb.artist}`}
                  >
                    <Arch uri={alb.artworkUrl} seed={alb.title} w={132} h={150} />
                    <Text numberOfLines={1} style={[homeStyles.squareTitle, styles.serif]}>
                      {alb.title}
                    </Text>
                    <Text numberOfLines={1} style={[homeStyles.squareSub, { fontFamily }]}>
                      {alb.artist}
                    </Text>
                  </Tap>
                ))}
              </ScrollView>
            )}
          </>
        );
      case 'discover':
        return (
          <>
            {head(
              id,
              vi ? ['Khám', 'phá'] : ['Dis', 'cover'],
              vi ? 'Radio · indie · dòng nhạc' : 'Radio · indie · genres',
              discoverTab === 'radio' ? (
                <HeadLink
                  label={vi ? 'Tất cả đài' : 'All stations'}
                  onPress={openRadio}
                  color={palette.accent}
                />
              ) : undefined
            )}
            {!isFolded(id) && (
              <>
                <View style={[homeStyles.seg, styles.discSeg]}>
                  {(
                    [
                      ['radio', 'Radio'],
                      ['indie', 'Indie'],
                      ['genres', vi ? 'Thể loại' : 'Genres'],
                    ] as const
                  ).map(([k, label]) => {
                    const on = discoverTab === k;
                    return (
                      <Tap
                        key={k}
                        onPress={() => setDiscoverTab(k)}
                        style={[homeStyles.segBtn, on && { backgroundColor: UI.fg(0.14) }]}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[homeStyles.segText, on && { color: UI.text }]}>{label}</Text>
                      </Tap>
                    );
                  })}
                </View>
                {discoverTab === 'radio' &&
                  (radioShelf.length ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={homeStyles.hRow}
                    >
                      {radioShelf.map((st) => {
                        const on = currentTrack?.id === st.id;
                        return (
                          <Tap
                            key={st.id}
                            onPress={() => playTrack(st, radioShelf)}
                            onLongPress={() => toggleFavoriteStation(st)}
                            style={styles.radioCard}
                            accessibilityLabel={`${st.title}, radio`}
                          >
                            <View>
                              <ArtworkImage
                                source={{ uri: st.artworkUrl }}
                                fallbackSeed={st.title}
                                style={[styles.radioArt, on && { borderColor: palette.accent }]}
                              />
                              <View style={styles.liveTag}>
                                <View style={styles.liveDot} />
                                <Text style={styles.liveTagText}>LIVE</Text>
                              </View>
                            </View>
                            <Text
                              numberOfLines={1}
                              style={[homeStyles.squareTitle, on && { color: palette.accent }]}
                            >
                              {st.title}
                            </Text>
                            <Text numberOfLines={1} style={homeStyles.squareSub}>
                              {st.genre || st.artist}
                            </Text>
                          </Tap>
                        );
                      })}
                    </ScrollView>
                  ) : stationsLoading ? (
                    <ActivityIndicator style={{ marginVertical: 20 }} color={palette.accent} />
                  ) : (
                    <Tap onPress={() => setStationsTry((n) => n + 1)} style={styles.seeAll}>
                      <Text style={styles.emptyInline}>
                        {vi ? 'Chưa tải được danh sách đài' : 'Couldn’t load stations'}
                      </Text>
                      <Text style={[styles.linkText, { color: palette.accent, marginTop: 4 }]}>
                        {vi ? 'Thử lại' : 'Try again'}
                      </Text>
                    </Tap>
                  ))}
                {discoverTab === 'indie' && (
                  <>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={[homeStyles.hRow, { gap: 7, paddingBottom: 10 }]}
                    >
                      {AUDIUS_GENRES.map((g) => {
                        const on = audiusGenre === g.id;
                        return (
                          <Tap
                            key={g.id || 'all'}
                            onPress={() => setAudiusGenre(g.id)}
                            style={[
                              styles.chip,
                              on && {
                                backgroundColor: palette.accent,
                                borderColor: palette.accent,
                              },
                            ]}
                          >
                            <Text style={[styles.chipText, on && { color: palette.onAccent }]}>
                              {vi ? g.vi : g.en}
                            </Text>
                          </Tap>
                        );
                      })}
                    </ScrollView>
                    <View style={homeStyles.listCard}>
                      {audiusLoading && audius.length === 0 ? (
                        <ActivityIndicator style={{ marginVertical: 18 }} color={palette.accent} />
                      ) : audius.length === 0 ? (
                        <Text
                          style={[styles.emptyInline, { textAlign: 'center', paddingVertical: 16 }]}
                        >
                          {vi
                            ? 'Chưa tải được nhạc indie — kéo xuống để thử lại'
                            : 'Couldn’t load indie tracks'}
                        </Text>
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
                        <Tap onPress={() => playTrack(audius[0], audius)} style={styles.seeAll}>
                          <Text style={[styles.linkText, { color: palette.accent }]}>
                            {vi ? 'Phát cả 20 bài · Audius' : 'Play all 20 · Audius'}
                          </Text>
                        </Tap>
                      )}
                    </View>
                  </>
                )}
                {discoverTab === 'genres' && (
                  <View style={styles.genreGrid}>
                    {CHART_GENRES.filter((g) => g.id !== null)
                      .slice(0, 12)
                      .map((g) => (
                        <Tap
                          key={String(g.id)}
                          onPress={() => openCharts(g.id)}
                          style={[
                            styles.genreTile,
                            { backgroundColor: g.tint + '22', borderColor: g.tint + '44' },
                          ]}
                        >
                          <Ionicons name={g.icon as any} size={17} color={g.tint} />
                          <Text
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.8}
                            style={[styles.genreText, { fontFamily }]}
                          >
                            {vi ? g.vi : g.en}
                          </Text>
                        </Tap>
                      ))}
                  </View>
                )}
              </>
            )}
          </>
        );
    }
  };

  const allHidden = L.order.every((id) => !shown(id));

  return (
    <View style={{ flex: 1 }}>
      <Animated.ScrollView
        ref={scrollRef as any}
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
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
        {currentTrack &&
          L.hero === 'aura' &&
          ambient.spill &&
          !prefs.pureBlack &&
          (prefs.appBackdrop === 'plain' || prefs.appBackdrop === 'color') && (
            <AmbientSpill
              variant="wash"
              colors={ambientColors}
              level={ambient.level * 0.85}
              style={styles.homeWash}
            />
          )}
        {glow && <HaloGlow color={glow} height={360} intensity={currentTrack ? 0.75 : 1} />}

        {/* ── masthead: date · greeting · your line ── */}
        <View style={styles.mast}>
          <View style={styles.mastTop}>
            <Text numberOfLines={1} style={styles.date}>
              {dateLine(vi)}
            </Text>
            <Tap
              onPress={HomeEditorStore.open}
              style={styles.iconBtn}
              hitSlop={6}
              accessibilityLabel={vi ? 'Sửa trang chủ' : 'Edit Home'}
            >
              <Ionicons name="ellipsis-horizontal" size={18} color={UI.text} />
            </Tap>
            <Tap
              onPress={() => setIsRecapOpen(true)}
              onLongPress={HomeEditorStore.open}
              style={styles.avatar}
              hitSlop={6}
              accessibilityLabel={vi ? 'Thẻ nghe nhạc của bạn' : 'Your listening card'}
            >
              {name ? (
                <Text style={styles.avatarText}>{name[0].toUpperCase()}</Text>
              ) : (
                <Ionicons name="person" size={15} color={UI.gold} />
              )}
            </Tap>
          </View>
          <Text style={[styles.greet, winW < 360 && styles.greetNarrow]} accessibilityRole="header">
            {g1} <Text style={[styles.greetItalic, { color: palette.accent }]}>{g2}</Text>
            {name ? `, ${name}` : ''}
          </Text>
          {insight ? (
            <Text numberOfLines={2} style={[styles.insight, { fontFamily }]}>
              {insight}
            </Text>
          ) : null}
          <Tap
            onPress={() => setActiveTab('search')}
            style={styles.search}
            accessibilityRole="search"
            accessibilityLabel={vi ? 'Tìm kiếm' : 'Search'}
          >
            <Ionicons name="search" size={17} color={UI.text3} />
            <Text numberOfLines={1} style={[styles.searchText, { fontFamily }]}>
              {vi ? 'Bài hát, nghệ sĩ, album…' : 'Songs, artists, albums…'}
            </Text>
          </Tap>
        </View>

        {L.moods && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.moodRow}
          >
            {[{ id: null as string | null, vi: 'Dành cho bạn', en: 'For you' }]
              .concat(MOOD_CATEGORIES.map((m) => ({ id: m.id, vi: m.labelVi, en: m.labelEn })))
              .map((m) => {
                const on = mood === m.id;
                return (
                  <Tap
                    key={m.id || 'you'}
                    onPress={() => pickMood(m.id)}
                    style={[
                      styles.chip,
                      on && { backgroundColor: UI.fg(0.92), borderColor: UI.fg(0.92) },
                    ]}
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.chipText, on && { color: UI.inv }]}>
                      {vi ? m.vi : m.en}
                    </Text>
                  </Tap>
                );
              })}
          </ScrollView>
        )}
        {L.moods && moodCat && (
          <View style={styles.moodStrip}>
            <View style={styles.moodHead}>
              <Text numberOfLines={1} style={styles.moodTitle}>
                {vi ? moodCat.labelVi : moodCat.labelEn}
              </Text>
              {moodTracks.length > 0 && (
                <HeadLink
                  label={vi ? 'Phát tất cả' : 'Play all'}
                  onPress={() => playTrack(moodTracks[0], moodTracks)}
                  color={palette.accent}
                />
              )}
              <Tap
                onPress={() => pickMood(null)}
                hitSlop={8}
                style={styles.iconBtnSm}
                accessibilityLabel={vi ? 'Đóng' : 'Close'}
              >
                <Ionicons name="close" size={15} color={UI.text2} />
              </Tap>
            </View>
            {loadingMood ? (
              <ActivityIndicator style={{ marginVertical: 18 }} color={palette.accent} />
            ) : moodTracks.length ? (
              <QuickPages tracks={moodTracks} pageW={pageW} />
            ) : (
              <Text style={styles.empty}>{vi ? 'Chưa tìm được bài nào' : 'Nothing found'}</Text>
            )}
          </View>
        )}

        {L.order.filter(shown).map((id) => (
          <React.Fragment key={id}>{block(id)}</React.Fragment>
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
          <Ionicons name="color-wand-outline" size={15} color={UI.text3} />
          <Text style={styles.editFootText}>
            {vi ? 'Sửa trang chủ' : 'Edit Home'}
            <Text style={{ color: UI.text3, fontWeight: '500' }}>
              {'  ·  '}
              {L.order.filter(shown).length}/{HOME_BLOCKS.length} {vi ? 'mục' : 'blocks'}
            </Text>
          </Text>
        </Tap>
      </Animated.ScrollView>
      <ScrollEdgeBar
        scrollY={scrollY}
        title="HolySic"
        from={40}
        to={80}
        fontFamily={DISPLAY_SERIF}
      />
    </View>
  );
};

const styles = themedSheet(() => ({
  content: { paddingBottom: 170 },
  homeWash: { position: 'absolute', top: -40, left: -40, right: -40, height: 420 },
  serif: { fontFamily: DISPLAY_SERIF, fontWeight: '600' },
  mast: { paddingHorizontal: 20, paddingTop: 8 },
  mastTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  date: {
    flex: 1,
    color: UI.gold,
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 1.6,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.08),
  },
  iconBtnSm: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.08),
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: UI.gold + 'AA',
    backgroundColor: UI.fg(0.06),
  },
  avatarText: { color: UI.gold, fontSize: 15, fontWeight: '700', fontFamily: DISPLAY_SERIF },
  greet: {
    color: UI.text,
    fontSize: 34,
    lineHeight: 41,
    fontWeight: Platform.OS === 'ios' ? '500' : '600',
    letterSpacing: -0.6,
    fontFamily: DISPLAY_SERIF,
    marginTop: 10,
  },
  greetNarrow: { fontSize: 29, lineHeight: 35 },
  greetItalic: { fontStyle: 'italic' },
  insight: { color: UI.text2, fontSize: 14.5, lineHeight: 20, marginTop: 6 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 44,
    marginTop: 16,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: UI.fg(0.07),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  searchText: { color: UI.text3, fontSize: 15, flex: 1 },
  moodRow: { paddingHorizontal: 20, gap: 7, paddingTop: 14 },
  chip: {
    height: 32,
    paddingHorizontal: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: UI.fg(0.12),
    backgroundColor: UI.fg(0.04),
    justifyContent: 'center',
  },
  chipText: { color: UI.fg(0.88), fontSize: 13, fontWeight: '700' },
  moodStrip: {
    marginTop: 12,
    marginHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 6,
    borderRadius: 20,
    backgroundColor: UI.fg(0.04),
    borderWidth: 1,
    borderColor: UI.fg(0.07),
  },
  moodHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    marginBottom: 4,
  },
  moodTitle: {
    flex: 1,
    color: UI.text,
    fontSize: 18,
    fontStyle: 'italic',
    fontFamily: DISPLAY_SERIF,
  },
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
    gap: 7,
    marginTop: 34,
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    backgroundColor: UI.fg(0.05),
  },
  editFootText: { color: UI.text2, fontSize: 13, fontWeight: '700' },
  discSeg: { marginHorizontal: 20, marginBottom: 12 },
  radioCard: { width: 112 },
  radioArt: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: UI.surface('#1B1B24'),
    borderWidth: 2,
    borderColor: UI.fg(0.08),
  },
  liveTag: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: UI.shade(0, 0, 0, 0.6),
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#EF4444' },
  liveTagText: { color: UI.text, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 },
  seeAll: { alignItems: 'center', paddingVertical: 12 },
  emptyInline: { color: UI.text3, fontSize: 13.5 },
  linkText: { fontSize: 13, fontWeight: '700' },
  genreGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  genreTile: {
    width: '31%',
    flexGrow: 1,
    alignItems: 'flex-start',
    gap: 9,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  genreText: { color: UI.text, fontWeight: '700', fontSize: 13, flexShrink: 1 },
}));
