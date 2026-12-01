// The pieces of the Halo Noir Home: serif section heads that fold, arch artwork, the "keep
// listening" hero, the shortcut doors, curated arch cards, the library circles, the chart with its
// number one, and the discover tabs. Presentational — HomeScreen owns the data.

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  LayoutAnimation,
  Platform,
  ScrollView,
  StyleProp,
  Text,
  View,
  useWindowDimensions,
  ViewStyle,
} from 'react-native';
import { DISPLAY_SERIF } from '../../constants/theme';
import { useOnScreen } from '../../services/appActivity';
import { usePositionSecWhile } from '../../services/audio/playbackClock';
import { DOORS, DoorId } from '../../services/home/homeLayout';
import { usePlayerCovering } from '../../services/ui/playerStack';
import { T as UI, themedSheet } from '../../theme/ui';
import { Track } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { HALO_GOLD } from '../brand/HaloGlow';
import { TrackRow } from '../TrackRow';
import { Tap } from '../ui/Tap';

const ease = () =>
  LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));

/** "Chọn *nhanh*" — a serif title (second word italic) with a caption, a fold chevron and an
 *  optional link on the right. Tapping the title folds / opens the block. */
export const SectionHead: React.FC<{
  title: [string, string];
  sub?: string;
  folded?: boolean;
  onToggle?: () => void;
  right?: React.ReactNode;
  accent: string;
  vi: boolean;
}> = ({ title, sub, folded, onToggle, right, accent, vi }) => {
  // 4" phones: one size down so "Thư viện của bạn" fits beside its link
  const narrow = useWindowDimensions().width < 360;
  return (
    <View style={styles.head}>
      <Tap
        onPress={() => {
          ease();
          onToggle?.();
        }}
        disabled={!onToggle}
        style={styles.headL}
        accessibilityRole="button"
        accessibilityState={{ expanded: !folded }}
        accessibilityLabel={`${title.join(' ')}${folded ? (vi ? ', đang thu gọn' : ', folded') : ''}`}
      >
        <Text numberOfLines={1} style={[styles.headTitle, narrow && { fontSize: 20.5 }]}>
          {title[0]} <Text style={[styles.headItalic, { color: accent }]}>{title[1]}</Text>
        </Text>
        {sub ? (
          <Text numberOfLines={1} style={styles.headSub}>
            {sub}
          </Text>
        ) : null}
      </Tap>
      {!folded && right}
      {onToggle && (
        <Tap
          onPress={() => {
            ease();
            onToggle();
          }}
          hitSlop={8}
          style={styles.fold}
          accessibilityLabel={folded ? (vi ? 'Mở rộng' : 'Expand') : vi ? 'Thu gọn' : 'Fold'}
        >
          <Ionicons
            name={folded ? 'chevron-forward' : 'chevron-down'}
            size={15}
            color={folded ? accent : UI.text3}
          />
        </Tap>
      )}
    </View>
  );
};

export const HeadLink: React.FC<{ label: string; onPress: () => void; color: string }> = ({
  label,
  onPress,
  color,
}) => (
  <Tap onPress={onPress} hitSlop={8} style={styles.link}>
    <Text numberOfLines={1} style={[styles.linkText, { color }]}>
      {label}
    </Text>
  </Tap>
);

/** Artwork with an arched top — the Halo Noir silhouette */
export const Arch: React.FC<{
  uri?: string;
  seed?: string;
  w: number;
  h?: number;
  style?: StyleProp<ViewStyle>;
}> = ({ uri, seed, w, h = w * 1.18, style }) => (
  <ArtworkImage
    source={{ uri }}
    fallbackSeed={seed}
    style={[
      {
        width: w,
        height: h,
        borderTopLeftRadius: w / 2,
        borderTopRightRadius: w / 2,
        borderBottomLeftRadius: 10,
        borderBottomRightRadius: 10,
        backgroundColor: UI.fg(0.06),
      },
      style as any,
    ]}
  />
);

// ─────────────────────────── keep listening ───────────────────────────

