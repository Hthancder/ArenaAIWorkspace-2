import {HolySicAudioSessionModule as sessionCommands} from '../../../modules/holysic-audio-session';
// Cross-Platform HolySic Audio Engine:
// - Native iOS/Android: expo-audio (AVPlayer background session, silent switch override, native Lock Screen & Dynamic Island controls!)
// - Web: HTML5 Audio + WebAudio 10-Band Parametric EQ, Bass Boost, Reverb & 8D Spatial Panning + MediaSession Lock Screen API

import { AppActivity, ScreenCover } from '../appActivity';
import {scheduledOutputGuard,watchScheduledSound} from './scheduledOutput';
import {locateTimeline,timelineSeek,type Timeline} from './jukeboxTimeline';
import {prepareMedia,type StagedMedia} from '../playback/sessionMedia';
import type {ResolvedStream} from '../../types/music';
import { PlaybackClock } from './playbackClock';
import { perfCount } from '../perfProbe';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { HolySicDSP } from '../../../modules/holysic-dsp';
import { autoPreampDb, bassDbOf, EQ_FREQS, EQ_Q } from './eqCurve';
import { Platform } from 'react-native';
import { AudioLabSettings, Track } from '../../types/music';
import { CROSSFADE_CURVES, CrossfadeCurve, CurveFns, curveOf } from './crossfadeCurves';

export interface SpectrumStatus {
  /** live = real samples flowing; waiting = arming the tap; unsupported = can't read this stream */
  state: 'idle' | 'waiting' | 'live' | 'unsupported';
  /** hls = Apple gives no PCM for HLS streams; cors = browser blocks a cross-origin stream; tap = iOS tap failed */
  reason?: 'hls' | 'cors' | 'tap';
}

/** In-place iterative radix-2 FFT (n must be a power of two) */
function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export interface EngineStatus {
  isPlaying: boolean;
  isBuffering: boolean;
  currentTimeSec: number;
  durationSec: number;
  didJustFinish: boolean;
  error: string | null;
  jukeboxRow?:number;
  /** Local web audio advanced before an early pause stopped the polling clock. */
  pausedAfterProgress?: boolean;
}

/** A loaded but silent device decoder. Ownership moves exactly once to the regular player. */
export type CheckedLocalMedia={media:StagedMedia;adopted:boolean};
type StatusCallback = (status: EngineStatus) => void;
type RemoteActionCallback = (action: 'next' | 'prev' | 'toggle') => void;

class HolySicAudioEngine {
  private nativePlayer: AudioPlayer | null = null;
  /** the lyrics editor's slow-down (null = none) */
  private tempRate: number | null = null;
  /** the song on the Lock Screen card (its own title / artist / cover), for the lyric line */
  private lockTrack: Track | null = null;
  private lockText: { title: string; artist: string; album?: string } | null = null;
  private webAudio: HTMLAudioElement | null = null;
  private webPollTimer: ReturnType<typeof setInterval> | null = null;

  // WebAudio DSP nodes (active whenever CORS permits MediaElementSource)
  private audioCtx: AudioContext | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private bassNode: BiquadFilterNode | null = null;
  private preampNode: GainNode | null = null;
  private pannerNode: StereoPannerNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private eightDTimer: ReturnType<typeof setInterval> | null = null;
  private dspAttachedElements = new WeakSet<HTMLAudioElement>();

  // An ephemeral Workbench sample may only borrow silence. A primary play intent
  // reclaims it synchronously, before the primary source starts, not on a later UI render.
  private sampleInterrupt: (() => void) | null = null;
  private resolving: symbol | null = null;

  reservePrimaryOutput(): () => void {
    this.claimPrimary();
    const owner = this.resolving = Symbol();
    return () => { if (this.resolving === owner) this.resolving = null; };
  }

  borrowSilence(interrupt: () => void): (() => void) | null {
    if (this.sampleInterrupt || this.resolving || this.startTimer || this.isCrossfading()) return null;
    try {
      const p = this.nativePlayer, el = this.webAudio;
      const status = p?.currentStatus;
      if (p && (p.playing || status?.playing || status?.timeControlStatus === 'waitingToPlayAtSpecifiedRate') ||
          el && !el.paused && !el.ended) return null;
    } catch { return null; }
    this.sampleInterrupt = interrupt;
    return () => { if (this.sampleInterrupt === interrupt) this.sampleInterrupt = null; };
  }

  private claimPrimary(): void {
    const interrupt = this.sampleInterrupt;
    this.sampleInterrupt = null;
    try { interrupt?.(); } catch { /* A sample UI must never block the primary transport. */ }
  }
  sampleVolume(): number { return this.userVolume; }

  private statusListeners = new Set<StatusCallback>();
  private remoteActionListener: RemoteActionCallback | null = null;
  private currentLab: AudioLabSettings | null = null;
  private initializedMode = false;
  private loadSeq = 0;
  private commandEpoch=0;
  sessionEpoch(){return this.loadSeq+'-'+this.commandEpoch}
  private timed?:StagedMedia;
  private jukebox?:{clock:Timeline; row:number; dispose:()=>void};
  isJukebox(){return !!this.jukebox}
  // Effect surfaces read the current logical row; never infer from a setting.
  // undefined = ordinary transport, false = the last song in an admitted run.
  jukeboxTailOverlap():boolean|undefined {
    const run=this.jukebox;
    return run ? run.row+1 < run.clock.spans.length : undefined;
  }
  jukeboxTailStart():number|undefined {
    const run=this.jukebox;
    if(!run)return;
    const span=run.clock.spans[run.row],next=run.clock.spans[run.row+1];
    return span&&next ? (span.inFrame+next.start-span.start)/run.clock.rate-.2 : undefined;
  }
  private releaseJukebox(){
    const owner=this.jukebox;
    this.jukebox=undefined;
    owner?.dispose();
  }
  // Same player, output, artwork, DSP and status authority as a normal track.
  // The temporary candidate is decoded, but hasn't started playing.
  adoptJukebox(media:StagedMedia,track:Track,volume:number,clock:Timeline,dispose:()=>void){
    this.claimPrimary();
    this.stop();
    this.killFades();
    this.jukebox={clock,row:0,dispose};
    this.userVolume=Math.max(0,Math.min(1,volume));
    this.rampFactor=1;
    this.awaitingAudible=true;
    if(media.native)void this.loadNative(media.stream.url,track,this.effectiveVolume(),undefined,media.native);
    else if(media.web)void this.loadWeb(media.stream.url,track,this.effectiveVolume(),false,0,media.web);
  }
  publishJukeboxTrack(track:Track){
    if(!this.jukebox)return;
    this.lockTrack=track;
    this.lockText=null;
    if(Platform.OS==='web')this.setupWebMediaSession(track);
    else {
      try{this.nativePlayer?.updateLockScreenMetadata(this.lockMetadata(track))}catch{}
    }
    this.audibleListener?.(track);
  }
  private timedWatch?:ReturnType<typeof watchScheduledSound>;
  scheduledOutputGuard(){return scheduledOutputGuard(Platform.OS,sessionCommands)}
  watchTimedPlayback(media:StagedMedia,signal:AbortSignal,onLoss:()=>void):Promise<boolean>{
    if(!media.timedTicket || this.timed!==media ||
       (media.native?media.native!==this.nativePlayer:!media.web||media.web!==this.webAudio))return Promise.resolve(false);
    this.timedWatch=watchScheduledSound(media,sessionCommands,signal,onLoss);
    return this.timedWatch.started.then(confirmed=>{
      if(confirmed && this.timed===media && this.awaitingAudible)this.onAudible();
      return confirmed;
    });
  }
  private releaseTimed(manualPlay=false){
    this.timedWatch?.close();this.timedWatch=undefined;
    if(this.timed?.native){
      try{sessionCommands?.releaseScheduledAudio?.(this.timed.native,manualPlay)}catch{/* Never unmute an unowned item. */}
    }
    this.timed=undefined;
  }
  async stageSession(stream:ResolvedStream,track:Track,offset:number,signal:AbortSignal){
    await this.ensureInitialized();
    if(signal.aborted)return 'cancelled' as const;
    return prepareMedia(stream,offset,!!track.isLive,signal,Platform.OS==='web'?undefined:
      ()=>createAudioPlayer({uri:stream.url,headers:stream.headers},
        {updateInterval:250,keepAudioSessionActive:true,preferredForwardBufferDuration:10}));
  }

