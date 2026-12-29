// Charts — two pages in one sheet, in the Halo Noir look.
//   • Hub: your country + recent ones, the two headline charts (your country / global) as arch
//     cards, every genre as an index (with its number one), other countries.
//   • One chart: the cover's glow, "Top 50 · Việt Nam", play / shuffle / save / queue / download /
//     share, sticky genre tabs, a podium for the top three, then 4–50 with up / down / new
//     (compared on the device with the order you saw last time).
// Apple's public iTunes RSS feed (no key, works for Vietnam); songs play through the full-length
// source modules.

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Modal,
  Platform,
  ScrollView,
  Share,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DISPLAY_SERIF, resolveFontFamily } from '../../constants/theme';
import { ChartsTarget, useHolySic } from '../../context/HolySicContext';
import {
  CHART_COUNTRIES,
  CHART_GENRES,
  ChartCountry,
} from '../../services/discovery/chartsService';
import { ChartMove } from '../../services/discovery/chartMoves';
import { chartKey, chartMovesFor } from '../../services/discovery/chartMovesStore';
import { chartSourceOf, sameChart } from '../../services/discovery/chartPlaylist';
import { Track } from '../../types/music';
import { TrackRow } from '../TrackRow';
import { SheetSlot, useModalLayer } from '../overlay/ModalLayers';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { HALO_GOLD } from '../brand/HaloGlow';
import { ArtworkImage } from '../ArtworkImage';
import { Arch } from '../home/HomeParts';
import { useDownloadRequest } from '../download/DownloadOptionsSheet';
import { ANY_ORIENTATION } from '../../services/ui/orientations';

interface Props {
  visible: boolean;
  onClose: () => void;
  target: ChartsTarget | null;
}

const GLOBAL = 'global';
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

/** load several charts a few at a time (the hub's genre index) */
function useCharts(keys: { cc: string; genre: number | null }[], on: boolean) {
  const { fetchChart } = useHolySic();
  const [data, setData] = useState<Record<string, Track[]>>({});
  const sig = keys.map((k) => chartKey(k.cc, k.genre)).join(',');
  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    const queue = [...keys];
    const worker = async () => {
      while (queue.length && !cancelled) {
        const k = queue.shift()!;
        const list = await fetchChart(k.cc, k.genre).catch(() => [] as Track[]);
        if (!cancelled) setData((d) => ({ ...d, [chartKey(k.cc, k.genre)]: list }));
      }
    };
    worker();
    worker();
    worker();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, on, fetchChart]);
  return data;
}

