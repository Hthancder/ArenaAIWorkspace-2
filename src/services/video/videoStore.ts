// Shared state of the music video (one muted player for the whole app, see MusicVideoHost).
// Outside React context on purpose: it changes often and only the video views care.

import type { MatchIssue } from './mvDiscovery';
import { useSyncExternalStore } from 'react';
import type { useMvPlayer } from '../../components/video/MvPicture';

export type VideoStatus =
  | 'off'
  // "Tự phát MV" is off: nothing loads until the camera button asks for this song
  | 'idle'
  | 'searching'
  | 'loading'
  | 'ready'
  | 'none'
  | 'error'
  | 'offline'
  | 'wifi';

export interface VideoState {
  trackId: string | null;
  videoId: string | null;
  status: VideoStatus;
  issue?: MatchIssue;
  /** "720p · H.264 · YouTube visionOS" */
  label?: string;
  /** width / height of the picture */
  aspect: number;
  /** the audio comes from the same video (exact sync) */
  synced: boolean;
  /** playing a saved copy (Settings › Storage › MV đã lưu) */
  local?: boolean;
  /** A manual camera request belongs to one playback occurrence, not the catalog entry. */
  requested?: Readonly<{ trackId: string; owner: number }>;
  /** the picture's height in lines (720…), for the quality sheet */
  height?: number;
  /** bumped by "search again / try again": the host looks the song up afresh */
  attempt?: number;
}

let state: VideoState = {
  trackId: null,
  videoId: null,
  status: 'off',
  aspect: 16 / 9,
  synced: false,
};
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

export const VideoStore = {
  get: () => state,
  set(patch: Partial<VideoState>) {
    const next = { ...state, ...patch };
    if (patch.status && patch.status !== 'none') next.issue = undefined;
    if ((Object.keys(next) as (keyof VideoState)[]).every((k) => next[k] === state[k])) return;
    state = next;
    subs.forEach((f) => f());
  },
  subscribe,
  player: null as ReturnType<typeof useMvPlayer> | null,
  /** Load the current occurrence's video now (auto-play off). */
  request(trackId: string, owner: number) {
    if (state.requested?.trackId === trackId && state.requested.owner === owner) return;
    VideoStore.set({ requested: { trackId, owner } });
  },
  /** Same recording and position, but a new audio decoder. Do not grant a new request. */
  transferRequest(trackId: string, previousOwner: number, owner: number) {
    if (state.requested?.trackId === trackId && state.requested.owner === previousOwner)
      VideoStore.request(trackId, owner);
  },
  /** Look the playing song's video up again (ignores a remembered "no video"). */
  retry(trackId: string, owner: number) {
    VideoStore.set({
      attempt: (state.attempt || 0) + 1,
      requested: { trackId, owner },
    });
  },
};

/** the picture is wanted: "Music video" is on, or the song itself is a video (Search › Video MV) */
export const videoWanted = (musicVideo: boolean | undefined, track?: { id: string } | null) =>
  !!track && (!!musicVideo || track.id.startsWith('ytv-'));

export const useVideoState = () => useSyncExternalStore(subscribe, VideoStore.get, VideoStore.get);

// ── "show the cover instead" (the player's camera button) — this app session ──
// Shared so the app-wide video ambient can follow it too (Settings › Music video › "Ánh sáng
// khi ẩn MV").
let hidden = false;
const hiddenSubs = new Set<() => void>();
export const VideoHidden = {
  get: () => hidden,
  set(v: boolean) {
    if (v === hidden) return;
    hidden = v;
    hiddenSubs.forEach((f) => f());
  },
  subscribe(f: () => void) {
    hiddenSubs.add(f);
    return () => {
      hiddenSubs.delete(f);
    };
  },
};
export const useVideoHidden = () =>
  useSyncExternalStore(VideoHidden.subscribe, VideoHidden.get, VideoHidden.get);

// ── which views are on screen and "live" (the picture moves only while one is) ──
let live = 0;
let windows = 0;
const liveSubs = new Set<() => void>();
const dropSubs = new Set<() => void>();
export const VideoLive = {
  /** A visible Document PiP window can outlive the active tab. */
  inWindow: () => windows > 0,
  hold(inWindow = false) {
    live += 1;
    if (inWindow) windows += 1;
    if (live === 1 || inWindow) liveSubs.forEach((f) => f());
    let done = false;
    return () => {
      if (done) return;
      done = true;
      live = Math.max(0, live - 1);
      if (inWindow) windows = Math.max(0, windows - 1);
      if (live === 0 || inWindow) liveSubs.forEach((f) => f());
      // one view went away while another still shows the picture (the camera button hid the
      // video, the blurred background stays): the host nudges the shared player
      else dropSubs.forEach((f) => f());
    };
  },
  get: () => live > 0,
  /** a view re-attached to the shared player (e.g. after a rotation): have the host seek it so
   *  every layer draws a fresh frame */
  nudge() {
    if (live > 0) dropSubs.forEach((f) => f());
  },
  onDrop(f: () => void) {
    dropSubs.add(f);
    return () => {
      dropSubs.delete(f);
    };
  },
  subscribe(f: () => void) {
    liveSubs.add(f);
    return () => {
      liveSubs.delete(f);
    };
  },
};
