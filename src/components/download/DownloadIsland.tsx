// The download island — a small dark capsule under the status bar (like a Live Activity).
//
//   a download starts  → it drops in expanded: cover, title, "Đang tìm nguồn…" / 42 % · 3,1/7,4 MB
//   ~2.6 s later       → it shrinks to a tiny pill (ring + 42 % or 2/5) and stays out of the way
//   tap the pill       → expanded again for a few seconds; tap expanded → Library › Đã tải
//   swipe it up        → hidden until the next download starts
//   all finished       → "Đã tải xong" with a check for a moment, then it is gone
//
// Settings › Library › "Chỉ báo tải xuống": island (default) · brief (only start & end) · off.
// It never takes touches outside itself and is native-driven (opacity / scale / translate).

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArtworkImage } from '../ArtworkImage';
import { jobFraction, useDownloadSummary } from '../../services/download/downloadJobs';
import { ProgressRing } from '../ui/ProgressRing';
import { Tap } from '../ui/Tap';

type Mode = 'hidden' | 'expanded' | 'compact' | 'finished';

const EXPAND_MS = 2600;
const PEEK_MS = 3800;
const FINISH_MS = 2300;

const mb = (n: number) => (n / 1048576).toFixed(1).replace('.', ',');

export const DownloadIsland: React.FC<{
  accent: string;
  vi: boolean;
  mode: 'island' | 'brief' | 'off';
  onOpen: () => void;
  /** the full player is up: the island sits a little lower, clear of its grabber */
  playerOpen?: boolean;
}> = ({ accent, vi, mode: pref, onOpen, playerOpen }) => {
  const insets = useSafeAreaInsets();
  const sum = useDownloadSummary();
  const [mode, setMode] = useState<Mode>('hidden');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissed = useRef(false);
  const big = useRef(new Animated.Value(0)).current;
  const small = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const modeRef = useRef<Mode>('hidden');
  modeRef.current = mode;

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

  // a new download → expand (again), then shrink (or hide, in "brief")
  useEffect(() => {
    if (!sum.startSeq || pref === 'off') return;
    dismissed.current = false;
    go('expanded', { ms: EXPAND_MS, to: pref === 'brief' ? 'hidden' : 'compact' });
    AccessibilityInfo.announceForAccessibility?.(
      vi ? `Đang tải ${sum.lead?.title ?? ''}` : `Downloading ${sum.lead?.title ?? ''}`
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sum.startSeq]);

  // everything finished → a short "done" (even after a swipe-away: the end is worth knowing)
  useEffect(() => {
    if (!sum.endSeq || pref === 'off') return;
    go('finished', { ms: FINISH_MS, to: 'hidden' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sum.endSeq]);

  useEffect(() => clear, []);

  // the two shapes cross-fade with a little spring: expanded grows out of the pill and back
  useEffect(() => {
    const showBig = mode === 'expanded' || mode === 'finished';
    const showSmall = mode === 'compact';
    if (mode !== 'hidden') drag.setValue(0);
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
  }, [mode, big, small, drag]);

  // swipe up to tuck it away
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_e, g) => drag.setValue(Math.min(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy < -18 || g.vy < -0.5) {
          dismissed.current = true;
          Animated.timing(drag, { toValue: -80, duration: 160, useNativeDriver: true }).start(() =>
            goRef.current('hidden')
          );
        } else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
      },
    })
  ).current;

  if (pref === 'off') return null;
  const lead = sum.lead;
  if (!lead && mode === 'hidden') return null;

  const pct = Math.round(sum.fraction * 100);
  const many = sum.total > 1;
  const allFailed = sum.failed > 0 && sum.done === 0 && sum.active === 0;
  const finished = mode === 'finished';
  const ringColor = finished ? (allFailed ? '#F87171' : '#34D399') : accent;

  let title = '';
  let sub = '';
  if (finished) {
    title = allFailed
      ? vi
        ? 'Không tải được'
        : 'Download failed'
      : many
        ? vi
          ? `Đã tải xong ${sum.done} bài`
          : `Downloaded ${sum.done} songs`
        : vi
          ? 'Đã tải xong'
          : 'Downloaded';
    sub = many
      ? sum.failed
        ? vi
          ? `${sum.failed} bài lỗi · chạm để xem`
          : `${sum.failed} failed · tap to see`
        : vi
          ? 'Nghe được cả khi không có mạng'
          : 'Ready to play offline'
      : lead
        ? `${lead.title} · ${lead.artist}`
        : '';
  } else if (lead) {
    title = many
      ? vi
        ? `Đang tải ${sum.done + sum.failed + 1}/${sum.total} · ${lead.title}`
        : `Downloading ${sum.done + sum.failed + 1}/${sum.total} · ${lead.title}`
      : lead.title;
    sub =
      lead.phase === 'finding'
        ? vi
          ? 'Đang tìm nguồn tốt nhất…'
          : 'Finding the best source…'
        : lead.phase === 'saving'
          ? vi
            ? 'Đang lưu…'
            : 'Saving…'
          : lead.total > 0
            ? `${Math.round(jobFraction(lead) * 100)}% · ${mb(lead.received)}/${mb(lead.total)} MB${lead.quality ? ` · ${lead.quality}` : ''}`
            : `${vi ? 'Đang tải' : 'Downloading'}${lead.quality ? ` · ${lead.quality}` : ''}`;
  }

  const top = insets.top + (playerOpen ? 26 : 4);
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top }]}>
      {/* expanded */}
      <Animated.View
        pointerEvents={mode === 'expanded' || mode === 'finished' ? 'auto' : 'none'}
        {...pan.panHandlers}
        style={[
          styles.bigWrap,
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
          onPress={() => {
            clear();
            setMode('hidden');
            onOpen();
          }}
          style={styles.big}
          accessibilityRole="button"
          accessibilityLabel={`${title}. ${sub}`}
          accessibilityHint={vi ? 'Mở danh sách đã tải' : 'Opens your downloads'}
        >
          <View>
            <ArtworkImage
              source={{ uri: lead?.artworkUrl }}
              fallbackSeed={(lead?.title || '') + (lead?.artist || '')}
              style={styles.art}
            />
            {finished && (
              <View style={[styles.artBadge, { backgroundColor: ringColor }]}>
                <Ionicons name={allFailed ? 'close' : 'checkmark'} size={11} color="#0A0708" />
              </View>
            )}
          </View>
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
            fraction={finished ? 1 : sum.fraction}
            color={ringColor}
          >
            {finished ? (
              <Ionicons name={allFailed ? 'close' : 'checkmark'} size={15} color={ringColor} />
            ) : (
              <Ionicons name="arrow-down" size={13} color="#fff" />
            )}
          </ProgressRing>
          {!finished && (
            <View style={styles.barTrack}>
              <View
                style={[styles.barFill, { backgroundColor: accent, width: `${Math.max(3, pct)}%` }]}
              />
            </View>
          )}
        </Tap>
      </Animated.View>

      {/* compact pill */}
      <Animated.View
        pointerEvents={mode === 'compact' ? 'auto' : 'none'}
        {...pan.panHandlers}
        style={[
          styles.smallWrap,
          {
            opacity: small,
            transform: [
              { translateY: drag },
              { scale: small.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) },
            ],
          },
        ]}
      >
        <Tap
          feedback="scale"
          hitSlop={10}
          onPress={() => go('expanded', { ms: PEEK_MS, to: 'compact' })}
          style={styles.small}
          accessibilityRole="button"
          accessibilityLabel={
            vi
              ? `Đang tải ${sum.active} bài, ${pct} phần trăm`
              : `Downloading ${sum.active} songs, ${pct} percent`
          }
        >
          <ProgressRing size={18} stroke={2.4} fraction={sum.fraction} color={accent}>
            <Ionicons name="arrow-down" size={9} color="#fff" />
          </ProgressRing>
          <Text style={styles.smallText}>
            {many ? `${sum.done + sum.failed}/${sum.total}` : `${pct}%`}
          </Text>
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
  small: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 5,
    paddingRight: 10,
    height: 28,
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
