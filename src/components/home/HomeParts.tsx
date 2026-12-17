import { exactHeight, type useHomeMotionLock } from './useHomeMotionLock';
import { HomeEditorStore } from './homeEditorStore';
// The pieces of the Home (preview 52 — "Apple Music × Halo Noir"): every block has its own form so
// the page reads like a composed magazine rather than a stack of identical shelves — tall Top Picks
// cards, a two-row library grid, typographic mix covers, a memory banner, the chart with its big
// outlined "1", round live radio, genre tiles and a numbered list. Presentational: HomeScreen owns
// the data and decides what may show (see services/home/tasteSignals).

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  LayoutAnimation,
  Platform,
  ScrollView,
  StyleProp,
  Text,
  View,
  useWindowDimensions,
  ViewStyle,
} from 'react-native';
import Svg, { Text as SvgText } from 'react-native-svg';
import { DISPLAY_SERIF } from '../../constants/theme';
import { useOnScreen } from '../../services/appActivity';
import { usePositionSecWhile } from '../../services/audio/playbackClock';
import { DOORS, DoorId } from '../../services/home/homeLayout';
import { usePlayerCovering } from '../../services/ui/playerStack';
import { mix, withAlpha } from '../../theme/colorMath';
import { T as UI, themedSheet } from '../../theme/ui';
import { AlbumSummary, Track } from '../../types/music';
import {PlaylistJacket} from '../library/PlaylistJacket';
import type {DownloadIndex} from '../../services/download/downloadRecord';
import type {Playlist} from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { HALO_GOLD } from '../brand/HaloGlow';
import { TrackRow } from '../TrackRow';
import { Tap } from '../ui/Tap';
import { useCoverColors, useCoverPanel } from './useCoverTint';

const ease = () =>
  LayoutAnimation.configureNext(LayoutAnimation.create(240, 'easeInEaseOut', 'opacity'));

const INK = '#0B0A09';
const PAD = 20;

// ─────────────────────────── section head ───────────────────────────

/** "Dành riêng *cho bạn*" — a serif title (second part italic, in the accent) with a caption and a
 *  "Tất cả ›" link. Tapping the title folds / opens the block (a folded block keeps its title). */
export const SectionHead: React.FC<{
  title: [string, string];
  sub?: string;
  folded?: boolean;
  onToggle?: () => void;
  more?: { label: string; onPress: () => void };
  right?: React.ReactNode;
  wrapTitle?: boolean;
  accent: string;
  vi: boolean;
}> = ({ title, sub, folded, onToggle, more, right, wrapTitle, accent, vi }) => {
  // 4" phones: one size down so "Thư viện của bạn" fits beside its link
  const {width,height} = useWindowDimensions();
  const narrow = width < 360;
  return (
    <View style={[styles.head,height<650&&{marginTop:24,marginBottom:10}]}>
      <Tap
        feedback="opacity"
        onPress={() => {
          ease();
          onToggle?.();
        }}
        disabled={!onToggle}
        style={styles.headL}
        accessibilityRole="button"
        accessibilityState={{ expanded: !folded }}
        accessibilityHint={vi ? 'Chạm để thu gọn hoặc mở mục' : 'Tap to fold or open'}
        accessibilityLabel={`${title.join(' ')}${folded ? (vi ? ', đang thu gọn' : ', folded') : ''}`}
      >
        <View style={styles.headTitleRow}>
          <Text
            numberOfLines={wrapTitle ? undefined : 1}
            style={[styles.headTitle, narrow && { fontSize: 24 }, { flexShrink: 1 }]}
          >
            {title[0]} <Text style={[styles.headItalic, { color: accent }]}>{title[1]}</Text>
          </Text>
          {folded && (
            <Ionicons name="chevron-forward" size={16} color={accent} style={{ marginTop: 4 }} />
          )}
        </View>
        {sub && !folded ? (
          <Text numberOfLines={1} style={styles.headSub}>
            {sub}
          </Text>
        ) : null}
      </Tap>
      {!folded && right}
      {!folded && more && <HeadLink label={more.label} onPress={more.onPress} />}
    </View>
  );
};

export const HeadLink: React.FC<{ label: string; onPress: () => void; color?: string }> = ({
  label,
  onPress,
  color = UI.text2,
}) => (
  <Tap feedback="opacity" onPress={onPress} hitSlop={10} style={styles.link}>
    <Text numberOfLines={1} style={[styles.linkText, { color }]}>
      {label}
    </Text>
    <Ionicons name="chevron-forward" size={13} color={color} />
  </Tap>
);

/** text tabs with an underline (library, charts) */
export const TextTabs: React.FC<{
  tabs: { id: string; label: string }[];
  sel: string;
  onSel: (id: string) => void;
}> = ({ tabs, sel, onSel }) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    contentContainerStyle={styles.ttabs}
  >
    {tabs.map((t) => {
      const on = t.id === sel;
      return (
        <Tap
          key={t.id}
          feedback="opacity"
          onPress={() => {
            ease();
            onSel(t.id);
          }}
          style={[styles.ttab, on && { borderBottomColor: UI.text }]}
          accessibilityRole="tab"
          accessibilityState={{ selected: on }}
        >
          <Text numberOfLines={1} style={[styles.ttabText, on && { color: UI.text }]}>
            {t.label}
          </Text>
        </Tap>
      );
    })}
  </ScrollView>
);

// ─────────────────────────── artwork shapes ───────────────────────────

/** Artwork with an arched top — the Halo Noir silhouette (resume, the chart's number one) */
export const Arch: React.FC<{
  uri?: string;
  trackId?: string;
  seed?: string;
  w: number;
  h?: number;
  style?: StyleProp<ViewStyle>;
}> = ({ uri, trackId, seed, w, h = w * 1.18, style }) => (
  <ArtworkImage
    trackId={trackId}
    source={{ uri }}
    fallbackSeed={seed}
    style={[
      {
        width: w,
        height: h,
        borderTopLeftRadius: w / 2,
        borderTopRightRadius: w / 2,
        borderBottomLeftRadius: Math.round(w * 0.14),
        borderBottomRightRadius: Math.round(w * 0.14),
        backgroundColor: UI.fg(0.06),
      },
      style as any,
    ]}
  />
);

