import { browseFocus } from './browseFocus';
// Library → Playlists: pin to top, sort (recently played / recently added / A–Z / creator /
// your own order) and three layouts (list, compact, grid). Pinned playlists always lead.

import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Keyboard, Platform, ScrollView, type ScrollViewProps,
  Text, useWindowDimensions, View, type ViewToken,
} from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { PlaylistSort, PlaylistView } from '../../constants/preferences';
import { resolveFontFamily, SWIPE_COLORS } from '../../constants/theme';
import {listenStats,recordingIdentity} from '../../services/library/likedListening';
import {useListeningAvailability} from './ListeningSet';
import { compareNames } from '../../services/local/localLibrary';
import {playlistTitleQualifiers} from '../../services/library/playlistNames';
import { T as UI, themedSheet } from '../../theme/ui';
import { DownloadedTrackMeta, ListeningEvent, Playlist, Track } from '../../types/music';
import { PlaylistArtwork, usePlaylistMenu } from './PlaylistMenu';
import { NativeMenu, nativeMenuAvailable } from '../ui/NativeMenu';
import {PickerSheet,type PickerItem} from './PickerSheet';
import {LibraryViewButton} from './LibraryViewButton';
import { Tap } from '../ui/Tap';
import { SwipeRow } from '../ui/SwipeRow';
import { TagStore, useTags } from '../../services/library/tags';

type Tile = { pl: Playlist; more: boolean };
const gridVisibility={itemVisiblePercentThreshold:20};
const shelfFocus = browseFocus('library-playlist-list');
const SORTS: { id: PlaylistSort; vi: string; en: string; icon: string; sf: string }[] = [
  { id: 'recent', vi: 'Nghe gần đây', en: 'Recently played', icon: 'time-outline', sf: 'clock' },
  {
    id: 'added',
    vi: 'Mới thêm gần đây',
    en: 'Recently added',
    icon: 'sparkles-outline',
    sf: 'plus.circle',
  },
  { id: 'alpha', vi: 'Theo tên (A–Z)', en: 'Alphabetical', icon: 'text-outline', sf: 'textformat' },
  { id: 'creator', vi: 'Theo người tạo', en: 'Creator', icon: 'person-outline', sf: 'person' },
  {
    id: 'custom',
    vi: 'Thứ tự của bạn',
    en: 'Your order',
    icon: 'reorder-three-outline',
    sf: 'line.3.horizontal',
  },
];

const VIEWS: { id: PlaylistView; icon: keyof typeof Ionicons.glyphMap; vi: string; en: string }[] =
  [
    { id: 'list', icon: 'list', vi: 'Danh sách', en: 'List' },
    { id: 'compact', icon: 'reorder-four', vi: 'Gọn', en: 'Compact' },
    { id: 'grid', icon: 'grid', vi: 'Lưới', en: 'Grid' },
  ];

/** Last time any song of each playlist was heard — used until a playlist is played as a whole */
function heardIndex(history: ListeningEvent[]): Map<string, number> {
  const stats=listenStats(history);
  return new Map([...stats].map(([id,value])=>[id,value.last]));
}

export function sortPlaylists(
  list: Playlist[],
  sort: PlaylistSort,
  heard?: Map<string, number>
): Playlist[] {
  const pinned = list
    .filter((p) => p.pinnedAt)
    .sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));
  const rest = list.filter((p) => !p.pinnedAt);
  const recentOf = (p: Playlist) => {
    if (p.lastPlayedAt) return p.lastPlayedAt;
    let best = 0;
    if (heard) for (const track of p.tracks) best = Math.max(best, heard.get(recordingIdentity(track)) || 0);
    return best;
  };
  switch (sort) {
    case 'recent': {
      const r = new Map(rest.map((p) => [p.id, recentOf(p)]));
      rest.sort((a, b) => r.get(b.id)! - r.get(a.id)! || b.updatedAt - a.updatedAt);
      break;
    }
    case 'added':
      rest.sort((a, b) => b.createdAt - a.createdAt);
      break;
    case 'alpha':
      rest.sort((a, b) => compareNames(a.name, b.name));
      break;
    case 'creator':
      rest.sort((a, b) => {
        const ca = (a.creator || '').trim();
        const cb = (b.creator || '').trim();
        if (!ca !== !cb) return ca ? -1 : 1; // no creator → last
        return compareNames(ca, cb) || compareNames(a.name, b.name);
      });
      break;
    case 'custom':
      break;
  }
  return [...pinned, ...rest];
}

