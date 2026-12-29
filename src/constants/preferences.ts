// HolySic Preferences & Enums — faithfully ported from PreferenceKeys.kt in realidkroo/Mochy-Music

import type { CrossfadeCurve } from '../services/audio/crossfadeCurves';
import type { BgMedia } from '../services/backdrop/backdropMedia';
import { DEFAULT_HOME, HomeLayout } from '../services/home/homeLayout';

export type MainTab = 'home' | 'search' | 'library' | 'settings';

export type PlayerStyle = 'FLAGSHIP' | 'TURNTABLE' | 'IPOD' | 'POSTER' | 'BEDSIDE' | 'GALLERY' | 'CINEMATIC' | 'LIQUID' | 'TYPOGRAPHY';

/** what the minimal player may keep besides cover, title, seek bar and ⏮ ⏯ ⏭ */
export type MinimalItem =
  | 'mv' // the music video button (top bar)
  | 'quality' // the stream quality badge (top bar)
  | 'shuffleRepeat' // shuffle + repeat beside the controls
  | 'volume' // the volume slider
  | 'status' // the line of chips for what is on (sleep timer, repeat one, offline…)
  | 'lyricsTools' // the lyrics page keeps its whole toolbar (sync, effect, alignment)
  | 'lyrics' // icon row under the controls ↓
  | 'queue'
  | 'output'
  | 'sleep'
  | 'audioLab'
  | 'pip';

export const MINIMAL_DEFAULTS: Record<MinimalItem, boolean> = {
  mv: true,
  quality: false,
  shuffleRepeat: false,
  volume: false,
  status: true,
  lyricsTools: false,
  lyrics: true,
  queue: true,
  output: true,
  sleep: false,
  audioLab: false,
  pip: false,
};

/** is this item shown in the minimal player (the user's choice, else the default) */
export const minimalHas = (
  show: Partial<Record<MinimalItem, boolean>> | undefined,
  item: MinimalItem
): boolean => show?.[item] ?? MINIMAL_DEFAULTS[item];

/** small labels / badges that can be hidden for a cleaner look (Settings › Look › Clean look) */
export type CleanItem =
  | 'chipMvAudio' // player status line: "Tiếng từ MV" (the sound comes from the video)
  | 'chipOffline' // player status line: "Đã tải" (playing a downloaded copy)
  | 'chipOutput' // player status line: the headphones / speaker name
  | 'rowOffline' // song lists: the green ↓ on downloaded songs
  | 'rowQuality' // song lists: the Lossless / Hi-Res pill
  | 'mvBadge' // the "MV · 1080p" badge on the video (shown when the picture is tapped)
  | 'lyricsFooter' // the "Lyrics powered by…" line under the lyrics
  | 'lyricsKind'; // lyrics toolbar: "· Từng chữ / · Lời thường" after the source

/** true = hidden out of the box (what rarely helps while listening); the rest stays */
export const CLEAN_DEFAULTS: Record<CleanItem, boolean> = {
  chipMvAudio: true,
  chipOffline: true,
  chipOutput: false,
  rowOffline: false,
  rowQuality: false,
  mvBadge: false,
  lyricsFooter: false,
  lyricsKind: false,
};

/** is this label hidden (the user's choice, else the default) */
export const cleanHides = (
  hide: Partial<Record<CleanItem, boolean>> | undefined,
  item: CleanItem
): boolean => hide?.[item] ?? CLEAN_DEFAULTS[item];

export type PlayerBackgroundStyle =
  'APPLE_MUSIC' | 'COVER_GRADIENT' | 'AMBIENT' | 'DARK_GRADIENT' | 'SOLID';

export type IpodTheme = 'SILVER' | 'BLACK' | 'U2' | 'TRUE_DARK';

export type BedsideClockFace = 'BIG' | 'STACKED' | 'COVER';
export type BedsideNightTint = 'OFF' | 'ORANGE' | 'COVER';

export type LyricsPosition = 'LEFT' | 'CENTER' | 'RIGHT';

/** What sits behind the tabs (Home, Search, Library, HolySic) */
export type AppBackdrop = 'plain' | 'color' | 'artwork' | 'ambient' | 'visualizer' | 'media';
export type BackdropVisualizer = 'bars' | 'mirror' | 'wave';
export type DockVisualizer = 'off' | 'bars' | 'glow';
/** how the synced lyrics come alive */
export type LyricsEffect =
  | import('../services/lyrics/lyricStyle').WordMotion
  | 'wave'
  | 'minimal'
  | 'glow' | 'depth' | 'focus' | 'rain'
  // Phase 20 — from lyric-video typography (typewriter, marker, RGB split)
  | 'typewriter'
  | 'marker'
  | 'glitch'
  // Phase 22 — word by word: bloom, spectrum and lift
  | 'bloom'
  | 'spectrum'
  | 'lift'
  // Phase 25 — each with an idea of its own: letters decoding like a cipher, the sing-along
  // bouncing ball, a pen writing the line, and the lyrics as a chat conversation
  | 'scramble'
  | 'ball'
  | 'pen'
  | 'bubble';

