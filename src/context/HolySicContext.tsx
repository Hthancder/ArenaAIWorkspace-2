import AsyncStorage from '@react-native-async-storage/async-storage';
import {backOne, editedRound, packRound, readRound, nextRoundSlot, reconcileRound, selectSlot, withoutBlocked, type ShuffleRound} from '../services/playback/listeningOrder';
import {repeatingPassage} from '../services/playback/passageRepeat';
import {editRows, type QueueRowChange} from '../services/playback/queueRowEdit';
import {journeyStep,manualQueueChange,closeJourney,retireFuture,endJourney,type JourneyFrame,type JourneyResult,type JourneyChange,type DjJourney,type DjJourneyEnd,type Departure} from '../services/playback/djJourney';
import {useJourneyTransport,currentJourneySource,journeyCopy,journeyEnabledNow} from '../hooks/useJourneyTransport';
import {OfflineArtworkProvider, normalizeArtworkUrl, type CurrentArtworkPaint} from '../components/ArtworkImage';
import {artworkLookup} from '../services/download/artworkLookup';
import {recordingTagsConflict} from '../services/playback/recordingIdentity';
import {QueueDraft} from '../services/playback/queueDraftStore';
import {addDraftBatch,canStageStatus,draftStatus,draftTrack,roundWithDraft,sameDraftAnchor,undoDraftBatch,type DraftAnchor,type DraftPlace,type DraftRow,type DraftStatus} from '../services/playback/queueDraft';
import {playbackOccurrence,samePlaybackRecording} from '../services/playback/recordingIdentity';
import type {CheckedLocalMedia} from '../services/audio/audioEngine';
import {samePinnedCopy, downloadedView, matchingDownload, currentDownloadCopies, sameAudio, sameQueueAudio, DOWNLOAD_KEY, type DownloadIndex, type DownloadChange} from '../services/download/downloadRecord';
import {changeDownloads, reloadDownloads} from '../services/download/downloadIndex';
import {audioRepairSource, AudioIntegrity, repairSourceUnavailable} from '../services/download/audioIntegrity';
import {canRepairCover, prepareDetails, discardCopy, releaseObjectUrls} from '../services/download/downloadFiles';
import {historyEpoch, listeningLock, watchErasure, type ListeningSnapshot} from '../services/storage/listeningAccess';
import {sessionSource,withinRequest,type StagedMedia} from '../services/playback/sessionMedia';
import {resolveSessionSource} from '../services/providers/streamResolver';
import {sessionDownload,sessionCopyMissing} from '../services/playback/sessionCopy';
import {createSessionTransfer,inspectBlob,reviewRows,type Outcome,type TransferControls} from '../services/playback/sessionTransfer';
import type {Capture,Saved} from '../services/playback/savedSessions';
import {sameLocalFile} from '../services/local/moveIdentity';
import {inspect,liveRow,restored} from '../services/playback/savedSessions';
import {sessionLook,setSession as setSavedLook} from '../services/playback/sessionLook';
import {currentShelf,watchSavedRemoval,isPlaybackForgotten,shelfNeedsRecovery,activeSavedId,recoverSavedOwner,onManualSave,applyLocalMoves,bindSaved,planReplacement,updateLinked,refreshShelf} from '../services/playback/sessionShelf';
import {holdSpace} from '../services/spaces/gate';
import {currentSpace,useActiveSpace,confirmedOutput} from '../services/spaces/runtime';
import {overlay,queuePolicy} from '../services/spaces/model';
import {editVideoTiming,type VideoTimingEdit} from '../services/video/mvFit';
import { sameDownload } from '../services/home/savedAlbum';
import { claimChange, matches as matchesHome, type Change as HomeChange, type Review as HomeReview } from '../services/home/homeQueue';
import {clearFoldDays} from '../services/home/foldDays';
import {wired,wiredResume} from '../services/home/wiredResume';
import {playbackKind} from '../services/home/adaptiveQuick';
import {normalizeHome,type HomeLayout} from '../services/home/homeLayout';
import {readVisual, sampleFor, signedPalette, type StylePatch} from '../services/ui/signature';
import { planLook, type LookSave } from '../services/ui/setupLook';
import type { PackKeys } from '../services/ui/appearance';
import { mix as mixMusic } from '../theme/colorMath';
import { influence, musicPalette, readable } from '../theme/musicColors';
import { remapLyricTypes } from '../services/lyrics/lyricStyle';
import { selected, type Selection } from '../services/search/sourceSelection';
import { automaticAction, nextLoopMode } from '../services/playback/repeatPolicy';
import {entry,withOrigin,moveLooks,origin} from '../services/playback/playerLook';
import { notifyQueueReplacement } from '../services/playback/queueReplacement';
import {readStoredReplaySource,replaySourceAtCommit} from '../services/library/replaySource';
import {projectLocalDayReplay,validateLocalDayReplay,type LocalDayReplay} from '../services/ai-dj/localDayReplay';
import { recordOfflineAdvance, restoreOfflineOccurrences, type OfflineQueueRecovery } from '../services/playback/offlineQueueRecovery';
import { queueStartAction, type QueueStartResult } from '../services/playback/queueStartOwnership';
import {prepareLiveJukebox,hasLiveJukebox,type LiveJukebox,type LiveJukeboxState} from '../services/audio/liveJukebox';
import { matchesQueueReview, promoteUpcoming, rankUpcoming } from '../services/playback/promoteUpcoming';
import type {NextPlan} from '../services/ai-dj/nextPlan';
import { createQueueAppendOwner, reviewedQueueRows, sameQueueAppendSnapshot, type QueueAppendSnapshot, type QueueAppendStatus } from '../services/playback/queueAppendReceipt';
import { projectQueue } from '../services/playback/projectQueue';
import {browseCatalogueTracks, deviceQueryMode } from '../services/search/deviceSearch';
import { collectSearch, checkSearch, searchSourceAccess, withSearchDeadline, SearchLane, SearchReport } from '../services/discovery/searchBroker';
import {linkActions} from '../services/import/linkAction';
import {
  applyPlaylistAdd, existingPlaylistTarget, newPlaylistTarget, playlistAddMessage, type PlaylistAddResult, type PlaylistAddTarget,
} from '../services/library/playlistSingleAdd';
import {editedPlaylist,type PlaylistPatch} from '../services/library/playlistEditIntent';
import {mergePlaylistIntent} from '../services/storage/playlistMutations';
import {exactReceiptRow,type ChatPlaylistReceipt} from '../services/ai-dj/chatPlaylistReceipt';
import {PLAYLIST_KEY} from '../services/storage/playlistMutations';
import {onPlaylistOwnerChange,playlistOwner} from '../services/storage/playlistOwner';
// Global Reactive State & Playback Controller for HolySic iOS

import {
  chartPlaylistDue,
  chartSourceOf,
  detachChart,
  refreshChartPlaylist,
  sameChart,
} from '../services/discovery/chartPlaylist';
import * as Haptics from 'expo-haptics';
import {printFor} from '../services/artwork/soundPrint';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AccessibilityInfo, Alert, AppState, Platform, useColorScheme } from 'react-native';
import { resolveScheme } from '../theme/ui';
import * as Battery from 'expo-battery';
import { usePerfSaver, type SaverState } from '../services/perf/saver';
import {
  DEFAULT_PREFERENCES,
  MainTab,
  HolySicPreferences,
  RepeatMode,
} from '../constants/preferences';
import { HISTORY_CAP } from '../constants/limits';
import {
  ArtworkPalette,
  buildArtworkPalette,
  buildPaletteFromArtColors,
  hexToHue,
  paletteForLightUi,
} from '../constants/theme';
import {
  ArtColors,
  cachedArtworkColors,
  extractArtworkColors,
} from '../services/artwork/artworkColors';
import { fetchTopSongs } from '../services/discovery/chartsService';
import {
  fetchSpotifyEntity,
  fetchYouTubePlaylist,
  matchTextItems,
  parseMusicLink,
  looksLikeLink,
  expandSpotifyShortLink,
  parseTextList,
  TextItem,
  youtubeVideoTrack,
} from '../services/import/linkImport';
import {
  BackupPreview,
  buildBackup,
  exportBackupFile,
  filterBlacklisted,
  isBlacklisted,
  LibraryBackup,
  mergeLibrary,
  parseBackup,
  pickBackupFile,
  previewBackup,
  rebaseDocumentUri,
  listAutoBackups,
  readAutoBackup,
  writeAutoBackup,
  AutoBackupInfo,
} from '../services/library/libraryTools';
import { Loudness } from '../services/audio/loudness';
import { ScrobbleSettings, Scrobbler } from '../services/scrobble/scrobbler';
import { useConnectivity } from '../services/net/connectivity';
import { fetchNonMusicSegments, segmentAt } from '../services/discovery/sponsorBlock';
import { registerStationClick, searchStations } from '../services/discovery/radioBrowser';
import { searchAudiusTracks } from '../services/providers/audiusProvider';
import {
  fetchSoundCloudLink,
  searchSoundCloudTracks,
} from '../services/providers/soundcloudProvider';
import { fetchBandcampLink, searchBandcampTracks } from '../services/providers/bandcampProvider';
import { fetchZingLink, searchZingTracks } from '../services/providers/zingProvider';
import { setCustomInvidious } from '../services/providers/invidiousProvider';
import { fetchDeezerLink, searchDeezerTracks } from '../services/providers/deezerProvider';
import { exportDownloadToFiles, shareTrack as shareTrackSheet } from '../services/share/shareTools';
import { AUTO_EQ_PRESETS } from '../data/curatedCatalog';
import {
  cleanLegacySeedPlaylist,
  isLegacyShowcaseTrack,
} from '../services/library/legacyDemoContent';
import { audioEngine } from '../services/audio/audioEngine';
import { aiAvailableNow } from '../services/net/aiAvailability';
import { createScheduleLibrary,exactStream } from '../services/ai-dj/scheduledTrackHost';
import { registerScheduledLibrary } from '../services/ai-dj/scheduledTrack';
import { holdPlaybackOutput } from '../services/audio/scheduledOutput';
import { bindScheduleOutput } from '../services/ai-dj/schedulePlayback';
import { StreamFileCache } from '../services/audio/streamFileCache';
import { sameFamily, MIDI_EXT } from '../services/audio/formatSniff';
import { MidiRender, MidiRenderInfo, MidiRenderOptions } from '../services/audio/midiRender';
import { hasLyricsSource } from '../services/lyrics/lyricsSources';
import { fillOfflineLyrics, lyricRecordingKey, loadPlaybackLyrics, copyLyricsToLocal, remapLyricOffsets, readOfflineLyrics } from '../services/lyrics/lyricsStore';
import {
  fetchInnerTubeSuggestions,
  refreshRemoteStreamClients,
  searchInnerTubeTracks,
} from '../services/providers/innertubeProvider';
import {
  fetchAlbumDetails,
  fetchArtistDetails,
  searchItunesAlbums,
  searchItunesTracks,
  type CatalogueReadRecovery,
} from '../services/providers/itunesProvider';
import { searchJioSaavnTracks } from '../services/providers/jiosaavnProvider';
import {
  DEFAULT_MONOCHROME_SERVER,
  searchMonochromeCatalog,
  verifyMonochromeServer,
} from '../services/providers/monochromeProvider';
import { SourceMemory } from '../services/providers/sourceMemory';
import {
  enabledAiDjCatalogSources,
  searchAiDjCatalog as runAiDjCatalogSearch,
  type AiDjCatalogSource,
  type AiDjCatalogSearchProgress,
  type AiDjCatalogSearchResult,
} from '../services/ai-dj/catalogSearch';
import {mixOrder,mixQuery,savedMixPool} from '../services/home/instantMix';
import {deviceArtwork, devicePlaybackOnly, privateDeviceTrack} from '../services/audio/devicePlayback';
import { resolvePlayableStream } from '../services/providers/streamResolver';
import { createStreamCandidateQueue } from '../services/providers/streamResolver';
import { AudioOutput, sourceFacts } from '../services/audio/audioOutput';
import { DEFAULT_AUDIO_LAB, StorageService } from '../services/storage/storageService';
import { mergeEarly, mergeEarlyMap, sanitizeStrings } from '../services/storage/sanitize';
import { BUILD_INFO } from '../constants/buildInfo';
import NetInfo from '@react-native-community/netinfo';
import { OfflineQueue, OFFLINE_INTENT_KEY, ownsCopy, inFlight, complete, type Work } from '../services/download/offlinePlan';
import { DownloadJobs } from '../services/download/downloadJobs';
import { PlaybackClock } from '../services/audio/playbackClock';
import { SleepClock } from '../services/audio/sleepClock';
import { isLyricsEditorActive } from '../services/lyrics/editingSession';
import { showPlaybackSkipNotification } from '../services/notify/trackBanner';
import { Instruments } from '../services/audio/sf/instruments';
import { formatBytes } from '../services/storage/storageUsage';
import { formatSleepLength } from '../services/audio/sleepClock';
import { peekMusicVideo, mvChoiceOf, videoHitToTrack, MvPicks, warmVideoCache } from '../services/video/videoService';
import { searchYouTubeVideos } from '../services/providers/innertubeProvider';
import {
  AlbumSummary,
  ArtistSummary,
  AudioLabSettings,
  DiagnosticStep,
  DownloadedTrackMeta,
  ListeningEvent,
  LyricsData,
  ModuleServerConfig,
  MusicSourceId,
  Playlist,
  ResolvedStream,
  Track,
} from '../types/music';
import { isLocalTrack, LocalLibrary, taggedAlbumOf } from '../services/local/localLibrary';
import { perfCount } from '../services/perfProbe';
import { runLyricClock } from '../services/lyrics/lyricClock';
import { ToastStore } from '../services/ui/toastStore';
import { TagStore } from '../services/library/tags';
import { MvCache } from '../services/video/mvCache';
import { mvSavedToast } from '../services/video/mvSavedToast';
import { VideoLive, VideoStore } from '../services/video/videoStore';

export type CollectionTarget =
  | { kind: 'album'; id: string; summary?: AlbumSummary }
  | { kind: 'artist'; id: string; name: string; summary?: ArtistSummary }
  | { kind: 'playlist'; playlistId: string; playlistCreatedAt?: number }
  | { kind: 'liked' }
  | { kind: 'offline'; artistKey?: string; albumId?: string; name?: string }
  | { kind: 'tag'; tagId: string };

export type ChartsTarget =
  | { view: 'hub'; at: number }
  | { view: 'chart'; genre: number | null; country?: string; at: number };

/** what a download brings along besides the audio */
export interface DownloadExtras {
  lyrics?: boolean;
  /** the music video, saved for offline viewing */
  mv?: boolean;
}

export type LinkResult =
  | { kind: 'played'; title: string }
  | { kind: 'playlist'; playlist: Playlist }
  | { kind: 'none'; message: string };

/** Features merged from Spotube, OpenSpot Music, Musike and Cog (see NOTICE) */
/** search source chips: a catalogue, or YouTube music videos */
export type SearchFilter = 'all' | MusicSourceId | 'video';

interface HolySicExtras {
  isOnline: boolean;
  networkReady: boolean;
  /** saved settings are loaded — until then the UI waits (no first-run screen / theme flash) */
  prefsReady: boolean;
  importSheet: { mode: 'link' | 'list'; text: string } | null;
  openImport: (mode: 'link' | 'list', text?: string) => void;
  closeImport: () => void;
  /** the charts page: the hub (no genre given) or one chart (genre, optionally another country) */
  chartsSheet: ChartsTarget | null;
  openCharts: (genre?: number | null, country?: string) => void;
  /** Live radio browser (Radio Browser directory) */
  radioOpen: boolean;
  openRadio: () => void;
  closeRadio: () => void;
  /** Saved radio stations */
  isFavoriteStation: (id: string) => boolean;
  toggleFavoriteStation: (station: Track) => void;
  closeCharts: () => void;
  /** Charts by country & genre (OpenSpot trending + Musike genre browse) */
  fetchChart: (country: string, genreId: number | null) => Promise<Track[]>;
  /** save a chart as a playlist that keeps following it (one per chart: an existing one is returned) */
  followChart: (name: string, tracks: Track[], cc: string, genre: number | null) => Playlist;
  /** keep the songs, stop replacing them */
  unfollowChart: (playlistId: string) => void;
  /** a chart was just loaded: playlists following it take the new songs */
  syncFollowedChart: (cc: string, genre: number | null, tracks: Track[]) => void;
  /** Paste a link: YouTube video plays; YouTube / Spotify playlist or album becomes a playlist */
  openMusicLink: (
    text: string,
    onProgress?: (done: number, total: number) => void, signal?:AbortSignal
  ) => Promise<LinkResult>;
  /** "Search a list" (Musike): best match per line, returns tracks for review */
  matchSongList: (
    raw: string | TextItem[],
    onProgress?: (done: number, total: number) => void
  ) => Promise<Track[]>;
  savePlaylistFromTracks: (
    name: string,
    tracks: Track[],
    description?: string,
    coverUrl?: string
  ) => Playlist;
  inspectDjPlaylist: (r:ChatPlaylistReceipt,open:boolean,current:()=>boolean) => Promise<'verified'|'missing'|'unavailable'>;
  saveAiDjPlaylistChecked: (name: string, tracks: Track[], description: string) => Promise<boolean>;
  searchSuggestions: (q: string, filter?: Selection<SearchFilter>, signal?: AbortSignal) => Promise<string[]>;
  // multi-select bulk actions (Musike)
  addTracksToPlaylist: (playlistId: string, tracks: Track[]) => void;
  likeTracks: (tracks: Track[]) => void;
  queueTracks: (tracks: Track[], playNext?: boolean, playlistId?:string) => void;
  appendReviewedQueue: (id:string, snapshot:QueueAppendSnapshot, tracks:Track[], guard?:()=>boolean) => Promise<QueueAppendStatus>;
  readQueueAppendReceipt: (id:string,count:number) => Promise<QueueAppendStatus>;
  readListeningDayReplay:(day:string,authorized?:()=>boolean|Promise<boolean>)=>Promise<LocalDayReplay>;
  appendDayReplaySelection:(preview:LocalDayReplay,keys:readonly string[],authorized?:()=>boolean|Promise<boolean>)=>Promise<boolean>;
  removeTracksFromPlaylist: (playlistId: string, trackIds: string[]) => void;
  /** rename / describe / re-cover a playlist (coverUrl null = back to the first song's cover) */
  updatePlaylist: (id:string,patch:PlaylistPatch,base?:Playlist)=>Promise<boolean>;
  /** pin / unpin a playlist at the top of Library */
  togglePinPlaylist: (id: string, expected?: Playlist) => Promise<boolean>;
  /** move one song inside a playlist */
  movePlaylistTrack: (id: string, from: number, to: number) => void;
  /** put downloads in one of your Downloads folders (null = take them out) */
  setDownloadsFolder: (trackIds: string[], folder: string | null, expected?: readonly DownloadedTrackMeta[], insideFolder?:string) => Promise<boolean>;
  /** music video found for the playing song: take the audio from that video (picture in sync) */
  /** the song's sound from this video (null: back to the song's own sound) */
  switchToVideoAudio: (mvId: string | null) => void;
  /** delete several downloads at once */
  removeDownloads: (trackIds: string[], expected?: readonly DownloadedTrackMeta[], insideFolder?:string) => Promise<boolean>;
  /** turn downloads into Local Files in a folder (likes, playlists and history follow) */
  moveDownloadsToLocal: (trackIds: string[], dir: string, expected?: readonly DownloadedTrackMeta[], insideFolder?:string) => Promise<number>;
  // blacklist (Spotube)
  isBlocked: (track: Track) => boolean;
  blockTrack: (track: Track) => void;
  blockArtist: (name: string) => void;
  unblockTrack: (id: string) => void;
  unblockArtist: (name: string) => void;
  // backup (Musike)
  exportLibrary: () => Promise<void>;
  pickLibraryBackup: () => Promise<{ backup: LibraryBackup; preview: BackupPreview } | null>;
  /** automatic daily backups (newest first) */
  autoBackups: () => AutoBackupInfo[];
  /** open one automatic backup in the same preview as a picked file */
  pickAutoBackup: (
    uri: string
  ) => Promise<{ backup: LibraryBackup; preview: BackupPreview } | null>;
  /** write today's automatic backup now */
  backupNow: () => Promise<boolean>;
  /** build, update and repair facts for Settings › Backup */
  dataReport: () => Promise<DataReport>;
  applyLibraryBackup: (
    backup: LibraryBackup,
    mode: 'merge' | 'replace',
    includeSettings: boolean
  ) => Promise<boolean>;
  // Files app (Cog)
  importLocalFiles: () => Promise<number>;
  // scrobbling (Cog / Spotube)
  scrobble: ScrobbleSettings;
  connectLastfm: (
    apiKey: string,
    secret: string,
    user: string,
    password: string
  ) => Promise<string>;
  connectListenBrainz: (token: string) => Promise<string>;
  disconnectScrobbler: (service: 'lastfm' | 'listenbrainz') => Promise<void>;
  setScrobbleEnabled: (enabled: boolean) => void;
  // playback extras
  seekBy: (deltaSec: number) => void;
  loudnessLabel: string | null;
}

/** What actually happened when a track was asked to play. */
export type PlayTrackOutcome = 'started' | 'failed' | 'superseded' | 'blocked';

type AppearanceBase=(StylePatch&{signatureStyles:string})|{homeLayout:HomeLayout};
type CheckedSettings = Partial<Pick<HolySicPreferences,
  | 'onboarded' | 'setupProgress' | 'language' | 'normalizeVolume' | 'videoWifiOnly'
  | 'autoPlaySimilar' | 'autoBackup' | 'rememberSources' | 'allowPreviewFallback'
  | 'lyricsKeepOffline' | 'startTab' | 'themeMode' | 'motionFx'
  | 'playerLooks' | 'playerStyle' | 'playerPresets' | 'profileName' | 'homeLayout'
  | 'signatureVisual' | 'signatureStyles' | 'haptics'
  | 'musicColorMode' | 'musicBase' | 'musicInfluence' | PackKeys
>>;

type QueueRowOwner = {queue: readonly Track[]; queueIndex: number; turn: number};

interface HolySicContextValue extends HolySicExtras {
  // Navigation & UI overlays
  activeTab: MainTab;
  setActiveTab: (tab: MainTab) => void;
  collectionTarget: CollectionTarget | null;
  collectionDepth: number;
  backCollection: (from: CollectionTarget) => void;
  openCollection: (target: CollectionTarget | null) => void;
  isPlayerOpen: boolean;
  setIsPlayerOpen: (open: boolean) => void;
  isAudioLabOpen: boolean;
  setIsAudioLabOpen: (open: boolean) => void;
  recapYear?: number;
  isRecapOpen: boolean;
  setIsRecapOpen: (open: boolean, year?: number) => void;
  actionTrack: Track | null;
  setActionTrack: (track: Track | null) => void;
  showToast: (msg: string) => void;

  // Preferences & Theme
  /** the settings in effect: the saved ones, with the automatic performance saver laid over
   *  them while it is active (Settings › Performance) — what every effect should read */
  prefs: HolySicPreferences;
  /** the saved settings exactly as the user set them (Settings screens show these) */
  rawPrefs: HolySicPreferences;
  /** the automatic performance saver: active, why, and what it turns down */
  perfSaver: SaverState;
  saveAppearance: (patch: CheckedSettings, look?: LookSave, expect?: AppearanceBase) => Promise<boolean>;
  updatePrefs: (patch: Partial<HolySicPreferences>) => void;
  changeVideoTiming:(trackId:string|null,edit:VideoTimingEdit,guard?:()=>boolean)=>void;
  palette: ArtworkPalette;
  /** the palette tuned for dark surfaces (full player, lyrics, Recap) whatever the UI scheme */
  darkPalette: ArtworkPalette;
  /** Real colours sampled from the current cover (null until read / unreadable) */
  artColors: ArtColors | null;
  playerRoomArtwork: ArtColors | null;
  /** Ambient light state: strength 0..1 (0 = off), breathing on/off, spill behind mini player */
  ambient: {
    level: number;
    breathing: boolean;
    spill: boolean;
    /** iOS Low Power Mode — the light is dimmed and steady to save GPU */
    lowPower: boolean;
    /** Accessibility › Reduce Motion — no zoom / scale, opacity-only breathing */
    reduceMotion: boolean;
  };

  // Discovery Feeds & Search
  quickPicks: Track[];
  vnTrending: Track[];
  globalTrending: Track[];
  featuredAlbums: AlbumSummary[];
  isLoadingHome: boolean;
  refreshHomeFeeds: () => Promise<void>;
  searchTracks: (
    query: string,
    sourceFilter?: Selection<SearchFilter>, signal?: AbortSignal, browseEditions?:boolean, retryLanes?:readonly string[]
  ) => Promise<SearchReport>;
  /** AI DJ catalogue stage; source requests are narrowed against current app/platform capabilities. */
  searchAiDjCatalog: (
    queries: readonly string[],
    requestedSources?: readonly AiDjCatalogSource[],
    signal?: AbortSignal,
    timeoutMs?: number,
    onProgress?: (event: AiDjCatalogSearchProgress) => void,
    exactEditions?: boolean,
    recovery?: CatalogueReadRecovery
  ) => Promise<AiDjCatalogSearchResult>;
  searchHistory: string[];
  addSearchHistory: (q: string) => void;
  clearSearchHistory: () => void;
  removeSearchHistory: (q: string) => void;

  // Playback & Queue
  currentTrack: Track | null;
  resolvedStream: ResolvedStream | null;
  isPlaying: boolean;
  isBuffering: boolean;
  durationSec: number;
  volume: number;
  queue: Track[];
  queueIndex: number;
  listeningOrder: readonly number[];
  shuffle: boolean;
  repeatMode: RepeatMode;
  /**
   * Start a track. Never throws: the outcome is returned so a caller can tell the person the truth.
   * `failed` means no source would play; `superseded` means a newer play replaced this one; `blocked`
   * means it was not attempted (offline-only track, nothing playable in the list).
   */
  playTrack: (track: Track, newQueue?: Track[], startAtSec?: number, signal?:AbortSignal,playlistId?:string, intent?:'collection'|'quick') => Promise<PlayTrackOutcome>;
  togglePlay: () => void;
  playNext: () => void;
  playPrevious: (mode?: 'skip') => void;
  seekTo: (sec: number) => void;
  setVolume: (vol: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  addToQueue: (track: Track, playNext?: boolean) => void;
  stageQueueDraft:(tracks:readonly Track[],playlist?:string)=>void;
  queueDraftStatus:(track:Track)=>DraftStatus;
  applyQueueDraft:(expected:DraftAnchor,rows:readonly DraftRow[],place:DraftPlace)=>Promise<'applied'|'changed'|'unavailable'|'busy'>;
  startQueueDraft:(expected:DraftAnchor,rows:readonly DraftRow[],signal:AbortSignal)=>Promise<boolean>;
  canUndoQueueDraft:(rows:readonly Track[])=>boolean;
  undoQueueDraft:(rows:readonly Track[])=>Promise<boolean>;
  removeFromQueue: (index: number, owner:QueueRowOwner) => QueueRowChange<Track> | undefined;
  /** Reorder the queue (Spotube / Musike); the playing song keeps playing */
  moveInQueue: (from: number, to: number, owner:QueueRowOwner) => QueueRowChange<Track> | undefined;
  /** Remove every song after the current one */
  applyHomeChange: (change: HomeChange) => boolean;
  queuePlaybackToken: () => number;
  jukeboxLiveState?:LiveJukeboxState;
  skipJukeboxPair:()=>void;
  playerControlState: (continuing?:'passage') => {stamp:string;timer:'off'|'minutes'|'end'}|undefined;
  /** Synchronous guard for a local suggestion, including seeks between two clock ticks. */
  listeningQueueStamp: (mode?:'audition') => number;
  captureSession: (queue: Track[], index:number, token:number)=>Capture|null;
  openSavedSession: (s:Saved,expected:Track[],index:number,token:number,target:number,atStart:boolean,controls:TransferControls)=>Promise<Outcome>;

  offlineQueueRecovery: OfflineQueueRecovery<Track>|undefined;
  restoreOfflineQueue: (expected:OfflineQueueRecovery<Track>,index:number,token:number)=>boolean;
  continueOfflineQueue: (expected:readonly Track[],index:number,token:number)=>boolean;
  promoteQueueSelection: (expected: Track[], index:number, token:number, positions:readonly number[],
    ranked?:boolean) => {queue: Track[]; restore: () => boolean} | undefined;
  onlyScheduledPlayback:boolean;
  journey?:DjJourney;
  journeyEnd?:DjJourneyEnd;
  applyJourney:(input:JourneyChange)=>Promise<JourneyResult>;
  stopJourney:(expected:DjJourney)=>Promise<boolean>;
  canJourneyTrack:(track:Track,source?:DjJourney['source'])=>boolean;
  dismissJourneyEnd:(id:string)=>void;
  canAdaptJourney:(current:DjJourney)=>boolean;
  applyDjOrder:(plan:NextPlan,undo:boolean,guard:()=>boolean)=>Promise<QueueAppendStatus>;
  clearUpcoming: (expected: readonly Track[], index: number) => void;
  jumpToQueueIndex: (index: number) => void;
  shareTrack: (track: Track) => Promise<void>;
  exportDownload: (trackId: string) => Promise<void>;
  startInstantMix: (seedQuery?: string) => Promise<void>;

  // Lyrics
  lyrics: LyricsData | null;
  isLoadingLyrics: boolean;
  /** Search the lyrics providers again for the current song (after a miss / offline) */
  reloadLyrics: () => void;
  /** Lyrics delay for the current song, seconds */
  lyricsOffsetSec: number;
  nudgeLyricsOffset: (deltaMs: number | 'reset', feedback?:boolean) => void;
  /** set this song's lyrics delay to exactly `ms` (any size, ±1 hour at most) */
  setLyricsOffset: (ms: number) => void;

  // Sleep Timer
  /** a minutes countdown is running (the seconds left: useSleepRemaining()) */
  sleepActive: boolean;
  sleepEndOfTrack: boolean;
  setSleepTimer: (minutes: number | 'end_of_track' | 'extend10' | null) => void;

  // Library, Likes, Playlists, Offline & History
  likedTracks: Track[];
  isLiked: (trackId: string, recording?:Track) => boolean;
  toggleLike: (track: Track) => void;
  playlists: Playlist[];
  syncPlaylists: () => Promise<Playlist[] | undefined>;
  createPlaylist: (name: string, description?: string, creator?: string,
    target?: ReturnType<typeof newPlaylistTarget>) => Promise<Playlist | null>;
  deletePlaylist: (id: string, expected?: Playlist) => Promise<boolean>;
  addTrackToPlaylist: (target: PlaylistAddTarget, selection: Track | readonly Track[],
    metadata?: Pick<Playlist, 'description' | 'coverUrl'>) => Promise<PlaylistAddResult>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  importPlaylistText: (name: string, rawText: string) => Promise<Playlist | null>;
  downloads: Record<string, DownloadedTrackMeta>;
  downloadingIds: Record<string, boolean>;
  /** download for offline; `extras` = what comes along (default: the Downloads settings) */
  downloadTrack: (track: Track, extras?: DownloadExtras) => Promise<void>;
  repairDownloadArtwork: (trackId: string, allowNetwork?:boolean) => Promise<boolean>;
  removeDownload: (trackId: string) => Promise<void>;
  history: ListeningEvent[];

  // Audio Lab & Source Modules
  audioLab: AudioLabSettings;
  updateAudioLab: (patch: Partial<AudioLabSettings>) => void;
  applyEqPreset: (presetId: string) => void;
  monochromeServers: ModuleServerConfig[];
  addMonochromeServer: (url: string, kind: 'streamer' | 'relay') => Promise<boolean>;
  removeMonochromeServer: (url: string) => void;
  verifyAllServers: () => Promise<void>;

  // Haptics helper & detail fetchers
  haptic: (kind?: 'light' | 'medium' | 'selection') => void;
  loadAlbumFull: (id: string) => Promise<AlbumSummary | null>;
  loadArtistFull: (idOrName: string) => Promise<ArtistSummary | null>;
}

export interface DataReport {
  version: string;
  build: string;
  commit: string;
  schema: number;
  launches: number;
  firstSeenAt?: number;
  updatedAt?: number;
  prevVersion?: string;
  downgraded: boolean;
  log: string[];
  repairs: string[];
}

const HolySicContext = createContext<HolySicContextValue | null>(null);

/** Settings › Haptics: off · subtle (selection ticks only) · full */
let hapticsMode: 'off' | 'subtle' | 'full' = 'full';
export function triggerHaptic(kind: 'light' | 'medium' | 'selection' = 'light'): void {
  if (Platform.OS === 'web' || hapticsMode === 'off') return;
  try {
    if (kind === 'selection' || hapticsMode === 'subtle') {
      Haptics.selectionAsync();
    } else if (kind === 'medium') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  } catch {
    // ignore
  }
}

/** Next song simply continues the same album (crossfade would break a gapless transition) */
export function continuesAlbum(cur: Track, next: Track | undefined): boolean {
  if (!next) return false;
  const a = taggedAlbumOf(cur);
  if (!a || a !== taggedAlbumOf(next)) return false;
  return next.artist === cur.artist || next.source === cur.source;
}

/**
 * Web preview: is this local blob a MIDI file? The bytes decide (a "#" or "?" in a file name
 * used to cut the ".mid" off the id, so the song went to the browser as-is and failed).
 */
async function webBlobIsMidi(url: string, id: string): Promise<boolean> {
  if (MIDI_EXT.test(id)) return true;
  try {
    const head = new Uint8Array(await (await (await fetch(url)).blob()).slice(0, 16).arrayBuffer());
    return MidiRender.isMidiHead(head);
  } catch {
    return false;
  }
}

/** MIDI play: tell the user when the song's instruments are being downloaded (first play only) */
function midiPlayOptions(vi: boolean, isCurrent: () => boolean, deviceOnly:boolean): MidiRenderOptions {
  return {deviceOnly,
    onDownload: (bytes) => {
      if (bytes > 0 && isCurrent())
        ToastStore.show(
          vi
            ? `Đang tải nhạc cụ cho bài này · ${formatBytes(bytes, vi)} (chỉ lần đầu)`
            : `Downloading this song's instruments · ${formatBytes(bytes, vi)} (first time only)`
        );
    },
  };
}

/** the song plays on the synth because its instruments aren't on the device */
function midiMissingNotice(midi: MidiRenderInfo, vi: boolean) {
  if (!midi.missing) return;
  ToastStore.show(
    Instruments.autoDownload
      ? vi
        ? 'Chưa tải được nhạc cụ (mất mạng?) — tạm phát bằng âm Nhẹ'
        : "Couldn't download the instruments (offline?) — playing the Light sound"
      : vi
        ? 'Bài này cần nhạc cụ chưa tải — tạm phát bằng âm Nhẹ (Cài đặt › Phát nhạc › MIDI)'
        : 'This song needs instruments not downloaded yet — Light sound for now (Settings › Playback › MIDI)'
  );
}

const repairKey=(row:DownloadedTrackMeta)=>JSON.stringify([row.track.id,row.downloadedAt,row.audioCopy??null]);

export const HolySicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  perfCount('render:Provider');
  const [activeTab, setActiveTab] = useState<MainTab>('home');
  // A collection can open a tag, another playlist, an artist or an album.
  // Only navigation targets are stacked. Never keep hidden modal trees alive.
  // A new visit gets its own identity, even when re-opening the same playlist.
  const [collectionPath, setCollectionPath] = useState<CollectionTarget[]>([]);
  const collectionDepth = collectionPath.length;
  const collectionTarget = collectionPath[collectionDepth - 1] ?? null;
  const setCollectionTarget = useCallback((target: CollectionTarget | null) => {
    const visit = target?.kind === 'playlist'
      ? { ...target, playlistCreatedAt: livePlaylists.current.find(p => p.id === target.playlistId)?.createdAt }
      : target && { ...target };
    setCollectionPath(path => {
      if(!visit)return [];
      if(visit.kind==='offline'&&visit.artistKey){
        // A track menu inside a saved album can point back to its own
        // artist. Resume the original view rather than stacking copies.
        const ancestor=path.findIndex(p=>p.kind==='offline'&&p.artistKey===visit.artistKey&&p.albumId===visit.albumId);
        if(ancestor>=0)return ancestor===path.length-1?path:path.slice(0,ancestor+1);
      }
      return [...path,visit];
    });
  }, []);
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const [isAudioLabOpen, setIsAudioLabOpen] = useState(false);
  const [isRecapOpen, setRecapVisible] = useState(false);
  const [recapYear, setRecapYear] = useState<number>();
  const setIsRecapOpen = useCallback((open: boolean, year?: number) => {
    if (open) setRecapYear(year);
    setRecapVisible(open);
  }, []);
  const [actionTrack, setActionTrack] = useState<Track | null>(null);

