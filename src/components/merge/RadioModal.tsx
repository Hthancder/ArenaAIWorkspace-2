import {SpectrumBars} from '../player/SpectrumBars';
// Live radio — 50,000+ internet stations from the community-run Radio Browser directory.
// Search by name, browse by country or mood, save favourites. Stations play as live tracks.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HOLYSIC_COLORS, resolveFontFamily } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import { RADIO_TAGS, searchStations } from '../../services/discovery/radioBrowser';
import { Track } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { HaloGlow } from '../brand/HaloGlow';
import { SheetSlot, useModalLayer } from '../overlay/ModalLayers';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';

const SCOPES = [
  { id: 'saved', vi: 'Đã lưu', en: 'Saved', flag: '♥' },
  { id: 'VN', vi: 'Việt Nam', en: 'Vietnam', flag: '🇻🇳' },
  { id: 'world', vi: 'Thế giới', en: 'World', flag: '🌍' },
  { id: 'US', vi: 'Mỹ', en: 'USA', flag: '🇺🇸' },
  { id: 'GB', vi: 'Anh', en: 'UK', flag: '🇬🇧' },
  { id: 'KR', vi: 'Hàn Quốc', en: 'Korea', flag: '🇰🇷' },
  { id: 'JP', vi: 'Nhật Bản', en: 'Japan', flag: '🇯🇵' },
  { id: 'FR', vi: 'Pháp', en: 'France', flag: '🇫🇷' },
] as const;