/** effects taken out (Phase 24, 25) → the closest one still there (saved settings, PiP choice) */
const RETIRED_EFFECTS: Record<string, LyricsEffect> = {
  karaoke: 'ball',
  neon: 'glow',
  dissolve: 'bloom',
  // Phase 25: too ordinary — replaced by effects with a concept
  slide: 'pen',
  flip: 'scramble',
  stamp: 'ball',
  cinema: 'bubble',
};
export function liveLyricsEffect<T extends string>(e: T | undefined): T | LyricsEffect | undefined {
  return e && Object.prototype.hasOwnProperty.call(RETIRED_EFFECTS, e) ? RETIRED_EFFECTS[e] : e;
}
export type LyricsSize = 'S' | 'M' | 'L';

/** Background colour presets for the 'color' backdrop (dark tone, light tone) */
export const BACKDROP_COLORS: {
  id: string;
  dark: string;
  light: string;
  vi: string;
  en: string;
}[] = [
  { id: 'midnight', dark: '#181240', light: '#ECE7FA', vi: 'Nửa đêm', en: 'Midnight' },
  { id: 'plum', dark: '#2C1030', light: '#F7E7F2', vi: 'Mận', en: 'Plum' },
  { id: 'ocean', dark: '#0B2440', light: '#E3EEF9', vi: 'Đại dương', en: 'Ocean' },
  { id: 'forest', dark: '#0D2A1B', light: '#E4F3E9', vi: 'Rừng', en: 'Forest' },
  { id: 'ember', dark: '#33160B', light: '#FBEBE2', vi: 'Hồng đào', en: 'Ember' },
  { id: 'gold', dark: '#2E2309', light: '#F9F0DA', vi: 'Hổ phách', en: 'Amber' },
  { id: 'graphite', dark: '#1E1F25', light: '#EBEBEF', vi: 'Than chì', en: 'Graphite' },
];

export type RepeatMode = 'OFF' | 'ALL' | 'ONE';

export type AppLanguage = 'vi' | 'en';

export type AppFontStyle = 'inter' | 'system' | 'rounded' | 'mono' | 'serif';

export type JioSaavnQuality = '320' | '160' | '96';

/** Playback source modules, in the user's priority order (itunes = Apple 30 s previews, last) */
export type ModuleId =
  | 'monochrome'
  | 'jiosaavn'
  | 'zing'
  | 'innertube'
  | 'invidious'
  | 'soundcloud'
  | 'bandcamp'
  | 'itunes';

export type HomeSectionId =
  | 'greeting'
  | 'quickActions'
  | 'quickPicks'
  | 'charts'
  | 'vn'
  | 'global'
  | 'albums'
  | 'recent'
  | 'smartNew'
  | 'smartTop'
  | 'smartForgotten'
  | 'genres'
  | 'radio'
  | 'audius';

export interface BlacklistPref {
  artists: string[];
  tracks: { id: string; title: string; artist: string }[];
}

/** Accent presets (Musike: 8 presets + custom). 'dynamic' = HolySic's colours from the artwork */
export const ACCENT_PRESETS: { id: string; color: string; vi: string; en: string }[] = [
  { id: 'dynamic', color: 'dynamic', vi: 'Theo bìa', en: 'From artwork' },
  { id: 'rose', color: '#FB7185', vi: 'Hồng', en: 'Rose' },
  { id: 'violet', color: '#A78BFA', vi: 'Tím', en: 'Violet' },
  { id: 'sky', color: '#38BDF8', vi: 'Xanh trời', en: 'Sky' },
  { id: 'emerald', color: '#34D399', vi: 'Ngọc bích', en: 'Emerald' },
  { id: 'lime', color: '#A3E635', vi: 'Chanh', en: 'Lime' },
  { id: 'amber', color: '#FBBF24', vi: 'Vàng', en: 'Amber' },
  { id: 'orange', color: '#FB923C', vi: 'Cam', en: 'Orange' },
  { id: 'spotify', color: '#1ED760', vi: 'Xanh lá', en: 'Green' },
];

