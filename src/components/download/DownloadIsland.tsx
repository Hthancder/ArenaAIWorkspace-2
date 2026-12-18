// The download island — a small dark capsule under the status bar (like a Live Activity).
//
//   New work expands once, then the listener can keep playing or inspect all
//   parts in place. The compact counter counts songs, never guessed bytes.
//   A 100% audio response is not a successful lyric or video download.
//
// Settings › Playback › "Chỉ báo tải xuống": island (default) · brief (only start & end) · off.
// It never takes touches outside itself and is native-driven (opacity / scale / translate).

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  useWindowDimensions,
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArtworkImage } from '../ArtworkImage';
import { useDownloadJob } from '../../services/download/downloadJobs';
import { useOfflinePulse } from './useOfflinePlan';
import { useMvTransfer } from '../../services/video/mvCache';
import { deviceArtwork } from '../../services/audio/devicePlayback';
import { ToastStore } from '../../services/ui/toastStore';
import { OfflineSheet, viewingTransfers } from './OfflineSheet';
import { transferLabel } from './transferLabel';
import { ProgressRing } from '../ui/ProgressRing';
import { Tap } from '../ui/Tap';

type Mode = 'hidden' | 'expanded' | 'compact' | 'finished';

const EXPAND_MS = 2600;
const FINISH_MS = 2300;

const empty = [] as const;