export const RadioModal: React.FC = () => {
  const insets = useSafeAreaInsets();
  const {height,fontScale}=useWindowDimensions();
  const compact=height-insets.top-insets.bottom<500||fontScale>1.4;
  const {
    radioOpen,ambient,
    closeRadio,
    prefs,
    palette,
    playTrack,
    currentTrack,
    isPlaying,isBuffering,isOnline,
    togglePlay,showToast,
    isFavoriteStation,
    toggleFavoriteStation,
  } = useHolySic();
  useModalLayer('radio', radioOpen);
  const vi = prefs.language === 'vi';
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const saved = prefs.favoriteStations || [];
  const [scope, setScope] = useState<string>(saved.length ? 'saved' : 'VN');
  const [tag, setTag] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [request, setRequest] = useState<{
    key: string;
    status: 'loading' | 'ready' | 'error';
    tracks: Track[];
  }>();
  const [retry, setRetry] = useState(0);
  const term = query.trim();
  const key = JSON.stringify([scope, tag, term, retry]);
  const savedResults = useMemo(() => {
    if (scope !== 'saved') return [];
    const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
    const name = fold(term), mood = tag ? fold(tag) : '';
    return (prefs.favoriteStations || []).filter(st => {
      const text = fold([st.title, st.artist, st.genre].filter(Boolean).join(' '));
      return text.includes(name) && (!mood || text.includes(mood));
    });
  }, [scope, tag, term, prefs.favoriteStations]);
  const current = request?.key === key ? request : undefined;
  const status = current?.status ?? 'loading';
  const visible = scope === 'saved' ? savedResults : isOnline && current ? current.tracks : [];

  useEffect(() => {
    if (!radioOpen || scope === 'saved' || !isOnline) {
      setRequest(undefined);
      return;
    }
    const controller = new AbortController();
    const signal = controller.signal;
    setRequest({ key, status: 'loading', tracks: [] });
    const timer = setTimeout(() => {
      void searchStations({
        name: term || undefined,
        countrycode: scope === 'world' ? undefined : scope,
        tag: tag || undefined,
        limit: 50,
      }, signal).then(tracks => {
        if (!signal.aborted) setRequest({ key, status: 'ready', tracks });
      }).catch(() => {
        if (!signal.aborted) setRequest({ key, status: 'error', tracks: [] });
      });
    }, term ? 420 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [radioOpen, scope, tag, term, key, isOnline]);

  const play = (st: Track) => {
    if (currentTrack?.id === st.id) togglePlay();
    else if (!isOnline) showToast(vi?'Cần có mạng để phát đài trực tuyến.':'Connect to play a live station.');
    else if (visible.includes(st)) void playTrack(st, visible);
  };

  const stationCard = currentTrack?.isLive && (
    <View style={styles.stationCard}>
      <View style={{flex:1,minWidth:0,gap:3}}>
        <Text numberOfLines={1} style={{fontSize:16,fontWeight:'600',color:UI.text}}>{currentTrack.title}</Text>
        <Text numberOfLines={1} style={{fontSize:13,color:UI.text2}}>{currentTrack.artist}</Text>
      </View>
      <View style={{width:82}} testID="radio-browser-meter">
        {radioOpen && isPlaying && !ambient.reduceMotion && !ambient.lowPower && !prefs.bitPerfect
          ? <SpectrumBars key={currentTrack.id} radio isPlaying bars={10} height={24} color={palette.accent} colorHigh={UI.text}/>
          : <Ionicons name="radio-outline" style={{alignSelf:'flex-end'}} size={22} color={palette.accent}/>}
      </View>
    </View>
  );
  const filters = <>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.strip}>
      {SCOPES.map(s => {
        const active = scope === s.id;
        return <Tap key={s.id} accessibilityRole="button" accessibilityState={{selected:active}} aria-pressed={active}
          onPress={() => setScope(s.id)} style={[styles.chip,active && {backgroundColor:palette.accent,borderColor:palette.accent}]}>
          <Text style={[styles.chipText, active && {color:palette.onAccent}]}>
            {s.flag} {vi ? s.vi : s.en}{s.id === 'saved' && saved.length ? ` ${saved.length}` : ''}
          </Text>
        </Tap>;
      })}
    </ScrollView>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tags} style={styles.strip}>
      {RADIO_TAGS.map(t => {
        const active = tag === t.id;
        return <Tap key={t.id} accessibilityRole="button" accessibilityState={{selected:active}} aria-pressed={active}
          onPress={() => setTag(active ? null : t.id)}
          style={[styles.tagChip,active && {borderColor:palette.accent,backgroundColor:palette.accent+'22'}]}>
          <Text style={[styles.tagText,active && {color:palette.accent}]}>#{vi ? t.vi : t.en}</Text>
        </Tap>;
      })}
    </ScrollView>
  </>;

  return (
    <Modal
      visible={radioOpen}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={closeRadio}
    >
      <View style={[styles.root, { paddingTop: insets.top > 30 ? 12 : 16 }]}>
        <HaloGlow color={palette.accent} height={260} />
        <View style={styles.header}>
          <Tap onPress={closeRadio} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={vi?'Đóng radio':'Close radio'}>
            <Ionicons name="chevron-down" size={22} color={UI.text} />
          </Tap>
          <View style={{ flex: 1, minWidth:0 }}>
            <Text style={[styles.title, { fontFamily }]} numberOfLines={2}>
              {vi ? 'Radio trực tuyến' : 'Live radio'}
            </Text>
            <Text style={styles.sub}>
              {currentTrack?.isLive?(isBuffering?(vi?'Đang kết nối':'Connecting'):
                isPlaying?(vi?'Đang phát':'Playing'):(vi?'Tạm dừng':'Paused')):'Radio Browser'}
            </Text>
          </View>
          {currentTrack?.isLive&&<Tap onPress={togglePlay} style={[styles.iconBtn,{backgroundColor:palette.accent}]}
            accessibilityRole="button" accessibilityLabel={isPlaying?(vi?'Tạm dừng đài':'Pause station'):(vi?'Phát đài':'Play station')}>
            <Ionicons name={isPlaying?'pause':'play'} size={19} color={palette.onAccent}/>
          </Tap>}
        </View>
        {!compact&&stationCard}

        <View style={styles.searchBox}>
          <Ionicons name="search" size={17} color={UI.text3} />
          <TextInput
            accessibilityLabel={vi?'Tìm đài':'Find a station'}
            value={query}
            onChangeText={setQuery}
            placeholder={scope==='saved'?(vi?'Tìm trong đài đã lưu':'Search saved stations'):(vi?'Tìm đài, ví dụ VOV, Lofi…':'Find a station, e.g. BBC, jazz…')}
            placeholderTextColor={UI.text3}
            style={[styles.searchInput, { fontFamily }]}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <Tap accessibilityRole="button" accessibilityLabel={vi?'Xóa tìm kiếm đài':'Clear station search'}
              feedback="opacity" style={styles.clear} onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={17} color={UI.text3} />
            </Tap>
          )}
        </View>

        {!compact&&filters}
        <FlatList
            data={visible}
            keyExtractor={(x) => x.id}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            style={{flex:1}}
            contentContainerStyle={{ paddingBottom: 22 + insets.bottom }}
            ListHeaderComponent={compact ? <>{stationCard}{filters}</> : null}
            ListEmptyComponent={
              status==='loading' && scope!=='saved' && isOnline ?
              <ActivityIndicator accessibilityLabel={vi?'Đang tìm đài':'Finding stations'}
                style={{ marginTop: 28 }} color={palette.accent} /> :
              <View style={styles.emptyCard} testID="radio-directory-empty">
                <Text accessibilityLiveRegion="polite" style={styles.emptyTitle}>
                  {scope==='saved' ? (query.trim()||tag ? (vi?'Không có đài đã lưu phù hợp':'No saved stations match')
                    : (vi?'Chưa lưu đài nào':'No saved stations yet'))
                    : !isOnline ? (vi?'Đang ngoại tuyến':'You’re offline')
                    : status==='error' ? (vi?'Chưa kết nối được danh mục đài':'Couldn’t reach the station directory')
                    : (vi?'Không tìm thấy đài phù hợp':'No stations match')}
                </Text>
                <Text style={styles.empty}>
                  {scope==='saved' ? (query.trim()||tag ? (vi?'Thử tên khác hoặc bỏ bộ lọc.':'Try another name or clear the filter.')
                    : (vi?'Chạm ♡ bên cạnh đài bạn thích.':'Tap ♡ beside a station you like.'))
                    : !isOnline ? (vi?'Bạn vẫn xem được các đài đã lưu. Cần mạng để nghe radio.':'You can see saved stations. Live radio needs a connection.')
                    : status==='error' ? (vi?'Có thể thử lại bộ lọc này mà không đổi đài đang nghe.':'Retry this filter without changing your current station.')
                    : (vi?'Thử tên ngắn hơn, đổi khu vực hoặc bỏ thể loại.':'Try a shorter name, another region, or no genre.')}
                </Text>
                {scope!=='saved'&&status==='error'&&isOnline&&<Tap accessibilityRole="button" style={styles.retry}
                  onPress={()=>setRetry(n=>n+1)}>
                  <Text style={{color:palette.accent,fontWeight:'700'}}>{vi?'Thử lại':'Retry'}</Text>
                </Tap>}
                {scope!=='saved'&&!isOnline&&<Tap accessibilityRole="button" style={styles.retry}
                  onPress={()=>setScope('saved')}>
                  <Text style={{color:palette.accent,fontWeight:'700'}}>{vi?'Đến đài đã lưu':'Go to saved stations'}</Text>
                </Tap>}
              </View>
            }
            renderItem={({ item }) => {
              const active = currentTrack?.id === item.id;
              const fav = isFavoriteStation(item.id);
              return (
                <View style={[styles.row, active && { backgroundColor: palette.container + '55' }]}>
                  <Tap accessibilityRole="button" accessibilityLabel={item.title} accessibilityState={{selected:active}}
                    onPress={() => play(item)} style={styles.tune}>
                    <View>
                      <ArtworkImage
                        source={{ uri: item.artworkUrl }}
                        fallbackSeed={item.title}
                        style={styles.logo}
                      />
                      {active && (
                        <View style={styles.nowOverlay}>
                          <Ionicons
                            name={isPlaying ? 'radio' : 'pause'}
                            size={18}
                            color={palette.accent}
                          />
                        </View>
                      )}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={[styles.name, { fontFamily }, active && { color: palette.accent }]}
                      >
                        {item.title}
                      </Text>
                      <Text numberOfLines={1} style={styles.meta}>
                        {item.artist}
                      </Text>
                      <Text numberOfLines={1} style={styles.badge}>
                        {item.qualityBadge}
                      </Text>
                    </View>
                  </Tap>
                  <Tap
                    feedback="opacity"
                    onPress={() => toggleFavoriteStation(item)}
                    style={styles.favBtn}
                    accessibilityRole="button" accessibilityState={{selected:fav}}
                    accessibilityLabel={(fav?(vi?'Bỏ lưu đài':'Unsave station'):(vi?'Lưu đài':'Save station'))+' '+item.title}
                  >
                    <Ionicons
                      name={fav ? 'heart' : 'heart-outline'}
                      size={20}
                      color={fav ? HOLYSIC_COLORS.roseLike : UI.text2}
                    />
                  </Tap>
                </View>
              );
            }}
          />
      </View>
      <SheetSlot layer="radio" />
    </Modal>
  );
};