export interface HolySicPreferences {
  /** 'dynamic' or a #RRGGBB colour (readability is auto-adjusted for the dark UI) */
  accentColor: string;
  musicColorMode: import('../theme/musicColors').MusicSettings['musicColorMode'];
  musicBase: string;
  musicInfluence: number;
  hiddenHomeSections: HomeSectionId[];
  /** Loudness normalisation from source ReplayGain / loudness data, with clipping prevention */
  normalizeVolume: boolean;
  /** Restore the last queue & position on launch (paused) */
  resumeQueue: boolean;
  /** Songs & artists never played in mixes, charts, search or autoplay */
  blacklist: BlacklistPref;
  /** Country for the charts / trending section */
  chartCountry: string;
  /** countries whose charts you opened lately (newest first) */
  chartRecent: string[];
  /** Live search suggestions while typing */
  searchSuggestions: boolean;
  /** Skip talking intros/outros in YouTube music videos (SponsorBlock music_offtopic) */
  skipNonMusic: boolean;
  /** Ambient light (YouTube-style glow from the cover): strength */
  ambientLight: 'off' | 'low' | 'medium' | 'high';
  /** Glow breathes with the music (bass) */
  ambientBreathing: boolean;
  /** Spill the cover's light behind the mini player and the top of Home */
  ambientSpill: boolean;
  /** One-time switch of old default backgrounds to the new ambient backdrop */
  ambientIntroduced: boolean;
  /** Saved live radio stations (as live tracks) */
  favoriteStations: import('../types/music').Track[];
  /** Per-song lyrics delay in ms (positive = lyrics later) */
  lyricsOffsets: Record<string, number>;
  /** Welcome tour finished */
  onboarded: boolean;
  setupProgress: string;
  /** Mini player look: HolySic card or OpenSpot-style floating capsule */
  miniPlayerStyle: 'card' | 'capsule';
  miniPlayerAction: 'previous' | 'lyrics' | 'like';
  language: AppLanguage;
  /** App appearance: dark, light, or follow the system (Auto) */
  themeMode: 'dark' | 'light' | 'auto';
  pureBlack: boolean;
  enableBlur: boolean;
  fontStyle: AppFontStyle;
  /** Closed visual record and versioned personal collection. Empty means the existing theme. */
  signatureVisual: string;
  signatureStyles: string;
  playerStyle: PlayerStyle;
  playerPresets: Record<string,{name:string;look:import('../services/playback/playerLook').Look}>;
  playerLooks: Record<string,import('../services/playback/playerLook').Look>;
  playerBackground: PlayerBackgroundStyle;
  /** Keep a normal seek rail even when its optional spectrum is disabled. */
  playerSeekSpectrum: 'off' | 'soft' | 'bars';
  /** The separate, full-size meter in Poster; never changes the seek rail. */
  posterSpectrum: boolean;
  /** Hiding the full-player shortcut leaves Lyrics in its options menu. */
  playerLyricsShortcut: boolean;
  playerToolbar: 'auto' | 'icons';
  ipodTheme: IpodTheme;
  bedsideClockFace: BedsideClockFace;
  bedsideNightTint: BedsideNightTint;
  lyricsPosition: LyricsPosition;
  showMiniLyricsTicker: boolean;
  showRemainingTime: boolean;
  autoPlaySimilar: boolean;
  /** Automatic transitions for verified consecutive device tracks. Audition is independent. */
  jukeboxMode: 'off' | 'short' | 'flow' | 'long';
  /** On an unfit pair, keep songs intact or use the already configured crossfade. */
  jukeboxFallback: 'preserve' | 'crossfade';
  /** Crossfade between songs, in seconds (0 = off) */
  crossfadeSec: number;
  /** Shape of the crossfade (see services/audio/crossfadeCurves) */
  crossfadeCurve: CrossfadeCurve;
  /**
   * Bit-perfect: no DSP at all (EQ, normalisation, crossfade, speed), software volume fixed at
   * 100 %, lossless sources first and the output sample rate matched to the song (USB DACs)
   */
  bitPerfect: boolean;
  preferredJioSaavnQuality: JioSaavnQuality;
  moduleOrder: ModuleId[];
  /** Fall back to Apple's 30-second preview when no full-length source plays (off = never) */
  allowPreviewFallback: boolean;
  /** an Invidious instance of the user's own choice (asked before the public ones); '' = none */
  invidiousInstance: string;
  /** Remember the source that played each song and try it first next time */
  rememberSources: boolean;
  /** iOS: prefer sources that start instantly; Monochrome FLAC (needs a one-time download) goes after them */
  preferInstantStart: boolean;
  enabledModules: Record<ModuleId, boolean>;
  /** Invalidates a local public DJ draft even after a blocked source is enabled again. */
  djCatalogueRevision?:string;

  // ── Background & effects (behind the tabs) ──
  appBackdrop: AppBackdrop;
  /** 'color' backdrop: #RRGGBB, or a BACKDROP_COLORS id (follows light / dark) */
  appBgColor: string;
  /** second colour → a top-to-bottom gradient ('' = solid) */
  appBgColor2: string;
  appBgStrength: 'low' | 'medium' | 'high';
  /** artwork / ambient / visualizer backgrounds move with the music */
  appBgReactive: boolean;
  appBgVisualizer: BackdropVisualizer;
  /** 'media' backdrop: your photo / GIF / video and how it is framed and styled */
  appBgMedia: BgMedia | null;
  /** a page's own background (album / playlist / artist / liked / offline — see pageBgKey) */
  pageBackdrops: Record<string, BgMedia>;
  /** pages without their own background show the app's photo / video too */
  pagesUseAppBg: boolean;
  /** a visualizer inside the tab bar */
  dockVisualizer: DockVisualizer;
  /** spectrum frame rate (30 saves battery) */
  visualizerFps: 30 | 60;