const ResumeProgress: React.FC<{ live: boolean; dur: number; frac: number; color: string }> = ({
  live,
  dur,
  frac,
  color,
}) => {
  const covered = usePlayerCovering();
  const pos = usePositionSecWhile(useOnScreen() && !covered && live);
  const f = live && dur > 0 ? Math.min(1, pos / dur) : frac;
  return (
    <View style={styles.progTrack}>
      <View
        style={[styles.progFill, { width: `${Math.max(2, f * 100)}%`, backgroundColor: color }]}
      />
    </View>
  );
};

export const ResumeHero: React.FC<{
  track: Track;
  label: string;
  sub: string;
  live: boolean;
  playing: boolean;
  dur: number;
  frac: number;
  accent: string;
  fontFamily?: string;
  onPlay: () => void;
  onOpen: () => void;
  vi: boolean;
}> = ({ track, label, sub, live, playing, dur, frac, accent, fontFamily, onPlay, onOpen, vi }) => (
  <Tap onPress={onOpen} style={styles.hero} accessibilityLabel={`${label}: ${track.title}`}>
    <Arch uri={track.artworkUrl} seed={track.title + track.artist} w={74} h={88} />
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={1} style={[styles.kicker, { color: UI.gold }]}>
        {label}
      </Text>
      <Text numberOfLines={1} style={styles.heroTitle}>
        {track.title}
      </Text>
      <Text numberOfLines={1} style={[styles.heroSub, { fontFamily }]}>
        {sub}
      </Text>
      <ResumeProgress live={live} dur={dur} frac={frac} color={accent} />
    </View>
    <Tap
      onPress={onPlay}
      style={styles.heroPlay}
      hitSlop={6}
      accessibilityLabel={playing ? (vi ? 'Tạm dừng' : 'Pause') : vi ? 'Phát' : 'Play'}
    >
      <Ionicons
        name={playing ? 'pause' : 'play'}
        size={20}
        color="#0A0A0E"
        style={playing ? undefined : { marginLeft: 2 }}
      />
    </Tap>
  </Tap>
);