/** A square cover with the radius scaled to its size */
export const Cover: React.FC<{
  track: Pick<Track, 'artworkUrl' | 'title' | 'artist'> & Partial<Pick<Track, 'id'>>;
  w: number;
  round?: boolean;
  style?: StyleProp<ViewStyle>;
}> = ({ track, w, round, style }) => (
  <ArtworkImage
    trackId={track.id}
    source={{ uri: track.artworkUrl }}
    fallbackSeed={track.title + track.artist}
    style={[
      {
        width: w,
        height: w,
        borderRadius: round ? w / 2 : Math.max(7, Math.round(w * 0.09)),
        backgroundColor: UI.fg(0.06),
      },
      style as any,
    ]}
  />
);

/** 2×2 covers filling their box */
const Mosaic: React.FC<{ tracks: Track[]; size: number }> = ({ tracks, size }) => {
  const four = [0, 1, 2, 3].map((i) => tracks[i % Math.max(1, tracks.length)]).filter(Boolean);
  const half = size / 2;
  return (
    <View style={{ width: size, height: size, flexDirection: 'row', flexWrap: 'wrap' }}>
      {four.map((t, i) => (
        <ArtworkImage
          key={i}
          trackId={t.id}
          source={{ uri: t.artworkUrl }}
          fallbackSeed={t.title + t.artist}
          style={{ width: half, height: half }}
        />
      ))}
    </View>
  );
};

// ─────────────────────────── keep listening ───────────────────────────

const ResumeProgress: React.FC<{ live: boolean; dur: number; frac: number }> = ({
  live,
  dur,
  frac,
}) => {
  const covered = usePlayerCovering();
  const pos = usePositionSecWhile(useOnScreen() && !covered && live);
  const f = live && dur > 0 ? Math.min(1, pos / dur) : frac;
  return (
    <View style={styles.progTrack}>
      <View style={[styles.progFill, { width: `${Math.max(2, f * 100)}%` }]} />
    </View>
  );
};

/** Glass card over the blurred cover: the arch, what you were playing (title + artist), how far,
 *  and play. */
export const ResumeCard: React.FC<{
  track: Track;
  label: string;
  live: boolean;
  playing: boolean;
  dur: number;
  frac: number;
  onPlay: () => void;
  onOpen: () => void;
  vi: boolean;
}> = ({ track, label, live, playing, dur, frac, onPlay, onOpen, vi }) => {
  const narrow = useWindowDimensions().width < 360;
  const panel = useCoverPanel(track.artworkUrl, '#2A2230', track.id);
  return (
    <Tap
      onPress={onOpen}
      style={[styles.resume, { backgroundColor: panel }]}
      accessibilityLabel={`${label}: ${track.title}, ${track.artist}`}
    >
      <ArtworkImage
        trackId={track.id}
        source={{ uri: track.artworkUrl }}
        fallbackSeed={track.title + track.artist}
        blurRadius={Platform.OS === 'web' ? 34 : 40}
        style={styles.resumeBg}
      />
      <View style={styles.resumeVeil} />
      <Arch
        trackId={track.id}
        uri={track.artworkUrl}
        seed={track.title + track.artist}
        w={narrow ? 84 : 100}
        h={narrow ? 108 : 128}
      />
      <View style={styles.resumeText}>
        <Text numberOfLines={1} style={styles.caps}>
          {label}
        </Text>
        <Text numberOfLines={2} style={[styles.resumeTitle, narrow && { fontSize: 21 }]}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={styles.resumeArtist}>
          {track.artist}
        </Text>
        <View style={styles.resumeLine}>
          {track.isLive ? (
            // a station has no "how far": say it is live instead
            <View style={styles.resumeLive}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>LIVE · RADIO</Text>
            </View>
          ) : (
            <ResumeProgress live={live} dur={dur} frac={frac} />
          )}
          <Tap
            onPress={onPlay}
            style={styles.resumePlay}
            hitSlop={6}
            accessibilityLabel={playing ? (vi ? 'Tạm dừng' : 'Pause') : vi ? 'Phát' : 'Play'}
          >
            <Ionicons
              name={playing ? 'pause' : 'play'}
              size={19}
              color="#111"
              style={playing ? undefined : { marginLeft: 2 }}
            />
          </Tap>
        </View>
      </View>
    </Tap>
  );
};

// ─────────────────────────── pinned shortcuts ───────────────────────────

/** a shortcut's colour, deepened on light backgrounds (the pale gold / pink vanish on ivory) */
export const doorTint = (tint: string) => (UI.dark ? tint : mix(tint, '#000000', 0.32));

