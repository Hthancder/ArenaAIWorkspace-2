// Local-first, story-style listening recap. Every number comes from on-device history;
// no inferred genre, mood, streak or missing-history estimate is presented as fact.
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, Modal, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import { buildListeningReplayStats, replayHistory } from '../../services/home/listeningReplay';
import { useModalLayer, SheetSlot } from '../overlay/ModalLayers';
import { ArtworkImage } from '../ArtworkImage';
import { Tap } from '../ui/Tap';
import type { Track } from '../../types/music';

const STORY_COLORS = [
  ['#342041', '#13121D', '#090A10'],
  ['#18423E', '#122522', '#0A0D12'],
  ['#61442E', '#2C2019', '#100E12'],
  ['#303B70', '#1B2040', '#0B0D15'],
  ['#6A3153', '#321D31', '#0D0B13'],
] as const;
const WEEKDAYS_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const WEEKDAYS_EN = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const durationLabel = (seconds: number, vi: boolean) => {
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours && minutes) return vi ? `${hours} giờ ${minutes} phút` : `${hours}h ${minutes}m`;
  if (hours) return vi ? `${hours} giờ` : `${hours}h`;
  return vi ? `${totalMinutes} phút` : `${totalMinutes} min`;
};
const dateLabel = (timestamp: number, vi: boolean) => timestamp ? new Date(timestamp).toLocaleDateString(vi ? 'vi-VN' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

export const RecapModal: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { recapYear, isRecapOpen, setIsRecapOpen, history, darkPalette: palette, prefs, haptic, playTrack, setIsPlayerOpen } = useHolySic();
  useModalLayer('recap', isRecapOpen);
  const vi = prefs.language === 'vi';
  const [page, setPage] = useState(0);
  const pager = useRef<ScrollView>(null);
  const dimensions = Dimensions.get('window');
  const cardWidth = Math.min(dimensions.width - 36, 560);
  const cardHeight = Math.max(390, dimensions.height - insets.top - insets.bottom - 206);
  const previous = new Date().getFullYear() - 1;
  const annual = useMemo(() => isRecapOpen ? replayHistory(history, recapYear ?? previous) : [],
    [history, previous, recapYear, isRecapOpen]);
  const stats = useMemo(() => buildListeningReplayStats(recapYear ? annual : history), [annual, recapYear, history]);
  useEffect(() => {
    if (!isRecapOpen) {
      setPage(0);
      requestAnimationFrame(() => pager.current?.scrollTo({ x: 0, animated: false }));
    }
  }, [isRecapOpen]);
  const pages = 5;
  const topSong = stats.topSongs[0];
  const rangeLabel = stats.first && stats.last
    ? `${dateLabel(stats.first, vi)} — ${dateLabel(stats.last, vi)}`
    : (vi ? 'Bắt đầu từ lượt nghe đầu tiên của bạn' : 'Starting with your first play');
  const peakLabel = stats.peakHour === undefined ? '' : `${String(stats.peakHour).padStart(2, '0')}:00`;
  const daypartNames = vi ? ['Đêm', 'Sáng', 'Chiều', 'Tối'] : ['Night', 'Morning', 'Afternoon', 'Evening'];
  const daypartPeak = stats.dayparts.indexOf(Math.max(0, ...stats.dayparts));
  const weekdayPeak = stats.weekdays.indexOf(Math.max(0, ...stats.weekdays));

  const goTo = (index: number) => {
    const next = Math.max(0, Math.min(pages - 1, index));
    haptic('selection');
    setPage(next);
    pager.current?.scrollTo({ x: next * dimensions.width, animated: true });
  };
  const shareRecap = async () => {
    const summary = vi
      ? `Thẻ nghe nhạc HolySic của mình · ${durationLabel(stats.totalSeconds, true)} nghe nhạc · ${stats.events.length} lượt nghe · ${stats.activeDays} ngày hoạt động${stats.topArtists[0] ? ` · nghệ sĩ đồng hành: ${stats.topArtists[0].name}` : ''}${topSong ? ` · bài nghe nhiều: ${topSong.track.title} — ${topSong.track.artist}` : ''}.`
      : `My HolySic listening recap · ${durationLabel(stats.totalSeconds, false)} listening · ${stats.events.length} plays · active on ${stats.activeDays} days${stats.topArtists[0] ? ` · top artist: ${stats.topArtists[0].name}` : ''}${topSong ? ` · most played: ${topSong.track.title} — ${topSong.track.artist}` : ''}.`;
    try { await Share.share({ message: recapYear ? `${recapYear} · ${summary}` : summary }); } catch { /* share sheet dismissed */ }
  };
  const playTopTracks = async () => {
    if (!stats.topSongs.length) return;
    const queue = stats.topSongs.map((item) => item.track);
    // `playTrack` reports its own failures and returns an outcome rather than throwing.
    if (await playTrack(queue[0], queue) === 'started') { setIsRecapOpen(false); setIsPlayerOpen(true); }
  };

  const slideBase = () => [styles.story, { width: cardWidth, height: cardHeight, paddingHorizontal: 18 }];
  const RankRow = ({ index, track, plays }: { index: number; track: Track; plays: number }) => (
    <View style={styles.rankRow}>
      <Text style={[styles.rankIndex, { color: palette.accent }]}>{String(index + 1).padStart(2, '0')}</Text>
      <ArtworkImage source={{ uri: track.artworkUrl }} fallbackSeed={track.title} style={styles.rankArtwork as any} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={styles.rankTitle}>{track.title}</Text>
        <Text numberOfLines={1} style={styles.rankSub}>{track.artist}</Text>
      </View>
      <Text style={styles.rankPlays}>{plays}×</Text>
    </View>
  );

  const renderStory = (index: number) => {
    const color = STORY_COLORS[index] as [string, string, string];
    if (index === 0) return (
      <LinearGradient colors={color} style={slideBase()}>
        <View style={styles.coverTop}><Text style={styles.eyebrow}>HOLYSIC · LISTENING REPLAY</Text><Ionicons name="sparkles" size={19} color="#E8C67E" /></View>
        <View style={styles.heroArtwork}>
          {stats.topSongs.slice(0, 3).map((item, i) => <ArtworkImage key={item.track.id} source={{ uri: item.track.artworkUrl }} fallbackSeed={item.track.title} style={[styles.heroCover as any, { left: `${i * 22}%` as any, transform: [{ rotate: `${(i - 1) * 9}deg` }, { scale: i === 1 ? 1 : 0.88 }], zIndex: 3 - Math.abs(i - 1) }]} />)}
          {!stats.topSongs.length ? <View style={[styles.heroCover, styles.heroEmpty]}><Ionicons name="musical-notes" size={34} color="#E8C67E" /></View> : null}
          <View style={styles.heroOrb} />
        </View>
        <View style={styles.coverCopy}>
          <Text style={styles.coverOverline}>{recapYear ? 'HOLYSIC · ' + recapYear : vi ? 'ÂM NHẠC CỦA BẠN' : 'YOUR SOUND, LATELY'}</Text>
          <Text style={styles.coverTitle}>{recapYear ? (vi ? 'Một năm cùng bạn.' : 'A year with you.') : vi ? 'Một bản replay\nchỉ của riêng bạn.' : 'A replay,\nall your own.'}</Text>
          <Text style={styles.coverRange}>{rangeLabel}</Text>
        </View>
        <View style={styles.coverStats}>
          <View><Text style={styles.coverStatValue}>{durationLabel(stats.totalSeconds, vi)}</Text><Text style={styles.coverStatLabel}>{vi ? 'thời gian nghe' : 'listening time'}</Text></View>
          <View style={styles.coverDivider} />
          <View><Text style={styles.coverStatValue}>{stats.activeDays}</Text><Text style={styles.coverStatLabel}>{vi ? 'ngày hoạt động' : 'active days'}</Text></View>
        </View>
      </LinearGradient>
    );
    if (index === 1) return (
      <LinearGradient colors={color} style={slideBase()}>
        <Text style={styles.eyebrow}>{vi ? 'THỜI GIAN CỦA BẠN' : 'TIME WELL SPENT'}</Text>
        <Text style={styles.storyTitle}>{vi ? 'Những phút đã thuộc về âm nhạc.' : 'Minutes that belonged to music.'}</Text>
        <View style={styles.minuteHalo}><View style={styles.minuteInner}><Ionicons name="headset-outline" size={28} color="#D8C7EE" /><Text style={styles.minuteNumber}>{Math.floor(stats.totalSeconds / 60).toLocaleString()}</Text><Text style={styles.minuteLabel}>{vi ? 'PHÚT NGHE THỰC TẾ' : 'REAL LISTENING MINUTES'}</Text></View></View>
        <Text style={styles.storyBody}>{vi ? `Tính từ ${stats.events.length.toLocaleString()} lượt nghe đã lưu trên thiết bị này. Không cộng thời lượng ước tính.` : `Calculated from ${stats.events.length.toLocaleString()} listening events saved on this device. No estimated runtimes added.`}</Text>
        <View style={styles.metricPair}><Metric value={stats.uniqueSongs.toLocaleString()} label={vi ? 'bài khác nhau' : 'unique tracks'} /><Metric value={stats.activeDays.toLocaleString()} label={vi ? 'ngày có nghe' : 'days with listening'} /></View>
      </LinearGradient>
    );
    if (index === 2) return (
      <LinearGradient colors={color} style={slideBase()}>
        <Text style={styles.eyebrow}>{vi ? 'NGHỆ SĨ ĐỒNG HÀNH' : 'YOUR MOST-PLAYED ARTISTS'}</Text>
        <Text style={styles.storyTitle}>{vi ? 'Có những cái tên luôn quay về.' : 'Some voices keep finding their way back.'}</Text>
        <View style={styles.artistList}>{stats.topArtists.length ? stats.topArtists.map((artist, i) => {
          const maximum = stats.topArtists[0]?.plays || 1;
          return <View key={artist.name} style={styles.artistRow}>
            <Text style={[styles.artistRank, { color: i === 0 ? '#F1D58E' : 'rgba(255,255,255,.55)' }]}>{String(i + 1).padStart(2, '0')}</Text>
            <ArtworkImage source={{ uri: artist.art }} fallbackSeed={artist.name} style={[styles.artistArtwork as any, { borderRadius: 28 }]} />
            <View style={styles.artistCopy}><Text numberOfLines={1} style={styles.artistName}>{artist.name}</Text><View style={styles.barTrack}><View style={[styles.barFill, { width: `${Math.max(5, artist.plays / maximum * 100)}%`, backgroundColor: i === 0 ? '#E8C67E' : '#B9A7D5' }]} /></View></View>
            <Text style={styles.rankPlays}>{artist.plays}×</Text>
          </View>;
        }) : <EmptyStory text={vi ? 'Khi lịch sử có thêm lượt nghe, các nghệ sĩ thân quen sẽ xuất hiện ở đây.' : 'Your familiar artists will appear here as listening history grows.'} />}</View>
        <Text style={styles.storyFoot}>{vi ? 'Xếp theo số lượt nghe đã ghi nhận.' : 'Ranked by recorded plays.'}</Text>
      </LinearGradient>
    );
    if (index === 3) return (
      <LinearGradient colors={color} style={slideBase()}>
        <Text style={styles.eyebrow}>{vi ? 'BÀI HÁT QUAY LẠI NHIỀU NHẤT' : 'THE SONGS YOU RETURNED TO'}</Text>
        <Text style={styles.storyTitle}>{vi ? 'Những bài đã thành một phần câu chuyện.' : 'Tracks that became part of your story.'}</Text>
        <View style={styles.songList}>{stats.topSongs.length ? stats.topSongs.map((item, i) => <RankRow key={item.track.id} index={i} track={item.track} plays={item.plays} />) : <EmptyStory text={vi ? 'Nghe nhạc để bắt đầu tạo bảng xếp hạng riêng.' : 'Play some music to start building your personal chart.'} />}</View>
        {topSong ? <Text style={styles.storyFoot}>{vi ? `Bài đứng đầu: ${topSong.plays} lượt nghe.` : `Your top track came around ${topSong.plays} times.`}</Text> : null}
      </LinearGradient>
    );
    return (
      <LinearGradient colors={color} style={slideBase()}>
        <Text style={styles.eyebrow}>{vi ? 'NHỊP ĐIỆU CỦA BẠN' : 'YOUR LISTENING RHYTHM'}</Text>
        <Text style={styles.storyTitle}>{vi ? 'Mỗi người có một giờ riêng.' : 'Everyone has their own hour.'}</Text>
        {stats.events.length >= 5 ? <>
          <View style={styles.peakCard}><Ionicons name="time-outline" size={22} color="#F2D38A" /><View style={{ flex: 1 }}><Text style={styles.peakLabel}>{vi ? 'GIỜ BẠN BẤM PHÁT NHIỀU NHẤT' : 'YOUR MOST ACTIVE PLAY HOUR'}</Text><Text style={styles.peakTime}>{peakLabel}</Text></View><Text style={styles.peakCaption}>{vi ? 'theo lượt bắt đầu phát' : 'by play starts'}</Text></View>
          <Text style={styles.chartTitle}>{vi ? 'NGÀY TRONG TUẦN' : 'DAYS OF THE WEEK'}</Text>
          <View style={styles.weekChart}>{stats.weekdays.map((count, i) => { const max = Math.max(1, ...stats.weekdays); return <View key={i} style={styles.dayColumn}><Text style={styles.dayCount}>{count || ''}</Text><View style={styles.dayTrack}><View style={[styles.dayBar, { height: `${Math.max(count ? 8 : 0, count / max * 100)}%`, backgroundColor: i === weekdayPeak ? '#F2D38A' : 'rgba(216,199,238,.72)' }]} /></View><Text style={[styles.dayLabel, i === weekdayPeak && { color: '#F2D38A' }]}>{(vi ? WEEKDAYS_VI : WEEKDAYS_EN)[i]}</Text></View>; })}</View>
          <Text style={styles.storyBody}>{vi ? `Trong dữ liệu hiện có, ${daypartNames[daypartPeak].toLocaleLowerCase()} là khoảng thời gian có nhiều lượt nghe bắt đầu nhất${stats.weekdays[weekdayPeak] ? `; ${vi ? WEEKDAYS_VI[weekdayPeak] : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekdayPeak]} là ngày nổi bật.` : '.'}` : `${daypartNames[daypartPeak]} is your most active listening period in the saved history${stats.weekdays[weekdayPeak] ? `; ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekdayPeak]} stands out.` : '.'}`}</Text>
        </> : <EmptyStory text={vi ? 'Cần thêm lượt nghe để tìm nhịp sinh hoạt có ý nghĩa. Hiện không đủ dữ liệu để kết luận.' : 'More listening is needed to find a meaningful pattern. There is not enough data to conclude yet.'} />}
        <Text style={styles.storyFoot}>{vi ? 'Đây là số liệu trên thiết bị, không được gửi đi.' : 'These stats are on-device and are not sent anywhere.'}</Text>
      </LinearGradient>
    );
  };

  return (
    <Modal visible={isRecapOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setIsRecapOpen(false)}>
      <View style={[styles.root, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.topBar}>
          <View style={{flex: 1}}>
            <Text style={styles.brand}>HOLYSIC · REPLAY</Text>
            {annual.length || recapYear ? <Tap accessibilityRole="button"
              accessibilityLabel={recapYear ? (vi ? 'Xem toàn bộ lịch sử' : 'View all time') : (vi ? 'Xem năm ' : 'View ') + previous}
              onPress={() => {
                setPage(0);
                pager.current?.scrollTo({x: 0, animated: false});
                setIsRecapOpen(true, recapYear ? undefined : previous);
              }} style={{flexDirection:'row',alignItems:'center',gap:8,minHeight:44}}>
              <Text style={styles.pageTitle}>{recapYear ?? (vi ? 'Tất cả' : 'All time')}</Text>
              <Ionicons name="swap-horizontal" size={16} color="#E8C67E"/>
              <Text style={{color:'#E8C67E'}}>{recapYear ? (vi ? 'Tất cả' : 'All time') : previous}</Text>
            </Tap> : <Text style={styles.pageTitle}>{vi ? 'Dấu ấn nghe nhạc' : 'Your listening story'}</Text>}
          </View>
          <Tap onPress={() => void shareRecap()} style={styles.topButton} accessibilityRole="button" accessibilityLabel={vi ? 'Chia sẻ bản replay' : 'Share recap'}><Ionicons name="share-outline" size={18} color="#F5F0E8" /></Tap>
          <Tap onPress={() => { setPage(0); setIsRecapOpen(false); }} style={styles.topButton} accessibilityRole="button" accessibilityLabel={vi ? 'Đóng' : 'Close'}><Ionicons name="close" size={21} color="#F5F0E8" /></Tap>
        </View>
        <View style={styles.progressRow}>{Array.from({ length: pages }, (_, i) => <Tap key={i} onPress={() => goTo(i)} style={styles.progressHit} accessibilityLabel={`${vi ? 'Trang' : 'Page'} ${i + 1}`}><View style={[styles.progressTrack, i === page && styles.progressCurrent, i < page && styles.progressDone]} /></Tap>)}</View>
        <ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={16} onMomentumScrollEnd={(event) => setPage(Math.round(event.nativeEvent.contentOffset.x / dimensions.width))}>
          {Array.from({ length: pages }, (_, i) => <View key={i} style={{ width: dimensions.width, height: cardHeight, alignItems: 'center' }}>{renderStory(i)}</View>)}
        </ScrollView>
        <View style={styles.bottomBar}>
          <Tap onPress={() => goTo(page - 1)} disabled={page === 0} style={[styles.navButton, page === 0 && { opacity: 0.32 }]} accessibilityLabel={vi ? 'Trang trước' : 'Previous story'}><Ionicons name="chevron-back" size={18} color="#F5F0E8" /></Tap>
          <Text style={styles.pageCount}>{String(page + 1).padStart(2, '0')} <Text style={{ color: 'rgba(255,255,255,.35)' }}>/ {String(pages).padStart(2, '0')}</Text></Text>
          <Tap onPress={() => page < pages - 1 ? goTo(page + 1) : void shareRecap()} style={[styles.nextButton, { backgroundColor: palette.accent }]} accessibilityRole="button" accessibilityLabel={page < pages - 1 ? (vi ? 'Câu chuyện tiếp theo' : 'Next story') : (vi ? 'Chia sẻ' : 'Share')}>
            <Text style={[styles.nextText, { color: palette.onAccent }]}>{page < pages - 1 ? (vi ? 'Tiếp' : 'Next') : (vi ? 'Chia sẻ' : 'Share')}</Text><Ionicons name={page < pages - 1 ? 'arrow-forward' : 'share-outline'} size={15} color={palette.onAccent} />
          </Tap>
          <Tap onPress={() => void playTopTracks()} disabled={!stats.topSongs.length} style={[styles.listenButton, !stats.topSongs.length && { opacity: 0.35 }]} accessibilityRole="button" accessibilityLabel={vi ? 'Phát các bài nghe nhiều nhất' : 'Play top tracks'}><Ionicons name="play" size={15} color="#111018" /><Text style={styles.listenText}>{vi ? 'Nghe lại' : 'Play'}</Text></Tap>
        </View>
        <Text style={styles.privacyNote}>{vi ? 'Tạo từ lịch sử nghe trên thiết bị · chỉ số phản ánh dữ liệu còn lưu' : 'Made from on-device listening history · stats reflect the history currently retained'}</Text>
      </View>
      <SheetSlot layer="recap" />
    </Modal>
  );
};

