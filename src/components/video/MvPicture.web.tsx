// On web Expo's replace() plays before React applies src, and its video views
// seek one another on both seeking and seeked. Keep ONE muted decoder instead.
// The existing host still owns the source, live/idle policy, audio clock and sync.
import { EventEmitter } from 'expo';
import type { VideoPlayer, VideoPlayerStatus, VideoSourceObject, VideoViewProps } from 'expo-video';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';

type Layer = 'window' | 'ambient' | 'stage' | 'full';
type Slot = { node: HTMLDivElement; layer: Layer; fit: string };
const rank = { window: -1, ambient: 0, stage: 1, full: 2 };
const fill = { width: '100%', height: '100%', display: 'block' };
// The reflection is blurred over the room. Copy its colours, not a second
// movie-sized raster at the display's frame rate. The visible video stays untouched.
const AMBIENT_EDGE = 256;
const AMBIENT_INTERVAL = 1000 / 12;

class BrowserPicture extends EventEmitter<{
  statusChange: (e: { status: VideoPlayerStatus }) => void;
  videoTrackChange: (e: { videoTrack: { size: { width: number; height: number } } }) => void;
}> {
  private video?: HTMLVideoElement;
  private slots = new Set<Slot>();
  private ambient?: HTMLCanvasElement;
  private stopFrame?: () => void;
  status: VideoPlayerStatus = 'idle';
  // Only the decorative wallpaper player opts in before loading a source.
  loop = false;
  get playing() { return !!this.video && !this.video.paused; }
  get duration() { return this.video?.duration || 0; }
  get currentTime() { return this.video?.currentTime || 0; }
  set currentTime(t: number) { if (this.video) this.video.currentTime = t; }
  get playbackRate() { return this.video?.playbackRate ?? 1; }
  set playbackRate(r: number) { if (this.video) this.video.playbackRate = r; }

  private update(status: VideoPlayerStatus) {
    // A blocked/failed source is terminal until an explicit retry or replacement.
    if (status === this.status || this.status === 'error') return;
    this.status = status;
    this.emit('statusChange', { status });
  }

  play() {
    const v = this.video;
    if (!v || !v.isConnected || !v.paused || this.status === 'error') return;
    v.play().catch((e) => {
      // Pause, withdrawal of a surface and a replacement can cancel pending play.
      if (v === this.video && e?.name !== 'AbortError') this.update('error');
    });
  }

  pause() { this.video?.pause(); }

  async replaceAsync(source: (VideoSourceObject & { uri: string }) | null) {
    this.release();
    if (!source) return;
    const v = this.video = document.createElement('video');
    v.muted = v.defaultMuted = true;
    v.loop = this.loop;
    v.playsInline = true;
    v.disablePictureInPicture = true;
    v.preload = 'auto';
    Object.assign(v.style, fill);
    this.status = 'loading';
    v.onloadedmetadata = () => this.emit('videoTrackChange', {
      videoTrack: { size: { width: v.videoWidth, height: v.videoHeight } },
    });
    v.onloadeddata = () => {
      // Reattach if a fast same-track replacement retained the mounted surface.
      if (this.slots.size) this.place();
      this.update('readyToPlay');
    };
    v.oncanplay = () => this.update('readyToPlay');
    v.onwaiting = () => this.update('loading');
    v.onerror = () => this.update('error');
    v.onplaying = v.onpause = v.onseeked = () => this.mirror();
    v.src = source.uri;
  }

  release() {
    this.stopFrame?.();
    this.stopFrame = undefined;
    this.ambient?.remove();
    this.ambient = undefined;
    const v = this.video;
    if (!v) return;
    this.video = undefined;
    this.status = 'idle';
    v.onloadedmetadata = v.onloadeddata = v.oncanplay = v.onwaiting = v.onerror = null;
    v.onplaying = v.onpause = v.onseeked = null;
    v.pause();
    v.remove();
    v.removeAttribute('src');
    v.load();
  }

  attach(slot: Slot) {
    this.slots.add(slot);
    this.place();
    return () => {
      this.slots.delete(slot);
      this.place();
    };
  }

  // Keep the single muted decoder attached while all regular surfaces are away.
  // The floating canvas reads this exact element; no second URL, stream or audio track.
  retainForWindow() {
    const video = this.video;
    if (!video) return;
    const node = document.createElement('div');
    node.hidden = true;
    document.body.appendChild(node);
    const detach = this.attach({ node, layer: 'window', fit: 'contain' });
    return {
      video,
      release() { detach(); node.remove(); },
    };
  }

  private place() {
    const v = this.video;
    if (!v) return;
    const [front, other] = [...this.slots].sort((a, b) => rank[b.layer] - rank[a.layer]);
    if (front) {
      v.style.objectFit = front.fit;
      if (v.parentNode !== front.node) front.node.appendChild(v);
    } else v.remove();
    // Only the blurred backdrop needs a copy. It never opens a second stream.
    if (front?.layer === 'stage' && other?.layer === 'ambient') {
      const canvas = this.ambient ??= document.createElement('canvas');
      Object.assign(canvas.style, fill, { objectFit: other.fit });
      if (canvas.parentNode !== other.node) other.node.appendChild(canvas);
    } else {
      this.ambient?.remove();
      this.ambient = undefined;
    }
    this.mirror();
  }

  private mirror() {
    this.stopFrame?.();
    this.stopFrame = undefined;
    const v = this.video, canvas = this.ambient;
    if (!v || !canvas) return;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return;
    let lastDrawAt = -Infinity;
    let lastMediaTime = -Infinity;
    const paint = (now: number, mediaTime: number, fresh = false) => {
      if (v !== this.video || canvas !== this.ambient) return;
      // A source/pane attach or a paused manual seek gets an immediate still.
      // Between those events, sample only new video frames and never a hidden page.
      if (!document.hidden && v.readyState >= 2 && v.videoWidth && v.videoHeight &&
          (fresh || (mediaTime !== lastMediaTime && now - lastDrawAt >= AMBIENT_INTERVAL - 2))) {
        const scale = Math.min(1, AMBIENT_EDGE / Math.max(v.videoWidth, v.videoHeight));
        const width = Math.max(1, Math.round(v.videoWidth * scale));
        const height = Math.max(1, Math.round(v.videoHeight * scale));
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        context.drawImage(v, 0, 0, width, height);
        lastDrawAt = now;
        lastMediaTime = mediaTime;
      }
      if (v.paused || v.ended || v.readyState < 2 || !canvas.isConnected) {
        this.stopFrame = undefined;
        return;
      }
      if (typeof v.requestVideoFrameCallback === 'function') {
        const id = v.requestVideoFrameCallback((t, frame) => paint(t, frame.mediaTime));
        this.stopFrame = () => v.cancelVideoFrameCallback(id);
      } else {
        const id = requestAnimationFrame(t => paint(t, v.currentTime));
        this.stopFrame = () => cancelAnimationFrame(id);
      }
    };
    paint(performance.now(), v.currentTime, true);
  }
}

export function useMvPlayer(_nativeSetup: (p: VideoPlayer) => void) {
  const [player] = useState(() => new BrowserPicture());
  useEffect(() => () => player.release(), [player]);
  return player;
}

export function VideoView({ player, layer, style, contentFit = 'contain', onFirstFrameRender }:
  Omit<VideoViewProps, 'player'> & { player: BrowserPicture; layer: Layer }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const detach = player.attach({ node: ref.current, layer, fit: contentFit });
    onFirstFrameRender?.();
    return detach;
  }, [player, layer, contentFit, onFirstFrameRender]);
  return <View style={style} pointerEvents="none"><div ref={ref} style={fill} /></View>;
}