/** "Kỷ niệm": a fan of three arches from that day, a serif line, play */
export const MemoryCard: React.FC<{
  kicker: string;
  title: [string, string];
  line: string;
  date: string;
  tracks: Track[];
  accent: string;
  onPlay: () => void;
  onShuffle: () => void;
  onDismiss: () => void;
  vi: boolean;
}> = ({ kicker, title, line, date, tracks, accent, onPlay, onShuffle, onDismiss, vi }) => {
  const fan = tracks.slice(0, 3);
  // 4" phones: a tighter fan so the kicker fits
  const narrow = useWindowDimensions().width < 360;
  const aw = narrow ? 40 : 46;
  const step = narrow ? 12 : 17;
  return (
    <View style={styles.memWrap}>
      <LinearGradient
        colors={[accent + '33', accent + '0A', 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.memGlow}
        pointerEvents="none"
      />
      <Tap
        onPress={onPlay}
        style={styles.memBody}
        accessibilityLabel={`${kicker}. ${title.join(' ')}. ${line}`}
      >
        <View style={[styles.memFan, { width: aw + step * 2 }, narrow && { marginRight: -4 }]}>
          {fan.map((t, i) => (
            <Arch
              key={t.id}
              uri={t.artworkUrl}
              seed={t.title + t.artist}
              w={aw}
              h={Math.round(aw * 1.22)}
              style={[
                styles.memArch,
                {
                  left: i * step,
                  top: i === 1 ? 0 : 7,
                  zIndex: i === 1 ? 3 : 2 - i,
                  transform: [{ rotate: `${(i - 1) * 7}deg` }],
                },
              ]}
            />
          ))}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={[styles.kicker, styles.memKick, { color: UI.gold }]}>
            {kicker}
          </Text>
          <Text numberOfLines={1} style={styles.heroTitle}>
            {title[0]} <Text style={{ fontStyle: 'italic', color: accent }}>{title[1]}</Text>
          </Text>
          <Text numberOfLines={2} style={styles.heroSub}>
            {line}
          </Text>
          <Text numberOfLines={1} style={styles.memDate}>
            {date}
          </Text>
        </View>
      </Tap>
      <View style={styles.memActs}>
        <Tap
          onPress={onPlay}
          style={[styles.memBtn, { backgroundColor: accent }]}
          accessibilityLabel={vi ? 'Nghe lại' : 'Play again'}
        >
          <Ionicons name="play" size={14} color="#fff" />
          <Text style={styles.memBtnText}>{vi ? 'Nghe lại' : 'Play again'}</Text>
        </Tap>
        <Tap
          onPress={onShuffle}
          style={[styles.memBtn, styles.memBtnGhost]}
          accessibilityLabel={vi ? 'Trộn bài' : 'Shuffle'}
        >
          <Ionicons name="shuffle" size={15} color={UI.text} />
        </Tap>
        <View style={{ flex: 1 }} />
        <Tap
          onPress={onDismiss}
          hitSlop={8}
          style={styles.memClose}
          accessibilityLabel={vi ? 'Ẩn kỷ niệm hôm nay' : 'Hide today’s memory'}
        >
          <Ionicons name="close" size={15} color={UI.text3} />
        </Tap>
      </View>
    </View>
  );
};

/** First run / nothing played yet: a warm start instead of an empty card */
export const StartHero: React.FC<{
  title: string;
  sub: string;
  cta: string;
  accent: string;
  onPress: () => void;
}> = ({ title, sub, cta, accent, onPress }) => (
  <Tap onPress={onPress} style={styles.hero}>
    <View style={[styles.startOrb, { borderColor: accent + '66' }]}>
      <Ionicons name="sparkles" size={26} color={HALO_GOLD} />
    </View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={2} style={styles.heroTitle}>
        {title}
      </Text>
      <Text numberOfLines={2} style={styles.heroSub}>
        {sub}
      </Text>
    </View>
    <View style={[styles.startCta, { backgroundColor: accent }]}>
      <Text numberOfLines={1} style={styles.startCtaText}>
        {cta}
      </Text>
    </View>
  </Tap>
);

// ─────────────────────────── doors ───────────────────────────

export const Doors: React.FC<{
  doors: DoorId[];
  badges: Partial<Record<DoorId, string>>;
  onDoor: (id: DoorId) => void;
  onEdit: () => void;
  accent: string;
  vi: boolean;
}> = ({ doors, badges, onDoor, onEdit, accent, vi }) => {
  const [more, setMore] = useState(false);
  const front = doors.map((id) => DOORS.find((d) => d.id === id)!).filter(Boolean);
  const rest = DOORS.filter((d) => !doors.includes(d.id));
  const tile = (d: (typeof DOORS)[number], inDrawer = false) => (
    <Tap
      key={d.id}
      onPress={() => onDoor(d.id)}
      style={inDrawer ? styles.drawerItem : styles.door}
      accessibilityLabel={`${vi ? d.vi : d.en}${badges[d.id] ? `, ${badges[d.id]}` : ''}`}
    >
      <View
        style={[styles.doorIcon, { backgroundColor: d.tint + '1f', borderColor: d.tint + '33' }]}
      >
        <Ionicons name={d.icon as any} size={19} color={d.tint} />
        {badges[d.id] ? (
          <View style={styles.badge}>
            <Text numberOfLines={1} style={styles.badgeText}>
              {badges[d.id]}
            </Text>
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={styles.doorLabel}>
        {vi ? d.vi : d.en}
      </Text>
    </Tap>
  );
  return (
    <View>
      <View style={styles.doorRow}>
        {front.map((d) => tile(d))}
        <Tap
          onPress={() => {
            ease();
            setMore((m) => !m);
          }}
          style={styles.door}
          accessibilityState={{ expanded: more }}
          accessibilityLabel={vi ? 'Thêm lối tắt' : 'More shortcuts'}
        >
          <View
            style={[
              styles.doorIcon,
              more && { borderColor: accent, backgroundColor: accent + '22' },
            ]}
          >
            <Ionicons
              name={more ? 'close' : 'grid-outline'}
              size={18}
              color={more ? accent : UI.text2}
            />
          </View>
          <Text numberOfLines={1} style={styles.doorLabel}>
            {more ? (vi ? 'Đóng' : 'Close') : vi ? 'Thêm' : 'More'}
          </Text>
        </Tap>
      </View>
      {more && (
        <View style={styles.drawer}>
          <View style={styles.drawerGrid}>{rest.map((d) => tile(d, true))}</View>
          <Tap onPress={onEdit} style={styles.drawerEdit}>
            <Ionicons name="create-outline" size={14} color={accent} />
            <Text style={[styles.drawerEditText, { color: accent }]}>
              {vi ? 'Chọn 4 lối tắt ở hàng đầu' : 'Pick the 4 up front'}
            </Text>
          </Tap>
        </View>
      )}
    </View>
  );
};

// ─────────────────────────── curated arch cards ───────────────────────────

export interface CuratedCard {
  id: string;
  kicker: string;
  title: string;
  sub: string;
  colors: [string, string];
  icon?: string;
  /** a 2×2 mosaic of covers (daily mix) */
  mosaic?: string[];
  onPress: () => void;
}

export const CuratedRow: React.FC<{ cards: CuratedCard[]; fontFamily?: string }> = ({
  cards,
  fontFamily,
}) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hRow}>
    {cards.map((c) => (
      <Tap key={c.id} onPress={c.onPress} style={styles.curCard} accessibilityLabel={c.title}>
        <View style={styles.curArch}>
          <LinearGradient
            colors={c.colors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.fill}
          />
          {c.mosaic && c.mosaic.length >= 4 ? (
            <View style={styles.mosaic}>
              {c.mosaic.slice(0, 4).map((u, i) => (
                <ArtworkImage key={i} source={{ uri: u }} style={styles.mosaicTile} />
              ))}
            </View>
          ) : (
            <Ionicons
              name={(c.icon || 'sparkles') as any}
              size={34}
              color="rgba(255,255,255,0.9)"
            />
          )}
          <View style={styles.curTag}>
            <Text style={styles.curTagText}>{c.kicker}</Text>
          </View>
        </View>
        <Text numberOfLines={1} style={styles.curTitle}>
          {c.title}
        </Text>
        <Text numberOfLines={1} style={[styles.curSub, { fontFamily }]}>
          {c.sub}
        </Text>
      </Tap>
    ))}
  </ScrollView>
);

// ─────────────────────────── quick picks (pages of 4) ───────────────────────────

export const QuickPages: React.FC<{ tracks: Track[]; pageW: number }> = ({ tracks, pageW }) => {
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
    >
      {pages.map((p, i) => (
        <View key={i} style={{ width: pageW }}>
          {p.map((t) => (
            <TrackRow key={t.id} track={t} queueContext={tracks} compact swipeable={false} />
          ))}
        </View>
      ))}
    </ScrollView>
  );
};