  // ── Controls ──
  haptics: 'off' | 'subtle' | 'full';
  /** swipe the mini player / cover to change songs */
  swipeToSkip: boolean;
  tabLabels: boolean;
  /** show the offline cue in the active surface */
  offlinePill: boolean;
  /** sleep timer fades out over the last N seconds (0 = stop at once) */
  sleepFadeSec: number;
  /** last custom sleep timer length (minutes), offered again in the picker */
  sleepCustomMin: number;
  /** screen stays on while the lyrics are open */
  keepAwakeLyrics: boolean;
  /** tapping a song also opens the full player */
  openPlayerOnPlay: boolean;

  // ── Lyrics & icon ──
  lyricsEffect: LyricsEffect;
  lyricsSize: LyricsSize;
  lyricFamily: import('../services/lyrics/lyricStyle').LyricFamily;
  lyricPoints: number;
  lyricTransition: import('../services/lyrics/lyricStyle').LineTransition;
  songLyricTypes: Record<string, import('../services/lyrics/lyricStyle').LyricType>;
  hiddenLyricEffects: LyricsEffect[];
  lyricFontNames: Record<string, string>;
  /** lyrics sources that may be asked (LyricsSourceId → on) */
  lyricsSources: Record<string, boolean>;
  /** keep lyrics on the device for downloaded and on-device songs (offline listening) */
  lyricsKeepOffline: boolean;
  /** Home Screen icon skin (APP_ICON_SKINS id) */
  appIcon: string;
  /** a daily copy of the library in Files › HolySic › Backups (survives updates / install-over) */
  autoBackup: boolean;
  /** how a download shows itself: the island (expands, then a small pill until done), only a
   *  short note when it starts and ends, or off (a toast when done) */
  downloadIndicator: 'island' | 'brief' | 'off';
  /** the animation from the splash into the app */
  launchAnimation: 'full' | 'quick' | 'off';
  /** Settings front page: the everyday pages only, or every page */
  settingsMode: 'basic' | 'full';
  /** big titles (Home, charts, pages): the New York serif, or the same font as the text */
  headingFont: 'serif' | 'body';
  /** the order of Home / Search / Library in the tab bar (HolySic always stays last) */
  tabOrder: Exclude<MainTab, 'settings'>[];
  /** the tab the app opens on */
  startTab: Exclude<MainTab, 'settings'>;
  /** what the app calls you (launch greeting, Home) — empty = no name */
  profileName: string;
  /** Home, arranged your way (order, hidden / folded blocks, shortcuts, top of the page) */
  homeLayout: HomeLayout;

  // ── Music video ──
  /** show the song's music video in the player instead of the cover */
  musicVideo: boolean;
  /** the video's scenes light the player background (blurred, follows the picture) */
  videoAmbient: boolean;
  /** outside the player the last scene stays (still) behind the app */
  videoAmbientApp: boolean;
  /** the scenes keep lighting the background after the camera button hides the picture */
  videoAmbientWhenHidden: boolean;
  /** ambient strength 0..1 */
  videoAmbientLevel: number;
  /** max picture height */
  videoQuality: 360 | 480 | 720 | 1080;
  /** play the audio from the same video, so picture and sound match exactly */
  videoAudio: boolean;
  /** Saved video quality is independent of streamed quality; 0 follows playback. */
  mvSaveQuality: 0 | 480 | 720 | 1080;
  /** Prepare a review copy; never auto-replace. */
  mvOptimize: 'off'|'ask'|'download'|'idle';
  /** only load videos on Wi-Fi */
  videoWifiOnly: boolean;
  /** load the video by itself when a song starts (off: only when the camera button is tapped) */
  videoAutoPlay: boolean;
  /** the lyrics (current + next line, in the lyrics effect) under the music video in the player */
  mvLyrics: boolean;
  /** full-screen video: lyrics as subtitles over the picture */
  mvFullLyrics: boolean;
  /** Full-screen cover only. Never changes the video, inline player or stored fit. */
  fullCoverEffect: 'auto' | 'off' | 'light' | 'mirror' | 'both';
  /** Opt-in subject accent, independent of full-screen ambience and motion. */
  fullCoverDepth: boolean;
  /** full-screen video: fit the whole picture ('contain') or fill the screen ('cover') */
  mvFullFit: 'contain' | 'cover';
  mvLandscapeFit: 'inherit' | 'contain' | 'cover';
  /** the full player turns with the phone (two-column landscape layout); off = always portrait */
  playerRotate: boolean;

  // ── Downloads ──
  /** ask what to bring along (lyrics / music video) each time a song is downloaded */
  downloadAsk: boolean;
  /** Remember the listener's existing Downloads view, not search/bulk selections. */
  downloadGrouping:'folder'|'album'|'artist'|'none';
  downloadSort:'recent'|'title'|'artist'|'size';
  downloadAlbumSort:'disc'|'recent'|'title'|'artist'|'size';
  /** downloads bring the lyrics along (the default ticked in the sheet) */
  downloadLyrics: boolean;
  /** downloads bring the music video along (kept for offline viewing) */
  downloadMv: boolean;

