// The one music-video player of the app (muted; the audio engine keeps playing the sound).
//
//  • finds the playing song's music video and loads a stream the phone decodes in hardware —
//    or its saved copy (MvCache) when offline / when the copy is at least the quality asked for
//  • auto MV prepares a picture for Player, ambient, requested video sound or an open PiP;
//    audio-only browsing starts no hidden picture. Manual play still uses the camera.
//  • follows the audio: play / pause, seeks (with the seek's own delay measured and allowed
//    for), drift (two gentle speed steps with hysteresis, a seek if far off), holds while the
//    audio buffers; no polling without a visible surface
//  • moves only while a "live" view shows it (the player's video / ambient); everywhere else —
//    menus, the app behind the player — the picture rests on the last scene
//  • looks up the next song's video ahead of time so the audio can start from it directly

import { createMvSync } from '../../services/video/mvSync';
import NetInfo from '@react-native-community/netinfo';
import { useMvPlayer } from './MvPicture';
import { Platform } from 'react-native';
import React, { useEffect, useRef } from 'react';
import { privateDeviceTrack } from '../../services/audio/devicePlayback';
import { useHolySic } from '../../context/HolySicContext';
import { PlaybackClock } from '../../services/audio/playbackClock';
import {
  useVideoHidden,
  useVideoState,
  videoWanted,
  VideoLive,
  VideoState,
  VideoStore,
} from '../../services/video/videoStore';
import { MvCache, SavedMv } from '../../services/video/mvCache';
import {
  findMusicVideo,
  matchMusicVideo,
  peekMusicVideo,
  resolveVideoStream,
  warmVideoCache,
  mvChoiceOf,
  MvPicks,
} from '../../services/video/videoService';
import { useAppActive } from '../../services/appActivity';
import { Pip, usePipState } from '../../services/pip/pip';

/** seconds the picture runs ahead of the music (MV options › Timing): every video + this song */
export function mvShift(
  p: { mvOffsetAll?: number; mvOffsets?: Record<string, number> },
  trackId: string | null | undefined
): number {
  const ms = (p.mvOffsetAll || 0) + ((trackId && p.mvOffsets?.[trackId]) || 0);
  return Math.max(-10, Math.min(10, ms / 1000));
}

