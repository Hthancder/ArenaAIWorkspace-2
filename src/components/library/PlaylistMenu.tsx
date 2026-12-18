// One set of actions for every Library playlist, including the All and Search rails.
// The sheet is shared by the visible surface, never mounted once per virtualized row.
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, LayoutAnimation, Platform, ScrollView, Text, View } from 'react-native';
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
  const { prefs, playlists, isOnline, showToast, playTrack, openCollection, deletePlaylist, togglePinPlaylist, ambient } = useHolySic();
  const vi = prefs.language === 'vi';
  const djEntries = useAiDjEntries();
  const allowed=useListeningAvailability();
  const starting=useRef(false);
  const [home,setHome]=useState<Playlist>();
  const [target, setTarget] = useState<Playlist | null>(null);
  const active = target && playlists.find(p => sameList(p, target));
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
        items: nativeMenuAvailable ? menuFor(pl) : [],
      },
    };
  };

  const actions = active ? menuFor(active) : [];
  const sheet = home?<PlaylistHomeSheet pl={home} close={()=>setHome(undefined)}/>:active ? (
    <SheetModal visible still={ambient.reduceMotion} title={active.name} wrapTitle
      subtitle={[`${active.tracks.length} ${vi ? 'bài' : active.tracks.length === 1 ? 'song' : 'songs'}`, active.creator].filter(Boolean).join(' · ')}
      closeLabel={vi ? 'Đóng' : 'Close'} onClose={() => setTarget(null)}
      fontFamily={resolveFontFamily(prefs.fontStyle)}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingBottom: 48}}>
        {actions.map((action, i) => (
          <Tap key={action.id} feedback="opacity" disabled={!!action.disabled}
            accessibilityRole="button" accessibilityLabel={action.title}
            accessibilityState={{disabled: !!action.disabled}} accessibilityHint={action.subtitle}
            style={[styles.option, i > 0 && action.section !== actions[i-1].section && styles.divider,
              action.disabled && {opacity: 0.4}]}
            onPress={() => {
              setTarget(null);
              onMenu(active, action.id);
            }}>
            <Ionicons name={symbols[action.id]} size={20} color={action.destructive ? UI.danger : UI.text2} />
            <View style={{flex: 1}}>
              <Text style={[styles.optionTitle, action.destructive && styles.danger]}>{action.title}</Text>
              {action.subtitle ? <Text numberOfLines={2} style={styles.sub}>{action.subtitle}</Text> : null}
            </View>
          </Tap>
        ))}
      </ScrollView>
    </SheetModal>
  ) : null;
  return {interactions, sheet, animate};
}

const styles = themedSheet(() => ({
  badges: {
    position: 'absolute', top: 3, left: 3, flexDirection: 'row', gap: 1,
    borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.68)', padding: 2,
  },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: 14, marginHorizontal: 16,
    paddingHorizontal: 4, paddingVertical: 13, minHeight: 52,
  },
  divider: {borderTopColor: UI.fg(0.12), borderTopWidth: 1},
  optionTitle: {color: UI.text, fontSize: 16},
  sub: {color: UI.text2, fontSize: 13, marginTop: 2},
  danger: {color: UI.danger},
}));