export const DownloadIsland: React.FC<{
  accent: string;
  vi: boolean;
  mode: 'island' | 'brief' | 'off';
  still: boolean;
  /** The Player reserves a place in its header, never over its controls. */
  inlineWidth?: number;
  onInlineVisible?:(visible:boolean)=>void;
  collectionOpen?:boolean;
  /** Tabs whose sticky header already uses the whole width. */
  occupied?:boolean;
}> = ({ accent, vi, mode: pref, still, inlineWidth, collectionOpen, occupied, onInlineVisible }) => {
  const insets = useSafeAreaInsets();
  const {width} = useWindowDimensions();
  const [viewing, setViewing] = useState(false);
  const pulse=useOfflinePulse();
  const {lead,part,active,rows,attention,stopped}=pulse;
  const audio=useDownloadJob(lead?.track.id??'');
  const mv=useMvTransfer(lead?.track.id??'');
  const total=rows.length;
  const many=total>1;
  const problem=!!(attention||stopped);
  const result=attention
    ?vi?attention+' bài cần xem lại':attention+' to review'
    :stopped?vi?'Đã dừng '+stopped+' bài':'Stopped: '+stopped
    :many?vi?'Đã tải xong · '+total+' bài':'Downloaded · '+total+' songs'
    :vi?'Đã tải xong':'Download complete';
  const [mode, setMode] = useState<Mode>(active&&pref==='island'?'compact':'hidden');
  const lastEvent=useRef({seq:pulse.seq,busy:!!active});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const big = useRef(new Animated.Value(0)).current;
  const small = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const go = (m: Mode, after?: { ms: number; to: Mode }) => {
    clear();
    setMode(m);
    if (after) timer.current = setTimeout(() => goRef.current(after.to), after.ms);
  };
  const goRef = useRef(go);
  goRef.current = go;

  // Announce the whole batch once, not every time a new song gets a slot.
  const busy=active>0;
  useEffect(() => {
    // Mounting a new layer while the job runs must not replay a toast or
    // block the Player controls with another full-size announcement.
    if(lastEvent.current.seq===pulse.seq && lastEvent.current.busy===busy)return;
    lastEvent.current={seq:pulse.seq,busy};
    if(!pulse.seq || !lead || viewing) return;
    if(viewingTransfers()) {
      go(busy&&pref==='island'?'compact':'hidden');
      return;
    }
    if(!busy) {
      // A direct video already has its own receipt (possibly actionable).
      if((!many && lead.fromPlayer && !lead.parts.audio) || stopped===total ||
          ToastStore.get()?.action) {go('hidden');return;}
      if(pref==='off'||occupied) {
        ToastStore.show(result+(many?'':': '+lead.track.title));
        go('hidden');
      } else go('finished', {ms:FINISH_MS,to:'hidden'});
    } else if(pref!=='off') {
      go('expanded', {ms:EXPAND_MS,to:pref==='brief'?'hidden':'compact'});
      AccessibilityInfo.announceForAccessibility?.(
        vi ? 'Đang tải '+lead.track.title : 'Downloading '+lead.track.title
      );
    }
    // Byte ticks, player position and detail changes must not restart the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulse.seq,busy]);

  useEffect(() => clear, []);

  // the two shapes cross-fade with a little spring: expanded grows out of the pill and back
  useEffect(() => {
    const showBig = mode === 'expanded' || mode === 'finished';
    const showSmall = mode === 'compact';
    if (mode !== 'hidden') drag.setValue(0);
    if(still) {
      big.setValue(showBig?1:0);
      small.setValue(showSmall?1:0);
      return;
    }
    Animated.parallel([
      showBig
        ? Animated.spring(big, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 7 })
        : Animated.timing(big, {
            toValue: 0,
            duration: 220,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
      showSmall
        ? Animated.spring(small, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 8 })
        : Animated.timing(small, {
            toValue: 0,
            duration: 180,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
    ]).start();
  }, [mode, big, small, drag, still]);

  // swipe up to tuck it away
  const quietMotion = useRef(still);
  quietMotion.current=still;
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_e, g) => drag.setValue(Math.min(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy < -18 || g.vy < -0.5) {
          if(quietMotion.current) {goRef.current('hidden');return;}
          Animated.timing(drag, { toValue: -80, duration: 160, useNativeDriver: true }).start(() =>
            goRef.current('hidden')
          );
        } else if(quietMotion.current)drag.setValue(0);
        else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
      },
    })
  ).current;

  const wideSlot=!!inlineWidth && inlineWidth>=340;
  const slot={width:wideSlot?80:44,height:44};
  const present=viewing||(!occupied&&pref!=='off'&&!!lead&&mode!=='hidden');
  // Only layout transitions can move the Player header, never byte ticks.
  React.useLayoutEffect(()=>{
    if(!onInlineVisible||!present)return;
    onInlineVisible(true);
    return ()=>onInlineVisible(false);
  },[onInlineVisible,present]);
  if(viewing)return <View style={inlineWidth?slot:styles.wrap}>
    <OfflineSheet copies={empty} history onClose={()=>{
      setViewing(false);
      go(active&&pref==='island'?'compact':'hidden');
    }}/>
  </View>;
  if(!present||!lead)return null;
  const open=()=>{go('hidden');setViewing(true);};
  const transfer=part==='audio'?audio:part==='mv'?mv:undefined;
  const moving=transfer&&(transfer.phase==='loading'||transfer.phase==='downloading');
  const measured=moving&&transfer.total>0;
  const count=total-active;
  const fraction=many?count/total:measured?Math.min(1,transfer.received/transfer.total):0;
  const partLabel=part==='mv'?'MV':part==='lyrics'?(vi?'Lời':'Lyrics'):part==='cover'?
    (vi?'Bìa':'Art'):(vi?'Nhạc':'Audio');
  const finished=!active;
  const ringColor=finished?(problem?'#FFD280':'#34D399'):accent;
  const title=finished?result:(many?count+'/'+total+' · ':'')+lead.track.title;
  const step=part&&lead.parts[part];
  const detail=step==='committing'?(vi?'Đang lưu…':'Saving…'):
    step==='stopping'?(vi?'Đang dừng…':'Stopping…'):
    step==='queued'?(vi?'Chờ lượt':'Queued'):
    transfer&&(moving||transfer.phase==='finding')?transferLabel(transfer,vi):
    vi?'Đang lấy…':'Retrieving…';
  const sub=finished?(problem?(vi?'Chạm để xem từng phần':'Tap to review each part'):
    many?(vi?'Xem từng bài đã tải':'View downloaded songs'):lead.track.title):
    partLabel+' · '+detail;
  const compact=many?partLabel+' '+count+'/'+total:partLabel+(measured?' '+Math.floor(fraction*100)+'%':'…');
  const expanded=mode!=='compact';
  const hint=vi?'Xem từng phần của lượt tải':'View transfer details';
  if(inlineWidth)return <Tap testID="download-island-compact" onPress={open}
    style={[styles.inline,slot]} accessibilityRole="button" accessibilityLabel={title+'. '+sub}
    accessibilityHint={hint}>
    <View style={styles.inlineStatus}>
      <ProgressRing size={wideSlot?16:22} stroke={2} fraction={finished?1:fraction} color={ringColor}>
        <Ionicons name={finished?(problem?'alert':'checkmark'):wideSlot?'arrow-down':
          part==='mv'?'film-outline':part==='lyrics'?'text':part==='cover'?'image-outline':'musical-note'}
          size={wideSlot?9:12} color="#fff"/>
      </ProgressRing>
      {wideSlot&&<Text numberOfLines={1} style={[styles.smallText,{flexShrink:1}]}>{finished?'':compact}</Text>}
    </View>
  </Tap>;
  // Leave the album back button and both trailing controls reachable.
  const top = collectionOpen ? Math.max(insets.top,16)-2 : insets.top+(expanded?4:0);
  const narrow=!!collectionOpen;
  const available=width-insets.left-insets.right;
  const showArt=!narrow||available>=440;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top }]}>
      {/* expanded */}
      <Animated.View
        pointerEvents={expanded?'auto':'none'}
        accessibilityElementsHidden={!expanded} aria-hidden={!expanded}
        importantForAccessibility={expanded?'auto':'no-hide-descendants'}
        {...pan.panHandlers}
        style={[
          styles.bigWrap,
          !expanded&&styles.hidden,
          narrow&&{width:Math.max(124,available-188),marginRight:collectionOpen?52:0},
          {
            opacity: big,
            transform: [
              {
                translateY: Animated.add(
                  drag,
                  big.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] })
                ),
              },
              { scaleX: big.interpolate({ inputRange: [0, 1], outputRange: [0.42, 1] }) },
              { scaleY: big.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) },
            ],
          },
        ]}
      >
        <Tap
          feedback="scale"
          onPress={open} testID="download-island-expanded" disabled={!expanded}
          style={[styles.big,!showArt&&{paddingLeft:14}]}
          accessibilityRole="button"
          accessibilityLabel={`${title}. ${sub}`}
          accessibilityHint={hint}
        >
          {showArt&&<View>
            <ArtworkImage
              source={{ uri:deviceArtwork(lead.track) }}
              trackId={lead.track.id} recording={lead.track}
              style={styles.art}
            />
            {finished && (
              <View style={[styles.artBadge, { backgroundColor: ringColor }]}>
                <Ionicons name={problem ? 'alert' : 'checkmark'} size={11} color="#0A0708" />
              </View>
            )}
          </View>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={styles.title}>
              {title}
            </Text>
            <Text numberOfLines={1} style={styles.sub}>
              {sub}
            </Text>
          </View>
          <ProgressRing
            size={30}
            stroke={3}
            fraction={finished ? 1 : fraction}
            color={ringColor}
          >
            {finished ? (
              <Ionicons name={problem ? 'alert' : 'checkmark'} size={15} color={ringColor} />
            ) : (
              <Ionicons name="arrow-down" size={13} color="#fff" />
            )}
          </ProgressRing>
          {!finished && (many || measured) && (
            <View style={styles.barTrack}>
              <View
                style={[styles.barFill, { backgroundColor: accent, width: `${fraction*100}%` }]}
              />
            </View>
          )}
        </Tap>
      </Animated.View>

      {/* compact pill */}
      <Animated.View
        pointerEvents={!expanded?'auto':'none'}
        accessibilityElementsHidden={expanded} aria-hidden={expanded}
        importantForAccessibility={!expanded?'auto':'no-hide-descendants'}
        {...pan.panHandlers}
        style={[
          styles.smallWrap,
          expanded&&styles.hidden,
          collectionOpen&&{marginRight:52},
          {
            opacity: small,
            transform: [
              { translateY: drag },
            ],
          },
        ]}
      >
        <Tap
          feedback="scale"
          testID="download-island-compact" onPress={open} disabled={expanded}
          style={styles.touch}
          accessibilityRole="button"
          accessibilityLabel={title+'. '+sub}
          accessibilityHint={hint}
        >
          <View style={styles.small}>
            <ProgressRing size={18} stroke={2.4} fraction={fraction} color={accent}>
              <Ionicons name="arrow-down" size={9} color="#fff" />
            </ProgressRing>
            <Text style={styles.smallText}>{compact}</Text>
          </View>
        </Tap>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 60 },
  bigWrap: { position: 'absolute', top: 0, width: '94%', maxWidth: 380, alignItems: 'stretch' },
  big: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 8,
    paddingRight: 10,
    paddingTop: 8,
    paddingBottom: 11,
    borderRadius: 26,
    backgroundColor: 'rgba(12,9,10,0.985)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  art: { width: 38, height: 38, borderRadius: 10 },
  artBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#0A0708',
  },
  title: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  sub: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 11.5,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 4,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.1)',
    overflow: 'hidden',
  },
  barFill: { height: '100%', borderRadius: 2 },
  smallWrap: { position: 'absolute', top: 0 },
  inline: {alignItems:'center',justifyContent:'center',flexShrink:0},
  inlineStatus: {flexDirection:'row',gap:3,alignItems:'center',justifyContent:'center',
    backgroundColor:'rgba(0,0,0,.28)',paddingHorizontal:5,paddingVertical:6,borderRadius:18,maxWidth:'100%'},
  hidden: {display:'none'},
  touch: { minWidth:48,minHeight:48,alignItems:'center',justifyContent:'flex-start',paddingTop:2 },
  small: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 5,
    paddingRight: 10,
    minHeight: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(12,9,10,0.97)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  smallText: { color: '#fff', fontSize: 11.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
