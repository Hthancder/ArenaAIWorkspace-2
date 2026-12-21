// One set of actions for every Library playlist, including the All and Search rails.
// The sheet is shared by the visible surface, never mounted once per virtualized row.
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, LayoutAnimation, Platform, ScrollView, Text, View, useWindowDimensions, StyleSheet } from 'react-native';
import { resolveFontFamily } from '../../constants/theme';
import { useHolySic } from '../../context/HolySicContext';
import { aiDjEntryTicket, useAiDjEntries, withAiDjEntry } from '../../services/ai-dj/entryVisibility';
import { pickAiDjItem } from '../../services/ai-dj/itemPicker';
import { askAiDjAboutPlaylist } from '../../services/ai-dj/itemPickerActions';
import { shuffledTracks } from '../../services/library/listeningQueue';
import { TagStore } from '../../services/library/tags';
import { T as UI, themedSheet } from '../../theme/ui';
import type { DownloadedTrackMeta, Playlist } from '../../types/music';
import {PlaylistJacket} from './PlaylistJacket';
import {PlaylistHomeSheet,homeOption} from '../home/PlaylistHomeSheet';
import {useListeningAvailability} from './ListeningSet';
import { openTagSheet } from '../tags/TagSheet';
import { nativeMenuAvailable, type MenuItem } from '../ui/NativeMenu';
import { SheetModal } from '../ui/SheetModal';
import { swipedRecently } from '../ui/SwipeRow';
import { Tap, type TapProps } from '../ui/Tap';
import { openPlaylistEditor } from './PlaylistEditor';

export function PlaylistArtwork({pl, size, radius, downloads}:{
  pl: Playlist; size: number; radius: number; downloads: Record<string,DownloadedTrackMeta>;
}) {
  const artStyle = {width: size, height: size, borderRadius: radius};
  return (
    <View style={{width: size, height: size}}>
      <PlaylistJacket pl={pl} downloads={downloads} style={artStyle}/>
      {pl.pinnedAt || pl.chartSource ? (
        <View style={styles.badges}>
          {pl.pinnedAt ? <Ionicons name="pin" size={12} color="#FFFFFF" /> : null}
          {pl.chartSource ? <Ionicons name="sync" size={12} color="#FCD34D" /> : null}
        </View>
      ) : null}
    </View>
  );
}

const symbols: Record<string, keyof typeof Ionicons.glyphMap> = {
  home:'home-outline', play: 'play', shuffle: 'shuffle', pin: 'pin-outline', open: 'musical-notes-outline',
  'ask-dj': 'chatbubble-outline', edit: 'pencil', cover: 'image-outline',
  tags: 'pricetag-outline', delete: 'trash-outline',
};

const sameList = (a: Playlist, b: Playlist) =>
  a.id === b.id && a.createdAt === b.createdAt && a.isSystem === b.isSystem;