const styles = themedSheet(() => ({
  root: { flex: 1, backgroundColor: UI.surface('#0A0A0E') },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.08),
  },
  title: { color: UI.text, fontSize: 22, fontWeight: '800' },
  sub: { color: UI.text3, fontSize: 12.5, marginTop: 2 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginHorizontal: 16,
    marginTop: 14,
    minHeight: 48,
    paddingLeft: 13,
    paddingRight: 2,
    borderRadius: 15,
    backgroundColor: UI.fg(0.07),
  },
  searchInput: { flex: 1, minWidth:0, color: UI.text, fontSize: 15, paddingVertical:10 },
  clear:{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  emptyCard:{marginTop:20,marginHorizontal:16,padding:16,borderRadius:20,backgroundColor:UI.sheet,gap:6,alignItems:'flex-start'},
  emptyTitle:{fontSize:17,fontWeight:'700',color:UI.text},
  retry:{minHeight:44,justifyContent:'center',paddingRight:12},
  stationCard:{marginHorizontal:16,marginTop:12,padding:13,borderRadius:18,
    backgroundColor:UI.sheet,flexDirection:'row',alignItems:'center',gap:14},
  strip:{flexGrow:0},
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  tags: { gap:8,paddingHorizontal:16,paddingBottom:10 },
  chip: {
    minHeight:44,justifyContent:'center',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.05),
  },
  chipText: { color: UI.fg(0.88), fontWeight: '700', fontSize: 13 },
  tagChip: {
    minHeight:44,justifyContent:'center',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  tagText: { color: UI.text2, fontWeight: '700', fontSize: 12.5 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 16,
  },
  tune:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:12,minHeight:56},
  logo: { width: 56, height: 56, borderRadius: 14, backgroundColor: UI.surface('#1B1B24') },
  nowOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 14,
    backgroundColor: UI.shade(0, 0, 0, 0.55),
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: UI.text, fontSize: 15, fontWeight: '800' },
  meta: { color: UI.text2, fontSize: 12.5, marginTop: 2 },
  badge: { color: UI.text3, fontSize: 11, marginTop: 2, fontWeight: '700' },
  favBtn: { width:44,minHeight:44,alignItems:'center',justifyContent:'center' },
  empty: {color:UI.text2,fontSize:14,lineHeight:20},
}));