export const ChartsModal: React.FC<Props> = ({ visible, onClose, target }) => {
  const insets = useSafeAreaInsets();
  const { prefs, updatePrefs, palette, haptic } = useHolySic();
  useModalLayer('charts', visible);
  const vi = prefs.language === 'vi';
  const home = CHART_COUNTRIES.find((c) => c.code === prefs.chartCountry) || CHART_COUNTRIES[0];
  const globalCode = home.code === 'us' ? 'gb' : 'us';

  // which page: the hub, or one chart (opened from the hub → back returns to it)
  const [chart, setChart] = useState<{ cc: string; genre: number | null } | null>(null);
  const [fromHub, setFromHub] = useState(false);
  const [picker, setPicker] = useState(false);
  useEffect(() => {
    if (!visible || !target) return;
    setPicker(false);
    if (target.view === 'hub') {
      setChart(null);
      setFromHub(true);
    } else {
      setChart({ cc: target.country || home.code, genre: target.genre });
      setFromHub(false);
    }
    // a new open (target.at) resets the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, target?.at]);

  // stored prefs could be anything after an old backup: keep only short country codes
  const recentCodes = Array.isArray(prefs.chartRecent)
    ? prefs.chartRecent.filter((x): x is string => typeof x === 'string' && x.length <= 8)
    : [];
  const remember = (cc: string) => {
    if (cc === GLOBAL) return;
    const rec = [cc, ...recentCodes.filter((x) => x !== cc)].slice(0, 5);
    updatePrefs({ chartRecent: rec });
  };
  const setHome = (cc: string) => {
    haptic('selection');
    remember(cc);
    updatePrefs({ chartCountry: cc });
    if (chart && chart.cc !== GLOBAL) setChart({ ...chart, cc });
  };
  const openChart = (cc: string, genre: number | null) => {
    haptic('light');
    remember(cc);
    setFromHub(true);
    setChart({ cc, genre });
  };

  return (
    <Modal
      supportedOrientations={ANY_ORIENTATION}
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => (chart && fromHub ? setChart(null) : onClose())}
    >
      <View
        style={[
          styles.root,
          { paddingTop: Platform.OS === 'ios' ? 0 : Math.max(0, insets.top - 10) },
        ]}
      >
        {chart ? (
          <OneChart
            key={`${chart.cc}|${chart.genre}`}
            cc={chart.cc === GLOBAL ? globalCode : chart.cc}
            global={chart.cc === GLOBAL}
            genre={chart.genre}
            onGenre={(g) => setChart({ ...chart, genre: g })}
            onBack={() => (fromHub ? setChart(null) : onClose())}
            backIsClose={!fromHub}
            onClose={onClose}
            onCountry={() => setPicker(true)}
            vi={vi}
          />
        ) : (
          <Hub
            home={home}
            globalCode={globalCode}
            recent={recentCodes}
            onClose={onClose}
            onChart={openChart}
            onHome={setHome}
            onPicker={() => setPicker(true)}
            accent={palette.accent}
            vi={vi}
          />
        )}
        {picker && (
          <CountryPicker
            current={home.code}
            recent={recentCodes}
            onPick={(cc) => {
              setPicker(false);
              setHome(cc);
            }}
            onClose={() => setPicker(false)}
            accent={palette.accent}
            vi={vi}
          />
        )}
      </View>
      <SheetSlot layer="charts" />
    </Modal>
  );
};

// ───────────────────────────── hub ─────────────────────────────

const Hub: React.FC<{
  home: ChartCountry;
  globalCode: string;
  recent: string[];
  onClose: () => void;
  onChart: (cc: string, genre: number | null) => void;
  onHome: (cc: string) => void;
  onPicker: () => void;
  accent: string;
  vi: boolean;
}> = ({ home, globalCode, recent, onClose, onChart, onHome, onPicker, accent, vi }) => {
  const insets = useSafeAreaInsets();
  const { prefs, playlists, isBlocked } = useHolySic();
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const genres = CHART_GENRES.filter((g) => g.id !== null);
  // the charts you follow (Save › Follow): one tap back into each
  const following = playlists
    .map((p) => ({ p, c: chartSourceOf(p) }))
    .filter((x): x is { p: (typeof playlists)[number]; c: NonNullable<typeof x.c> } => !!x.c);
  const keys = useMemo(
    () => [
      { cc: home.code, genre: null },
      { cc: globalCode, genre: null },
      ...genres.map((g) => ({ cc: home.code, genre: g.id })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [home.code, globalCode]
  );
  const data = useCharts(keys, true);
  const top = (cc: string, g: number | null) => data[chartKey(cc, g)]?.filter(t => !isBlocked(t));
  const medals = [
    home.code,
    ...recent.filter((c) => c !== home.code),
    ...['vn', 'us', 'kr', 'jp', 'gb'].filter((c) => c !== home.code && !recent.includes(c)),
  ]
    .slice(0, 6)
    .map((c) => CHART_COUNTRIES.find((x) => x.code === c)!)
    .filter(Boolean);
  const lead = top(home.code, null)?.[0];
  const scrollY = useRef(new Animated.Value(0)).current;

  return (
    <View style={{ flex: 1 }}>
      {lead?.artworkUrl ? (
        <View pointerEvents="none" style={styles.atmo}>
          <Image source={{ uri: lead.artworkUrl }} blurRadius={50} style={styles.atmoImg} />
          <LinearGradient colors={['transparent', UI.surface('#0A0A0F')]} style={styles.atmoFade} />
        </View>
      ) : null}
      <TopBar
        scrollY={scrollY}
        title={vi ? 'Bảng xếp hạng' : 'Charts'}
        left={
          <Tap onPress={onClose} style={styles.ring} accessibilityLabel={vi ? 'Đóng' : 'Close'}>
            <Ionicons name="chevron-down" size={20} color={UI.text} />
          </Tap>
        }
        right={
          <Tap
            onPress={onPicker}
            style={styles.ring}
            accessibilityLabel={vi ? 'Đổi quốc gia' : 'Change country'}
          >
            <Ionicons name="globe-outline" size={19} color={UI.text} />
          </Tap>
        }
      />
      <Animated.ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
      >
        <View style={styles.head}>
          <Text style={styles.kicker}>
            {vi ? 'CẬP NHẬT MỖI NGÀY · APPLE MUSIC' : 'UPDATED DAILY · APPLE MUSIC'}
          </Text>
          <Text style={styles.h1} accessibilityRole="header">
            {vi ? 'Bảng' : 'The'}
            {'\n'}
            <Text style={[styles.h1i, { color: accent }]}>{vi ? 'xếp hạng' : 'charts'}</Text>
          </Text>
          <Text style={[styles.lede, { fontFamily }]}>
            {vi
              ? 'Những bài được nghe nhiều nhất, theo nơi bạn chọn và theo từng dòng nhạc.'
              : 'The most played songs, wherever you choose and in every genre.'}
          </Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.hScroll}
          contentContainerStyle={styles.medals}
        >
          {medals.map((c) => {
            const on = c.code === home.code;
            return (
              <Tap
                key={c.code}
                onPress={() => onHome(c.code)}
                style={[
                  styles.medal,
                  on && { borderColor: accent, backgroundColor: accent + '22' },
                ]}
                accessibilityState={{ selected: on }}
                accessibilityLabel={vi ? c.vi : c.en}
              >
                <Text style={[styles.medalCode, on && { color: accent }]}>
                  {c.code.toUpperCase()}
                </Text>
                <Text numberOfLines={1} style={[styles.medalName, on && { color: UI.text }]}>
                  {vi ? c.vi : c.en}
                </Text>
              </Tap>
            );
          })}
          <Tap onPress={onPicker} style={styles.medal}>
            <Ionicons name="globe-outline" size={15} color={UI.text2} />
            <Text style={styles.medalName}>{vi ? 'Tất cả' : 'All'}</Text>
          </Tap>
        </ScrollView>

        {following.length > 0 && (
          <>
            <Section
              title={vi ? ['Đang', 'theo dõi'] : ['You', 'follow']}
              sub={vi ? 'Playlist tự cập nhật theo bảng' : 'Playlists that keep up with the chart'}
              accent={accent}
            />
            <View style={styles.index}>
              {following.map(({ p, c }, i) => {
                const d = new Date(c.syncedAt || p.updatedAt);
                const when = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                return (
                  <Tap
                    key={p.id}
                    onPress={() => onChart(c.cc, c.genre)}
                    style={[styles.followRow, i > 0 && styles.followSep]}
                    accessibilityLabel={`${p.name}, ${vi ? 'cập nhật' : 'updated'} ${when}`}
                  >
                    <View style={[styles.followIcon, { backgroundColor: accent + '22' }]}>
                      <Ionicons name="sync" size={16} color={accent} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={styles.followName}>
                        {p.name}
                      </Text>
                      <Text numberOfLines={1} style={styles.followSub}>
                        {vi
                          ? `Cập nhật ${when} · ${p.tracks.length} bài`
                          : `Updated ${when} · ${p.tracks.length} songs`}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={UI.text3} />
                  </Tap>
                );
              })}
            </View>
          </>
        )}

        <Section title={vi ? ['Nổi', 'bật'] : ['Head', 'lines']} accent={accent} />
        <View style={styles.twin}>
          {[
            { cc: home.code, label: vi ? home.vi : home.en, tint: '#5B1A33', key: home.code },
            { cc: globalCode, label: CHART_COUNTRIES.find(c => c.code === globalCode)![vi ? 'vi' : 'en'], tint: '#24366E', key: globalCode },
          ].map((f) => {
            const t = top(f.cc, null)?.[0];
            return (
              <Tap
                key={f.key}
                onPress={() => onChart(f.key, null)}
                style={styles.tall}
                accessibilityLabel={`Top 50 ${f.label}`}
              >
                <View style={styles.tallArch}>
                  <LinearGradient
                    colors={[f.tint, '#120F0C']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0.6, y: 1 }}
                    style={styles.fill}
                  />
                  {t?.artworkUrl ? (
                    <Image
                      source={{ uri: t.artworkUrl }}
                      style={[styles.fill, { opacity: 0.85 }]}
                    />
                  ) : null}
                  <LinearGradient
                    colors={['transparent', 'rgba(0,0,0,0.75)']}
                    style={styles.tallShade}
                  />
                  <View style={styles.tallCap}>
                    <Text style={styles.tallKick}>TOP 50</Text>
                    <Text numberOfLines={1} style={styles.tallName}>
                      {f.label}
                    </Text>
                  </View>
                </View>
                <Text numberOfLines={1} style={[styles.tallSub, { fontFamily }]}>
                  {t ? `${vi ? 'Số 1' : 'No. 1'} · ${t.title}` : ' '}
                </Text>
              </Tap>
            );
          })}
        </View>

        <Section
          title={vi ? ['Theo', 'dòng nhạc'] : ['By', 'genre']}
          sub={vi ? `Top 50 mỗi dòng · ${home.vi}` : `Top 50 each · ${home.en}`}
          accent={accent}
        />
        <View style={styles.index}>
          {genres.map((g, i) => {
            const list = top(home.code, g.id);
            const t = list?.[0];
            return (
              <Tap
                key={String(g.id)}
                onPress={() => onChart(home.code, g.id)}
                style={[styles.ix, i > 0 && styles.ixLine]}
                accessibilityLabel={`${vi ? g.vi : g.en}${t ? `, ${vi ? 'số 1' : 'number one'} ${t.title}` : ''}`}
              >
                <Text style={[styles.ixNum, { color: g.tint }]}>
                  {String(i + 1).padStart(2, '0')}
                </Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={styles.ixName}>
                    {vi ? g.vi : g.en}
                  </Text>
                  <Text numberOfLines={1} style={[styles.ixSub, { fontFamily }]}>
                    {t ? `${vi ? 'Số 1' : 'No. 1'} · ${t.title} — ${t.artist}` : list ? '—' : ' '}
                  </Text>
                </View>
                <View style={styles.stack}>
                  {(list || []).slice(0, 3).map((x, k) => (
                    <ArtworkImage
                      key={x.id}
                      source={{ uri: x.artworkUrl }}
                      fallbackSeed={x.title}
                      style={[styles.stackArt, { marginLeft: k ? -14 : 0, zIndex: 3 - k }]}
                    />
                  ))}
                </View>
                <Ionicons name="chevron-forward" size={15} color={UI.text3} />
              </Tap>
            );
          })}
        </View>

        <Section title={vi ? ['Quốc gia', 'khác'] : ['Other', 'countries']} accent={accent} />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.hScroll}
          contentContainerStyle={styles.crow}
        >
          {CHART_COUNTRIES.filter((c) => c.code !== home.code).map((c, i) => (
            <Tap
              key={c.code}
              onPress={() => onChart(c.code, null)}
              style={styles.mini}
              accessibilityLabel={`Top 50 ${vi ? c.vi : c.en}`}
            >
              <View style={styles.miniArch}>
                <LinearGradient
                  colors={[TINTS[i % TINTS.length], '#120F0C']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0.7, y: 1 }}
                  style={styles.fill}
                />
                <Text style={styles.miniCode}>{c.code.toUpperCase()}</Text>
              </View>
              <Text numberOfLines={1} style={styles.miniName}>
                {vi ? c.vi : c.en}
              </Text>
              <Text style={styles.miniSub}>Top 50</Text>
            </Tap>
          ))}
        </ScrollView>
        <Text style={styles.foot}>
          {vi ? 'Nguồn: bảng xếp hạng Apple Music.' : 'Source: Apple Music charts.'}
        </Text>
      </Animated.ScrollView>
    </View>
  );
};