export function usePlaylistMenu() {
  const { prefs, playlists, downloads, isOnline, showToast, playTrack, openCollection, deletePlaylist, togglePinPlaylist, ambient } = useHolySic();
  const vi = prefs.language === 'vi';
  const djEntries = useAiDjEntries();
  const allowed=useListeningAvailability();
  const starting=useRef(false);
  const [home,setHome]=useState<Playlist>();
  const [target, setTarget] = useState<Playlist | null>(null);
  const [managing,setManaging]=useState(false);
  const manageRef=useRef<View>(null), closeRef=useRef<View>(null);
  const {height,width,fontScale}=useWindowDimensions();
  const short=height<365;
  const split=short&&width>=515&&fontScale<=1.25;
  const active = target && playlists.find(p => sameList(p, target));
  const openId=active?.id, openCreated=active?.createdAt;
  useEffect(()=>{
    if(Platform.OS!=='web'||!openId)return;
    const frame=requestAnimationFrame(()=>closeRef.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[openId,openCreated]);
  const latest = useRef<Playlist[]>(playlists);
  const heldTouch = useRef<string | null>(null);
  React.useLayoutEffect(() => {
    latest.current = playlists;
    return () => { latest.current = []; };
  }, [playlists]);
  useEffect(() => {
    if (target && !active) setTarget(null);
  }, [target, active]);

  const isCurrent = (pl: Playlist) => latest.current.some(p => sameList(p, pl) && p.name === pl.name);
  const afterDismiss = (pl: Playlist, fn: () => void) => {
    // Give UIKit's dismiss animation time to finish. Web has no native transition to wait for.
    setTimeout(() => { if (isCurrent(pl)) fn(); }, Platform.OS === 'web' ? 0 : 350);
  };
  const animate = () => {
    if (Platform.OS !== 'web' && !ambient.reduceMotion && !ambient.lowPower)
      LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
  };

  const menuFor = (pl: Playlist): MenuItem[] => [
    {
      id: 'play',
      title: vi ? 'Phát' : 'Play',
      icon: 'play.fill',
      disabled: !pl.tracks.length,
      section: 0,
    },
    {
      id: 'shuffle',
      title: vi ? 'Trộn bài' : 'Shuffle',
      icon: 'shuffle',
      disabled: !pl.tracks.length,
      section: 0,
    },
    {
      id: 'pin',
      title: pl.pinnedAt ? (vi ? 'Bỏ ghim' : 'Unpin') : vi ? 'Ghim lên đầu' : 'Pin to Top',
      icon: pl.pinnedAt ? 'pin.slash' : 'pin',
      section: 1,
    },
    {
      id: 'open',
      title: vi ? 'Mở playlist' : 'Open Playlist',
      icon: 'music.note.list',
      section: 1,
    },
    ...homeOption(pl,vi,prefs.homeLayout?.doors),
    ...(djEntries && pickAiDjItem('playlist', pl.name) ? [{
      id: 'ask-dj', title: vi ? 'Hỏi DJ về playlist này' : 'Ask DJ about this playlist',
      icon: 'bubble.left', section: 1,
    }] : []),
    ...(pl.isSystem
      ? []
      : [
          {
            id: 'edit',
            title: vi ? 'Sửa playlist…' : 'Edit Playlist…',
            subtitle: vi ? 'Tên, người tạo, thứ tự' : 'Name, creator, order',
            icon: 'pencil',
            section: 1,
          },
          { id: 'cover', title: vi ? 'Đổi ảnh bìa…' : 'Change Cover…', icon: 'photo', section: 1 },
          {
            id: 'tags',
            title: vi ? 'Gắn thẻ…' : 'Tags…',
            subtitle:
              TagStore.tagsOfPlaylist(pl.id)
                .map((t) => t.name)
                .join(' · ') || undefined,
            icon: 'tag',
            section: 1,
          },
          {
            id: 'delete',
            title: vi ? 'Xoá playlist' : 'Delete Playlist',
            icon: 'trash',
            destructive: true,
            section: 2,
          },
        ]),
  ];

  const onMenu = (pl: Playlist, id: string) => {
    // A native menu can outlive its source row while another tab edits it.
    // Never apply a stale action to a different playlist or expose a disabled command.
    if (!isCurrent(pl) || !menuFor(pl).some(item => item.id === id && !item.disabled)) return;
    if (id === 'ask-dj') {
      const ticket = aiDjEntryTicket();
      afterDismiss(pl, () => void withAiDjEntry(() => {
        if (isCurrent(pl)) askAiDjAboutPlaylist(pl.id, pl.name);
      }, ticket));
    } else if(id==='home'){
      afterDismiss(pl,()=>setHome(pl));
    } else if (id==='play'||id==='shuffle') {
      if(starting.current)return;
      const live=latest.current.find(p=>sameList(p,pl));
      if(!live||live.updatedAt!==pl.updatedAt)return;
      const rows=live.tracks.filter(t=>allowed(t,isOnline));
      if(!rows.length){showToast(vi?'Chưa có bài nào phát được.':'No tracks available to play.');return;}
      const list=id==='shuffle'?shuffledTracks(rows):rows;
      starting.current=true;
      void playTrack(list[0],list,0,undefined,pl.id,'collection').finally(()=>{starting.current=false;});
    } else if (id === 'pin') {
      animate();
      togglePinPlaylist(pl.id, pl);
    } else if (id === 'open') openCollection({ kind: 'playlist', playlistId: pl.id });
    else if (id === 'edit') afterDismiss(pl, () => openPlaylistEditor(pl.id));
    else if (id === 'cover') afterDismiss(pl, () => openPlaylistEditor(pl.id, 'cover'));
    else if (id === 'tags')
      afterDismiss(pl, () => openTagSheet({ kind: 'playlist', playlistId: pl.id, name: pl.name }));
    else if (id === 'delete' && !pl.isSystem) {
      const question = vi ? `Xoá playlist “${pl.name}”?` : `Delete “${pl.name}”?`;
      const warning = vi ? 'Không thể hoàn tác.' : 'This can’t be undone.';
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.confirm(question + '\n' + warning)) {
          deletePlaylist(pl.id, pl);
        }
      } else {
        afterDismiss(pl, () => Alert.alert(question, warning, [
          { text: vi ? 'Huỷ' : 'Cancel', style: 'cancel' },
          { text: vi ? 'Xoá' : 'Delete', style: 'destructive', onPress: () => deletePlaylist(pl.id, pl) },
        ]));
      }
    }
  };

  const interactions = (pl: Playlist) => {
    const label = vi ? `Tuỳ chọn: ${pl.name}` : `Options: ${pl.name}`;
    const showOptions = () => {
      if (swipedRecently() || !isCurrent(pl)) return;
      if (Platform.OS !== 'web') Keyboard.dismiss();
      setManaging(false);
      setTarget(pl);
    };
    const pressProps: TapProps = {
      onPress: () => {
        if (!target && !swipedRecently() && isCurrent(pl))
          openCollection({kind:'playlist', playlistId:pl.id});
      },
      // On iOS UIKit owns the long press; the noop only suppresses the trailing tap.
      onLongPress: nativeMenuAvailable ? () => {} : e => {
        if (Platform.OS === 'web' && e.nativeEvent.touches?.length) heldTouch.current = pl.id;
        showOptions();
      },
      accessibilityRole: 'button',
      accessibilityHint: vi ? 'Nhấn giữ để mở tuỳ chọn playlist' : 'Hold for playlist options',
      accessibilityActions: [{name:'options', label}],
      onAccessibilityAction: e => { if (e.nativeEvent.actionName === 'options') showOptions(); },
      ...(Platform.OS === 'web' ? {
        // The synthetic mouse click following a touch is hit-tested *again*.
        // It can land on Edit (or even Delete) in the newly visible sheet.
        // Consume that release, not the user's next real tap, with no time window.
        onTouchStart: () => { heldTouch.current = null; },
        onTouchCancel: () => { heldTouch.current = null; },
        onTouchEnd: e => {
          if (heldTouch.current === pl.id) e.preventDefault();
          heldTouch.current = null;
        },
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return;
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) showOptions();
        },
        onContextMenu: (e: React.MouseEvent) => {
          // Pressable already consumes a touch-generated contextmenu and owns that timer.
          if (e.defaultPrevented) return;
          e.preventDefault();
          e.stopPropagation();
          showOptions();
        },
      } : {}),
    };
    const onSelect = (id: string) => onMenu(pl, id);
    return {
      pressProps, showOptions, label, onSelect,
      nativeProps: {
        onSelect,
        items:nativeMenuAvailable?nativePlaylistItems(menuFor(pl),vi):[],
      },
    };
  };

  const actions=active?menuFor(active):[];
  const quick=actions.filter(a=>fast.has(a.id));
  const nearby=actions.filter(a=>!fast.has(a.id)&&!care.has(a.id));
  const management=actions.filter(a=>care.has(a.id));
  const close=()=>setTarget(null);
  const back=()=>{
    if(!managing){close();return;}
    setManaging(false);
    if(Platform.OS==='web')requestAnimationFrame(()=>manageRef.current?.focus());
  };
  const run=(action:MenuItem)=>{
    if(!active||action.disabled)return;
    close();onMenu(active,action.id);
  };
  const option=(action:MenuItem)=>(
    <Tap key={action.id} feedback="opacity" disabled={!!action.disabled}
      accessibilityRole="button" accessibilityLabel={action.title}
      accessibilityState={{disabled:!!action.disabled}} accessibilityHint={action.subtitle}
      style={[styles.option,action.disabled&&styles.disabled]}
      onPress={()=>run(action)}>
      <Ionicons name={symbols[action.id]} size={20} color={action.destructive?UI.danger:UI.icon}/>
      <View style={styles.optionCopy}>
        <Text style={[styles.optionTitle,action.destructive&&styles.danger]}>{action.title}</Text>
        {!!action.subtitle&&<Text numberOfLines={2} style={styles.sub}>{action.subtitle}</Text>}
      </View>
    </Tap>
  );
  const folderText=vi?'Quản lý playlist':'Manage playlist';
  const subtitle=active?[vi?active.tracks.length+' bài':active.tracks.length+' '+(active.tracks.length===1?'song':'songs'),
    active.creator].filter(Boolean).join(' · '):'';
  const sheet=home?<PlaylistHomeSheet pl={home} close={()=>setHome(undefined)}/>:active?(
    <SheetModal visible still={ambient.reduceMotion||ambient.lowPower||prefs.motionFx==='off'||Platform.OS==='web'}
      peek="contents" title={active.name}
      closeLabel={vi?'Đóng':'Close'} onClose={close} onBackRequest={back}
      headerContent={<View style={styles.folioHeader}>
        <PlaylistArtwork pl={active} size={short?40:46} radius={8} downloads={downloads}/>
        <View style={styles.optionCopy}>
          <Text accessibilityRole="header" numberOfLines={2} style={[styles.playlistTitle,{fontFamily:resolveFontFamily(prefs.fontStyle)}]}>
            {active.name}
          </Text>
          <Text numberOfLines={1} style={styles.sub}>{subtitle}</Text>
        </View>
        <Tap ref={closeRef} onPress={close} style={styles.close} accessibilityRole="button" accessibilityLabel={vi?'Đóng':'Close'} feedback="opacity">
          <Ionicons name="close" size={22} color={UI.icon}/>
        </Tap>
      </View>}>
      <ScrollView testID="playlist-menu-index" style={styles.scroll} keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}>
        <View style={styles.shortcuts}>
          {quick.map(a=><Tap key={a.id} accessibilityRole="button" accessibilityLabel={a.title}
            accessibilityState={{disabled:!!a.disabled}} disabled={!!a.disabled} feedback="opacity"
            onPress={()=>run(a)} style={[styles.shortcut,a.disabled&&styles.disabled]}>
            <Ionicons name={symbols[a.id]} size={21} color={UI.text}/>
            <Text style={styles.shortcutCaption}>{a.id==='open'?(vi?'Mở':'Open'):a.title}</Text>
          </Tap>)}
        </View>
        <View style={split&&styles.split}>
          <View style={split&&styles.splitSide} testID="playlist-menu-place">{nearby.map(option)}</View>
          {!!management.length&&<View style={[styles.manage,split&&styles.splitSide]}>
            <Tap ref={manageRef} testID="playlist-manage" accessibilityRole="button"
              accessibilityState={{expanded:managing}} aria-expanded={managing}
              accessibilityLabel={folderText} accessibilityHint={vi?'Ảnh bìa, thẻ và xoá playlist':'Cover, tags and delete'}
              onPress={()=>setManaging(v=>!v)} style={styles.option} feedback="opacity">
              <Ionicons name="options-outline" size={20} color={UI.icon}/>
              <View style={styles.optionCopy}>
                <Text style={styles.optionTitle}>{folderText}</Text>
                {!short&&<Text style={styles.sub}>{vi?'Ảnh bìa, thẻ và xoá playlist':'Cover, tags and delete'}</Text>}
              </View>
              <Ionicons name={managing?'chevron-up':'chevron-down'} size={15} color={UI.text2}/>
            </Tap>
            {managing&&<View style={styles.manageItems}>{management.map(option)}</View>}
          </View>}
        </View>
      </ScrollView>
    </SheetModal>
  ):null;
  return {interactions, sheet, animate};
}

