import {canMeasure,foldHint,markBlock} from '../../services/home/foldDays';
import { fitInk } from '../../services/ui/signature';
import { pinChoices } from '../../services/home/playlistPins';
import { isFolderDoor } from '../../services/home/folderPins';
import { LocalLibrary } from '../../services/local/localLibrary';
import { useLocalLibrary } from '../local/LocalLibraryScreen';
import { useFolderPins } from './useFolderPins';
import { savedAlbums } from '../../services/home/savedAlbum';
import { MusicColorsEditor } from './MusicColorsEditor';
import { MusicSettings } from '../../theme/musicColors';
import { FeaturedCover } from './FeaturedCover';
import {useSpaces,useSpaceHold} from '../../services/spaces/runtime';
import {allowed} from '../../services/spaces/model';
import { coverStyle, coverStyles, homeFeature } from '../../services/home/homeFeature';
import { resumeOf } from '../../services/home/tasteSignals';
// The ⋯ sheet of Home — "Lối tắt & tuỳ chỉnh". Everything that customises Home lives here, out of
// the way of the music:
//  • Lối tắt: all twelve shortcuts. Tap one to open it; tap its pin to put it on Home (up to four —
//    choose which slot to replace).
//  • Các mục: show / hide each block, move it up / down (or hold ≡ and drag), unfold a folded one.
//  • Đầu trang & hiệu ứng: the name it greets, the line about your listening, mood tabs, the
//    aura behind the page (your music / accent / off), motion, and the accent colour.
//  • Kiểu có sẵn + reset.
// Keep changes local until Done.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Animated,
  Platform,
  ScrollView,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ACCENT_PRESETS } from '../../constants/preferences';
import { DISPLAY_SERIF, HOLYSIC_COLORS } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import {
  applyPreset,
  DEFAULT_HOME,
  DoorId,
  DOORS,
  HOME_BLOCKS,
  HOME_PRESETS,
  HomeHero,
  HomeLayout,
  moveBlock,
  moveBlockTo,
  isSourceDoor,pinnedLabels, pinDoor,
  toggleIn,
} from '../../services/home/homeLayout';
import { T as UI, themedSheet } from '../../theme/ui';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';
import { useDragReorder } from '../ui/useDragReorder';
import {useLegacySessionVisibility} from '../../services/playback/sessionShelf';
import { HomeEditorStore, useHomeEditorOpen } from './homeEditorStore';
import { doorTint } from './HomeParts';
import { useOpenDoor } from './useOpenDoor';

const BLOCK_ROW_H = 60;
const searchKey=(value:string)=>value.trim().toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
const PAGE=16;
/** the accent swatches offered here (the full set stays in Settings › Giao diện) */
const ACCENTS = ['dynamic', 'rose', 'violet', 'sky', 'emerald', 'amber'];