  // Prepared players have already sought and started muted. Reuse that exact
  // instance. Installing listeners and switching output must have no await gap.
  adoptSession(media:StagedMedia,track:Track,volume:number,startPrepared=false){
    this.claimPrimary();
    this.stop();
    if(media.timedTicket)this.timed=media;
    this.userVolume=Math.max(0,Math.min(1,volume));
    this.rampFactor=1;
    this.awaitingAudible=true;
    const {url,headers}=media.stream;
    if(media.native){
      void this.loadNative(url,track,this.effectiveVolume(),headers,media.native,startPrepared);
    }else if(media.web){
      void this.loadWeb(url,track,this.effectiveVolume(),!media.web.crossOrigin,0,media.web,startPrepared);
    }
  }

  private nativeSub: { remove: () => void } | null = null;

  /** Audio Lab covers the visualizer, so stop its FFT and JS event traffic until the sheet closes. */
  setSpectrumSuppressed(suppressed: boolean): void {
    if (this.spectrumSuppressed === suppressed) return;
    this.spectrumSuppressed = suppressed;
    this.updateSampling();
    if (suppressed) this.setSpectrumStatus({ state: 'idle' });
  }

  /** Where Audio Lab's EQ / bass / reverb / width / 8D really run */
  /** How often the native spectrum is sent to JS (the full player wants 60, the rest 30) */
  setSpectrumFps(fps: number): void {
    if (Platform.OS === 'web' || !HolySicDSP?.setSpectrumFps) return;
    try {
      HolySicDSP.setSpectrumFps(fps);
    } catch {
      // older native build
    }
  }

  dspBackend(): 'native' | 'web' | 'none' {
    if (Platform.OS === 'web') return 'web';
    return HolySicDSP ? 'native' : 'none';
  }

  // ───── native DSP (modules/holysic-dsp) ─────
  private dspSubs: { remove(): void }[] = [];
  private dspTap: { state: 'idle' | 'attached' | 'unsupported'; reason?: 'hls' | 'tap' } = {
    state: 'idle',
  };
  private dspTapListeners = new Set<(s: typeof this.dspTap) => void>();

  /** Whether the processing tap is on the current song (HLS streams can't be processed) */
  subscribeDspTap(cb: (s: { state: string; reason?: string }) => void): () => void {
    this.dspTapListeners.add(cb);
    cb(this.dspTap);
    return () => {
      this.dspTapListeners.delete(cb);
    };
  }

  private setDspTap(s: typeof this.dspTap): void {
    this.dspTap = s;
    this.dspTapListeners.forEach((l) => l(s));
  }

  private ensureNativeDsp(): void {
    if (!HolySicDSP || this.dspSubs.length) return;
    try {
      this.dspSubs.push(
        HolySicDSP.addListener('onSpectrum', (e) => {
          if (!e?.bands?.length) return; // paused: the bars fall on their own
          const now = Date.now();
          this.lastSampleAt = now;
          if (e.sampleRate > 0) this.sampleRate = e.sampleRate;
          if (now - this.lastSpectrumAt < 10) return;
          this.lastSpectrumAt = now;
          this.emitSpectrum(e.bands);
        }),
        HolySicDSP.addListener('onTapState', (e) => {
          this.setDspTap({ state: e.state, reason: e.reason });
          if (e.state === 'unsupported' && this.spectrumListeners.size > 0)
            this.setSpectrumStatus({ state: 'unsupported', reason: e.reason || 'tap' });
        })
      );
    } catch {
      this.dspSubs = [];
    }
  }

  private dspAttach(p: AudioPlayer, primary: boolean): void {
    if (!HolySicDSP) return;
    this.ensureNativeDsp();
    HolySicDSP.attach(p, primary).catch(() => undefined);
  }

  private dspDetach(p: AudioPlayer): void {
    if (!HolySicDSP) return;
    HolySicDSP.detach(p).catch(() => undefined);
  }

  async ensureInitialized(): Promise<void> {
    if (this.initializedMode) return;
    this.initializedMode = true;

    if (Platform.OS !== 'web') {
      try {
        await setAudioModeAsync({
          playsInSilentMode: true,
          shouldPlayInBackground: true,
          interruptionMode: 'doNotMix',
          allowsRecording: false,
          shouldRouteThroughEarpiece: false,
        });
      } catch {
        // ignore if simulator lacks audio hardware
      }
    }
  }

  onStatus(cb: StatusCallback): () => void {
    this.statusListeners.add(cb);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  private commandSub?:{remove():void};
  private audibleListener?: (track:Track|null)=>void;
  onAudibleChange(cb:(track:Track|null)=>void){
    this.audibleListener=cb;
    return ()=>{if(this.audibleListener===cb)this.audibleListener=undefined};
  }

  private trackCommands(active:boolean){
    if(!sessionCommands?.setTrackCommands)return;
    if(active&&!this.commandSub){
      const sub=sessionCommands.addListener('onTrackCommand',({action})=>{
        if(this.nativePlayer)this.remoteActionListener?.(action);
      });
      this.commandSub=sub;
      void sessionCommands.setTrackCommands(true).catch(()=>{
        if(this.commandSub===sub){
          sub.remove();this.commandSub=undefined;
          const track=this.lockTrack;
          if(track&&this.nativePlayer)try{
            this.nativePlayer.setActiveForLockScreen(true,this.lockMetadata(track),{
              showSeekForward:!track.isLive,showSeekBackward:!track.isLive,
            });
          }catch{}
        }
      });
    }else if(!active&&this.commandSub){
      this.commandSub.remove();this.commandSub=undefined;
      void sessionCommands.setTrackCommands(false).catch(()=>{});
    }
  }

  onRemoteAction(cb: RemoteActionCallback): void {
    this.remoteActionListener = cb;
  }

  private emit(status: EngineStatus): void {
    if (status.isPlaying) this.claimPrimary(); // Native remote controls can bypass play().
    this.timedWatch?.status(status);
    if(this.jukebox){
      const {clock}=this.jukebox,row=locateTimeline(clock,status.currentTimeSec);
      this.jukebox.row=row.index;
      status={...status,currentTimeSec:row.time,durationSec:row.duration,jukeboxRow:row.index};
      if(Platform.OS==='web'&&typeof navigator!=='undefined'){
        try{navigator.mediaSession?.setPositionState({duration:row.duration,position:row.time,playbackRate:this.effRate()})}catch{}
      }
    }
    this.statusListeners.forEach((cb) => cb(status));
  }

  /**
   * Loads a stream and starts playback. Optional HTTP headers (e.g. the InnerTube iOS User-Agent)
   * are forwarded to AVURLAsset on iOS.
   */
  async loadAndPlay(
    url: string,
    track: Track,
    volume = 1.0,
    headers?: Record<string, string>,
    stillCurrent?:()=>boolean,
    initialOffset = 0,
    checked?:CheckedLocalMedia
  ): Promise<void> {
    this.claimPrimary();
    await this.ensureInitialized();
    // Initialization can outlast the user's request; never replace a newer player's source.
    if(stillCurrent&&!stillCurrent())return;
    this.releaseTimed();
    this.releaseJukebox();
    this.loadSeq += 1;
    this.cancelPendingStart();
    if (this.fadeInSec <= 0) this.startAt = 0; // only a sequential crossfade delays the start
    this.userVolume = Math.max(0, Math.min(1, volume));
    // crossfade: the new song starts silent and rises once it is audible; otherwise a held
    // (crossfading) player from a manual change is faded out quickly
    if (this.fadeInSec > 0) this.rampFactor = 0;
    else {
      this.rampFactor = 1;
      this.flushFadeHold(0.8);
    }
    this.awaitingAudible = true;
    volume = this.effectiveVolume();

    const prepared=checked&&!checked.adopted&&checked.media.stream.isOffline&&checked.media.stream.url===url&&
      (Platform.OS==='web'?checked.media.web:checked.media.native)?checked:undefined;
    if(prepared)prepared.adopted=true;
    if (Platform.OS !== 'web') {
      await this.loadNative(url, track, volume, headers,prepared?.media.native,false,!!prepared);
    } else {
      // A local blob is seekable. Set its initial position before the first play event
      // so the listener never hears the intro while we wait for audible progress.
      const offset = !track.isLive && url.startsWith('blob:') && Number.isFinite(initialOffset)
        && initialOffset > 0 && initialOffset < track.durationSec ? initialOffset : 0;
      await this.loadWeb(url, track, volume, false, offset,prepared?.media.web,false,!!prepared);
    }
  }

  /**
   * Resolves once audio is actually progressing ('ok'), the engine reports an error ('error'),
   * a newer load supersedes this one ('superseded'), or the timeout elapses ('timeout').
   *
   * Needed because AVPlayer never surfaces AVPlayerItem failures (HTTP 403, unsupported codec,
   * data: URIs...) through expo-audio — without this the UI would spin forever.
   */
  waitUntilAudible(timeoutMs: number): Promise<'ok' | 'error' | 'timeout' | 'superseded'> {
    const seq = this.loadSeq;
    // A direct media element may have failed before this subscriber mounted.
    // An anonymous CORS element still has one plain-element fallback below.
    if(Platform.OS==='web'&&this.webAudio?.error&&!this.webAudio.crossOrigin)return Promise.resolve('error');
    // a sequential crossfade holds the start back on purpose
    timeoutMs += Math.max(0, this.startAt - Date.now());
    return new Promise((resolve) => {
      let done = false;
      let firstTime: number | null = null;
      const finish = (r: 'ok' | 'error' | 'timeout' | 'superseded') => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearInterval(seqWatch);
        unsub();
        resolve(r);
      };
      const unsub = this.onStatus((st) => {
        if (seq !== this.loadSeq) return finish('superseded');
        if (st.error) return finish('error');
        if (st.pausedAfterProgress) return finish('ok');
        if (st.currentTimeSec > 0 && !st.isBuffering && st.isPlaying) {
          if (firstTime === null) firstTime = st.currentTimeSec;
          if (st.currentTimeSec - firstTime > 0.2 || st.currentTimeSec > 0.6) finish('ok');
        }
      });
      const seqWatch = setInterval(() => {
        if (seq !== this.loadSeq) finish('superseded');
      }, 250);
      const timer = setTimeout(() => finish('timeout'), timeoutMs);
    });
  }

