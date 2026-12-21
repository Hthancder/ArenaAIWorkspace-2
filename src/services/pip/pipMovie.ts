// Document PiP only. Keep untrusted/cross-origin video pixels on their own canvas: never
// draw them into the origin-clean canvas used by the browser's video-only PiP fallback.
import type { HolySicPreferences } from '../../constants/preferences';
import { VideoHidden, VideoLive, VideoStore, type VideoStatus } from '../video/videoStore';

type Layout = 'off' | HolySicPreferences['pipCaptionPosition'];
export interface WindowOptions {
  trackId?: string;
  playbackToken: () => number;
  vi: boolean;
  layout: Layout;
  onCaptions: (next: Layout) => void;
  onReturn: (pane: 'artwork' | 'lyrics') => void;
}
type WindowSource = { video: HTMLVideoElement; release(): void };
type MovieDecoder = { retainForWindow?(): WindowSource | undefined };

function cardReason(status: VideoStatus, vi: boolean): string {
  switch (status) {
    case 'off': return vi ? 'MV đang tắt' : 'Music video is off';
    case 'idle': return vi ? 'Chưa mở MV' : 'Video not opened';
    case 'searching': return vi ? 'Đang tìm MV' : 'Finding the video';
    case 'loading':
    case 'ready': return vi ? 'Đang nạp MV' : 'Loading the video';
    case 'offline': return vi ? 'MV cần mạng' : 'Video needs a connection';
    case 'wifi': return vi ? 'MV chờ Wi-Fi' : 'Video waiting for Wi-Fi';
    case 'none': return vi ? 'Chưa có MV để phát' : 'No playable video';
    case 'error': return vi ? 'MV chưa phát được' : 'Video could not play';
  }
}

export class PipMovie {
  private readonly image: HTMLCanvasElement;
  private readonly surface: CanvasRenderingContext2D | null;
  private readonly caption: HTMLDivElement;
  private readonly status: HTMLDivElement;
  private readonly statusText: HTMLSpanElement;
  private reason = '';
  private failure = '';
  private source?: WindowSource;
  private lastFrame = -1;
  private lastSelection?: string;
  private off: (() => void)[] = [];

  constructor(private stage: HTMLElement, private button: HTMLButtonElement, private card: HTMLCanvasElement,
              refresh: () => void) {
    const d = stage.ownerDocument;
    this.image = d.createElement('canvas');
    this.surface = this.image.getContext('2d', { alpha: false });
    this.caption = d.createElement('div');
    this.caption.className = 'line';
    this.status = d.createElement('div');
    this.status.className = 'movie-status';
    this.status.setAttribute('role', 'status');
    this.statusText = d.createElement('span');
    this.status.appendChild(this.statusText);
    stage.append(this.image, this.caption, this.status);
    this.hide();
    this.off = [VideoStore.subscribe(refresh), VideoHidden.subscribe(refresh)];
  }

  private hide() {
    this.image.hidden = this.caption.hidden = this.button.hidden = true;
    this.card.hidden = false;
    this.lastFrame = -1;
    this.caption.textContent = this.caption.title = '';
    this.button.onclick = null;
  }

  private announce(text: string) {
    if (this.statusText.textContent !== text) this.statusText.textContent = text;
    if (this.status.hidden !== !text) this.status.hidden = !text;
    if (text) this.status.title = text;
  }

  /** Acquire the decoder only for an already-ready, user-visible selection. Never request
   * a video here: manual playback, offline availability, and Wi-Fi limits stay authoritative. */
  sync(options: WindowOptions, lyrics: boolean, synced: boolean) {
    const { trackId, layout, vi } = options;
    const st = VideoStore.get();
    const enabled = !!trackId && layout !== 'off';
    this.failure = vi ? 'Không hiện được MV' : 'Video can’t be shown';
    const hidden = VideoHidden.get();
    this.reason = !enabled ? '' : hidden ? (vi ? 'Đã ẩn MV' : 'Video hidden')
      : cardReason(st.trackId === trackId ? st.status : 'idle', vi);
    const eligible = !!trackId && trackId === st.trackId && !!st.videoId &&
      st.status === 'ready' && layout !== 'off' && !hidden && !!this.surface;
    const selection = eligible ? JSON.stringify([trackId, st.videoId, st.attempt]) : undefined;
    if (!eligible || selection !== this.lastSelection || !this.source?.video.currentSrc) {
      this.source?.release();
      this.source = undefined;
      this.lastSelection = selection;
      this.hide();
    }
    this.announce(this.image.hidden ? this.reason : '');
    if (!eligible) return;
    if (!this.source) {
      const decoder = VideoStore.player as MovieDecoder | null;
      const frame = decoder?.retainForWindow?.();
      if (!frame) return;
      const drop = VideoLive.hold(true);
      this.source = { video: frame.video, release: () => { drop(); frame.release(); } };
    }
    this.stage.dataset.layout = layout;
    const next = !lyrics ? 'overlay' : layout === 'overlay' ? 'below' : 'off';
    const label = next === 'off' ? (vi ? 'Ẩn lời' : 'Hide lyrics')
                : next === 'below' ? (vi ? 'Đặt lời dưới MV' : 'Place lyrics below')
                : vi ? 'Hiện lời trên MV' : 'Show lyrics on video';
    this.button.title = label;
    this.button.setAttribute('aria-label', label);
    this.button.setAttribute('aria-pressed', String(lyrics));
    this.button.onclick = () => options.onCaptions(next);
    this.button.hidden = !synced;
  }

  get moving() { return !!this.source; }
  get visible() { return !this.image.hidden; }

  /** Render from the same decoded frame as Player. Captions follow audio, not MV time:
   * the listener may have manually shifted the picture, or the frame may be buffering. */
  draw(line: string) {
    const v = this.source?.video;
    const ctx = this.surface;
    if (!v || !ctx) return false;
    // currentTime advances between decoded frames. Don't redraw a 12fps source at 30fps.
    const frame = v.getVideoPlaybackQuality?.().totalVideoFrames || v.currentTime;
    if (v.readyState >= 2 && !v.seeking && v.videoWidth && v.videoHeight &&
        (this.lastFrame !== frame || this.image.hidden)) {
      const scale = Math.min(1, 960 / v.videoWidth, 720 / v.videoHeight);
      const w = Math.max(1, Math.round(v.videoWidth * scale));
      const h = Math.max(1, Math.round(v.videoHeight * scale));
      if (this.image.width !== w) this.image.width = w;
      if (this.image.height !== h) this.image.height = h;
      try {
        ctx.drawImage(v, 0, 0, w, h);
        this.lastFrame = frame;
        if (this.image.hidden) {
          this.card.hidden = true;
          this.image.hidden = false;
          this.announce('');
        }
      } catch {
        this.hide();
        this.announce(this.failure);
      }
    }
    if (this.image.hidden) return false;
    if (this.caption.textContent !== line) {
      this.caption.textContent = line;
      this.caption.title = line;
      this.caption.hidden = !line;
    }
    return true;
  }

  close() {
    for (const unsub of this.off) unsub();
    this.source?.release();
    this.hide();
  }
}