  // ── Motion effects (gyroscope) ──
  /** strength of the tilt effects; 'off' never starts the motion sensor */
  motionFx: 'off' | 'low' | 'medium' | 'high';
  /** the player's cover turns in 3D with the phone */
  motionCover: boolean;
  /** the 3D cover has a thickness (its edge shows as it turns) and floats over a soft shadow */
  motionCoverEdge: boolean;
  /** a depth scene behind each tab (Home · Search · Library · HolySic), only the one on screen */
  motionTabs: boolean;
  /** which tabs get their scene */
  motionTabScenes: Record<MainTab, boolean>;
  /** how strong the tab scenes are drawn */
  motionTabLevel: 'low' | 'medium' | 'high';
  /** lyrics page: the sung line floats in front of the others */
  motionLyrics: boolean;
  /** how fast a held tilt eases back to centre (fast = like iOS; slow = stays with the angle) */
  motionRecenter: 'fast' | 'normal' | 'slow';
  /** how wide a turn of the phone the effects keep following: ~56° · ~150° · 270° */
  motionReach: 'normal' | 'wide' | 'full';
  /** music video timing, ms the picture is moved against the music, per song (+ = earlier) */
  mvOffsets: Record<string, number>;
  /** the same for every video (e.g. a Bluetooth headset's delay) */
  mvOffsetAll: number;
  /** backgrounds drift with the tilt (player backdrop, your photo / GIF / video background) */
  motionBackdrop: boolean;
  /** vinyl depth: the Turntable deck tilts and its grooves catch a light that follows the angle */
  motionVinyl: boolean;
  /** floating dust in the player, on three depths, glinting with the bass */
  motionDust: boolean;
  /** the player's minimal look (◐): only what listening needs; one tap back to the full player */
  playerMinimal: boolean;
  /** how the player opens: as it was left, always full, always minimal */
  minimalOpen: 'last' | 'full' | 'minimal';
  /** minimal look: the buttons around the cover fade back after this many idle seconds (0 = off) */
  minimalDimSec: number;
  /** minimal look: which extra buttons stay (missing keys fall back to MINIMAL_DEFAULTS) */
  minimalShow: Partial<Record<MinimalItem, boolean>>;
  /** the one-time "tap ◐ for the minimal player" hint was shown */
  minimalHintSeen: boolean;
  /** shake the phone (a quick back-and-forth) to skip to the next song */
  shakeSkip: boolean;
  /** the sung lyric line on the Lock Screen / Control Center card: off · karaoke (the line big,
   *  the next one under it; long lines over both rows) · in the small line · as the big line */
  lockMode: 'off' | 'karaoke' | 'sub' | 'title';
  /** song-change banner: a new song while another app is in front → a small notification with
   *  the cover (local notification; off until turned on — it asks for permission) */
  trackBanner: boolean;
  songCue?: import("../services/audio/cueModel").CueSound;
  songCueVibrate?: boolean;
  songCueLevel?: number;
  /** the banner's last line: what comes next (else the album) */
  trackBannerNext: boolean;
  /** the banner stays in Notification Centre (else it leaves a few seconds after showing) */
  trackBannerKeep: boolean;
  /** also while the phone is locked (lights the screen; the Lock Screen shows the song anyway) */
  trackBannerLocked: boolean;
  // ── Performance (Settings › Performance) ──
  /** the motion sensor's rate: 60 Hz (smoothest) or 30 Hz (lighter) */
  motionRate: 'smooth' | 'eco';
  /** lyrics editor: seconds taken off every tap (fingers land a little after the sound) */
  lyricsTapLead: number;
  /** lyrics editor: the tools kept outside the tray (the rest are one tap away in it) */
  lyricsPinned?: string[];
  /** lyrics editor: when a run of word taps is written — the hand rests · the song stops · each line */
  lyricsTapCommit?: 'rest' | 'pause' | 'line';
  /** Clean look: which small labels are hidden (unset = CLEAN_DEFAULTS) */
  cleanHide?: Partial<Record<CleanItem, boolean>>;
  /** a small meter on screen: real fps · CPU · memory */
  perfHud: boolean;
  /** turn the heaviest effects down while iOS Low Power Mode is on */
  perfAutoLowPower: boolean;
  /** … while the phone runs hot (thermal state serious / critical) */
  perfAutoThermal: boolean;
  /** … while the battery is at or under perfBatteryAt % and not charging */
  perfAutoBattery: boolean;
  perfBatteryAt: number;
  /** how much the automatic saver turns down */
  perfSaverLevel: 'light' | 'strong';
  /** what the last one-tap optimisation changed, as it was before — "Undo" puts it back */
  perfUndo?: Partial<HolySicPreferences> | null;
  /** StandBy: the app open, charging and lying still on its side → the Bedside clock */
  standbyAuto: boolean;
  /** the player style to return to when StandBy ends ('' = StandBy not active) */
  standbyPrevStyle: string;