  private playerSubs = new Set<() => void>();
  private notifyPlayer(): void {
    this.playerSubs.forEach((f) => f());
  }
  /** the expo-audio player of the current song (iOS/Android; null on web, between songs, while
   *  a crossfade hands over) — PiP times its lyrics from it natively */
  currentNativePlayer(): AudioPlayer | null {
    return this.jukebox?null:this.nativePlayer;
  }
  subscribePlayer(cb: () => void): () => void {
    this.playerSubs.add(cb);
    return () => {
      this.playerSubs.delete(cb);
    };
  }

  /** True when a player with a loaded source exists (false after stop() or before first load). */
  hasActiveSource(): boolean {
    return Platform.OS !== 'web' ? !!this.nativePlayer : !!this.webAudio;
  }

  /** Stops and tears down the current player (used when every stream candidate failed). */
  stop(): void {
    this.releaseTimed();
    this.trackCommands(false);
    this.audibleListener?.(null);
    if(Platform.OS==='web'&&typeof navigator!=='undefined'&&navigator.mediaSession){
      for(const k of ['play','pause','stop','nexttrack','previoustrack','seekto'] as const){
        try{navigator.mediaSession.setActionHandler(k,null)}catch{}
      }
    }
    this.loadSeq += 1;
    this.cancelPendingStart();
    this.startAt = 0;
    this.fadeInSec = 0;
    this.flushFadeHold(1.5);
    if (Platform.OS !== 'web') {
      this.releaseNativePlayer();
    } else if (this.webAudio) {
      this.webAudio.pause();
      this.webAudio.removeAttribute('src');
      this.webAudio = null;
      if (this.webPollTimer) {
        clearInterval(this.webPollTimer);
        this.webPollTimer = null;
      }
    }
    this.releaseJukebox();
  }

  // ───── Spectrum visualizer (Cog) — real PCM on iOS, AnalyserNode on web ─────
  // iOS: expo-audio installs an MTAudioProcessingTap on the AVPlayerItem and hands us PCM frames;
  // we run a real FFT and fold it into 32 log-spaced bands. Apple's tap only works for
  // progressive files (MP3/AAC/M4A/FLAC, downloads, local files) — HLS streams expose no audio
  // track, so for those the status says so honestly instead of animating fake bars.
  private spectrumListeners = new Set<(bands: number[]) => void>();
  private spectrumSuppressed = false;
  private spectrumStatusListeners = new Set<(s: SpectrumStatus) => void>();
  private spectrumStatus: SpectrumStatus = { state: 'idle' };
  private sampleSub: { remove: () => void } | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserEl: HTMLAudioElement | null = null;
  private spectrumTimer: ReturnType<typeof setInterval> | null = null;
  private tapWatchdog: ReturnType<typeof setInterval> | null = null;
  private lastSpectrumAt = 0;
  private lastSampleAt = 0;
  private tapAttempts = 0;
  private tapEnabledAt = 0;
  private nativePlaying = false;
  private currentIsHls = false;
  private srFrames = 0;
  private srSince = 0;
  private sampleRate = 44100;
  static readonly SPECTRUM_BANDS = 32;
  // One visualizer workspace, not a cache per song. An analyser overwrites
  // the bins, never the 32-value result held by a spectrum subscriber.
  private spectrumPlan?: {
    sr: number;
    n: number;
    bands: [number, number, number][];
    bins?: Float32Array<ArrayBuffer>;
    pcm?: { re: Float64Array; im: Float64Array; window: Float64Array };
  };
  private planFor(sr: number, n: number): NonNullable<typeof this.spectrumPlan> {
    if (this.spectrumPlan?.sr === sr && this.spectrumPlan.n === n) return this.spectrumPlan;
    const lo = 40;
    const hi = Math.min(16000, sr / 2 - 100);
    const N = HolySicAudioEngine.SPECTRUM_BANDS;
    const bands: [number, number, number][] = [];
    for (let i = 0; i < N; i++) {
      const f0 = lo * Math.pow(hi / lo, i / N);
      const f1 = lo * Math.pow(hi / lo, (i + 1) / N);
      const k0 = Math.max(1, Math.floor((f0 * n) / sr));
      const k1 = Math.max(k0, Math.min(n / 2 - 1, Math.ceil((f1 * n) / sr) - 1));
      bands.push([k0, k1, HolySicAudioEngine.tilt(i)]);
    }
    return this.spectrumPlan = { sr, n, bands };
  }
  /** Gentle +3 dB/octave tilt around 1 kHz so highs are visible next to the bass */
  private static tilt(i: number): number {
    const N = HolySicAudioEngine.SPECTRUM_BANDS;
    const fc = 40 * Math.pow(16000 / 40, (i + 0.5) / N);
    return 3 * Math.log2(fc / 1000);
  }

  /** Live 32-band spectrum (0..1). Sampling only runs while someone listens. */
  subscribeSpectrum(cb: (bands: number[]) => void): () => void {
    this.spectrumListeners.add(cb);
    this.updateSampling();
    return () => {
      this.spectrumListeners.delete(cb);
      this.updateSampling();
    };
  }