/** The (up to) four shortcuts pinned from the ⋯ sheet — a single row, without stacking badges over the art */
export const Pins: React.FC<{
  doors: DoorId[];
  playlists:Playlist[];downloads:DownloadIndex;
  labels:Record<string,{name:string;art?:string}>;
  badges: Partial<Record<DoorId, string>>;
  onDoor: (id: DoorId) => void;
  vi: boolean;
}> = ({ doors, badges, onDoor, vi, labels, playlists, downloads }) => {
  const {width,height,fontScale}=useWindowDimensions();
  const low=height<=440 && width>height;
  const front=doors.map(id=>{
    const title=labels[id]?.name || (vi?'Mất kết nối':'Unavailable');
    return DOORS.find(d=>d.id===id) ?? {id,vi:title,en:title,icon:id.startsWith('playlist:')?'list':id.startsWith('folder:')?'folder':id.startsWith('artist:')?'person':'musical-notes',tint:'#DCAB72'};
  });
  const jackets=new Map(front.map(({id})=>[id,id.startsWith('playlist:')?playlists.find(p=>p.id===id.slice(9)):undefined] as const));
  const [largeLabels,setLargeLabels]=useState(false);
  const cols=Math.max(1,front.length);
  const wide=!low && (largeLabels||front.some(d=>(vi?d.vi:d.en).length*6.7*fontScale>(width-36)/cols));
  const count=wide?Math.min(2,cols):cols;
  const sleeve=low?36:52;
  const hasArt=front.some(({id})=>!!jackets.get(id)||!!labels[id]?.art);
  if (!front.length) return null;
  return (
    <View style={[styles.pins,low&&{marginTop:0,rowGap:0}]} testID="home-pins">
      {front.map((d,i) => (
        <Tap
          key={d.id}
          onPress={() => onDoor(d.id)}
          delayLongPress={450} onLongPress={HomeEditorStore.open}
          style={[styles.pin,low&&{minHeight:44,paddingVertical:2},{width:(100/count+'%') as `${number}%`}]}
          accessibilityRole="button"
          accessibilityLabel={`${d.id.startsWith('folder:')?(vi?'Thư mục ':'Folder '):d.id.startsWith('playlist:')?'Playlist, ':''}${vi ? d.vi : d.en}${badges[d.id] ? `, ${badges[d.id]}` : ''}`}
        >
          {i%count!==0&&!hasArt&&<View pointerEvents="none" style={styles.divider}/>}
          <View style={[styles.pinIcon,hasArt&&{minHeight:sleeve}]}>
            {jackets.get(d.id)?<PlaylistJacket pl={jackets.get(d.id)!} downloads={downloads} style={{width:sleeve,height:sleeve,borderRadius:9}}/>:
            labels[d.id]?.art ? <ArtworkImage source={{uri:labels[d.id].art!}} fallbackSeed={d.vi}
              style={{width:sleeve,height:sleeve,borderRadius:9}}/> :
              <Ionicons name={d.icon as any} size={21} color={doorTint(d.tint)} />}
            {/* Reserve the scaled line height even at zero. The first like
                should never push the song under the listener's finger down. */}
            {d.id in badges && <Text numberOfLines={1} style={[styles.badgeText,!!badges[d.id]&&{marginLeft:5}]}>
              {badges[d.id] || '\u200b'}
            </Text>}
          </View>
          <Text numberOfLines={wide || low?2:1} style={styles.pinLabel}
            onLayout={Platform.OS==='web'&&!wide&&!low?e=>{if(e.nativeEvent.layout.height>20)setLargeLabels(true)}:undefined}>
            {vi ? d.vi : d.en}
          </Text>
        </Tap>
      ))}
    </View>
  );
};

// ─────────────────────────── top picks ───────────────────────────

export type PickArt =
  | { kind: 'cover'; track: Track }
  | { kind: 'mosaic'; tracks: Track[] }
  | { kind: 'idcard'; big: string; caption: string; stats: [string, string][]; tint: Track[] }
  | { kind: 'icon'; icon: string; colors: [string, string] };

export interface TopPick {
  id: string;
  /** small label above the card — why it is here */
  label: string;
  kicker: string;
  title: string;
  sub: string;
  art: PickArt;
  /** panel colour when the cover's can't be read */
  tint: string;
  onPress: () => void;
  secondaryAction?: { label: string; onPress: () => void };
  /** a second door under the first (Describe a mix / Talk to the DJ) */
  tertiaryAction?: { label: string; onPress: () => void };
}

const leadUri = (a: PickArt) =>
  a.kind === 'cover'
    ? a.track.artworkUrl
    : a.kind === 'mosaic'
      ? a.tracks[0]?.artworkUrl
      : a.kind === 'idcard'
        ? a.tint[0]?.artworkUrl
        : undefined;

const PickCardView: React.FC<{ p: TopPick; w: number }> = ({ p, w }) => {
  const panel = useCoverPanel(leadUri(p.art), p.tint);
  const idTint = useCoverColors(p.art.kind === 'idcard' ? p.art.tint[1]?.artworkUrl : undefined);
  const a = p.art;
  return (
    <View style={{ width: w }}>
      <Text numberOfLines={1} style={styles.pickLabel}>
        {p.label}
      </Text>
      <Tap
        onPress={p.onPress}
        style={[styles.pickCard, { backgroundColor: panel }]}
        accessibilityLabel={`${p.label}. ${p.title}. ${p.sub}`}
      >
        <View style={{ width: w, height: w, overflow: 'hidden' }}>
          {a.kind === 'cover' && <Cover track={a.track} w={w} style={{ borderRadius: 0 }} />}
          {a.kind === 'mosaic' && <Mosaic tracks={a.tracks} size={w} />}
          {a.kind === 'icon' && (
            <LinearGradient
              colors={a.colors}
              start={{ x: 0.2, y: 0 }}
              end={{ x: 0.8, y: 1 }}
              style={styles.center}
            >
              <View style={[styles.pickGlow, { backgroundColor: withAlpha(a.colors[0], 0.6) }]} />
              <Ionicons name={a.icon as any} size={78} color="rgba(255,243,214,0.92)" />
            </LinearGradient>
          )}
          {a.kind === 'idcard' && (
            <LinearGradient
              colors={[panel, idTint ? mix(idTint.primary, INK, 0.55) : '#141018']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.idcard}
            >
              <Text style={styles.idCaps}>{a.caption}</Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.5}
                style={styles.idBig}
              >
                {a.big}
              </Text>
              <View style={styles.idRow}>
                {a.stats.map(([n, l]) => (
                  <View key={l}>
                    <Text style={styles.idNum}>{n}</Text>
                    <Text style={styles.idLab}>{l}</Text>
                  </View>
                ))}
              </View>
            </LinearGradient>
          )}
          <LinearGradient
            colors={[withAlpha(panel, 0), panel]}
            style={styles.pickFade}
            pointerEvents="none"
          />
          <View style={styles.pickPlay}>
            <Ionicons name="play" size={15} color="#fff" style={{ marginLeft: 2 }} />
          </View>
        </View>
        <View style={styles.pickPanel}>
          <Text numberOfLines={1} style={styles.pickKicker}>
            {p.kicker}
          </Text>
          <Text numberOfLines={1} style={styles.pickTitle}>
            {p.title}
          </Text>
          <Text numberOfLines={2} style={styles.pickSub}>
            {p.sub}
          </Text>
        </View>
      </Tap>
      {p.secondaryAction ? (
        <Tap
          onPress={p.secondaryAction.onPress}
          style={styles.pickSecondary}
          accessibilityRole="button"
          accessibilityLabel={p.secondaryAction.label}
        >
          <Ionicons name="sparkles" size={14} color={UI.gold} />
          <Text style={styles.pickSecondaryText}>{p.secondaryAction.label}</Text>
        </Tap>
      ) : null}
      {p.tertiaryAction ? (
        <Tap
          onPress={p.tertiaryAction.onPress}
          style={styles.pickSecondary}
          accessibilityRole="button"
          accessibilityLabel={p.tertiaryAction.label}
        >
          <Ionicons name="chatbubbles-outline" size={14} color={UI.gold} />
          <Text style={styles.pickSecondaryText}>{p.tertiaryAction.label}</Text>
        </Tap>
      ) : null}
    </View>
  );
};

