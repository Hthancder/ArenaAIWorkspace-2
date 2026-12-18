import {recordingFacts} from '../library/recordingHints';
import type { DownloadedTrackMeta } from '../../types/music';
import { foldDeviceText } from '../search/deviceSearch';
import { sameAudio } from './downloadRecord';

export type DownloadSelection = ReadonlyMap<string, DownloadedTrackMeta>;

export function indexDownloadedSearch(rows: readonly DownloadedTrackMeta[]) {
  return new Map(rows.map(d => [d.track.id, foldDeviceText([
    d.track.title, d.track.artist, d.track.album, d.folder, recordingFacts(d.track),
  ].filter(Boolean).join(' '))]));
}

export function filterDownloaded(rows: DownloadedTrackMeta[], index: ReadonlyMap<string, string>, query: string) {
  const words = foldDeviceText(query).split(' ').filter(Boolean);
  return words.length ? rows.filter(d => {
    const hay = index.get(d.track.id) ?? '';
    return words.every(word => hay.includes(word));
  }) : rows;
}

export function projectDownloadSelection(rows: readonly DownloadedTrackMeta[],
  visible: readonly DownloadedTrackMeta[], selected: DownloadSelection) {
  const matching = selected.size ? visible.filter(d => sameAudio(selected.get(d.track.id), d)) : [];
  const hidden = rows === visible || !selected.size ? 0
    : rows.reduce((count, d) => count + Number(sameAudio(selected.get(d.track.id), d)), 0) - matching.length;
  return { matching, hidden };
}

export function toggleDownloadScope(previous: DownloadSelection, scope: readonly DownloadedTrackMeta[]) {
  const next = new Map(previous);
  const drop = scope.every(row => sameAudio(previous.get(row.track.id), row));
  for (const row of scope) {
    if (drop) next.delete(row.track.id);
    else next.set(row.track.id, row);
  }
  return next;
}