  /** Whether the spectrum is real right now, and if not, why. */
  subscribeSpectrumStatus(cb: (s: SpectrumStatus) => void): () => void {
    this.spectrumStatusListeners.add(cb);
    cb(this.spectrumStatus);
    return () => {
      this.spectrumStatusListeners.delete(cb);
    };
  }

  private setSpectrumStatus(next: SpectrumStatus): void {
    if (next.state === this.spectrumStatus.state && next.reason === this.spectrumStatus.reason)
      return;
    this.spectrumStatus = next;
    this.spectrumStatusListeners.forEach((l) => l(next));
  }

  private emitSpectrum(bands: number[]): void {
    this.setSpectrumStatus({ state: 'live' });
    perfCount('spectrumEmit');
    perfCount('spectrumCallbacks', this.spectrumListeners.size);
    this.spectrumListeners.forEach((l) => l(bands));
  }

  private enableNativeTap(p: AudioPlayer): void {
    try {
      if (!this.sampleSub) {
        this.sampleSub = p.addListener('audioSampleUpdate', (smp) =>
          this.onPcmSample(smp.channels)
        );
      }
      p.setAudioSamplingEnabled(true);
      this.tapEnabledAt = Date.now();
    } catch {
      /* not supported on this build */
    }
  }

  private appActiveHooked = false;
  private updateSampling(): void {
    if (!this.appActiveHooked) {
      this.appActiveHooked = true;
      // off screen nobody sees the visualizer: stop the FFT and the 30–60 events/s to JS
      AppActivity.subscribe(() => this.updateSampling());
      ScreenCover.subscribe(() => this.updateSampling());
    }
    // nothing visible to feed while the app is in the background or covered by the editor
    const want =
      this.spectrumListeners.size > 0 && !this.spectrumSuppressed && AppActivity.isActive() && !ScreenCover.isCovered();
    if (!want) this.spectrumPlan = undefined;
    if (Platform.OS !== 'web' && HolySicDSP) {
      // Only attach the DSP tap when someone actually needs spectrum; disabling it must not create one.
      if (want) this.ensureNativeDsp();
      HolySicDSP.setSpectrumEnabled(want);
      if (want && this.spectrumStatus.state !== 'live') {
        if (this.dspTap.state === 'unsupported')
          this.setSpectrumStatus({ state: 'unsupported', reason: this.dspTap.reason || 'tap' });
        else this.setSpectrumStatus({ state: 'waiting' });
      }
      return;
    }
    if (Platform.OS !== 'web') {
      const p = this.nativePlayer;
      if (!p) return;
      if (want && this.currentIsHls) {
        this.setSpectrumStatus({ state: 'unsupported', reason: 'hls' });
        return;
      }
      try {
        if (want && !this.sampleSub && p.isAudioSamplingSupported) {
          if (this.spectrumStatus.state !== 'live') this.setSpectrumStatus({ state: 'waiting' });
          this.enableNativeTap(p);
        } else if (!want && this.sampleSub) {
          this.sampleSub.remove();
          this.sampleSub = null;
          p.setAudioSamplingEnabled(false);
        }
      } catch {
        this.sampleSub = null;
      }
      // Watchdog: expo-audio installs the tap once at readyToPlay; if the item's audio track
      // wasn't ready yet the tap silently fails. Re-arm it a few times while music is playing.
      if (want && !this.tapWatchdog) {
        this.tapWatchdog = setInterval(() => this.checkTap(), 1000);
      } else if (!want && this.tapWatchdog) {
        clearInterval(this.tapWatchdog);
        this.tapWatchdog = null;
      }
      return;
    }
    if (want && !this.spectrumTimer) {
      this.spectrumTimer = setInterval(() => this.pollWebAnalyser(), 40);
    } else if (!want && this.spectrumTimer) {
      clearInterval(this.spectrumTimer);
      this.spectrumTimer = null;
    }
  }

  private checkTap(): void {
    const p = this.nativePlayer;
    if (!p || this.currentIsHls || !this.nativePlaying) return;
    const now = Date.now();
    if (now - this.lastSampleAt < 1500) return;
    // samples stopped / never started
    if (this.spectrumStatus.state === 'live') this.setSpectrumStatus({ state: 'waiting' });
    if (now - this.tapEnabledAt < 1600 + this.tapAttempts * 900) return;
    if (this.tapAttempts >= 5) {
      this.setSpectrumStatus({ state: 'unsupported', reason: 'tap' });
      return;
    }
    this.tapAttempts += 1;
    try {
      p.setAudioSamplingEnabled(false);
    } catch {
      /* ignore */
    }
    this.enableNativeTap(p);
  }

  private pollWebAnalyser(): void {
    const a = this.analyser;
    const ctx = this.audioCtx;
    if (!this.webAudio) return;
    if (!a || !ctx || this.analyserEl !== this.webAudio) {
      // cross-origin stream without CORS: the browser won't let us read its samples
      this.setSpectrumStatus({ state: 'unsupported', reason: 'cors' });
      return;
    }
    if (this.webAudio.paused) return;
    const plan = this.planFor(ctx.sampleRate, a.fftSize);
    const bins = plan.bins ??= new Float32Array(a.frequencyBinCount);
    a.getFloatFrequencyData(bins);
    const bands = plan.bands.map(([k0, k1, tilt]) => {
      let m = -140;
      for (let k = k0; k <= k1; k++) if (bins[k] > m) m = bins[k];
      // AnalyserNode dB is relative to a full-scale sine of amplitude 1 (≈ +6 dB vs our FFT)
      const db = m - 6 + tilt;
      return Math.max(0, Math.min(1, (db + 64) / 56));
    });
    this.emitSpectrum(bands);
  }