export const HomeEditor: React.FC = () => {
  const open = useHomeEditorOpen();
  const legacySessions=useLegacySessionVisibility();
  const { prefs, saveAppearance, playlists, downloads, palette, haptic, currentTrack, featuredAlbums, history, isOnline, isBlocked } = useHolySic();
  const openDoor = useOpenDoor();
  const insets = useSafeAreaInsets();
  const winW = useWindowDimensions().width;
  // narrow phones (SE 1st gen, 320 pt): segment labels without icons so they fit
  const narrow = winW < 360;
  const vi = prefs.language === 'vi';
  const [L, writeDraft] = useState<HomeLayout>(prefs.homeLayout || DEFAULT_HOME);
  const [kept,keep]=useState(false);
  const [keepFailed,setKeepFailed]=useState(false);
  const hint=React.useMemo(()=>open && !kept ? foldHint(L):undefined,[open,L,kept]);
  const [music,setMusic] = useState<MusicSettings | null>(null);
  const [accent, setAccent] = useState(prefs.accentColor);
  const [sources,setSources]=useState(false);
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(PAGE);
  const localState=useLocalLibrary();
  const folders=useFolderPins(open && (sources || L.doors.some(isFolderDoor)),localState);
  const [missing,setMissing]=useState(false);
  const [saving,setSaving]=useState(false);
  const busy=React.useRef(false);
  const [failed,setFailed]=useState(false);
  const [swap, setSwap] = useState<DoorId>();
  const [exit, setExit] = useState<DoorId | 'cancel'>();
  const [previous, setPrevious] = useState<HomeLayout>();
  const set = (next: HomeLayout) => {
    if (next === L) return;
    setMissing(false);
    setPrevious(L);
    writeDraft(next);
  };
  const albums=React.useMemo(()=>!open ? [] : !isOnline ? savedAlbums(downloads,isBlocked)
    : prefs.enabledModules.itunes ? featuredAlbums : [],[open,isOnline,downloads,isBlocked,prefs.enabledModules.itunes,featuredAlbums]);
  useSpaceHold(open);
  const space=useSpaces().result.item;
  const visual=allowed(space?.visual??{});
  const feature = open ? homeFeature(L,currentTrack,resumeOf(history)?.track,albums,isOnline,isBlocked) : null;
  const sample = feature?.kind === 'album' ? feature.album : feature?.track;
  // blocks: hold the grip and drag, or use the arrows (VoiceOver: adjustable up / down)
  const latest = React.useRef(L);
  latest.current = L;
  const drag = useDragReorder({
    count: L.order.length,
    rowH: BLOCK_ROW_H,
    orderKey: L.order.join(),
    onMove: (from, to) => set(moveBlockTo(latest.current, from, to)),
    haptic,
  });
  const initial = React.useRef(prefs);
  const [name, setName] = useState(prefs.profileName || '');
  useEffect(() => {
    if (!open) return;
    initial.current = prefs;
    keep(false);setKeepFailed(false);
    setName(prefs.profileName || '');
    writeDraft(prefs.homeLayout || DEFAULT_HOME);
    setMusic(null);setFailed(false);setSources(false);setMissing(false);setQuery('');setLimit(PAGE);
    setAccent(prefs.accentColor);
    setSwap(undefined);
    setExit(undefined);
    setPrevious(undefined);
    // Snapshot only on entry. Playback updates must not replace the draft.
  }, [open]);
  const changes = {
    ...(music && (music.musicBase !== initial.current.musicBase || music.musicColorMode !== initial.current.musicColorMode ||
      music.musicInfluence !== initial.current.musicInfluence) ? music : {}),
    ...(L !== (initial.current.homeLayout || DEFAULT_HOME) ? {homeLayout:L} : {}),
    ...(accent !== initial.current.accentColor ? {accentColor:accent} : {}),
    ...(name.trim() !== (initial.current.profileName || '') ? {profileName:name.trim().slice(0,24)} : {}),
  };
  const dirty = Object.keys(changes).length > 0;
  const leave = (target: DoorId | 'cancel') => {
    HomeEditorStore.close();
    if (target !== 'cancel') setTimeout(() => openDoor(target), Platform.OS === 'ios' ? 450 : 0);
  };
  const close = () => {
    if (busy.current)return;
    if (exit) { setExit(undefined); return; }
    if (swap) { setSwap(undefined); return; }
    if (dirty) setExit('cancel');
    else leave('cancel');
  };
  const done = async () => {
    if(busy.current)return;
    if(dirty){
      busy.current=true;
      setSaving(true);
      const added=L.doors.filter(isFolderDoor)
        .filter(id=>!initial.current.homeLayout?.doors.includes(id));
      const resolved=await Promise.all(added.map(id=>LocalLibrary.checkPin(id)));
      const unavailable=resolved.some(node=>!node);
      setMissing(unavailable);
      const ok=!unavailable && await saveAppearance(changes);
      busy.current=false;
      setSaving(false);
      if(!ok){setExit(undefined);setFailed(!unavailable);return;}
    }
    leave(exit ?? 'cancel');
  };
  // a row drag must not read as "swipe the sheet away" (iOS reports it on release)
  const dragEndAt = React.useRef(0);
  const dragging = drag.dragFrom !== null;
  useEffect(() => {
    if (!dragging) dragEndAt.current = Date.now();
  }, [dragging]);
  const canGestureClose = () => drag.dragFrom === null && Date.now() - dragEndAt.current > 900;

  const candidates=React.useMemo(()=>{
    const items:Record<string,{name:string;art?:string}>={};
    if(!open)return items;
    for(const [id,folder] of folders.index)
      if(sources || L.doors.includes(id))items[id]={name:folder.path};
    for(const [key,name] of pinChoices(playlists,vi))items[key]={name};
    if(!isOnline || prefs.enabledModules.itunes) {
      for(const a of albums)if(isSourceDoor('album:'+a.id))items['album:'+a.id]={name:a.title,art:a.artworkUrl};
      if(isOnline && currentTrack?.source==='itunes' && isSourceDoor('artist:'+currentTrack.artistId))
        items['artist:'+currentTrack.artistId]={name:currentTrack.artist};
    }
    return items;
  },[open,vi,playlists,albums,currentTrack,prefs.enabledModules.itunes,isOnline,folders.index,sources,L.doors]);
  const doorName = (x: DoorId) => {
    const d = DOORS.find((y) => y.id === x);
    if(d)return vi ? d.vi : d.en;
    if(isFolderDoor(x))return (vi?'Thư mục · ':'Folder · ')+(candidates[x]?.name ??
      (folders.loading?(vi?'Đang tìm…':'Checking…'):(vi?'Mất kết nối':'Unavailable')));
    const type=x.startsWith('artist:')?(vi?'Nghệ sĩ':'Artist'):x.startsWith('album:')?'Album':'Playlist';
    return type+' · '+(candidates[x]?.name || L.sourceLabels?.[x]?.name || (vi?'Mất kết nối':'Unavailable'));
  };
  const available=React.useMemo(()=>{
    if(!sources)return [];
    const q=searchKey(query);
    return Object.keys(candidates).filter(isSourceDoor).filter(id=>
      !L.doors.includes(id) && (!q || searchKey(candidates[id].name).includes(q)));
  },[sources,candidates,L.doors,query]);
  const togglePin = (id: DoorId, target?: DoorId) => {
    haptic('selection');
    if (!target && !L.doors.includes(id) && L.doors.length >= 4) {
      setSwap(id);
      return;
    }
    setSwap(undefined);
    const {sourceLabels,...next}=pinDoor(L,id,target).layout;
    set({...next,...pinnedLabels(next.doors,{...sourceLabels,...candidates})});
  };
  const openFeature = (id: DoorId) => dirty ? setExit(id) : leave(id);
  const selectedInk = fitInk(palette.onAccent,palette.accent);
  const choice = (title: string, press: () => void, selected = false) => (
    <Tap key={title} onPress={press} accessibilityRole="button" accessibilityState={{selected}}
      style={{ minHeight:44, paddingHorizontal:10, justifyContent:'center', borderRadius:12,
        backgroundColor:selected ? palette.accent : UI.surface('#29262e') }}>
      <Text style={{fontSize:14,fontWeight:'600',textAlign:'center',color:selected?selectedInk:UI.text}}>{title}</Text>
    </Tap>
  );
  const HEROES: { id: HomeHero; vi: string; en: string; icon: string }[] = [
    { id: 'aura', vi: 'Theo nhạc', en: 'Your music', icon: 'color-palette' },
    { id: 'accent', vi: 'Màu nhấn', en: 'Accent', icon: 'ellipse' },
    { id: 'calm', vi: 'Tắt', en: 'Off', icon: 'moon' },
  ];
  const tileW = Math.floor((winW - 32) / 4);

  const switchRow = (
    title: string,
    sub: string,
    value: boolean,
    onChange: (v: boolean) => void,
    first = false
  ) => (
    <>
      {!first && <View style={styles.sep} />}
      <View style={styles.row}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.rowTitle}>{title}</Text>
          <Text style={styles.rowSub}>{sub}</Text>
        </View>
        <Switch
          value={value}
          onValueChange={(v) => {
            haptic('selection');
            onChange(v);
          }}
          trackColor={{ true: palette.accent, false: UI.fg(0.18) }}
          accessibilityLabel={title}
        />
      </View>
    </>
  );

  return (
    <SheetModal
      visible={open}
      onClose={close}
      wrapTitle
      title={narrow ? (vi ? 'Trang chủ' : 'Home') : vi ? 'Lối tắt & tuỳ chỉnh' : 'Shortcuts & options'}
      action={!swap && !exit ? choice(vi ? 'Xong' : 'Done', done, true) : undefined}
      fontFamily={DISPLAY_SERIF}
      closeLabel={vi ? 'Hủy' : 'Cancel'}
      canGestureClose={canGestureClose}
    >
      {missing && <Text accessibilityRole="alert" style={{padding:14,color:UI.text}}>{vi?'Chưa lưu được ghim mới. Hãy kết nối lại thư mục hoặc bỏ ghim.':'New folder unavailable. Reconnect or unpin before saving.'}</Text>}
      {failed && <Text accessibilityRole="alert" style={{padding:14,color:UI.text}}>{vi?'Không lưu được. Bản nháp vẫn còn, hãy thử lại.':'Save failed. Draft retained. Try again.'}</Text>}
      {saving ? <Text style={{padding:20,color:UI.text}}>{vi?'Đang lưu…':'Saving…'}</Text> : exit ? (
        <View style={{padding:20,gap:12}}>
          <Text style={{color:UI.text,fontSize:18,fontWeight:'600'}}>{vi?'Lưu thay đổi trang chủ?':'Save Home changes?'}</Text>
          {choice(vi?'Lưu':'Save', done, true)}
          {choice(vi?'Bỏ thay đổi':'Discard changes', () => leave(exit))}
          {choice(vi?'Tiếp tục chỉnh':'Keep editing', () => setExit(undefined))}
        </View>
      ) : swap ? (
        <ScrollView contentContainerStyle={{padding:20,gap:12}}>
          <Text style={{color:UI.text,fontSize:18,fontWeight:'600'}}>{vi?`Thay mục nào bằng “${doorName(swap)}”?`:`Replace a shortcut with “${doorName(swap)}”`}</Text>
          {L.doors.map((id,i) => choice((i+1)+'. '+doorName(id), () => togglePin(swap,id)))}
          {choice(vi?'Hủy':'Cancel', () => setSwap(undefined))}
        </ScrollView>
      ) : <ScrollView
        scrollEnabled={drag.dragFrom === null}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.label}>{vi?'KIỂU BÌA CHÍNH':'FEATURED COVER'}</Text>
        {space&&(visual.homeCover||visual.preferAlbum)&&<Text style={styles.label}>
          {vi?'Bạn đang sửa bản chung. Bìa hiện theo '+space.name+'.':'Editing defaults. The active cover follows '+space.name+'.'}
        </Text>}
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <FeaturedCover vi={vi} size={L.coverSize} onQueue={feature?.kind==='album' && currentTrack && (!isOnline || prefs.enabledModules.itunes) ? ()=>{} : undefined} mode={coverStyle(L.coverStyle)} uri={sample?.artworkUrl || ''}
            label={vi?'Xem thử':'Preview'} title={sample?.title || 'HolySic'}
            artist={sample?.artist || (vi?'Nhạc của bạn':'Your music')} replay={feature?.kind !== 'album'}/>
        </View>
        <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'center',gap:6,paddingHorizontal:10}}>
          {coverStyles.map((id,i)=>choice((vi?['Điện ảnh','Đĩa than','Tạp chí','Gọn']:['Cinema','Vinyl','Editorial','Compact'])[i],
            () => set({...L,coverStyle:id}), coverStyle(L.coverStyle)===id))}
        </View>
        {!narrow && L.coverStyle!=='compact' && <View style={{flexDirection:'row',justifyContent:'center',flexWrap:'wrap',gap:6,marginTop:10}}>
          {(['low','medium','high'] as const).map((size,i)=>choice((vi?['Thấp','Vừa','Cao']:['Low','Medium','High'])[i],
            ()=>set({...L,coverSize:size}),(L.coverSize??'medium')===size))}
        </View>}
        {narrow && <Text style={styles.label}>{vi?'Màn hình hẹp dùng kiểu Gọn tạm thời.':'Compact is used on narrow screens.'}</Text>}
        <View style={{marginHorizontal:16,marginTop:10}}>
          {switchRow(vi?'Nghe tiếp':'Continue listening',
            L.hidden.includes('resume')||L.folded.includes('resume')
              ?(vi?'Hiện khi Bìa chính được bật và mở rộng.':'Visible when the featured cover is enabled and expanded.')
              :(vi?'Hiện các phiên đã cất dưới bìa chính.':'Show saved sessions below the featured cover.'),
            L.showSessions??legacySessions,v=>set({...L,showSessions:v}),true)}
        </View>
        {previous && choice(vi?'Hoàn tác thay đổi bố cục':'Undo layout change',()=>{writeDraft(previous);setPrevious(undefined);})}
        <Text style={styles.label}>
          {vi ? `LỐI TẮT · ĐÃ GHIM ${L.doors.length}/4` : `SHORTCUTS · ${L.doors.length}/4 PINNED`}
        </Text>
        <View style={{paddingHorizontal:16,gap:8,marginBottom:14}}>
          {L.doors.map((id,i)=><View key={id} style={{gap:4}}>
            <Text style={{color:UI.text,fontWeight:'600'}}>{i+1}. {doorName(id)}</Text>
            <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
              {i>0 && choice(vi?'Lên':'Move up',()=>{
                const doors=L.doors.slice();doors.splice(i,1);doors.splice(i-1,0,id);set({...L,doors});
              })}
              {choice(vi?'Bỏ ghim':'Unpin',()=>togglePin(id))}
            </View>
          </View>)}
          {choice(sources?(vi?'Thu gọn':'Collapse'):(vi?'Ghim nguồn nhạc':'Pin music source'),()=>setSources(!sources))}
          {(sources || L.doors.some(isFolderDoor)) && <>
            {folders.loading ? <Text accessibilityLiveRegion="polite" style={{color:UI.text3}}>{vi?'Đang kiểm tra thư mục…':'Checking folders…'}</Text>
              : (folders.failed || missing || L.doors.some(id=>isFolderDoor(id) && !folders.index.has(id))) && <>
                <Text style={{color:UI.text3}}>{vi?'Chưa tìm thấy thư mục. Kiểm tra lại quyền truy cập rồi thử lại.':'Folder unavailable. Check access and retry.'}</Text>
                {choice(vi?'Kết nối lại thư mục':'Reconnect folders',()=>{setMissing(false);void LocalLibrary.scan();})}
              </>}
          </>}
          {sources && <>
            <TextInput value={query} onChangeText={text=>{setQuery(text);setLimit(PAGE);}}
              accessibilityLabel={vi?'Tìm nguồn nhạc':'Search music sources'}
              placeholder={vi?'Tìm tên hoặc đường dẫn':'Search name or path'} placeholderTextColor={UI.text3}
              autoCorrect={false} clearButtonMode="while-editing"
              style={{minHeight:44,paddingHorizontal:12,borderRadius:12,color:UI.text,backgroundColor:UI.surface('#29262e')}}/>
            {Platform.OS==='web' && folders.index.size>0 && <Text style={{color:UI.text3}}>
              {vi?'Thư mục trên web chỉ tồn tại trong phiên này.':'Web folders are available for this session only.'}
            </Text>}
            {available.slice(0,limit).map(id=><View key={id}>{choice(doorName(id),()=>togglePin(id))}</View>)}
            {available.length>limit && choice(vi?'Xem thêm nguồn':'More sources',()=>setLimit(limit+PAGE))}
            {!available.length && !folders.loading && <Text style={{color:UI.text3}}>{vi?'Không có nguồn phù hợp để ghim.':'No matching sources to pin.'}</Text>}
          </>}
        </View>
        <View style={styles.feat}>
          {DOORS.map((d) => {
            const at = L.doors.indexOf(d.id);
            const pinned = at >= 0;
            const label = vi ? d.vi : d.en;
            return (
              <View key={d.id} style={[styles.featItem, { width: tileW }]}>
                <Tap
                  onPress={() => openFeature(d.id)}
                  onLongPress={() => togglePin(d.id)}
                  style={styles.featTap}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityHint={vi ? 'Mở. Giữ lâu để ghim' : 'Opens. Hold to pin'}
                >
                  <View
                    style={[
                      styles.featIcon,
                      pinned && {
                        borderColor: palette.accent,
                        backgroundColor: palette.accent + '1A',
                      },
                    ]}
                  >
                    <Ionicons name={d.icon as any} size={21} color={doorTint(d.tint)} />
                  </View>
                  <Text numberOfLines={1} style={[styles.featText, pinned && { color: UI.text }]}>
                    {label}
                  </Text>
                </Tap>
                <Tap
                  feedback="opacity"
                  onPress={() => togglePin(d.id)}
                  hitSlop={8}
                  style={[
                    styles.pin,
                    { left: tileW / 2 + 12 },
                    pinned && { backgroundColor: palette.accent, borderColor: palette.accent },
                  ]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: pinned }}
                  accessibilityLabel={vi ? `Ghim ${label} ra trang chủ` : `Pin ${label} to Home`}
                >
                  {pinned ? (
                    <Text style={[styles.pinNum, { color: selectedInk }]}>{at + 1}</Text>
                  ) : (
                    <Ionicons name="pin-outline" size={11} color={UI.text3} />
                  )}
                </Tap>
              </View>
            );
          })}
        </View>
        <Text style={styles.hint}>
          {vi
            ? 'Chạm để mở. Chạm ghim (hoặc giữ lâu) để đưa ra trang chủ, tối đa 4 — khi đủ chỗ, chọn ô muốn thay. Bỏ ghim hết thì hàng lối tắt biến mất.'
            : 'Tap to open. Tap the pin (or hold) to put it on Home, up to 4 — choose which slot to replace when full. Unpin all and the row disappears.'}
        </Text>

        {/* ── blocks ── */}
        <Text style={styles.label}>{vi ? 'CÁC MỤC TRÊN TRANG CHỦ' : 'BLOCKS ON HOME'}</Text>
        {hint && <View testID="home-fold-offer" style={{paddingHorizontal:20,marginBottom:12,gap:4}}>
          <Text style={{fontSize:16,lineHeight:23,color:UI.text}}>{vi
            ? `Bạn đã xem “${hint.vi}” ít nhất 10 ngày trong 28 ngày qua mà chưa mở. Thu gọn mục này?`
            : `You’ve seen “${hint.en}” on at least 10 of the last 28 days without opening it. Fold it?`}</Text>
          <View style={{flexDirection:'row',flexWrap:'wrap',gap:18}}>
            <Tap accessibilityRole="button" style={{justifyContent:'center',minHeight:44}}
              onPress={()=>set({...L,folded:toggleIn(L.folded,hint.id,true)})}>
              <Text style={{fontSize:16,fontWeight:'600',color:fitInk(palette.accent,UI.bg)}}>{vi?'Thu gọn':'Fold'}</Text>
            </Tap>
            <Tap accessibilityRole="button" style={{justifyContent:'center',minHeight:44}}
              accessibilityHint={vi?'Không hỏi lại trong 30 ngày':'Do not ask for 30 days'}
              onPress={()=>markBlock(hint.id,'keep')?keep(true):setKeepFailed(true)}>
              <Text style={{fontSize:16,color:UI.text2}}>{vi?'Để nguyên':'Keep as is'}</Text>
            </Tap>
          </View>
          {keepFailed && <Text accessibilityRole="alert" style={{color:UI.text}}>{vi?'Không lưu được. Hãy thử lại.':'Could not save. Try again.'}</Text>}
        </View>}
        <View style={styles.card}>
          {L.order.map((id, i) => {
            const b = HOME_BLOCKS.find((x) => x.id === id);
            if (!b) return null; // never expected: the layout is normalised on load and restore
            const hidden = L.hidden.includes(id);
            const folded = L.folded.includes(id);
            return (
              <Animated.View
                key={id}
                style={[
                  styles.blockRow,
                  i > 0 && styles.blockSep,
                  drag.dragFrom === i && [
                    styles.blockLifted,
                    { borderColor: palette.accent + '66', borderTopColor: palette.accent + '66' },
                  ],
                  drag.rowStyle(i),
                ]}
              >
                {/* the grip */}
                <View
                  {...drag.grip(i)}
                  style={styles.grip}
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel={
                    vi ? `${b.vi}: kéo để đổi thứ tự` : `${b.en}: drag to reorder`
                  }
                  accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                  onAccessibilityAction={(e) => {
                    haptic('selection');
                    set(moveBlock(L, id, e.nativeEvent.actionName === 'increment' ? -1 : 1));
                  }}
                >
                  <Ionicons
                    name="reorder-three"
                    size={21}
                    color={drag.dragFrom === i ? palette.accent : UI.text3}
                  />
                </View>
                <Tap
                  feedback="opacity"
                  disabled={!folded || hidden}
                  onPress={() => {
                    haptic('selection');
                    set({ ...L, folded: toggleIn(L.folded, id, false) });
                  }}
                  style={[styles.blockText, hidden && { opacity: 0.45 }]}
                >
                  <Text numberOfLines={1} style={styles.rowTitle}>
                    {vi ? b.vi : b.en}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.rowSub, folded && !hidden && { color: palette.accent }]}
                  >
                    {hidden
                      ? vi
                        ? 'Đang ẩn'
                        : 'Hidden'
                      : folded
                        ? vi
                          ? 'Đang thu gọn · chạm để mở'
                          : 'Folded · tap to open'
                        : vi
                          ? b.descVi
                          : b.descEn}
                  </Text>
                </Tap>
                <Tap
                  feedback="opacity"
                  disabled={i === 0}
                  onPress={() => {
                    haptic('selection');
                    set(moveBlock(L, id, -1));
                  }}
                  style={[styles.mv, i === 0 && { opacity: 0.3 }]}
                  hitSlop={4}
                  accessibilityLabel={vi ? `Đưa ${b.vi} lên` : `Move ${b.en} up`}
                >
                  <Ionicons name="chevron-up" size={16} color={UI.text2} />
                </Tap>
                <Tap
                  feedback="opacity"
                  disabled={i === L.order.length - 1}
                  onPress={() => {
                    haptic('selection');
                    set(moveBlock(L, id, 1));
                  }}
                  style={[styles.mv, i === L.order.length - 1 && { opacity: 0.3 }]}
                  hitSlop={4}
                  accessibilityLabel={vi ? `Đưa ${b.vi} xuống` : `Move ${b.en} down`}
                >
                  <Ionicons name="chevron-down" size={16} color={UI.text2} />
                </Tap>
                <Switch
                  value={!hidden}
                  onValueChange={(v) => {
                    haptic('selection');
                    set({ ...L, hidden: toggleIn(L.hidden, id, !v) });
                  }}
                  trackColor={{ true: palette.accent, false: UI.fg(0.18) }}
                  style={styles.blockSwitch}
                  accessibilityLabel={vi ? b.vi : b.en}
                />
              </Animated.View>
            );
          })}
        </View>
        <Text style={styles.hint}>
          {vi
            ? 'Mục nào chưa đủ dữ liệu nghe sẽ tự ẩn, kể cả khi đang bật. Chạm tiêu đề một mục trên trang chủ để thu gọn nó.'
            : 'A block without enough listening data stays hidden even when on. Tap a block’s title on Home to fold it.'}
        </Text>

        <Text style={styles.label}>{vi ? 'CHỌN NHANH' : 'QUICK PICKS'}</Text>
        <View style={styles.card}>
          <Tap accessibilityRole="switch" accessibilityState={{checked:!!L.habits}} aria-checked={!!L.habits}
            accessibilityLabel={vi?'Theo thói quen':'Use listening habits'} feedback="opacity"
            style={[styles.row,{minHeight:52}]} onPress={()=>{haptic('selection');set({...L,habits:!L.habits})}}>
            <View style={{flex:1,minWidth:0}}>
              <Text style={styles.rowTitle}>{vi?'Theo thói quen':'Use listening habits'}</Text>
              <Text style={[styles.rowSub,{color:UI.text2}]}>{canMeasure()
                ? (vi?'Xen bài quen theo giờ và gợi ý thu gọn mục ít mở. Lịch sử nghe và số ngày xem từng mục chỉ ở trên máy, trong 28 ngày.':
                  'Mix in familiar songs by time and suggest folding rarely opened sections. Listening and section days stay on this device for 28 days.')
                : (vi?'Xen bài quen theo giờ. Chỉ dùng lịch sử trên máy trong 28 ngày qua.':
                  'Mix in songs by time of day. Uses the last 28 days on this device only.')}</Text>
            </View>
            <View pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              <Switch disabled={Platform.OS==='web'} focusable={false} value={!!L.habits}
                trackColor={{true:palette.accent,false:UI.fg(.18)}}/>
            </View>
          </Tap>
        </View>

        {/* ── top of the page & effects ── */}
        <Text style={styles.label}>
          {vi ? 'ĐẦU TRANG & HIỆU ỨNG' : 'TOP OF THE PAGE & EFFECTS'}
        </Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.rowTitle}>{vi ? 'Tên để chào' : 'Name to greet'}</Text>
              <Text style={styles.rowSub}>
                {vi ? 'Trống thì chỉ chào theo giờ' : 'Leave empty for a plain greeting'}
              </Text>
            </View>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder={vi ? 'Tên bạn' : 'Your name'}
              placeholderTextColor={UI.text3}
              maxLength={24}
              returnKeyType="done"
              style={styles.nameInput}
            />
          </View>
          {switchRow(
            vi ? 'Câu về thói quen nghe' : 'Your listening line',
            vi
              ? '“Tuần này bạn nghe … nhiều nhất” — chỉ khi đủ dữ liệu'
              : '“This week you played … the most” — only with enough data',
            L.insight,
            (v) => set({ ...L, insight: v })
          )}
          {switchRow(
            vi ? 'Tab tâm trạng' : 'Mood tabs',
            vi
              ? 'V-Pop, Thư giãn, Tập trung… dưới lời chào'
              : 'V-Pop, Chill, Focus… under the greeting',
            L.moods,
            (v) => set({ ...L, moods: v })
          )}
          <View style={styles.sep} />
          <Text style={[styles.rowTitle, { marginTop: 12 }]}>
            {vi ? 'Nền màu sau đầu trang' : 'Aura behind the top'}
          </Text>
          <Text style={styles.rowSub}>
            {vi
              ? 'Theo nhạc: màu từ bài đang phát, hoặc từ những bài bạn nghe nhiều'
              : 'Your music: colours of what’s playing, or of what you play most'}
          </Text>
          <View style={styles.seg}>
            {HEROES.map((h) => {
              const on = L.hero === h.id;
              return (
                <Tap
                  key={h.id}
                  onPress={() => {
                    haptic('selection');
                    set({ ...L, hero: h.id });
                  }}
                  style={[styles.segBtn, on && { backgroundColor: UI.fg(0.14) }]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                >
                  {!narrow && (
                    <Ionicons
                      name={h.icon as any}
                      size={14}
                      color={on ? palette.accent : UI.text3}
                    />
                  )}
                  <Text numberOfLines={1} style={[styles.segText, on && { color: UI.text }]}>
                    {vi ? h.vi : h.en}
                  </Text>
                </Tap>
              );
            })}
          </View>
          {switchRow(
            vi ? 'Chuyển động' : 'Motion',
            vi
              ? 'Nền trôi chậm, các mục hiện dần khi cuộn · tự tắt khi bật Giảm chuyển động'
              : 'Slow drift, blocks ease in as you scroll · off with Reduce Motion',
            L.motion,
            (v) => set({ ...L, motion: v })
          )}
          <View style={styles.sep} />
          <MusicColorsEditor key={String(open)} value={music ?? initial.current} accent={accent} vi={vi} onChange={setMusic} embedded />
          <Text style={[styles.rowTitle, { marginTop: 12 }]}>{vi ? 'Màu nhấn' : 'Accent'}</Text>
          <View style={styles.acc}>
            {ACCENTS.map((k) => ACCENT_PRESETS.find((a) => a.id === k)!)
              .filter(Boolean)
              .map((a) => {
                const on = accent === a.color;
                return (
                  <Tap
                    key={a.id}
                    onPress={() => {
                      haptic('selection');
                      setAccent(a.color);
                    }}
                    style={[
                      styles.swatch,
                      {
                        backgroundColor: a.color === 'dynamic' ? UI.surface('#2A2A36') : a.color,
                      },
                      on && styles.swatchOn,
                    ]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={a.color==='dynamic' && (music??prefs).musicColorMode!=='legacy' ? (vi?'Mặc định':'Default') : vi ? a.vi : a.en}
                  >
                    {a.color === 'dynamic' && (
                      <Ionicons name="color-palette" size={15} color={UI.text} />
                    )}
                  </Tap>
                );
              })}
          </View>
          <Text style={[styles.rowSub, { marginBottom: 12 }]}>
            {(music??prefs).musicColorMode!=='legacy' ? (vi?'Ô đầu dùng màu mặc định. Chế độ Theo nhạc ưu tiên bìa.':'First swatch uses the default. Artwork mode prioritizes the cover.') : vi
              ? 'Ô đầu là “Theo bìa”. Thêm màu trong Cài đặt › Giao diện.'
              : 'The first one follows the artwork. More in Settings › Look.'}
          </Text>
        </View>

        {/* ── ready-made layouts ── */}
        <Text style={styles.label}>{vi ? 'KIỂU CÓ SẴN' : 'START FROM'}</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.presetRow}
        >
          {HOME_PRESETS.map((p) => (
            <Tap
              key={p.id}
              onPress={() => {
                haptic('light');
                set(applyPreset(L, p.id));
              }}
              style={styles.preset}
              accessibilityLabel={vi ? p.vi : p.en}
            >
              <View style={[styles.presetIcon, { backgroundColor: palette.accent + '22' }]}>
                <Ionicons name={p.icon as any} size={17} color={palette.accent} />
              </View>
              <Text numberOfLines={1} style={styles.presetName}>
                {vi ? p.vi : p.en}
              </Text>
              <Text numberOfLines={2} style={styles.presetDesc}>
                {vi ? p.descVi : p.descEn}
              </Text>
            </Tap>
          ))}
        </ScrollView>

        <Tap
          onPress={() => {
            haptic('medium');
            set(DEFAULT_HOME);
          }}
          style={styles.reset}
        >
          <Ionicons name="refresh" size={15} color={HOLYSIC_COLORS.roseLike} />
          <Text style={styles.resetText}>{vi ? 'Khôi phục mặc định' : 'Reset to default'}</Text>
        </Tap>
      </ScrollView>}
    </SheetModal>
  );
};