// ─────────────────────────── library circles ───────────────────────────

export interface ShelfTab {
  id: string;
  label: string;
  items: { track: Track; note: string }[];
}

export const LibraryCircles: React.FC<{
  tabs: ShelfTab[];
  accent: string;
  onAccent: string;
  fontFamily?: string;
  onPlay: (tab: ShelfTab, index: number) => void;
}> = ({ tabs, accent, onAccent, fontFamily, onPlay }) => {
  const [sel, setSel] = useState(tabs[0]?.id);
  const tab = tabs.find((t) => t.id === sel) || tabs[0];
  if (!tab) return null;
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabRow}
      >
        {tabs.map((t) => {
          const on = t.id === tab.id;
          return (
            <Tap
              key={t.id}
              onPress={() => setSel(t.id)}
              style={[styles.tab, on && { backgroundColor: accent, borderColor: accent }]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
            >
              <Text numberOfLines={1} style={[styles.tabText, on && { color: onAccent }]}>
                {t.label}
              </Text>
            </Tap>
          );
        })}
      </ScrollView>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.hRow}
      >
        {tab.items.map((it, i) => (
          <Tap
            key={it.track.id}
            onPress={() => onPlay(tab, i)}
            style={styles.circleCard}
            accessibilityLabel={`${it.track.title}, ${it.track.artist}`}
          >
            <ArtworkImage
              source={{ uri: it.track.artworkUrl }}
              fallbackSeed={it.track.title + it.track.artist}
              style={styles.circle}
            />
            <Text numberOfLines={1} style={[styles.circleTitle, { fontFamily }]}>
              {it.track.title}
            </Text>
            <Text numberOfLines={1} style={[styles.circleNote, { color: accent }]}>
              {it.note || it.track.artist}
            </Text>
          </Tap>
        ))}
      </ScrollView>
    </View>
  );
};