  /** Real FFT over the newest PCM frames → 32 log bands */
  private onPcmSample(channels: { frames: number[] }[]): void {
    const now = Date.now();
    if (!channels?.length || !channels[0]?.frames?.length) return;
    const a = channels[0].frames;
    const b = channels[1]?.frames;
    this.lastSampleAt = now;
    this.tapAttempts = 0;
    // estimate the real sample rate from how many frames arrive per second
    if (!this.srSince) this.srSince = now;
    this.srFrames += a.length;
    if (now - this.srSince > 2000) {
      const est = (this.srFrames * 1000) / (now - this.srSince);
      const rates = [22050, 32000, 44100, 48000, 88200, 96000];
      this.sampleRate = rates.reduce((best, r) =>
        Math.abs(r - est) < Math.abs(best - est) ? r : best
      );
      this.srFrames = 0;
      this.srSince = now;
    }
    if (now - this.lastSpectrumAt < 33) return;
    this.lastSpectrumAt = now;
    let n = 1;
    while (n * 2 <= Math.min(a.length, 4096)) n *= 2;
    if (n < 256) return;
    const off = a.length - n;
    const plan = this.planFor(this.sampleRate, n);
    const { re, im, window } = plan.pcm ??= {
      re: new Float64Array(n), im: new Float64Array(n),
      window: Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))),
    };
    // In-place FFT overwrote both halves: reset all imaginary samples,
    // replace every real sample. No carryover into silence or another song.
    im.fill(0);
    for (let i = 0; i < n; i++) {
      const x = b ? (a[off + i] + b[off + i]) * 0.5 : a[off + i];
      re[i] = x * window[i];
    }
    fftInPlace(re, im);
    const norm = n / 4; // Hann coherent gain: a full-scale sine peaks at n/4
    const bands = plan.bands.map(([k0, k1, tilt]) => {
      let pow = 0;
      for (let k = k0; k <= k1; k++) {
        const m = Math.hypot(re[k], im[k]) / norm;
        if (m * m > pow) pow = m * m;
      }
      const db = 10 * Math.log10(pow + 1e-12) + tilt;
      return Math.max(0, Math.min(1, (db + 64) / 56));
    });
    this.emitSpectrum(bands);
  }

  private releaseNativePlayer(): void {
    try {
      this.nativeSub?.remove();
    } catch {
      // ignore
    }
    this.nativeSub = null;
    try {
      this.sampleSub?.remove();
    } catch {
      // ignore
    }
    this.sampleSub = null;
    if (this.nativePlayer) {
      const old = this.nativePlayer;
      this.nativePlayer = null;
      this.notifyPlayer();
      try {
        old.pause();
      } catch {
        // ignore
      }
      this.dspDetach(old);
      try {
        old.remove();
      } catch {
        // ignore
      }
    }
  }

  private async loadNative(
    url: string,
    track: Track,
    volume: number,
    headers?: Record<string, string>,
    staged?: AudioPlayer,
    startPrepared=false,
    checked=false
  ): Promise<void> {
    try {
      // A fresh AVPlayer per track guarantees status events never leak from the previous item.
      this.releaseNativePlayer();
      const seq = this.loadSeq;

      const source =
        headers && Object.keys(headers).length > 0 ? { uri: url, headers } : { uri: url };
      this.currentIsHls = /\.m3u8|\/manifest\/hls|hls_variant|hls_playlist/i.test(url);
      this.tapAttempts = 0;
      this.lastSampleAt = 0;
      this.nativePlaying = false;
      this.srFrames = 0;
      this.srSince = 0;
      if (this.spectrumListeners.size > 0)
        this.setSpectrumStatus(
          this.currentIsHls ? { state: 'unsupported', reason: 'hls' } : { state: 'waiting' }
        );
      const player = staged ?? createAudioPlayer(source, {
        updateInterval: 250,
        keepAudioSessionActive: true,
        preferredForwardBufferDuration: 10,
      });
      this.nativePlayer = player;
      this.notifyPlayer();
      this.setDspTap({ state: 'idle' });
      this.dspAttach(player, true);

      this.nativeSub = player.addListener('playbackStatusUpdate', (st) => {
        if (seq !== this.loadSeq || this.nativePlayer !== player) return;
        this.nativePlaying = !!st.playing;
        if (this.awaitingAudible && !this.timed && st.playing && (st.currentTime || 0) > 0.05) this.onAudible();
        const held = !!this.startTimer;
        this.emit({
          isPlaying: st.playing || held,
          isBuffering: !held && (st.isBuffering || (!st.isLoaded && st.playing)),
          currentTimeSec: st.currentTime || 0,
          durationSec: st.duration > 0 ? st.duration : track.durationSec || 0,
          didJustFinish: st.didJustFinish,
          error: st.playbackState === 'failed' || (this.jukebox&&st.mediaServicesDidReset) ? 'Native playback failed' : null,
        });
      });

      player.volume = Math.max(0, Math.min(1, volume));
      if (this.spectrumListeners.size > 0) this.updateSampling();
      if (this.currentLab || this.tempRate) {
        player.shouldCorrectPitch = this.effPitch();
        player.setPlaybackRate(this.effRate(), 'high');
      }
      PlaybackClock.setRate(this.effRate());

      this.lockTrack = track;
      this.lockText = null;
      try { this.trackCommands(true); } catch { /* older native module */ }
      try {
        player.setActiveForLockScreen(true, this.lockMetadata(track), {
          showSeekForward: !this.commandSub && !track.isLive,
          showSeekBackward: !this.commandSub && !track.isLive,
        });
      } catch {
        // Lock screen metadata is best-effort
      }

      if(staged&&(this.jukebox||startPrepared)){
        staged.muted=false;
        staged.play();
        return;
      }
      if(staged&&checked)staged.muted=false;
      if(staged&&!checked){
        this.nativePlaying=true;
        // A native timed claim already unmuted at zero gain. Never undo a
        // revocation that arrived between the claim and this handoff.
        if(this.timed?.native!==staged){
          staged.muted=false;
          this.onAudible();
        }
        return;
      }
      this.startWhenDue(() => {
        if (this.nativePlayer === player && seq === this.loadSeq) player.play();
      });
    } catch (err: any) {
      this.emit({
        isPlaying: false,
        isBuffering: false,
        currentTimeSec: 0,
        durationSec: track.durationSec || 0,
        didJustFinish: false,
        error: err?.message || 'Playback error on iOS',
      });
    }
  }

  private lockMetadata(
    track: Track,
    text?: { title: string; artist: string; album?: string } | null
  ) {
    return {
      title: text ? text.title : track.title,
      artist: text ? text.artist : track.artist,
      ...(this.jukebox?this.nativeLogicalClock():{}),
      // '' = no album after the small line (iOS shows "artist — album")
      albumTitle: text && text.album !== undefined ? text.album : track.album || 'HolySic',
      // http covers + on-device ones (Local Files art, folder covers): MediaController loads
      // them with URLSession, which reads file:// URLs too
      artworkUrl: /^(https?|file):/.test(track.artworkUrl) ? track.artworkUrl : undefined,
    };
  }

  /**
   * The Lock Screen / Control Center card's text: the sung lyric line, or (null) the song's own
   * title and artist. Only for the song still playing — a late line never lands on the next one.
   * Returns false when there is no card to write to.
   */
  private nativeLogicalClock(){
    const {clock,row}=this.jukebox!;
    const s=clock.spans[row];
    return {holyOrigin:(s.start-s.inFrame)/clock.rate,holyDuration:s.frames/clock.rate,
      holyMin:s.publish/clock.rate,holyMax:(s.start+s.outFrame-s.inFrame-1)/clock.rate};
  }

  setLockScreenText(
    trackId: string,
    text: { title: string; artist: string; album?: string } | null
  ): boolean {
    const track = this.lockTrack;
    if (!track || track.id !== trackId) return false;
    const same =
      (text === null && this.lockText === null) ||
      (!!text &&
        !!this.lockText &&
        text.title === this.lockText.title &&
        text.artist === this.lockText.artist &&
        text.album === this.lockText.album);
    if (same) return true;
    if (Platform.OS === 'web') {
      this.lockText = text;
      return this.webLockText(track, text);
    }
    const player = this.nativePlayer;
    if (!player) return false;
    try {
      // the official path: the metadata stays with the player, so every later status tick
      // (4×/s) keeps showing it; the cover is reused (patched MediaController)
      player.updateLockScreenMetadata(this.lockMetadata(track, text));
      this.lockText = text;
      return true;
    } catch {
      return false;
    }
  }

  private webLockText(
    track: Track,
    text: { title: string; artist: string; album?: string } | null
  ): boolean {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return false;
    const MM = (globalThis as any).MediaMetadata;
    if (!MM) return false;
    try {
      const cur = navigator.mediaSession.metadata;
      navigator.mediaSession.metadata = new MM({
        title: text ? text.title : track.title,
        artist: text ? text.artist : track.artist,
        album: text && text.album !== undefined ? text.album : track.album || 'HolySic',
        artwork: cur ? [...cur.artwork] : [],
      });
      return true;
    } catch {
      return false;
    }
  }

  private setupWebMediaSession(track: Track): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const artwork = /^(https?|blob):/.test(track.artworkUrl)
        ? [{ src: track.artworkUrl, sizes: '512x512', type: 'image/jpeg' }]
        : [];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album || 'HolySic',
        artwork,
      });
    } catch { /* an unavailable artwork/metadata API must not disable controls */ }
    const bind=(key:MediaSessionAction,fn:MediaSessionActionHandler|null)=>{
      try{navigator.mediaSession.setActionHandler(key,fn)}catch{}
    };
    bind('play',()=>this.play());
    bind('pause',()=>this.pause());
    bind('stop',()=>this.pause());
    bind('nexttrack',()=>this.remoteActionListener?.('next'));
    bind('previoustrack',()=>this.remoteActionListener?.('prev'));
    bind('seekto',track.isLive?null:(details)=>{
      if(typeof details.seekTime==='number')this.seekTo(details.seekTime);
    });
  }

  private tryAttachWebDsp(el: HTMLAudioElement): void {
    if (typeof window === 'undefined' || this.dspAttachedElements.has(el)) return;
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;

    try {
      if (!this.audioCtx) {
        this.audioCtx = new Ctx();
      }
      const ctx = this.audioCtx!;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaElementSource(el);
      this.dspAttachedElements.add(el);

      // Automatic pre-amp (headroom for EQ boosts, same value as the native DSP)
      const preamp = ctx.createGain();
      preamp.gain.value = 1;
      this.preampNode = preamp;

      // Bass shelf
      const bass = ctx.createBiquadFilter();
      bass.type = 'lowshelf';
      bass.frequency.value = 95;
      bass.gain.value = 0;
      this.bassNode = bass;

      // 10-band EQ
      const freqs = EQ_FREQS;
      this.eqFilters = freqs.map((f, idx) => {
        const node = ctx.createBiquadFilter();
        node.type = idx === 0 ? 'lowshelf' : idx === freqs.length - 1 ? 'highshelf' : 'peaking';
        node.frequency.value = f;
        node.Q.value = EQ_Q;
        node.gain.value = 0;
        return node;
      });

      // 8D Stereo Panner
      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;
      this.pannerNode = panner;

      // Space Reverb (feedback delay network)
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const delay = ctx.createDelay(0.5);
      const feedback = ctx.createGain();
      const damp = ctx.createBiquadFilter();
      delay.delayTime.value = 0.085;
      feedback.gain.value = 0.36;
      damp.type = 'lowpass';
      damp.frequency.value = 3400;
      dry.gain.value = 1.0;
      wet.gain.value = 0.0;
      this.dryGain = dry;
      this.wetGain = wet;

      // Chain: source -> bass -> eq[0..9] -> panner -> dry/wet -> destination
      let prev: AudioNode = source;
      prev.connect(preamp);
      prev = preamp;
      prev.connect(bass);
      prev = bass;
      for (const fNode of this.eqFilters) {
        prev.connect(fNode);
        prev = fNode;
      }
      prev.connect(panner);

      // Spectrum tap (read-only branch)
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.72;
      panner.connect(analyser);
      this.analyser = analyser;
      this.analyserEl = el;

      panner.connect(dry);
      dry.connect(ctx.destination);

      panner.connect(delay);
      delay.connect(damp);
      damp.connect(feedback);
      feedback.connect(delay);
      damp.connect(wet);
      wet.connect(ctx.destination);

      if (this.currentLab) {
        this.applyAudioLab(this.currentLab);
      }
    } catch {
      // Ignore if already connected or restricted
    }
  }

  private async loadWeb(url: string, track: Track, volume: number, plain=false, offset=0, staged?:HTMLAudioElement,startPrepared=false,checked=false): Promise<void> {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;

    if (this.webAudio) {
      this.webAudio.pause();
      this.webAudio.removeAttribute('src');
      this.webAudio.load();
    }
    if (this.webPollTimer) {
      clearInterval(this.webPollTimer);
      this.webPollTimer = null;
    }

    // bit-perfect: the element plays straight to the output, never through the Web Audio graph
    const canUseCorsDsp =
      !plain && !this.bitPerfect &&
      (track.source==='radio' || url.startsWith('data:') ||
        url.startsWith('blob:') ||
        url.includes('itunes.apple.com') ||
        url.includes('mzstatic.com'));

    const el = staged ?? new Audio();
    const timed = !!staged && this.timed?.web===staged;
    if(!staged){
      if (canUseCorsDsp) el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.src = url;
      if (offset > 0) {
        try { el.currentTime = offset; } catch { /* fallback seek after the source loads */ }
      }
    }
    el.volume = Math.max(0, Math.min(1, volume));

    if (this.currentLab || this.tempRate) {
      el.playbackRate = this.effRate();
      (el as any).preservesPitch = this.effPitch();
    }
    PlaybackClock.setRate(this.effRate());

    this.webAudio = el;
    this.lockTrack = track;
    this.lockText = null;
    this.setupWebMediaSession(track);

    if (canUseCorsDsp) {
      this.tryAttachWebDsp(el);
    }

    const pushCurrent = (didJustFinish = false, error: string | null = null, pausedAfterProgress = false) => {
      if (this.webAudio !== el) return;
      if (this.awaitingAudible && !this.timed && !el.paused && el.currentTime > 0.05) this.onAudible();
      const rawDur = el.duration;
      const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : track.durationSec || 0;
      const held = !!this.startTimer;
      this.emit({
        isPlaying: (!el.paused && !el.ended) || held,
        isBuffering: !held && el.readyState < 2 && !el.paused,
        currentTimeSec: el.currentTime || 0,
        durationSec,
        didJustFinish,
        error,
        pausedAfterProgress,
      });
    };

    // On an early pause a second playing sample may never arrive. Keep this
    // exact local file only if its clock ran after 'playing'; loading metadata,
    // jumping to a saved offset, a seek or an ended source is not evidence.
    let localStart: number | undefined;
    el.addEventListener('playing', () => {
      if ((!staged||checked) && !track.isLive && url.startsWith('blob:')) localStart = el.currentTime;
      pushCurrent(false);
    });
    el.addEventListener('seeking', () => { localStart = undefined; });
    el.addEventListener('pause', () => {
      const advanced = localStart !== undefined && el.currentTime - localStart > 0.05 &&
        el.paused && !el.ended && !el.seeking && !el.error && el.readyState >= 2;
      localStart = undefined;
      pushCurrent(false, null, advanced);
    });
    // The playback poll intentionally sleeps on pause. A lock-screen seek
    // during that pause still has to update the passage picker's anchor.
    el.addEventListener('seeked', () => {if(el.paused&&!el.ended)pushCurrent(false)});
    el.addEventListener('waiting', () => pushCurrent(false));
    el.addEventListener('ended', () => pushCurrent(true));
    el.addEventListener('error', () => {
      if(this.webAudio!==el)return;
      // MediaElementSource permanently owns an element. A CORS-blocked radio
      // must retry on a fresh, direct element or Web Audio can silence it.
      if (el.crossOrigin && !timed && !this.jukebox) {
        this.claimPrimary();
        this.webAudio=null;
        el.removeAttribute('src');
        void this.loadWeb(url,track,this.userVolume,true,offset);
        return;
      }
      pushCurrent(false, 'Audio stream unavailable');
    });

    this.webPollTimer = setInterval(() => {
      if (this.webAudio && !this.webAudio.paused) {
        pushCurrent(false);
      }
    }, 200);

    if(staged&&(this.jukebox||startPrepared)){
      if(this.audioCtx?.state==='suspended')this.audioCtx.resume().catch(()=>{});
      staged.muted=false;
      void staged.play().then(()=>pushCurrent(false),()=>pushCurrent(false,'Could not play local audio'));
      return;
    }
    if(staged&&checked)staged.muted=false;
    if(staged&&!checked){
      if(this.audioCtx?.state==='suspended')this.audioCtx.resume().catch(()=>{});
      staged.muted=false;
      if(!timed)this.onAudible();
      return;
    }
    try {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      if(this.webAudio!==el)return;
      if (this.startAt > Date.now() + 30) {
        this.startWhenDue(() => {
          if (this.webAudio === el) el.play().catch(() => {});
        });
        pushCurrent(false);
        return;
      }
      this.startAt = 0;
      // Do not await play(): Chromium can keep it pending indefinitely
      // while a stream stalls, or reject it *after* 'error' was dispatched.
      // Let waitUntilAudible own the timeout and actual start. pushCurrent
      // already checks the element, so a late settlement cannot revive it.
      void el.play().then(()=>pushCurrent(false),()=>pushCurrent(false));
    } catch {
      // Autoplay blocked until user gesture; keep ready to play
      pushCurrent(false);
    }
  }

  play(): void {
    this.releaseTimed(true);
    this.commandEpoch++;
    this.claimPrimary();
    if (this.startTimer) {
      // resumed while a sequential crossfade was holding the start: go now
      const fn = this.startFn;
      this.cancelPendingStart();
      this.startAt = 0;
      fn?.();
      return;
    }
    if (Platform.OS !== 'web') {
      this.nativePlayer?.play();
    } else if (this.webAudio) {
      if (this.audioCtx?.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      this.webAudio.play().catch(() => {});
    }
  }

  pause(): void {
    // A listener pause or normal ending does not rewrite the receipt.
    this.timedWatch?.close();
    this.commandEpoch++;
    this.cancelPendingStart();
    this.startAt = 0;
    this.killFades();
    if (Platform.OS !== 'web') {
      this.nativePlayer?.pause();
    } else {
      this.webAudio?.pause();
    }
  }

  seekTo(seconds: number): void {
    this.commandEpoch++;
    this.claimPrimary();
    const room=this.jukebox;
    const clamped = room?timelineSeek(room.clock,room.row,seconds):Math.max(0, seconds);
    if (Platform.OS !== 'web') {
      this.nativePlayer?.seekTo(clamped).catch(() => {});
    } else if (this.webAudio) {
      try {
        this.webAudio.currentTime = clamped;
      } catch {
        // ignore before metadata loaded
      }
    }
  }

  // ---------- Crossfade ----------
  // The ending song is detached (no more status events, so it can't trigger another "next"),
  // keeps playing while the next one resolves, then both cross over on an equal-power curve
  // once the new song is actually audible.

  private fadeHold:
    { kind: 'native'; p: AudioPlayer } | { kind: 'web'; el: HTMLAudioElement } | null = null;
  private fadeHoldTimer: ReturnType<typeof setTimeout> | null = null;
  private fadeInSec = 0;
  private fadeCurve: CurveFns = CROSSFADE_CURVES.equalPower;
  private rampFactor = 1;
  private rampTimer: ReturnType<typeof setInterval> | null = null;
  private awaitingAudible = false;
  private fadingOut = new Set<() => void>();

  /** Hand the current song over to a crossfade; call right before starting the next one. */
  beginCrossfade(sec: number, curve: CrossfadeCurve = 'equalPower'): void {
    this.releaseTimed();
    this.flushFadeHold(1.2);
    const s = Math.max(0, Math.min(12, sec));
    if (s <= 0 || this.bitPerfect) return;
    this.fadeCurve = curveOf(curve);
    if (Platform.OS !== 'web') {
      if (!this.nativePlayer) return;
      try {
        this.nativeSub?.remove();
        this.sampleSub?.remove();
      } catch {
        // ignore
      }
      this.nativeSub = null;
      this.sampleSub = null;
      this.fadeHold = { kind: 'native', p: this.nativePlayer };
      this.nativePlayer = null;
      this.notifyPlayer();
    } else {
      if (!this.webAudio) return;
      if (this.webPollTimer) {
        clearInterval(this.webPollTimer);
        this.webPollTimer = null;
      }
      this.fadeHold = { kind: 'web', el: this.webAudio };
      this.webAudio = null;
    }
    this.fadeInSec = s;
    const d = this.fadeCurve.inDelay;
    if (d && d > 0 && d < 1) {
      // the next song comes in late: run the ending song's curve from now and hold the next
      // one's start until its part of the curve begins, so it plays from 0:00
      const c = this.fadeCurve;
      this.flushFadeHold(s, c);
      this.startAt = Date.now() + s * d * 1000;
      this.fadeInSec = s * (1 - d);
      this.fadeCurve = { in: (k) => c.in(d + k * (1 - d)), out: c.out };
      return;
    }
    // the next song never became audible (slow network / no source): fade the old one anyway
    this.fadeHoldTimer = setTimeout(() => this.flushFadeHold(Math.min(3, s)), (s + 12) * 1000);
  }

  /**
   * A different song was picked: let go of the current one right away. Without this the old
   * song kept playing (under the new title, still reporting its position and even its own end —
   * which skipped the new song) for as long as the new one's stream took to resolve, and for
   * good when every source failed. The old player fades out in a blink and is released; its
   * status no longer reaches the app. A crossfade hand-over in progress is left alone.
   */
  releaseForSwitch(sec = 0.25): void {
    if(this.jukebox){this.stop();return}
    if (this.fadeInSec > 0) return;
    this.loadSeq += 1;
    this.cancelPendingStart();
    this.startAt = 0;
    if (Platform.OS !== 'web') {
      if (!this.nativePlayer) return;
      const p = this.nativePlayer;
      try {
        this.nativeSub?.remove();
        this.sampleSub?.remove();
      } catch {
        // ignore
      }
      this.nativeSub = null;
      this.sampleSub = null;
      this.nativePlayer = null;
      this.notifyPlayer();
      this.fadeOut({ kind: 'native', p }, sec);
    } else {
      if (!this.webAudio) return;
      if (this.webPollTimer) {
        clearInterval(this.webPollTimer);
        this.webPollTimer = null;
      }
      const el = this.webAudio;
      this.webAudio = null;
      this.fadeOut({ kind: 'web', el }, sec);
    }
  }

  // ───── Held start (crossfade styles where the next song comes in late) ─────
  private startAt = 0;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private startFn: (() => void) | null = null;

  private startWhenDue(fn: () => void): void {
    const wait = this.startAt - Date.now();
    if (wait <= 30) {
      this.startAt = 0;
      fn();
      return;
    }
    this.startFn = fn;
    this.startTimer = setTimeout(() => {
      this.startTimer = null;
      this.startFn = null;
      this.startAt = 0;
      fn();
    }, wait);
  }

  private cancelPendingStart(): void {
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = null;
    this.startFn = null;
  }

  /** True while an ending song is still sounding under a crossfade */
  isCrossfading(): boolean {
    return !!this.fadeHold || this.fadingOut.size > 0;
  }

  private onAudible(): void {
    this.awaitingAudible = false;
    if(this.lockTrack)this.audibleListener?.(this.lockTrack);
    const sec = this.fadeInSec;
    this.fadeInSec = 0;
    if (this.rampTimer) clearInterval(this.rampTimer);
    this.rampTimer = null;
    if (sec <= 0) {
      this.rampFactor = 1;
      return;
    }
    const curve = this.fadeCurve;
    this.fadeCurve = CROSSFADE_CURVES.equalPower;
    const t0 = Date.now();
    this.rampFactor = curve.in(0);
    this.applyVolume();
    this.rampTimer = setInterval(() => {
      const k = Math.min(1, (Date.now() - t0) / (sec * 1000));
      this.rampFactor = k >= 1 ? 1 : curve.in(k);
      this.applyVolume();
      if (k >= 1 && this.rampTimer) {
        clearInterval(this.rampTimer);
        this.rampTimer = null;
      }
    }, 40);
    this.flushFadeHold(sec, curve);
  }

  private flushFadeHold(sec: number, curve: CurveFns = CROSSFADE_CURVES.equalPower): void {
    if (this.fadeHoldTimer) clearTimeout(this.fadeHoldTimer);
    this.fadeHoldTimer = null;
    const h = this.fadeHold;
    this.fadeHold = null;
    if (h) this.fadeOut(h, sec, curve);
  }

  private fadeOut(
    h: { kind: 'native'; p: AudioPlayer } | { kind: 'web'; el: HTMLAudioElement },
    sec: number,
    curve: CurveFns = CROSSFADE_CURVES.equalPower
  ): void {
    const setV = (v: number) => {
      try {
        if (h.kind === 'native') h.p.volume = v;
        else h.el.volume = v;
      } catch {
        // released
      }
    };
    let start = 1;
    try {
      start = h.kind === 'native' ? h.p.volume : h.el.volume;
    } catch {
      // ignore
    }
    const t0 = Date.now();
    const ms = Math.max(1, sec * 1000);
    let timer: ReturnType<typeof setInterval> | null = null;
    const kill = () => {
      if (timer) clearInterval(timer);
      timer = null;
      this.fadingOut.delete(kill);
      try {
        if (h.kind === 'native') {
          h.p.pause();
          this.dspDetach(h.p);
          h.p.remove();
        } else {
          h.el.pause();
          h.el.removeAttribute('src');
          h.el.load();
        }
      } catch {
        // ignore
      }
    };
    this.fadingOut.add(kill);
    if (sec <= 0) return kill();
    timer = setInterval(() => {
      const k = Math.min(1, (Date.now() - t0) / ms);
      setV(start * curve.out(k));
      if (k >= 1) kill();
    }, 40);
  }

  /** Pause / hard stop: silence anything still crossfading right away */
  private killFades(): void {
    this.flushFadeHold(0);
    [...this.fadingOut].forEach((k) => k());
    if (this.rampTimer) {
      clearInterval(this.rampTimer);
      this.rampTimer = null;
      this.rampFactor = 1;
      this.applyVolume();
    }
    this.fadeInSec = 0;
    if (this.rampFactor < 1) {
      this.rampFactor = 1;
      this.applyVolume();
    }
  }

  /** User volume × loudness-normalisation gain (ReplayGain-style, idea from Cog) */
  private userVolume = 1;
  private gainMultiplier = 1;

  setGainMultiplier(mult: number): void {
    this.gainMultiplier = Math.max(0.05, Math.min(1, Number.isFinite(mult) ? mult : 1));
    this.setVolume(this.userVolume);
  }

  /** Sleep-timer fade (1 = untouched): the last seconds before the timer stops play glide down */
  private sleepFade = 1;

  setSleepFade(f: number): void {
    const next = Math.max(0, Math.min(1, Number.isFinite(f) ? f : 1));
    if (Math.abs(next - this.sleepFade) < 0.005) return;
    this.sleepFade = next;
    this.applyVolume();
  }

  setVolume(vol: number): void {
    this.userVolume = Math.max(0, Math.min(1, vol));
    this.applyVolume();
  }

  // ───── Bit-perfect ─────
  // No DSP at all: unity gain (no user volume / normalisation), 1× speed, no EQ graph on web and
  // no crossfade. Sample-rate matching lives in audioOutput.ts (AVAudioSession).
  private bitPerfect = false;

  setBitPerfect(on: boolean): void {
    if (this.bitPerfect === on) return;
    this.bitPerfect = on;
    if (on) this.killFades();
    this.applyVolume();
    if (this.currentLab) this.applyAudioLab(this.currentLab);
  }

  isBitPerfect(): boolean {
    return this.bitPerfect;
  }

  /** Sample rate measured from the PCM tap (iOS, progressive files) — 0 when unknown */
  measuredSampleRate(): number {
    return this.lastSampleAt && Date.now() - this.lastSampleAt < 5000 ? this.sampleRate : 0;
  }

  private effectiveVolume(): number {
    if (this.bitPerfect) return this.rampFactor * this.sleepFade;
    return this.userVolume * this.gainMultiplier * this.rampFactor * this.sleepFade;
  }

  private applyVolume(): void {
    const v = this.effectiveVolume();
    if (Platform.OS !== 'web') {
      if (this.nativePlayer) this.nativePlayer.volume = v;
    } else if (this.webAudio) {
      this.webAudio.volume = v;
    }
  }

  /** the speed the song plays at: the editor's slow-down while timing lyrics, else Audio Lab's */
  private effRate(): number {
    if (this.tempRate) return this.tempRate;
    const lab = this.currentLab;
    return lab && lab.enabled && !this.bitPerfect ? lab.playbackRate || 1.0 : 1.0;
  }

  private effPitch(): boolean {
    // slowed down to time lyrics: the voice keeps its pitch (words stay easy to hear)
    if (this.tempRate) return true;
    return this.currentLab?.preservePitch ?? true;
  }

  /**
   * A temporary speed for the lyrics editor (0.5 / 0.75 to time fast words), null = back to
   * normal. Not saved, not shown in Audio Lab; the playback clock follows it.
   */
  setTempRate(rate: number | null): void {
    const next = rate && rate > 0 && rate !== 1 ? rate : null;
    if (next === this.tempRate) return;
    this.tempRate = next;
    const r = this.effRate();
    if (Platform.OS !== 'web') {
      if (this.nativePlayer) {
        this.nativePlayer.shouldCorrectPitch = this.effPitch();
        this.nativePlayer.setPlaybackRate(r, 'high');
      }
    } else if (this.webAudio) {
      this.webAudio.playbackRate = r;
      (this.webAudio as any).preservesPitch = this.effPitch();
    }
    PlaybackClock.setRate(r, this.positionNow());
  }

  getTempRate(): number {
    return this.tempRate || 1;
  }

  /** the player's own position right now (exact, for stamping lyrics), null without a player */
  positionNow(): number | null {
    try {
      const t = Platform.OS !== 'web' ? this.nativePlayer?.currentTime : this.webAudio?.currentTime;
      return typeof t === 'number'&&Number.isFinite(t)?this.jukebox?locateTimeline(this.jukebox.clock,t).time:t:null;
    } catch {
      return null;
    }
  }

  applyAudioLab(input: AudioLabSettings): void {
    this.currentLab = input;
    const lab = this.bitPerfect ? { ...input, enabled: false } : input;
    const rate = this.effRate();
    PlaybackClock.setRate(rate, this.positionNow());

    if (Platform.OS !== 'web') {
      if (this.nativePlayer) {
        this.nativePlayer.shouldCorrectPitch = this.effPitch();
        this.nativePlayer.setPlaybackRate(rate, 'high');
      }
      if (HolySicDSP) {
        try {
          HolySicDSP.setParams({
            enabled: lab.enabled,
            preampDb: autoPreampDb(lab),
            bands: lab.bands.map((b) => b.gainDb),
            bassDb: bassDbOf(lab.bassBoost),
            reverb: lab.reverbMix / 100,
            width: (lab.stereoWidth ?? 100) / 100,
            eightD: lab.eightDEnabled,
            eightDPeriod: lab.eightDSpeedSec || 8,
          });
        } catch {
          // older build without the DSP module
        }
      }
      return;
    }
    if (this.preampNode) {
      this.preampNode.gain.value = Math.pow(10, autoPreampDb(lab) / 20);
    }

    if (this.webAudio) {
      this.webAudio.playbackRate = rate;
      (this.webAudio as any).preservesPitch = this.effPitch();
    }

    if (this.bassNode) {
      this.bassNode.gain.value = lab.enabled ? bassDbOf(lab.bassBoost) : 0;
    }

    if (this.eqFilters.length === 10) {
      this.eqFilters.forEach((node, idx) => {
        node.gain.value = lab.enabled ? lab.bands[idx]?.gainDb || 0 : 0;
      });
    }

    if (this.dryGain && this.wetGain) {
      const wet = lab.enabled ? (lab.reverbMix / 100) * 0.55 : 0;
      this.wetGain.gain.value = wet;
      this.dryGain.gain.value = 1 - wet * 0.25;
    }

    if (this.eightDTimer) {
      clearInterval(this.eightDTimer);
      this.eightDTimer = null;
    }

    if (lab.enabled && lab.eightDEnabled && this.pannerNode) {
      const periodMs = Math.max(3000, (lab.eightDSpeedSec || 8) * 1000);
      this.eightDTimer = setInterval(() => {
        if (!this.pannerNode) return;
        const phase = ((Date.now() % periodMs) / periodMs) * 2 * Math.PI;
        this.pannerNode.pan.value = Math.sin(phase) * 0.85;
      }, 100);
    } else if (this.pannerNode) {
      this.pannerNode.pan.value = 0;
    }
  }
}

export const audioEngine = new HolySicAudioEngine();