const styles = themedSheet(() => ({
  label: {
    color: UI.text3,
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginTop: 22,
    marginBottom: 10,
    marginHorizontal: 20,
  },
  card: {
    marginHorizontal: 16,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: UI.fg(0.05),
    borderWidth: 1,
    borderColor: UI.fg(0.07),
  },
  feat: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16, rowGap: 14 },
  featItem: { alignItems: 'center' },
  featTap: { alignItems: 'center', gap: 7, width: '100%', paddingTop: 4 },
  featIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.05),
  },
  featText: { color: UI.text2, fontSize: 11.5, fontWeight: '600', maxWidth: '94%' },
  pin: {
    position: 'absolute',
    top: 0,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: UI.fg(0.16),
    backgroundColor: UI.surface('#1A1714'),
  },
  pinNum: { fontSize: 11, fontWeight: '900' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  rowTitle: { color: UI.text, fontSize: 15, fontWeight: '700' },
  rowSub: { color: UI.text3, fontSize: 12.5, marginTop: 2 },
  sep: { height: 1, backgroundColor: UI.fg(0.07) },
  seg: {
    flexDirection: 'row',
    gap: 4,
    padding: 3,
    borderRadius: 12,
    backgroundColor: UI.fg(0.06),
    marginTop: 10,
    marginBottom: 12,
  },
  segBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    borderRadius: 9,
    paddingHorizontal: 4,
  },
  segText: { color: UI.text3, fontSize: 12.5, fontWeight: '700', flexShrink: 1 },
  acc: { flexDirection: 'row', gap: 10, paddingTop: 10, paddingBottom: 8 },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchOn: { borderColor: UI.fg(1), borderWidth: 3 },
  nameInput: {
    width: 120,
    height: 36,
    borderRadius: 10,
    paddingHorizontal: 10,
    backgroundColor: UI.fg(0.08),
    color: UI.text,
    fontSize: 15,
  },
  blockRow: {
    height: BLOCK_ROW_H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: 'transparent',
    marginHorizontal: -8,
    paddingHorizontal: 8,
  },
  blockSep: { borderTopColor: UI.fg(0.07) },
  blockLifted: {
    borderRadius: 14,
    backgroundColor: UI.surface('#1C1A24'),
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  grip: {
    width: 34,
    height: BLOCK_ROW_H,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
  },
  blockText: { flex: 1, minWidth: 0, justifyContent: 'center', height: BLOCK_ROW_H },
  mv: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.06),
  },
  blockSwitch: { marginLeft: 6 },
  hint: { color: UI.text3, fontSize: 12, marginHorizontal: 20, marginTop: 8, lineHeight: 17 },
  presetRow: { paddingHorizontal: 16, gap: 10 },
  preset: {
    width: 138,
    padding: 12,
    borderRadius: 16,
    backgroundColor: UI.fg(0.05),
    borderWidth: 1,
    borderColor: UI.fg(0.07),
  },
  presetIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  presetName: { color: UI.text, fontSize: 14, fontWeight: '700' },
  presetDesc: { color: UI.text3, fontSize: 12, marginTop: 2, lineHeight: 16 },
  reset: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 24,
    marginHorizontal: 16,
    height: 46,
    borderRadius: 14,
    backgroundColor: UI.fg(0.05),
  },
  resetText: { color: HOLYSIC_COLORS.roseLike, fontSize: 15, fontWeight: '700' },
}));
