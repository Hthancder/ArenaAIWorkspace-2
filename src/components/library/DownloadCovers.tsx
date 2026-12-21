import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Text } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { sameAudio } from '../../services/download/downloadRecord';
import { missingCoverBatch } from '../../services/download/downloadLibrary';
import type { DownloadedTrackMeta } from '../../types/music';
import { Tap } from '../ui/Tap';

/** Explicit repair only. One action = one short serial batch, scoped to the
 * selection at tap time. Stop/back finishes at most the one already in flight. */
export function useDownloadCovers(items: readonly DownloadedTrackMeta[], compact = false) {
  const { activeTab, prefs, downloads, palette, isOnline, repairDownloadArtwork, showToast } = useHolySic();
  const vi = prefs.language === 'vi';
  const live = useRef(downloads);
  live.current = downloads;
  const ticket = useRef<{ stop: boolean } | null>(null);
  const visible = useRef(true);
  visible.current = activeTab === 'library';
  const attempts = useRef(new Map<string, number>());
  const sequence = useRef(0);
  const [progress, setProgress] = useState<{ done: number; count: number; stop?: boolean } | null>(null);
  useEffect(() => () => { ticket.current = null; }, []);
  useEffect(() => {
    if (activeTab !== 'library' && ticket.current) ticket.current.stop = true;
  }, [activeTab]);
  const batch = useMemo(() => missingCoverBatch(items, attempts.current), [items, !!progress]);
  if (!batch.length && !progress) return null;
  async function repair() {
    if (ticket.current) {
      ticket.current.stop = true;
      setProgress(p => p && { ...p, stop: true });
      return;
    }
    const job = { stop: false };
    ticket.current = job;
    const count = batch.length;
    let done = 0, saved = 0;
    setProgress({ done, count });
    for (const item of batch) {
      if (!visible.current || ticket.current !== job || job.stop) break;
      const id = item.track.id;
      if (!sameAudio(item, live.current[id]) || live.current[id].artworkLocalUri) continue;
      attempts.current.set(id, ++sequence.current);
      try {
        if (await repairDownloadArtwork(id, isOnline)) saved++;
      } catch {
        // A failed source must not interrupt playable audio or block later covers.
      }
      if (ticket.current !== job) return;
      setProgress({ done: ++done, count });
    }
    if (ticket.current !== job) return;
    ticket.current = null;
    setProgress(null);
    if (!visible.current || !done) return;
    showToast(saved
      ? vi ? `Đã lưu ${saved}/${done} ảnh bìa` : `Saved ${saved}/${done} covers`
      : vi ? 'Chưa tìm thấy ảnh bìa. Có thể thử lại sau.' : 'No cover found. Try again later.');
  }
  const count = batch.length;
  const label = progress
    ? (progress.stop ? (vi ? 'Đang dừng' : 'Stopping') : (vi ? 'Dừng' : 'Stop')) + ` · ${progress.done}/${progress.count}`
    : vi ? isOnline ? `Bổ sung ${count} ảnh bìa` : `Tìm bìa trong ${count} tệp`
    : isOnline ? `Get ${count} missing cover${count === 1 ? '' : 's'}` : `Find art in ${count} file${count === 1 ? '' : 's'}`;
  return (
    <Tap
      testID="download-repair-artwork" accessibilityRole="button" accessibilityLabel={label}
      accessibilityHint={!progress ? (vi?'Giữ nguyên phần nhạc đã tải':'Keeps downloaded audio') : undefined}
      disabled={progress?.stop} feedback="opacity" onPress={repair}
      style={{ minHeight: 44, minWidth: 44, flexDirection: compact ? 'column' : 'row', alignItems: 'center',
        justifyContent: 'center', gap: compact ? 1 : 8, alignSelf: compact ? 'center' : 'flex-start' }}
    >
      <Ionicons name={progress ? 'stop-circle-outline' : 'images-outline'} color={palette.accent} size={compact ? 20 : 17} />
      {compact && progress && <Text numberOfLines={1} maxFontSizeMultiplier={1.2}
        style={{ color: palette.accent, fontSize: 10.5, fontVariant: ['tabular-nums'] }}>
        {progress.done}/{progress.count}
      </Text>}
      {!compact && <Text style={{ color: palette.accent, flexShrink: 1, fontSize: 14, fontWeight: '600' }}>{label}</Text>}
    </Tap>
  );
}