// The native system menu keeps the same actions/callbacks. Only secondary
// actions are nested. Disabled Play and Shuffle stay visible for an empty list.
const fast=new Set(['play','shuffle','open']);
const care=new Set(['cover','tags','delete']);
function nativePlaylistItems(items:MenuItem[],vi:boolean):MenuItem[]{
  const extras=items.filter(it=>care.has(it.id));
  const first=items.filter(it=>fast.has(it.id)).map(it=>({...it,section:0,row:true}));
  const others=items.filter(it=>!fast.has(it.id)&&!care.has(it.id));
  return [...first,...others,...(extras.length?[{id:'manage',title:vi?'Quản lý playlist':'Manage playlist',
    icon:'slider.horizontal.3',section:2,children:extras}]:[])];
}

const styles = themedSheet(() => ({
  badges: {
    position: 'absolute', top: 3, left: 3, flexDirection: 'row', gap: 1,
    borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.68)', padding: 2,
  },
  folioHeader:{flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:17,paddingBottom:8},
  playlistTitle:{fontSize:20,fontWeight:'700',color:UI.text},
  optionCopy:{flex:1,minWidth:0},
  close:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  scroll:{flexGrow:0,flexShrink:1},
  content:{paddingHorizontal:17,paddingBottom:14},
  shortcuts:{flexDirection:'row',alignItems:'stretch',gap:3,borderTopWidth:StyleSheet.hairlineWidth,
    borderBottomWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.14),paddingVertical:4},
  shortcut:{flex:1,minWidth:0,minHeight:52,gap:4,paddingVertical:6,paddingHorizontal:2,
    alignItems:'center',justifyContent:'center'},
  shortcutCaption:{color:UI.text,fontWeight:'600',fontSize:13,textAlign:'center',maxWidth:'100%'},
  option:{flexDirection:'row',alignItems:'center',gap:11,paddingHorizontal:4,paddingVertical:7,minHeight:44},
  manage:{borderTopColor:UI.fg(.14),borderTopWidth:StyleSheet.hairlineWidth},
  manageItems:{marginLeft:7,paddingLeft:4,borderLeftColor:UI.fg(.16),borderLeftWidth:StyleSheet.hairlineWidth},
  split:{flexDirection:'row',alignItems:'flex-start',gap:12},
  splitSide:{flex:1,minWidth:0},
  optionTitle:{color:UI.text,fontSize:15,fontWeight:'600'},
  sub:{color:UI.text2,fontSize:12,marginTop:2},
  disabled:{opacity:.44},
  danger:{color:UI.danger},
}));