export const PicksRow: React.FC<{ picks: TopPick[] }> = ({ picks }) => {
  const winW = useWindowDimensions().width;
  // the next card always peeks in (NN/g: show there is more)
  const w = Math.min(252, Math.max(200, winW - 96));
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.hs}
      snapToInterval={w + 14}
      snapToAlignment="start"
      decelerationRate="fast"
    >
      {picks.map((p) => (
        <PickCardView key={p.id} p={p} w={w} />
      ))}
    </ScrollView>
  );
};

// ─────────────────────────── library grid ───────────────────────────

export interface ShelfTab {
  id: string;
  label: string;
  items: { track: Track; note: string }[];
}

/** Text tabs over a two-row grid of covers (one row when the shelf is short) */
export const LibraryGrid: React.FC<{
  tabs: ShelfTab[];
  onPlay: (tab: ShelfTab, index: number) => void;
  playingId?: string;
  accent: string;
}> = ({ tabs, onPlay, playingId, accent }) => {
  const [sel, setSel] = useState(tabs[0]?.id);
  const tab = tabs.find((t) => t.id === sel) || tabs[0];
  if (!tab) return null;
  const two = tab.items.length >= 6;
  const cols: { item: ShelfTab['items'][number]; i: number }[][] = [];
  tab.items.forEach((item, i) => {
    if (!two || i % 2 === 0) cols.push([{ item, i }]);
    else cols[cols.length - 1].push({ item, i });
  });
  return (
    <View>
      <TextTabs tabs={tabs} sel={tab.id} onSel={setSel} />
      <ScrollView
        key={tab.id}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.hs}
        snapToInterval={148 + 14}
        decelerationRate="fast"
      >
        {cols.map((col, c) => (
          <View key={c} style={{ gap: 18 }}>
            {col.map(({ item, i }) => (
              <Tap
                key={item.track.id}
                onPress={() => onPlay(tab, i)}
                style={styles.sq}
                accessibilityLabel={`${item.track.title}, ${item.track.artist}, ${item.note}`}
              >
                <Cover track={item.track} w={148} />
                <Text
                  numberOfLines={1}
                  style={[styles.sqTitle, playingId === item.track.id && { color: accent }]}
                >
                  {item.track.title}
                </Text>
                <Text numberOfLines={1} style={styles.sqSub}>
                  {item.track.artist}
                  {item.note ? ` · ${item.note}` : ''}
                </Text>
              </Tap>
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
};

// ─────────────────────────── quick picks (pages of 4) ───────────────────────────

// Home's network-only shelves (including the mood strip above Quick Picks)
// disappear offline. Keep only their geometry during a gesture, not a stale
// copy of any actions, songs or network content.
export function HomeFootprint({hold,children,region}:{hold:boolean | undefined; children:React.ReactNode; region?:string}){
  const height=useRef<number | undefined>(undefined), node=useRef<View>(null);
  if(hold===undefined)return <>{children}</>;
  return <View ref={node} testID={region?'home-region-'+region:undefined}
    onLayout={e=>{if(!hold)height.current=exactHeight(node.current,e.nativeEvent.layout.height)}}
    style={hold && height.current!==undefined ? {height:height.current,overflow:'hidden'}:undefined}>
    {children}
  </View>;
}
// Retire a revoked row, including its menu and keyboard targets, immediately.
// Keep only its previous footprint until the user finishes their gesture.
function QuickSlot({hidden,children}:{hidden:boolean;children:React.ReactNode}){
  const height=useRef<number | undefined>(undefined), slot=useRef<View>(null);
  return hidden ? <View pointerEvents="none" style={{height:height.current ?? 64}} /> :
    <View ref={slot} onLayout={e=>{if(e.nativeEvent.layout.height)height.current=exactHeight(slot.current,e.nativeEvent.layout.height)}}>{children}</View>;
}
export const QuickPages: React.FC<{ tracks: Track[]; pageW: number;
  onPlay?: (t:Track)=>void;
  motion?: ReturnType<typeof useHomeMotionLock>;
  allowed?:(t:Track)=>boolean;
}> = ({ tracks, pageW, onPlay, motion, allowed }) => {
  const pages: Track[][] = [];
  for (let i = 0; i < Math.min(tracks.length, 16); i += 4) pages.push(tracks.slice(i, i + 4));
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.hRowTight}
      snapToInterval={pageW + 10}
      snapToAlignment="start"
      decelerationRate="fast"
      onMomentumScrollBegin={motion?.mark}
      onMomentumScrollEnd={motion?.settle}
      onScrollBeginDrag={motion?.mark}
      onScrollEndDrag={motion?.settle}
    >
      {pages.map((p, i) => (
        <View key={i} style={{ width: pageW }}>
          {p.map(t => {
            const key=t.source+':'+t.id;
            const row=<TrackRow key={key} track={t} onPlay={onPlay} queueContext={tracks} compact roomyActions titleLines={pageW<300?3:2} swipeable={false} />;
            return allowed?<QuickSlot key={key} hidden={!allowed(t)}>{row}</QuickSlot>:row;
          })}
        </View>
      ))}
    </ScrollView>
  );
};

/** a strip of square covers (the mood tabs' songs) */
export const CoverStrip: React.FC<{
  tracks: Track[];
  size?: number;
  onPlay: (i: number) => void;
}> = ({ tracks, size = 120, onPlay }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hs}>
    {tracks.map((t, i) => (
      <Tap
        key={t.id + i}
        onPress={() => onPlay(i)}
        style={{ width: size }}
        accessibilityLabel={`${t.title}, ${t.artist}`}
      >
        <Cover track={t} w={size} />
        <Text numberOfLines={1} style={styles.sqTitle}>
          {t.title}
        </Text>
        <Text numberOfLines={1} style={styles.sqSub}>
          {t.artist}
        </Text>
      </Tap>
    ))}
  </ScrollView>
);

// ─────────────────────────── mixes (typographic covers) ───────────────────────────

export interface MixCard {
  id: string;
  /** the big italic word on the cover */
  word: string;
  title: string;
  sub: string;
  colors: [string, string];
  onPress: () => void;
}

export const MixRow: React.FC<{ mixes: MixCard[] }> = ({ mixes }) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    contentContainerStyle={styles.hs}
    snapToInterval={160 + 14}
    decelerationRate="fast"
  >
    {mixes.map((m) => (
      <Tap
        key={m.id}
        onPress={m.onPress}
        style={{ width: 160 }}
        accessibilityLabel={`${m.title}. ${m.sub}`}
      >
        <LinearGradient
          colors={[mix(m.colors[0], '#000000', 0.45), m.colors[1]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.7, y: 1 }}
          style={styles.mixCover}
        >
          <View style={[styles.mixGlow, { backgroundColor: withAlpha(m.colors[0], 0.85) }]} />
          <View style={styles.mixRing} />
          <View style={[styles.mixRing, styles.mixRing2]} />
          <Text style={styles.mixCaps}>MIX</Text>
          <Text
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            style={styles.mixWord}
          >
            {m.word}
          </Text>
        </LinearGradient>
        <Text numberOfLines={1} style={styles.sqTitle}>
          {m.title}
        </Text>
        <Text numberOfLines={1} style={styles.sqSub}>
          {m.sub}
        </Text>
      </Tap>
    ))}
  </ScrollView>
);

// ─────────────────────────── memory banner ───────────────────────────

export const MemoryBanner: React.FC<{
  kicker: string;
  /** [before, bold, after] */
  quote: [string, string, string];
  detail?: string;
  tracks: Track[];
  onPlay: () => void;
  onShuffle: () => void;
  onDismiss: () => void;
  vi: boolean;
}> = ({ kicker, quote, detail, tracks, onPlay, onShuffle, onDismiss, vi }) => {
  const tint = useCoverColors(tracks[0]?.artworkUrl, tracks[0]?.id);
  const narrow = useWindowDimensions().width < 360;
  const glow = tint ? tint.primary : '#7D61AB';
  return (
    <View style={styles.memo}>
      <LinearGradient
        colors={['transparent', withAlpha(glow, 0.42)]}
        start={{ x: 0.2, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={styles.fill}
        pointerEvents="none"
      />
      <Tap
        feedback="none"
        onPress={onPlay}
        style={{ flex: 1, minWidth: 0 }}
        accessibilityLabel={`${kicker}. ${quote.join('')}`}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={[styles.caps, { color: UI.gold }]}
        >
          {kicker}
        </Text>
        <Text numberOfLines={3} style={[styles.memoQuote, narrow && { fontSize: 20 }]}>
          {quote[0]}
          {quote[1] ? <Text style={styles.memoBold}>{quote[1]}</Text> : null}
          {quote[2]}
        </Text>
        <View style={styles.memoryMeta}>
          <View style={styles.memoryDot} />
          <Text numberOfLines={1} style={styles.memoryMetaText}>{detail || `${tracks.length} ${vi ? 'bài trong ký ức này' : 'tracks in this memory'}`}</Text>
        </View>
        <View style={styles.memoActs}>
          <Tap
            onPress={onPlay}
            style={styles.ghost}
            accessibilityLabel={vi ? 'Nghe lại' : 'Play again'}
          >
            <Ionicons name="play" size={12} color={UI.text} />
            <Text style={styles.ghostText}>{vi ? 'Nghe lại' : 'Play again'}</Text>
          </Tap>
          <Tap
            onPress={onShuffle}
            style={styles.ghost}
            accessibilityLabel={vi ? 'Trộn bài' : 'Shuffle'}
          >
            <Ionicons name="shuffle" size={14} color={UI.text} />
            <Text style={styles.ghostText}>{vi ? 'Trộn' : 'Shuffle'}</Text>
          </Tap>
        </View>
      </Tap>
      <View style={[styles.fan, narrow && { width: 70 }]}>
        {tracks.slice(0, 3).map((t, j) => (
          <Cover
            key={t.id}
            track={t}
            w={narrow ? 48 : 58}
            style={[
              styles.fanItem,
              {
                left: j * (narrow ? 10 : 12),
                top: 8 + j * 6,
                transform: [{ rotate: `${(j - 1) * 8}deg` }],
              },
            ]}
          />
        ))}
      </View>
      <Tap
        onPress={onDismiss}
        hitSlop={10}
        style={styles.memoClose}
        accessibilityLabel={vi ? 'Ẩn kỷ niệm hôm nay' : 'Hide today’s memory'}
      >
        <Ionicons name="close" size={14} color={UI.text3} />
      </Tap>
    </View>
  );
};

// ─────────────────────────── charts ───────────────────────────

/** the big outlined numeral (drawn as SVG text: iOS Text has no stroke) */
const OutlinedNumeral: React.FC<{ n: string; size: number; color: string }> = ({
  n,
  size,
  color,
}) => (
  <Svg width={size * 0.62} height={size * 0.86} pointerEvents="none">
    <SvgText
      x={size * 0.04}
      y={size * 0.78}
      fontSize={size}
      fontStyle="italic"
      fontWeight="600"
      fontFamily={Platform.OS === 'web' ? 'Georgia, "Times New Roman", serif' : 'Georgia'}
      fill="none"
      stroke={color}
      strokeWidth={1.3}
    >
      {n}
    </SvgText>
  </Svg>
);

export const ChartBlock: React.FC<{
  segs: { id: string; label: string; list: Track[]; moves?: Map<string, number | 'new'> | null }[];
  chips: { label: string; onPress: () => void }[];
  accent: string;
  playingId?: string;
  onPlay: (t: Track, list: Track[]) => void;
  onAll: (segId: string) => void;
  /** still fetching (spinner) — otherwise an empty chart says so */
  loading?: boolean;
  vi: boolean;
}> = ({ segs, chips, accent, playingId, onPlay, onAll, loading, vi }) => {
  const [sel, setSel] = useState(segs[0]?.id);
  const narrow = useWindowDimensions().width < 360;
  const seg = segs.find((s) => s.id === sel) || segs[0];
  const list = seg?.list || [];
  const lead = list[0];
  const numColor = UI.dark ? withAlpha(HALO_GOLD, 0.62) : withAlpha(UI.gold, 0.7);
  return (
    <View>
      <TextTabs tabs={segs} sel={seg?.id} onSel={setSel} />
      {!lead && loading ? (
        <ActivityIndicator style={{ marginVertical: 30 }} color={accent} />
      ) : !lead ? (
        <Tap onPress={() => onAll(seg?.id)} style={styles.seeAll}>
          <Text style={styles.emptyText}>
            {vi ? 'Chưa tải được bảng xếp hạng' : 'Couldn’t load the chart'}
          </Text>
          <Text style={[styles.linkTextBold, { color: accent, marginTop: 4 }]}>
            {vi ? 'Mở trang Xếp hạng' : 'Open Charts'}
          </Text>
        </Tap>
      ) : (
        <>
          <Tap
            onPress={() => onPlay(lead, list)}
            style={styles.no1}
            accessibilityLabel={`${vi ? 'Số một hôm nay' : 'Number one today'}: ${lead.title}, ${lead.artist}`}
          >
            <View style={styles.no1Num}>
              <OutlinedNumeral n="1" size={narrow ? 140 : 170} color={numColor} />
            </View>
            <Arch
              trackId={lead.id}
              uri={lead.artworkUrl}
              seed={lead.title}
              w={narrow ? 88 : 104}
              h={narrow ? 108 : 128}
              style={{ marginLeft: narrow ? 50 : 62 }}
            />
            <View style={styles.no1Text}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                style={[styles.caps, { color: UI.gold }]}
              >
                {vi ? 'Số một hôm nay' : 'No. 1 today'}
              </Text>
              <Text
                numberOfLines={2}
                style={[styles.no1Title, playingId === lead.id && { color: accent }]}
              >
                {lead.title}
              </Text>
              <Text numberOfLines={1} style={styles.no1Artist}>
                {lead.artist}
              </Text>
            </View>
          </Tap>
          <View style={styles.rankList}>
            {list.slice(1, 5).map((t, i) => (
              <TrackRow
                key={t.id}
                track={t}
                queueContext={list}
                indexBadge={i + 2}
                rankMove={seg?.moves ? (seg.moves.get(t.id) ?? 0) : undefined}
              />
            ))}
          </View>
        </>
      )}
      <View style={styles.chips}>
        <Tap onPress={() => onAll(seg?.id)} style={[styles.chip, styles.chipHi]}>
          <Text style={[styles.chipText, { color: UI.inv }]}>
            {vi ? 'Xem đủ 50 bài' : 'See all 50'}
          </Text>
        </Tap>
        {chips.map((c) => (
          <Tap key={c.label} onPress={c.onPress} style={styles.chip}>
            <Text style={styles.chipText}>{c.label}</Text>
          </Tap>
        ))}
      </View>
    </View>
  );
};

// ─────────────────────────── albums ───────────────────────────

export const AlbumRow: React.FC<{ albums: AlbumSummary[]; onOpen: (a: AlbumSummary) => void }> = ({
  albums,
  onOpen,
}) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    contentContainerStyle={styles.hs}
    snapToInterval={176 + 14}
    decelerationRate="fast"
  >
    {albums.map((a) => (
      <Tap
        key={a.id}
        onPress={() => onOpen(a)}
        style={{ width: 176 }}
        accessibilityLabel={`${a.title}, ${a.artist}`}
      >
        <Cover
          track={{ artworkUrl: a.artworkUrl || '', title: a.title, artist: a.artist }}
          w={176}
        />
        <Text numberOfLines={1} style={styles.albumTitle}>
          {a.title}
        </Text>
        <Text numberOfLines={1} style={styles.sqSub}>
          {a.artist}
        </Text>
      </Tap>
    ))}
  </ScrollView>
);

// ─────────────────────────── radio ───────────────────────────

const LiveDot: React.FC<{ still?: boolean }> = ({ still }) => {
  const o = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(o, { toValue: 0.3, duration: 800, useNativeDriver: true }),
        Animated.timing(o, { toValue: 1, duration: 800, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [o, still]);
  return <Animated.View style={[styles.liveDot, { opacity: o }]} />;
};

export const RadioRow: React.FC<{
  stations: Track[];
  playingId?: string;
  accent: string;
  still?: boolean;
  onPlay: (st: Track) => void;
  onLong: (st: Track) => void;
}> = ({ stations, playingId, accent, still, onPlay, onLong }) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    contentContainerStyle={[styles.hs, { paddingBottom: 4 }]}
  >
    {stations.map((st) => {
      const on = playingId === st.id;
      return (
        <Tap
          key={st.id}
          onPress={() => onPlay(st)}
          onLongPress={() => onLong(st)}
          style={styles.st}
          accessibilityLabel={`${st.title}, radio`}
        >
          <View>
            <ArtworkImage
              source={{ uri: st.artworkUrl }}
              fallbackSeed={st.title}
              style={[styles.stArt, on && { borderColor: accent }]}
            />
            <View style={styles.liveTag}>
              <LiveDot still={still} />
              <Text style={styles.liveText}>LIVE</Text>
            </View>
          </View>
          <Text numberOfLines={1} style={[styles.stName, on && { color: accent }]}>
            {st.title}
          </Text>
          <Text numberOfLines={1} style={styles.stSub}>
            {st.genre || st.artist}
          </Text>
        </Tap>
      );
    })}
  </ScrollView>
);

// ─────────────────────────── explore ───────────────────────────

export const GenreTiles: React.FC<{
  genres: { id: string; label: string; icon: string; tint: string; onPress: () => void }[];
}> = ({ genres }) => (
  <View style={styles.genres}>
    {genres.map((g) => (
      <Tap key={g.id} onPress={g.onPress} style={styles.genre} accessibilityLabel={g.label}>
        <LinearGradient
          colors={[mix(g.tint, '#000000', 0.25), mix(g.tint, INK, 0.78)]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.fill}
        />
        <Ionicons
          name={g.icon as any}
          size={64}
          color="rgba(255,255,255,0.28)"
          style={styles.genreIcon}
        />
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          style={styles.genreText}
        >
          {g.label}
        </Text>
      </Tap>
    ))}
  </View>
);

export const NumberedList: React.FC<{
  items: { id: string; title: string; sub: string; onPress: () => void; open?: boolean }[];
  /** shown under the open row */
  children?: React.ReactNode;
}> = ({ items, children }) => (
  <View style={styles.xl}>
    {items.map((it, i) => (
      <React.Fragment key={it.id}>
        <Tap
          feedback="opacity"
          onPress={() => {
            ease();
            it.onPress();
          }}
          style={[styles.xlRow, i === items.length - 1 && !it.open && { borderBottomWidth: 0 }]}
          accessibilityRole="button"
          accessibilityState={it.open !== undefined ? { expanded: it.open } : undefined}
          accessibilityLabel={`${it.title}. ${it.sub}`}
        >
          <Text style={styles.xlN}>{String(i + 1).padStart(2, '0')}</Text>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={styles.xlTitle}>
              {it.title}
            </Text>
            <Text numberOfLines={1} style={styles.xlSub}>
              {it.sub}
            </Text>
          </View>
          <Ionicons
            name={it.open ? 'chevron-down' : 'chevron-forward'}
            size={16}
            color={UI.text3}
          />
        </Tap>
        {it.open ? children : null}
      </React.Fragment>
    ))}
  </View>
);

// ─────────────────────────── shared styles ───────────────────────────

export const homeStyles = themedSheet(() => ({
  hs: { paddingHorizontal: PAD, gap: 14 },
  listCard: {
    marginHorizontal: 16,
    borderRadius: 18,
    backgroundColor: UI.fg(0.04),
    borderWidth: 1,
    borderColor: UI.fg(0.06),
    paddingVertical: 4,
    overflow: 'hidden',
  },
  chip: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.05),
    justifyContent: 'center',
  },
  chipText: { color: UI.text2, fontSize: 12.5, fontWeight: '600' },
}));

const styles = themedSheet(() => ({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  caps: {
    color: HALO_GOLD,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.7,
    textTransform: 'uppercase',
  },
  // head
  head: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingHorizontal: PAD,
    marginTop: 42,
    marginBottom: 14,
  },
  headL: { flex: 1, minWidth: 0, minHeight:44,justifyContent:'center' },
  headTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  headTitle: {
    color: UI.text,
    fontSize: 27,
    lineHeight: 32,
    fontWeight: Platform.OS === 'ios' ? '600' : '700',
    letterSpacing: -0.3,
    fontFamily: DISPLAY_SERIF,
  },
  headItalic: { fontStyle: 'italic', fontWeight: '500' },
  headSub: { color: UI.text3, fontSize: 12.5, marginTop: 3 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    paddingBottom: 4,
    maxWidth: 130,
  },
  linkText: { fontSize: 12.5, fontWeight: '600' },
  linkTextBold: { fontSize: 13, fontWeight: '700' },
  ttabs: { paddingHorizontal: PAD, gap: 18, marginTop: -2, marginBottom: 14 },
  ttab: { paddingBottom: 6, borderBottomWidth: 1.5, borderBottomColor: 'transparent' },
  ttabText: { color: UI.text3, fontSize: 13, fontWeight: '600' },
  hs: { paddingHorizontal: PAD, gap: 14 },
  hRowTight: { paddingHorizontal: 10, gap: 10 },
  // resume
  resume: {
    flexDirection: 'row',
    gap: 16,
    marginHorizontal: PAD,
    marginTop: 24,
    padding: 14,
    borderRadius: 26,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(245,239,230,0.12)',
  },
  resumeBg: {
    position: 'absolute',
    top: -40,
    left: -40,
    right: -40,
    bottom: -40,
    opacity: 0.85,
  },
  resumeVeil: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(11,10,9,0.42)',
  },
  resumeText: { flex: 1, minWidth: 0 },
  resumeTitle: {
    color: '#FFFFFF',
    fontSize: 24,
    lineHeight: 26,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
    marginTop: 8,
  },
  resumeArtist: { color: 'rgba(245,239,230,0.72)', fontSize: 13, marginTop: 4 },
  resumeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 'auto',
    paddingTop: 12,
  },
  resumePlay: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#F5EFE6',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 8 },
  },
  progTrack: {
    flex: 1,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(245,239,230,0.22)',
    overflow: 'hidden',
  },
  progFill: { height: 2, backgroundColor: '#F5EFE6' },
  // pins
  pins: { flexDirection:'row', paddingHorizontal:10, marginTop:16, flexWrap:'wrap',rowGap:12 },
  pin: { alignItems:'center',justifyContent:'center',minHeight:52,gap:4,paddingVertical:4 },
  pinIcon: {flexDirection:'row',alignItems:'center',justifyContent:'center',maxWidth:'98%'},
  pinLabel: { color:UI.text, fontSize:12.5, fontWeight:'500', maxWidth:'98%',textAlign:'center' },
  divider: {position:'absolute',left:0,height:24,width:1,backgroundColor:UI.fg(.11)},
  badgeText: { color:UI.text2, fontSize:13,fontWeight:'600',fontVariant:['tabular-nums'],flexShrink:1 },
  // picks
  pickLabel: { color: UI.text3, fontSize: 12.5, fontWeight: '500', marginBottom: 8 },
  pickCard: {
    borderRadius: 22,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 14 },
  },
  pickFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%' },
  pickPlay: {
    position: 'absolute',
    right: 14,
    top: 14,
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.38)',
  },
  pickGlow: {
    position: 'absolute',
    width: '90%',
    height: '90%',
    top: '-10%',
    right: '-20%',
    borderRadius: 999,
    opacity: 0.55,
  },
  pickPanel: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16, minHeight: 104 },
  pickSecondary: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, marginTop: 8, marginLeft: 4, borderRadius: 16, borderWidth: 1, borderColor: UI.fg(0.13), backgroundColor: UI.fg(0.04) },
  pickSecondaryText: { color: UI.gold, fontSize: 12, fontWeight: '700' },
  pickKicker: {
    color: 'rgba(255,255,255,0.66)',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  pickTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
    marginTop: 5,
  },
  pickSub: { color: 'rgba(255,255,255,0.74)', fontSize: 12, lineHeight: 17, marginTop: 4 },
  idcard: { flex: 1, padding: 20, justifyContent: 'space-between' },
  idCaps: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.7,
    textTransform: 'uppercase',
  },
  idBig: {
    color: '#FFFFFF',
    fontSize: 60,
    lineHeight: 64,
    fontStyle: 'italic',
    fontWeight: '600',
    letterSpacing: -1.5,
    fontFamily: DISPLAY_SERIF,
  },
  idRow: { flexDirection: 'row', gap: 18, marginBottom: 30 },
  idNum: { color: '#FFFFFF', fontSize: 22, fontWeight: '600', fontFamily: DISPLAY_SERIF },
  idLab: { color: 'rgba(255,255,255,0.7)', fontSize: 11, marginTop: 2 },
  // squares
  sq: { width: 148 },
  sqTitle: { color: UI.text, fontSize: 13.5, fontWeight: '600', marginTop: 8 },
  sqSub: { color: UI.text3, fontSize: 12, marginTop: 2 },
  albumTitle: {
    color: UI.text,
    fontSize: 17,
    lineHeight: 21,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
    marginTop: 10,
  },
  // mixes
  mixCover: {
    width: 160,
    height: 160,
    borderRadius: 18,
    overflow: 'hidden',
    padding: 14,
    justifyContent: 'space-between',
  },
  mixGlow: {
    position: 'absolute',
    width: 170,
    height: 150,
    right: -70,
    top: -60,
    borderRadius: 85,
    opacity: 0.55,
  },
  mixRing: {
    position: 'absolute',
    right: -40,
    top: -40,
    width: 130,
    height: 130,
    borderRadius: 65,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  mixRing2: { right: -20, top: -20, width: 90, height: 90, borderRadius: 45 },
  mixCaps: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 1.6,
  },
  mixWord: {
    color: '#FFFFFF',
    fontSize: 33,
    lineHeight: 33,
    fontStyle: 'italic',
    fontWeight: '600',
    letterSpacing: -0.8,
    fontFamily: DISPLAY_SERIF,
  },
  // memory
  memo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginHorizontal: PAD,
    marginTop: 42,
    padding: 20,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.04),
  },
  memoQuote: {
    color: UI.text,
    fontSize: 23,
    lineHeight: 27,
    fontStyle: 'italic',
    fontWeight: '500',
    fontFamily: DISPLAY_SERIF,
    marginTop: 8,
  },
  memoBold: { fontStyle: 'normal', fontWeight: '600' },
  memoryMeta: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 9 },
  memoryDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: UI.gold },
  memoryMetaText: { flex: 1, color: UI.text3, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.2 },
  memoActs: { flexDirection: 'row', gap: 8, marginTop: 12 },
  ghost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 17,
    backgroundColor: UI.fg(0.1),
    borderWidth: 1,
    borderColor: UI.fg(0.1),
  },
  ghostText: { color: UI.text, fontSize: 12.5, fontWeight: '600' },
  fan: { width: 84, height: 96 },
  fanItem: {
    position: 'absolute',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 8 },
  },
  memoClose: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.06),
  },
  // charts
  no1: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 14,
    marginHorizontal: PAD,
    paddingTop: 6,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: UI.fg(0.1),
  },
  no1Num: { position: 'absolute', left: -6, bottom: 4 },
  no1Text: { flex: 1, minWidth: 0, paddingBottom: 4 },
  no1Title: {
    color: UI.text,
    fontSize: 24,
    lineHeight: 27,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
    marginTop: 6,
  },
  no1Artist: { color: UI.text2, fontSize: 12.5, marginTop: 4 },
  rankList: { marginHorizontal: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: PAD, paddingTop: 14 },
  chip: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.05),
    justifyContent: 'center',
  },
  chipHi: { backgroundColor: UI.text, borderColor: 'transparent' },
  chipText: { color: UI.text2, fontSize: 12.5, fontWeight: '600' },
  seeAll: { alignItems: 'center', paddingVertical: 14 },
  emptyText: { color: UI.text3, fontSize: 13.5 },
  // radio
  st: { width: 96, alignItems: 'center' },
  stArt: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: UI.surface('#1B1B24'),
    borderWidth: 2,
    borderColor: UI.fg(0.08),
  },
  liveTag: {
    position: 'absolute',
    bottom: -6,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#0D0B09',
  },
  resumeLive: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#FF5A5A' },
  liveText: { color: '#F5EFE6', fontSize: 8.5, fontWeight: '800', letterSpacing: 1 },
  stName: {
    color: UI.text,
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 14,
    textAlign: 'center',
    maxWidth: 96,
  },
  stSub: { color: UI.text3, fontSize: 11, textAlign: 'center', maxWidth: 96 },
  // explore
  genres: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: PAD },
  genre: {
    width: '48%',
    flexGrow: 1,
    height: 92,
    borderRadius: 16,
    overflow: 'hidden',
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: 'flex-end',
  },
  genreIcon: { position: 'absolute', right: -6, top: 4, transform: [{ rotate: '18deg' }] },
  genreText: {
    color: '#FFFFFF',
    fontSize: 23,
    fontStyle: 'italic',
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
  },
  xl: { marginHorizontal: PAD, marginTop: 18 },
  xlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: UI.fg(0.1),
  },
  xlN: {
    width: 20,
    color: UI.gold,
    fontSize: 13,
    fontStyle: 'italic',
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
  },
  xlTitle: {
    color: UI.text,
    fontSize: 19,
    lineHeight: 23,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
  },
  xlSub: { color: UI.text3, fontSize: 12, marginTop: 2 },
}));