  // ── Library ──
  /** how the playlists list is ordered (pinned ones always stay on top) */
  /** Local listening lens. Does not reorder the saved likes or a live queue. */
  likedOrder: LikedOrder;
  playlistSort: PlaylistSort;
  playlistView: PlaylistView;
  /** creator name typed last time — pre-filled for the next new playlist */
  playlistCreator: string;

  // ── Picture in Picture ──
  /** PiP floating window shows the current lyric line */
  pipLyrics: boolean;
  /** Document PiP can composite this song's existing MV without opening a new stream. */
  pipVideo: boolean;
  pipCaptionPosition: 'overlay' | 'below';
  /** open PiP by itself when you leave the app while music plays */
  pipAuto: boolean;
  /** what fills the PiP window */
  pipStyle: PipStyle;
  /** the lyrics effect in the floating window ('app' = same as the Lyrics screen) */
  pipEffect: 'app' | LyricsEffect;

  // ── MIDI ──
  /** 'sampled' = real instruments (GeneralUser GS sample bank), 'synth' = light procedural synth */
  midiSound: 'sampled' | 'synth';
  /** piano voice for GM program 0, "bank:program" in the sample bank (see MIDI_PIANOS) */
  midiPiano: string;
  /** download the instruments a MIDI song needs when it plays (else: synth until downloaded) */
  midiAutoDownload: boolean;
}

export type LikedOrder = 'saved'|'rotation'|'revisit'|'variety';
export type PlaylistSort = 'custom' | 'recent' | 'added' | 'alpha' | 'creator';
export type PlaylistView = 'list' | 'compact' | 'grid';
/** lyrics / card / minimal: 16:9 · square: cover-first 1:1 · bar: lyrics-only strip · stack: portrait */
export type PipStyle = 'lyrics' | 'card' | 'minimal' | 'square' | 'bar' | 'stack';

export const DEFAULT_PREFERENCES: HolySicPreferences = {
  accentColor: 'dynamic',
  musicColorMode: 'blend', musicBase: '#27212F', musicInfluence: 35,
  hiddenHomeSections: [],
  normalizeVolume: true,
  resumeQueue: true,
  blacklist: { artists: [], tracks: [] },
  chartCountry: 'vn',
  chartRecent: [],
  searchSuggestions: true,
  skipNonMusic: true,
  lyricsOffsets: {},
  favoriteStations: [],
  ambientLight: 'medium',
  ambientBreathing: true,
  ambientSpill: true,
  ambientIntroduced: false,
  onboarded: false,
  setupProgress: '',
  miniPlayerStyle: 'card',
  miniPlayerAction: 'previous',
  language: 'vi',
  themeMode: 'dark',
  pureBlack: false,
  enableBlur: true,
  fontStyle: 'inter',
  signatureVisual: '',
  signatureStyles: '',
  playerStyle: 'FLAGSHIP',
  playerLooks: {},
  playerPresets: {},
  playerBackground: 'AMBIENT',
  playerSeekSpectrum: 'off',
  posterSpectrum: true,
  playerLyricsShortcut: true,
  playerToolbar: 'auto',
  ipodTheme: 'BLACK',
  bedsideClockFace: 'BIG',
  bedsideNightTint: 'ORANGE',
  lyricsPosition: 'LEFT',
  showMiniLyricsTicker: true,
  showRemainingTime: false,
  autoPlaySimilar: true,
  jukeboxMode: 'off',
  jukeboxFallback: 'preserve',
  crossfadeSec: 0,
  crossfadeCurve: 'equalPower',
  bitPerfect: false,
  preferredJioSaavnQuality: '320',
  moduleOrder: [
    'monochrome',
    'jiosaavn',
    'zing',
    'innertube',
    'invidious',
    'soundcloud',
    'bandcamp',
    'itunes',
  ],
  allowPreviewFallback: false,
  invidiousInstance: '',
  rememberSources: true,
  preferInstantStart: true,
  enabledModules: {
    monochrome: true,
    jiosaavn: true,
    zing: true,
    innertube: true,
    invidious: true,
    soundcloud: true,
    bandcamp: true,
    itunes: true,
  },
  appBackdrop: 'plain',
  appBgColor: 'midnight',
  appBgColor2: '',
  appBgStrength: 'medium',
  appBgReactive: true,
  appBgVisualizer: 'mirror',
  appBgMedia: null,
  pageBackdrops: {},
  pagesUseAppBg: false,
  dockVisualizer: 'off',
  visualizerFps: 60,
  haptics: 'full',
  swipeToSkip: true,
  tabLabels: true,
  offlinePill: true,
  sleepFadeSec: 20,
  sleepCustomMin: 90,
  keepAwakeLyrics: false,
  openPlayerOnPlay: false,
  lyricsEffect: 'lift',
  lyricsSize: 'M',
  lyricFamily: 'app',
  lyricPoints: 0,
  lyricTransition: 'cascade',
  songLyricTypes: {},
  hiddenLyricEffects: [],
  lyricFontNames: {},
  lyricsSources: {},
  lyricsKeepOffline: true,
  appIcon: 'default',
  autoBackup: true,
  downloadIndicator: 'island',
  launchAnimation: 'full',
  settingsMode: 'basic',
  headingFont: 'serif',
  tabOrder: ['home', 'search', 'library'],
  startTab: 'home',
  profileName: '',
  homeLayout: DEFAULT_HOME,
  musicVideo: false,
  videoAmbient: true,
  videoAmbientApp: true,
  videoAmbientWhenHidden: true,
  videoAmbientLevel: 0.6,
  videoQuality: 1080,
  videoAudio: true,
  mvSaveQuality: 0,
  mvOptimize: 'off',
  videoWifiOnly: false,
  videoAutoPlay: true,
  mvLyrics: true,
  mvFullLyrics: true,
  fullCoverEffect: 'auto',
  fullCoverDepth: false,
  mvFullFit: 'contain',
  mvLandscapeFit: 'inherit',
  playerRotate: true,
  downloadAsk: true,
  downloadGrouping:'folder',
  downloadSort:'recent',
  downloadAlbumSort:'disc',
  downloadLyrics: true,
  downloadMv: false,
  motionFx: 'medium',
  motionCover: true,
  motionCoverEdge: true,
  motionTabs: true,
  motionTabScenes: { home: true, search: true, library: true, settings: true },
  motionTabLevel: 'medium',
  motionLyrics: true,
  motionRecenter: 'normal',
  motionReach: 'full',
  mvOffsets: {},
  mvOffsetAll: 0,
  motionBackdrop: true,
  motionVinyl: true,
  motionDust: true,
  playerMinimal: false,
  minimalOpen: 'last',
  minimalDimSec: 5,
  minimalShow: {},
  minimalHintSeen: false,
  shakeSkip: false,
  lockMode: 'karaoke',
  trackBanner: false,
  songCue: "off", songCueVibrate: false, songCueLevel: 25,
  trackBannerNext: true,
  trackBannerKeep: false,
  trackBannerLocked: false,
  motionRate: 'smooth',
  lyricsTapLead: 0.05,
  perfHud: false,
  perfAutoLowPower: true,
  perfAutoThermal: true,
  perfAutoBattery: false,
  perfBatteryAt: 20,
  perfSaverLevel: 'light',
  perfUndo: null,
  standbyAuto: true,
  standbyPrevStyle: '',
  likedOrder: 'saved',
  playlistSort: 'custom',
  playlistView: 'list',
  playlistCreator: '',
  pipLyrics: true,
  pipVideo: false,
  pipCaptionPosition: 'overlay',
  pipAuto: false,
  pipStyle: 'lyrics',
  pipEffect: 'app',
  midiSound: 'sampled',
  midiPiano: '0:0',
  midiAutoDownload: true,
};

