import type { Track } from '../../types/music';
import {editionKey,samePlaybackRecording} from '../playback/recordingIdentity';

/** A row can toggle the current recording if we know its occurrence. IDs
 * alone are ambiguous in playlists. After filtering, reordering or editing,
 * unknown is preferable to restarting a different occurrence. */
export function collectionCursor(list: readonly Track[], queue: readonly Track[], index: number) {
  const current = queue[index];
  if (!current) return -1;
  const same=samePlaybackRecording;
  const aligned=(t:Track,u:Track)=>same(t,u)&&editionKey(t)===editionKey(u);
  let first = -1;
  for (let i = 0; i < list.length; i++) {
    if (!same(list[i], current)) continue;
    if (first >= 0) return list.length === queue.length &&
      list.every((song, pos) => aligned(song, queue[pos])) ? index : -1;
    first = i;
  }
  if (first >= 0 && queue.some((song, i) => i !== index && same(song, current))) return -1;
  return first;
}

/** playTrack resolves an occurrence by object identity first. Two rows can
 * share the same object before a list has made a roundtrip through storage. */
export function occurrenceForPlayback(list: Track[], index: number) {
  const track = list[index];
  if (list.indexOf(track) === index) return { track, list };
  const queue = list.slice();
  queue[index] = { ...track };
  return { track: queue[index], list: queue };
}

/** Unbiased Fisher-Yates, without mutating a saved order or a live queue. */
export function shuffledTracks(tracks: readonly Track[]) {
  const songs = tracks.slice();
  for (let i = songs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [songs[i], songs[j]] = [songs[j], songs[i]];
  }
  return songs;
}