const Metric: React.FC<{ value: string; label: string }> = ({ value, label }) => <View style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>;
const EmptyStory: React.FC<{ text: string }> = ({ text }) => <View style={styles.emptyStory}><Ionicons name="hourglass-outline" size={24} color="#E8C67E" /><Text style={styles.emptyText}>{text}</Text></View>;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#090A10' },
  topBar: { minHeight: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, gap: 9 },
  brand: { color: '#E8C67E', fontSize: 9, fontWeight: '900', letterSpacing: 2.2 },
  pageTitle: { color: '#FFF9EF', fontSize: 20, fontWeight: '800', marginTop: 2 },
  topButton: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,.12)', backgroundColor: 'rgba(255,255,255,.06)', alignItems: 'center', justifyContent: 'center' },
  progressRow: { flexDirection: 'row', gap: 5, paddingHorizontal: 18, paddingVertical: 10 },
  progressHit: { flex: 1, paddingVertical: 3 },
  progressTrack: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.18)' },
  progressCurrent: { backgroundColor: '#F0D18C' },
  progressDone: { backgroundColor: 'rgba(240,209,140,.64)' },
  story: { flex: 1, borderRadius: 29, borderWidth: 1, borderColor: 'rgba(255,255,255,.12)', overflow: 'hidden', paddingTop: 24, paddingBottom: 22, justifyContent: 'space-between' },
  coverTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: { color: '#E8C67E', fontSize: 9, fontWeight: '900', letterSpacing: 2.0 },
  heroArtwork: { height: 160, position: 'relative', marginHorizontal: 6, justifyContent: 'center' },
  heroCover: { position: 'absolute', top: 12, width: 142, height: 142, borderRadius: 19, borderWidth: 1, borderColor: 'rgba(255,255,255,.35)' },
  heroEmpty: { left: '25%', backgroundColor: 'rgba(255,255,255,.09)', alignItems: 'center', justifyContent: 'center' },
  heroOrb: { position: 'absolute', right: 12, top: 3, width: 116, height: 116, borderRadius: 58, backgroundColor: 'rgba(235,196,126,.12)' },
  coverCopy: { gap: 8 },
  coverOverline: { color: 'rgba(255,255,255,.68)', fontSize: 10, fontWeight: '800', letterSpacing: 1.8 },
  coverTitle: { color: '#FFF9EF', fontSize: 35, lineHeight: 39, fontWeight: '800', letterSpacing: -1.1 },
  coverRange: { color: 'rgba(255,255,255,.62)', fontSize: 12, marginTop: 3 },
  coverStats: { flexDirection: 'row', alignItems: 'center', gap: 22, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,.18)', paddingTop: 15 },
  coverStatValue: { color: '#FFF9EF', fontSize: 17, fontWeight: '800' },
  coverStatLabel: { color: 'rgba(255,255,255,.56)', fontSize: 10, marginTop: 3 },
  coverDivider: { height: 32, width: 1, backgroundColor: 'rgba(255,255,255,.18)' },
  storyTitle: { color: '#FFF9EF', fontSize: 28, lineHeight: 33, fontWeight: '700', letterSpacing: -0.6, marginTop: 13 },
  minuteHalo: { alignSelf: 'center', width: 230, height: 230, borderRadius: 120, borderWidth: 1, borderColor: 'rgba(232,198,126,.35)', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(232,198,126,.055)' },
  minuteInner: { width: 192, height: 192, borderRadius: 100, borderWidth: 1, borderColor: 'rgba(255,255,255,.12)', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11,13,17,.45)' },
  minuteNumber: { color: '#FFF9EF', fontSize: 46, fontWeight: '900', letterSpacing: -1.5, marginTop: 5 },
  minuteLabel: { color: '#D8C7EE', fontSize: 8, fontWeight: '900', letterSpacing: 1.2, marginTop: 2 },
  storyBody: { color: 'rgba(255,255,255,.66)', fontSize: 12, lineHeight: 18 },
  metricPair: { flexDirection: 'row', gap: 12 },
  metric: { flex: 1, minHeight: 75, borderRadius: 17, backgroundColor: 'rgba(255,255,255,.07)', padding: 13, justifyContent: 'center' },
  metricValue: { color: '#FFF9EF', fontSize: 21, fontWeight: '800' },
  metricLabel: { color: 'rgba(255,255,255,.55)', fontSize: 10, marginTop: 3 },
  artistList: { gap: 16, marginTop: 12 },
  artistRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  artistRank: { width: 22, fontSize: 12, fontWeight: '900' },
  artistArtwork: { width: 42, height: 42 },
  artistCopy: { flex: 1, gap: 7 },
  artistName: { color: '#FFF9EF', fontSize: 13, fontWeight: '700' },
  barTrack: { height: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.1)', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  rankPlays: { width: 34, color: 'rgba(255,255,255,.65)', textAlign: 'right', fontSize: 11, fontWeight: '800' },
  storyFoot: { color: 'rgba(255,255,255,.44)', fontSize: 10, lineHeight: 15 },
  songList: { gap: 0, marginTop: 7 },
  rankRow: { minHeight: 57, flexDirection: 'row', alignItems: 'center', gap: 9, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,.09)', paddingVertical: 5 },
  rankIndex: { width: 21, fontSize: 11, fontWeight: '900' },
  rankArtwork: { width: 42, height: 42, borderRadius: 9 },
  rankTitle: { color: '#FFF9EF', fontSize: 12, fontWeight: '700' },
  rankSub: { color: 'rgba(255,255,255,.55)', fontSize: 10.5, marginTop: 3 },
  emptyStory: { flex: 1, minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 22 },
  emptyText: { color: 'rgba(255,255,255,.65)', textAlign: 'center', fontSize: 13, lineHeight: 19 },
  peakCard: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 15, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(242,211,138,.2)', backgroundColor: 'rgba(242,211,138,.08)', marginTop: 10 },
  peakLabel: { color: 'rgba(255,255,255,.53)', fontSize: 8, fontWeight: '900', letterSpacing: 1 },
  peakTime: { color: '#FFF9EF', fontSize: 29, fontWeight: '800', marginTop: 2 },
  peakCaption: { color: 'rgba(255,255,255,.44)', fontSize: 9 },
  chartTitle: { color: 'rgba(255,255,255,.54)', fontSize: 9, fontWeight: '900', letterSpacing: 1.4, marginTop: 9 },
  weekChart: { height: 155, flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 5, paddingTop: 15 },
  dayColumn: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
  dayCount: { minHeight: 12, color: 'rgba(255,255,255,.46)', fontSize: 8 },
  dayTrack: { width: '100%', flex: 1, justifyContent: 'flex-end', borderRadius: 7, backgroundColor: 'rgba(255,255,255,.04)', overflow: 'hidden' },
  dayBar: { width: '100%', borderTopLeftRadius: 7, borderTopRightRadius: 7 },
  dayLabel: { color: 'rgba(255,255,255,.5)', fontSize: 9, fontWeight: '800' },
  bottomBar: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 18, marginTop: 9 },
  navButton: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: 'rgba(255,255,255,.13)', alignItems: 'center', justifyContent: 'center' },
  pageCount: { minWidth: 49, color: '#FFF9EF', fontSize: 12, fontWeight: '900', textAlign: 'center', fontVariant: ['tabular-nums'] },
  nextButton: { minWidth: 83, height: 40, borderRadius: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 13 },
  nextText: { fontSize: 12, fontWeight: '900' },
  listenButton: { height: 40, borderRadius: 20, backgroundColor: '#F2D38A', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14 },
  listenText: { color: '#111018', fontSize: 11, fontWeight: '900' },
  privacyNote: { color: 'rgba(255,255,255,.37)', fontSize: 9, textAlign: 'center', marginTop: 1 },
});