/**
 * Settings whose value must be one of a fixed set. A saved value outside it (an option an
 * update retired, a typo from an old build) falls back to the default on load instead of
 * reaching the UI. Typed against HolySicPreferences, so a wrong id here fails the typecheck.
 */
export const PREF_ENUMS: {
  [K in keyof HolySicPreferences]?: readonly NonNullable<HolySicPreferences[K]>[];
} = {
  ambientLight: ['off', 'low', 'medium', 'high'],
  miniPlayerStyle: ['card', 'capsule'],
  miniPlayerAction: ['previous', 'lyrics', 'like'],
  language: ['vi', 'en'],
  themeMode: ['dark', 'light', 'auto'],
  fontStyle: ['inter', 'system', 'rounded', 'mono', 'serif'],
  playerStyle: ['FLAGSHIP', 'TURNTABLE', 'IPOD', 'POSTER', 'BEDSIDE', 'GALLERY', 'CINEMATIC', 'LIQUID', 'TYPOGRAPHY'],
  playerBackground: ['APPLE_MUSIC', 'COVER_GRADIENT', 'AMBIENT', 'DARK_GRADIENT', 'SOLID'],
  playerSeekSpectrum: ['off','soft','bars'],
  playerToolbar: ['auto','icons'],
  ipodTheme: ['SILVER', 'BLACK', 'U2', 'TRUE_DARK'],
  bedsideClockFace: ['BIG', 'STACKED', 'COVER'],
  bedsideNightTint: ['OFF', 'ORANGE', 'COVER'],
  lyricsPosition: ['LEFT', 'CENTER', 'RIGHT'],
  crossfadeCurve: ['equalPower', 'sCurve', 'linear', 'quickCut', 'fadeThrough'],
  preferredJioSaavnQuality: ['320', '160', '96'],
  appBackdrop: ['plain', 'color', 'artwork', 'ambient', 'visualizer', 'media'],
  appBgStrength: ['low', 'medium', 'high'],
  appBgVisualizer: ['bars', 'mirror', 'wave'],
  dockVisualizer: ['off', 'bars', 'glow'],
  downloadGrouping:['folder','album','artist','none'],
  downloadSort:['recent','title','artist','size'],
  downloadAlbumSort:['disc','recent','title','artist','size'],
  visualizerFps: [30, 60],
  haptics: ['off', 'subtle', 'full'],
  lyricsSize: ['S', 'M', 'L'],
  lyricTransition: ['cascade', 'spring', 'horizon', 'cinema', 'cross', 'none'],
  videoQuality: [360, 480, 720, 1080],
  mvFullFit: ['contain', 'cover'],
  fullCoverEffect: ['auto', 'off', 'light', 'mirror', 'both'],
  mvSaveQuality: [0,480,720,1080],
  mvOptimize: ['off','ask','download','idle'],
  jukeboxMode: ['off', 'short', 'flow', 'long'],
  jukeboxFallback: ['preserve', 'crossfade'],
  mvLandscapeFit: ['inherit', 'contain', 'cover'],
  motionFx: ['off', 'low', 'medium', 'high'],
  motionTabLevel: ['low', 'medium', 'high'],
  motionRecenter: ['fast', 'normal', 'slow'],
  motionReach: ['normal', 'wide', 'full'],
  minimalOpen: ['last', 'full', 'minimal'],
  songCue: ['off','glass','wood','pair','custom'],
  lockMode: ['off', 'karaoke', 'sub', 'title'],
  motionRate: ['smooth', 'eco'],
  lyricsTapCommit: ['rest', 'pause', 'line'],
  perfSaverLevel: ['light', 'strong'],
  likedOrder: ['saved','rotation','revisit','variety'],
  playlistSort: ['custom', 'recent', 'added', 'alpha', 'creator'],
  playlistView: ['list', 'compact', 'grid'],
  pipCaptionPosition: ['overlay', 'below'],
  pipStyle: ['lyrics', 'card', 'minimal', 'square', 'bar', 'stack'],
  midiSound: ['sampled', 'synth'],
  downloadIndicator: ['island', 'brief', 'off'],
  musicColorMode: ['legacy','blend','art','theme','custom'],
  launchAnimation: ['full', 'quick', 'off'],
  settingsMode: ['basic', 'full'],
  headingFont: ['serif', 'body'],
  startTab: ['home', 'search', 'library'],
};