// ─────────────────────────── charts ───────────────────────────

export const ChartBlock: React.FC<{
  segs: { id: string; label: string; list: Track[]; moves?: Map<string, number | 'new'> | null }[];
  accent: string;
  onAccent: string;
  fontFamily?: string;
  playingId?: string;
  onPlay: (t: Track, list: Track[]) => void;
  onAll: (segId: string) => void;
  /** still fetching (spinner) — otherwise an empty chart says so */
  loading?: boolean;
  vi: boolean;
}> = ({ segs, accent, onAccent, fontFamily, playingId, onPlay, onAll, loading, vi }) => {
  const [sel, setSel] = useState(0);
  const seg = segs[sel] || segs[0];
  const list = seg?.list || [];
  const lead = list[0];
  return (
    <View>
      <View style={styles.segRow}>
        <View style={styles.seg}>
          {segs.map((s, i) => {
            const on = i === sel;
            return (
              <Tap
                key={s.id}
                onPress={() => setSel(i)}
                style={[styles.segBtn, on && { backgroundColor: UI.fg(0.14) }]}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Text numberOfLines={1} style={[styles.segText, on && { color: UI.text }]}>
                  {s.label}
                </Text>
              </Tap>
            );
          })}
        </View>
        <View style={styles.liveNote}>
          <View style={styles.liveDot} />
          <Text numberOfLines={1} style={styles.liveNoteText}>
            {vi ? 'HÔM NAY' : 'TODAY'}
          </Text>
        </View>
      </View>
      {!lead && loading ? (
        <ActivityIndicator style={{ marginVertical: 24 }} color={accent} />
      ) : !lead ? (
        <Tap onPress={() => onAll(seg?.id)} style={styles.seeAll}>
          <Text style={styles.emptyText}>
            {vi ? 'Chưa tải được bảng xếp hạng' : 'Couldn’t load the chart'}
          </Text>
          <Text style={[styles.linkText, { color: accent, marginTop: 4 }]}>
            {vi ? 'Mở trang Xếp hạng' : 'Open Charts'}
          </Text>
        </Tap>
      ) : (
        <>
          <Tap
            onPress={() => onPlay(lead, list)}
            style={styles.lead}
            accessibilityLabel={`${vi ? 'Số một hôm nay' : 'Number one today'}: ${lead.title}`}
          >
            <Text style={[styles.leadNum, { color: accent }]}>1</Text>
            <Arch uri={lead.artworkUrl} seed={lead.title} w={58} h={68} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={[styles.kicker, { color: UI.gold }]}>
                {vi ? 'SỐ MỘT HÔM NAY' : 'NUMBER ONE TODAY'}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.leadTitle, playingId === lead.id && { color: accent }]}
              >
                {lead.title}
              </Text>
              <Text numberOfLines={1} style={[styles.heroSub, { fontFamily }]}>
                {lead.artist}
              </Text>
            </View>
            <View style={[styles.leadPlay, { backgroundColor: accent }]}>
              <Ionicons
                name={playingId === lead.id ? 'stats-chart' : 'play'}
                size={15}
                color={onAccent}
                style={playingId === lead.id ? undefined : { marginLeft: 2 }}
              />
            </View>
          </Tap>
          <View style={styles.listCard}>
            {list.slice(1, 5).map((t, i) => (
              <TrackRow
                key={t.id}
                track={t}
                queueContext={list}
                indexBadge={i + 2}
                rankMove={seg?.moves ? (seg.moves.get(t.id) ?? 0) : undefined}
              />
            ))}
            <Tap onPress={() => onAll(seg?.id)} style={styles.seeAll}>
              <Text style={[styles.linkText, { color: accent }]}>
                {vi ? 'Xem top 50 · đổi quốc gia, thể loại' : 'Top 50 · change country, genre'}
              </Text>
            </Tap>
          </View>
        </>
      )}
    </View>
  );
};