const TINTS = ['#5B1A33', '#24366E', '#1F4D3A', '#5A3A12', '#3B1F5C', '#164B5C', '#5C1F1F'];

// ───────────────────────────── one chart ─────────────────────────────

const OneChart: React.FC<{
  cc: string;
  global: boolean;
  genre: number | null;
  onGenre: (g: number | null) => void;
  onBack: () => void;
  backIsClose: boolean;
  onClose: () => void;
  onCountry: () => void;
  vi: boolean;
}> = ({ cc, global, genre, onGenre, onBack, backIsClose, onClose, onCountry, vi }) => {
  const insets = useSafeAreaInsets();
  const {
    prefs,
    palette,
    fetchChart,
    isBlocked,
    playTrack,
    savePlaylistFromTracks,
    queueTracks,
    showToast,
    haptic,
    currentTrack,
    playlists,
    followChart,
    unfollowChart,
    syncFollowedChart,
    openCollection,
  } = useHolySic();
  const [saveOpen, setSaveOpen] = useState(false);
  // the playlist already following this chart (if any)
  const followed = playlists.find((p) => {
    const c = chartSourceOf(p);
    return !!c && sameChart(c, cc, genre);
  });
  const requestDownload = useDownloadRequest();
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const { width } = useWindowDimensions();
  const country = CHART_COUNTRIES.find((c) => c.code === cc) || CHART_COUNTRIES[0];
  const g = CHART_GENRES.find((x) => x.id === genre) || CHART_GENRES[0];
  const where = vi ? country.vi : country.en;
  const title = genre ? `${vi ? g.vi : g.en} · ${where}` : `Top 50 · ${where}`;
  const [loadedTracks, setTracks] = useState<Track[]>([]);
  const tracks = useMemo(() => loadedTracks.filter(t => !isBlocked(t)), [loadedTracks, isBlocked]);
  const [loading, setLoading] = useState(true);
  const [moves, setMoves] = useState<Map<string, ChartMove> | null>(null);
  const [tryN, setTryN] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchChart(cc, genre)
      .catch(() => [] as Track[])
      .then(async (list) => {
        if (cancelled) return;
        setTracks(list);
        setLoading(false);
        // a playlist following this chart takes the fresh list right away
        syncFollowedChart(cc, genre, list);
        const m = await chartMovesFor(
          chartKey(cc, genre),
          list.map((t) => t.id)
        ).catch(() => null);
        if (!cancelled) setMoves(m);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cc, genre, fetchChart, tryN]);

  const scrollY = useRef(new Animated.Value(0)).current;
  const lead = tracks[0];
  const play = (list: Track[]) => {
    if (!list.length) return;
    haptic('light');
    playTrack(list[0], list);
  };
  const shuffle = () => {
    const s = [...tracks].sort(() => Math.random() - 0.5);
    play(s);
    showToast(vi ? 'Phát trộn bài' : 'Shuffling');
  };
  const d = new Date();
  const dateStr = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  const save = () => {
    haptic('light');
    setSaveOpen(true);
  };
  const saveToday = () => {
    const name = `${title} · ${dateStr}`;
    savePlaylistFromTracks(name, tracks, vi ? 'Bảng xếp hạng Apple Music' : 'Apple Music chart');
    setSaveOpen(false);
    showToast(vi ? `Đã lưu “${name}” vào Thư viện` : `Saved “${name}”`);
  };
  const follow = () => {
    const pl = followChart(title, tracks, cc, genre);
    setSaveOpen(false);
    haptic('medium');
    showToast(vi ? `“${pl.name}” sẽ tự cập nhật theo bảng` : `“${pl.name}” will follow the chart`);
  };
  const queue = () => {
    queueTracks(tracks);
    showToast(vi ? `Đã thêm ${tracks.length} bài vào hàng chờ` : `Queued ${tracks.length} songs`);
  };
  const download = () =>
    Alert.alert(
      vi ? `Tải cả ${tracks.length} bài?` : `Download all ${tracks.length}?`,
      vi
        ? 'Nghe được khi không có mạng. Có thể tốn khá nhiều dung lượng.'
        : 'For offline listening. This can take a lot of space.',
      [
        { text: vi ? 'Huỷ' : 'Cancel', style: 'cancel' },
        { text: vi ? 'Tải' : 'Download', onPress: () => requestDownload(tracks) },
      ]
    );
  const share = () =>
    Share.share({
      message: `${title} — ${dateStr}\n${tracks
        .slice(0, 10)
        .map((t, i) => `${i + 1}. ${t.title} — ${t.artist}`)
        .join('\n')}\n\n${vi ? 'qua HolySic' : 'via HolySic'}`,
    }).catch(() => undefined);

  const changed = moves ? [...moves.values()].some((m) => m !== 0) : false;
  const info = loading
    ? vi
      ? 'Đang tải…'
      : 'Loading…'
    : tracks.length
      ? `${vi ? 'Cập nhật hôm nay' : 'Updated today'} · ${tracks.length} ${vi ? 'bài' : 'songs'}`
      : vi
        ? 'Không tải được bảng này'
        : 'Couldn’t load this chart';
  const p1W = Math.min(140, width * 0.34);
  const genreStrip = useRef<ScrollView>(null);
  const tabs = (
    <View style={styles.stick}>
      <ScrollView
        ref={genreStrip}
        accessibilityRole="tablist"
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.hScroll}
        contentContainerStyle={styles.tabs}
      >
        {CHART_GENRES.map((x) => {
          const on = x.id === genre;
          return (
            <Tap
              key={String(x.id)}
              onPress={() => onGenre(x.id)}
              onLayout={on ? e => {
                const { x, width: tabWidth } = e.nativeEvent.layout;
                genreStrip.current?.scrollTo({ x: Math.max(0, x - (width - tabWidth) / 2), animated: false });
              } : undefined}
              style={[styles.tab, on && { backgroundColor: UI.fg(0.92), borderColor: UI.fg(0.92) }]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
            >
              <Text style={[styles.tabText, on && { color: UI.inv }]}>{vi ? x.vi : x.en}</Text>
            </Tap>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <View pointerEvents="none" style={styles.atmo}>
        <LinearGradient
          colors={[(genre ? g.tint : global ? '#24366E' : '#5B1A33') + 'CC', 'transparent']}
          start={{ x: 0.2, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.fill}
        />
        {lead?.artworkUrl ? (
          <Image
            source={{ uri: lead.artworkUrl }}
            blurRadius={50}
            style={[styles.atmoImg, { opacity: 0.45 }]}
          />
        ) : null}
        <LinearGradient colors={['transparent', UI.surface('#0A0A0F')]} style={styles.atmoFade} />
      </View>
      <TopBar
        scrollY={scrollY}
        title={title}
        left={
          <Tap
            onPress={onBack}
            style={styles.ring}
            accessibilityLabel={backIsClose ? (vi ? 'Đóng' : 'Close') : vi ? 'Quay lại' : 'Back'}
          >
            <Ionicons
              name={backIsClose ? 'chevron-down' : 'chevron-back'}
              size={20}
              color={UI.text}
            />
          </Tap>
        }
        right={
          backIsClose ? undefined : (
            <Tap onPress={onClose} style={styles.ring} accessibilityLabel={vi ? 'Đóng' : 'Close'}>
              <Ionicons name="close" size={19} color={UI.text} />
            </Tap>
          )
        }
      />
      <Animated.ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        stickyHeaderIndices={[2]}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
      >
        <View style={styles.head}>
          <Text style={styles.kicker}>
            {genre
              ? `TOP 50 · ${where.toUpperCase()}`
              : vi
                ? 'BẢNG XẾP HẠNG · APPLE MUSIC'
                : 'CHARTS · APPLE MUSIC'}
          </Text>
          <Tap
            onPress={global ? undefined : onCountry}
            disabled={global}
            accessibilityRole="header"
            accessibilityHint={
              global ? undefined : vi ? 'Chạm để đổi quốc gia' : 'Tap to change country'
            }
          >
            <Text style={styles.h1}>
              {genre ? (vi ? g.vi : g.en) : 'Top 50'}
              {'\n'}
              <Text style={[styles.h1i, { color: palette.accent }]}>{where}</Text>
              {!global && <Text style={styles.h1caret}> ▾</Text>}
            </Text>
          </Tap>
          <Text style={[styles.lede, { fontFamily }]}>
            {info}
            {followed && tracks.length ? (
              <Text style={{ color: UI.gold, fontWeight: '700' }}>
                {vi ? ' · ⟳ Đang theo dõi' : ' · ⟳ Following'}
              </Text>
            ) : null}
          </Text>
        </View>

        <View style={[styles.acts, width < 340 && { gap: 0, paddingHorizontal: 10 }]}>
          <Tap
            onPress={() => play(tracks)}
            disabled={!tracks.length}
            style={[styles.playRing, { backgroundColor: palette.accent, opacity: tracks.length ? 1 : 0.35 }]}
            accessibilityLabel={vi ? 'Phát tất cả' : 'Play all'}
          >
            <Ionicons name="play" size={24} color={palette.onAccent} style={{ marginLeft: 3 }} />
          </Tap>
          <View style={{ flex: 1 }} />
          {(
            [
              ['shuffle', vi ? 'Trộn bài' : 'Shuffle', shuffle],
              [
                followed ? 'bookmark' : 'bookmark-outline',
                followed
                  ? vi
                    ? 'Đang theo dõi bảng này'
                    : 'Following this chart'
                  : vi
                    ? 'Lưu thành playlist'
                    : 'Save as playlist',
                save,
              ],
              ['list', vi ? 'Thêm vào hàng chờ' : 'Add to queue', queue],
              ['arrow-down-circle-outline', vi ? 'Tải cả bảng' : 'Download all', download],
              ['share-outline', vi ? 'Chia sẻ' : 'Share', share],
            ] as const
          ).map(([icon, label, fn]) => (
            <Tap
              key={icon}
              onPress={fn}
              disabled={!tracks.length}
              style={[styles.ib, !tracks.length && { opacity: 0.35 }]}
              accessibilityLabel={label}
            >
              <Ionicons
                name={icon as any}
                size={19}
                color={icon === 'bookmark' ? palette.accent : UI.text}
              />
            </Tap>
          ))}
        </View>

        {tabs}

        {loading ? (
          <ActivityIndicator style={{ marginTop: 40 }} size="large" color={palette.accent} />
        ) : !tracks.length ? (
          <View style={styles.emptyBox}>
            <Ionicons name="cloud-offline-outline" size={26} color={UI.text3} />
            <Text style={styles.empty}>
              {vi
                ? 'Không tải được bảng xếp hạng — kiểm tra mạng.'
                : 'Couldn’t load the chart — check your connection.'}
            </Text>
            <Tap
              onPress={() => setTryN((n) => n + 1)}
              style={[styles.retry, { borderColor: palette.accent }]}
            >
              <Text style={{ color: palette.accent, fontWeight: '800' }}>
                {vi ? 'Thử lại' : 'Try again'}
              </Text>
            </Tap>
          </View>
        ) : (
          <View>
            {/* podium: number one, then two and three side by side */}
            <Tap
              onPress={() => play(tracks)}
              style={styles.p1}
              accessibilityLabel={`${vi ? 'Số một' : 'Number one'}: ${lead.title}, ${lead.artist}`}
            >
              <Text style={[styles.p1Num, { color: palette.accent }]}>1</Text>
              <Arch uri={lead.artworkUrl} seed={lead.title} w={p1W} h={p1W * 1.22} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.kicker, { marginBottom: 4 }]}>
                  {vi ? 'SỐ MỘT' : 'NUMBER ONE'}
                </Text>
                <Text
                  numberOfLines={3}
                  style={[
                    styles.p1Title,
                    currentTrack?.id === lead.id && { color: palette.accent },
                  ]}
                >
                  {lead.title}
                </Text>
                <Text numberOfLines={2} style={[styles.p1Artist, { fontFamily }]}>
                  {lead.artist}
                </Text>
                <MoveTag m={moves?.get(lead.id)} vi={vi} />
              </View>
            </Tap>
            <View style={styles.p23}>
              {tracks.slice(1, 3).map((t, i) => (
                <Tap
                  key={t.id}
                  onPress={() => playTrack(t, tracks)}
                  style={styles.pc}
                  accessibilityLabel={`${vi ? 'Hạng' : 'Rank'} ${i + 2}: ${t.title}, ${t.artist}`}
                >
                  <View>
                    <ArtworkImage
                      source={{ uri: t.artworkUrl }}
                      fallbackSeed={t.title}
                      style={styles.pcArt}
                    />
                    <View style={styles.pcBadge}>
                      <Text style={styles.pcBadgeText}>{i + 2}</Text>
                    </View>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[styles.pcTitle, currentTrack?.id === t.id && { color: palette.accent }]}
                  >
                    {t.title}
                  </Text>
                  <Text numberOfLines={1} style={[styles.pcArtist, { fontFamily }]}>
                    {t.artist}
                  </Text>
                  <MoveTag m={moves?.get(t.id)} vi={vi} />
                </Tap>
              ))}
            </View>
            <Text style={styles.rangeLabel}>
              {vi ? `HẠNG 4 – ${tracks.length}` : `4 – ${tracks.length}`}
            </Text>
            <View style={{ paddingHorizontal: 6 }}>
              {tracks.slice(3).map((t, i) => (
                <TrackRow
                  key={t.id}
                  track={t}
                  queueContext={tracks}
                  indexBadge={i + 4}
                  rankMove={moves ? (moves.get(t.id) ?? 0) : undefined}
                />
              ))}
            </View>
            <Text style={styles.foot}>
              {moves && changed
                ? vi
                  ? 'Lên / xuống hạng so với lần trước bảng thay đổi (app tự ghi nhớ trên máy).'
                  : 'Up / down since the chart last changed (remembered on this device).'
                : vi
                  ? 'Mũi tên lên / xuống hạng sẽ hiện khi bảng thay đổi so với lần bạn xem.'
                  : 'Up / down arrows appear once the chart changes from what you saw.'}
              {'\n'}
              {vi ? 'Nguồn: Apple Music.' : 'Source: Apple Music.'}
            </Text>
          </View>
        )}
      </Animated.ScrollView>
      {saveOpen && (
        <SavePanel
          vi={vi}
          accent={palette.accent}
          onAccent={palette.onAccent}
          title={title}
          dateStr={dateStr}
          followed={followed ? { id: followed.id, name: followed.name } : null}
          onFollow={follow}
          onToday={saveToday}
          onOpen={(id) => {
            setSaveOpen(false);
            onClose();
            setTimeout(() => openCollection({ kind: 'playlist', playlistId: id }), 350);
          }}
          onUnfollow={(id) => {
            unfollowChart(id);
            setSaveOpen(false);
            showToast(
              vi
                ? 'Đã ngừng tự cập nhật — bài hát vẫn giữ nguyên'
                : 'Stopped following — songs kept'
            );
          }}
          onClose={() => setSaveOpen(false)}
        />
      )}
    </View>
  );
};

const MoveTag: React.FC<{ m: ChartMove | undefined; vi: boolean }> = ({ m, vi }) => {
  if (m === undefined) return null;
  const txt =
    m === 'new'
      ? vi
        ? 'MỚI VÀO BẢNG'
        : 'NEW ENTRY'
      : m > 0
        ? `▲ ${m}`
        : m < 0
          ? `▼ ${-m}`
          : vi
            ? '– GIỮ HẠNG'
            : '– NO CHANGE';
  const color =
    m === 'new'
      ? UI.gold
      : m > 0
        ? UI.dark
          ? '#34D399'
          : '#059669'
        : m < 0
          ? UI.dark
            ? '#FB7185'
            : '#E11D48'
          : UI.text3;
  return <Text style={[styles.move, { color }]}>{txt}</Text>;
};

// ───────────────────────────── shared bits ─────────────────────────────

/** frosted bar that fills in once the big title scrolls away; its title fades in */
const TopBar: React.FC<{
  scrollY: Animated.Value;
  title: string;
  left: React.ReactNode;
  right?: React.ReactNode;
}> = ({ scrollY, title, left, right }) => {
  const solid = scrollY.interpolate({
    inputRange: [80, 150],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  return (
    <View style={styles.bar}>
      <Animated.View pointerEvents="none" style={[styles.barBg, { opacity: solid }]} />
      {left}
      <Animated.Text numberOfLines={1} style={[styles.barTitle, { opacity: solid }]}>
        {title}
      </Animated.Text>
      {right || <View style={{ width: 44 }} />}
    </View>
  );
};

const Section: React.FC<{ title: [string, string]; sub?: string; accent: string }> = ({
  title,
  sub,
  accent,
}) => (
  <View style={styles.sec}>
    <Text style={styles.secTitle}>
      {title[0]} <Text style={[styles.secItalic, { color: accent }]}>{title[1]}</Text>
    </Text>
    {sub ? <Text style={styles.secSub}>{sub}</Text> : null}
  </View>
);

/** Save: follow the chart (a playlist that keeps itself current) or keep today's list */
const SavePanel: React.FC<{
  vi: boolean;
  accent: string;
  onAccent: string;
  title: string;
  dateStr: string;
  followed: { id: string; name: string } | null;
  onFollow: () => void;
  onToday: () => void;
  onOpen: (id: string) => void;
  onUnfollow: (id: string) => void;
  onClose: () => void;
}> = ({
  vi,
  accent,
  onAccent,
  title,
  dateStr,
  followed,
  onFollow,
  onToday,
  onOpen,
  onUnfollow,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const opt = (icon: string, head: string, sub: string, onPress: () => void, primary?: boolean) => (
    <Tap
      onPress={onPress}
      style={[
        styles.saveOpt,
        primary && { borderColor: accent + '88', backgroundColor: accent + '14' },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${head}. ${sub}`}
    >
      <View style={[styles.saveIcon, { backgroundColor: primary ? accent : UI.fg(0.08) }]}>
        <Ionicons name={icon as any} size={18} color={primary ? onAccent : UI.text} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.saveHead}>{head}</Text>
        <Text style={styles.saveSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={UI.text3} />
    </Tap>
  );
  return (
    <View style={styles.pickWrap}>
      <Tap onPress={onClose} style={styles.pickScrim} accessibilityLabel={vi ? 'Đóng' : 'Close'}>
        <View />
      </Tap>
      <View style={[styles.pick, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.pickHead}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.pickTitle} numberOfLines={1}>
              {vi ? 'Lưu vào Thư viện' : 'Save to Library'}
            </Text>
            <Text style={styles.secSub} numberOfLines={1}>
              {title}
            </Text>
          </View>
          <Tap onPress={onClose} style={styles.ring} accessibilityLabel={vi ? 'Đóng' : 'Close'}>
            <Ionicons name="close" size={18} color={UI.text} />
          </Tap>
        </View>
        <View style={styles.saveList}>
          {followed ? (
            <>
              {opt(
                'sync',
                vi ? 'Mở playlist đang theo dõi' : 'Open the followed playlist',
                vi
                  ? `“${followed.name}” luôn là danh sách mới nhất`
                  : `“${followed.name}” always has the latest list`,
                () => onOpen(followed.id),
                true
              )}
              {opt(
                'calendar-outline',
                vi ? `Lưu thêm bản ${dateStr}` : `Also keep ${dateStr}'s list`,
                vi ? 'Một bản cố định, không thay đổi' : 'A fixed copy that never changes',
                onToday
              )}
              {opt(
                'pause-circle-outline',
                vi ? 'Ngừng tự cập nhật' : 'Stop following',
                vi ? 'Giữ nguyên các bài hiện có' : 'Keeps the songs it has now',
                () => onUnfollow(followed.id)
              )}
            </>
          ) : (
            <>
              {opt(
                'sync',
                vi ? 'Theo dõi bảng này' : 'Follow this chart',
                vi
                  ? 'Một playlist tự cập nhật, luôn là top 50 mới nhất'
                  : 'A playlist that updates itself — always the latest top 50',
                onFollow,
                true
              )}
              {opt(
                'calendar-outline',
                vi ? `Lưu bản hôm nay · ${dateStr}` : `Keep today's list · ${dateStr}`,
                vi ? 'Một bản cố định, không thay đổi' : 'A fixed copy that never changes',
                onToday
              )}
            </>
          )}
        </View>
      </View>
    </View>
  );
};

const CountryPicker: React.FC<{
  current: string;
  recent: string[];
  onPick: (cc: string) => void;
  onClose: () => void;
  accent: string;
  vi: boolean;
}> = ({ current, recent, onPick, onClose, accent, vi }) => {
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const qq = norm(q.trim());
  const rec = qq
    ? []
    : recent
        .map((c) => CHART_COUNTRIES.find((x) => x.code === c))
        .filter((x): x is ChartCountry => !!x);
  const all = CHART_COUNTRIES.filter(
    (c) => !qq || norm(c.vi).includes(qq) || norm(c.en).includes(qq) || c.code === qq
  );
  const row = (c: ChartCountry, k: string) => (
    <Tap
      key={k}
      onPress={() => onPick(c.code)}
      style={styles.ctry}
      accessibilityState={{ selected: c.code === current }}
    >
      <Text style={styles.ctryCode}>{c.code.toUpperCase()}</Text>
      <Text numberOfLines={1} style={styles.ctryName}>
        {vi ? c.vi : c.en}
      </Text>
      {c.code === current && <Ionicons name="checkmark" size={18} color={accent} />}
    </Tap>
  );
  return (
    <View style={styles.pickWrap}>
      <Tap onPress={onClose} style={styles.pickScrim} accessibilityLabel={vi ? 'Đóng' : 'Close'}>
        <View />
      </Tap>
      <View style={[styles.pick, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.pickHead}>
          <View style={{ flex: 1 }}>
            <Text style={styles.pickTitle}>{vi ? 'Chọn quốc gia' : 'Choose a country'}</Text>
            <Text style={styles.secSub}>
              {vi ? 'Bảng xếp hạng theo nơi bạn chọn' : 'Charts for the place you pick'}
            </Text>
          </View>
          <Tap onPress={onClose} style={styles.ring} accessibilityLabel={vi ? 'Đóng' : 'Close'}>
            <Ionicons name="close" size={18} color={UI.text} />
          </Tap>
        </View>
        <View style={styles.pickSearch}>
          <Ionicons name="search" size={16} color={UI.text3} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder={vi ? 'Tìm quốc gia' : 'Find a country'}
            placeholderTextColor={UI.text3}
            style={styles.pickInput}
            autoCorrect={false}
          />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 420 }}>
          {rec.length > 0 && (
            <>
              <Text style={styles.pickLabel}>{vi ? 'GẦN ĐÂY' : 'RECENT'}</Text>
              {rec.map((c) => row(c, 'r' + c.code))}
            </>
          )}
          <Text style={styles.pickLabel}>
            {qq ? (vi ? 'KẾT QUẢ' : 'RESULTS') : vi ? 'TẤT CẢ QUỐC GIA' : 'ALL COUNTRIES'}
          </Text>
          {all.length ? (
            all.map((c) => row(c, c.code))
          ) : (
            <Text style={styles.empty}>{vi ? 'Không có quốc gia này' : 'No such country'}</Text>
          )}
        </ScrollView>
      </View>
    </View>
  );
};

const styles = themedSheet(() => ({
  followRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  followSep: { borderTopWidth: 0.5, borderTopColor: UI.fg(0.1) },
  followIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  followName: { color: UI.text, fontSize: 15, fontWeight: '700' },
  followSub: { color: UI.text3, fontSize: 12, marginTop: 2 },
  saveList: { gap: 10, paddingHorizontal: 16, paddingTop: 14 },
  saveOpt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: UI.fg(0.08),
    backgroundColor: UI.fg(0.04),
  },
  saveIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveHead: { color: UI.text, fontSize: 15, fontWeight: '700' },
  saveSub: { color: UI.text3, fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  root: { flex: 1, backgroundColor: UI.surface('#0A0A0F') },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  hScroll: { flexGrow: 0, flexShrink: 0 },
  atmo: { position: 'absolute', top: 0, left: 0, right: 0, height: 420, overflow: 'hidden' },
  atmoImg: { position: 'absolute', top: -40, left: -40, right: -40, bottom: 0, opacity: 0.35 },
  atmoFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 260 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    zIndex: 10,
  },
  barBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: UI.shade(12, 12, 18, 0.94),
    borderBottomWidth: 1,
    borderBottomColor: UI.fg(0.08),
  },
  barTitle: {
    flex: 1,
    textAlign: 'center',
    color: UI.text,
    fontSize: 15.5,
    fontWeight: '700',
    fontFamily: DISPLAY_SERIF,
  },
  ring: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.1),
    borderWidth: 1,
    borderColor: UI.fg(0.1),
  },
  head: { paddingHorizontal: 20, paddingTop: 6 },
  kicker: { color: UI.gold, fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  h1: {
    color: UI.text,
    fontSize: 40,
    lineHeight: 44,
    fontWeight: '500',
    fontFamily: DISPLAY_SERIF,
    letterSpacing: -0.8,
    marginTop: 8,
  },
  h1i: { fontStyle: 'italic' },
  h1caret: { fontSize: 20, color: UI.text3 },
  lede: { color: UI.text2, fontSize: 14, lineHeight: 20, marginTop: 8 },
  medals: { paddingHorizontal: 20, gap: 8, paddingTop: 18 },
  medal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: UI.fg(0.12),
    backgroundColor: UI.fg(0.05),
  },
  medalCode: { color: UI.text3, fontSize: 11, fontWeight: '900', letterSpacing: 0.8 },
  medalName: { color: UI.text2, fontSize: 13.5, fontWeight: '700' },
  sec: { paddingHorizontal: 20, marginTop: 28, marginBottom: 12 },
  secTitle: { color: UI.text, fontSize: 23, fontWeight: '600', fontFamily: DISPLAY_SERIF },
  secItalic: { fontStyle: 'italic', fontWeight: '500' },
  secSub: { color: UI.text3, fontSize: 12.5, marginTop: 2 },
  twin: { flexDirection: 'row', gap: 12, paddingHorizontal: 16 },
  tall: { flex: 1, minWidth: 0 },
  tallArch: {
    aspectRatio: 0.8,
    borderTopLeftRadius: 999,
    borderTopRightRadius: 999,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  tallShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '55%' },
  tallCap: { padding: 12 },
  tallKick: { color: HALO_GOLD, fontSize: 10.5, fontWeight: '900', letterSpacing: 1.2 },
  tallName: {
    color: '#FFFFFF',
    fontSize: 21,
    fontStyle: 'italic',
    fontFamily: DISPLAY_SERIF,
    marginTop: 2,
  },
  tallSub: { color: UI.text3, fontSize: 12.5, marginTop: 8 },
  index: {
    marginHorizontal: 16,
    borderRadius: 18,
    backgroundColor: UI.fg(0.04),
    borderWidth: 1,
    borderColor: UI.fg(0.07),
    overflow: 'hidden',
  },
  ix: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  ixLine: { borderTopWidth: 1, borderTopColor: UI.fg(0.06) },
  ixNum: { width: 24, fontSize: 15, fontStyle: 'italic', fontFamily: DISPLAY_SERIF },
  ixName: { color: UI.text, fontSize: 15.5, fontWeight: '700' },
  ixSub: { color: UI.text3, fontSize: 12, marginTop: 2 },
  stack: { flexDirection: 'row' },
  stackArt: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: UI.surface('#0A0A0F'),
    backgroundColor: UI.fg(0.08),
  },
  crow: { paddingHorizontal: 20, gap: 12 },
  mini: { width: 84 },
  miniArch: {
    width: 84,
    height: 100,
    borderTopLeftRadius: 42,
    borderTopRightRadius: 42,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniCode: { color: '#FFFFFF', fontSize: 17, fontWeight: '900', letterSpacing: 1 },
  miniName: { color: UI.text, fontSize: 13, fontWeight: '700', marginTop: 6 },
  miniSub: { color: UI.text3, fontSize: 11.5 },
  foot: {
    color: UI.text3,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 26,
    paddingHorizontal: 30,
  },
  acts: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    marginTop: 16,
  },
  playRing: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  ib: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  stick: { backgroundColor: UI.surface('#0A0A0F'), paddingVertical: 5 },
  tabs: { paddingHorizontal: 16, gap: 7 },
  tab: {
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: UI.fg(0.12),
    justifyContent: 'center',
  },
  tabText: { color: UI.text2, fontSize: 13, fontWeight: '700' },
  p1: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 14,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  p1Num: {
    width: 40,
    marginRight: -6,
    alignSelf: 'flex-start',
    fontSize: 84,
    lineHeight: 92,
    fontStyle: 'italic',
    fontWeight: '300',
    fontFamily: DISPLAY_SERIF,
    textAlign: 'center',
  },
  p1Title: {
    color: UI.text,
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
  },
  p1Artist: { color: UI.text2, fontSize: 14, marginTop: 4 },
  move: { fontSize: 10.5, fontWeight: '900', letterSpacing: 0.6, marginTop: 6 },
  p23: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, marginTop: 18 },
  pc: { flex: 1, minWidth: 0 },
  pcArt: { width: '100%', aspectRatio: 1, borderRadius: 14, backgroundColor: UI.fg(0.06) },
  pcBadge: {
    position: 'absolute',
    left: 8,
    top: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pcBadgeText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  pcTitle: {
    color: UI.text,
    fontSize: 15,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
    marginTop: 8,
  },
  pcArtist: { color: UI.text3, fontSize: 12.5, marginTop: 2 },
  rangeLabel: {
    color: UI.text3,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.3,
    marginTop: 24,
    marginBottom: 6,
    marginHorizontal: 20,
  },
  emptyBox: { alignItems: 'center', gap: 10, marginTop: 40, paddingHorizontal: 30 },
  empty: {
    color: UI.text3,
    textAlign: 'center',
    fontSize: 14,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  retry: {
    paddingHorizontal: 18,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    justifyContent: 'center',
  },
  pickWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    justifyContent: 'flex-end',
  },
  pickScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  pick: {
    backgroundColor: UI.surface('#15151C'),
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 16,
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  pickHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18 },
  pickTitle: { color: UI.text, fontSize: 20, fontWeight: '600', fontFamily: DISPLAY_SERIF },
  pickSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 12,
    height: 42,
    borderRadius: 12,
    backgroundColor: UI.fg(0.07),
  },
  pickInput: { flex: 1, minWidth: 0, color: UI.text, fontSize: 15 },
  pickLabel: {
    color: UI.text3,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 14,
    marginBottom: 4,
    marginHorizontal: 20,
  },
  ctry: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, height: 46 },
  ctryCode: { width: 30, color: UI.text3, fontSize: 12, fontWeight: '900', letterSpacing: 0.8 },
  ctryName: { flex: 1, color: UI.text, fontSize: 15.5 },
}));