  const [prefs, setPrefs] = useState<HolySicPreferences>(DEFAULT_PREFERENCES);
  const [quickPicks, setQuickPicks] = useState<Track[]>([]);
  const [vnTrending, setVnTrending] = useState<Track[]>([]);
  const [globalTrending, setGlobalTrending] = useState<Track[]>([]);
  const [featuredAlbums, setFeaturedAlbums] = useState<AlbumSummary[]>([]);
  const [isLoadingHome, setIsLoadingHome] = useState(true);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);

  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [resolvedStream, setResolvedStream] = useState<ResolvedStream | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  // the position lives in PlaybackClock (not React state): see services/audio/playbackClock.ts
  const setPositionSec = PlaybackClock.set;
  const [durationSec, setDurationSec] = useState(0);
  const durationMeasured=useRef(durationSec);durationMeasured.current=durationSec;
  const [volume, setVolumeState] = useState(0.9);
  const [queueFrame,setQueueState]=useState<JourneyFrame>({queue:[],queueIndex:0});
  const {queue,queueIndex,journey,journeyEnd}=queueFrame;
  // Include a paused Miu set and the gaps between decoder handoffs. A peer
  // scheduler must defer to the listener's active queue for the entire set.
  const outputInUse=isPlaying||isBuffering||!!journey;
  useEffect(()=>{if(Platform.OS==='web'&&outputInUse)return holdPlaybackOutput()},[outputInUse]);
  const frameRef=useRef(queueFrame);frameRef.current=queueFrame;
  const setQueue=useCallback((update:React.SetStateAction<Track[]>)=>{
    setQueueState(previous=>{
      const next=typeof update==='function'?update(previous.queue):update;
      return manualQueueChange(previous,next);
    });
  },[]);
  const setQueueIndex=useCallback((update:React.SetStateAction<number>)=>{
    setQueueState(previous=>{
      const next=typeof update==='function'?update(previous.queueIndex):update;
      return next===previous.queueIndex?previous:previous.journey?
        {queue:previous.queue,queueIndex:next,journeyEnd:endJourney(previous.journey,'changed')}:
        {...previous,queueIndex:next};
    });
  },[]);
  const [offlineQueueRecovery,setOfflineQueueRecovery]=useState<OfflineQueueRecovery<Track>>();
  const claimedOfflineRecovery=useRef(new WeakSet<OfflineQueueRecovery<Track>>());
  useEffect(()=>{
    setOfflineQueueRecovery(old=>old && (old.queue!==queue || queueIndex<old.arrivedAt) ? undefined : old);
  },[queue,queueIndex]);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('OFF');

  const lyricOwner=lyricRecordingKey(currentTrack);
  const [lyricsReceipt,setLyricsReceipt]=useState<{owner:string;data:LyricsData}|null>(null);
  const lyrics=lyricsReceipt?.owner===lyricOwner?lyricsReceipt.data:null;
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);
  const [lyricsAttempt, setLyricsAttempt] = useState(0);
  const reloadLyrics = useCallback(() => setLyricsAttempt((n) => n + 1), []);

  const [sleepActive, setSleepActive] = useState(false);
  const sleepRevision=useRef(0);
  const sleepStops=useRef(0);
  const sleepEndAtRef = useRef<number | null>(null);
  const [sleepEndOfTrack, setSleepEndOfTrack] = useState(false);

  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [playlists, renderPlaylists] = useState<Playlist[]>([]);
  // All playlist edits share one current snapshot. Two edits in the same event loop
  // must compose before disk writes, not depend on a later (possibly replayed) render.
  const livePlaylists = useRef<Playlist[]>([]);
  const setPlaylists = useCallback((change: Playlist[] | ((prev: Playlist[]) => Playlist[])) => {
    const next = typeof change === 'function' ? change(livePlaylists.current) : change;
    livePlaylists.current = next; renderPlaylists(next);
  }, []);
  const libraryOpen=useRef(false),playlistGeneration=useRef(0),pendingPlaylistEdits=useRef(0);
  const syncPlaylists=useCallback(async()=>{
    if(!libraryOpen.current||pendingPlaylistEdits.current)return;
    const version=++playlistGeneration.current;
    try{const current=await StorageService.loadPlaylists(true);
      if(version===playlistGeneration.current&&libraryOpen.current&&!pendingPlaylistEdits.current){setPlaylists(current);return current;}
    }catch{/* a temporarily unreadable library is not an empty library */}
  },[setPlaylists]);
  useEffect(()=>onPlaylistOwnerChange(()=>void syncPlaylists()),[syncPlaylists]);
  const commitPlaylistChange=useCallback(async(before:Playlist[],after:Playlist[])=>{
    // Edits made during boot are merged/persisted below when the durable gate opens.
    if(!libraryOpen.current)return false;
    ++playlistGeneration.current;++pendingPlaylistEdits.current;
    let ok=false;try{ok=await StorageService.savePlaylistsChecked(before,after);}
    finally{
      --pendingPlaylistEdits.current;
      if(!ok)ToastStore.show(prefsRef.current.language==='vi'?'Không lưu được thay đổi playlist. Đã đọc lại Thư viện.':'Playlist change could not be saved. Library reloaded.');
      if(!pendingPlaylistEdits.current)void syncPlaylists();
    }
    return ok;
  },[syncPlaylists]);
  const [downloads, setDownloads] = useState<Record<string, DownloadedTrackMeta>>({});
  const [downloadingIds, setDownloadingIds] = useState<Record<string, boolean>>({});
  // State updates can batch (especially when a playlist contains duplicate IDs). Keep an
  // immediate gate so two callers cannot start writing the same offline file concurrently.
  const activeDownloadIds = useRef(new Set<string>());
  useEffect(()=>{
    if(Platform.OS!=='ios')return;
    if(prefs.mvOptimize==='off'){MvCache.configureReview('off',()=>false);return;}
    const safe=()=>!isPlaying&&!isBuffering&&!activeDownloadIds.current.size&&!VideoLive.get()&&AppState.currentState==='active';
    const update=()=>MvCache.configureReview(prefs.mvOptimize,safe);
    update();
    const s=AppState.addEventListener('change',update), v=VideoLive.subscribe(update);
    void MvCache.ready();
    return ()=>{s.remove();v();};
  },[prefs.mvOptimize,isPlaying,isBuffering,downloadingIds]);
  // The pill reads ToastStore directly — a toast no longer re-renders the app.
  const showToast = useCallback((msg: string) => ToastStore.show(msg), []);
  // The revision belongs to these rows, not to the time a delayed save executes.
  const [listening, setListening] = useState<ListeningSnapshot>({events:[],epoch:''});
  const {events:history}=listening;
  const setHistory=useCallback((update:(events:ListeningEvent[])=>ListeningEvent[])=>{
    setListening(previous=>{
      const events=update(previous.events);
      if(events===previous.events)return previous;
      if(libraryOpen.current)void StorageService.saveHistory(events,previous.epoch).then(saved=>{
        if(saved===false)showToast(prefsRef.current.language==='vi'?
          'Không lưu được lịch sử nghe trên máy. Hãy thử lại.':'Could not save listening history on this device. Try again.');
      });
      return {...previous,events};
    });
  },[showToast]);
  useEffect(()=>watchErasure(()=>{
    // Invalidate observations synchronously, before reloading the new generation.
    wiredResume.prune(false,[]);
    clearFoldDays();
    void StorageService.loadHistory().then(fresh=>{
      setListening(existing=>existing.epoch===fresh.epoch?existing:fresh);
    });
  }),[]);
  const replayLiveHistory=useRef(history);replayLiveHistory.current=history;
  const replayOwners=useRef(new WeakMap<LocalDayReplay,readonly ListeningEvent[]>());
  const replayClaimed=useRef(new WeakSet<LocalDayReplay>());
  const [audioLab, setAudioLab] = useState<AudioLabSettings>(DEFAULT_AUDIO_LAB);
  const [monochromeServers, setMonochromeServers] = useState<ModuleServerConfig[]>([
    DEFAULT_MONOCHROME_SERVER,
  ]);

  const queueRef = useRef(queue);
  const stopAfterQueue=useRef(false);
  const queueIndexRef = useRef(queueIndex);
  const repeatRef = useRef(repeatMode);
  const roundRef=useRef<ShuffleRound|undefined>(undefined);
  const shuffleRef = useRef(shuffle);
  const sleepEndTrackRef = useRef(sleepEndOfTrack);
  const prefsRef = useRef(prefs);
  const serversRef = useRef(monochromeServers);
  const downloadsRef = useRef(downloads);
  const publishDownloads=useCallback((next:DownloadIndex)=>{
    downloadsRef.current=next;
    setDownloads(next);
  },[]);
  // A damaged bitmap (or one removed while the app was open) can still have
  // a valid file header. Remove only its live handle so repair is available;
  // a late image error can never clobber the replacement generation.
  const missingArtwork=useCallback((uri:string)=>{
    const map=downloadsRef.current;
    const stale=Object.values(map).filter(m=>m.artworkLocalUri===uri);
    if(!stale.length)return;
    const next={...map};
    for(const m of stale){
      next[m.track.id]={...m,artworkLocalUri:undefined,artworkBytes:undefined};
      releaseObjectUrls(m,true);
    }
    publishDownloads(next);
  },[publishDownloads]);
  const mutateDownloads=useCallback((changes:DownloadChange[])=>
    changeDownloads(changes,()=>downloadsRef.current,publishDownloads),[publishDownloads]);
  useEffect(()=>{
    if(Platform.OS!=='web')return;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const update=(e:StorageEvent)=>{
      if(e.key!==null&&e.key!==DOWNLOAD_KEY)return;
      clearTimeout(timer);
      timer=setTimeout(()=>{
        if(!libraryOpen.current)return;
        void reloadDownloads(()=>downloadsRef.current,next=>{
          for(const [id,previous] of Object.entries(downloadsRef.current)){
            const row=next[id];
            if(!row||row.localUri!==previous.localUri)releaseObjectUrls(previous);
            else if(row.artworkLocalUri!==previous.artworkLocalUri)releaseObjectUrls(previous,true);
          }
          publishDownloads(next);
        }).catch(()=>{});
      },50);
    };
    window.addEventListener('storage',update);
    return ()=>{clearTimeout(timer);window.removeEventListener('storage',update)};
  },[publishDownloads]);
  const volumeRef = useRef(volume);
  const resumeAtRef = useRef(0);
  const [transfer]=useState(createSessionTransfer);
  const transportEpoch=useRef(0);
  const publishedSession=useRef<{from:Track[];to:Track[];token:number;epoch:number;engine:string}|undefined>(undefined);
  const replacementIntent=useRef(0);
  const sessionBusy=useRef(isBuffering);
  sessionBusy.current=isBuffering;

  const hydratedRef = useRef(false);
  const [prefsReady, setPrefsReady] = useState(false);
  const prefsHydratedRef = useRef(false);
  /** the saved settings have been read (or failed to): updatePrefs may save */
  const prefsLoadedRef = useRef(false);
  const pendingPrefsRef = useRef<Partial<HolySicPreferences> | null>(null);
  const adoptLoadedPrefs = useCallback((loaded: HolySicPreferences) => {
    const pending = pendingPrefsRef.current;
    pendingPrefsRef.current = null;
    prefsLoadedRef.current = true;
    if (!pending) return loaded;
    const merged = { ...loaded, ...pending };
    StorageService.savePreferences(merged).catch(() => undefined);
    return merged;
  }, []);
  const [scrobbleState, setScrobbleState] = useState<ScrobbleSettings>(Scrobbler.get());
  /** Listening tracker for scrobbles: wall-clock listened seconds of the current play */
  const playLogRef = useRef<{
    track: Track;
    startedAt: number;
    listened: number;
    lastPos: number;
    scrobbled: boolean;
    /** History event this play writes its REAL listened time into (Recap minutes) */
    eventId?: string;
    flushed?: number;
  } | null>(null);
  // Local Files moved/renamed in the app → keep likes, playlists, history and queue pointing at them
  const applyTrackRemap = useCallback((map: Record<string, Track>) => {
    if (!Object.keys(map).length) return;
    void applyLocalMoves(map).catch(()=>ToastStore.show(prefsRef.current.language==='vi'?
      'Chưa cập nhật được phiên đã cất. Hãy dùng Tìm lại tệp.':'Saved sessions could not be updated. Use Locate file.'));
    setCurrentTrack(t=>t&&map[t.id]?withOrigin(map[t.id],t):t);
    setPrefs(prev => {
      const songLyricTypes = remapLyricTypes(prev.songLyricTypes, map);
      const playerLooks=moveLooks(prev.playerLooks||{},map);
      const next = {...prev, songLyricTypes,playerLooks,lyricsOffsets:remapLyricOffsets(prev.lyricsOffsets??{},map)};
      if (prefsLoadedRef.current) StorageService.savePreferences(next);
      return next;
    });
    // tags follow the song to its new id (and pick up an edited title / cover)
    TagStore.remap(map);
    const fix = (t: Track) => map[t.id] || t;
    setLikedTracks((prev) => {
      if (!prev.some((t) => map[t.id])) return prev;
      const next = prev.map(fix);
      StorageService.saveLikedTracks(next);
      return next;
    });
    setPlaylists((prev) => {
      if (!prev.some((pl) => pl.tracks.some((t) => map[t.id]))) return prev;
      const next = prev.map((pl) =>
        pl.tracks.some((t) => map[t.id])
          ? {
              ...pl,
              tracks: pl.tracks.map(fix),
              trackIds: pl.trackIds.map((id) => map[id]?.id || id),
            }
          : pl
      );
      void commitPlaylistChange(prev,next);
      return next;
    });
    setHistory((prev) => {
      if (!prev.some((e) => map[e.track.id])) return prev;
      const next = prev.map((e) => (map[e.track.id] ? { ...e, track: fix(e.track) } : e));
      return next;
    });
    setQueue((prev) => (prev.some((t) => map[t.id]) ? prev.map(t=>map[t.id]?withOrigin(fix(t),t):t) : prev));
  }, []);
  useEffect(() => LocalLibrary.onRemap(applyTrackRemap), [applyTrackRemap]);
  // tagged on-device songs keep their stored copy current after a rescan (new title, cover…)
  useEffect(() => {
    let lastFiles = LocalLibrary.getState().files;
    return LocalLibrary.subscribe(() => {
      const files = LocalLibrary.getState().files;
      if (files === lastFiles) return;
      lastFiles = files;
      if (TagStore.count() && files.length) TagStore.refreshTracks(files.map((f) => f.track));
    });
  }, []);
  useEffect(() => {
    TagStore.ready();
  }, []);

  /** Write the real listened seconds of the current play into its history event */
  const flushListenTime = useCallback(() => {
    const log = playLogRef.current;
    if (!log?.eventId) return;
    const sec = Math.round(log.listened);
    if (sec === log.flushed) return;
    log.flushed = sec;
    const id = log.eventId;
    setHistory((prev) => {
      const i = prev.findIndex((e) => e.id === id);
      if (i < 0 || prev[i].listenedSec === sec) return prev;
      const updated = [...prev];
      updated[i] = { ...updated[i], listenedSec: sec };
      return updated;
    });
  }, []);
  /** Next-track preload (Musike): a resolved stream ready before the current song ends */
  const preloadRef = useRef<{ track: Track; stream: ResolvedStream; at: number } | null>(null);
  const preloadingRef = useRef<string | null>(null);
  const {isOnline,networkReady} = useConnectivity();
  hapticsMode = prefs.haptics || 'full';
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;

  queueRef.current = queue;
  const currentTrackRef = useRef<Track | null>(null);
  const playTokenRef = useRef(0);
  currentTrackRef.current = currentTrack;
  /** SponsorBlock non-music segments for the song playing now (YouTube audio only) */
  const skipSegsRef = useRef<{ trackId: string; segs: [number, number][]; skipped: number }>({
    trackId: '',
    segs: [],
    skipped: -1,
  });
  queueIndexRef.current = queueIndex;
  repeatRef.current = repeatMode;
  shuffleRef.current = shuffle;
  sleepEndTrackRef.current = sleepEndOfTrack;
  prefsRef.current = prefs;
  serversRef.current = monochromeServers;
  volumeRef.current = volume;

  // a hand edit of a playlist that follows a chart: say once that it stopped following
  const chartEditNoticeRef = useRef<(id: string) => void>(() => undefined);

  // Real cover colours (ambient light + accent). Cached per artwork URL.
  const space=useActiveSpace(prefsReady);
  const visual=useMemo(()=>overlay(prefs,space),[prefs,space]);
  const activeMaterial=visual.prefs.signatureVisual||prefs.signatureVisual;
  const material=useMemo(()=>readVisual(activeMaterial),[activeMaterial]);
  // A manual change to the music-colour policy or a Space tone wins only the palette.
  const signature=visual.prefs.signatureVisual && visual.prefs.musicColorMode==='theme' &&
    !visual.prefs.pureBlack ? material : undefined;
  const [sample, setSample] = useState<{key:object|null;colors:ArtColors|null}>();
  // A restored queue or stale playlist may still hold a URL from a previous web session.
  // Project the live owner into the player; never replace its occurrence or restart audio.
  const currentDisplay=useMemo(()=>currentTrack?
    downloadedView(currentTrack,downloads,networkReady&&isOnline):null,[currentTrack,downloads,networkReady,isOnline]);
  const resolveArtwork=useMemo(()=>artworkLookup(downloads,networkReady&&isOnline,normalizeArtworkUrl),
    [downloads,networkReady,isOnline]);
  const sleeveUri=resolveArtwork(normalizeArtworkUrl(currentDisplay?.artworkUrl),currentDisplay?.id,currentDisplay??undefined);
  const appUsesArtwork=!!(signature ? signature.coverPercent : influence(visual.prefs));
  // An explicit Player cover palette doesn't force the app-wide theme to use it.
  const usesArtwork=appUsesArtwork||visual.prefs.playerBackground==='COVER_GRADIENT';
  const colorUrl=usesArtwork&&currentDisplay?(devicePlaybackOnly(currentDisplay,isOnline)?
    deviceArtwork(currentDisplay,sleeveUri):sleeveUri):undefined;
  // Palette extraction can fail on a perfectly valid original (e.g. a
  // cross-origin canvas or an iOS PNG). Trust the actual view's decode
  // instead of substituting the illustration's palette for a visible photo.
  const occurrence=playTokenRef.current;
  const paintScope=useMemo(()=>usesArtwork&&currentDisplay?.id&&sleeveUri?
    {trackId:currentDisplay.id,uri:sleeveUri,occurrence}:undefined,
    [usesArtwork,currentDisplay?.id,sleeveUri,occurrence]);
  const paintOwner=useRef(paintScope);
  paintOwner.current=paintScope;
  const decodeEvidence=useRef<typeof paintScope>(undefined);
  const failureEvidence=useRef<typeof paintScope>(undefined);
  const [failedCover,setFailedCover]=useState<typeof paintScope>();
  const currentPaint=useMemo<CurrentArtworkPaint|undefined>(()=>paintScope?{
    trackId:paintScope.trackId,uri:paintScope.uri,
    report(kind){
      if(paintOwner.current!==paintScope)return;
      if(kind==='decoded'){
        decodeEvidence.current=paintScope;
        if(failureEvidence.current===paintScope){
          failureEvidence.current=undefined;setFailedCover(undefined);
        }
      } else if(decodeEvidence.current!==paintScope&&failureEvidence.current!==paintScope){
        failureEvidence.current=paintScope;setFailedCover(paintScope);
      }
    },
  }:undefined,[paintScope]);
  const paintRef=useRef(currentPaint);
  paintRef.current=currentPaint;
  const findCurrentPaint=useCallback((trackId:string|undefined,uri:string)=>{
    const active=paintRef.current;
    return active && active.trackId===trackId && active.uri===uri ? active.report : undefined;
  },[]);
  // Legacy deliberately retains its previous tint during real image load;
  // Signature retints only from the sample for this exact occurrence.
  const exactRoom=visual.prefs.playerBackground==='COVER_GRADIENT';
  const sampleKey=useMemo(()=>signature||exactRoom?{}:null,[currentTrack,queue[queueIndex],colorUrl,signature,exactRoom]);
  const showingPrint = !sleeveUri || (!!paintScope&&failedCover===paintScope);
  const printKey=usesArtwork&&showingPrint?currentDisplay?.id:undefined;
  const printColors=useMemo<ArtColors|null>(()=>{
    if(!printKey)return null;
    const [sky,dusk,sun,far,near,ink]=printFor(printKey).colors;
    return {primary:dusk,secondary:sun,dark:ink,hue:hexToHue(dusk)??0,sat:.65,mono:false,
      corners:[sky,dusk,near,far]};
  },[printKey]);
  const playerRoomArtwork=printColors??(colorUrl?sampleFor(sample,sampleKey):null);
  const rawArt=appUsesArtwork?playerRoomArtwork:null;
  useEffect(() => {
    const setArtColors=(colors:ArtColors|null)=>setSample({key:sampleKey,colors});
    const url = colorUrl;
    if (!url) { setArtColors(null); return; }
    const hit = cachedArtworkColors(url);
    if (hit !== undefined) {
      setArtColors(hit);
      return;
    }
    let cancelled = false;
    extractArtworkColors(url)
      .then((c) => !cancelled && setArtColors(c))
      .catch(() => !cancelled && setArtColors(null));
    return () => {
      cancelled = true;
    };
  }, [colorUrl,sampleKey]);

  // the user's own Invidious instance (Settings › Sources) is asked before the public ones
  useEffect(() => {
    setCustomInvidious(prefs.invidiousInstance || '');
  }, [prefs.invidiousInstance]);

  // Low Power Mode dims the ambient light; Reduce Motion only removes zooming. Each flag is read
  // strictly (=== true) so an unknown / undefined answer never claims battery saver is on.
  const [lowPower, setLowPower] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let sub: { remove: () => void } | null = null;
    let rm: { remove: () => void } | null = null;
    if (Platform.OS !== 'web') {
      Battery.isLowPowerModeEnabledAsync()
        .then((on) => setLowPower(on === true))
        .catch(() => undefined);
      try {
        sub = Battery.addLowPowerModeListener((e) => setLowPower(e?.lowPowerMode === true));
      } catch {
        sub = null;
      }
    }
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => setReduceMotion(on === true))
      .catch(() => undefined);
    try {
      rm = AccessibilityInfo.addEventListener('reduceMotionChanged', (on: boolean) =>
        setReduceMotion(on === true)
      ) as any;
    } catch {
      rm = null;
    }
    return () => {
      sub?.remove();
      rm?.remove();
    };
  }, []);
  // Settings › Performance › Automatic saver: laid over the saved settings while it is active
  const [opaque,setOpaque]=useState(false);
  useEffect(()=>{
    if(Platform.OS!=='ios'||!material)return;
    let alive=true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then(on=>{if(alive)setOpaque(on)}).catch(()=>{});
    const s=AccessibilityInfo.addEventListener('reduceTransparencyChanged',setOpaque);
    return ()=>{alive=false;s.remove()};
  },[!!material]);
  const perfSaver = usePerfSaver(visual.prefs);
  const effPrefs = useMemo<HolySicPreferences>(
    () => {
      const effective=perfSaver.active ? { ...visual.prefs, ...perfSaver.patch } : visual.prefs;
      return material && (opaque || material.glass==='solid') ? {...effective,enableBlur:false} : effective;
    },
    [visual, perfSaver, signature, opaque]
  );
  const ambient = useMemo(() => {
    const base = { off: 0, low: 0.5, medium: 0.8, high: 1 }[effPrefs.ambientLight] ?? 0.8;
    return {
      level: lowPower ? Math.min(base, 0.45) : base,
      breathing: effPrefs.ambientBreathing && !lowPower && base > 0,
      spill: effPrefs.ambientSpill && base > 0,
      lowPower,
      reduceMotion: reduceMotion || visual.quiet,
    };
  }, [
    visual.quiet,
    effPrefs.ambientLight,
    effPrefs.ambientBreathing,
    effPrefs.ambientSpill,
    lowPower,
    reduceMotion,
  ]);

  const darkPalette = useMemo(() => {
    const seed = currentTrack ? `${currentTrack.title}-${currentTrack.artist}` : 'holysic-default';
    // Fixed accent (Musike-style presets / custom colour): the hue is kept, lightness is
    // re-derived by the tonal palette so text on it always stays readable on the dark UI
    const hue =
      effPrefs.accentColor && effPrefs.accentColor !== 'dynamic'
        ? hexToHue(effPrefs.accentColor)
        : undefined;
    if(signature)return signedPalette(buildArtworkPalette('holysic-default',hue??41),signature,false,
        rawArt?.primary,effPrefs.accentColor);
    // Dynamic accent follows the cover's real colours once they've been read
    if (effPrefs.musicColorMode !== 'legacy') {
      const base = buildArtworkPalette('holysic-default', hue ?? 41);
      if(hue==null)base.accent='#E9C98B';
      const cover=rawArt&&buildPaletteFromArtColors(rawArt,hue??undefined);
      // A cover may tint the room, not change a listener's chosen controls.
      return musicPalette(effPrefs,base,cover&&hue!=null?{...cover,accent:base.accent}:cover);
    }
    if (rawArt && currentTrack) return buildPaletteFromArtColors(rawArt, hue ?? undefined);
    return buildArtworkPalette(seed, hue ?? undefined);
  }, [signature,currentTrack, effPrefs.accentColor, effPrefs.musicColorMode, effPrefs.musicInfluence, effPrefs.musicBase, rawArt]);
  const artColors = useMemo(() => {
    if (!rawArt || effPrefs.musicColorMode === 'legacy') return rawArt;
    const t = signature ? signature.coverPercent/100 : effPrefs.musicColorMode === 'blend' ? .15 : influence(effPrefs);
    const tint = (c:string) => mixMusic(darkPalette.gradient[0],c,t);
    return {...rawArt, primary:tint(rawArt.primary),secondary:tint(rawArt.secondary),
      dark:darkPalette.surface,rim:rawArt.rim?.map(tint),corners:rawArt.corners.map(tint) as ArtColors['corners']};
  }, [signature,rawArt, darkPalette, effPrefs.musicColorMode, effPrefs.musicInfluence]);
  // Light / dark UI: deeper accent & soft containers on the light UI (screens that always stay
  // dark — the full player, lyrics, Recap — use darkPalette)
  const systemScheme = useColorScheme();
  const uiScheme = resolveScheme(effPrefs.themeMode || 'dark', systemScheme);
  const palette = useMemo(
    () => uiScheme !== 'light' ? darkPalette : signature
      ? signedPalette(darkPalette,signature,true,rawArt?.primary,effPrefs.accentColor) : effPrefs.musicColorMode === 'legacy'
      ? paletteForLightUi(darkPalette) : readable(paletteForLightUi(darkPalette), true),
    [signature,rawArt,darkPalette, uiScheme, effPrefs.musicColorMode,effPrefs.accentColor]
  );

  // An update banner must never cover the first-run name/skip controls.
  const [restoreNotice,queueNotice]=useState('');
  useEffect(()=>{
    if(!prefsReady||!prefs.onboarded||!restoreNotice)return;
    const timer=setTimeout(()=>{
      ToastStore.show(restoreNotice);
      queueNotice('');
    },1500);
    return ()=>clearTimeout(timer);
  },[prefsReady,prefs.onboarded,restoreNotice]);

  // The legacy album-art repair must not fetch a paused recovery entry
  // before its on-device journal becomes available.
  const [offlineJournalReady,setOfflineJournalReady]=useState(false);
  // Hydrate persistent storage
  useEffect(() => {
    // never keep the UI waiting on slow storage
    const fallback = setTimeout(() => setPrefsReady(true), 2500);
    // ready when the settings AND the library (likes, playlists, history…) are in — anything the
    // user does before that could save over them
    let parts = 0;
    const partDone = () => {
      if (++parts < 2) return;
      clearTimeout(fallback);
      setPrefsReady(true);
    };
    // settings first: the UI only waits for these
    StorageService.loadPreferences()
      .then((p) => {
        if (!prefsHydratedRef.current) setPrefs(adoptLoadedPrefs(p));
      })
      .catch(() => undefined)
      .finally(partDone);
    (async () => {
      const [
        loadedPrefs,
        savedLiked,
        savedPlaylists,
        savedHistory,
        savedDownloads,
        savedLab,
        savedServers,
        savedSearches,
      ] = await Promise.all([
        StorageService.loadPreferences(),
        StorageService.loadLikedTracks(),
        StorageService.loadPlaylists(),
        StorageService.loadHistory(),
        StorageService.loadDownloads(),
        StorageService.loadAudioLab(),
        StorageService.loadMonochromeServers(),
        StorageService.loadSearchHistory(),
        SourceMemory.load(),
        Loudness.load(),
      ]);
      const cleanLiked = savedLiked.filter((track) => !isLegacyShowcaseTrack(track));
      const cleanPlaylists = savedPlaylists
        .map(cleanLegacySeedPlaylist)
        .filter((playlist): playlist is Playlist => playlist !== null);
      const cleanHistory = savedHistory.events.filter((event) => !isLegacyShowcaseTrack(event.track));
      const cleanDownloads = Object.fromEntries(
        Object.entries(savedDownloads).filter(
          ([id, meta]) => !isLegacyShowcaseTrack({ id }) && !isLegacyShowcaseTrack(meta.track)
        )
      );
      Scrobbler.load().then((s) => {
        setScrobbleState(s);
        Scrobbler.flush().catch(() => undefined);
      });


      const savedPrefs = loadedPrefs;
      // 047c01d already defaulted to Ambient. An explicitly saved Mesh
      // colour is a choice, not proof of an old default needing replacement.
      const migrate=(p:HolySicPreferences):HolySicPreferences=>
        p.ambientIntroduced?p:{...p,ambientIntroduced:true};
      prefsHydratedRef.current = true;
      if (!prefsLoadedRef.current) {
        const next = migrate(adoptLoadedPrefs(loadedPrefs));
        if (next !== loadedPrefs) StorageService.savePreferences(next).catch(() => undefined);
        setPrefs(next);
      } else {
        // the quick read already set them (and maybe the user changed something since)
        setPrefs((cur) => {
          const next = migrate(cur);
          if (next !== cur) StorageService.savePreferences(next).catch(() => undefined);
          return next;
        });
      }
      // The library is in: let saves through again, then MERGE anything added while it loaded
      // (a like or a play in the first seconds) instead of letting either side overwrite the
      // other. Order matters: open first, so the merged lists below can be saved.
      StorageService.openLibraryWrites();libraryOpen.current=true;
      if (cleanLiked.length !== savedLiked.length) StorageService.saveLikedTracks(cleanLiked);
      if (
        cleanPlaylists.length !== savedPlaylists.length ||
        cleanPlaylists.some((playlist, i) => playlist !== savedPlaylists[i])
      )
        void commitPlaylistChange(savedPlaylists,cleanPlaylists);
      const retired=Object.entries(savedDownloads).filter(([id])=>!cleanDownloads[id]);
      if(retired.length)void mutateDownloads(retired.map(([,expected])=>({kind:'remove',expected})));
      setLikedTracks((cur) => {
        const next = mergeEarly(cleanLiked, cur, (t) => t.id);
        if (next !== cleanLiked) StorageService.saveLikedTracks(next);
        return next;
      });
      setPlaylists((cur) => {
        const next = mergeEarly(cleanPlaylists, cur, (pl) => pl.id);
        if (next !== cleanPlaylists) void commitPlaylistChange(cleanPlaylists,next);
        return next;
      });
      void syncPlaylists();
      setListening((cur) => {
        // A new generation may already have arrived via a different tab during hydration.
        if(cur.epoch && cur.epoch!==savedHistory.epoch)return cur;
        const next = mergeEarly(cleanHistory, cur.events, (e) => e.id);
        if (next !== cleanHistory || cleanHistory.length!==savedHistory.events.length)
          void StorageService.saveHistory(next,savedHistory.epoch);
        return {epoch:savedHistory.epoch,events:next};
      });
      // iOS gives the app a new container path on every IPA update — re-point saved files
      const rebased: Record<string, DownloadedTrackMeta> = {};
      for (const [k, m] of Object.entries(cleanDownloads))
        rebased[k] = {
          ...m,
          localUri: rebaseDocumentUri(m.localUri),
          ...(m.artworkLocalUri ? { artworkLocalUri: rebaseDocumentUri(m.artworkLocalUri) } : {}),
        };
      publishDownloads(mergeEarlyMap(rebased,downloadsRef.current));
      // Restore only intentions. Audio, artwork and lyric receipts are
      // reconstructed from the exact durable copies before a retry is offered.
      void Promise.all([MvCache.ready(),warmVideoCache()]).then(()=>{
        let expected:string|null=null;
        return OfflineQueue.connectJournal({
          read:async()=>expected=await AsyncStorage.getItem(OFFLINE_INTENT_KEY),
          write:async(raw)=>{
            if(Platform.OS==='web'){
              // A stale tab must not recreate a plan another page cleared.
              if(window.localStorage.getItem(OFFLINE_INTENT_KEY)!==expected)return false;
              window.localStorage.setItem(OFFLINE_INTENT_KEY,raw);
            }else await AsyncStorage.setItem(OFFLINE_INTENT_KEY,raw);
            expected=raw;
            return true;
          },
          find:id=>downloadsRef.current[id],
          currentVideo:t=>mvChoiceOf(t)?.id,
          inspect:async(task,asset)=>{
            if(asset==='mv')return MvCache.byTrack(task.track.id)?'done':undefined;
            const state=await readOfflineLyrics(task.track);
            return complete(state)||state==='excluded'||state==='unreadable'?state:undefined;
          },
        });
      }).catch(()=>undefined).finally(()=>setOfflineJournalReady(true));
      setSearchHistory((early) => {
        if (!savedSearches.length && !early.length) return early;
        const next = sanitizeStrings([...early, ...savedSearches], 15);
        if (early.length) StorageService.saveSearchHistory(next);
        return next;
      });
      // tell the user once: data brought back from the automatic backup, or an update that kept
      // everything (after the launch screen is gone)
      StorageService.boot()
        .then((boot) => {
          const notes = StorageService.takeNotices();
          const vi = (loadedPrefs.language || 'vi') === 'vi';
          const restored = notes.filter((n) => n.type === 'restored').length;
          const msg = restored
            ? vi
              ? `Đã khôi phục ${restored} mục dữ liệu từ bản sao lưu tự động`
              : `Restored ${restored} item(s) from the automatic backup`
            : boot?.updated && !boot.firstRun && loadedPrefs.onboarded
              ? vi
                ? 'Đã cập nhật HolySic · cài đặt và thư viện vẫn giữ nguyên'
                : 'HolySic updated · your settings and library were kept'
              : '';
          if (msg) queueNotice(msg);
        })
        .catch(() => undefined);

      // Resume the last queue (Musike), paused at the saved position
      if (savedPrefs.resumeQueue) {
        // Resolve a staged, possibly interrupted shelf rotation against its
        // exact playback receipt before a normal checkpoint can replace it.
        await refreshShelf();
        const session = await StorageService.loadSession();
        if (session && session.queue.length > 0) {
          const {queue:restoredQueue,index:idx,same}=projectQueue(session.queue,session.index,track=>!isLegacyShowcaseTrack(track));
          const resumePosition = same && !restoredQueue[idx]?.isLive ? Math.max(0, session.positionSec) : 0;
          if (restoredQueue.length) {
            const t = restoredQueue[idx];
            const owner=same&&restoredQueue.length===session.queue.length?
              await recoverSavedOwner(session.savedSessionId,restoredQueue,idx,session.cursor):undefined;
            bindSaved(owner);
            stopAfterQueue.current=session.stopAfterQueue===true;
            if(session.look)setSavedLook(session.look);
            if(session.shuffle && same && restoredQueue.length===session.queue.length)
              roundRef.current=readRound(restoredQueue,idx,session.shuffleOrder);
            setQueue(restoredQueue);
            setQueueIndex(idx);
            setCurrentTrack(downloadedView(t,rebased,isOnlineRef.current));
            setDurationSec(t.durationSec || 180);
            setPositionSec(resumePosition);
            setShuffle(session.shuffle);
            setRepeatMode(session.repeat);
            resumeAtRef.current = resumePosition;
            if (restoredQueue.length !== session.queue.length)
              StorageService.saveSession({ ...session, savedSessionId:undefined,shuffleOrder:undefined,queue: restoredQueue, index: idx, positionSec:resumePosition });
          } else {
            StorageService.saveSession({ ...session, queue: [], index: 0 });
          }
        }
      }
      hydratedRef.current = true;
      setAudioLab(savedLab);
      audioEngine.applyAudioLab(savedLab);
      setMonochromeServers(savedServers);
    })()
      .catch(() => undefined)
      .finally(partDone);
    return () => clearTimeout(fallback);
  }, []);

  const homeRequest=useRef(0);
  const refreshHomeFeeds = useCallback(async () => {
    const request=++homeRequest.current;
    if(!networkReady || !isOnlineRef.current || !prefsRef.current.enabledModules.itunes){
      setIsLoadingHome(false);
      return;
    }
    setIsLoadingHome(true);
    try {
      const [vnSongs, globalSongs, picksSongs, albums] = await Promise.all([
        searchItunesTracks('tlinh Vũ HIEUTHUHAI Sơn Tùng Đen', 16, 'VN').catch(() => []),
        searchItunesTracks('The Weeknd Billie Eilish YOASOBI Kendrick Lamar', 16, 'US').catch(() => []),
        searchItunesTracks('V-Pop', 16, 'VN').catch(() => []),
        searchItunesAlbums('V-Pop Indie Chill R&B', 10, 'VN').catch(() => []),
      ]);

      if(request!==homeRequest.current || !isOnlineRef.current || !prefsRef.current.enabledModules.itunes)return;
      const bl = prefsRef.current.blacklist;
      if (picksSongs.length > 0) setQuickPicks(filterBlacklisted(picksSongs, bl).slice(0, 10));
      if (vnSongs.length > 0) setVnTrending(filterBlacklisted(vnSongs, bl));
      if (globalSongs.length > 0) setGlobalTrending(filterBlacklisted(globalSongs, bl));
      if (albums.length > 0) setFeaturedAlbums(albums);

    } catch {
      // Keep the home sections empty until a refresh can reach the catalogues.
    } finally {
      if(request===homeRequest.current)setIsLoadingHome(false);
    }
  }, [networkReady]);

  useEffect(() => {
    if(!prefsReady || !networkReady)return;
    if(isOnline)void refreshRemoteStreamClients().catch(()=>undefined);
    void refreshHomeFeeds();
    return ()=>{homeRequest.current++;};
  }, [prefsReady,networkReady,isOnline,prefs.enabledModules.itunes,refreshHomeFeeds]);

  // Load lyrics when the song changes (by id: a refreshed track object must not re-fetch and
  // re-mount the lyrics list), or when asked to (retry / the user changed this song's lyrics)
  // Queue-only append and a cold/paused restore create a mini player, not a play.
  // Keep authored and cached lyrics readable, but do not send a silent song lookup.
  const dormantLyrics = !!currentTrack && !isPlaying && !isBuffering && !resolvedStream;
  const lyricsTrackRef = useRef(currentTrack);
  lyricsTrackRef.current = currentTrack;
  const lyricsLoadedRef = useRef<{ owner?: string; attempt: number }>({ attempt: 0 });
  useEffect(() => {
    const track = lyricsTrackRef.current;
    if (!track) {
      setLyricsReceipt(null);
      return;
    }
    if (track.isLive) {
      setLyricsReceipt(null);
      setIsLoadingLyrics(false);
      return;
    }
    const prev = lyricsLoadedRef.current;
    const refresh = prev.owner === lyricOwner && prev.attempt !== lyricsAttempt;
    lyricsLoadedRef.current = { owner: lyricOwner, attempt: lyricsAttempt };
    let cancelled = false;
    setIsLoadingLyrics(true);
    if (!refresh) setLyricsReceipt(cur=>cur?.owner===lyricOwner?cur:null);
    const p = prefsRef.current;
    const mayFetch = !dormantLyrics || refresh;
    // A pending exact save owns its query. Reading that song while waiting
    // uses only local evidence; its new receipt is published by the runner.
    const queued=!refresh&&inFlight(OfflineQueue.get(track.id)?.parts.lyrics);
    loadPlaybackLyrics(track,!queued && isOnlineRef.current && mayFetch, {
      refresh,
      // on-device songs, and downloads that were saved with their lyrics
      keepOffline:
        !queued && mayFetch && p.lyricsKeepOffline !== false &&
        ((!!downloadsRef.current[track.id] &&
          downloadsRef.current[track.id].withLyrics !== false) ||
          isLocalTrack(track)),
      sources: p.lyricsSources,
    })
      .then((res) => {
        if (!cancelled) {
          setLyricsReceipt({owner:lyricOwner,data:res});
          setIsLoadingLyrics(false);
        }
      })
      .catch(() => {
        if (!cancelled) setIsLoadingLyrics(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lyricOwner, lyricsAttempt,isOnline,dormantLyrics]);
  // back online: songs that found no lyrics while offline try again by themselves
  const wasOnlineRef = useRef(isOnline);
  useEffect(() => {
    const cameBack = isOnline && !wasOnlineRef.current;
    wasOnlineRef.current = isOnline;
    if (cameBack && !dormantLyrics && lyrics && lyrics.lines.length === 0 && lyrics.origin !== 'override')
      reloadLyrics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  const lyricsOffsetSec = currentTrack ? (prefs.lyricsOffsets?.[currentTrack.id] ?? 0) / 1000 : 0;
  // the active line lives in LyricClock (not here): a line change re-renders only the lyrics
  const isPlayingLyricRef = useRef(isPlaying);
  isPlayingLyricRef.current = isPlaying;
  const lyricStarts = useMemo(
    () =>
      // untimed lyrics have no current line (their spread-out times are only a layout aid)
      lyrics && lyrics.synced && lyrics.lines.length ? lyrics.lines.map((l) => l.startSec) : null,
    [lyrics]
  );
  useEffect(
    () => runLyricClock(lyricStarts, lyricsOffsetSec, () => isPlayingLyricRef.current),
    [lyricStarts, lyricsOffsetSec, isPlaying]
  );

  // Spotube's "skip non-music segments": only when the audio is the YouTube video itself
  useEffect(() => {
    skipSegsRef.current = { trackId: '', segs: [], skipped: -1 };
    if (!prefs.skipNonMusic || !currentTrack || devicePlaybackOnly(currentTrack,isOnline) || resolvedStream?.source !== 'innertube') return;
    const vid = currentTrack.videoId || currentTrack.id;
    const trackId = currentTrack.id;
    let cancelled = false;
    fetchNonMusicSegments(vid).then((segs) => {
      if (!cancelled && segs.length) skipSegsRef.current = { trackId, segs, skipped: -1 };
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack, resolvedStream?.source, prefs.skipNonMusic,isOnline]);

  const [jukeboxLiveState,setJukeboxLiveState]=useState<LiveJukeboxState>();
  type ActiveJukebox=LiveJukebox & {queue:Track[]; index:number; owner:number; row:number;
    downloads:DownloadIndex; setting:string; normal:boolean; offsets:number[]; started:boolean};
  const jukebox=useRef<ActiveJukebox|undefined>(undefined);
  const renderJukebox=useRef<AbortController|undefined>(undefined);
  // An explicit return to original owns exactly the next boundary of this
  // occurrence. It never changes the listener's global fade preference.
  const originalBoundary=useRef<{token:number; paused?:{row:Track;uri:string;savedAt?:number}}|undefined>(undefined);
  const localForJukebox=(t:Track|undefined)=>!!t&&!t.isLive&&
    (isLocalTrack(t)||!!matchingDownload(t,downloadsRef.current))&&!isBlacklisted(t,prefsRef.current.blacklist);
  const jukeboxEnabled=()=>hasLiveJukebox()&&prefsRef.current.jukeboxMode!=='off'&&!!prefsRef.current.jukeboxMode&&
    !prefsRef.current.bitPerfect&&!(prefsRef.current.musicVideo&&prefsRef.current.videoAudio)&&
    !frameRef.current.journey&&!shuffleRef.current&&repeatRef.current==='OFF'&&
    !sleepEndTrackRef.current&&sleepEndAtRef.current===null;
  const onlyScheduled = useRef(-1);
  // A set can transition while its panel is closed. Pause must also own
  // the interval before the first audible sample (HTTP, a native decoder
  // or a cache read). Otherwise the watchdog may advance after a user pause.
  const pendingSetAudio=useRef<{token:number;release:()=>void}|undefined>(undefined);
  const playbackStartedTokenRef = useRef(-1);
  const handledPlaybackErrorTokenRef = useRef(-1);
  const pendingPlaybackFailureRef = useRef<Track | null>(null);
  const lyricsEndHoldTokenRef = useRef(-1);

  const recordPlayback=useCallback((track:Track,played:ResolvedStream,startAtSec:number,deviceOnly:boolean)=>{
      const started = new Date();
      const eventId = `ev-${started.getTime()}-${track.id}`;
      playLogRef.current = {
        track,
        startedAt: Date.now(),
        listened: 0,
        lastPos: startAtSec,
        scrobbled: deviceOnly || played.isPreview === true || track.isLive === true,
        eventId,
        flushed: 0,
      };
      if (track.isLive && !deviceOnly && isOnlineRef.current) registerStationClick(track.id);
      else if (!deviceOnly && isOnlineRef.current && !played.isPreview) Scrobbler.nowPlaying(track).catch(() => undefined);

      // A browser object URL expires when the tab closes. Keep the original
      // reference in History, and resolve its live owner again at display time.
      const saved=matchingDownload(track,downloadsRef.current);
      const historyTrack=saved&&saved.artworkLocalUri===track.artworkUrl?
        {...track,artworkUrl:saved.track.artworkUrl}:track;
      // Log listening event for HolySic Recap & History
      setHistory((prev) => {
        const event: ListeningEvent = {
          id: eventId,
          track:historyTrack,
          playedAt: started.getTime(),
          startDay: [String(started.getFullYear()).padStart(4,'0'), String(started.getMonth()+1).padStart(2,'0'),
            String(started.getDate()).padStart(2,'0')].join('-'),
          utcOffsetMinutes: -started.getTimezoneOffset(),
          playbackKind: playbackKind(track, played),
          // real time is filled in as the song actually plays (flushListenTime)
          listenedSec: 0,
        };
        const updated = [
          event,
          ...prev.filter(e=>!samePlaybackRecording(e.track,track)||started.getTime()-e.playedAt>60000),
        ].slice(0, HISTORY_CAP); // Recap, Home (shelves, memories, throwbacks), History
        return updated;
      });
  },[]);

  // A deadline may fall between resolving a file and installing its decoder.
  // Pausing the previous decoder alone would let the pending request start later.
  const pendingStart=useRef<{token:number;release:()=>void;offset:number} | undefined>(undefined);
  type CheckedInputs={file?:Awaited<ReturnType<typeof LocalLibrary.locate>>;download?:CheckedLocalMedia};
  const checkingDevicePick=useRef<AbortController|undefined>(undefined);
  useEffect(()=>()=>checkingDevicePick.current?.abort(),[]);
  const internalStartTrack = useCallback(
    async (track: Track, startAtSec = 0, keepOld = false, quietFailure = false, signal?:AbortSignal, exactQuick = false, checked?:CheckedInputs, journeyRow=false, noJukebox=false, continuation=false, keepBoundary=false): Promise<QueueStartResult> => {
      if(signal?.aborted)return 'superseded';
      MvCache.cancelReview();
      // On cold start the library may not have finished its first scan.
      // Resolve the exact path before clearing the clock or releasing audio.
      const exactLocal=!journeyRow&&isLocalTrack(track)&&(exactQuick || !!activeSavedId());
      const priorToken=playTokenRef.current;
      const beforeLocate=sleepStops.current;
      const confirmed=checked?.file??(exactLocal?await LocalLibrary.locate(track,true).catch(()=>undefined):undefined);
      if(beforeLocate!==sleepStops.current||priorToken!==playTokenRef.current||signal?.aborted)return 'superseded';
      if(exactLocal&&!confirmed?.uri){
        if(!quietFailure && exactQuick)showToast(prefsRef.current.language==='vi'?'Không tìm thấy tệp trên máy.':'File no longer available.');
        else if(!quietFailure)showToast(prefsRef.current.language==='vi'?
          'Thiếu tệp. Vào Phiên đã cất → Tìm lại tệp.':'Missing file. Open Saved sessions → Locate file.');
        return 'missing-local';
      }
      renderJukebox.current?.abort();
      renderJukebox.current=undefined;setJukeboxLiveState(undefined);
      jukebox.current=undefined;
      const previousTrack = signal ? currentTrackRef.current : null;
      const previousPosition = previousTrack && !previousTrack.isLive ? PlaybackClock.get() : 0;
      resumeAtRef.current = 0;
      const token = ++playTokenRef.current;
      // A handoff to synchronized MV sound or a continuation of the same row
      // may replace the audio decoder, but it does not start a new viewing intent.
      if ((keepOld || continuation) && currentTrackRef.current?.id === track.id)
        VideoStore.transferRequest(track.id, priorToken, token);
      originalBoundary.current=keepBoundary?{token}:undefined;
      const releaseOutput = audioEngine.reservePrimaryOutput();
      pendingStart.current={token,release:releaseOutput,offset:startAtSec};
      if(journeyRow)pendingSetAudio.current={token,release:releaseOutput};
      playbackStartedTokenRef.current = -1;
      const abortPending=()=>{
        if(playTokenRef.current!==token||playbackStartedTokenRef.current===token)return;
        releaseOutput();++playTokenRef.current;audioEngine.stop();
        const restore = previousTrack && !isBlacklisted(previousTrack,prefsRef.current.blacklist) ? previousTrack : null;
        resumeAtRef.current = restore ? previousPosition : 0;
        setCurrentTrack(restore);setResolvedStream(null);
        setIsPlaying(false);setIsBuffering(false);setPositionSec(resumeAtRef.current);
        setDurationSec(restore && !restore.isLive ? restore.durationSec || 180 : 0);
      };
      signal?.addEventListener('abort',abortPending,{once:true});
      try{
      // the old song stops now, not when (or if) the new one's stream has been found
      if (!keepOld) audioEngine.releaseForSwitch();
      // music video mode: a video found earlier (prefetched) lets the audio come from it at once
      // the user's own pick for the song wins over a video remembered on the queue entry
      const deviceOnly=devicePlaybackOnly(track,isOnlineRef.current);
      track=downloadedView(track,downloadsRef.current,isOnlineRef.current);
      if(deviceOnly)track={...track,artworkUrl:deviceArtwork(track)};
      const pick = deviceOnly?undefined:mvChoiceOf(track);
      if (pick && (track.mvId || null) !== pick.id)
        track = { ...track, mvId: pick.id || undefined };
      if (!deviceOnly && prefsRef.current.musicVideo && prefsRef.current.videoAudio && !track.mvId) {
        const mv = peekMusicVideo(track);
        if (mv) track = { ...track, mvId: mv };
      }
      if(!continuation){flushListenTime();playLogRef.current = null;}
      const isCurrent = () => token === playTokenRef.current && !signal?.aborted;
      const vi = prefsRef.current.language === 'vi';

      if(track.isLive&&sleepEndTrackRef.current){
        sleepRevision.current++;
        sleepEndTrackRef.current=false;
        setSleepEndOfTrack(false);
        showToast(vi?'Đã bỏ hẹn cuối bài khi chuyển sang đài trực tiếp.':'End-of-track timer cleared for live radio.');
      }
      setCurrentTrack(track);
      setPositionSec(0);
      setDurationSec(track.isLive ? 0 : track.durationSec || 180);
      setIsPlaying(false);
      setIsBuffering(true);
      setResolvedStream(null);

      await SourceMemory.load();
      if (!isCurrent()) return 'superseded';

      // Begin a real local run at a track start. A late render never gets to
      // replace playback in progress; decoder rejection falls back to A.
      if(!noJukebox&&!signal&&!keepOld&&!journeyRow&&startAtSec===0&&!track.isLive&&
          !isLyricsEditorActive(track.id)&&jukeboxEnabled()){
        const q=queueRef.current,i=queueIndexRef.current,downloads=downloadsRef.current;
        const setting=prefsRef.current.jukeboxMode,epoch=transportEpoch.current;
        const a=q[i],b=q[i+1],c=q[i+2];
        const can=(left:Track,right:Track|undefined)=>!!right&&right.id!==left.id&&
          !continuesAlbum(left,right)&&localForJukebox(right);
        if(a?.id===track.id&&a.source===track.source&&localForJukebox(a)&&
            b&&can(a,b)&&setting&&setting!=='off'){
          const job=new AbortController();
          renderJukebox.current=job;
          const normal=prefsRef.current.normalizeVolume;
          const rows=c&&can(b,c)?[a,b,c]:[a,b];
          const active=()=>isCurrent()&&!job.signal.aborted&&epoch===transportEpoch.current&&queueRef.current===q&&
            queueIndexRef.current===i&&sameQueueAudio(rows,downloads,downloadsRef.current)&&prefsRef.current.jukeboxMode===setting&&
            prefsRef.current.normalizeVolume===normal&&jukeboxEnabled();
          const max=setTimeout(()=>job.abort(),3500); // preparation only
          let adopted=false;
          try{
            setJukeboxLiveState({phase:'preparing',joined:0});
            const offsets=rows.map(t=>(prefsRef.current.lyricsOffsets?.[t.id]??0)/1000);
            const work=prepareLiveJukebox(rows,downloads,setting,offsets,job.signal);
            const mix=await withinRequest(work,job.signal,3500);
            // Keep ReplayGain policy intact. This first live version only
            // uses an identical gain across all tracks in a run.
            const gain=Loudness.multiplier(a,mix?.media[0]??null,normal);
            if(mix&&active()&&mix.tracks.every((t,k)=>Math.abs(Loudness.multiplier(t,mix.media[k],normal)-gain)<.005)){
              const staged=await audioEngine.stageSession({...mix.media[0],url:mix.uri},track,0,job.signal);
              if(typeof staged!=='string'){
                const actual=staged.native?.duration??staged.web?.duration??0;
                if(active()&&Math.abs(actual-mix.timeline.frames/mix.timeline.rate)<.12 &&
                  mix.tracks.every((t,i)=>localForJukebox(t)&&(prefsRef.current.lyricsOffsets?.[t.id]??0)/1000===offsets[i])){
                  clearTimeout(max);
                  const run:ActiveJukebox={...mix,queue:q,index:i,owner:token,row:0,downloads,setting,normal,offsets,started:false};
                  jukebox.current=run;
                  audioEngine.setGainMultiplier(gain);
                  audioEngine.adoptJukebox(staged,track,volumeRef.current,mix.timeline,()=>job.abort());
                  const ready=await audioEngine.waitUntilAudible(2500);
                  if(!isCurrent())return 'superseded';
                  if(ready==='ok'&&jukebox.current===run){
                    adopted=true;run.started=true;
                    playbackStartedTokenRef.current=token;handledPlaybackErrorTokenRef.current=-1;
                    setResolvedStream(mix.media[0]);setJukeboxLiveState({phase:'playing',joined:mix.tracks.length-1});
                    recordPlayback(track,mix.media[0],0,true);
                    return 'started';
                  }
                  if(jukebox.current===run){jukebox.current=undefined;audioEngine.stop()}
                }else staged.dispose();
              }
            }
          }catch{/* Ordinary exact track fallback. */}
          finally{
            clearTimeout(max);
            if(renderJukebox.current===job)renderJukebox.current=undefined;
            if(!adopted){job.abort();if(isCurrent())setJukeboxLiveState(undefined)}
          }
          if(!isCurrent())return 'superseded';
        }
      }

      let offlineMeta = matchingDownload(track,downloadsRef.current);
      if(track.savedAlbumAt!==undefined && !samePinnedCopy(track,offlineMeta))offlineMeta=undefined;
      const preSteps: DiagnosticStep[] = [];
      // Local Files: play straight from the app folder (follows the file if it was moved, even
      // before the first library scan has finished)
      const isLocal = isLocalTrack(track);
      // A local journey uses the current library's exact verified occurrence,
      // never a moved file with the same name or an online substitute.
      const liveFile=journeyRow&&isLocal?journeyCopy(track,downloadsRef.current):undefined;
      const located = confirmed??(isLocal&&(!journeyRow||!!liveFile) ? await LocalLibrary.locate(liveFile??track,journeyRow).catch(()=>({uri:undefined,how:'missing',detail:vi?'Không đọc được tệp':'Could not read local file'})) : undefined);
      if (!isCurrent()) return 'superseded';
      const localUri = located?.uri;
      if (located) {
        preSteps.push({
          module: vi ? 'Tệp trên máy' : 'On this device',
          step: located.uri
            ? located.how === 'moved'
              ? vi
                ? 'Tìm thấy ở chỗ mới'
                : 'Found in a new place'
              : vi
                ? 'Tìm thấy tệp'
                : 'File found'
            : vi
              ? 'Không thấy tệp'
              : 'File not found',
          ok: !!located.uri,
          detail: located.detail,
          latencyMs: 1,
        });

      }
      // Downloads: the file may have been moved into a folder of the on-device library
      if (offlineMeta && track.savedAlbumAt===undefined && Platform.OS !== 'web' && /^file:/i.test(offlineMeta.localUri)) {
        const facts = StreamFileCache.sniffLocal(offlineMeta.localUri);
        if (facts && !facts.exists) {
          const name = decodeURIComponent(offlineMeta.localUri.split('/').pop() || '');
          const found = name ? await LocalLibrary.locate({ ...track, id: 'lf:' + name }) : null;
          if (!isCurrent()) return 'superseded';
          preSteps.push({
            module: vi ? 'Bài đã tải' : 'Download',
            step: found?.uri
              ? vi
                ? 'Tệp đã bị chuyển chỗ'
                : 'File was moved'
              : vi
                ? 'Mất tệp'
                : 'File missing',
            ok: found?.uri ? true : false,
            detail: found?.uri ? found.detail : name || offlineMeta.localUri,
          });
          offlineMeta = found?.uri ? { ...offlineMeta, localUri: found.uri } : undefined;
        }
      }
      const baseQueue = createStreamCandidateQueue(
        track,
        prefsRef.current,
        serversRef.current,
        localUri || offlineMeta?.localUri,
        deviceOnly || !isOnlineRef.current,
        signal
      );
      baseQueue.diagnostics.unshift(...preSteps);
      // A stream preloaded while the previous song played goes first (unless offline exists)
      const pre = preloadRef.current;
      let preloaded: ResolvedStream | null =
        !journeyRow && !track.exactAppleRecording && !deviceOnly && isOnlineRef.current && !offlineMeta && pre && samePlaybackRecording(pre.track,track) && Date.now() - pre.at < 20 * 60 * 1000
          ? pre.stream
          : null;
      if (preloaded) preloadRef.current = null;
      const queue = {
        diagnostics: baseQueue.diagnostics,
        async next(): Promise<ResolvedStream | null> {
          if (preloaded) {
            const p = preloaded;
            preloaded = null;
            baseQueue.diagnostics.push({
              module: p.sourceLabel,
              step: 'Preloaded',
              ok: true,
              detail: 'Resolved while the previous song was playing',
              latencyMs: 0,
            });
            return { ...p, diagnostics: [...baseQueue.diagnostics] };
          }
          return baseQueue.next();
        },
      };

      let played: ResolvedStream | null = null;
      let lastTried: ResolvedStream | null = null;
      const startedAt = Date.now();

      try {
        // Try every candidate in priority order until one actually produces audio
        for (let attempt = 0; attempt < 8; attempt++) {
          const cand = await queue.next();
          if (!isCurrent()) return 'superseded';
          if (!cand) break;
          // A copied Songs row may outlive the network operation or a preference change.
          if (track.exactAppleRecording && (!isOnlineRef.current || !prefsRef.current.enabledModules.itunes || !prefsRef.current.allowPreviewFallback)) break;

          lastTried = cand;
          setResolvedStream(cand);

          // iOS: Monochrome FLAC comes as octet-stream without an extension, which AVPlayer cannot
          // open — fetch it once into the stream cache as <id>.flac and play the file.
          let playUrl = cand.url;
          let playHeaders = cand.headers;
          let localUri: string | undefined;
          if (StreamFileCache.needsLocalFile(cand.codec, cand.url)) {
            const key = cand.cacheKey || `${cand.source}-${track.id}`;
            const cachedAlready = StreamFileCache.cachedUri(key);
            if (!cachedAlready) {
              queue.diagnostics.push({
                module: cand.sourceLabel,
                step: 'Download FLAC for iOS',
                ok: null,
                detail: 'AVPlayer cannot stream this FLAC — caching it once…',
              });
              setResolvedStream({ ...cand, diagnostics: [...queue.diagnostics] });
            }
            const t0 = Date.now();
            try {
              localUri = await StreamFileCache.ensureLocal(key, cand.url, cand.headers, 45000);
              if (!isCurrent()) return 'superseded';
              if (!cachedAlready) {
                queue.diagnostics.push({
                  module: cand.sourceLabel,
                  step: 'Download FLAC for iOS',
                  ok: true,
                  detail: 'Cached — next plays start instantly',
                  latencyMs: Date.now() - t0,
                });
              }
              playUrl = localUri;
              playHeaders = undefined;
            } catch {
              if (!isCurrent()) return 'superseded';
              queue.diagnostics.push({
                module: cand.sourceLabel,
                step: 'Download FLAC for iOS',
                ok: false,
                detail: 'Too slow — finishing in the background, trying next source',
                latencyMs: Date.now() - t0,
              });
              setResolvedStream({ ...cand, diagnostics: [...queue.diagnostics] });
              continue;
            }
          }

          // Files on the device: check what they really are first — a misnamed file (AAC saved as
          // .mp3, FLAC behind an ID3 block) is played from a correctly named copy
          const facts = /^file:/i.test(playUrl) ? StreamFileCache.sniffLocal(playUrl) : null;
          if (facts) {
            if (!facts.exists) {
              queue.diagnostics.push({
                module: cand.sourceLabel,
                step: vi ? 'Kiểm tra tệp' : 'File check',
                ok: false,
                detail: vi
                  ? 'Tệp không còn ở đường dẫn đã lưu'
                  : 'The file is no longer at its saved path',
              });
              setResolvedStream({ ...cand, diagnostics: [...queue.diagnostics] });
              continue;
            }
            const real = facts.real;
            if (real && !real.playable) {
              const why =
                real.kind === 'empty'
                  ? vi
                    ? 'Tệp toàn số 0 — có thể chưa tải xong từ iCloud. Mở ứng dụng Tệp, tải tệp về rồi thử lại'
                    : 'The file is all zeros — probably not downloaded from iCloud yet. Download it in the Files app and try again'
                  : real.kind === 'audio' || real.kind === 'video'
                    ? vi
                      ? `${real.label} — iOS (AVPlayer) không phát được định dạng này. Hãy đổi sang MP3, M4A, FLAC hoặc WAV`
                      : `${real.label} — iOS (AVPlayer) can't play this format. Convert it to MP3, M4A, FLAC or WAV`
                    : vi
                      ? `Đây không phải tệp âm thanh: ${real.label}`
                      : `Not an audio file: ${real.label}`;
              queue.diagnostics.push({
                module: cand.sourceLabel,
                step: vi ? 'Định dạng không hỗ trợ' : 'Unsupported format',
                ok: false,
                detail: real.note && real.kind !== 'empty' ? `${why} (${real.note})` : why,
              });
              setResolvedStream({ ...cand, diagnostics: [...queue.diagnostics] });
              continue;
            }
            const misnamed = !!real && !!real.ext && !sameFamily(real.ext, facts.ext);
            const fixLabel = real
              ? `${real.label}${misnamed ? ` (.${facts.ext || '?'})` : ''}`
              : `.${facts.ext || '?'}`;
            if (real?.synth) {
              // MIDI: render once with the built-in synthesizer, then play the cached WAV
              queue.diagnostics.push({
                module: cand.sourceLabel,
                step: vi ? 'Kiểm tra tệp' : 'File check',
                ok: true,
                detail: `${fixLabel} · ${(facts.size / 1024).toFixed(0)} KB`,
              });
              setResolvedStream({ ...cand, diagnostics: [...queue.diagnostics] });
              try {
                const midi = await MidiRender.wavFor(playUrl, midiPlayOptions(vi, isCurrent,deviceOnly||!isOnlineRef.current));
                if (!isCurrent()) return 'superseded';
                midiMissingNotice(midi, vi);
                queue.diagnostics.push({
                  module: cand.sourceLabel,
                  step: vi ? 'Tổng hợp MIDI' : 'MIDI synth',
                  ok: true,
                  detail: `${midi.instruments || 'GM'} · ${midi.notes} ${vi ? 'nốt' : 'notes'} · ${
                    midi.engine === 'cache'
                      ? vi
                        ? 'từ bộ nhớ đệm'
                        : 'cached'
                      : `${midi.engine === 'native' ? 'native' : 'JS'} ${midi.ms} ms`
                  }${midi.bank ? ' · GeneralUser GS' : midi.missing ? (vi ? ' · thiếu nhạc cụ, tạm dùng âm Nhẹ' : ' · instruments missing, Light sound') : ''}`,
                  latencyMs: midi.ms,
                });
                playUrl = midi.uri;
              } catch (e: any) {
                if (!isCurrent()) return 'superseded';
                queue.diagnostics.push({
                  module: cand.sourceLabel,
                  step: vi ? 'Tổng hợp MIDI' : 'MIDI synth',
                  ok: false,
                  detail: String(e?.message || e),
                });
                setResolvedStream({ ...cand, diagnostics: [...queue.diagnostics] });
                continue;
              }
            } else if (misnamed || real?.label === 'FLAC + ID3') {
              const copy = StreamFileCache.playableCopy(playUrl, real!.ext);
              queue.diagnostics.push({
                module: cand.sourceLabel,
                step: vi ? 'Sửa tên định dạng' : 'Fix format name',
                ok: copy ? true : false,
                detail: copy
                  ? vi
                    ? `Thực chất là ${fixLabel} — phát từ bản sao đúng đuôi`
                    : `Actually ${fixLabel} — playing a correctly named copy`
                  : vi
                    ? `Thực chất là ${fixLabel} — không tạo được bản sao`
                    : `Actually ${fixLabel} — couldn't make a copy`,
              });
              if (copy) playUrl = copy;
            } else if (StreamFileCache.riskyName(playUrl)) {
              // %, #, ?, emoji, decomposed accents… — play a plain-named clone straight away
              const copy = StreamFileCache.playableCopy(playUrl, real?.ext || facts.ext || 'm4a');
              queue.diagnostics.push({
                module: cand.sourceLabel,
                step: vi ? 'Kiểm tra tệp' : 'File check',
                ok: true,
                detail: `${fixLabel} · ${(facts.size / 1048576).toFixed(1)} MB${
                  copy
                    ? vi
                      ? ' · tên đặc biệt → phát từ bản sao'
                      : ' · unusual name → playing a copy'
                    : ''
                }`,
              });
              if (copy) playUrl = copy;
            } else {
              queue.diagnostics.push({
                module: cand.sourceLabel,
                step: vi ? 'Kiểm tra tệp' : 'File check',
                ok: true,
                detail: `${fixLabel} · ${(facts.size / 1048576).toFixed(1)} MB`,
              });
            }
          } else if (
            Platform.OS === 'web' &&
            /^blob:/i.test(playUrl) &&
            (await webBlobIsMidi(playUrl, track.id))
          ) {
            // web preview: local MIDI through the same synth (TypeScript version)
            try {
              const midi = await MidiRender.wavFor(playUrl, midiPlayOptions(vi, isCurrent,deviceOnly||!isOnlineRef.current));
              if (!isCurrent()) return 'superseded';
              midiMissingNotice(midi, vi);
              queue.diagnostics.push({
                module: cand.sourceLabel,
                step: vi ? 'Tổng hợp MIDI' : 'MIDI synth',
                ok: true,
                detail: `${midi.instruments || 'GM'} · ${midi.notes} ${vi ? 'nốt' : 'notes'} · JS ${midi.ms} ms${midi.bank ? ' · GeneralUser GS' : midi.missing ? (vi ? ' · thiếu nhạc cụ, tạm dùng âm Nhẹ' : ' · instruments missing, Light sound') : ''}`,
                latencyMs: midi.ms,
              });
              playUrl = midi.uri;
            } catch (e: any) {
              queue.diagnostics.push({
                module: cand.sourceLabel,
                step: vi ? 'Tổng hợp MIDI' : 'MIDI synth',
                ok: false,
                detail: String(e?.message || e),
              });
              setResolvedStream({ ...cand, diagnostics: [...queue.diagnostics] });
              continue;
            }
          }

          if(!isCurrent())return 'superseded';
          // Loudness normalisation (ReplayGain-style, from Cog) — applied before audio starts
          audioEngine.setGainMultiplier(
            Loudness.multiplier(track, cand, prefsRef.current.normalizeVolume)
          );
          // Bit-perfect: ask the output to run at this song's sample rate (USB DACs follow)
          if (prefsRef.current.bitPerfect)
            await AudioOutput.matchSampleRate(sourceFacts(track, cand).rateHz);
          if(!isCurrent())return 'superseded';
          if(continuation&&startAtSec>0&&Platform.OS==='ios'){
            // Don't flash the intro of B when leaving a joined run on iOS.
            const abort=new AbortController(),deadline=setTimeout(()=>abort.abort(),2000);
            const staged=await audioEngine.stageSession({...cand,url:playUrl},track,startAtSec,abort.signal)
              .finally(()=>clearTimeout(deadline));
            if(typeof staged==='string'){if(!isCurrent())return 'superseded';continue;}
            if(!isCurrent()){staged.dispose();return 'superseded'}
            audioEngine.adoptSession(staged,track,volumeRef.current,true);
          } else await audioEngine.loadAndPlay(playUrl,track,volumeRef.current,playHeaders,isCurrent,startAtSec,checked?.download);
          if (!isCurrent()) return 'superseded';

          const local = cand.isOffline || cand.source === 'synth' || /^file:/i.test(playUrl);
          const timeoutMs = local ? 7000 : 12000;
          let result = await audioEngine.waitUntilAudible(timeoutMs);
          if (!isCurrent() || result === 'superseded') return 'superseded';

          // A device file AVPlayer refused: one more go from a plain-named copy in Caches (odd
          // characters in the name, a file still being written by the Files app, permissions…)
          if (
            !continuation&&result !== 'ok' &&
            facts?.exists &&
            !facts.real?.synth &&
            Platform.OS !== 'web' &&
            !/\/holysic-stream-cache\//.test(playUrl)
          ) {
            const copy = StreamFileCache.playableCopy(
              playUrl,
              facts.real?.ext || facts.ext || 'm4a'
            );
            queue.diagnostics.push({
              module: cand.sourceLabel,
              step: vi ? 'Thử lại từ bản sao' : 'Retry from a copy',
              ok: null,
              detail:
                result === 'timeout'
                  ? vi
                    ? `Không có tiếng sau ${Math.round(timeoutMs / 1000)} giây`
                    : `No audio after ${Math.round(timeoutMs / 1000)}s`
                  : vi
                    ? 'AVPlayer từ chối tệp gốc'
                    : 'AVPlayer rejected the original file',
            });
            setResolvedStream({ ...cand, diagnostics: [...queue.diagnostics] });
            if (copy) {
              await audioEngine.loadAndPlay(copy, track, volumeRef.current,undefined,isCurrent);
              if (!isCurrent()) return 'superseded';
              result = await audioEngine.waitUntilAudible(timeoutMs);
              if (!isCurrent() || result === 'superseded') return 'superseded';
            }
          }

          if (result === 'ok') {
            queue.diagnostics.push({
              module: cand.sourceLabel,
              step: 'Playback started',
              ok: true,
              detail: `${cand.qualityLabel}${cand.fromMemory ? ' · remembered source' : ''}`,
              latencyMs: Date.now() - startedAt,
            });
            played = { ...cand, diagnostics: [...queue.diagnostics] };
            setResolvedStream(played);
            Loudness.remember(track, cand);
            if (Number.isFinite(startAtSec) && startAtSec > 0 && !track.isLive) {
              const now = audioEngine.positionNow() ?? 0;
              const alreadyPositioned = Platform.OS === 'web' && playUrl.startsWith('blob:') &&
                now >= startAtSec - 0.05 && now < startAtSec + 1.5;
              if (!alreadyPositioned&&!continuation) audioEngine.seekTo(startAtSec);
              setPositionSec(alreadyPositioned ? now : startAtSec);
            }
            if (prefsRef.current.rememberSources && !track.isLive && track.source !== 'audius') {
              SourceMemory.rememberSuccess(track, cand, Date.now() - startedAt, localUri);
            }
            break;
          }

          SourceMemory.rememberFailure(track, cand);
          queue.diagnostics.push({
            module: cand.sourceLabel,
            step: 'Player check',
            ok: false,
            detail:
              result === 'timeout'
                ? `No audio after ${Math.round(timeoutMs / 1000)}s — trying next source`
                : 'Stream rejected by the player — trying next source',
          });
          setResolvedStream({ ...cand, diagnostics: [...queue.diagnostics] });
        }
      } catch {
        // handled below as "no playable source"
      }

      if (!isCurrent()) return 'superseded';

      if (!played) {
        audioEngine.stop();
        setIsPlaying(false);
        setIsBuffering(false);
        // Diagnostics must always explain the failure — even when no module produced a single
        // candidate (that used to leave the pane on "Resolving modules…" forever)
        if (!queue.diagnostics.some((d) => d.ok === false)) {
          queue.diagnostics.push({
            module: 'HolySic',
            step: vi ? 'Không có nguồn phát' : 'No source',
            ok: false,
            detail: !isOnlineRef.current
              ? vi
                ? 'Đang ngoại tuyến và bài này chưa được tải về máy'
                : 'Offline, and this song is not downloaded'
              : vi
                ? 'Không mô-đun nào tìm thấy bài này (kiểm tra Cài đặt → Mô-đun nguồn)'
                : 'No module found this song (check Settings → Source modules)',
          });
        }
        setResolvedStream({
          ...(lastTried || {
            url: '',
            source: track.source,
            sourceLabel: vi ? 'Không phát được' : 'Unplayable',
            qualityLabel: '—',
            codec: '—',
          }),
          failed: true,
          diagnostics: [...queue.diagnostics],
        });
        if (!quietFailure) showToast(
          track.exactAppleRecording
            ? vi ? 'Không phát được đúng bản thu này. Không thay bằng bản khác.' : 'This exact recording could not be played; no other version was substituted.'
            : deviceOnly
            ? !localUri&&!offlineMeta
              ? vi?'Không tìm thấy tệp. Hãy nhập hoặc tải lại rồi thử lại; không tìm trực tuyến.':'Device file missing. Re-import or download it again; no online search was made.'
              : vi?'Không phát được tệp trên máy. Kiểm tra tệp rồi thử lại.':'The device file could not be played. Check the file and try again.'
            : vi
              ? 'Không tìm được bản đầy đủ phát được cho bài này. Xem “Chẩn đoán luồng” trong trình phát để biết lý do.'
              : 'No full-length source could play this track. Check Stream Diagnostics in the player.'
        );
        return 'failed';
      }

      playbackStartedTokenRef.current = token;
      handledPlaybackErrorTokenRef.current = -1;
      if (played.isPreview) {
        showToast(
          vi
            ? 'Không tìm được bản đầy đủ — đang phát bản preview 30 giây (Apple)'
            : 'Full track unavailable — playing 30s Apple preview'
        );
      }

      if(!continuation)recordPlayback(track,played,startAtSec,deviceOnly);
      else if(playLogRef.current)playLogRef.current.lastPos=startAtSec;
      // A web import is memory-only. Let a later reattachment of the exact
      // recording resume this cursor; never authorize a filename match.
      if(Platform.OS==='web'&&isLocalTrack(track)&&track.localIdentity&&
          prefsRef.current.resumeQueue&&!isPlaybackForgotten()){
        void LocalLibrary.attest([track]).catch(()=>{
          if(isCurrent()&&prefsRef.current.resumeQueue)showToast(prefsRef.current.language==='vi'?
            'Chưa xác nhận được tệp để nghe tiếp.':'Could not verify this file for resume.');
        });
      }
      return 'started';
      }finally{
        if(pendingStart.current?.token===token)pendingStart.current=undefined;
        if(pendingSetAudio.current?.token===token)pendingSetAudio.current=undefined;
        releaseOutput();signal?.removeEventListener('abort',abortPending);
      }
    },
    [showToast]
  );

  /** Offline, a swipe / skip lands only on songs that can play without the network */
  const playableNow = useCallback(
    (t: Track) =>
      t.savedAlbumAt!==undefined ? samePinnedCopy(t,downloadsRef.current[t.id]) :
      isOnlineRef.current ||
      privateDeviceTrack(t) ||
      !!matchingDownload(t,downloadsRef.current) ||
      t.source === 'synth' ||
      !!t.synthPreset,
    []
  );

  const editedRounds=useRef(new WeakMap<readonly Track[],ShuffleRound>());
  const round=useMemo(()=>{
    if(!shuffle || !queue[queueIndex] || journey)return;
    const edited=editedRounds.current.get(queue);
    if(edited?.at===queueIndex && roundRef.current?.queue!==queue)return edited;
    return reconcileRound(roundRef.current,queue,queueIndex);
  },[shuffle,queue,queueIndex,journey]);
  useLayoutEffect(()=>{roundRef.current=round;editedRounds.current.delete(queue)},[round,queue]);
  // Queue, Home, crossfade and transport share one order. Never draw a new
  // random song on a render, network change or a failed decoder attempt.
  const listeningOrder=useMemo(()=>{
    const slots=round?.pending ?? queue.map((_,i)=>i).slice(queueIndex+1);
    const eligible=(i:number)=>{
      const t=queue[i];
      if(!t || isBlacklisted(t,prefs.blacklist) || !playableNow(t))return false;
      if(journey && i>=journey.start){
        if(i>=journey.start+journey.total)return journey.end!=='stop';
        return currentJourneySource(t,downloads,journey.source);
      }
      return true;
    };
    const ready=slots.filter(eligible);
    if(!ready.length && repeatMode==='ALL' && !journey){
      const wrap=round?nextRoundSlot(round,eligible,true):queue.findIndex((_,i)=>eligible(i));
      if(wrap>=0)ready.push(wrap);
    }
    return ready;
  },[queue,queueIndex,round,journey,downloads,isOnline,prefs.blacklist,playableNow,repeatMode]);

  const nextForFade=useRef(listeningOrder[0]);
  useLayoutEffect(()=>{nextForFade.current=listeningOrder[0]},[listeningOrder]);

  /** The actual playlist the listener opened, not another list containing the same IDs. */
  const markPlaylistPlayed = useCallback((queue: Track[],playlistId?:string) => {
    setPlaylists((prev) => {
      const hit=prev.findIndex(pl=>playlistId?pl.id===playlistId:pl.tracks===queue);
      if (hit < 0) return prev;
      const now = Date.now();
      const pl = prev[hit];
      if (pl.lastPlayedAt && now - pl.lastPlayedAt < 60_000) return prev;
      const next = [...prev];
      next[hit] = { ...pl, lastPlayedAt: now };
      void commitPlaylistChange(prev,next);
      return next;
    });
  }, []);

  useEffect(()=>{void refreshShelf();if(Platform.OS==='web')return watchSavedRemoval()},[]);
  const snapshotForSave=useCallback(():Capture|null=>{
    const queue=queueRef.current,index=queueIndexRef.current,t=currentTrackRef.current;
    if(!t||sessionBusy.current||!queue[index]||!samePlaybackRecording(queue[index],t))return null;
    return {queue,index,positionSec:t.isLive?0:PlaybackClock.get(),shuffle:shuffleRef.current,
      repeat:repeatRef.current,paused:!isPlayingLyricRef.current,stopAfterQueue:stopAfterQueue.current,look:sessionLook()};
  },[]);
  const warnSave=useCallback((e:unknown)=>{
    const vi=prefsRef.current.language==='vi';
    showToast(e instanceof Error&&e.message==='review'?
      (vi?'Không tự cất được toàn bộ hàng chờ. Hãy dùng Cất phiên trước khi đổi.':'Queue needs review. Save manually before switching.'):
      (vi?'Chưa lưu được mốc nghe. Kiểm tra Phiên đã cất.':'Could not save progress. Check Saved sessions.'));
  },[showToast]);
  const playTrack = useCallback(
    async (track: Track, newQueue?: Track[], startAtSec = 0, signal?:AbortSignal,playlistId?:string,intent?:'collection'|'quick'): Promise<PlayTrackOutcome> => {
      if(signal?.aborted)return 'superseded';
      const intentId=++replacementIntent.current;
      checkingDevicePick.current?.abort();
      // Exact Search uses a provisional decoder like a link, but it is
      // still the listener's explicit collection and inherits its Space.
      const captureQueuePolicy=!signal||intent==='collection';
      triggerHaptic('light');
      const asked = track;
      // offline in a mixed list: an online-only song can't start — take the next one that can
      if (!playableNow(track)) {
        if(track.exactAppleRecording){
          showToast(prefsRef.current.language==='vi'?'Cần có mạng để nghe thử đúng bản thu này.':
            'Connect to listen to a preview of this exact recording.');
          return 'blocked';
        }
        if(track.savedAlbumAt!==undefined||intent==='quick'||intent==='collection'){
          const vi=prefsRef.current.language==='vi';
          showToast(track.savedAlbumAt!==undefined?(vi?'Bản tải này không còn trên máy.':'This download is no longer available.'):
            (vi?'Bản này chưa phát được trên máy.':'This recording is unavailable on this device.'));
          return 'blocked';
        }
        const list = newQueue && newQueue.length ? newQueue : queueRef.current;
        const occurrence=playbackOccurrence(list,track);
        const at=occurrence>=0?occurrence:-1;
        const order = at<0?list:[...list.slice(at + 1), ...list.slice(0, at)];
        const alt = order.find(playableNow);
        const vi = prefsRef.current.language === 'vi';
        if (!alt) {
          showToast(
            vi
              ? 'Đang ngoại tuyến — bài này cần mạng. Hãy tải về để nghe offline.'
              : 'You’re offline — this song needs the internet. Download it to play offline.'
          );
          return 'blocked';
        }
        showToast(
          vi ? 'Đang ngoại tuyến — phát bài có sẵn trên máy' : 'Offline — playing a saved song'
        );
        track = alt;
      }
      const replacing=!!newQueue?.length&&newQueue!==queueRef.current;
      const previousQueue=queueRef.current;
      const capture=replacing?snapshotForSave():null;
      const previous=capture&&frameRef.current.queue===capture.queue&&frameRef.current.journey?
        {...capture,queue:retireFuture(capture.queue,frameRef.current.journey)}:capture;
      let discard=false;
      if(previous&&prefsRef.current.resumeQueue&&currentShelf()?.autoKeep&&!isPlaybackForgotten()){
        const range=inspect(previous.queue,previous.index);
        if(range.outside||range.omitted||range.blocked){
          // A toast after starting B is too late. This decision belongs to
          // this exact live owner; a link cancelled while waiting never plays.
          const vi=prefsRef.current.language==='vi',epoch=transportEpoch.current,token=playTokenRef.current;
          const engine=audioEngine.sessionEpoch(),book=currentShelf();
          const reason=range.blocked?(vi?'Bài hiện tại không thể cất.':'The current track cannot be saved.'):
            (vi?'Không tự cất một phần. Có thể cất ':'No automatic trimming. You can manually save ')+range.count+
            (vi?' bài · Dòng ':' tracks · Rows ')+(range.start+1)+'–'+range.end+'/'+previous.queue.length+
            (range.omitted?(vi?' · Không hỗ trợ ':' · Unsupported ')+range.omitted:'');
          const question=vi?'Chuyển không cất?':'Switch without saving?';
          const detail=reason+(vi?' Hủy để dùng Hàng chờ → Cất phiên.':' Cancel to use Queue → Save session.');
          discard=Platform.OS==='web'?typeof window!=='undefined'&&window.confirm(detail+'\n\n'+question):
            await new Promise<boolean>(resolve=>Alert.alert(question,detail,[
              {text:vi?'Hủy':'Cancel',style:'cancel',onPress:()=>resolve(false)},
              {text:vi?'Chuyển không cất':'Switch without saving',onPress:()=>resolve(true)}],
              {cancelable:true,onDismiss:()=>resolve(false)}));
          if(!discard||signal?.aborted||intentId!==replacementIntent.current||epoch!==transportEpoch.current||
            token!==playTokenRef.current||engine!==audioEngine.sessionEpoch()||queueRef.current!==previousQueue||
            queueIndexRef.current!==previous.index||currentShelf()!==book)return 'superseded';
        }
      }
      // Resolve a quick pick before publishing a new queue. A disappeared
      // file must not displace the listener's queue, even if it vanished
      // during the long-queue confirmation above.
      let checkedFile:Awaited<ReturnType<typeof LocalLibrary.locate>>|undefined;
      if(intent==='quick'&&isLocalTrack(track)){
        const token=playTokenRef.current,epoch=transportEpoch.current;
        checkedFile=await LocalLibrary.locate(track,true).catch(()=>undefined);
        if(intentId!==replacementIntent.current||signal?.aborted||token!==playTokenRef.current||
          epoch!==transportEpoch.current)return 'superseded';
        if(!checkedFile?.uri){
          showToast(prefsRef.current.language==='vi'?'Không tìm thấy tệp trên máy.':'File no longer available.');
          return 'blocked';
        }
      }
      const record=matchingDownload(track,downloadsRef.current);
      let checked:CheckedLocalMedia|undefined;
      // Library picked an exact, saved copy, while the old player's queue and
      // decoder still belong to the listener. Check the new decoder silently.
      // A failed check is not a queue switch and cannot start a remote fallback.
      if(intent==='collection'&&startAtSec===0&&record&&devicePlaybackOnly(track,isOnlineRef.current)&&!isLocalTrack(track)){
        const token=playTokenRef.current,epoch=transportEpoch.current,engine=audioEngine.sessionEpoch();
        const active=checkingDevicePick.current=new AbortController();
        const cancel=()=>active.abort();
        signal?.addEventListener('abort',cancel,{once:true});
        if(signal?.aborted)cancel();
        const current=()=>!active.signal.aborted&&intentId===replacementIntent.current&&
          token===playTokenRef.current&&epoch===transportEpoch.current&&engine===audioEngine.sessionEpoch()&&
          previousQueue===queueRef.current&&!isBlacklisted(track,prefsRef.current.blacklist)&&
          record.localUri===matchingDownload(track,downloadsRef.current)?.localUri&&
          sameAudio(record,matchingDownload(track,downloadsRef.current))&&
          devicePlaybackOnly(track,isOnlineRef.current);
        try{
          const stream=await resolveSessionSource(track,'device',record.localUri);
          if(!current())return 'superseded';
          const candidate=stream?await audioEngine.stageSession(stream,track,0,active.signal).catch(()=>undefined):undefined;
          if(!current()){
            if(candidate&&typeof candidate!=='string')candidate.dispose();
            return 'superseded';
          }
          if(!candidate||typeof candidate==='string'){
            const vi=prefsRef.current.language==='vi';
            showToast(currentTrackRef.current?
              (vi?'Không thể đọc bản tải này. Bài đang nghe vẫn giữ nguyên.':'This download can’t be read. Your current track is unchanged.'):
              (vi?'Không thể đọc bản tải này. Kiểm tra tệp hoặc tải lại.':'This download can’t be read. Check the file or download it again.'));
            return 'blocked';
          }
          checked={media:candidate,adopted:false};
        }finally{
          signal?.removeEventListener('abort',cancel);
          if(checkingDevicePick.current===active)checkingDevicePick.current=undefined;
        }
      }
      try{
      const latest=checked&&previous?snapshotForSave():undefined;
      const handoff=latest&&previous?{...previous,positionSec:latest.positionSec,paused:latest.paused}:previous;
      const finish=!discard&&handoff&&(intent||signal||playlistId)?planReplacement(handoff,prefsRef.current.resumeQueue):undefined;
      // A cancellable link is provisional until audio actually starts. Don't write a stale
      // queue/recent-playlist record or open the player simply because lookup succeeded.
      if(signal){
        const result=await internalStartTrack(track,track===asked&&!track.isLive?startAtSec:0,false,false,signal,intent==='quick',{file:checkedFile,download:checked});
        if(result!=='started'||signal.aborted)return result==='started'?'superseded':result==='missing-local'?'failed':result;
      }
      if (newQueue && newQueue.length > 0) {
        const idx=playbackOccurrence(newQueue,track);
        markPlaylistPlayed(newQueue,playlistId);
        if (newQueue !== queueRef.current) {
          // Only an inbound link bypasses the Space's queue-end rule.
          stopAfterQueue.current=captureQueuePolicy && queuePolicy(currentSpace());
          notifyQueueReplacement();
        }
        const rows=newQueue===queueRef.current ? newQueue : newQueue.map(t=>entry(t,playlistId));
        setQueue(idx>=0 ? rows : [entry(track,playlistId),...rows]);
        setQueueIndex(idx >= 0 ? idx : 0);
      } else {
        const existingIdx=playbackOccurrence(queueRef.current,track);
        if (existingIdx >= 0) {
          setQueueIndex(existingIdx);
        } else {
          if(!queueRef.current.length)stopAfterQueue.current=captureQueuePolicy && queuePolicy(currentSpace());
          const nextQ = [entry(track), ...queueRef.current];
          setQueue(nextQ);
          setQueueIndex(0);
        }
      }
      if (prefsRef.current.openPlayerOnPlay) setIsPlayerOpen(true);
      // a start position (Home's "Tiếp tục nghe") only for the song asked for, never a stand-in
      const outcome=signal?'started':await internalStartTrack(track, track === asked && !track.isLive ? startAtSec : 0,false,false,undefined,intent==='quick',{file:checkedFile,download:checked});
      if(outcome==='started'&&finish)void finish(prefsRef.current.resumeQueue).catch(warnSave);
      return outcome==='missing-local'?'failed':outcome;
      }finally{
        if(checked&&!checked.adopted)checked.media.dispose();
      }
    },
    [internalStartTrack, markPlaylistPlayed, playableNow, showToast,snapshotForSave,warnSave]
  );

  const canOfferSimilar=useCallback((seed:Track|undefined)=>
    !!seed&&!stopAfterQueue.current&&prefsRef.current.autoPlaySimilar&&
      !devicePlaybackOnly(seed,isOnlineRef.current),[]);
  const advance = useCallback((source:Departure) => {
    triggerHaptic('light');
    let q = queueRef.current;
    const owner=frameRef.current;
    let closingOwner:JourneyFrame|undefined;
    if(owner.queue===q&&owner.journey&&!journeyEnabledNow()){
      // Do not take an extra AI step if the network or master switch
      // changed during the final second of the current recording.
      const restored=closeJourney(owner,'disabled');
      setQueueState(previous=>previous===owner?restored:previous);
      closingOwner=owner;
      q=restored.queue;
    }
    const ownsQueue=()=>frameRef.current.queue===q || frameRef.current===closingOwner;
    const pendingFailure = pendingPlaybackFailureRef.current;
    pendingPlaybackFailureRef.current = null;
    if (q.length === 0) {
      if (pendingFailure) {
        if (AppState.currentState !== 'background') showToast(prefsRef.current.language === 'vi' ? `Không phát được “${pendingFailure.title}”` : `Couldn't play “${pendingFailure.title}”`);
        if (AppState.currentState === 'background' && prefsRef.current.trackBanner) {
          const shownFor = playTokenRef.current;
          setTimeout(() => {
            if (AppState.currentState === 'background' && shownFor === playTokenRef.current && !queueRef.current.length)
              void showPlaybackSkipNotification(pendingFailure, null, prefsRef.current);
          }, 1_500);
        }
      }
      return;
    }

    const active=frameRef.current.queue===q?frameRef.current.journey:undefined;
    const last=active?active.start+active.total-1:-1;
    const stopAtEnd=!!active&&active.end==='stop'&&source!=='skip';
    const seconds=durationMeasured.current || currentTrackRef.current?.durationSec || 0;
    const early=seconds>0&&PlaybackClock.get()<seconds/2&&playbackStartedTokenRef.current===playTokenRef.current;
    const move=(to:number|undefined,why:Departure)=>{
      if(!active){if(to!==undefined)setQueueIndex(to);return}
      setQueueState(prev=>{
        if(prev.queue!==q)return prev;
        if(prev.journey?.id===active.id)return journeyStep(prev,to,why,early);
        // The first item back in the original tail can fail as well. Keep
        // following the same queue, without fabricating another recap.
        return prev.journeyEnd?.id===active.id&&to!==undefined&&to>last?
          {...prev,queueIndex:to}:prev;
      });
    };
    const finish=(why:Departure)=>{
      if(!active)return;
      move(undefined,why);
      audioEngine.pause();setIsPlaying(false);
      if(why==='finish'){audioEngine.seekTo(0);setPositionSec(0)}
    };
    const attempted = new Set<number>();
    if (pendingFailure) attempted.add(queueIndexRef.current);
    const isEligible = (index: number) => {
      const track = q[index];
      if(stopAtEnd&&index>last)return false;
      return !!track && !attempted.has(index) && !isBlacklisted(track, prefsRef.current.blacklist) && playableNow(track)&&
        (!active||index<active.start||index>last||currentJourneySource(track,downloadsRef.current,active.source));
    };
    let deck=shuffleRef.current&&!active?reconcileRound(roundRef.current,q,queueIndexRef.current):undefined;
    const findNext = (from: number): number => {
      if(deck)return nextRoundSlot(deck,isEligible,repeatRef.current==='ALL');
      for (let offset = 1; offset <= q.length; offset++) {
        let index = from + offset;
        if (index >= q.length) {
          if (repeatRef.current !== 'ALL') return -1;
          index %= q.length;
        }
        if (isEligible(index)) return index;
      }
      return -1;
    };
    const reportSkipped = (failed: Track, next: Track | null) => {
      const vi = prefsRef.current.language === 'vi';
      if (AppState.currentState !== 'background') {
        showToast(next
          ? (vi ? `Không phát được “${failed.title}” · đang chuyển sang bài tiếp theo` : `Couldn't play “${failed.title}” · skipping to the next track`)
          : (vi ? `Không phát được “${failed.title}” · không còn bài tiếp theo khả dụng` : `Couldn't play “${failed.title}” · no playable track remains`));
      }
      if (AppState.currentState === 'background' && prefsRef.current.trackBanner) {
        // The ordinary now-playing banner settles first. Never replace a newer
        // song's banner with a late warning from a run the listener left.
        const shownFor = playTokenRef.current;
        setTimeout(() => {
          const current = currentTrackRef.current;
          if (AppState.currentState === 'background' && shownFor === playTokenRef.current &&
              (!next || (current && samePlaybackRecording(current, next) && isPlayingLyricRef.current))) {
            void showPlaybackSkipNotification(failed, next, prefsRef.current);
          }
        }, 1_500);
      }
    };
    const continueOnline=(seed:Track|undefined)=>{
      if(!seed||!canOfferSimilar(seed))return false;
      const start=continueWithSimilarRef.current;
      if(!start)return false;
      start(seed);
      return true;
    };
    const startIndex = (index: number, firstFailure?: Track): void => {
      if (!q[index] || attempted.has(index)) return;
      attempted.add(index);
      const from=queueIndexRef.current;
      if(!isOnlineRef.current && !shuffleRef.current && repeatRef.current==='OFF' && index>from+1){
        const prefs=prefsRef.current;
        const waiting=q.slice(from+1,index).filter(track=>!playableNow(track)&&!isBlacklisted(track,prefs.blacklist));
        if(waiting.length){
          const networkRows=new Set(waiting);
          setOfflineQueueRecovery(old=>recordOfflineAdvance(old,q,from,index,track=>networkRows.has(track)));
        }
      }
      if(deck){
        deck=selectSlot(deck,index,repeatRef.current==='ALL');
        roundRef.current=deck;
      }
      move(index,firstFailure?'error':source);
      const beforeToken = playTokenRef.current;
      const owned=!!active&&index>=active.start&&index<=last;
      void internalStartTrack(q[index], 0, false, true,undefined,false,undefined,owned).then((result) => {
        const action=queueStartAction(result,beforeToken,playTokenRef.current,ownsQueue());
        if (action==='ignore') return;
        if (action==='started') {
          if (firstFailure) reportSkipped(firstFailure, q[index]);
          return;
        }
        const failed = firstFailure || q[index];
        const following = findNext(index);
        if (following >= 0) {
          startIndex(following, failed);
          return;
        }
        reportSkipped(failed, null);
        if(active){finish('error');return}
        if(!continueOnline(failed)){
          audioEngine.pause();
          setIsPlaying(false);
        }
      }).catch(() => {
        if (playTokenRef.current === beforeToken+1 && ownsQueue()){reportSkipped(firstFailure || q[index], null);finish('error')}
      });
    };

    const nextIdx = findNext(queueIndexRef.current);
    if (nextIdx >= 0) {
      startIndex(nextIdx, pendingFailure || undefined);
    } else if(active){
      if(pendingFailure)reportSkipped(pendingFailure,null);
      finish(source);
    } else {
      if (pendingFailure) reportSkipped(pendingFailure, null);
      if(!continueOnline(q[queueIndexRef.current]||q[q.length-1])){
        if(source==='skip' && !pendingFailure){
          showToast(prefsRef.current.language==='vi'?'Không còn bài tiếp theo có thể phát.':'No playable tracks left.');
          return;
        }
        audioEngine.pause();
        setIsPlaying(false);
      }
    }
  }, [internalStartTrack, playableNow, showToast,canOfferSimilar]);
  const playNext=useCallback(()=>advance('skip'),[advance]);
  const stopJukebox=useCallback((resume:boolean,pos?:number,keepBoundary=false)=>{
    renderJukebox.current?.abort();
    const run=jukebox.current;
    if(!run)return;
    const at=pos??PlaybackClock.get(), q=queueRef.current, index=queueIndexRef.current;
    const exact=q[index]===run.tracks[run.row];
    const source=run.media[run.row];
    jukebox.current=undefined;
    setJukeboxLiveState(undefined);
    audioEngine.stop();
    if(exact && resume && run.started){
      const pick=q[index], copy=matchingDownload(pick,downloadsRef.current);
      // Never substitute a web edition for a disappearing download.
      if(!isLocalTrack(pick)&&(!copy||copy.localUri!==source.url)){
        setResolvedStream(null);setIsPlaying(false);setIsBuffering(false);resumeAtRef.current=at;
        return;
      }
      const exactTrack=copy&&!isLocalTrack(pick)?{...pick,savedAlbumAt:copy.downloadedAt}:pick;
      void internalStartTrack(exactTrack,at,false,false,undefined,isLocalTrack(pick),undefined,false,true,true,keepBoundary);
    } else {
      const stoppedToken=++playTokenRef.current;
      if(exact&&keepBoundary&&isLocalTrack(q[index]))
        originalBoundary.current={token:stoppedToken,paused:{row:q[index],uri:source.url}};
      else if(exact&&keepBoundary){
        const copy=matchingDownload(q[index],downloadsRef.current);
        if(copy?.localUri===source.url)originalBoundary.current={token:stoppedToken,
          paused:{row:q[index],uri:source.url,savedAt:copy.downloadedAt}};
      }
      setResolvedStream(null);setIsPlaying(false);setIsBuffering(false);
      resumeAtRef.current=exact?at:0;
    }
  },[internalStartTrack]);
  const skipJukeboxPair=useCallback(()=>stopJukebox(isPlayingLyricRef.current,undefined,true),[stopJukebox]);
  // Changed settings/downloads/occurrences retire the rendered future, not
  // the active listening row. Resume that exact source at its local position.
  useLayoutEffect(()=>{
    const run=jukebox.current;
    if(run&&(run.queue!==queue||!sameQueueAudio(run.tracks,run.downloads,downloads)||run.setting!==prefs.jukeboxMode||run.normal!==prefs.normalizeVolume||
        run.tracks.some((t,i)=>!localForJukebox(t)||(prefs.lyricsOffsets?.[t.id]??0)/1000!==run.offsets[i])||
        !jukeboxEnabled()))stopJukebox(isPlayingLyricRef.current);
  },[queue,downloads,prefs.jukeboxMode,prefs.bitPerfect,prefs.normalizeVolume,prefs.musicVideo,prefs.videoAudio,
    prefs.blacklist,prefs.lyricsOffsets,shuffle,repeatMode,sleepActive,sleepEndOfTrack,journey,stopJukebox]);
  const continueWithSimilarRef = useRef<((seed: Track) => void) | null>(null);
  /** play token of the song whose crossfade has already started */
  const crossfadeFiredRef = useRef(-1);

  function seekOriginalIfNeeded(sec:number){
    const room=jukebox.current;
    if(!room)return false;
    const {timeline:{spans,rate}}=room,s=spans[room.row];
    if(sec>=(s.publish-s.start+s.inFrame)/rate&&sec<s.outFrame/rate)return false;
    stopJukebox(isPlayingLyricRef.current,sec);
    setPositionSec(sec);
    return true;
  }
  const playPrevious = useCallback((mode?: 'skip') => {
    transportEpoch.current++;
    triggerHaptic('light');
    if (mode !== 'skip' && PlaybackClock.get() > 3.5 && !currentTrackRef.current?.isLive) {
      if(seekOriginalIfNeeded(0))return;
      if (!audioEngine.hasActiveSource()) resumeAtRef.current = 0;
      audioEngine.seekTo(0);
      setPositionSec(0);
      return;
    }
    const q = queueRef.current;
    if (q.length === 0) return;
    const eligible=(i:number)=>!!q[i] && playableNow(q[i]) && !isBlacklisted(q[i],prefsRef.current.blacklist);
    let prevIdx=queueIndexRef.current;
    if(shuffleRef.current && !frameRef.current.journey){
      const back=backOne(reconcileRound(roundRef.current,q,prevIdx),eligible);
      if(!back){
        if(seekOriginalIfNeeded(0))return;
        audioEngine.seekTo(0);setPositionSec(0);return;
      }
      roundRef.current=back;
      prevIdx=back.at;
    }else{
      for(let n=0;n<q.length;n++){
        prevIdx=prevIdx>0?prevIdx-1:q.length-1;
        if(eligible(prevIdx))break;
      }
      if(!eligible(prevIdx))return;
    }
    setQueueIndex(prevIdx);
    internalStartTrack(q[prevIdx]);
  }, [internalStartTrack, playableNow]);

  // Subscribe to AudioEngine playback updates & Lock Screen remote commands
  useEffect(() => {
    audioEngine.onRemoteAction((action) => {
      if (action === 'next') playNext();
      else if (action === 'prev') playPrevious();
    });

    const unsub = audioEngine.onStatus((st) => {
      if(st.isPlaying&&MvCache.progress())MvCache.cancelReview();
      const room=jukebox.current;
      if(st.jukeboxRow!==undefined&&room){
        if(room.started&&st.error){stopJukebox(st.isPlaying);return}
        if(room.queue!==queueRef.current||!sameQueueAudio(room.tracks,room.downloads,downloadsRef.current)||!jukeboxEnabled()||
           room.owner!==playTokenRef.current||queueIndexRef.current!==room.index+room.row){
          stopJukebox(isPlayingLyricRef.current);
          return;
        }
        const row=st.jukeboxRow;
        if(row!==room.row){
          const index=room.index+row,target=room.tracks[row];
          if(row<=room.row||!target||queueRef.current[index]!==target||isBlacklisted(target,prefsRef.current.blacklist)){
            stopJukebox(false);
            return;
          }
          flushListenTime();playLogRef.current=null;
          room.row=row;room.owner=++playTokenRef.current;
          playbackStartedTokenRef.current=room.owner;handledPlaybackErrorTokenRef.current=-1;
          const next=downloadedView(target,downloadsRef.current,false);
          const view={...next,artworkUrl:deviceArtwork(next)};
          currentTrackRef.current=view;queueIndexRef.current=index;
          isPlayingLyricRef.current=st.isPlaying;
          setQueueIndex(index);setCurrentTrack(view);setResolvedStream(room.media[row]);
          setDurationSec(st.durationSec);setPositionSec(st.currentTimeSec);
          audioEngine.publishJukeboxTrack(view);
          recordPlayback(view,room.media[row],st.currentTimeSec,true);
        }
      }
      setIsPlaying(st.isPlaying);
      setIsBuffering(st.isBuffering);
      setPositionSec(st.currentTimeSec);
      if (st.durationSec > 0 && Number.isFinite(st.durationSec) && !currentTrackRef.current?.isLive)
        setDurationSec(st.durationSec);
      trackListeningRef.current?.(st.currentTimeSec, st.durationSec, st.isPlaying);

      // Crossfade: start the next song while this one is still playing — except between
      // consecutive songs of the same album (live sets, DJ mixes, concept albums stay gapless)
      const cf = prefsRef.current.bitPerfect || audioEngine.isJukebox() ||
        originalBoundary.current?.token===playTokenRef.current ||
        (jukeboxEnabled()&&prefsRef.current.jukeboxFallback!=='crossfade'&&
          localForJukebox(currentTrackRef.current??undefined)&&localForJukebox(queueRef.current[queueIndexRef.current+1])) ? 0 : prefsRef.current.crossfadeSec || 0;
      const cur = currentTrackRef.current;
      if (
        cf > 0 && onlyScheduled.current!==playTokenRef.current &&
        !(frameRef.current.journey?.remaining.length===0&&
          (frameRef.current.journey.end==='stop'||!frameRef.current.journey.tail.length)) &&
        st.isPlaying &&
        cur &&
        !cur.isLive &&
        !isLyricsEditorActive(cur.id) && !repeatingPassage() &&
        st.durationSec > cf * 2 + 5 &&
        st.currentTimeSec >= st.durationSec - cf - 0.4 &&
        crossfadeFiredRef.current !== playTokenRef.current &&
        repeatRef.current !== 'ONE' &&
        !sleepEndTrackRef.current
      ) {
        const at=queueIndexRef.current, q=queueRef.current;
        const next=nextForFade.current;
        const upcoming=q[next];
        // Let the final tail finish intact, even when similar tracks may
        // need an online lookup or every remaining download is missing.
        if(upcoming && next!==at && playableNow(upcoming) && !isBlacklisted(upcoming,prefsRef.current.blacklist)){
          crossfadeFiredRef.current=playTokenRef.current;
          if(!continuesAlbum(cur,upcoming)){
            audioEngine.beginCrossfade(cf,prefsRef.current.crossfadeCurve);
            advance('finish');
            return;
          }
        }
      }

      const failedTrack = currentTrackRef.current;
      const playToken = playTokenRef.current;
      if (
        st.error && failedTrack &&
        playbackStartedTokenRef.current === playToken &&
        handledPlaybackErrorTokenRef.current !== playToken
      ) {
        handledPlaybackErrorTokenRef.current = playToken;
        if (onlyScheduled.current===playToken){
          audioEngine.pause();setIsPlaying(false);setResolvedStream(null);
          resumeAtRef.current=0;
          showToast(prefsRef.current.language==='vi'?'Bản thu theo lịch đã ngắt. Không chuyển bài.':'Scheduled audio interrupted. No other song started.');
          return;
        }
        if (automaticAction(repeatRef.current, 'error') === 'hold') {
          audioEngine.pause();
          setIsPlaying(false);
          setResolvedStream(null);
          resumeAtRef.current = 0;
          showToast(prefsRef.current.language === 'vi'
            ? 'Không phát được bài đang lặp. Nhấn Phát để thử lại.'
            : 'Could not repeat this track. Press Play to retry.');
          return;
        }
        pendingPlaybackFailureRef.current = failedTrack;
        advance('error');
        return;
      }

      if (st.didJustFinish) {
        if(originalBoundary.current?.token===playTokenRef.current)originalBoundary.current=undefined;
        if(room&&jukebox.current===room){
          jukebox.current=undefined;setJukeboxLiveState(undefined);setResolvedStream(null);
          resumeAtRef.current=0;
          // At the end of C, Play must reopen C, not replay A from a now
          // ended aggregate file that happens to still own the decoder.
          audioEngine.stop();
        }
        if (sleepEndTrackRef.current) {
          sleepRevision.current++;
          sleepStops.current++;
          sleepEndTrackRef.current=false;
          setSleepEndOfTrack(false);
          sleepEndAtRef.current = null;
          SleepClock.set(null);
          setSleepActive(false);
          audioEngine.pause();
          setTimeout(() => audioEngine.setSleepFade(1), 400);
          showToast(
            prefsRef.current.language === 'vi'
              ? 'Đã dừng nhạc theo hẹn giờ cuối bài'
              : 'Sleep timer: paused at the end of the track'
          );
          return;
        }
        const timingTrack = currentTrackRef.current;
        if (timingTrack && isLyricsEditorActive(timingTrack.id)) {
          const end = st.durationSec > 0 ? st.durationSec : timingTrack.durationSec || 0;
          audioEngine.pause();
          // Retain the edited track at the real end. Rewinding/playing again is a user action.
          setPositionSec(Math.max(0, end));
          setIsPlaying(false);
          if (lyricsEndHoldTokenRef.current !== playTokenRef.current) {
            lyricsEndHoldTokenRef.current = playTokenRef.current;
            showToast(prefsRef.current.language === 'vi'
              ? 'Đã giữ trình sửa lời ở cuối bài để bạn tiếp tục chỉnh sửa'
              : 'Kept the lyrics editor on this track so you can continue editing');
          }
          return;
        }
        if(onlyScheduled.current===playTokenRef.current){
          audioEngine.pause();setIsPlaying(false);
          audioEngine.seekTo(0);setPositionSec(0);
          return;
        }
        if (automaticAction(repeatRef.current, 'finish') === 'restart') {
          audioEngine.seekTo(0);
          audioEngine.play();
        } else {
          advance('finish');
        }
      }
    });
    return unsub;
  }, [advance, playNext, playPrevious, showToast,stopJukebox,flushListenTime,recordPlayback]);

  // Scrobble accounting + next-track preload, driven by playback status
  const habitsActive=!!prefs.homeLayout?.habits && !prefs.homeLayout.hidden.includes('quick') &&
    !prefs.homeLayout.folded.includes('quick') && !prefs.homeLayout.hidden.includes('resume') &&
    !prefs.homeLayout.folded.includes('resume') && prefs.homeLayout.showSessions!==false;
  useEffect(()=>{wiredResume.prune(habitsActive,history)},[habitsActive,history]);
  useEffect(()=>{if(prefsReady && !prefs.homeLayout?.habits)clearFoldDays()},[prefsReady,prefs.homeLayout?.habits]);
  const trackListeningRef = useRef<((pos: number, dur: number, playing: boolean) => void) | null>(
    null
  );
  trackListeningRef.current = (pos, dur, playing) => {
    const sk = skipSegsRef.current;
    if (playing && sk.segs.length && sk.trackId === currentTrackRef.current?.id) {
      const seg = segmentAt(sk.segs, pos);
      if (seg && sk.skipped !== seg[0]) {
        sk.skipped = seg[0];
        const total0 = dur > 0 ? dur : currentTrackRef.current?.durationSec || 0;
        const target = total0 > 0 ? Math.min(seg[1], total0 - 0.25) : seg[1];
        setPositionSec(target);
        audioEngine.seekTo(target);
        showToast(
          prefsRef.current.language === 'vi'
            ? `Đã bỏ qua ${Math.round(seg[1] - seg[0])} giây không phải nhạc`
            : `Skipped ${Math.round(seg[1] - seg[0])}s of non-music`
        );
      }
    }
    const log = playLogRef.current;
    if (!log) return;
    const delta = pos - log.lastPos;
    log.lastPos = pos;
    // count only real forward progress (seeks jump by more than a few seconds)
    if (playing && delta > 0 && delta < 3) {
      log.listened += delta;
      if(habitsActive){
        const owner=activeSavedId();
        if(owner){
          const output=AudioOutput.snapshot();
          wiredResume.progress(owner,origin(queueRef.current[queueIndexRef.current])?.key,log.eventId,delta,
            wired(confirmedOutput(),output.supported,output.route?.outputs));
        }
      }
    }
    if (log.listened - (log.flushed || 0) >= 15) flushListenTime();
    const total = dur > 0 ? dur : log.track.durationSec;
    if (!devicePlaybackOnly(log.track,isOnlineRef.current) && !log.scrobbled && Scrobbler.qualifies(total, log.listened)) {
      log.scrobbled = true;
      Scrobbler.scrobble({ ...log.track, durationSec: Math.round(total) }, log.startedAt).catch(
        () => undefined
      );
    }
    // preload the next song once this one is well under way
    // Miu can still change a later slot. Don't warm a network stream that
    // may never be used or start the return tail for a stop-at-end set.
    if (!frameRef.current.journey && playing && log.listened > 20 && total > 0 && pos > Math.min(total * 0.5, total - 25)) {
      const q = queueRef.current;
      const nextTrack =
        !shuffleRef.current && repeatRef.current !== 'ONE'
          ? q[queueIndexRef.current + 1]
          : undefined;
      if (
        nextTrack &&
        !nextTrack.isLive && !nextTrack.exactAppleRecording &&
        !devicePlaybackOnly(nextTrack,isOnlineRef.current) && !privateDeviceTrack(log.track) &&
        !log.track.isLive &&
        preloadingRef.current !== nextTrack.id &&
        !downloadsRef.current[nextTrack.id]
      ) {
        preloadingRef.current = nextTrack.id;
        resolvePlayableStream(nextTrack, prefsRef.current, serversRef.current)
          .then(async (stream) => {
            if (!stream || stream.isPreview || stream.source === 'synth') return;
            if (StreamFileCache.needsLocalFile(stream.codec, stream.url)) {
              // iOS FLAC: download it now so the next song starts instantly from the cache
              await StreamFileCache.ensureLocal(
                stream.cacheKey || `${stream.source}-${nextTrack.id}`,
                stream.url,
                stream.headers,
                180000
              ).catch(() => undefined);
              return;
            }
            preloadRef.current = { track: nextTrack, stream, at: Date.now() };
          })
          .catch(() => undefined);
      }
    }
  };

  // The first append can come from Chat or a track menu before the player
  // has ever opened. Give the committed row a paused mini player and a
  // resumable cursor without starting audio or changing the user's screen.
  useEffect(()=>{
    const first=queue[queueIndex];
    if(!first||currentTrack||isPlaying||isBuffering||transfer.busy()||
        queueRef.current!==queue||currentTrackRef.current||audioEngine.hasActiveSource())return;
    resumeAtRef.current=0;
    setPositionSec(0);
    setDurationSec(first.durationSec||180);
    setCurrentTrack(first);
  },[queue,queueIndex,currentTrack,isPlaying,isBuffering,transfer,setPositionSec]);

  // Persist the playback session for "resume queue" (throttled)
  const [queueAppendOwner] = useState(createQueueAppendOwner);
  const pendingOrder=useRef<{
    after:Track[]; done:(r:QueueAppendStatus)=>void; checkpoint?:Promise<boolean>;
  }|undefined>(undefined);
  const lastSessionSaveRef = useRef(0);
  const saveSessionNow = useCallback((passive=false) => {
    if (transfer.busy() || shelfNeedsRecovery() || isPlaybackForgotten() || !hydratedRef.current || !prefsRef.current.resumeQueue) return;
    // A restart cannot inherit an active AI lease. Persist the exact head,
    // position and original unplayed manual tail, not pending insertions.
    const queue=retireFuture(queueRef.current,frameRef.current.queue===queueRef.current?frameRef.current.journey:undefined);
    const index = queueIndexRef.current;
    const track = currentTrackRef.current;
    // Link playback can start provisionally while the previous queue is still selected.
    if (queue.length && (!track || queue[index]?.id !== track.id)) return;
    lastSessionSaveRef.current = Date.now();
    // Time, seek and pagehide do not confer ownership over a different
    // queue saved by another tab. Do not re-create a forgotten primary.
    if(passive&&!StorageService.sameResumeOwner(queue,index))return;
    const snapshot=snapshotForSave();
    if(snapshot)void updateLinked({...snapshot,queue},prefsRef.current.resumeQueue).catch(warnSave);
    const playback={
      savedSessionId:activeSavedId(),queue,
      shuffleOrder:shuffleRef.current?packRound(roundRef.current,queue,index):undefined,
      index,
      positionSec: track && !track.isLive ? PlaybackClock.get() : 0,
      shuffle: shuffleRef.current,
      repeat: repeatRef.current,
      stopAfterQueue: stopAfterQueue.current || undefined,
      look:sessionLook(),
      savedAt: lastSessionSaveRef.current,
    };
    const order=pendingOrder.current;
    // Observe the actual live slots and the normal persisted projection.
    // An active set moves its unplayed seats at restart, so confirm the live
    // identities against the exact checkpoint, not the old live offsets.
    const live=queueRef.current;
    if(queueAppendOwner.needsCheckpoint(live)){
      void StorageService.checkpointSession(playback).then(
        saved=>queueAppendOwner.observe(live,saved),
        ()=>queueAppendOwner.observe(live,false));
    }else if(order&&order.after===queue&&!order.checkpoint){
      // Replace, never double, the normal save. This path verifies exact
      // bytes on the same primary before issuing a durable Chat receipt.
      order.checkpoint=StorageService.checkpointSession(playback).catch(()=>false);
    }else void StorageService.saveSession(playback);
  }, [transfer,snapshotForSave,warnSave,queueAppendOwner]);
  useEffect(()=>onManualSave(saveSessionNow),[saveSessionNow]);
  useEffect(() => {
    // Deliberate queue edits, mode changes and pauses are checkpoints.
    // Throttle clock reports, never a user's deletion or reordering.
    if(!prefsRef.current.resumeQueue||isPlaybackForgotten())queueAppendOwner.observe(queue);
    saveSessionNow();
  }, [queue, queueIndex, currentTrack, isPlaying, shuffle, repeatMode, prefs.resumeQueue, saveSessionNow, queueAppendOwner]);
  useEffect(()=>{
    const order=pendingOrder.current;
    if(!order)return;
    if(queue!==order.after)return order.done(order.checkpoint?'unknown':'not_applied');
    if(!prefsRef.current.resumeQueue)return order.done('applied'); // Session-only by listener choice.
    if(!order.checkpoint)return order.done('unknown');
    void order.checkpoint.then(saved=>order.done(saved?'applied':'unknown'));
  },[queue]);
  useEffect(() => {
    if (!prefs.resumeQueue) return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') saveSessionNow(true);
    });
    return () => sub.remove();
  }, [prefs.resumeQueue, saveSessionNow]);
  // while playing, the position is saved every ~10 s straight from the clock (no re-render)
  useEffect(() => {
    if (!isPlaying || !prefs.resumeQueue) return;
    return PlaybackClock.subscribe(() => {
      if (Date.now() - lastSessionSaveRef.current >= 10000) saveSessionNow(true);
    });
  }, [isPlaying, prefs.resumeQueue, saveSessionNow]);

  // Sleep Timer — counts against the wall clock (a throttled background timer can't drift it),
  // and the final 20 s fade the music out gently instead of cutting it mid-phrase
  useEffect(() => {
    if (!sleepActive) return;
    const FADE_SEC = Math.max(0, prefsRef.current.sleepFadeSec ?? 20);
    const tick = () => {
      const end = sleepEndAtRef.current;
      if (!end) return;
      const left = (end - Date.now()) / 1000;
      if (left <= 0) {
        transportEpoch.current++;
        sleepEndAtRef.current = null;
        sleepRevision.current++;
        sleepStops.current++;
        const pending=pendingStart.current;
        if(pending && pending.token===playTokenRef.current && playbackStartedTokenRef.current!==pending.token){
          ++playTokenRef.current;
          pendingStart.current=undefined;
          pending.release();
          renderJukebox.current?.abort();
          renderJukebox.current=undefined;
          jukebox.current=undefined;
          setJukeboxLiveState(undefined);
          audioEngine.stop();
          resumeAtRef.current=pending.offset;
          setResolvedStream(null);
          setIsBuffering(false);
        }else audioEngine.pause();
        setIsPlaying(false);
        SleepClock.set(null);
        setSleepActive(false);
        // restore the level once silent, so the next Play starts at the normal volume
        setTimeout(() => audioEngine.setSleepFade(1), 400);
        showToast(
          prefsRef.current.language === 'vi'
            ? 'Đã tắt nhạc theo hẹn giờ. Ngủ ngon nhé 🌙'
            : 'Sleep timer paused playback. Goodnight 🌙'
        );
        return;
      }
      audioEngine.setSleepFade(
        FADE_SEC > 0 && left < FADE_SEC ? Math.max(0.04, left / FADE_SEC) : 1
      );
      const secs = Math.ceil(left);
      SleepClock.set(secs);
    };
    // once a second (on the second boundary) for the countdown; 4× a second only inside the
    // fade, where the volume ramp needs the finer steps
    let timer: ReturnType<typeof setTimeout> | undefined;
    const loop = () => {
      tick();
      const end = sleepEndAtRef.current;
      if (!end) return;
      const left = end - Date.now();
      const inFade = left <= (FADE_SEC + 1) * 1000;
      timer = setTimeout(loop, inFade ? 250 : Math.max(50, (left % 1000 || 1000) + 5));
    };
    loop();
    return () => clearTimeout(timer);
  }, [sleepActive, showToast]);

  const cancelSetLoad=useCallback(()=>{
    const pending=pendingSetAudio.current;
    if(!pending||pending.token!==playTokenRef.current||playbackStartedTokenRef.current===pending.token)return false;
    pendingSetAudio.current=undefined;
    pending.release();++playTokenRef.current;
    resumeAtRef.current=Math.max(0,PlaybackClock.get());
    audioEngine.stop();
    setResolvedStream(null);setIsPlaying(false);setIsBuffering(false);
    return true;
  },[]);
  useEffect(()=>{
    if(!journey)cancelSetLoad();
  },[journey,cancelSetLoad]);
  const togglePlay = useCallback(() => {
    transportEpoch.current++;
    triggerHaptic('light');
    if (!currentTrack||cancelSetLoad()) return;
    if(renderJukebox.current){
      renderJukebox.current.abort();renderJukebox.current=undefined;
      ++playTokenRef.current;
      jukebox.current=undefined;audioEngine.stop();
      setJukeboxLiveState(undefined);setIsPlaying(false);setIsBuffering(false);
      return;
    }
    if (!resolvedStream || !audioEngine.hasActiveSource()) {
      const at=resumeAtRef.current;
      const veto=originalBoundary.current,pick=queueRef.current[queueIndexRef.current];
      if (veto?.token===playTokenRef.current && veto.paused && pick===veto.paused.row){
        const copy=matchingDownload(pick,downloadsRef.current);
        if(!isLocalTrack(pick)&&(!copy||copy.localUri!==veto.paused.uri||copy.downloadedAt!==veto.paused.savedAt)){
          showToast(prefsRef.current.language==='vi'?'Bản tải này không còn trên máy.':'This download is no longer available.');
          return;
        }
        const local=isLocalTrack(pick);
        const physical=copy&&!local?{...pick,savedAlbumAt:copy.downloadedAt}:pick;
        void internalStartTrack(physical,at,false,false,undefined,local,undefined,false,true,true,true);
        return;
      }
      // Clear only after the exact local preflight. A missing web file is
      // recoverable; repeated attempts must retain the original position.
      const exact=Platform.OS==='web'&&at>0&&isLocalTrack(currentTrack)&&!!currentTrack.localIdentity;
      const live=frameRef.current.journey;
      const row=live?.tracks[live.played-1];
      const owned=!!row&&row.id===currentTrack.id&&row.source===currentTrack.source;
      if(owned&&!currentJourneySource(row,downloadsRef.current,live?.source)){
        showToast(prefsRef.current.language==='vi'?'Bản này không còn trên máy.':'This copy is no longer available.');
        return;
      }
      void internalStartTrack(owned?row:currentTrack,at,false,false,undefined,exact,undefined,owned);
      return;
    }
    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
    } else {
      MvCache.cancelReview();
      audioEngine.play();
      setIsPlaying(true);
    }
  }, [currentTrack, internalStartTrack, isPlaying, resolvedStream,cancelSetLoad,showToast]);

  const listeningSeek=useRef(0);
  const seekTo = useCallback((sec: number) => {
    listeningSeek.current++;
    transportEpoch.current++;
    if (!Number.isFinite(sec) || sec < 0) return;
    if(seekOriginalIfNeeded(sec))return;
    // A restored, paused queue has no audio source yet. Play must honor the latest seek.
    if (!sessionBusy.current && currentTrackRef.current && !audioEngine.hasActiveSource()) {
      resumeAtRef.current = sec;
    }
    setPositionSec(sec);
    audioEngine.seekTo(sec);
    saveSessionNow(true);
  }, [saveSessionNow,stopJukebox]);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    audioEngine.setVolume(clamped);
  }, []);

  const toggleShuffle = useCallback(() => {
    triggerHaptic('selection');
    shuffleRef.current = !shuffleRef.current;
    setShuffle(shuffleRef.current);
    if (shuffleRef.current && repeatRef.current === 'ONE') {
      showToast(prefsRef.current.language === 'vi' ? 'Vẫn lặp bài này. Nhấn Tiếp để trộn.' : 'Repeating this track. Press Next to shuffle.');
    }
  }, [showToast]);

  const cycleRepeat = useCallback(() => {
    triggerHaptic('selection');
    const mode = nextLoopMode(repeatRef.current);
    repeatRef.current = mode;
    setRepeatMode(mode);
    const vi = prefsRef.current.language === 'vi';
    showToast(mode === 'ONE' ? (vi ? 'Lặp bài hiện tại' : 'Repeat this track')
      : mode === 'ALL' ? (vi ? 'Lặp cả hàng chờ' : 'Repeat queue') : (vi ? 'Đã tắt lặp' : 'Repeat off'));
  }, [showToast]);

  const addToQueue = useCallback(
    (track: Track, next = false) => {
      triggerHaptic('light');
      setQueue((prev) => {
        const copy = [...prev];
        if (next && copy.length > 0) {
          copy.splice(queueIndexRef.current + 1, 0, entry(track));
        } else {
          copy.push(entry(track));
        }
        return copy;
      });
      showToast(
        prefs.language === 'vi'
          ? next
            ? 'Đã thêm vào phát kế tiếp'
            : 'Đã thêm vào hàng chờ'
          : next
            ? 'Playing next'
            : 'Added to queue'
      );
    },
    [prefs.language, showToast]
  );

  // A swipe animation can stop during React's unmount phase, before the
  // next render's refs have committed. Guard the actual frame being edited
  // and move its playback cursor in the very same state update.
  const editRow = useCallback((owner:QueueRowOwner, from:number, to?:number):QueueRowChange<Track> | undefined => {
    const shuffled = shuffleRef.current;
    const prior=shuffled&&roundRef.current?.queue===owner.queue&&roundRef.current.at===owner.queueIndex?
      roundRef.current:undefined;
    // In shuffle mode even a physically adjacent row may be far down the deck.
    const pinAdjacent=prior && from===to && from===owner.queueIndex+1 && !!owner.queue[from];
    const change=pinAdjacent?{queue:owner.queue.slice(),index:owner.queueIndex}:
      editRows(owner.queue, owner.queueIndex, from, to);
    if (!change) return;
    const apply = (before:readonly Track[], current:number, after:Track[], next:number) => {
      const valid = (q:readonly Track[], i:number) => q === before && i === current &&
        playTokenRef.current === owner.turn && shuffleRef.current === shuffled;
      if (!valid(queueRef.current, queueIndexRef.current)) return false;
      setQueueState(prev => valid(prev.queue, prev.queueIndex)
        ? {...manualQueueChange(prev, after), queueIndex:next} : prev);
      return true;
    };
    if(prior)editedRounds.current.set(change.queue,editedRound(prior,change.queue,change.index,from,to));
    if (!apply(owner.queue, owner.queueIndex, change.queue, change.index)) return;
    if (to !== undefined) triggerHaptic('selection');
    // Restore only order, never playback state, a stale queue reference, or a DJ journey.
    return {...change, restore:() => {
      const restored = owner.queue.slice();
      if(prior)editedRounds.current.set(restored,{...prior,queue:restored});
      return apply(change.queue, change.index, restored, owner.queueIndex) ? restored : undefined;
    }};
  }, []);
  const removeFromQueue = useCallback((index:number, owner:QueueRowOwner) =>
    editRow(owner, index), [editRow]);
  const moveInQueue = useCallback((from:number, to:number, owner:QueueRowOwner) =>
    editRow(owner, from, to), [editRow]);

  const [claimHome] = useState(claimChange);
  const applyHomeChange=useCallback((change:HomeChange)=>{
    const review=(list:Track[],index:number):HomeReview=>({
      queue:list,index,token:playTokenRef.current,current:currentTrackRef.current,
      shuffle:shuffleRef.current,repeat:repeatRef.current,revision:prefsRef.current.djCatalogueRevision,
      downloads:change.before.downloads && !isOnlineRef.current ? downloadsRef.current : undefined,
      online:isOnlineRef.current && prefsRef.current.enabledModules.itunes &&
        (Platform.OS!=='web' || navigator.onLine!==false),
    });
    const safe=()=>change.undo || change.rows.every(t=>!isBlacklisted(t,prefsRef.current.blacklist) &&
      (!change.before.downloads || sameDownload(t,downloadsRef.current[t.id])));
    if(!safe() || !claimHome(change,review(queueRef.current,queueIndexRef.current)))return false;
    setQueueState(prev=>matchesHome(change.before,review(prev.queue,prev.queueIndex)) && safe()
      ? manualQueueChange(prev,change.after) : prev);
    return true;
  },[claimHome]);

  const captureSession=useCallback((expected:Track[],index:number,token:number):Capture|null=>{
    const t=currentTrackRef.current;
    if(!t||expected!==queueRef.current||index!==queueIndexRef.current||token!==playTokenRef.current||
      !expected[index]||!samePlaybackRecording(expected[index],t)||sessionBusy.current)return null;
    return {queue:expected,index,positionSec:t.isLive?0:PlaybackClock.get(),shuffle:shuffleRef.current,
      repeat:repeatRef.current,paused:!isPlayingLyricRef.current,stopAfterQueue:stopAfterQueue.current,look:sessionLook()};
  },[]);

  const openSavedSession=useCallback(async (s:Saved,expected:Track[],index:number,token:number,target:number,
      atStart:boolean,controls:TransferControls):Promise<Outcome>=>{
    const remember=prefsRef.current.resumeQueue;
    if(remember&&shelfNeedsRecovery())return 'uncertain';
    let engineEpoch=audioEngine.sessionEpoch();
    let media:StagedMedia|undefined;
    let adopted=false,armed=false;
    let releaseOutput:(()=>void)|undefined;
    let preparedSource:ReturnType<typeof sessionSource>;
    const epoch=transportEpoch.current;
    let playing=isPlayingLyricRef.current;
    const sourceFiles=LocalLibrary.getState().files;
    const files=new Map(sourceFiles.map(f=>[f.track.id,f]));
    const favorites=prefsRef.current.favoriteStations;
    const savedDownloads=downloadsRef.current;
    const sourceRows=restored(s).map(t=>{
      if(t.isLive)return liveRow(t,favorites??[])??t;
      const file=t.source==='local'?files.get(t.id)?.track:undefined;
      const art=sessionDownload(t,savedDownloads)?.artworkLocalUri;
      return file&&sameLocalFile(t,file)?withOrigin(file,t):art?{...t,artworkUrl:art}:t;
    });
    const t=sourceRows[target];
    if(!t||!Number.isInteger(target)||!s.queue[target]?._playerRow?.key)return 'unavailable';
    const offset=atStart||target!==s.index||t.isLive?0:s.positionSec;
    const file=t.source==='local'?files.get(t.id):undefined;
    const downloaded=sessionDownload(t,savedDownloads);
    const hasFiles=sourceRows.some(r=>r.source==='local');
    const hasRadio=sourceRows.some(r=>r.isLive);
    const {rows,missing,cursor,reviewed}=reviewRows(sourceRows,target,r=>
      !!(r.isLive&&!r.streamUrl)||(r.source==='local'&&!sameLocalFile(r,files.get(r.id)?.track))||
      sessionCopyMissing(r,savedDownloads),controls.accepted);
    if(cursor<0)return 'unavailable';
    if(!reviewed){controls.reviewMissing?.(missing);return 'missing'}
    const check=():Outcome|undefined=>{
      if(!hydratedRef.current||sessionBusy.current||expected!==queueRef.current||
          index!==queueIndexRef.current||token!==playTokenRef.current||epoch!==transportEpoch.current||
          playing!==isPlayingLyricRef.current||remember!==prefsRef.current.resumeQueue)return 'changed';
      if(sleepEndTrackRef.current||(sleepEndAtRef.current&&sleepEndAtRef.current<=Date.now()))return 'timer';
      if(engineEpoch!==audioEngine.sessionEpoch())return 'changed';
      if(controls.play){
        if(audioEngine.isCrossfading())return 'changed';
        if(preparedSource&&preparedSource!=='device'&&
            preparedSource!==sessionSource(t,undefined,isOnlineRef.current,prefsRef.current.enabledModules))return 'unavailable';
        if(armed&&!media?.ready())return 'unavailable';
      }
      const latestDownloads=downloadsRef.current;
      if((latestDownloads!==savedDownloads&&(!sameQueueAudio(sourceRows,savedDownloads,latestDownloads)||
          sourceRows.some(r=>sessionCopyMissing(r,savedDownloads)!==sessionCopyMissing(r,latestDownloads))))||
          (hasFiles&&LocalLibrary.getState().files!==sourceFiles)||
          (hasRadio&&prefsRef.current.favoriteStations!==favorites))return 'changed';
      if(isBlacklisted(t,prefsRef.current.blacklist)||!playableNow(t)||
          sessionCopyMissing(t,latestDownloads)||(t.isLive&&!isOnlineRef.current))return 'unavailable';
      if(t.exactAppleRecording&&(!isOnlineRef.current||!prefsRef.current.enabledModules.itunes||
          !prefsRef.current.allowPreviewFallback))return 'unavailable';
      if(!downloaded&&!file&&!t.isLive&&!Object.values(prefsRef.current.enabledModules).some(Boolean))return 'unavailable';
    };
    const unlock=holdSpace();
    try{
      return await transfer.run({...controls,remember,check,id:s.id+'|'+target+'|'+token+'|'+atStart+'|'+!!controls.play,
        inherit(){
          // Only a successful, immediately preceding transfer authorizes the
          // newest waiting destination to acquire the new outgoing owner.
          // Transport commands, queue edits and explicit user choices win.
          const prior=publishedSession.current;
          if(!prior||prior.from!==expected||prior.to!==queueRef.current||prior.token!==token+1||
              prior.token!==playTokenRef.current||prior.epoch!==epoch||epoch!==transportEpoch.current||
              prior.engine!==audioEngine.sessionEpoch()||!activeSavedId()||
              (controls.keep&&!controls.automatic))return;
          const fresh={queue:prior.to,queueIndex:queueIndexRef.current,token:prior.token};
          if(controls.rebase&&!controls.rebase(fresh))return;
          expected=fresh.queue;index=fresh.queueIndex;token=fresh.token;
          playing=isPlayingLyricRef.current;engineEpoch=prior.engine;
        },
        arm:controls.play?async signal=>{
          if(!media)return 'unavailable';
          const error=await media.arm(signal);
          armed=!error;
          return error;
        }:undefined,
        async probe(signal){
          if(file&&!await LocalLibrary.verifyLocal(t))return 'unavailable';
          const uri=file?LocalLibrary.fileUri(file.path):!t.exactAppleRecording?downloaded?.localUri:undefined;
          if(controls.play){
            const source=sessionSource(t,uri,isOnlineRef.current,prefsRef.current.enabledModules);
            if(!source)return 'unknownSource';
            preparedSource=source;
            if(source==='device'&&/^file:/i.test(uri??'')){
              const facts=StreamFileCache.sniffLocal(uri!);
              if(!facts?.exists||!facts.size)return 'unavailable';
            }
            const stream=await withinRequest(resolveSessionSource(t,source,uri),signal);
            if(!stream||check()||!controls.valid()||signal.aborted)return 'unavailable';
            releaseOutput=audioEngine.reservePrimaryOutput();
            const candidate=await audioEngine.stageSession(stream,t,offset,signal);
            if(typeof candidate==='string')return candidate;
            media=candidate;
            return;
          }
          if(!uri)return file||downloaded&&!t.exactAppleRecording?'unavailable':undefined;
          if(Platform.OS==='web')return inspectBlob(uri,offset,signal);
          if(/^file:/i.test(uri)){
            const facts=StreamFileCache.sniffLocal(uri);
            if(!facts?.exists||!facts.size)return 'unavailable';
          }
        },
        async checkpoint(phase,rotationTicket){
          if(!prefsRef.current.resumeQueue)return false;
          const outgoing=phase!=='committed';
          if(outgoing&&isPlaybackForgotten())return StorageService.forgetSession();
          const current=queueRef.current[queueIndexRef.current];
          if(outgoing&&current&&current.id!==currentTrackRef.current?.id)return false;
          return StorageService.checkpointSession(outgoing?{
            phase,savedSessionId:activeSavedId(),index:queueIndexRef.current,
            queue:retireFuture(queueRef.current,frameRef.current.queue===queueRef.current?frameRef.current.journey:undefined),
            positionSec:current&&!current.isLive?PlaybackClock.get():0,shuffle:shuffleRef.current,
            repeat:repeatRef.current,stopAfterQueue:stopAfterQueue.current,look:sessionLook(),savedAt:Date.now(),
          }:{
            phase,rotationTicket,savedSessionId:missing.length?undefined:s.id,queue:rows,index:cursor,positionSec:offset,shuffle:s.shuffle,repeat:s.repeat,
            stopAfterQueue:s.stopAfterQueue,look:s.look,savedAt:Date.now(),
          });
        },
        publish(){
          ++playTokenRef.current;
          flushListenTime();
          playLogRef.current=null;
          if(media){
            audioEngine.adoptSession(media,t,volumeRef.current);
            adopted=true;
            playbackStartedTokenRef.current=playTokenRef.current;
            handledPlaybackErrorTokenRef.current=-1;
          }else{
            audioEngine.stop();
            playbackStartedTokenRef.current=-1;
          }
          preloadRef.current=null;
          pendingPlaybackFailureRef.current=null;
          resumeAtRef.current=media?0:offset;
          queueRef.current=rows;
          queueIndexRef.current=cursor;
          currentTrackRef.current=t;
          shuffleRef.current=s.shuffle;
          repeatRef.current=s.repeat;
          stopAfterQueue.current=s.stopAfterQueue;
          setResolvedStream(media?.stream??null);setIsPlaying(!!media);setIsBuffering(false);
          setQueueState({queue:rows,queueIndex:cursor});setCurrentTrack(t);
          setDurationSec(t.isLive?0:(media?.web?.duration||media?.native?.duration||t.durationSec||180));
          setPositionSec(offset);
          if(media)recordPlayback(t,media.stream,offset,devicePlaybackOnly(t,isOnlineRef.current));
          setShuffle(s.shuffle);setRepeatMode(s.repeat);
          setOfflineQueueRecovery(undefined);
          notifyQueueReplacement();
          setSavedLook(s.look);
          bindSaved(missing.length?undefined:s.id);
          isPlayingLyricRef.current=!!media;
          publishedSession.current={from:expected,to:rows,token:playTokenRef.current,epoch,engine:audioEngine.sessionEpoch()};
        },
      });
    }finally{
      if(!adopted)media?.dispose();
      releaseOutput?.();
      unlock();
      // A newer user command during preparation may have skipped a normal autosave.
      if(queueRef.current!==rows&&(expected!==queueRef.current||token!==playTokenRef.current||epoch!==transportEpoch.current))saveSessionNow();
    }
  },[transfer,flushListenTime,playableNow,saveSessionNow,recordPlayback]);
  // Timed, explicitly approved playback never routes through the ordinary
  // title-based fallback queue. Keep every old occurrence and all settings.
  useEffect(()=>{
    const library=createScheduleLibrary(()=>({downloads:downloadsRef.current,prefs:prefsRef.current,
      queue:queueRef.current,online:isOnlineRef.current}));
    const releaseLibrary=registerScheduledLibrary(library);
    const releaseOutput=bindScheduleOutput({
      guard:()=>audioEngine.scheduledOutputGuard(),
      state:()=>{
        if(AppState.currentState!=='active'||(Platform.OS==='web'&&document.hidden))return 'foreground';
        if(!isOnlineRef.current||!aiAvailableNow())return 'offline';
        if(!hydratedRef.current||sessionBusy.current||isPlayingLyricRef.current||transfer.busy()||frameRef.current.journey||
          pendingOrder.current||queueAppendOwner.busy()||
          audioEngine.isCrossfading()||sleepEndTrackRef.current||sleepEndAtRef.current!==null||
          (currentTrackRef.current&&isLyricsEditorActive(currentTrackRef.current.id)))return 'busy';
        if(volumeRef.current<=0)return 'noOutput';
      },
      capture:()=>{
        const token=playTokenRef.current,epoch=transportEpoch.current,engine=audioEngine.sessionEpoch(),
          queue=queueRef.current,index=queueIndexRef.current,intent=replacementIntent.current;
        return ()=>token===playTokenRef.current&&epoch===transportEpoch.current&&engine===audioEngine.sessionEpoch()&&
          queue===queueRef.current&&index===queueIndexRef.current&&intent===replacementIntent.current;
      },
      borrow:interrupt=>audioEngine.borrowSilence(interrupt),
      stream:exactStream,
      stage:(stream,track,signal)=>audioEngine.stageSession(stream,track,0,signal),
      publish:(track,media)=>{
        const next=entry(track);
        const rows=[...queueRef.current,next];
        ++playTokenRef.current;
        onlyScheduled.current=playTokenRef.current;
        flushListenTime();playLogRef.current=null;
        audioEngine.setGainMultiplier(Loudness.multiplier(next,media.stream,prefsRef.current.normalizeVolume));
        audioEngine.adoptSession(media,next,volumeRef.current);
        playbackStartedTokenRef.current=playTokenRef.current;
        handledPlaybackErrorTokenRef.current=-1;
        preloadRef.current=null;pendingPlaybackFailureRef.current=null;resumeAtRef.current=0;
        queueRef.current=rows;queueIndexRef.current=rows.length-1;currentTrackRef.current=next;
        isPlayingLyricRef.current=true;
        setResolvedStream(media.stream);setIsPlaying(true);setIsBuffering(false);
        setQueueState({queue:rows,queueIndex:rows.length-1});setCurrentTrack(next);
        setDurationSec(media.web?.duration||media.native?.duration||track.durationSec||0);
        setPositionSec(0);setOfflineQueueRecovery(undefined);
        bindSaved(undefined);
      },
      audible:async(media,signal,onLoss)=>{
        const selected=currentTrackRef.current,token=playTokenRef.current;
        const confirmed=await audioEngine.watchTimedPlayback(media,signal,onLoss);
        // Adopting a player is not listening. Don't send now-playing or
        // train recommendations on a muted, superseded or failed startup.
        if(confirmed&&selected&&playTokenRef.current===token&&onlyScheduled.current===token&&currentTrackRef.current===selected)
          recordPlayback(selected,media.stream,0,devicePlaybackOnly(selected,isOnlineRef.current));
        return confirmed;
      },
    });
    return ()=>{releaseOutput();releaseLibrary()};
  },[flushListenTime,recordPlayback,transfer,queueAppendOwner]);
  const onlyScheduledPlayback=onlyScheduled.current===playTokenRef.current;
  const queuePlaybackToken=useCallback(()=>playTokenRef.current,[]);
  // A gesture or replacement timer, even switching it back, retires an
  // existing Chat cue. Elapsed playback itself must not invalidate a cue.
  const playerControlState=useCallback((continuing?:'passage')=>{
    const track=currentTrackRef.current;
    // An A–B rewind emits waiting→playing. The React buffering bit can
    // still be true on the first playing event. Keep an existing observer
    // through that transition; never start a new command while buffering.
    if(!hydratedRef.current||!track||(sessionBusy.current&&continuing!=='passage')||transfer.busy()||pendingOrder.current||
      queueAppendOwner.busy()||audioEngine.isCrossfading()||isLyricsEditorActive(track.id)||
      (sleepEndAtRef.current!==null&&sleepEndAtRef.current<=Date.now()))return;
    return {stamp:[playTokenRef.current,transportEpoch.current,sleepRevision.current].join(':'),
      timer:sleepEndTrackRef.current?'end' as const:sleepEndAtRef.current===null?'off' as const:'minutes' as const};
  },[transfer,queueAppendOwner]);
  const listeningQueueStamp=useCallback((mode?:'audition')=>(
    !hydratedRef.current||sessionBusy.current||transfer.busy()||stopAfterQueue.current||
    onlyScheduled.current===playTokenRef.current||!!frameRef.current.journey||
    sleepEndTrackRef.current||sleepEndAtRef.current!==null||(mode!=='audition'&&(shuffleRef.current||repeatRef.current!=='OFF'))||
    crossfadeFiredRef.current===playTokenRef.current ? -1:listeningSeek.current
  ),[transfer]);
  const {applyJourney,stopJourney,dismissJourneyEnd,canJourneyTrack,canAdaptJourney}=useJourneyTransport(queueFrame,setQueueState,()=>({
    head:currentTrackRef.current,token:playTokenRef.current,downloads:downloadsRef.current,
    began:playbackStartedTokenRef.current===playTokenRef.current,playing:isPlayingLyricRef.current,
    blocked:t=>isBlacklisted(t,prefsRef.current.blacklist),
    guest:'guestMode' in prefsRef.current&&prefsRef.current.guestMode!==false,
    ready:!shuffleRef.current&&repeatRef.current==='OFF'&&!sleepEndTrackRef.current&&sleepEndAtRef.current===null,
    busy:!hydratedRef.current||sessionBusy.current||transfer.busy()||!!pendingOrder.current||queueAppendOwner.busy()||
      !!currentTrackRef.current?.isLive||!!currentTrackRef.current&&isLyricsEditorActive(currentTrackRef.current.id)||
      audioEngine.isCrossfading()||onlyScheduled.current===playTokenRef.current||
      crossfadeFiredRef.current===playTokenRef.current,
  }));
  const readQueueAppendReceipt=useCallback(async(id:string,count:number):Promise<QueueAppendStatus>=>{
    const status=queueAppendOwner.read(id,count);
    const canRead=()=>hydratedRef.current&&prefsRef.current.resumeQueue&&!isPlaybackForgotten()&&!shelfNeedsRecovery();
    if(status!=='unknown'||!canRead())return status;
    return await StorageService.checkReviewedAppend(id,count)&&canRead()?'applied':'unknown';
  },[queueAppendOwner]);
  const appendReviewedQueue=useCallback(async(id:string,expected:QueueAppendSnapshot,tracks:Track[],guard?:()=>boolean):Promise<QueueAppendStatus>=>{
    const snapshot = (list:readonly Track[]):QueueAppendSnapshot =>
      ({queue:list,index:queueIndexRef.current,token:playTokenRef.current});
    const apply=async():Promise<QueueAppendStatus>=>{
      const durable=prefsRef.current.resumeQueue&&!isPlaybackForgotten();
      const rows=reviewedQueueRows(id,tracks);
      const allowed=()=>hydratedRef.current&&!sessionBusy.current&&!pendingOrder.current&&!transfer.busy()&&
        !shelfNeedsRecovery()&&durable===(prefsRef.current.resumeQueue&&!isPlaybackForgotten())&&
        aiAvailableNow()&&(!guard||guard())&&tracks.every(t=>!isBlacklisted(t,prefsRef.current.blacklist));
      const restart=retireFuture(queueRef.current,frameRef.current.journey);
      const current=()=>!durable||StorageService.sameResumeOwner(restart,expected.index);
      const valid=allowed()&&sameQueueAppendSnapshot(expected,snapshot(queueRef.current))&&current();
      const fits=!durable||StorageService.fitsResumeAppend(restart,expected.index,rows);
      if(valid&&!fits)showToast(prefsRef.current.language==='vi'?
        'Không thể lưu đủ lượt này. Hãy cất phiên hoặc rút gọn hàng chờ.':
        "Can't save the whole batch. Save a session or shorten the queue.");
      const next=queueAppendOwner.begin(id,expected,snapshot(queueRef.current),valid&&fits?rows:[]);
      if(!next)return queueAppendOwner.read(id);
      setQueue(prev=>queueAppendOwner.open(id)&&sameQueueAppendSnapshot(expected,snapshot(prev))&&
        allowed()&&current()?next:prev);
      return queueAppendOwner.wait(id);
    };
    if(Platform.OS==='web'&&prefsRef.current.resumeQueue&&navigator.locks?.request){
      try{return await navigator.locks.request('holysic.reviewed-queue.v1',{ifAvailable:true},
        lock=>lock?apply():Promise.resolve<QueueAppendStatus>('not_applied'))}
      catch{return 'unknown'}
    }
    return apply();
  },[queueAppendOwner,transfer,showToast]);
  const queueDraftSnapshot=useCallback((list=queueRef.current,index=queueIndexRef.current):DraftAnchor=>({
    queue:list,index,token:playTokenRef.current,shuffle:shuffleRef.current,repeat:repeatRef.current,
  }),[]);
  const draftReady=useCallback(()=>hydratedRef.current&&!sessionBusy.current&&!transfer.busy()&&!pendingOrder.current&&
    !queueAppendOwner.busy()&&!frameRef.current.journey&&!jukebox.current&&!renderJukebox.current&&
    // Once the new primary is established, its older tail's fade does not
    // own the next queue entries. During startup, wait rather than guess.
    (!audioEngine.isCrossfading()||playbackStartedTokenRef.current===playTokenRef.current),[queueAppendOwner,transfer]);
  const queueDraftStatus=useCallback((track:Track)=>{
    const current=prefsRef.current;
    const local=isLocalTrack(track)&&LocalLibrary.getState().files.some(f=>f.track.id===track.id&&
      !!track.localIdentity&&track.localIdentity===f.track.localIdentity);
    return draftStatus(track,downloadsRef.current,isOnlineRef.current,current.enabledModules,
      current.allowPreviewFallback,local,isBlacklisted(track,current.blacklist));
  },[]);
  const stageQueueDraft=useCallback((tracks:readonly Track[],playlist?:string)=>{
    const vi=prefsRef.current.language==='vi';
    const picks=tracks.filter(t=>!isBlacklisted(t,prefsRef.current.blacklist)).map(t=>draftTrack(t,downloadsRef.current));
    if(!picks.length)return;
    const {added,limited}=QueueDraft.add(picks,playlist);
    const message=limited?(vi?'Bản nháp giữ tối đa 50 bài.':'The draft holds up to 50 tracks.'):
      added?(vi?'Đã gom '+added+' bài · chưa đổi hàng chờ':'Drafted '+added+' · queue unchanged'):
      (vi?'Bản thu này đã có trong bản nháp.':'This recording is already in the draft.');
    ToastStore.show(message,undefined,{label:vi?'Xem':'Review',onPress:QueueDraft.show});
  },[]);

  // Observe the React commit before painting a success receipt. The actual
  // reducer repeats these checks, so a hardware event or a concurrent edit
  // can never approve a different anchor or resurrect a stopped request.
  type DraftMutation={expected:DraftAnchor;next:Track[];proves:(list:Track[])=>boolean;finish:(ok:boolean)=>void};
  const draftMutation=useRef<DraftMutation|undefined>(undefined);
  useLayoutEffect(()=>{
    const tx=draftMutation.current;
    if(!tx)return;
    if(queue===tx.next||tx.proves(queue))tx.finish(true);
    else if(queue!==tx.expected.queue||queueIndex!==tx.expected.index)tx.finish(false);
  },[queue,queueIndex]);
  useEffect(()=>()=>draftMutation.current?.finish(false),[]);
  const commitDraftMutation=useCallback((expected:DraftAnchor,next:Track[],added:readonly Track[],place:DraftPlace,guard:()=>boolean)=>{
    const index=next.indexOf(expected.queue[expected.index]);
    if(index<0||draftMutation.current||!draftReady()||!sameDraftAnchor(expected,queueDraftSnapshot())||!guard())return Promise.resolve(false);
    const inserted=!!added.length;
    const witnesses=inserted?added:expected.queue.filter(t=>!next.includes(t));
    if(!witnesses.length)return Promise.resolve(false);
    return new Promise<boolean>(resolve=>{
      const timer=setTimeout(()=>tx.finish(false),2300);
      const tx:DraftMutation={expected,next,proves:list=>witnesses.every(t=>list.includes(t)===inserted),finish(ok){
        if(draftMutation.current!==tx)return;
        draftMutation.current=undefined;
        clearTimeout(timer);
        resolve(ok);
      }};
      draftMutation.current=tx;
      if(expected.shuffle){
        const prior=reconcileRound(roundRef.current,expected.queue,expected.index);
        editedRounds.current.set(next,roundWithDraft(prior,next,added,place));
      }
      setQueueState(previous=>draftMutation.current===tx&&draftReady()&&guard()&&
        sameDraftAnchor(expected,queueDraftSnapshot(previous.queue,previous.queueIndex))
        ? {...manualQueueChange(previous,next),queueIndex:index}:previous);
    });
  },[draftReady,queueDraftSnapshot]);
  const applyQueueDraft=useCallback(async(expected:DraftAnchor,rows:readonly DraftRow[],place:DraftPlace):Promise<'applied'|'changed'|'unavailable'|'busy'>=>{
    const guard=()=>QueueDraft.get().open&&QueueDraft.get().rows===rows&&QueueDraft.get().place===place&&
      rows.length>0&&rows.every(r=>canStageStatus(queueDraftStatus(r.track)));
    if(!guard())return 'unavailable';
    if(!sameDraftAnchor(expected,queueDraftSnapshot()))return 'changed';
    if(!draftReady())return 'busy';
    const added=rows.map(({track,playlist})=>entry(track,playlist));
    // No implicit start. The existing playTrack entry point is only invoked
    // by a separately labelled Play action for an empty player.
    const next=addDraftBatch(expected,added,place);
    if(!next)return 'unavailable';
    if(!await commitDraftMutation(expected,next,added,place,guard))return 'changed';
    QueueDraft.applied(rows,added);
    return 'applied';
  },[queueDraftStatus,queueDraftSnapshot,commitDraftMutation,draftReady]);
  const startQueueDraft=useCallback(async(expected:DraftAnchor,rows:readonly DraftRow[],signal:AbortSignal)=>{
    if(signal.aborted||currentTrackRef.current||!draftReady()||!sameDraftAnchor(expected,queueDraftSnapshot())||
      !QueueDraft.get().open||QueueDraft.get().rows!==rows||!rows.length||
      !rows.every(r=>canStageStatus(queueDraftStatus(r.track))))return false;
    const list=rows.map(r=>r.track);
    // A mixed draft is its own listening source, not the first song's playlist.
    const result=await playTrack(list[0],list,0,signal,undefined,'collection');
    if(result!=='started'||signal.aborted)return false;
    QueueDraft.applied(rows);
    return true;
  },[draftReady,queueDraftSnapshot,queueDraftStatus,playTrack]);
  const draftUndoOrder=(expected:DraftAnchor)=>expected.shuffle?
    reconcileRound(roundRef.current,expected.queue,expected.index).pending:undefined;
  const canUndoQueueDraft=useCallback((rows:readonly Track[])=>{
    const expected=queueDraftSnapshot();
    return !!undoDraftBatch(expected,rows,draftUndoOrder(expected));
  },[queueDraftSnapshot]);
  const undoQueueDraft=useCallback(async(rows:readonly Track[])=>{
    const expected=queueDraftSnapshot();
    const next=undoDraftBatch(expected,rows,draftUndoOrder(expected));
    if(!next)return false;
    const guard=()=>QueueDraft.get().receipt===rows;
    if(!await commitDraftMutation(expected,next,[],'end',guard))return false;
    QueueDraft.clearReceipt(rows);
    return true;
  },[queueDraftSnapshot,commitDraftMutation]);
  const continueOfflineQueue=useCallback((expected:readonly Track[],index:number,token:number)=>{
    if(expected!==queueRef.current || index!==queueIndexRef.current || token!==playTokenRef.current ||
       isOnlineRef.current || shuffleRef.current || repeatRef.current!=='OFF' ||
       !expected.slice(index+1).some(track=>!isBlacklisted(track,prefsRef.current.blacklist)&&playableNow(track)))return false;
    playNext();
    return true;
  },[playableNow,playNext]);
  const restoreOfflineQueue=useCallback((expected:OfflineQueueRecovery<Track>,index:number,token:number)=>{
    if(offlineQueueRecovery!==expected || claimedOfflineRecovery.current.has(expected) ||
       index!==queueIndexRef.current || token!==playTokenRef.current || !isOnlineRef.current ||
       (Platform.OS==='web' && navigator.onLine===false) || shuffleRef.current || repeatRef.current!=='OFF')return false;
    const current=queueRef.current;
    const draft=restoreOfflineOccurrences(current,index,expected,t=>playableNow(t)&&!isBlacklisted(t,prefsRef.current.blacklist));
    if(!draft || current[index]?.id!==currentTrackRef.current?.id)return false;
    claimedOfflineRecovery.current.add(expected);
    setQueueState(previous=>previous.queue===current && previous.queueIndex===index
      ? {queue:draft.queue,queueIndex:draft.index} : previous);
    setOfflineQueueRecovery(undefined);
    return true;
  },[offlineQueueRecovery,playableNow]);
  // The player owns both directions of a DJ reorder. Compare immutable
  // occurrence identity at the actual state update and observe the commit
  // before reporting success. Undo installs a fresh array (no ABA revival).
  const applyDjOrder=useCallback((plan:NextPlan,undo:boolean,guard:()=>boolean):Promise<QueueAppendStatus>=>{
    const {queue:before,index,token}=plan.window;
    const expected=undo?plan.after:before, after=undo?[...before]:plan.after;
    const ranked=rankUpcoming(before,index,plan.choices.map(c=>c.index));
    const valid=(queue:Track[],cursor:number)=>hydratedRef.current&&!sessionBusy.current&&!transfer.busy()&&
      isOnlineRef.current&&repeatRef.current==='OFF'&&!sleepEndTrackRef.current&&!stopAfterQueue.current&&
      crossfadeFiredRef.current!==token&&currentTrackRef.current?.id===queue[index]?.id&&
      matchesQueueReview(queue,cursor,playTokenRef.current,shuffleRef.current,expected,index,token)&&
      plan.choices.every(c=>!isBlacklisted(before[c.index],prefsRef.current.blacklist))&&guard();
    if(frameRef.current.journey||pendingOrder.current||queueAppendOwner.busy()||!plan.window.ordered||ranked===before||ranked.length!==plan.after.length||
      ranked.some((t,i)=>t!==plan.after[i])||!valid(queueRef.current,queueIndexRef.current))
      return Promise.resolve('not_applied');
    return new Promise(resolve=>{
      let settled=false;
      const done=(status:QueueAppendStatus)=>{
        if(settled)return;
        clearTimeout(timer);settled=true;pendingOrder.current=undefined;resolve(status);
      };
      // No automatic repeat after an ambiguous hand-off. A delayed updater
      // never executes once its owner is gone.
      const timer=setTimeout(()=>done('unknown'),6000);
      pendingOrder.current={after,done};
      setQueueState(prev=>!settled&&valid(prev.queue,prev.queueIndex)?{...prev,queue:after}:prev);
    });
  },[transfer]);

  const promoteQueueSelection = useCallback((expected:Track[], index:number, token:number,
    positions:readonly number[], ranked=false) => {
    // Guard both the event and the eventual updater. Undo only restores track
    // order, never a stale playback position, shuffle, or retired DJ journey.
    const replace = (from:Track[], to:Track[]) => {
      const matches = (list:Track[], current:number) =>
        matchesQueueReview(list, current, playTokenRef.current, shuffleRef.current, from, index, token);
      if (!matches(queueRef.current, queueIndexRef.current)) return false;
      if (from !== to) setQueueState(prev => matches(prev.queue, prev.queueIndex)
        ? manualQueueChange(prev, to) : prev);
      return true;
    };
    const after = (ranked ? rankUpcoming : promoteUpcoming)(expected, index, positions);
    if (!replace(expected, after)) return;
    return {queue:after, restore:() => replace(after, expected.slice())};
  }, []);

  const clearUpcoming = useCallback((expected: readonly Track[], index: number) => {
    if (queueRef.current !== expected || queueIndexRef.current !== index) return;
    triggerHaptic('light');
    setQueue((prev) => prev===expected && queueIndexRef.current===index ? prev.slice(0,index+1) : prev);
  }, []);

  const jumpToQueueIndex = useCallback(
    (index: number) => {
      const target = queueRef.current[index];
      if (!target) return;
      if(isBlacklisted(target,prefsRef.current.blacklist)){
        showToast(prefsRef.current.language==='vi'?'Bài hát hoặc nghệ sĩ đã bị chặn.':'This track or artist is blocked.');
        return;
      }
      // Unlike Next, tapping one exact occurrence never means “skip to
      // another track”. Check before changing the queue or releasing audio.
      if (!playableNow(target)) {
        const vi = prefsRef.current.language === 'vi';
        showToast(target.savedAlbumAt !== undefined
          ? (vi ? 'Bản tải này không còn trên máy.' : 'This download is no longer available.')
          : (vi ? 'Cần mạng để phát bài này.' : 'Connect to play this song.'));
        return;
      }
      setQueueIndex(index);
      internalStartTrack(target);
    },
    [internalStartTrack, playableNow, showToast]
  );

  const mixRequest=useRef(0);
  useEffect(()=>{return ()=>{mixRequest.current++;};},[isOnline,prefs.enabledModules.itunes,activeTab]);
  const startInstantMix = useCallback(
    async (seedQuery?: string) => {
      const request=++mixRequest.current;
      const vi=prefsRef.current.language==='vi';
      const local=!isOnlineRef.current || !prefsRef.current.enabledModules.itunes;
      const current=currentTrackRef.current;
      const token=playTokenRef.current,epoch=transportEpoch.current,intent=replacementIntent.current;
      const queue=queueRef.current,playing=isPlayingLyricRef.current;
      triggerHaptic('medium');
      let pool:Track[];
      if(local){
        // A named mood/artist must never silently become a random local mix.
        if(seedQuery){
          showToast(vi?'Cần nguồn trực tuyến cho mix này.':'This mix needs an online source.');
          return;
        }
        pool=savedMixPool(downloadsRef.current,t=>isBlacklisted(t,prefsRef.current.blacklist));
      }else{
        const results=await searchItunesTracks(mixQuery(current,seedQuery),20,'VN');
        if(request!==mixRequest.current || token!==playTokenRef.current || epoch!==transportEpoch.current ||
          intent!==replacementIntent.current || queue!==queueRef.current || playing!==isPlayingLyricRef.current ||
          !isOnlineRef.current || !prefsRef.current.enabledModules.itunes)return;
        pool=filterBlacklisted(results.length ? results : vnTrending,prefsRef.current.blacklist);
      }
      const order=mixOrder(pool,current);
      if(!order.length){
        showToast(local ? (vi?'Chưa có bài đã tải để trộn.':'No downloaded songs to mix.')
          : (vi?'Chưa tìm được bài phù hợp.':'No matching songs found.'));
        return;
      }
      // Publish the queue only after the first recording starts successfully.
      const result=await playTrack(order[0],order,0,new AbortController().signal,undefined,'collection');
      if(result!=='started'||request!==mixRequest.current)return;
      setShuffle(true);
      setIsPlayerOpen(true);
      showToast(vi?'Mix It · '+order.length+' bài':'Mix It · '+order.length+(order.length===1?' track':' tracks'));
    },
    [playTrack,showToast,vnTrending]
  );

  const savingLook = useRef(false);
  const saveAppearance = useCallback(async (patch: CheckedSettings, look?: LookSave, expect?: AppearanceBase) => {
    if (!prefsLoadedRef.current || savingLook.current) return false;
    const startLayout=prefsRef.current.homeLayout;
    const newPins=patch.homeLayout?.doors.filter(id=>id.startsWith('playlist:') && !startLayout?.doors.includes(id)) ?? [];
    const valid=()=>!patch.homeLayout || (prefsRef.current.homeLayout===startLayout &&
      newPins.every(id=>livePlaylists.current.filter(p=>p.id===id.slice(9)).length===1));
    if(!valid())return false;
    savingLook.current = true;
    try {
      // A coalesced write might contain newer unrelated preferences. Rebase on those.
      for (let attempt=0; attempt<3; attempt++) {
        const before=prefsRef.current;
        const latest = look || expect ? await StorageService.readSetupPrefs() : before;
        if (prefsRef.current !== before) continue;
        if (!latest || (look && (latest.onboarded || latest.setupProgress !== before.setupProgress))) return false;
        // A shortcut picker can outlive edits in another window. Compare the
        // displayed slots, rebase unrelated settings and verify the durable write.
        if(expect&&'homeLayout' in expect){
          const base=JSON.stringify(normalizeHome(expect.homeLayout));
          if(JSON.stringify(normalizeHome(before.homeLayout))!==base||
             JSON.stringify(normalizeHome(latest.homeLayout))!==base)return false;
        }else if(expect&&Object.keys(expect).some(k=>latest[k as keyof typeof expect]!==expect[k as keyof typeof expect]))return false;
        const plan = look && planLook(look.draft, latest);
        if (plan?.conflict) { look?.onConflict(plan.conflict); return false; }
        const next={...latest,...plan?.patch,...patch};
        if (!await StorageService.savePreferencesChecked(next)) return false;
        if(!valid()){
          await StorageService.savePreferencesChecked(prefsRef.current);
          return false;
        }
        // writeChecked can succeed for *another* coalesced value. Verify
        // ownership before advancing setup or dismissing its draft.
        const owns = (!look && !expect) || await StorageService.ownsPreferences(next);
        if (prefsRef.current!==before) continue;
        if (!owns) return false;
        prefsRef.current=next;
        setPrefs(prev=>look || expect ? next : {...prev,...patch});
        return true;
      }
      if (!look && !expect) await StorageService.savePreferences(prefsRef.current);
      return false;
    } catch { return false; }
    finally { savingLook.current=false; }
  }, []);

  const updatePrefs = useCallback((patch: Partial<HolySicPreferences>) => {
    if(patch.resumeQueue===false){
      transportEpoch.current++;
      if(prefsLoadedRef.current)void StorageService.forgetSession().then(ok=>{if(!ok)warnSave(Error('disk'))});
    }
    if(patch.enabledModules || patch.blacklist)patch={...patch,djCatalogueRevision:
      globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))};
    // before the saved settings are read, saving would overwrite them with defaults (and bring the
    // first-run screen back): remember the change and merge it in once they are loaded
    if (!prefsLoadedRef.current) {
      pendingPrefsRef.current = { ...pendingPrefsRef.current, ...patch };
      setPrefs((prev) => ({ ...prev, ...patch }));
      return;
    }
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      StorageService.savePreferences(next);
      return next;
    });
  }, []);

  const changeVideoTiming=useCallback((trackId:string|null,edit:VideoTimingEdit,guard?:()=>boolean)=>{
    if(!prefsLoadedRef.current||guard&&!guard())return;
    setPrefs(previous=>{
      if(guard&&!guard())return previous;
      const patch=editVideoTiming(previous,trackId,edit);
      if(!patch)return previous;
      const next={...previous,...patch};
      StorageService.savePreferences(next);
      return next;
    });
  },[]);

  const searchTracks = useCallback(
    async (query: string, sourceFilter: Selection<SearchFilter> = 'all', signal?: AbortSignal, browseEditions=false, retryLanes?:readonly string[]): Promise<SearchReport> => {
      const q = query.trim(), current = prefsRef.current;
      const lanes: SearchLane[] = [];
      const add = (id: SearchFilter, enabled: boolean, run: (sig: AbortSignal) => Promise<Track[]>, all = false) => {
        if (selected(sourceFilter, id) || (all && sourceFilter === 'all')) lanes.push({ id, enabled,
          run: async sig => ({ tracks: await run(sig) }) });
      };
      if (!isOnlineRef.current || deviceQueryMode(query, looksLikeLink(query)) !== 'normal') return collectSearch([], signal);
      const m = searchSourceAccess(current.enabledModules, Platform.OS);
      add('itunes', m.itunes, s => searchItunesTracks(q, 20, 'VN', s), true);
      if (selected(sourceFilter, 'itunes') || sourceFilter === 'all') lanes.push({
        id: 'itunes-albums', enabled: m.itunes, run: async s => ({albums: await searchItunesAlbums(q, 8, 'VN', s)}) });
      add('jiosaavn', m.jiosaavn, s => searchJioSaavnTracks(q, current.preferredJioSaavnQuality, 14, s), true);
      add('monochrome', m.monochrome, s => searchMonochromeCatalog(q, monochromeServers, 10, s), true);
      add('innertube', m.innertube, s => searchInnerTubeTracks(q, 10, s), true);
      add('zing', m.zing, s => searchZingTracks(q, selected(sourceFilter, 'zing') ? 30 : 8, s), true);
      add('audius', m.audius, s => searchAudiusTracks(q, 25, s));
      add('radio', m.radio, s => searchStations({name:q, limit:30}, s));
      add('soundcloud', m.soundcloud, s => searchSoundCloudTracks(q, 25, s));
      add('bandcamp', m.bandcamp, s => searchBandcampTracks(q, 25, s));
      add('deezer', m.deezer, s => searchDeezerTracks(q, 25, s));
      add('video', m.video, async s => (await searchYouTubeVideos(q, 24, s)).map(videoHitToTrack));
      const retry=retryLanes?.length?new Set(retryLanes):undefined;
      // The caller may only narrow already authorized catalogue lanes.
      const result = await collectSearch(retry?lanes.filter(lane=>retry.has(lane.id)):lanes, signal);
      if(browseEditions){
        result.tracks=browseCatalogueTracks(filterBlacklisted(result.tracks,prefsRef.current.blacklist),sourceFilter==='all');
        return result;
      }
      const seen = new Set<string>();
      result.tracks = filterBlacklisted(result.tracks.filter(t => {
        const key = sourceFilter === 'all' ? t.title.trim().toLowerCase() + '|' + t.artist.trim().toLowerCase() : t.id;
        if (seen.has(key)) return false;
        seen.add(key); return true;
      }), prefsRef.current.blacklist);
      return result;
    }, [monochromeServers, prefs.enabledModules, prefs.preferredJioSaavnQuality]
  );

  const searchAiDjCatalog = useCallback(
    async (
      queries: readonly string[],
      requestedSources?: readonly AiDjCatalogSource[],
      signal?: AbortSignal,
      timeoutMs?: number,
      onProgress?: (event: AiDjCatalogSearchProgress) => void,
      exactEditions = false,
      recovery?: CatalogueReadRecovery
    ): Promise<AiDjCatalogSearchResult> => {
      const current = prefsRef.current;
      const available = enabledAiDjCatalogSources(current.enabledModules, Platform.OS);
      const allowedSources = requestedSources
        ? available.filter((source) => requestedSources.includes(source))
        : available;
      // These adapters distinguish a failed request from a real empty catalogue when
      // given the job signal. Forward this child signal, not just the parent signal:
      // the bounded fan-out can time out a job even when its caller stays alive.
      const searchers = {
        itunes: (query: string, jobSignal: AbortSignal) => searchItunesTracks(query, 10, 'VN', jobSignal, recovery),
        jiosaavn: (query: string, jobSignal: AbortSignal) => searchJioSaavnTracks(query, current.preferredJioSaavnQuality, 10, jobSignal),
        monochrome: (query: string, jobSignal: AbortSignal) => searchMonochromeCatalog(query, monochromeServers, 10, jobSignal),
        innertube: (query: string, jobSignal: AbortSignal) => searchInnerTubeTracks(query, 10, jobSignal),
        zing: (query: string, jobSignal: AbortSignal) => searchZingTracks(query, 10, jobSignal),
      };
      return runAiDjCatalogSearch({
        queries,
        allowedSources,
        searchers,
        signal,
        maxConcurrency: 3,
        maxCandidates: 80,
        exactEditions,
        timeoutMs,
        onProgress,
        isBlocked: (track) => isBlacklisted(track, prefsRef.current.blacklist),
      });
    },
    [monochromeServers]
  );

  const searchTracksRef = useRef(searchTracks);
  searchTracksRef.current = searchTracks;

  const addSearchHistory = useCallback((q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setSearchHistory((prev) => {
      const next = [
        trimmed,
        ...prev.filter((item) => item.toLowerCase() !== trimmed.toLowerCase()),
      ].slice(0, 12);
      StorageService.saveSearchHistory(next);
      return next;
    });
  }, []);

  const clearSearchHistory = useCallback(() => {
    setSearchHistory([]);
    StorageService.saveSearchHistory([]);
  }, []);

  const removeSearchHistory = useCallback((q: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((item) => item !== q);
      StorageService.saveSearchHistory(next);
      return next;
    });
  }, []);

  const setSleepTimer = useCallback(
    (val: number | 'end_of_track' | 'extend10' | null) => {
      const now = Date.now();
      const end = sleepEndAtRef.current;
      // Add exactly ten minutes to the deadline. Rounding a displayed
      // 4:07 up to 5:00 gave almost an extra minute on every tap.
      if(val==='end_of_track' && currentTrackRef.current?.isLive){
        showToast(prefs.language==='vi'?'Đài trực tiếp không có điểm kết thúc. Hãy chọn số phút.':'Live radio runs continuously. Choose a duration.');
        return;
      }
      if (val === 'extend10' && (!end || end <= now || sleepEndTrackRef.current)) return;
      triggerHaptic('selection');
      audioEngine.setSleepFade(1);
      sleepRevision.current++;
      if (val === 'extend10') {
        sleepEndAtRef.current = (end ?? now) + 600_000;
        SleepClock.set(Math.ceil((sleepEndAtRef.current - now) / 1000));
        showToast(prefs.language === 'vi' ? 'Đã thêm 10 phút' : 'Added 10 minutes');
        return;
      }
      sleepEndTrackRef.current=val==='end_of_track';
      sleepEndAtRef.current = typeof val === 'number' ? now + val * 60_000 : null;
      if (val === null) {
        SleepClock.set(null);
        setSleepActive(false);
        setSleepEndOfTrack(false);
        showToast(prefs.language === 'vi' ? 'Đã tắt hẹn giờ ngủ' : 'Sleep timer off');
      } else if (val === 'end_of_track') {
        SleepClock.set(null);
        setSleepActive(false);
        setSleepEndOfTrack(true);
        showToast(
          prefs.language === 'vi'
            ? 'Sẽ dừng phát khi hết bài hiện tại'
            : 'Will stop after current song'
        );
      } else {
        setSleepEndOfTrack(false);
        SleepClock.set(val * 60);
        setSleepActive(true);
        showToast(
          prefs.language === 'vi'
            ? `Hẹn giờ tắt nhạc sau ${formatSleepLength(val, true)}`
            : `Sleep timer set for ${formatSleepLength(val, false)}`
        );
      }
    },
    [prefs.language, showToast]
  );

  const isLiked = useCallback(
    (trackId: string,recording?:Track) => likedTracks.some(t=>t.id===trackId&&(!recording||!recordingTagsConflict(t,recording))),
    [likedTracks]
  );

  const toggleLike = useCallback(
    (track: Track) => {
      triggerHaptic('medium');
      setLikedTracks((prev) => {
        const exists = prev.find(t=>t.id===track.id);
        if(exists&&recordingTagsConflict(exists,track)){
          const vi=prefs.language==='vi';
          // One favourite slot per catalogue ID. Do not turn a tap on a
          // different edition into an accidental unlike of the old one.
          const replace=(expected:Track,replacement:Track,offerUndo:boolean)=>setLikedTracks(live=>{
            const at=live.indexOf(expected);
            if(at<0)return live;
            const next=live.slice();
            next[at]=replacement;
            StorageService.saveLikedTracks(next);
            ToastStore.show(offerUndo?(vi?'Đã đổi bản yêu thích':'Changed liked edition'):(vi?'Đã giữ lại bản cũ':'Restored the previous edition'),
              undefined,offerUndo?{label:vi?'Hoàn tác':'Undo',onPress:()=>replace(replacement,expected,false)}:undefined);
            return next;
          });
          ToastStore.show(vi?'Đã thích bản khác của bài này.':'A different edition is liked.',
            undefined,{label:vi?'Đổi bản đã thích':'Replace liked edition',onPress:()=>replace(exists,track,true)});
          return prev;
        }
        const next = exists ? prev.filter((t) => t.id !== track.id) : [track, ...prev];
        StorageService.saveLikedTracks(next);
        showToast(
          exists
            ? prefs.language === 'vi'
              ? 'Đã xoá khỏi Đã thích'
              : 'Removed from Liked Songs'
            : prefs.language === 'vi'
              ? 'Đã thêm vào Bài hát đã thích ♥'
              : 'Saved to Liked Songs ♥'
        );
        return next;
      });
    },
    [prefs.language, showToast]
  );

  const createPlaylist = useCallback(
    async (name: string, description?: string, creator?: string, target = newPlaylistTarget(name)): Promise<Playlist | null> => {
      const vi = prefsRef.current.language === 'vi';
      const result: PlaylistAddResult = libraryOpen.current && target.name === name.trim()
        ? await applyPlaylistAdd(playlistOwner, target, null, {
            description: description?.trim() || undefined, creator: creator?.trim() || undefined,
          })
        : { kind: 'failed' };
      if (result.kind !== 'added' && result.kind !== 'duplicate') {
        showToast(playlistAddMessage(result, vi));
        return null;
      }
      if (result.kind === 'duplicate') void syncPlaylists();
      else triggerHaptic('medium');
      showToast(vi ? `Đã tạo “${result.playlist.name}”` : `Created “${result.playlist.name}”`);
      return result.playlist;
    },
    [showToast, syncPlaylists]
  );

  // Mutate the confirmed revision under the same lock used by the playlist editor.
  // A lost write must not drop tags, delete cover files or close the collection.
  const deletePlaylist = useCallback(async (id: string, expected?: Playlist) => {
    const base = expected ?? livePlaylists.current.find(p => p.id === id);
    if (!libraryOpen.current || !base || base.id !== id || base.isSystem) return false;
    let obsoleteCover: string | undefined;
    const ok = await playlistOwner.mutate(current => {
      if (!current.some(p => p.id === id)) throw Error('playlist_removed');
      const next = mergePlaylistIntent([base], [], current);
      if (base.coverUrl && !next.some(p => p.coverUrl === base.coverUrl)) obsoleteCover = base.coverUrl;
      return next;
    });
    if (!ok) {
      void syncPlaylists();
      showToast(prefsRef.current.language === 'vi'
        ? 'Không thể xoá. Hãy kiểm tra lại playlist và dung lượng trống.'
        : 'Could not delete. Check the playlist and free space.');
      return false;
    }
    TagStore.forgetPlaylist(id);
    if (obsoleteCover) LocalLibrary.forgetImage(obsoleteCover);
    return true;
  }, [showToast, syncPlaylists]);

  const addTrackToPlaylist = useCallback(
    async (target: PlaylistAddTarget, selection: Track | readonly Track[],
      metadata?: Pick<Playlist, 'description' | 'coverUrl'>): Promise<PlaylistAddResult> => {
      const result: PlaylistAddResult = libraryOpen.current
        ? await applyPlaylistAdd(playlistOwner, target, selection, metadata)
        : { kind: 'failed' };
      // The owner publishes real writes. No-ops can still expose a missed cross-tab change.
      if (result.kind === 'added') triggerHaptic('light');
      else if (result.kind !== 'failed') void syncPlaylists();
      showToast(playlistAddMessage(result, prefsRef.current.language === 'vi'));
      return result;
    },
    [showToast, syncPlaylists]
  );

  const removeTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    chartEditNoticeRef.current(playlistId);
    setPlaylists((prev) => {
      const next = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const updatedTracks = pl.tracks.filter((t) => t.id !== trackId);
        return {
          ...detachChart(pl),
          trackIds: updatedTracks.map((t) => t.id),
          tracks: updatedTracks,
          updatedAt: Date.now(),
        };
      });
      void commitPlaylistChange(prev,next);
      return next;
    });
  }, []);

  // Best match per item across every enabled source (shared by text import, "Search a list",
  // Spotify / YouTube playlist import)
  const matchSongList = useCallback(
    async (
      raw: string | TextItem[],
      onProgress?: (done: number, total: number) => void, signal?:AbortSignal
    ): Promise<Track[]> => {
      const items = typeof raw === 'string' ? parseTextList(raw) : raw;
      if (items.length === 0) return [];
      const found = await matchTextItems(
        items,
        async (q) => signal?.aborted?[]:(await searchTracksRef.current(q,'all',signal)).tracks.slice(0, 8),
        (done,total)=>{if(!signal?.aborted)onProgress?.(done,total);}, 4,signal
      );
      return filterBlacklisted(found, prefsRef.current.blacklist);
    },
    []
  );

  const savePlaylistFromTracks = useCallback(
    (name: string, tracks: Track[], description?: string, coverUrl?: string): Playlist => {
      const pl: Playlist = {
        id: `pl-import-${Date.now()}`,
        name: name.trim() || 'Imported Playlist',
        description:
          description ??
          `${tracks.length} ${prefsRef.current.language === 'vi' ? 'bài hát' : 'songs'}`,
        coverUrl: coverUrl || tracks[0]?.artworkUrl,
        coverTint: '#10B981',
        trackIds: tracks.map((t) => t.id),
        tracks,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setPlaylists((prev) => {
        const next = [pl, ...prev];
        void commitPlaylistChange(prev,next);
        return next;
      });
      return pl;
    },
    []
  );

  const saveAiDjPlaylistChecked = useCallback(async (name:string,tracks:Track[],description:string)=>{
    if(!libraryOpen.current)return false;
    const now=Date.now(),item:Playlist={id:`pl-ai-${now}-${Math.random().toString(36).slice(2)}`,name,description,tracks,
      trackIds:tracks.map(t=>t.id),coverUrl:tracks[0]?.artworkUrl,coverTint:'#10B981',createdAt:now,updatedAt:now};
    const before=livePlaylists.current,next=[item,...before];
    setPlaylists(next);
    return commitPlaylistChange(before,next);
  },[setPlaylists,commitPlaylistChange]);

  // Read only on a listener's gesture. Adopt the exact authoritative row, even when another tab
  // renamed it and its storage event has not arrived. Never infer by title or repair on open.
  const inspectDjPlaylist=useCallback(async(r:ChatPlaylistReceipt,open:boolean,current:()=>boolean):Promise<'verified'|'missing'|'unavailable'>=>{
    const generation=playlistGeneration.current;
    if(!libraryOpen.current||pendingPlaylistEdits.current||!current())return 'unavailable';
    try{
      const rows=await StorageService.loadPlaylists(true);
      if(generation!==playlistGeneration.current||pendingPlaylistEdits.current||!current())return 'unavailable';
      const row=exactReceiptRow(r,rows);
      if(!row)return 'missing';
      if(Platform.OS==='web'&&typeof window!=='undefined'){
        const raw:unknown=JSON.parse(window.localStorage.getItem(PLAYLIST_KEY)??'[]');
        if(!Array.isArray(raw))return 'unavailable';
        const currentRow=exactReceiptRow(r,raw);if(!currentRow)return 'missing';
        // The full row may be sanitized by normal Library loading; compare identity, revision
        // and visible contents rather than matching a cached display name.
        if(currentRow.name!==row.name||currentRow.updatedAt!==row.updatedAt||
          JSON.stringify(currentRow.trackIds)!==JSON.stringify(row.trackIds))return 'unavailable';
      }
      if(!current())return 'unavailable';
      if(open){setPlaylists(rows);setCollectionTarget({kind:'playlist',playlistId:r.id});}
      return 'verified';
    }catch{return 'unavailable';}
  },[setPlaylists]);

  const importPlaylistText = useCallback(
    async (name: string, rawText: string): Promise<Playlist | null> => {
      const matchedTracks = await matchSongList(rawText);
      if (matchedTracks.length === 0) return null;
      const pl = savePlaylistFromTracks(
        name,
        matchedTracks,
        `Imported ${matchedTracks.length} songs`
      );
      showToast(
        prefs.language === 'vi'
          ? `Đã nhập ${matchedTracks.length} bài vào "${pl.name}"`
          : `Imported ${matchedTracks.length} tracks into "${pl.name}"`
      );
      return pl;
    },
    [matchSongList, prefs.language, savePlaylistFromTracks, showToast]
  );

  const repairing=useRef(new Set<string>());
  const coverRetry=useRef({local:new Set<string>(),online:new Set<string>(),deferred:new Map<string,string>(),busy:false,wasOnline:undefined as boolean|undefined});
  const completeDownload=useCallback(async(m:DownloadedTrackMeta,allowNetwork:boolean,owner:()=>boolean=()=>true,signal?:AbortSignal,committing?:()=>void)=>{
    const id=m.track.id;
    const valid=()=>{
      const live=downloadsRef.current[id];
      return owner()&&sameAudio(m,live)&&live.artworkCopy===m.artworkCopy&&
        live.detailsPending===m.detailsPending&&live.track.artworkUrl===m.track.artworkUrl;
    };
    // The same network generation should not immediately spend another
    // request on a transient failure from an explicit batch. Manual retries
    // still work, and never consume the independent cold-start budget.
    const deferred=coverRetry.current.deferred;
    const {row:details,release,cover}=await prepareDetails(m,()=>allowNetwork&&isOnlineRef.current,valid,signal);
    if(allowNetwork&&valid()&&cover==='later')deferred.set(id,repairKey(m));
    else if(cover!=='later'&&deferred.get(id)===repairKey(m))deferred.delete(id);
    const newCover=cover==='stored';
    const row={...details,detailsPending:newCover?undefined:cover==='later'};
    try{
      if(!newCover&&row.detailsPending===m.detailsPending&&JSON.stringify(row.track)===JSON.stringify(m.track))return false;
      if(valid())committing?.();
      if(!valid()||!await mutateDownloads([{kind:'details',expected:m,row}])){
        if(newCover)await discardCopy(row,{},true);
        return false;
      }
      if(newCover)OfflineQueue.artworkSaved(row);
      return newCover;
    }finally{release()}
  },[mutateDownloads]);
  const repairDownloadArtwork=useCallback(async(id:string,allowNetwork=true)=>{
    const m=downloadsRef.current[id];
    if(!m?.track||activeDownloadIds.current.has(id)||repairing.current.has(id))return false;
    if(m.artworkLocalUri)return true;
    repairing.current.add(id);
    try{return await completeDownload(m,allowNetwork&&isOnlineRef.current)}
    catch{return false}
    finally{repairing.current.delete(id)}
  },[completeDownload]);

  // Audio is committed first on purpose. A quit mid-cover fetch used to
  // leave a playable download with no automatic route back to its artwork.
  // Read at most two local candidates/cold start, then give a few missing
  // covers one online repair pass. Neither path ever re-fetches audio.
  const [coverRepairPulse,bumpCoverRepair]=useState(0);
  const coverEpoch=useRef(0);
  useEffect(()=>{
    const arrival=AppState.addEventListener('change',s=>{if(s==='active')bumpCoverRepair(n=>n+1)});
    return ()=>arrival.remove();
  },[]);
  useEffect(()=>{
    if(!libraryOpen.current||!offlineJournalReady)return;
    const epoch=++coverEpoch.current;
    const state=coverRetry.current;
    // New budget only after the OS/browser has reported an actual disconnect;
    // metadata writes, retry failures, and visibility changes do not reset it.
    if(networkReady){
      if(isOnline&&state.wasOnline===false){state.online.clear();state.deferred=new Map()}
      state.wasOnline=isOnline;
    }
    const timer=setTimeout(async()=>{
      if(coverEpoch.current!==epoch||state.busy||AppState.currentState!=='active')return;
      const connected=networkReady&&isOnlineRef.current;
      const tried=connected?state.online:state.local;
      const limit=connected?4:2;
      if(tried.size>=limit)return;
      const playing=currentTrackRef.current;
      const first=playing?downloadsRef.current[playing.id]:undefined;
      const items=Object.values(downloadsRef.current);
      const eligible=(m:DownloadedTrackMeta)=>canRepairCover(m,m===first)&&
        !activeDownloadIds.current.has(m.track.id)&&!OfflineQueue.holdsArtwork(m,connected)&&!repairing.current.has(m.track.id)&&
        !tried.has(repairKey(m))&&(!connected||state.deferred.get(m.track.id)!==repairKey(m));
      const chosen=first&&eligible(first)?first:
        items.find(m=>m.detailsPending===true&&eligible(m))??items.find(eligible);
      if(!chosen)return;
      tried.add(repairKey(chosen));state.busy=true;
      try{await repairDownloadArtwork(chosen.track.id,connected)}
      finally{state.busy=false;bumpCoverRepair(n=>n+1)}
    },750);
    return ()=>{++coverEpoch.current;clearTimeout(timer)};
  },[downloads,currentTrack?.id,networkReady,isOnline,repairDownloadArtwork,coverRepairPulse,offlineJournalReady]);
  // Captures only the requested recording. A change of Player, queue, or
  // screen cannot retarget the operation. All policies are read at dispatch.
  const performDownload = useCallback(async ({task,part,signal,committing}:Work) => {
    const {track,parts}=task, id=track.id;
    const current=()=>!signal.aborted && ownsCopy(task,downloadsRef.current[id]);
    const online=()=>current() && isOnlineRef.current;
    const p=prefsRef.current;
    const vi=p.language==='vi';
    if(!current())return 'changed' as const;
    if(!libraryOpen.current || !isOnlineRef.current)return 'offline' as const;
    if(part==='cover'){
      const m=downloadsRef.current[id];
      if(m?.artworkLocalUri)return 'done' as const;
      if(!m||repairing.current.has(id))return 'failed' as const;
      repairing.current.add(id);
      try{
        const stored=await completeDownload(m,true,current,signal,committing);
        if(!current())return 'changed' as const;
        if(stored||downloadsRef.current[id]?.artworkLocalUri)return 'done' as const;
        return downloadsRef.current[id]?.detailsPending?'failed' as const:'missing' as const;
      }finally{repairing.current.delete(id)}
    }
    if(part==='lyrics'){
      if(!task.copy)return 'changed' as const;
      if(!hasLyricsSource(p.lyricsSources))return 'sources' as const;
      const state=await fillOfflineLyrics(track,p.lyricsSources,online,committing,signal);
      // If playback initially found nothing, surface the new on-disk copy
      // without seeking or starting a second network lyric search.
      if((state==='timed'||state==='plain')&&current()&&currentTrackRef.current?.id===id){
        const playing=currentTrackRef.current;
        const local=await loadPlaybackLyrics(playing,false);
        if(current()&&currentTrackRef.current===playing&&local.lines.length)
          setLyricsReceipt(prev=>prev?.owner===lyricRecordingKey(playing)&&prev.data.trackId===id&&!prev.data.lines.length&&prev.data.origin!=='override'?{owner:prev.owner,data:local}:prev);
      }
      return current()?state:'changed' as const;
    }
    if(part==='mv'){
      // Match the Player's Wi-Fi preference even on a queued save. Network
      // changes can cancel a transfer without cancelling the playback source.
      if(p.videoWifiOnly){
        const net=await NetInfo.fetch().catch(()=>null);
        if(!net || !['wifi','ethernet'].includes(net.type))return 'wifi' as const;
      }
      if(!online())return 'offline' as const;
      const cancel=()=>{MvCache.cancelSave(id)};
      const watch=MvCache.subscribeTransfers(()=>{
        if(MvCache.transfer(id)?.phase==='saving')committing();
      });
      signal.addEventListener('abort',cancel);
      try {
        const result=await MvCache.save(track,task.quality,
          ()=>current()&&(isOnlineRef.current||MvCache.transfer(id)?.phase==='saving'));
        if(result==='saved'){
          if(task.fromPlayer||prefsRef.current.mvOptimize==='ask')
            mvSavedToast(id,track.title,vi,prefsRef.current.mvOptimize);
          return 'done' as const;
        }
        if(result==='exists')return 'done' as const;
        if(task.fromPlayer&&result!=='cancelled'){
          ToastStore.show((vi?'Chưa lưu được MV. ':'Could not save the video. ')+(result==='quality'?(vi?'Đổi độ nét lưu trong Cài đặt MV.':'Change the download resolution in video settings.'):
            result==='none'?(vi?'Chọn MV cho bài này trước khi lưu.':'Pick a music video first.'):
            result==='hls'?(vi?'Nguồn video này chỉ phát trực tuyến.':'This source supports streaming only.'):
            (vi?'Thử lại trong Đã tải.':'Retry in Downloads.')));
        }
        return result;
      } finally { watch();signal.removeEventListener('abort',cancel); }
    }
    if(downloadsRef.current[id] || activeDownloadIds.current.has(id) || privateDeviceTrack(track) || track.isLive)
      return 'changed' as const;
    activeDownloadIds.current.add(id);
    DownloadJobs.start(track);
    try {
      await SourceMemory.load();
      if(!online())throw Error('interrupted');
      const damaged=AudioIntegrity.find(id);
      const exact=damaged?audioRepairSource(track,p.enabledModules,damaged):undefined;
      if(damaged&&!exact){
        if(online())showToast(repairSourceUnavailable(vi));
        return 'failed' as const;
      }
      // An Audius upload already contains its direct stream; its queue is
      // exclusive. Any other repair is restricted to an ID-based resolver.
      const queue=!damaged||exact==='audius'
        ?createStreamCandidateQueue(track,{...p,preferInstantStart:false},monochromeServers,undefined,false,signal):undefined;
      let stream=queue?await queue.next():exact&&exact!=='audius'
        ?await resolveSessionSource(track,exact):undefined;
      while(online()&&stream&&(stream.isPreview||stream.source==='synth'||stream.codec.startsWith('HLS')||
            !/^https?:/i.test(stream.url)))stream=await queue?.next();
      if(!stream||!online())throw Error('No downloadable source');
      DownloadJobs.downloading(id);
      const {row,release}=await StorageService.downloadTrackFile(
        track,stream.url,stream.qualityLabel,stream.headers,
        (got,total)=>{if(!signal.aborted)DownloadJobs.progress(id,got,total)},signal
      );
      const meta={...row,detailsPending:true,withLyrics:!!parts.lyrics,withMv:!!parts.mv&&!MvCache.byTrack(id)};
      try {
        if(!signal.aborted){DownloadJobs.saving(id);await committing(meta);}
        if(signal.aborted||!await mutateDownloads([{kind:'add',row:meta}])){
          await discardCopy(meta,{});
          throw Error('Download index unavailable');
        }
      } finally {release()}
      return meta;
    } catch {
      return isOnlineRef.current?'failed' as const:'offline' as const;
    } finally {DownloadJobs.release(id);activeDownloadIds.current.delete(id)}
  },[completeDownload,mutateDownloads,monochromeServers,showToast]);
  useEffect(()=>{OfflineQueue.setRunner(performDownload)},[performDownload]);
  useEffect(()=>MvPicks.subscribe(id=>{
    OfflineQueue.changeVideo(id,mvChoiceOf({id})?.id,!!MvCache.byTrack(id));
  }),[]);
  useEffect(()=>{
    if(networkReady&&!isOnline)OfflineQueue.interrupt();
  },[networkReady,isOnline]);
  useEffect(()=>{
    if(!prefs.videoWifiOnly)return;
    return NetInfo.addEventListener(net=>{
      if(net.type==='wifi'||net.type==='ethernet'||net.type==='none')return;
      for(const t of OfflineQueue.list())OfflineQueue.stop(t.track.id,'mv','wifi');
    });
  },[prefs.videoWifiOnly]);
  useEffect(()=>{
    const update=()=>{
      const next:Record<string,boolean>={};
      for(const task of OfflineQueue.list())if(inFlight(task.parts.audio))next[task.track.id]=true;
      setDownloadingIds(old=>Object.keys(old).length===Object.keys(next).length&&Object.keys(next).every(k=>old[k])?old:next);
    };
    update();
    return OfflineQueue.subscribe(update);
  },[]);
  const downloadTrack = useCallback(async (track:Track,extras?:DownloadExtras) => {
    const p=prefsRef.current,vi=p.language==='vi';
    if(downloadsRef.current[track.id]||activeDownloadIds.current.has(track.id))return;
    if(!libraryOpen.current||!isOnlineRef.current){
      showToast(!libraryOpen.current?(vi?'Thư viện đang mở. Thử lại sau giây lát.':'Library is opening. Try again shortly.'):
        (vi?'Đang ngoại tuyến. Hãy tải khi có mạng.':'Offline. Try downloading when connected.'));
      return;
    }
    if(privateDeviceTrack(track)||track.isLive)return;
    const damaged=AudioIntegrity.find(track.id);
    if(damaged&&!audioRepairSource(track,p.enabledModules,damaged)){
      showToast(repairSourceUnavailable(vi));
      return;
    }
    const selected:Work['part'][]=['audio','cover'];
    if(extras?.lyrics??p.downloadLyrics!==false)selected.push('lyrics');
    if(extras?.mv??!!p.downloadMv)selected.push('mv');
    if(!OfflineQueue.add(track,selected,p.mvSaveQuality||p.videoQuality||720))
      showToast(vi?'Bài này đang trong hàng tải.':'This song is already in the queue.');
  },[showToast]);

  const copyChangedToast = useCallback(() => showToast(prefsRef.current.language === 'vi'
    ? 'Bản tải đã thay đổi. Chọn lại bài cần thao tác.'
    : 'Downloads changed. Select the copies again.'), [showToast]);
  const removeItems=useCallback(async(trackIds:string[], expected?:readonly DownloadedTrackMeta[], insideFolder?:string)=>{
    // Retain the original snapshot semantics for standalone delete; a multi-step
    // UI may supply the explicit copies from before its confirmation.
    const metas=currentDownloadCopies(expected ? downloadsRef.current : downloads, trackIds, expected, insideFolder);
    if(!metas){copyChangedToast();return false;}
    if(!metas.length)return false;
    const vi=prefsRef.current.language==='vi';
    if(!await mutateDownloads(metas.map(expected=>({kind:'remove',expected,insideFolder})))){
      showToast(vi?'Chưa xóa được. Kiểm tra lại bản tải.':'Could not remove. Check the current download.');
      return false;
    }
    for(const m of metas) {
      const current=OfflineQueue.get(m.track.id);
      if(current?.copy&&sameAudio(current.copy,m))OfflineQueue.stop(m.track.id,undefined,'changed');
    }
    const withMv=metas.filter(m=>m.withMv).map(m=>m.track.id);
    if(withMv.length)MvCache.removeForTracks(withMv);
    showToast(vi?'Đã xoá '+metas.length+' bản tải':'Removed '+metas.length+' download'+(metas.length===1?'':'s'));
    return true;
  },[downloads,mutateDownloads,showToast,copyChangedToast]);
  const removeDownload=useCallback(async (id:string)=>{await removeItems([id]);},[removeItems]);

  const updateAudioLab = useCallback((patch: Partial<AudioLabSettings>) => {
    setAudioLab((prev) => {
      const next = { ...prev, ...patch };
      audioEngine.applyAudioLab(next);
      StorageService.saveAudioLab(next);
      return next;
    });
  }, []);

  const applyEqPreset = useCallback((presetId: string) => {
    triggerHaptic('selection');
    const found = AUTO_EQ_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setAudioLab((prev) => {
      const next: AudioLabSettings = {
        ...prev,
        enabled: true,
        presetId: found.id,
        bands: prev.bands.map((b, idx) => ({ ...b, gainDb: found.gains[idx] ?? 0 })),
      };
      audioEngine.applyAudioLab(next);
      StorageService.saveAudioLab(next);
      return next;
    });
  }, []);

  const addMonochromeServer = useCallback(
    async (rawUrl: string, kind: 'streamer' | 'relay'): Promise<boolean> => {
      const clean = rawUrl.trim().replace(/\/+$/, '');
      if (!clean.startsWith('http')) return false;
      let hostName = clean.replace(/^https?:\/\//, '').split('/')[0];
      const candidate: ModuleServerConfig = {
        url: clean,
        name: hostName || clean,
        builtIn: false,
        kind,
        lastStatus: 'unknown',
      };
      const check = await verifyMonochromeServer(candidate);
      candidate.lastStatus = check.ok ? 'ok' : 'down';
      candidate.lastCheckedAt = Date.now();
      candidate.lastMessage = check.message;

      setMonochromeServers((prev) => {
        const filtered = prev.filter((s) => s.url !== clean);
        const next = [candidate, ...filtered];
        StorageService.saveMonochromeServers(next);
        return next;
      });
      showToast(check.message);
      return check.ok;
    },
    [showToast]
  );

  const removeMonochromeServer = useCallback((url: string) => {
    setMonochromeServers((prev) => {
      const next = prev.filter((s) => s.builtIn || s.url !== url);
      StorageService.saveMonochromeServers(next);
      return next;
    });
  }, []);

  const verifyAllServers = useCallback(async () => {
    const updated = await Promise.all(
      monochromeServers.map(async (srv) => {
        const check = await verifyMonochromeServer(srv);
        return {
          ...srv,
          lastStatus: check.ok ? ('ok' as const) : ('down' as const),
          lastCheckedAt: Date.now(),
          lastMessage: check.message,
        };
      })
    );
    setMonochromeServers(updated);
    StorageService.saveMonochromeServers(updated);
    showToast(
      prefs.language === 'vi' ? 'Đã kiểm tra máy chủ nguồn nhạc' : 'Verified module servers'
    );
  }, [monochromeServers, prefs.language, showToast]);

  // ───────────── Merged features: Spotube · OpenSpot Music · Musike · Cog ─────────────

  const fetchChart = useCallback(async (country: string, genreId: number | null) => {
    const list = await fetchTopSongs(country, genreId, 50);
    return filterBlacklisted(list, prefsRef.current.blacklist);
  }, []);

  // ── playlists that follow a chart ──
  const playlistsNow = useRef<Playlist[]>([]);
  playlistsNow.current = playlists;
  chartEditNoticeRef.current = (id: string) => {
    if (!playlistsNow.current.find((p) => p.id === id)?.chartSource) return;
    ToastStore.show(
      prefsRef.current.language === 'vi'
        ? 'Đã sửa tay nên playlist ngừng tự cập nhật theo bảng xếp hạng'
        : 'Edited by hand, so this playlist stopped following the chart'
    );
  };
  const followChart = useCallback(
    (name: string, tracks: Track[], cc: string, genre: number | null): Playlist => {
      const had = playlistsNow.current.find((p) => {
        const c = chartSourceOf(p);
        return !!c && sameChart(c, cc, genre);
      });
      if (had) return had;
      const now = Date.now();
      const vi = prefsRef.current.language === 'vi';
      const pl = refreshChartPlaylist(
        {
          id: `pl-chart-${now}`,
          name: name.trim() || 'Top 50',
          coverTint: '#B8345A',
          trackIds: [],
          tracks: [],
          createdAt: now,
          updatedAt: now,
          creator: 'Apple Music',
          chartSource: { cc, genre, syncedAt: 0 },
        },
        tracks,
        now,
        vi
      );
      setPlaylists((prev) => {
        const next = [pl, ...prev];
        void commitPlaylistChange(prev,next);
        return next;
      });
      return pl;
    },
    []
  );
  const unfollowChart = useCallback((playlistId: string) => {
    setPlaylists((prev) => {
      const next = prev.map((p) => {
        if (p.id !== playlistId || !p.chartSource) return p;
        const { chartSource: _drop, ...rest } = p;
        return { ...rest, updatedAt: Date.now() };
      });
      void commitPlaylistChange(prev,next);
      return next;
    });
  }, []);
  const syncFollowedChart = useCallback((cc: string, genre: number | null, tracks: Track[]) => {
    if (!tracks.length) return;
    const now = Date.now();
    const vi = prefsRef.current.language === 'vi';
    const hit = playlistsNow.current.some((p) => {
      const c = chartSourceOf(p);
      return !!c && sameChart(c, cc, genre);
    });
    if (!hit) return;
    setPlaylists((prev) => {
      const next = prev.map((p) => {
        const c = chartSourceOf(p);
        return c && sameChart(c, cc, genre) ? refreshChartPlaylist(p, tracks, now, vi) : p;
      });
      void commitPlaylistChange(prev,next);
      return next;
    });
  }, []);
  // on launch (and when the connection comes back): followed charts older than 12 h, one by one
  const chartSyncRan = useRef(false);
  useEffect(() => {
    if (!prefsReady || !isOnline || chartSyncRan.current) return;
    const due = playlistsNow.current.filter((p) => chartPlaylistDue(p, Date.now()));
    if (!due.length) return;
    chartSyncRan.current = true;
    let cancelled = false;
    (async () => {
      let failed = false;
      for (const p of due) {
        if (cancelled) return;
        const c = chartSourceOf(p);
        if (!c) continue;
        const list = await fetchChart(c.cc, c.genre).catch(() => {
          failed = true;
          return [] as Track[];
        });
        if (!list.length) failed = true;
        if (!cancelled && list.length) syncFollowedChart(c.cc, c.genre, list);
      }
      if (!cancelled && failed) chartSyncRan.current = false;
    })();
    return () => {
      cancelled = true;
    };
  }, [prefsReady, isOnline, fetchChart, syncFollowedChart]);

  // Similar songs can extend only the still-current online queue. A
  // delayed catalogue reply cannot start music after a new queue or a pause.
  const similarRequest=useRef(0);
  continueWithSimilarRef.current = (seed: Track) => {
    if(!canOfferSimilar(seed))return;
    const request=++similarRequest.current, owner=queueRef.current, at=queueIndexRef.current;
    const audio=playTokenRef.current, transport=transportEpoch.current, intent=replacementIntent.current;
    const engine=audioEngine.sessionEpoch();
    const current=()=>request===similarRequest.current&&owner===queueRef.current&&at===queueIndexRef.current&&
      audio===playTokenRef.current&&transport===transportEpoch.current&&intent===replacementIntent.current&&
      engine===audioEngine.sessionEpoch()&&canOfferSimilar(seed);
    (async () => {
      const recent = new Set(owner.slice(-60).map(t=>`${t.title}|${t.artist}`.toLowerCase()));
      const pools = await Promise.all([
        searchItunesTracks(seed.artist, 15, 'VN'),
        searchItunesTracks(
          `${seed.genre || ''} ${seed.artist.split(',')[0]} similar`.trim(),
          15,
          'VN'
        ),
      ]);
      if(!current())return;
      const fresh = filterBlacklisted(
        pools.flat().filter((t) => !recent.has(`${t.title}|${t.artist}`.toLowerCase())),
        prefsRef.current.blacklist
      );
      const uniq = Array.from(new Map(fresh.map((t) => [t.id, t])).values())
        .sort(() => Math.random() - 0.5)
        .slice(0, 15);
      if (uniq.length === 0) {
        audioEngine.pause();
        setIsPlaying(false);
        return;
      }
      const start = owner.length;
      setQueue([...owner,...uniq.map(t=>entry(t))]);
      setQueueIndex(start);
      internalStartTrack(uniq[0]);
      showToast(
        prefsRef.current.language === 'vi'
          ? 'Tự phát tiếp: bài tương tự ♪'
          : 'Autoplay: similar songs ♪'
      );
    })().catch(() => undefined);
  };

  const linkRequest=useRef(0);
  const openMusicLink = useCallback(
    async (
      text: string,
      onProgress?: (done: number, total: number) => void, signal?:AbortSignal
    ): Promise<LinkResult> => {
      let link = parseMusicLink(text);
      const isVi = prefsRef.current.language === 'vi';
      // An explicit newer link from either surface supersedes the outstanding resolver.
      const request=++linkRequest.current;
      const active=()=>request===linkRequest.current && !signal?.aborted && isOnlineRef.current;
      const cancelled:LinkResult={kind:'none',message:isVi?'Yêu cầu đã dừng hoặc đang ngoại tuyến.':'Request stopped or offline.'};
      if(!active())return cancelled;
      const actions=linkActions(isVi,active,t=>!isBlacklisted(t,prefsRef.current.blacklist),t=>playTrack(t,[t],0,signal),()=>setIsPlayerOpen(true),
        async(name,tracks,description,cover,check)=>{
          if(!libraryOpen.current||!check())return null;
          const now=Date.now(),item:Playlist={id:`pl-import-${now}-${Math.random().toString(36).slice(2)}`,name,tracks,trackIds:tracks.map(t=>t.id),description,coverUrl:cover||tracks[0]?.artworkUrl,coverTint:'#10B981',createdAt:now,updatedAt:now};
          const ok=await playlistOwner.mutate(rows=>{if(!check())throw Error('stale_link');return [item,...rows];});return ok?item:null;
        });

      if (link?.kind === 'spotify-short') link = await expandSpotifyShortLink(link.url);
      if(!active())return cancelled;
      if (!link)
        return { kind: 'none', message: isVi ? 'Không nhận ra liên kết này' : 'Unrecognised link' };
      // SoundCloud / Bandcamp (played from there) and Deezer (catalog: plays through the other
      // sources, by ISRC or title + artist + length) give their tracks directly — no re-matching
      if (
        link.kind === 'soundcloud' ||
        link.kind === 'bandcamp' ||
        link.kind === 'deezer' ||
        link.kind === 'zing'
      ) {
        const name = {
          soundcloud: 'SoundCloud',
          bandcamp: 'Bandcamp',
          deezer: 'Deezer',
          zing: 'Zing MP3',
        }[link.kind];
        const res =
          link.kind === 'soundcloud'
            ? await fetchSoundCloudLink(link.url)
            : link.kind === 'bandcamp'
              ? await fetchBandcampLink(link.url)
              : link.kind === 'zing'
                ? await fetchZingLink(link.url)
                : await fetchDeezerLink(link.url);
        const tracks = res ? filterBlacklisted(res.tracks, prefsRef.current.blacklist) : [];
        if (!res || tracks.length === 0) {
          return {
            kind: 'none',
            message: isVi
              ? Platform.OS === 'web'
                ? `Liên kết ${name} chỉ mở được trong app iPhone (trình duyệt chặn CORS)`
                : link.kind === 'soundcloud'
                  ? 'Không đọc được liên kết SoundCloud (riêng tư, bị chặn ở khu vực này, hoặc chỉ có cho Go+)'
                  : link.kind === 'bandcamp'
                    ? 'Không đọc được trang Bandcamp (cần liên kết bài hoặc album)'
                    : link.kind === 'zing'
                      ? 'Không đọc được liên kết Zing MP3 (cần liên kết bài, album hoặc playlist)'
                      : 'Không đọc được liên kết Deezer (playlist phải công khai)'
              : `Could not read this ${name} link`,
          };
        }
        if (res.single) {
          return actions.play(tracks[0]);
        }
        return actions.save(
            res.name,
            tracks,
            `${name} · ${tracks.length}`,
            res.coverUrl
          );
      }
      if (link.kind === 'youtube-video') {
        const t = await youtubeVideoTrack(link.id);
        return actions.play(t);
      }
      if (link.kind === 'youtube-playlist') {
        const pl = await fetchYouTubePlaylist(link.id);
        if (!pl || pl.tracks.length === 0) {
          return {
            kind: 'none',
            message: isVi
              ? Platform.OS === 'web'
                ? 'Playlist YouTube chỉ nhập được trên app iOS'
                : 'Không đọc được playlist (riêng tư hoặc bị chặn)'
              : 'Could not read this playlist',
          };
        }
        const tracks = filterBlacklisted(pl.tracks, prefsRef.current.blacklist);
        return actions.save(pl.name, tracks, `YouTube · ${tracks.length}`);
      }
      if (link.kind === 'spotify') {
        const ent = await fetchSpotifyEntity(link.type, link.id);
        if (!ent || ent.items.length === 0) {
          return {
            kind: 'none',
            message: isVi
              ? Platform.OS === 'web' && link.type !== 'track'
                ? 'Playlist Spotify chỉ nhập được trên app iOS (trình duyệt chặn CORS)'
                : 'Không đọc được liên kết Spotify (playlist phải công khai)'
              : 'Could not read this Spotify link (must be public)',
          };
        }
        if(!active())return cancelled;
        const tracks = await matchSongList(ent.items, onProgress,signal);
        if (tracks.length === 0)
          return {
            kind: 'none',
            message: isVi ? 'Không tìm thấy bài nào khớp' : 'No matches found',
          };
        if (link.type === 'track') {
          return actions.play(tracks[0]);
        }
        return actions.save(
            ent.name,
            tracks,
            `Spotify · ${tracks.length}/${ent.items.length} ${isVi ? 'bài khớp' : 'matched'}`,
            ent.coverUrl
          );
      }
      if (link.kind === 'apple') {
        if (link.type === 'song') {
          const album = await fetchAlbumDetails(link.id);
          const t = album?.tracks?.find((x) => x.id===`itunes-${link.id}`||x.id===link.id);
          if (t) {
            return actions.play(t);
          }
        } else if (link.type === 'album') {
          const album = await fetchAlbumDetails(link.id);
          if (album?.tracks?.length) {
            return actions.save(
                album.title,
                album.tracks,
                `Apple Music · ${album.artist}`,
                album.artworkUrl
              );
          }
        }
        return {
          kind: 'none',
          message: isVi ? 'Chưa hỗ trợ liên kết Apple Music này' : 'Unsupported Apple Music link',
        };
      }
      return {
        kind: 'none',
        message: isVi
          ? 'Hỗ trợ: YouTube / YouTube Music, Spotify (bài, playlist, album, nghệ sĩ), Apple Music, SoundCloud, Deezer, Bandcamp, Zing MP3'
          : 'Supported: YouTube / YouTube Music, Spotify, Apple Music, SoundCloud, Deezer, Bandcamp and Zing MP3 links',
      };
    },
    [matchSongList, playTrack]
  );

  const searchSuggestions = useCallback(
    async (q: string, filter: Selection<SearchFilter> = 'all', signal?: AbortSignal): Promise<string[]> => {
      checkSearch(signal);
      const term = q.trim().toLowerCase();
      if (term.length < 2 || deviceQueryMode(q, looksLikeLink(q)) !== 'normal') return [];
      const local = searchHistory.filter((s) => s.toLowerCase().startsWith(term)).slice(0, 3);
      const remote = await withSearchDeadline(async secureSignal => {
        const canSuggest = () => !secureSignal.aborted && isOnlineRef.current && prefsRef.current.searchSuggestions;
        if (canSuggest() && Platform.OS !== 'web' && (filter === 'all' || selected(filter, 'innertube')) && prefsRef.current.enabledModules.innertube) {
          const hints = await fetchInnerTubeSuggestions(term, secureSignal).catch(() => []);
          if (hints.length) return hints;
        }
        if (canSuggest() && (filter === 'all' || selected(filter, 'itunes')) && prefsRef.current.enabledModules.itunes) {
          const hits = await searchItunesTracks(term, 6, 'VN', secureSignal);
          return hits.map(t => (t.title + ' ' + t.artist).trim());
        }
        return [];
      }, signal, 3500).catch(() => []);
      checkSearch(signal);
      const seen = new Set<string>();
      return [...local, ...remote]
        .filter((s) => {
          const k = s.toLowerCase();
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .slice(0, 8);
    },
    [searchHistory, prefs.enabledModules, prefs.searchSuggestions]
  );

  const addTracksToPlaylist = useCallback(async (id: string, tracks: Track[]) => {
    const pl = livePlaylists.current.find(p => p.id === id);
    if (!pl) {
      showToast(playlistAddMessage({ kind: 'missing' }, prefsRef.current.language === 'vi'));
      return;
    }
    await addTrackToPlaylist(existingPlaylistTarget(pl), tracks);
  }, [addTrackToPlaylist, showToast]);

  const removeTracksFromPlaylist = useCallback((playlistId: string, trackIds: string[]) => {
    const drop = new Set(trackIds);
    chartEditNoticeRef.current(playlistId);
    setPlaylists((prev) => {
      const next = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const kept = pl.tracks.filter((t) => !drop.has(t.id));
        return {
          ...detachChart(pl),
          tracks: kept,
          trackIds: kept.map((t) => t.id),
          updatedAt: Date.now(),
        };
      });
      void commitPlaylistChange(prev,next);
      return next;
    });
  }, []);

  const updatePlaylist=useCallback(async(id:string,patch:PlaylistPatch,frozenBase?:Playlist)=>{
    const base=frozenBase??livePlaylists.current.find(p=>p.id===id);if(!libraryOpen.current||!base||base.id!==id)return false;
    if(!Object.keys(patch).length)return true;
    let wanted=editedPlaylist(base,patch,Date.now());
    const detach=!!base.chartSource&&!!patch.tracks&&JSON.stringify(wanted.trackIds)!==JSON.stringify(base.trackIds);
    if(detach)wanted=detachChart(wanted);
    let oldCover:string|undefined;
    const ok=await playlistOwner.mutate(current=>{
      const old=current.find(p=>p.id===id);if(!old)throw Error('playlist_removed');
      const next=mergePlaylistIntent([base],[wanted],current);
      if(patch.coverUrl!==undefined && old.coverUrl!==wanted.coverUrl && old.coverUrl &&
          !next.some(p=>p.coverUrl===old.coverUrl))oldCover=old.coverUrl;
      return next;
    });
    if(ok){if(oldCover)LocalLibrary.forgetImage(oldCover);if(detach)chartEditNoticeRef.current(id);}
    return ok;
  },[]);

  const togglePinPlaylist = useCallback(async (id: string, expected?: Playlist) => {
    const base = expected ?? livePlaylists.current.find(p => p.id === id);
    if (!libraryOpen.current || !base || base.id !== id) return false;
    const pin = !base.pinnedAt;
    const ok = await playlistOwner.mutate(current => {
      const pl = current.find(p => p.id === id);
      if (!pl || pl.createdAt !== base.createdAt || pl.name !== base.name ||
          pl.pinnedAt !== base.pinnedAt) throw Error('playlist_changed');
      // A pin can merge with unrelated track edits, but must not toggle a newer pin.
      const next = { ...pl, pinnedAt: pin ? Date.now() : undefined };
      return current.map(p => p === pl ? next : p);
    });
    const vi = prefsRef.current.language === 'vi';
    if (!ok) {
      void syncPlaylists();
      showToast(vi ? 'Không lưu được thay đổi ghim. Hãy kiểm tra lại playlist.'
        : 'Pin change could not be saved. Check the playlist.');
      return false;
    }
    triggerHaptic('light');
    showToast(pin
      ? vi ? `Đã ghim “${base.name}” lên đầu` : `Pinned “${base.name}” to the top`
      : vi ? `Đã bỏ ghim “${base.name}”` : `Unpinned “${base.name}”`);
    return true;
  }, [showToast, syncPlaylists]);

  const movePlaylistTrack = useCallback((id: string, from: number, to: number) => {
    if (from !== to) chartEditNoticeRef.current(id);
    setPlaylists((prev) => {
      const next = prev.map((pl) => {
        if (pl.id !== id || from === to) return pl;
        if (from < 0 || from >= pl.tracks.length) return pl;
        const tracks = [...pl.tracks];
        const [t] = tracks.splice(from, 1);
        tracks.splice(Math.max(0, Math.min(tracks.length, to)), 0, t);
        return {
          ...detachChart(pl),
          tracks,
          trackIds: tracks.map((x) => x.id),
          updatedAt: Date.now(),
        };
      });
      void commitPlaylistChange(prev,next);
      return next;
    });
  }, []);

  const switchToVideoAudio = useCallback(
    (mvId: string | null) => {
      const cur = currentTrackRef.current;
      if (!cur || (cur.mvId || null) === mvId) return;
      const next = { ...cur, mvId: mvId || undefined };
      setQueue((prev) => prev.map((t) => (t.id === cur.id ? withOrigin(next,t) : t)));
      // same song, sound from the video instead: keep the old stream going until it takes over
      internalStartTrack(next, PlaybackClock.get(), true);
    },
    [internalStartTrack]
  );

  const removeDownloads=removeItems;
  const setDownloadsFolder = useCallback(async (trackIds: string[], folder: string | null,
    expected?: readonly DownloadedTrackMeta[], insideFolder?:string) => {
    const name=folder?.trim()||undefined;
    const metas=currentDownloadCopies(expected ? downloadsRef.current : downloads, trackIds, expected, insideFolder);
    if(!metas){copyChangedToast();return false;}
    const changes=metas.filter(m=>m.folder!==name)
      .map(expected=>({kind:'folder' as const,expected,folder:name,insideFolder}));
    if(!changes.length)return !!metas.length;
    const ok=await mutateDownloads(changes);
    const vi=prefsRef.current.language==='vi';
    if(!ok)showToast(vi?'Chưa lưu được thư mục.':'Could not save the folder.');
    else if(name)showToast(vi?'Đã xếp vào “'+name+'”':'Moved to “'+name+'”');
    else showToast(vi?'Đã bỏ khỏi thư mục':'Removed from folder');
    return ok;
  },[downloads,mutateDownloads,showToast,copyChangedToast]);

  const moveDownloadsToLocal = useCallback(
    async (trackIds: string[], dir: string, expected?:readonly DownloadedTrackMeta[], insideFolder?:string) => {
      // Local Files on web is session-only. Never move durable downloads into RAM.
      if(Platform.OS==='web')return 0;
      const cur=downloadsRef.current;
      const targets=currentDownloadCopies(cur,trackIds,expected,insideFolder);
      if(!targets){copyChangedToast();return 0;}
      const metas=targets.filter(m=>!activeDownloadIds.current.has(m.track.id)&&!inFlight(OfflineQueue.get(m.track.id)?.parts.cover)&&!repairing.current.has(m.track.id));
      if (!metas.length) {
        if(expected)showToast(prefsRef.current.language==='vi'?'Tệp đang bận. Thử lại sau.':'Files are busy. Try again later.');
        return 0;
      }
      const items = metas.map((m) => {
        const t = m.track;
        const ext = (
          m.localUri.match(/\.(m4a|flac|mp3|aac|mp4|wav)(?:$|\?)/i)?.[1] || 'm4a'
        ).toLowerCase();
        return {
          uri: m.localUri,
          name: `${t.artist ? `${t.artist} - ` : ''}${t.title}.${ext}`,
          edit: {
            title: t.title,
            artist: t.artist,
            album: t.album,
            trackNo: t.albumPosition?.number,
            year: t.releaseYear,
            genre: t.genre,
          },
          cover: m.artworkLocalUri,
        };
      });
      const moved = await LocalLibrary.adopt(items, dir);
      const map: Record<string, Track> = {};
      const done: string[] = [];
      metas.forEach((m, i) => {
        const nt = moved[i];
        if (nt) {
          map[m.track.id] = nt;
          done.push(m.track.id);
        }
      });
      const vi=prefsRef.current.language==='vi';
      if(!done.length){
        if(expected)showToast(vi?'Chưa chuyển được tệp. Kiểm tra bản tải và dung lượng.':'Nothing moved. Check downloads and free space.');
        return 0;
      }
      let lyricConflict=false;
      for(const id of done){
        try{await copyLyricsToLocal(cur[id].track,map[id])}
        catch{lyricConflict=true}
      }
      // Keep the source available through lyric transfer and remap. If the
      // original selection changed while copying, leave both copies instead
      // of retargeting playlists or releasing the replacement's audio.
      if(expected&&!currentDownloadCopies(downloadsRef.current,done,done.map(id=>cur[id]),insideFolder)){
        showToast(vi?'Đã sao chép tệp. Bản tải đã thay đổi nên không di chuyển.':'Copied files. Downloads changed, so no move was applied.');
        return 0;
      }
      applyTrackRemap(map);
      if(!await mutateDownloads(done.map(id=>({kind:'remove',expected:cur[id],insideFolder})))){
        showToast(vi?'Đã sao chép tệp nhưng chưa cập nhật được danh sách tải.':'Copied files. Could not update Downloads.');
        return 0;
      }
      if(lyricConflict)
        showToast(vi?'Đã chuyển nhạc. Một số lời chưa chuyển được, bản gốc vẫn còn.':'Moved music. Some lyrics could not be copied; originals kept.');
      else showToast(vi?'Đã chuyển '+done.length+'/'+trackIds.length+' bài sang Tệp trên máy':'Moved '+done.length+' of '+trackIds.length+' to Local Files');
      return done.length;
    },
    [applyTrackRemap,mutateDownloads,showToast,copyChangedToast]
  );

  const likeTracks = useCallback(
    (tracks: Track[]) => {
      setLikedTracks((prev) => {
        const have = new Set(prev.map((t) => t.id));
        const next = [...tracks.filter((t) => !have.has(t.id)), ...prev];
        StorageService.saveLikedTracks(next);
        return next;
      });
      showToast(
        prefsRef.current.language === 'vi'
          ? `Đã thích ${tracks.length} bài ♥`
          : `Liked ${tracks.length} songs ♥`
      );
    },
    [showToast]
  );

  const queueTracks = useCallback(
    (tracks: Track[], next = false, playlistId?:string) => {
      const rows=tracks.map(t=>entry(t,playlistId));
      setQueue((prev) => {
        const copy = [...prev];
        if (next && copy.length > 0) copy.splice(queueIndexRef.current + 1, 0, ...rows);
        else copy.push(...rows);
        return copy;
      });
      showToast(
        prefsRef.current.language === 'vi'
          ? `Đã thêm ${tracks.length} bài vào hàng chờ`
          : `Queued ${tracks.length} songs`
      );
    },
    [showToast]
  );

  const readListeningDayReplay=useCallback(async(day:string,authorized?:()=>boolean|Promise<boolean>)=>{
    const unavailable=()=>projectLocalDayReplay(day,null,()=>true);
    try{
      if(!libraryOpen.current||authorized&&!await authorized())return unavailable();
      const source=await readStoredReplaySource();
      if(!libraryOpen.current||authorized&&!await authorized())return unavailable();
      const latest=replaySourceAtCommit(source);
      const preview=projectLocalDayReplay(day,latest.history,t=>latest.blocked(t)||isBlacklisted(t,prefsRef.current.blacklist));
      replayOwners.current.set(preview,replayLiveHistory.current);return preview;
    }catch{return unavailable();}
  },[]);
  const appendDayReplaySelection=useCallback(async(preview:LocalDayReplay,keys:readonly string[],authorized?:()=>boolean|Promise<boolean>)=>{
    // The receipt is attached to this locally displayed preview only; no durable extra diary,
    // identifier or account transfer. A second click on the same preview cannot append twice.
    if(!libraryOpen.current||!replayOwners.current.has(preview)||replayClaimed.current.has(preview))return false;
    replayClaimed.current.add(preview);let committed=false;
    try{
      if(authorized&&!await authorized())return false;
      const source=await readStoredReplaySource();
      if(!libraryOpen.current||authorized&&!await authorized())return false;
      const latest=replaySourceAtCommit(source);
      const blocked=(t:Track)=>latest.blocked(t)||isBlacklisted(t,prefsRef.current.blacklist);
      const result=validateLocalDayReplay(preview,keys,latest.history,blocked);
      if(!result.ok)return false;
      if(replayOwners.current.get(preview)!==replayLiveHistory.current&&!validateLocalDayReplay(preview,keys,replayLiveHistory.current,blocked).ok)return false;
      // Append to the current queue, preserving unrelated edits, duplicate occurrences and playhead.
      // No player start, stream resolution, seek or playlist write occurs here.
      const rows=result.tracks.map(t=>entry(t));
      setQueue(prev=>[...prev,...rows]);committed=true;return true;
    }catch{return false;}finally{if(!committed)replayClaimed.current.delete(preview);}
  },[]);
  const isBlocked = useCallback(
    (track: Track) => isBlacklisted(track, prefs.blacklist),
    [prefs.blacklist]
  );
  const blockTrack = useCallback(
    (track: Track) => {
      const bl = prefsRef.current.blacklist;
      if (bl.tracks.some((t) => t.id === track.id)) return;
      updatePrefs({
        blacklist: {
          ...bl,
          tracks: [...bl.tracks, { id: track.id, title: track.title, artist: track.artist }],
        },
      });
      setQueueState(prev=>{
        const change=withoutBlocked(prev.queue,prev.queueIndex,track.id);
        return change.queue===prev.queue?prev:{...manualQueueChange(prev,change.queue),queueIndex:change.queueIndex};
      });
      showToast(
        prefsRef.current.language === 'vi' ? `Đã chặn "${track.title}"` : `Blocked "${track.title}"`
      );
    },
    [showToast, updatePrefs]
  );
  const blockArtist = useCallback(
    (name: string) => {
      const bl = prefsRef.current.blacklist;
      const clean = name.split(/,|&| feat\.?| ft\./i)[0].trim();
      if (!clean || bl.artists.some((a) => a.toLowerCase() === clean.toLowerCase())) return;
      updatePrefs({ blacklist: { ...bl, artists: [...bl.artists, clean] } });
      showToast(
        prefsRef.current.language === 'vi' ? `Đã chặn nghệ sĩ ${clean}` : `Blocked artist ${clean}`
      );
    },
    [showToast, updatePrefs]
  );
  const unblockTrack = useCallback(
    (id: string) => {
      const bl = prefsRef.current.blacklist;
      updatePrefs({ blacklist: { ...bl, tracks: bl.tracks.filter((t) => t.id !== id) } });
    },
    [updatePrefs]
  );
  const unblockArtist = useCallback(
    (name: string) => {
      const bl = prefsRef.current.blacklist;
      updatePrefs({ blacklist: { ...bl, artists: bl.artists.filter((a) => a !== name) } });
    },
    [updatePrefs]
  );

  const exportLibrary = useCallback(async () => {
    try {
      const { onboarded: _o, setupProgress: _progress, ...prefsToSave } = prefsRef.current;
      if(!libraryOpen.current||listening.epoch!==await historyEpoch()){
        showToast(prefsRef.current.language==='vi'?'Lịch sử đã đổi. Hãy thử xuất lại.':'History changed. Try exporting again.');
        return;
      }
      const name = await exportBackupFile(
        buildBackup({
          likedTracks,
          playlists,
          history,
          searchHistory,
          prefs: prefsToSave,
          audioLab,
          tags: TagStore.count() ? TagStore.exportData() : undefined,
        })
      );
      showToast(prefsRef.current.language === 'vi' ? `Đã xuất ${name}` : `Exported ${name}`);
    } catch (e: any) {
      showToast(String(e?.message || 'Export failed'));
    }
  }, [audioLab, history, listening.epoch, likedTracks, playlists, searchHistory, showToast]);

  const pickLibraryBackup = useCallback(async () => {
    const text = await pickBackupFile();
    if (!text) return null;
    const backup = parseBackup(text);
    return { backup, preview: previewBackup(backup, { likedTracks, playlists }) };
  }, [likedTracks, playlists]);

  // ── automatic daily backup ──
  /** the newest library for the backup writer (which runs from AppState, outside render) */
  const libSnapRef = useRef({ likedTracks, playlists, history, epoch:listening.epoch, searchHistory, audioLab });
  libSnapRef.current = { likedTracks, playlists, history, epoch:listening.epoch, searchHistory, audioLab };
  const writeTodaysBackup = useCallback(async (force: boolean) => {
    // only once the saved library is in — never back up the empty start state
    if (!hydratedRef.current || Platform.OS === 'web') return false;
    const L = libSnapRef.current;
    if (!L.likedTracks.length && !L.playlists.length && !L.history.length) return false;
    const today = new Date().toISOString().slice(0, 10);
    if (!force && listAutoBackups()[0]?.day === today) return false;
    const { onboarded: _o, setupProgress: _progress, ...prefsToSave } = prefsRef.current;
    return listeningLock(async()=>{
      if(L.epoch!==await historyEpoch())return false;
      return writeAutoBackup(buildBackup({
        likedTracks: L.likedTracks,
        playlists: L.playlists,
        history: L.history,
        searchHistory: L.searchHistory,
        prefs: prefsToSave,
        audioLab: L.audioLab,
        tags: TagStore.count() ? TagStore.exportData() : undefined,
      }));
    }).catch(() => false);
  }, []);
  // Settings › Tab bar › Open on: once the settings are in, start on the chosen tab (unless
  // something — a shortcut, a link — already moved you elsewhere)
  const startTabApplied = useRef(false);
  useEffect(() => {
    if (!prefsReady || startTabApplied.current) return;
    startTabApplied.current = true;
    const want = prefs.startTab;
    if (want && want !== 'home') setActiveTab((cur) => (cur === 'home' ? want : cur));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsReady]);

  useEffect(() => {
    if (!prefsReady || !prefs.onboarded || !prefs.autoBackup) return;
    // a while after launch (the library is surely loaded), and whenever the app is left
    const t = setTimeout(() => writeTodaysBackup(false), 45000);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background') writeTodaysBackup(false);
    });
    return () => {
      clearTimeout(t);
      sub.remove();
    };
  }, [prefsReady, prefs.onboarded, prefs.autoBackup, writeTodaysBackup]);
  const autoBackups = useCallback(() => listAutoBackups(), []);
  const pickAutoBackup = useCallback(
    async (uri: string) => {
      const backup = parseBackup(await readAutoBackup(uri));
      return { backup, preview: previewBackup(backup, { likedTracks, playlists }) };
    },
    [likedTracks, playlists]
  );
  const backupNow = useCallback(async () => {
    const ok = await writeTodaysBackup(true);
    const vi = prefsRef.current.language === 'vi';
    showToast(
      ok
        ? vi
          ? 'Đã sao lưu vào Tệp › HolySic › Backups'
          : 'Backed up to Files › HolySic › Backups'
        : vi
          ? 'Chưa có gì để sao lưu'
          : 'Nothing to back up yet'
    );
    return ok;
  }, [showToast, writeTodaysBackup]);
  const dataReport = useCallback(async (): Promise<DataReport> => {
    const boot = await StorageService.boot();
    const rep = StorageService.repairs();
    return {
      version: BUILD_INFO.version,
      build: BUILD_INFO.build,
      commit: BUILD_INFO.commit,
      schema: boot?.meta.schema ?? 0,
      launches: boot?.meta.launches ?? 0,
      firstSeenAt: boot?.meta.firstSeenAt,
      updatedAt: boot?.meta.updatedAt,
      prevVersion: boot?.meta.prevVersion
        ? `${boot.meta.prevVersion} (${boot.meta.prevBuild})`
        : boot?.meta.prevBuild,
      downgraded: !!boot?.downgraded,
      log: boot?.meta.log ?? [],
      repairs: [...rep.library, ...rep.prefs.map((k) => `pref:${k}`)],
    };
  }, []);

  const applyLibraryBackup = useCallback(
    async (backup: LibraryBackup, mode: 'merge' | 'replace', includeSettings: boolean) => {
      const source = mergeLibrary({ likedTracks, playlists, history, searchHistory }, backup, mode);
      const merged = {
        ...source,
        likedTracks: source.likedTracks.filter((track) => !isLegacyShowcaseTrack(track)),
        playlists: source.playlists
          .map(cleanLegacySeedPlaylist)
          .filter((playlist): playlist is Playlist => playlist !== null),
        history: source.history.filter((event) => !isLegacyShowcaseTrack(event.track)),
      };
      const playlistSaved = await commitPlaylistChange(playlists, merged.playlists);
      if (!playlistSaved) return false;
      setLikedTracks(merged.likedTracks);
      StorageService.saveLikedTracks(merged.likedTracks);
      setPlaylists(merged.playlists);
      setHistory(()=>merged.history);
      setSearchHistory(merged.searchHistory);
      StorageService.saveSearchHistory(merged.searchHistory);
      // tags: merged by name, or replaced along with the library
      if (backup.tags) TagStore.importData(backup.tags, mode);
      else if (mode === 'replace') TagStore.importData(null, 'replace');
      if (includeSettings && backup.prefs) {
        const { onboarded: _o, setupProgress: _progress, ...rest } = backup.prefs;
        updatePrefs({
          ...StorageService.preparePrefsImport(
            prefsRef.current,
            rest as Partial<HolySicPreferences>
          ),
          onboarded: true,
        });
      }
      if (includeSettings && backup.audioLab) {
        const lab = { ...DEFAULT_AUDIO_LAB, ...backup.audioLab };
        setAudioLab(lab);
        StorageService.saveAudioLab(lab);
        audioEngine.applyAudioLab(lab);
      }
      showToast(
        prefsRef.current.language === 'vi'
          ? `Đã khôi phục (${mode === 'merge' ? 'gộp' : 'thay thế'}): ${merged.likedTracks.length} bài thích, ${merged.playlists.length} playlist`
          : `Restored (${mode}): ${merged.likedTracks.length} liked, ${merged.playlists.length} playlists`
      );
      return true;
    },
    [commitPlaylistChange, history, likedTracks, playlists, searchHistory, showToast, updatePrefs]
  );

  const importLocalFiles = useCallback(async () => {
    try {
      // copies the picked songs (original names) into the Local Files library folder
      const n = await LocalLibrary.importFromPicker('');
      const vi = prefsRef.current.language === 'vi';
      const skipped = LocalLibrary.lastSkipped;
      const skipMsg = skipped.length
        ? vi
          ? `Bỏ qua ${skipped.length} tệp iOS không phát được (${[...new Set(skipped.map((x) => x.reason))].join(', ')})`
          : `Skipped ${skipped.length} file(s) iOS can't play (${[...new Set(skipped.map((x) => x.reason))].join(', ')})`
        : '';
      if (n === 0) {
        if (skipMsg) showToast(skipMsg);
        return 0;
      }
      showToast(
        (vi ? `Đã thêm ${n} tệp vào Nhạc trên máy` : `Added ${n} files to Local Files`) +
          (skipMsg ? ` · ${skipMsg}` : '')
      );
      return n;
    } catch (e: any) {
      showToast(String(e?.message || 'Import failed'));
      return 0;
    }
  }, [showToast]);

  const connectLastfm = useCallback(async (k: string, s: string, u: string, pw: string) => {
    const name = await Scrobbler.connectLastfm(k, s, u, pw);
    setScrobbleState(Scrobbler.get());
    return name;
  }, []);
  const connectListenBrainz = useCallback(async (token: string) => {
    const name = await Scrobbler.connectListenBrainz(token);
    setScrobbleState(Scrobbler.get());
    return name;
  }, []);
  const disconnectScrobbler = useCallback(async (service: 'lastfm' | 'listenbrainz') => {
    await Scrobbler.disconnect(service);
    setScrobbleState(Scrobbler.get());
  }, []);
  const setScrobbleEnabled = useCallback((enabled: boolean) => {
    Scrobbler.update({ enabled }).then(setScrobbleState);
  }, []);

  const seekBy = useCallback((deltaSec: number) => {
    if (currentTrackRef.current?.isLive) return;
    const target = Math.max(0, PlaybackClock.get() + deltaSec);
    seekTo(target);
  }, [seekTo]);

  // Bit-perfect: engine bypass + output sample rate follows the song (back to normal when off)
  useEffect(() => {
    audioEngine.setBitPerfect(prefs.bitPerfect);
    if (!prefs.bitPerfect) {
      AudioOutput.reset();
      return;
    }
    const facts = sourceFacts(currentTrack, resolvedStream);
    if (facts.rateHz) {
      AudioOutput.matchSampleRate(facts.rateHz);
      return;
    }
    // rate not in the metadata: use the one measured from the PCM tap once audio flows
    AudioOutput.reset();
    const t = setTimeout(() => {
      const measured = audioEngine.measuredSampleRate();
      if (measured) AudioOutput.matchSampleRate(measured);
    }, 3500);
    return () => clearTimeout(t);
  }, [prefs.bitPerfect, currentTrack, resolvedStream]);

  // MIDI sound settings → the renderer (new renders use them; cached ones are keyed by them)
  useEffect(() => {
    MidiRender.configure({ sound: prefs.midiSound || 'sampled', piano: prefs.midiPiano || '0:0' });
    Instruments.configure({ auto: prefs.midiAutoDownload !== false });
  }, [prefs.midiSound, prefs.midiPiano, prefs.midiAutoDownload]);

  // Re-apply normalisation immediately when the switch changes
  useEffect(() => {
    if (currentTrack)
      audioEngine.setGainMultiplier(
        Loudness.multiplier(currentTrack, resolvedStream, prefs.normalizeVolume)
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.normalizeVolume]);

  const loudnessLabel = useMemo(
    () =>
      currentTrack && prefs.normalizeVolume && !prefs.bitPerfect
        ? Loudness.describe(currentTrack, resolvedStream)
        : null,
    [currentTrack, prefs.normalizeVolume, prefs.bitPerfect, resolvedStream]
  );

  const [importSheet, setImportSheet] = useState<{ mode: 'link' | 'list'; text: string } | null>(
    null
  );
  const [chartsSheet, setChartsSheet] = useState<ChartsTarget | null>(null);
  const openImport = useCallback(
    (mode: 'link' | 'list', text = '') => setImportSheet({ mode, text }),
    []
  );
  const closeImport = useCallback(() => setImportSheet(null), []);
  const openCharts = useCallback(
    (genre?: number | null, country?: string) =>
      setChartsSheet(
        genre === undefined && !country
          ? { view: 'hub', at: Date.now() }
          : { view: 'chart', genre: genre ?? null, country, at: Date.now() }
      ),
    []
  );
  const closeCharts = useCallback(() => setChartsSheet(null), []);
  const [radioOpen, setRadioOpen] = useState(false);
  const openRadio = useCallback(() => setRadioOpen(true), []);
  const closeRadio = useCallback(() => setRadioOpen(false), []);
  const isFavoriteStation = useCallback(
    (id: string) => (prefs.favoriteStations || []).some((x) => x.id === id),
    [prefs.favoriteStations]
  );
  const toggleFavoriteStation = useCallback(
    (station: Track) => {
      const list = prefsRef.current.favoriteStations || [];
      const has = list.some((x) => x.id === station.id);
      triggerHaptic('light');
      updatePrefs({
        favoriteStations: has
          ? list.filter((x) => x.id !== station.id)
          : [station, ...list].slice(0, 60),
      });
      showToast(
        prefsRef.current.language === 'vi'
          ? has
            ? 'Đã bỏ lưu đài'
            : 'Đã lưu đài radio'
          : has
            ? 'Station removed'
            : 'Station saved'
      );
    },
    [showToast, updatePrefs]
  );

  // Per-song lyrics delay (Spotube) — kept for the 300 most recent songs. No small cap: an intro
  // the lyrics don't know about, or lyrics of another cut of the song, can be a minute off.
  const writeLyricsOffset = useCallback(
    (fn: (cur: number) => number) => {
      const tr=currentTrackRef.current, owner=playTokenRef.current;
      if (!tr||!prefsLoadedRef.current) return;
      // Several key/touch events may land during one render. Rebase every
      // step on the previous update, never the display label's old offset.
      setPrefs(previous=>{
        if(playTokenRef.current!==owner||currentTrackRef.current?.id!==tr.id)return previous;
        const map={...(previous.lyricsOffsets||{})}, cur=map[tr.id]??0;
        const raw=fn(cur);
        const next=Number.isFinite(raw)?Math.round(Math.max(-3_600_000,Math.min(3_600_000,raw))):cur;
        if(next===cur)return previous;
        delete map[tr.id];
        if(next!==0)map[tr.id]=next;
        const keys=Object.keys(map);
        if(keys.length>300)for(const k of keys.slice(0,keys.length-300))delete map[k];
        const result={...previous,lyricsOffsets:map};
        StorageService.savePreferences(result);
        return result;
      });
    },[]
  );
  const nudgeLyricsOffset = useCallback(
    (delta: number | 'reset', feedback=true) => {
      if(feedback)triggerHaptic('selection');
      writeLyricsOffset(cur=>delta==='reset'?0:cur+delta);
    },
    [writeLyricsOffset]
  );
  const setLyricsOffset = useCallback(
    (ms: number) => writeLyricsOffset(() => ms),
    [writeLyricsOffset]
  );

  const shareTrack = useCallback(
    async (track: Track) => {
      try {
        await shareTrackSheet(track);
        if (Platform.OS === 'web' && !(globalThis as any).navigator?.share) {
          showToast(prefsRef.current.language === 'vi' ? 'Đã sao chép liên kết' : 'Link copied');
        }
      } catch {
        /* user cancelled */
      }
    },
    [showToast]
  );

  const exportDownload = useCallback(
    async (trackId: string) => {
      const meta = downloadsRef.current[trackId];
      const vi = prefsRef.current.language === 'vi';
      if (!meta) {
        showToast(vi ? 'Bài này chưa được tải xuống' : 'This song is not downloaded');
        return;
      }
      const ok = await exportDownloadToFiles(meta).catch(() => false);
      if (!ok)
        showToast(vi ? 'Không xuất được tệp trên thiết bị này' : 'Could not export the file here');
    },
    [showToast]
  );

  const extras = useMemo<HolySicExtras>(
    () => ({
      isOnline,networkReady,
      prefsReady,
      importSheet,
      openImport,
      closeImport,
      chartsSheet,
      openCharts,
      radioOpen,
      openRadio,
      closeRadio,
      isFavoriteStation,
      toggleFavoriteStation,
      closeCharts,
      fetchChart,
      followChart,
      unfollowChart,
      syncFollowedChart,
      openMusicLink,
      matchSongList,
      savePlaylistFromTracks, saveAiDjPlaylistChecked, inspectDjPlaylist,
      searchSuggestions,
      addTracksToPlaylist,
      likeTracks,
      queueTracks,appendReviewedQueue,readQueueAppendReceipt,readListeningDayReplay,appendDayReplaySelection,
      removeTracksFromPlaylist,
      updatePlaylist,
      togglePinPlaylist,
      movePlaylistTrack,
      removeDownloads,
      switchToVideoAudio,
      setDownloadsFolder,
      moveDownloadsToLocal,
      isBlocked,
      blockTrack,
      blockArtist,
      unblockTrack,
      unblockArtist,
      exportLibrary,
      pickLibraryBackup,
      autoBackups,
      pickAutoBackup,
      backupNow,
      dataReport,
      applyLibraryBackup,
      importLocalFiles,
      scrobble: scrobbleState,
      connectLastfm,
      connectListenBrainz,
      disconnectScrobbler,
      setScrobbleEnabled,
      seekBy,
      loudnessLabel,
    }),
    [
      isOnline,networkReady,
      prefsReady,
      importSheet,
      openImport,
      closeImport,
      chartsSheet,
      openCharts,
      radioOpen,
      openRadio,
      closeRadio,
      isFavoriteStation,
      toggleFavoriteStation,
      closeCharts,
      fetchChart,
      followChart,
      unfollowChart,
      syncFollowedChart,
      openMusicLink,
      matchSongList,
      savePlaylistFromTracks, saveAiDjPlaylistChecked, inspectDjPlaylist,
      searchSuggestions,
      addTracksToPlaylist,
      likeTracks,
      queueTracks,appendReviewedQueue,readQueueAppendReceipt,readListeningDayReplay,appendDayReplaySelection,
      removeTracksFromPlaylist,
      updatePlaylist,
      togglePinPlaylist,
      movePlaylistTrack,
      removeDownloads,
      switchToVideoAudio,
      setDownloadsFolder,
      moveDownloadsToLocal,
      isBlocked,
      blockTrack,
      blockArtist,
      unblockTrack,
      unblockArtist,
      exportLibrary,
      pickLibraryBackup,
      autoBackups,
      pickAutoBackup,
      backupNow,
      dataReport,
      applyLibraryBackup,
      importLocalFiles,
      scrobbleState,
      connectLastfm,
      connectListenBrainz,
      disconnectScrobbler,
      setScrobbleEnabled,
      seekBy,
      loudnessLabel,
    ]
  );

  const openCollection = useCallback((target: CollectionTarget | null) => {
    triggerHaptic('light');
    // null is a deliberate exit (Play, Search or DJ hand-off), not Back.
    setCollectionTarget(target);
  }, [setCollectionTarget]);

  const backCollection = useCallback((from: CollectionTarget) => {
    const lists = livePlaylists.current;
    const tags = TagStore.list();
    triggerHaptic('light');
    setCollectionPath(path => {
      // Ignore a delayed animation from a previous visit; don't reopen a
      // parent that was deleted in the meantime.
      let i = path.length - 1;
      if (path[i] !== from) return path;
      while (--i >= 0) {
        const parent = path[i];
        if (parent.kind === 'playlist' && !lists.some(p =>
          p.id === parent.playlistId &&
          (parent.playlistCreatedAt === undefined || p.createdAt === parent.playlistCreatedAt)
        )) continue;
        if (parent.kind === 'tag' && !tags.some(t => t.id === parent.tagId)) continue;
        break;
      }
      return path.slice(0, i + 1);
    });
  }, []);

  const baseValue = useMemo<Omit<HolySicContextValue, keyof HolySicExtras>>(
    () => ({
      activeTab,
      setActiveTab,
      collectionTarget,
      collectionDepth,
      backCollection,
      openCollection,
      isPlayerOpen,
      setIsPlayerOpen,
      isAudioLabOpen,
      setIsAudioLabOpen,
      recapYear,
      isRecapOpen,
      setIsRecapOpen,
      actionTrack,
      setActionTrack,
      showToast,
      prefs: effPrefs,
      rawPrefs: prefs,
      perfSaver,
      syncPlaylists,saveAppearance,
      updatePrefs,
      changeVideoTiming,
      palette,
      darkPalette,
      artColors, playerRoomArtwork,
      ambient,
      quickPicks,
      vnTrending,
      globalTrending,
      featuredAlbums,
      isLoadingHome,
      refreshHomeFeeds,
      searchTracks,
      searchAiDjCatalog,
      searchHistory,
      addSearchHistory,
      clearSearchHistory,
      removeSearchHistory,
      currentTrack:currentDisplay,
      resolvedStream,
      isPlaying,
      isBuffering,
      durationSec,
      volume,
      queue,
      queueIndex,
      listeningOrder,
      shuffle,
      repeatMode,
      playTrack,
      togglePlay,
      playNext,
      playPrevious,
      seekTo,
      setVolume,
      toggleShuffle,
      cycleRepeat,
      addToQueue,stageQueueDraft,queueDraftStatus,applyQueueDraft,startQueueDraft,canUndoQueueDraft,undoQueueDraft,
      removeFromQueue,
      moveInQueue,
      clearUpcoming,
      applyHomeChange,queuePlaybackToken,jukeboxLiveState,skipJukeboxPair,playerControlState,listeningQueueStamp,captureSession,openSavedSession,
      onlyScheduledPlayback,journey,journeyEnd,applyJourney,stopJourney,dismissJourneyEnd,canJourneyTrack,canAdaptJourney,
      promoteQueueSelection,applyDjOrder,offlineQueueRecovery,restoreOfflineQueue,continueOfflineQueue,
      shareTrack,
      exportDownload,
      jumpToQueueIndex,
      startInstantMix,
      lyrics,
      isLoadingLyrics,
      reloadLyrics,
      lyricsOffsetSec,
      nudgeLyricsOffset,
      setLyricsOffset,
      sleepActive,
      sleepEndOfTrack,
      setSleepTimer,
      likedTracks,
      isLiked,
      toggleLike,
      playlists,
      createPlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      importPlaylistText,
      downloads,
      downloadingIds,
      downloadTrack, repairDownloadArtwork,
      removeDownload,
      history,
      audioLab,
      updateAudioLab,
      applyEqPreset,
      monochromeServers,
      addMonochromeServer,
      removeMonochromeServer,
      verifyAllServers,
      haptic: triggerHaptic,
      loadAlbumFull: fetchAlbumDetails,
      loadArtistFull: fetchArtistDetails,
    }),
    [
      activeTab,
      collectionTarget,
      collectionDepth,
      backCollection,
      openCollection,
      isPlayerOpen,
      isAudioLabOpen,
      recapYear,
      isRecapOpen,
      actionTrack,
      showToast,
      prefs,
      effPrefs,
      perfSaver,
      syncPlaylists,saveAppearance,
      updatePrefs,
      changeVideoTiming,
      palette,
      darkPalette,
      artColors, playerRoomArtwork,
      ambient,
      quickPicks,
      vnTrending,
      globalTrending,
      featuredAlbums,
      isLoadingHome,
      refreshHomeFeeds,
      searchTracks,
      searchAiDjCatalog,
      searchHistory,
      addSearchHistory,
      clearSearchHistory,
      removeSearchHistory,
      currentDisplay,
      resolvedStream,
      isPlaying,
      isBuffering,
      durationSec,
      volume,
      queue,
      queueIndex,
      listeningOrder,
      shuffle,
      repeatMode,
      playTrack,
      togglePlay,
      playNext,
      playPrevious,
      seekTo,
      setVolume,
      toggleShuffle,
      cycleRepeat,
      addToQueue,stageQueueDraft,queueDraftStatus,applyQueueDraft,startQueueDraft,canUndoQueueDraft,undoQueueDraft,
      removeFromQueue,
      moveInQueue,
      clearUpcoming,
      applyHomeChange,queuePlaybackToken,jukeboxLiveState,skipJukeboxPair,playerControlState,listeningQueueStamp,captureSession,openSavedSession,
      onlyScheduledPlayback,journey,journeyEnd,applyJourney,stopJourney,dismissJourneyEnd,canJourneyTrack,canAdaptJourney,
      promoteQueueSelection,applyDjOrder,offlineQueueRecovery,restoreOfflineQueue,continueOfflineQueue,
      shareTrack,
      exportDownload,
      jumpToQueueIndex,
      startInstantMix,
      lyrics,
      isLoadingLyrics,
      reloadLyrics,
      lyricsOffsetSec,
      nudgeLyricsOffset,
      setLyricsOffset,
      sleepActive,
      sleepEndOfTrack,
      setSleepTimer,
      likedTracks,
      isLiked,
      toggleLike,
      playlists,
      createPlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      importPlaylistText,
      downloads,
      downloadingIds,
      downloadTrack, repairDownloadArtwork,
      removeDownload,
      history,
      audioLab,
      updateAudioLab,
      applyEqPreset,
      monochromeServers,
      addMonochromeServer,
      removeMonochromeServer,
      verifyAllServers,
    ]
  );

  const value = useMemo<HolySicContextValue>(
    () => ({ ...baseValue, ...extras }),
    [baseValue, extras]
  );

  return <HolySicContext.Provider value={value}>
    <OfflineArtworkProvider onMissing={missingArtwork} lookup={resolveArtwork} paint={findCurrentPaint}>{children}</OfflineArtworkProvider>
  </HolySicContext.Provider>;
};

/**
 * Settings screens show (and change) the saved settings, not the ones the automatic performance
 * saver has turned down for the moment — inside this scope `prefs` is the saved settings.
 */
export const RawPrefsScope: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ctx = useContext(HolySicContext);
  const value = useMemo(
    () => (!ctx || ctx.prefs === ctx.rawPrefs ? ctx : { ...ctx, prefs: ctx.rawPrefs }),
    [ctx]
  );
  return <HolySicContext.Provider value={value}>{children}</HolySicContext.Provider>;
};

export function useHolySic(): HolySicContextValue {
  const ctx = useContext(HolySicContext);
  if (!ctx) throw new Error('useHolySic must be used inside HolySicProvider');
  return ctx;
}
