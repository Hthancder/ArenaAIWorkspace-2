import type { DownloadedTrackMeta, Track } from '../../types/music';
import type { RepeatMode } from '../../constants/preferences';
import { privateDeviceTrack } from '../audio/devicePlayback';
import { measuredSeconds } from './scheduledTrackSelection';

export function canCountUpcoming(track: Track, online: boolean, downloads: Readonly<Record<string, DownloadedTrackMeta>>) {
  return online || privateDeviceTrack(track) || !!downloads[track.id] || track.source === 'synth' || !!track.synthPreset;
}

export function upcomingTiming(queue: readonly Track[], index: number, eligible: (track: Track) => boolean) {
  let known = 0;
  let unknown = 0;
  let skipped = 0;
  for (const track of queue.slice(Math.max(0, index + 1))) {
    if (!eligible(track)) {
      skipped++;
      continue;
    }
    const seconds = track.isLive ? 0 : measuredSeconds(track);
    if (seconds) known += seconds;
    else unknown++;
  }
  return { known, unknown, skipped };
}

export function queueTimingLabel(timing: ReturnType<typeof upcomingTiming>, vi: boolean): string {
  const { known, unknown, skipped } = timing;
  const clock = Math.floor(known / 60) + ':' + String(known % 60).padStart(2, '0');
  const parts = [];
  if (known) parts.push(vi ? clock + ' đã biết' : clock + ' known');
  if (unknown) parts.push(vi ? `${unknown} bài chưa rõ thời lượng` : `${unknown} with unknown duration`);
  if (skipped) parts.push(vi ? `${skipped} bài sẽ được bỏ qua` : `${skipped} would be skipped`);
  return parts.join(' · ');
}

export function queueTimingReply(
  timing: ReturnType<typeof upcomingTiming>, shuffle: boolean, repeat: RepeatMode, vi: boolean
): string {
  const label = queueTimingLabel(timing, vi);
  if (!label) return vi ? 'Hàng chờ không có bài sau bài hiện tại.' : 'There are no tracks after the current song.';
  const intro = vi ? 'Các bài sau bài hiện tại: ' : 'Tracks after the current song: ';
  const order = shuffle || repeat !== 'OFF'
    ? (vi ? ' Chế độ trộn hoặc lặp có thể đổi thứ tự phát.' : ' Shuffle or repeat can change what plays next.')
    : '';
  return intro + label + '.' + order;
}