export const PLAYER_STYLE_META: {
  id: PlayerStyle;
  titleVi: string;
  titleEn: string;
  descVi: string;
  descEn: string;
  badge: string;
}[] = [
  {id:'GALLERY',titleVi:'Gallery',titleEn:'Gallery',descVi:'Bìa đĩa như bản in',descEn:'Printed album sleeve',badge:'01'},
  {id:'CINEMATIC',titleVi:'Cinematic',titleEn:'Cinematic',descVi:'Khung hình điện ảnh',descEn:'Wide frame',badge:'02'},
  {id:'LIQUID',titleVi:'Liquid',titleEn:'Liquid',descVi:'Kính và ánh sáng',descEn:'Glass and light',badge:'03'},
  {id:'TYPOGRAPHY',titleVi:'Typography',titleEn:'Typography',descVi:'Lời ở trung tâm',descEn:'Lyrics first',badge:'04'},
  {
    id: 'FLAGSHIP',
    titleVi: 'Flagship',
    titleEn: 'Flagship',
    descVi: 'Mặt kính mờ, chuyển màu động theo bìa đĩa & thanh điều khiển chuẩn HolySic',
    descEn: 'Frosted cover fade, moving cover colours & tonal artwork controls',
    badge: 'Mặc định',
  },
  {
    id: 'TURNTABLE',
    titleVi: 'Đầu đĩa than (Turntable)',
    titleEn: 'Turntable',
    descVi: 'Đĩa vinyl xoay thực tế với cần kim đọc nhạc theo thời gian bài hát',
    descEn: 'Spinning vinyl LP record with interactive tonearm seek indicator',
    badge: 'Vinyl',
  },
  {
    id: 'IPOD',
    titleVi: 'iPod Classic',
    titleEn: 'iPod Classic',
    descVi: 'Thân máy iPod cổ điển cùng vòng xoay Click Wheel duyệt nhạc & chỉnh âm',
    descEn: 'Classic iPod body & interactive Click Wheel right inside the player',
    badge: 'Retro',
  },
  {
    id: 'POSTER',
    titleVi: 'Poster & Visualizer',
    titleEn: 'Poster & Visualizer',
    descVi: 'Ảnh bìa + phổ âm thật 32 dải (FFT từ âm thanh đang phát), có vạch đỉnh',
    descEn: 'Artwork + a real 32-band spectrum (FFT of the playing audio) with peak caps',
    badge: 'Stage',
  },
  {
    id: 'BEDSIDE',
    titleVi: 'Đồng hồ đầu giường (Bedside)',
    titleEn: 'Bedside Clock',
    descVi: 'Đồng hồ OLED ban đêm dịu mắt kèm thẻ điều khiển nhạc tối giản',
    descEn: 'Quiet OLED nightstand clock with warm night tint & music tile',
    badge: 'OLED',
  },
];