const ago = (t: number, vi: boolean) => {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return vi ? 'vừa xong' : 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return vi ? `${m} phút trước` : `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return vi ? `${h} giờ trước` : `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return vi ? `${d} ngày trước` : `${d}d ago`;
  return new Date(t).toLocaleDateString(vi ? 'vi-VN' : undefined, {
    day: 'numeric',
    month: 'short',
  });
};

export const PlaylistShelf: React.FC<{
  downloads: Record<string, DownloadedTrackMeta>;
  scrollRef: React.RefObject<ScrollView | null>;
  onScroll?: ScrollViewProps['onScroll'];
  bottomInset?: number;
}> = ({ downloads, scrollRef, onScroll, bottomInset = 175 }) => {
  const {
    prefs,
    updatePrefs,
    palette,ambient,
    playlists,
    history,
    haptic,
  } = useHolySic();
  const { interactions, sheet, animate } = usePlaylistMenu();
  const vi = prefs.language === 'vi';
  // sub-lines show each playlist's tags
  useTags();
  const fontFamily = resolveFontFamily(prefs.fontStyle);
  const sort = prefs.playlistSort || 'custom';
  const view = prefs.playlistView || 'list';
  const [viewOpen,setViewOpen]=useState(false);
  const viewOpener=useRef<View>(null);
  const restoringView=useRef(false);
  const closeView=()=>{
    restoringView.current=true;
    setViewOpen(false);
  };
  useLayoutEffect(()=>{
    if(viewOpen||!restoringView.current)return;
    restoringView.current=false;
    if(Platform.OS!=='web')return;
    const frame=requestAnimationFrame(()=>(viewOpener.current as unknown as HTMLElement|null)?.focus({preventScroll:true}));
    return ()=>cancelAnimationFrame(frame);
  },[viewOpen,view]);
  const { width, height, fontScale } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [webScale, setWebScale] = useState(1);
  const scale = Platform.OS === 'web' ? webScale : fontScale;
  const largeText = scale > 1.2;
  const shelfWidth = measuredWidth || width;
  const grid = view === 'grid';
  const compact = view === 'compact';
  // Two wide, labelled sleeves in a short window instead of three columns
  // of art whose titles and actions are behind the floating player.
  const horizontal=grid&&height<440&&width>=480;
  const stacked=grid&&!horizontal;
  const columns = horizontal ? (shelfWidth>=750?3:2)
    : grid ? (shelfWidth >= 700 ? 4 : shelfWidth >= 520 ? 3 : 2) : 1;
  const gridW = Math.floor((shelfWidth - 32 - (columns - 1) * 12) / columns);
  // Compact stays dense. The ordinary list and grid have enough space for
  // edition suffixes, even when several playlists start with the same words.
  const titleLines = (!stacked&&width>=480&&height<390)||(compact&&!largeText)
    ? 1 : stacked&&gridW<205*scale ? 3 : 2;
  const pocketList=!grid&&!compact&&shelfWidth<350&&scale<=1.15;
  const titleHeight=compact||grid?18:21;
  const coverSize=horizontal?46:pocketList?44:compact?36:50;
  const captionHeight=Math.ceil((titleHeight*titleLines+(compact?15:17))*scale)+(compact?1:2);
  // The shelf scrolls to the true end, even on a scrollbar jump before all rows
  // have mounted. Measure one equal-height row, including the listener's text scaling.
  const [headerHeight, setHeaderHeight] = useState(44);
  const [measured, setMeasured] = useState({ key: '', height: 0 });
  const layoutKey = [view, columns, stacked ? gridW : 0, scale, captionHeight, coverSize, fontFamily].join(':');
  const estimate=stacked?gridW+captionHeight+23:Math.max(coverSize,captionHeight)+(horizontal?10:compact?16:18);
  const rowHeight = measured.key === layoutKey ? measured.height : estimate;

  const heard = useMemo(
    () => (sort === 'recent' ? heardIndex(history) : undefined),
    [history, sort]
  );
  const sorted = useMemo(() => sortPlaylists(playlists, sort, heard), [playlists, sort, heard]);
  // A pixel offset belongs to one layout only. Remember one real playlist,
  // prefer a focused tile, and restore once the new grid has measured a row.
  // This does not subscribe to scroll ticks or change the listening queue.
  const firstTile=useRef<Playlist|null>(null);
  const activeTile=useRef<Tile|null>(null);
  const restoreFocus=useRef<Tile|null>(null);
  const restoreTile=useRef<Playlist|null>(null);
  const previousGrid=useRef('');
  const visibleGrid=useCallback(({viewableItems}:{viewableItems:ViewToken<Playlist>[]})=>{
    if(restoreTile.current||!viewableItems.length)return;
    firstTile.current=viewableItems[0].item;
    if(activeTile.current&&!viewableItems.some(v=>v.item===activeTile.current?.pl))activeTile.current=null;
  },[]);
  useLayoutEffect(()=>{
    if(!grid){
      previousGrid.current='';
      firstTile.current=activeTile.current=restoreTile.current=restoreFocus.current=null;
      return;
    }
    if(previousGrid.current && previousGrid.current!==layoutKey){
      restoreTile.current??=activeTile.current?.pl??firstTile.current;
      restoreFocus.current??=activeTile.current;
    }
    previousGrid.current=layoutKey;
    const pl=restoreTile.current;
    if(!pl||measured.key!==layoutKey)return;
    restoreTile.current=null;
    const i=sorted.findIndex(item=>item.id===pl.id&&item.createdAt===pl.createdAt);
    if(i<0)restoreFocus.current=null;
    else scrollRef.current?.scrollTo({y:i<columns?0:headerHeight+rowHeight*Math.floor(i/columns),animated:false});
  },[grid,layoutKey,measured.key,sorted,columns,headerHeight,rowHeight,scrollRef]);

  const sortMeta = SORTS.find((s) => s.id === sort) || SORTS[4];

  const allowed=useListeningAvailability();
  // Count only mounted playlists and reuse an unchanged track list on
  // unrelated updates. Changing downloads, files or blocks resets the index.
  const offlineIn = useMemo(()=>{
    const counts = new WeakMap<Track[],number>();
    return (list:Track[])=>{
      const hit=counts.get(list);
      if(hit!==undefined)return hit;
      const n=list.reduce((sum, track)=>sum+(allowed(track,false)?1:0),0);
      counts.set(list,n);
      return n;
    };
  },[allowed]);

  const viewMeta=VIEWS.find(v=>v.id===view)??VIEWS[0];
  const viewLabel=vi?'Cách xem':'View options';
  const selectedLayout=vi?viewMeta.vi:viewMeta.en;
  const selectedSort=vi?sortMeta.vi:sortMeta.en;
  const viewItems:PickerItem[]=[
    ...VIEWS.map(v=>({key:'view:'+v.id,section:vi?'Bố cục':'Layout',label:vi?v.vi:v.en,
      icon:v.icon,selected:v.id===view})),
    ...SORTS.map(v=>({key:'sort:'+v.id,section:vi?'Sắp xếp':'Sort by',label:vi?v.vi:v.en,
      icon:v.icon as PickerItem['icon'],selected:v.id===sort})),
  ];
  const changeView=(key:string)=>{
    const layout=VIEWS.find(v=>'view:'+v.id===key);
    const order=SORTS.find(v=>'sort:'+v.id===key);
    if(layout&&layout.id!==view){animate();updatePrefs({playlistView:layout.id});}
    else if(order&&order.id!==sort){animate();updatePrefs({playlistSort:order.id});}
    closeView();
  };
  // On a short screen, a shared long name can hide the only meaningful
  // difference. Promote its explicitly named qualifier; never infer or rename it.
  const shortQualifiers=useMemo(()=>height>=415||width<480?undefined:playlistTitleQualifiers(sorted),
    [height,width,sorted]);

  const subLine = (pl: Playlist) => {
    const bits: string[] = [];
    if (pl.creator) bits.push(vi ? `bởi ${pl.creator}` : `by ${pl.creator}`);
    bits.push(`${pl.tracks.length} ${vi ? 'bài' : pl.tracks.length === 1 ? 'song' : 'songs'}`);
    if (sort === 'recent') {
      const t = pl.lastPlayedAt || 0;
      if (t) bits.push(ago(t, vi));
    } else if (sort === 'added') bits.push(ago(pl.createdAt, vi));
    else {
      const off = offlineIn(pl.tracks);
      if (off > 0) bits.push(vi?`${off} trên máy`:`${off} offline`);
    }
    const tags = TagStore.tagsOfPlaylist(pl.id);
    if (tags.length) bits.push(tags.map((t) => `#${t.name}`).join(' '));
    return bits.join(' · ');
  };

  const row = (pl: Playlist, first = false) => {
    const detail = subLine(pl);
    const qualifier=shortQualifiers?.get(pl.id);
    const a11y = `${pl.name}${pl.pinnedAt ? (vi ? ', đã ghim' : ', pinned') : ''}${pl.chartSource ? (vi ? ', tự cập nhật' : ', auto-updating') : ''}, ${detail}`;
    const {pressProps, showOptions, nativeProps, label, onSelect} = interactions(pl);
    const size = stacked ? gridW : coverSize;
    // Virtualized cells may detach while the orientation changes. Restore
    // only that exact open/options control, never displace another focus.
    const focus=(more:boolean)=>grid&&Platform.OS==='web'?{
      onFocus:()=>{activeTile.current={pl,more};restoreFocus.current=null;},
      onBlur:()=>{if(activeTile.current?.pl===pl)activeTile.current=null;},
      ref:(node:View|null)=>{
        const pending=restoreFocus.current;
        if(!node||pending?.pl!==pl||more!==pending.more)return;
        const el=node as unknown as HTMLElement;
        requestAnimationFrame(()=>{
          if(restoreFocus.current!==pending||!el.isConnected)return;
          restoreFocus.current=null;
          if(document.activeElement===document.body)el.focus({preventScroll:true});
        });
      },
    }:{};
    const body = (
      <Tap
        {...pressProps} {...focus(false)}
        feedback="opacity"
        accessibilityLabel={a11y}
        style={stacked ? undefined : [styles.body, compact && { paddingVertical: 8 },horizontal&&{paddingVertical:5,gap:8},pocketList&&{gap:8}]}
      >
        <PlaylistArtwork pl={pl} size={size} radius={stacked ? 13 : compact ? 8 : 10} downloads={downloads} />
        <View style={[stacked ? styles.gridCaption : styles.caption,{minHeight:captionHeight}]}>
          <Text
            testID="playlist-shelf-title"
            numberOfLines={titleLines}
            style={[compact||grid?styles.smallName:styles.name,{fontFamily}]}
          >
            {qualifier?.prefix??pl.name}
          </Text>
          <Text numberOfLines={1} style={compact ? styles.compactSub : styles.sub}
            onLayout={first && Platform.OS === 'web' ? (e) => {
              // Browser text scaling is not reported by useWindowDimensions.
              const h = e.nativeEvent.layout.height;
              if (h > 0) setWebScale(h / (compact ? 15 : 17));
            } : undefined}>
            {qualifier&&<Text testID="playlist-visible-qualifier" style={styles.qualifier}>{qualifier.tail+' · '}</Text>}
            {detail}{!compact && !grid && pl.description ? ` · ${pl.description}` : ''}
          </Text>
        </View>
      </Tap>
    );
    // One discoverable alternative to swipe / hold. Keep it outside the open
    // target so keyboard and screen readers never trigger both actions.
    const dots = (
      <View style={stacked ? styles.gridDots : undefined}>
        <Ionicons name="ellipsis-horizontal" size={20} color={stacked ? '#FFFFFF' : UI.text2} />
      </View>
    );
    const moreStyle = stacked ? styles.gridMore : styles.more;
    const tile = (
      <View style={stacked ? {width:gridW,paddingBottom:16} : [styles.row,horizontal&&{width:gridW}]}>
        {nativeMenuAvailable ? (
          <>
            <NativeMenu
              trigger="longPress"
              style={stacked ? undefined : styles.caption}
              previewRadius={12}
              previewBackground={UI.surface('#14141B')}
              {...nativeProps}
            >
              {body}
            </NativeMenu>
            <NativeMenu {...nativeProps} title={pl.name} label={label} style={moreStyle}>
              {dots}
            </NativeMenu>
          </>
        ) : (
          <>
            {body}
            <Tap {...focus(true)} feedback="opacity" onPress={showOptions} accessibilityRole="button"
              accessibilityLabel={label} style={moreStyle}>
              {dots}
            </Tap>
          </>
        )}
      </View>
    );
    if (grid) return tile;
    // iOS list swipe: → pin · ← delete (asks first) · edit
    return (
      <SwipeRow
        key={pl.id}
        haptic={haptic}
        radius={12}
        inset={3}
        leading={[
          {
            key: 'pin',
            icon: pl.pinnedAt ? 'remove-circle' : 'pin',
            label: pl.pinnedAt ? (vi ? 'Bỏ ghim' : 'Unpin') : vi ? 'Ghim' : 'Pin',
            color: SWIPE_COLORS.orange,
            onPress: () => onSelect('pin'),
          },
        ]}
        trailing={
          pl.isSystem
            ? []
            : [
                {
                  key: 'delete',
                  icon: 'trash',
                  label: vi ? 'Xoá' : 'Delete',
                  color: SWIPE_COLORS.red,
                  onPress: () => onSelect('delete'),
                },
                {
                  key: 'edit',
                  icon: 'pencil',
                  label: vi ? 'Sửa' : 'Edit',
                  color: SWIPE_COLORS.gray,
                  onPress: () => onSelect('edit'),
                },
              ]
        }
      >
        {tile}
      </SwipeRow>
    );
  };

  const controls = (
    <View style={styles.toolbar} onLayout={e=>{
      const h=e.nativeEvent.layout.height;
      if(h>0)setHeaderHeight(h);
    }}>
      <LibraryViewButton ref={viewOpener} testID="playlist-view-launcher" label={viewLabel}
        icon={viewMeta.icon} primary={selectedLayout} detail={selectedSort} expanded={viewOpen}
        compactCaption={height<395&&scale<=1.15?selectedLayout+' · '+selectedSort:undefined}
        onPress={()=>{Keyboard.dismiss();setViewOpen(true);}} style={styles.viewControl}/>
    </View>
  );

  return (
    <View style={{ flex: 1 }} onLayout={(e) => {
      const w = e.nativeEvent.layout.width;
      if (w > 0) setMeasuredWidth(w);
    }}>
      <Animated.FlatList
        key={view + columns}
        testID="library-playlist-list" {...shelfFocus}
        ref={list => { scrollRef.current = (list?.getScrollResponder() ?? null) as ScrollView | null; }}
        style={{ flex: 1 }}
        data={sorted}
        numColumns={columns}
        onViewableItemsChanged={grid?visibleGrid:undefined}
        viewabilityConfig={grid?gridVisibility:undefined}
        onScrollBeginDrag={()=>{restoreTile.current=restoreFocus.current=null;}}
        columnWrapperStyle={grid ? styles.grid : undefined}
        keyExtractor={(pl) => pl.id}
        ListHeaderComponent={controls}
        renderItem={({ item, index }) => index !== 0 ? row(item) : (
          <View onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (h > 0 && (h !== rowHeight || measured.key !== layoutKey)) setMeasured({ key: layoutKey, height: h });
          }}>{row(item, true)}</View>
        )}
        getItemLayout={(_, i) => ({ index: i, length: rowHeight, offset: headerHeight + rowHeight * i })}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: bottomInset + Math.max(0, scale - 1) * 44,
        }}
        initialNumToRender={grid ? 4 : 9}
        maxToRenderPerBatch={8}
        windowSize={4}
        updateCellsBatchingPeriod={24}
        removeClippedSubviews={false}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
        {...(Platform.OS === 'web' ? { tabIndex: 0 } : {})}
      />
      {sheet}
      {viewOpen&&<PickerSheet visible testID="playlist-view-options" wrapItems navigateChoices title={viewLabel}
        closeLabel={vi?'Đóng':'Close'} accent={palette.accent} onAccent={palette.onAccent}
        still={ambient.lowPower||ambient.reduceMotion||prefs.motionFx==='off'}
        items={viewItems} onPick={changeView} onClose={closeView}/>}
    </View>
  );
};

const styles = themedSheet(() => ({
  toolbar:{paddingVertical:4,alignItems:'flex-start'},
  viewControl:{maxWidth:'100%',minWidth:154},
  qualifier:{color:UI.text,fontWeight:'700'},
  row: { flexDirection: 'row', alignItems: 'center' },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 9, gap: 12 },
  caption: { flex: 1, minWidth: 0, justifyContent:'center' },
  grid: { gap: 12 },
  gridCaption: { marginTop: 7 },
  name: { color: UI.text, fontSize: 16, lineHeight: 21, fontWeight: '600' },
  smallName: { color: UI.text, fontSize: 14, lineHeight: 18, fontWeight: '600' },
  sub: { color: UI.text2, fontSize: 13, lineHeight: 17, marginTop: 2 },
  compactSub: { color: UI.text2, fontSize: 12, lineHeight: 15, marginTop: 1 },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  gridMore: { position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  gridDots: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.60)' },
}));