// ─────────────────────────── shared styles ───────────────────────────

export const homeStyles = themedSheet(() => ({
  hRow: { paddingHorizontal: 20, gap: 12, paddingBottom: 4 },
  squareCard: { width: 132 },
  squareArt: { width: 132, height: 132, borderRadius: 14, backgroundColor: UI.fg(0.06) },
  squareTitle: { color: UI.text, fontSize: 14, fontWeight: '700', marginTop: 8 },
  squareSub: { color: UI.text3, fontSize: 12.5, marginTop: 2 },
  seg: {
    flexDirection: 'row',
    gap: 3,
    padding: 3,
    borderRadius: 12,
    backgroundColor: UI.fg(0.06),
    alignSelf: 'flex-start',
  },
  segBtn: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: { color: UI.text3, fontSize: 13, fontWeight: '700' },
  listCard: {
    marginHorizontal: 16,
    borderRadius: 18,
    backgroundColor: UI.fg(0.04),
    borderWidth: 1,
    borderColor: UI.fg(0.06),
    paddingVertical: 4,
    overflow: 'hidden',
  },
}));

const styles = themedSheet(() => ({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    marginTop: 26,
    marginBottom: 12,
  },
  headL: { flex: 1, minWidth: 0 },
  headTitle: {
    color: UI.text,
    fontSize: 23,
    fontWeight: Platform.OS === 'ios' ? '600' : '700',
    letterSpacing: -0.3,
    fontFamily: DISPLAY_SERIF,
  },
  headItalic: { fontStyle: 'italic', fontWeight: '500' },
  headSub: { color: UI.text3, fontSize: 12.5, marginTop: 2 },
  fold: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.06),
  },
  link: { paddingHorizontal: 4, paddingVertical: 4, maxWidth: 120 },
  linkText: { fontSize: 13, fontWeight: '700' },
  kicker: { fontSize: 10.5, fontWeight: '800', letterSpacing: 1.3, marginBottom: 3 },
  // memories
  memWrap: {
    marginHorizontal: 16,
    marginTop: 18,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: UI.fg(0.045),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  memGlow: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  memBody: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, paddingBottom: 8 },
  memFan: { height: 66 },
  memArch: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: UI.surface('#121018'),
  },
  memKick: { letterSpacing: 0.8 },
  memDate: { color: UI.text3, fontSize: 11.5, marginTop: 3, letterSpacing: 0.2 },
  memActs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  memBtn: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  memBtnGhost: { paddingHorizontal: 11, backgroundColor: UI.fg(0.08) },
  memBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  memClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.06),
  },
  // hero
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginHorizontal: 16,
    marginTop: 18,
    padding: 12,
    paddingRight: 14,
    borderRadius: 22,
    backgroundColor: UI.fg(0.055),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
  },
  heroTitle: {
    color: UI.text,
    fontSize: 19,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
    letterSpacing: -0.2,
  },
  heroSub: { color: UI.text3, fontSize: 13, marginTop: 2 },
  heroPlay: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  progTrack: {
    height: 3,
    borderRadius: 2,
    backgroundColor: UI.fg(0.12),
    marginTop: 10,
    overflow: 'hidden',
  },
  progFill: { height: 3, borderRadius: 2 },
  startOrb: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: UI.fg(0.04),
  },
  startCta: { paddingHorizontal: 12, height: 34, borderRadius: 17, justifyContent: 'center' },
  startCtaText: { color: '#0A0A0E', fontSize: 13, fontWeight: '800' },
  // doors
  doorRow: { flexDirection: 'row', paddingHorizontal: 12, marginTop: 18 },
  door: { flex: 1, minWidth: 0, alignItems: 'center', gap: 6, paddingVertical: 4 },
  doorIcon: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.05),
  },
  doorLabel: { color: UI.text2, fontSize: 12, fontWeight: '600', maxWidth: '100%' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -8,
    minWidth: 20,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: UI.surface('#1C1C24'),
    borderWidth: 1,
    borderColor: UI.fg(0.14),
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: UI.text, fontSize: 10, fontWeight: '800' },
  drawer: {
    marginHorizontal: 16,
    marginTop: 10,
    padding: 10,
    borderRadius: 20,
    backgroundColor: UI.fg(0.045),
    borderWidth: 1,
    borderColor: UI.fg(0.07),
  },
  drawerGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  drawerItem: { width: '25%', alignItems: 'center', gap: 6, paddingVertical: 2 },
  drawerEdit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    height: 32,
  },
  drawerEditText: { fontSize: 13, fontWeight: '700' },
  // curated
  hRow: { paddingHorizontal: 20, gap: 12, paddingBottom: 4 },
  hRowTight: { paddingHorizontal: 10, gap: 10 },
  curCard: { width: 128 },
  curArch: {
    width: 128,
    height: 156,
    borderTopLeftRadius: 64,
    borderTopRightRadius: 64,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mosaic: {
    width: 84,
    height: 84,
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: 10,
    overflow: 'hidden',
    marginTop: 18,
  },
  mosaicTile: { width: 42, height: 42 },
  curTag: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    paddingHorizontal: 7,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
  },
  curTagText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '900', letterSpacing: 1 },
  curTitle: {
    color: UI.text,
    fontSize: 15.5,
    fontWeight: '600',
    fontFamily: DISPLAY_SERIF,
    marginTop: 8,
  },
  curSub: { color: UI.text3, fontSize: 12, marginTop: 2 },
  // library
  tabRow: { paddingHorizontal: 20, gap: 7, paddingBottom: 12 },
  tab: {
    height: 32,
    paddingHorizontal: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: UI.fg(0.1),
    justifyContent: 'center',
  },
  tabText: { color: UI.text2, fontSize: 13, fontWeight: '700' },
  circleCard: { width: 96, alignItems: 'center' },
  circle: { width: 92, height: 92, borderRadius: 46, backgroundColor: UI.fg(0.06) },
  circleTitle: {
    color: UI.text,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 8,
    textAlign: 'center',
    maxWidth: 96,
  },
  circleNote: { fontSize: 11.5, fontWeight: '600', marginTop: 2, maxWidth: 96 },
  // charts
  segRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  seg: {
    flexDirection: 'row',
    gap: 3,
    padding: 3,
    borderRadius: 12,
    backgroundColor: UI.fg(0.06),
    flexShrink: 1,
  },
  segBtn: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
  },
  segText: { color: UI.text3, fontSize: 13, fontWeight: '700' },
  liveNote: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#F43F5E' },
  liveNoteText: { color: UI.text3, fontSize: 10.5, fontWeight: '800', letterSpacing: 1 },
  lead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 12,
    borderRadius: 20,
    backgroundColor: UI.fg(0.055),
    borderWidth: 1,
    borderColor: UI.fg(0.08),
    overflow: 'hidden',
  },
  leadNum: {
    fontSize: 54,
    lineHeight: 60,
    fontStyle: 'italic',
    fontWeight: '300',
    fontFamily: DISPLAY_SERIF,
    width: 34,
    textAlign: 'center',
    opacity: 0.85,
  },
  leadTitle: { color: UI.text, fontSize: 18, fontWeight: '600', fontFamily: DISPLAY_SERIF },
  leadPlay: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listCard: {
    marginHorizontal: 16,
    borderRadius: 18,
    backgroundColor: UI.fg(0.04),
    borderWidth: 1,
    borderColor: UI.fg(0.06),
    paddingVertical: 4,
    overflow: 'hidden',
  },
  seeAll: { alignItems: 'center', paddingVertical: 12 },
  emptyText: { color: UI.text3, fontSize: 13.5 },
}));