export const MusicVideoHost: React.FC = () => {
  const {
    currentTrack,
    isPlayerOpen,
    queuePlaybackToken,
    isPlaying,
    prefs,
    isOnline,
    queue,
    queueIndex,
    resolvedStream,
    switchToVideoAudio,
    isBuffering,
  } = useHolySic();
  const player = useMvPlayer((p) => {
    p.muted = true;
    // picture only: never take the audio session from the music engine
    p.audioMixingMode = 'mixWithOthers';
    p.loop = false;
    p.showNowPlayingNotification = false;
    p.staysActiveInBackground = false;
    p.preservesPitch = true;
    p.timeUpdateEventInterval = 0;
    // a seek may land within 0.1 s of the target: much faster than frame-exact (no decoding from
    // the previous keyframe), and the sync loop measures where it actually landed anyway
    try {
      p.seekTolerance = { toleranceBefore: 0.1, toleranceAfter: 0.1 };
      p.bufferOptions = { preferredForwardBufferDuration: 20, waitsToMinimizeStalling: true };
    } catch {
      // not on this platform
    }
  });
  VideoStore.player = player;
  const { videoId, requested, attempt, status: vStatus, trackId: vTrack } = useVideoState();

  const live = useRef({ isPlaying, isBuffering, prefs });
  live.current = { isPlaying, isBuffering, prefs };
  const loaded = useRef(false);
  const sync = useRef<ReturnType<typeof createMvSync> | null>(null);
  const wake = useRef<(() => void) | null>(null);

  const switched = useRef<Set<string>>(new Set());
  const lastAttempt = useRef(0);

  useEffect(() => {
    warmVideoCache();
    MvCache.ready();
  }, []);
  // the user picked another video (or none) for a song: its sound may follow the new one again
  const curId = useRef<string | undefined>(undefined);
  curId.current = currentTrack?.id;
  useEffect(
    () =>
      MvPicks.subscribe(() => {
        if (curId.current) switched.current.delete(curId.current);
      }),
    []
  );

  const enabled = videoWanted(prefs.musicVideo, currentTrack);
  const appActive = useAppActive();
  const hidden = useVideoHidden();
  const pip = usePipState();
  const trackId = currentTrack?.id;
  const preferringDevice=!!currentTrack&&mvChoiceOf(currentTrack)?.preferSaved===true;
  // Connectivity and streaming-quality preferences are not dependencies of
  // an explicitly downloaded choice. Do not empty its player on reconnect.
  const loadOnline=isOnline&&!preferringDevice;
  const streamingHeight=preferringDevice?undefined:prefs.videoQuality;
  const streamingWifiOnly=preferringDevice?undefined:prefs.videoWifiOnly;
  const autoPlay = prefs.videoAutoPlay !== false;
  const owner = queuePlaybackToken();
  const manual = !!trackId && requested?.trackId === trackId && requested.owner === owner;
  const wantsVideoSound = prefs.videoAudio && !!resolvedStream && !preferringDevice && currentTrack?.source !== 'local' &&
    !resolvedStream?.isOffline;
  const canShowAmbient = !hidden || prefs.videoAmbientWhenHidden !== false;
  const visibleMovie = appActive && (
    (isPlayerOpen && (!hidden || (prefs.videoAmbient && canShowAmbient))) ||
    (prefs.musicVideo && prefs.videoAmbientApp && canShowAmbient)
  ) || (!hidden && prefs.pipVideo && pip.active && Pip.supportsVideo());
  // Keep the same paused picture for a return to Player. A different
  // playback owner cannot inherit that permission to prepare a video.
  const preparedOwner = useRef<{ token: number; id: string } | undefined>(undefined);
  const demand = !!(visibleMovie || wantsVideoSound);
  const prepared = preparedOwner.current?.token === owner && preparedOwner.current?.id === trackId;
  const asked = manual || (autoPlay && (demand || prepared));

  // ── find + load the video for the playing song ──
  useEffect(() => {
    let cancelled = false;
    loaded.current = false;
    try { player.pause(); } catch { /* no previous item */ }
    const tr = currentTrack;
    const off = (patch: Partial<VideoState>) => {
      VideoStore.set({ synced: false, local: false, height: undefined, ...patch });
      try {
        player.pause();
      } catch {
        // not loaded
      }
    };
    if (!enabled || !tr) {
      off({ status: 'off', trackId: tr?.id ?? null, videoId: null });
      return;
    }
    if (tr.isLive || tr.source === 'radio' || tr.source === 'synth') {
      off({ status: 'none', issue:'unsupported', trackId: tr.id, videoId: null });
      return;
    }
    if (!asked) {
      off({ status: 'idle', trackId: tr.id, videoId: null });
      return;
    }
    if (autoPlay) preparedOwner.current = { token: owner, id: tr.id };
    const want = live.current.prefs.videoQuality || 720;
    const open = async (
      uri: string,
      opts: { headers?: Record<string, string>; hls?: boolean },
      meta: { label: string; height: number; local: boolean }
    ) => {
      try {
        await player.replaceAsync({
          uri,
          headers: opts.headers,
          contentType: opts.hls ? 'hls' : 'progressive',
        });
      } catch {
        if (!cancelled) VideoStore.set({ status: 'error' });
        return false;
      }
      if (cancelled) return false;
      // Ignore readiness events from the old source while resolving its replacement.
      sync.current = createMvSync();
      loaded.current = true;
      const status = player.status;
      VideoStore.set({
        label: meta.label, height: meta.height, local: meta.local,
        status: status === 'readyToPlay' ? 'ready' : status === 'error' ? 'error' : 'loading',
      });
      return true;
    };
    /** the saved copy, if it may be used: offline, or at least the quality asked for */
    const savedCopy = async (m: SavedMv | undefined, online: boolean) => {
      if (!m || (online && m.height < want)) return null;
      const uri = await MvCache.playableUri(m);
      return uri ? { m, uri } : null;
    };
    (async () => {
      await Promise.all([MvCache.ready(),warmVideoCache()]);
      if (cancelled) return;
      // the user said this song has no video: nothing to look up (not even a saved copy)
      const pick = mvChoiceOf(tr);
      if (pick && !pick.id) {
        off({ status: 'none', issue:'declined', trackId: tr.id, videoId: null });
        return;
      }
      // 1) a copy saved for this song: no lookup, no network (not if another video was picked)
      const known = peekMusicVideo(tr);
      const own = known ? MvCache.byVideo(known) : MvCache.byTrack(tr.id);
      const privateSong = privateDeviceTrack(tr);
      const deviceChoice=pick?.preferSaved===true;
      const available=deviceChoice&&own&&!await MvCache.canUseSavedChoice(own,tr.id)?undefined:own;
      if(cancelled)return;
      const direct = await savedCopy(available, loadOnline && !deviceChoice && !privateSong && !live.current.prefs.videoWifiOnly);
      if (cancelled) return;
      if (direct) {
        VideoStore.set({
          status: 'loading',
          trackId: tr.id,
          videoId: direct.m.videoId,
          synced: false,
        });
        await open(direct.uri, {}, { label: direct.m.label, height: direct.m.height, local: true });
        return;
      }
      if(deviceChoice){
        off({status:'none',issue:'missing-local',trackId:tr.id,videoId:known||null});
        return;
      }
      if (!loadOnline) {
        off({ status:'offline', trackId:tr.id, videoId:known || null });
        return;
      }
      // Never use a file name or private tags as an implicit web query.
      // An explicit pick only needs its public video ID, not the local song.
      if (privateSong && !pick?.id) {
        off({ status:'none', issue:'private', trackId:tr.id, videoId:null });
        return;
      }
      if (live.current.prefs.videoWifiOnly) {
        const net = await NetInfo.fetch().catch(() => null);
        if (net && net.type !== 'wifi' && net.type !== 'ethernet' && net.type !== 'unknown') {
          if (!cancelled) off({ status: 'wifi', trackId: tr.id, videoId: known || null });
          return;
        }
      }
      if (cancelled) return;
      VideoStore.set({
        status: 'searching',
        trackId: tr.id,
        videoId: null,
        synced: false,
        local: false,
      });
      // a retry (the "search again" button) ignores a remembered "no video"
      const fresh = (attempt || 0) > 0 && attempt !== lastAttempt.current;
      lastAttempt.current = attempt || 0;
      const {id,issue} = await matchMusicVideo(tr, { fresh });
      if (cancelled) return;
      if (!id) {
        off({ status: 'none', issue, videoId: null });
        return;
      }
      VideoStore.set({ status: 'loading', videoId: id });
      // 2) the same video saved for another song (a cover, a remaster…)
      const shared = await savedCopy(MvCache.byVideo(id), true);
      if (cancelled) return;
      if (shared) {
        await open(shared.uri, {}, { label: shared.m.label, height: shared.m.height, local: true });
        return;
      }
      // 3) stream it (resolved streams are reused for an hour)
      const stream = await resolveVideoStream(id, want, fresh).catch(() => null);
      if (cancelled) return;
      if (!stream) {
        // A failed quality upgrade needn't hide an already saved edition.
        const backup = await savedCopy(MvCache.byVideo(id), false);
        if (cancelled) return;
        if (backup) {
          await open(backup.uri,{}, {label:backup.m.label,height:backup.m.height,local:true});
          return;
        }
        VideoStore.set({ status: 'error' });
        return;
      }
      await open(
        stream.url,
        { headers: stream.headers, hls: stream.isHls },
        { label: stream.label, height: stream.height, local: false }
      );
    })().catch(()=>{
      if(!cancelled)off({status:'error',trackId:tr.id,videoId:null});
    });
    return () => {
      cancelled = true;
      if (Platform.OS === 'web') void player.replaceAsync(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, owner, enabled, asked, loadOnline, streamingHeight, streamingWifiOnly, attempt]);

  // ready / failed / picture size
  useEffect(() => {
    const subs = [
      player.addListener('statusChange', ({ status }) => {
        if (!loaded.current) return;
        const st = VideoStore.get();
        if (status === 'readyToPlay' && (st.status === 'loading' || st.status === 'error'))
          VideoStore.set({ status: 'ready' });
        else if (status === 'error' && (st.status === 'loading' || st.status === 'ready')) VideoStore.set({ status: 'error' });
      }),
      player.addListener('videoTrackChange', ({ videoTrack }) => {
        const w = videoTrack?.size?.width || 0;
        const h = videoTrack?.size?.height || 0;
        if (w > 0 && h > 0) VideoStore.set({ aspect: w / h });
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [player]);

  // ── audio from the same video (exact sync) ──
  const mvId = currentTrack?.mvId;
  const streamLabel = resolvedStream?.sourceLabel;
  useEffect(() => {
    const st = VideoStore.get();
    const tr = currentTrack;
    if (!tr || !st.videoId || st.trackId !== tr.id) return;
    // the sound is from THIS video (not from one picked before it, which was the wrong one)
    const fromVideo =
      (streamLabel === 'YouTube MV' && (tr.mvId === st.videoId || tr.id.startsWith('ytv-'))) ||
      (resolvedStream?.source === 'innertube' && tr.videoId === st.videoId);
    VideoStore.set({ synced: fromVideo });
    if (
      fromVideo ||
      st.status !== 'ready' ||
      // A local picture choice must not retarget buffered/playing audio
      // or fail over to remote video audio after a reconnect.
      mvChoiceOf(tr)?.preferSaved ||
      !prefs.videoAudio ||
      !resolvedStream ||
      resolvedStream.isOffline ||
      tr.source === 'local' ||
      switched.current.has(tr.id)
    )
      return;
    // switch once per song, only while it plays (so a paused song isn't started)
    if (!isPlaying) return;
    switched.current.add(tr.id);
    switchToVideoAudio(st.videoId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamLabel, mvId, prefs.videoAudio, isPlaying, videoId, vStatus]);

  // the song turned out to have no video (the user said so, or a new search found none) while its
  // sound still came from the old, wrong one: back to the song's own sound
  useEffect(() => {
    const tr = currentTrack;
    if (!tr || !tr.mvId || tr.id.startsWith('ytv-') || vTrack !== tr.id) return;
    if (vStatus === 'none' && VideoStore.get().issue!=='missing-local' && streamLabel === 'YouTube MV') switchToVideoAudio(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vStatus, vTrack, mvId, streamLabel]);

  // ── follow the audio only while a surface is visible (including a floating web window) ──
  useEffect(() => {
    if (!enabled) return;
    if (!appActive && Platform.OS !== 'web') {
      try {
        if (player.playing) player.pause();
      } catch {
        // not loaded
      }
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let nudgeAt = 0;
    let wasMoving = false;
    let resumePosition = 0;
    let resumeTime = 0;
    const loop = () => {
      clearTimeout(timer);
      const st = VideoStore.get();
      if (!loaded.current || st.status !== 'ready' || !VideoLive.get() ||
          (!appActive && !VideoLive.inWindow())) {
        nudgeAt = 0;
        try { if (player.playing) player.pause(); } catch { /* no item */ }
        return;
      }
      const { isPlaying, isBuffering, prefs } = live.current;
      const moving = isPlaying && !isBuffering;
      const now = Date.now();
      const nudge = !!nudgeAt && now >= nudgeAt;
      if (nudge) nudgeAt = 0;
      try {
        // The last clock sample can predate a long pause. Do not extrapolate
        // paused time into a one-second jump on resume.
        const position = PlaybackClock.get();
        if (moving && !wasMoving) {
          resumePosition = position;
          resumeTime = now;
        }
        wasMoving = moving;
        const rate = PlaybackClock.rate();
        const audio = moving && position === resumePosition && now - resumeTime < 500
          ? position + (now - resumeTime) / 1000 * rate : PlaybackClock.now(moving);
        sync.current?.(player, {
          now, audio, rate,
          shift: mvShift(prefs, st.trackId), moving, nudge,
        });
      } catch { /* player changing source */ }
      timer = setTimeout(loop, moving ? 250 : 1000);
    };
    wake.current = loop;
    const unsubLive = VideoLive.subscribe(loop);
    // A paused seek has no animation or continuous ticks. Show the new still
    // straight away instead of waiting for the one-second idle poll.
    const unsubSeek = PlaybackClock.subscribe(() => {
      if (!live.current.isPlaying && VideoLive.get()) loop();
    });
    const unsubStore = VideoStore.subscribe(loop);
    const unsubDrop = VideoLive.onDrop(() => {
      if (Platform.OS === 'ios') nudgeAt = Date.now() + 250;
    });
    loop();
    return () => {
      wake.current = null;
      clearTimeout(timer);
      unsubLive();
      unsubSeek();
      unsubDrop();
      unsubStore();
    };
  }, [enabled, player, appActive]);

  useEffect(() => {
    wake.current?.();
  }, [isPlaying, isBuffering, prefs.mvOffsets, prefs.mvOffsetAll]);

  // ── look up the next song's video ahead of time ──
  const nextTrack = queue[queueIndex + 1];
  useEffect(() => {
    if (!enabled || !autoPlay || !demand || !isOnline || prefs.videoWifiOnly || !nextTrack || privateDeviceTrack(nextTrack) || privateDeviceTrack(currentTrack)) return;
    const t = setTimeout(() => {
      findMusicVideo(nextTrack).catch(() => {});
    }, 8000);
    return () => clearTimeout(t);
  }, [enabled, autoPlay, demand, isOnline, prefs.videoWifiOnly, nextTrack,currentTrack]);

  return null;
};
