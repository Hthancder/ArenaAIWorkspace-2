import {flushListening, historyEpoch, HISTORY, listeningLock, recoverySlot, refreshHistory, type ListeningSnapshot} from './listeningAccess';
import { readMusicSettings } from '../../theme/musicColors';
import {packRow,unpackRow,snapshotLook,type Look} from '../playback/playerLook';
import {anchorTransfer,forgetReceipt,persistTransfer} from '../playback/webSessionReceipt';
import { projectQueue } from '../playback/projectQueue';
import {provesReviewedAppend} from '../playback/queueAppendReceipt';
import {playlistOwner} from './playlistOwner';
import {mergePlaylistIntent} from './playlistMutations';
// Persistent Storage & Offline File Download Manager for HolySic iOS
// Uses AsyncStorage + Expo FileSystem (iOS native Document directory) + Web Cache API

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFS from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { APP_ICON_SKINS } from '../../constants/appIcons';
import { BUILD_INFO } from '../../constants/buildInfo';
import {
  DEFAULT_PREFERENCES,
  HolySicPreferences,
  liveLyricsEffect,
  PREF_ENUMS,
} from '../../constants/preferences';
import { DEFAULT_EQ_BANDS } from '../../data/curatedCatalog';
import {
  AudioLabSettings,
  DownloadedTrackMeta,
  ListeningEvent,
  ModuleServerConfig,
  Playlist,
  Track,
} from '../../types/music';
import { rebaseDocumentUri } from '../library/libraryTools';
import { homeFromLegacy, normalizeHome } from '../home/homeLayout';
import { HISTORY_CAP } from '../../constants/limits';
import { normalizeTabOrder } from '../ui/appearance';
import { DEFAULT_MONOCHROME_SERVER } from '../providers/monochromeProvider';
import { DurableEvent, isPlainObject } from './durable';
import { BootReport, Migration, runBoot } from './migrations';
import { appDurable, storageNotices } from './store';
import {
  sanitizeDownloads,
  sanitizeHistory,
  sanitizeLiked,
  sanitizePlaylists,
  sanitizePrefs,
  sanitizeStrings,
} from './sanitize';
import {WEB_OFFLINE_AUDIO_CACHE, webOfflineAudioKey} from './webOfflineAudio';
import {newCopy} from '../download/downloadRecord';
import {sniffBytes,SNIFF_BYTES} from '../audio/formatSniff';
import {restoreDownloads, downloadingFile} from '../download/downloadFiles';

const KEYS = {
  PREFS: '@holysic/preferences_v1',
  LIKED: '@holysic/liked_tracks_v1',
  PLAYLISTS: '@holysic/playlists_v1',
  HISTORY,
  DOWNLOADS: '@holysic/downloads_v1',
  AUDIOLAB: '@holysic/audiolab_v1',
  MONOCHROME_SERVERS: '@holysic/monochrome_servers_v1',
  SEARCH_HISTORY: '@holysic/search_history_v1',
  SESSION: '@holysic/playback_session_v1',
};

/** Data schema this build writes. Bump it together with a new entry in MIGRATIONS. */
export const DATA_SCHEMA = 1;

/** the library lists: saves wait until they were loaded and merged (see openLibraryWrites) */
const LIBRARY_KEYS = [
  KEYS.LIKED,
  KEYS.PLAYLISTS,
  KEYS.HISTORY,
  KEYS.DOWNLOADS,
  KEYS.SEARCH_HISTORY,
];

const isArr = (v: unknown) => Array.isArray(v);
const isObj = (v: unknown) => isPlainObject(v);
/** what each key must look like to count as readable (finer repairs happen in sanitize.ts) */
const SHAPES: Record<string, (v: unknown) => boolean> = {
  [KEYS.PREFS]: isObj,
  [KEYS.LIKED]: isArr,
  [KEYS.PLAYLISTS]: isArr,
  [KEYS.HISTORY]: isArr,
  [KEYS.DOWNLOADS]: isObj,
  [KEYS.AUDIOLAB]: isObj,
  [KEYS.MONOCHROME_SERVERS]: isArr,
  [KEYS.SEARCH_HISTORY]: isArr,
  [KEYS.SESSION]: (v) => v === null || isObj(v),
};
/** worth a rolling backup (small, or hard to rebuild) */
const BACKED_UP = new Set([
  KEYS.PREFS,
  KEYS.LIKED,
  KEYS.PLAYLISTS,
  KEYS.HISTORY,
  KEYS.DOWNLOADS,
  KEYS.AUDIOLAB,
  KEYS.SEARCH_HISTORY,
]);

const durable = appDurable;
const notices = storageNotices;
durable.gate(LIBRARY_KEYS);

async function readJson<T>(key: string, fallback: T): Promise<T> {
  const r = await durable.read<T>(key, {
    fallback,
    validate: SHAPES[key],
    backup: BACKED_UP.has(key),
  });
  return r.value;
}

function writeJson<T>(key: string, value: T): Promise<void> {
  return durable.write(key, value);
}

function resumeWindow(rows:readonly Track[],cursor:number){
  return projectQueue(rows,cursor,t=>t.source!=='synth',300);
}
function packSession(s:PlaybackSession){
  const {queue,index,same}=resumeWindow(s.queue,s.index);
  const rows=queue.map(packRow);
  return {...s,queue:rows,index,positionSec:same?s.positionSec:0,
    savedSessionId:same&&queue.length===s.queue.length?s.savedSessionId:undefined,
    cursor:rows[index]?._playerRow?.key};
}

export interface PlaybackSession {
  rotationTicket?:string;
  savedSessionId?:string;
  phase?: 'prepared'|'committed'|'restored';
  look?:Look;
  cursor?:string;
  stopAfterQueue?: boolean;
  queue: Track[];
  index: number;
  positionSec: number;
  shuffle: boolean;
  repeat: 'OFF' | 'ALL' | 'ONE';
  savedAt: number;
}

export const DEFAULT_AUDIO_LAB: AudioLabSettings = {
  enabled: false,
  presetId: 'flat',
  bands: DEFAULT_EQ_BANDS,
  bassBoost: 0,
  reverbMix: 0,
  eightDEnabled: false,
  eightDSpeedSec: 8,
  playbackRate: 1.0,
  preservePitch: true,
  stereoWidth: 100,
};

/** settings with a fixed set of values, plus the app icon skins that exist in this build */
const prefEnums = () => ({
  ...PREF_ENUMS,
  appIcon: APP_ICON_SKINS.map((s) => s.id),
});

/** settings repaired on the last load (wrong type, retired option…), for the data report */
let lastPrefRepairs: string[] = [];
const libraryRepairs: string[] = [];

/** the moduleOrder / lyricsEffect / enabledModules upkeep, on already type-checked settings */
function upgradePrefs(saved: HolySicPreferences, raw?: unknown): HolySicPreferences {
  // modules added in an update join the saved order right after the module they follow in the
  // default order (Zing MP3 after JioSaavn, Invidious after YouTube Music), else before the
  // Apple previews
  const known = DEFAULT_PREFERENCES.moduleOrder;
  let order = (saved.moduleOrder || known).filter((m) => known.includes(m));
  order = order.filter((m, i) => order.indexOf(m) === i);
  for (const m of known) {
    if (order.includes(m)) continue;
    const prev = known[known.indexOf(m) - 1];
    const after = prev ? order.indexOf(prev) : -1;
    const at = after >= 0 ? after + 1 : order.indexOf('itunes');
    order = at >= 0 ? [...order.slice(0, at), m, ...order.slice(at)] : [...order, m];
  }
  return {
    ...saved,
    ...readMusicSettings(raw),
    moduleOrder: order,
    // a lyrics effect that was retired → its closest successor
    lyricsEffect: (liveLyricsEffect(saved.lyricsEffect) ||
      DEFAULT_PREFERENCES.lyricsEffect) as HolySicPreferences['lyricsEffect'],
    pipEffect: (liveLyricsEffect(saved.pipEffect) ||
      DEFAULT_PREFERENCES.pipEffect) as HolySicPreferences['pipEffect'],
    enabledModules: {
      ...DEFAULT_PREFERENCES.enabledModules,
      ...(saved.enabledModules || {}),
    },
    tabOrder: normalizeTabOrder(saved.tabOrder),
    chartRecent: Array.isArray(saved.chartRecent)
      ? saved.chartRecent.filter((c) => typeof c === 'string' && c.length <= 8).slice(0, 5)
      : [],
    // Home: settings from before the arrangeable Home carry their on/off list over (once)
    homeLayout:
      isPlainObject(raw) && !('homeLayout' in raw)
        ? homeFromLegacy(saved.hiddenHomeSections)
        : normalizeHome(saved.homeLayout),
  };
}

// ── migrations: one entry per DATA_SCHEMA step, never edited once shipped ──
const MIGRATIONS: Migration[] = [
  {
    to: 1,
    name: 'normalise-library',
    // data from every earlier build: drop broken entries, give duplicate ids their own id, type-
    // check the settings — and save the repaired copies so every reader sees clean data
    run: async () => {
      const fix = async (
        key: string,
        fb: unknown,
        clean: (raw: unknown) => { value: unknown; fixed: string[] }
      ) => {
        const r = await durable.read<unknown>(key, { fallback: null, validate: SHAPES[key],
          backupKey:key===HISTORY?recoverySlot(await historyEpoch()):undefined });
        if (r.source !== 'stored' && r.source !== 'backup') return;
        const c = clean(r.value ?? fb);
        if (c.fixed.length) {
          libraryRepairs.push(...c.fixed);
          await durable.writeNow(key, c.value);
        }
      };
      await fix(KEYS.LIKED, [], sanitizeLiked);
      if(Platform.OS!=='web'||(typeof navigator!=='undefined'&&typeof navigator.locks?.request==='function'))
        await playlistOwner.lock(()=>fix(KEYS.PLAYLISTS, [], (raw) => sanitizePlaylists(raw)));
      await fix(KEYS.HISTORY, [], sanitizeHistory);
      await fix(KEYS.DOWNLOADS, {}, sanitizeDownloads);
      await fix(KEYS.PREFS, {}, (raw) => {
        const r = sanitizePrefs(raw, DEFAULT_PREFERENCES, prefEnums());
        return { value: upgradePrefs(r.value, raw), fixed: r.fixed };
      });
    },
  },
];

let bootPromise: Promise<BootReport | null> | null = null;

/** Saves a URL to a file, reporting bytes as they arrive. The progress-capable (legacy) download
 *  task is used when the native module has it; if it can't even start, the plain download runs. A
 *  partly written file never stays behind under the final name: it is written aside and moved in. */
async function downloadWithProgress(
  url: string,
  target: File,
  headers: Record<string, string> | undefined,
  onProgress?: (received: number, total: number) => void
): Promise<File> {
  const part = new File(target.parentDirectory, `${target.name}.part`);
  try {
    if (part.exists) part.delete();
  } catch {
    // ignore
  }
  let started = false;
  try {
    if (typeof LegacyFS.createDownloadResumable !== 'function') throw new Error('no-legacy');
    const task = LegacyFS.createDownloadResumable(
      url,
      part.uri,
      headers ? { headers } : {},
      (d) => {
        started = true;
        onProgress?.(d.totalBytesWritten, d.totalBytesExpectedToWrite);
      }
    );
    const res = await task.downloadAsync();
    started = true;
    if (!res || (res.status && (res.status < 200 || res.status >= 300 || res.status===206)))
      throw new Error(`HTTP ${res?.status ?? '?'}`);
    const got = new File(part.uri);
    if (!got.exists || !got.size) throw new Error('empty download');
    if (target.exists) target.delete();
    got.move(target);
    return new File(target.uri);
  } catch (e) {
    try {
      if (part.exists) part.delete();
    } catch {
      // ignore
    }
    // a real network / server failure is not retried twice; only "couldn't start the task" is
    if (started) throw e;
    const file = await File.downloadFileAsync(url, target, {
      idempotent: true,
      ...(headers ? { headers } : {}),
    });
    onProgress?.(file.size || 1, file.size || 1);
    return file;
  }
}

export const StorageService = {
  /**
   * Once per launch, before anything is read: detect a fresh install / update / downgrade,
   * back up the important keys, run pending migrations and the after-update chores.
   * Never throws; a failure leaves the data as it is.
   */
  boot: (): Promise<BootReport | null> => {
    if (!bootPromise)
      bootPromise = listeningLock(async()=>{
        const slot=recoverySlot(await historyEpoch());
        return runBoot(durable, {
        schema: DATA_SCHEMA,
        build: `${BUILD_INFO.build}+${BUILD_INFO.commit}`,
        version: BUILD_INFO.version,
        migrations: MIGRATIONS,
        hasLegacyData: async () => {
          const ks = await AsyncStorage.getAllKeys();
          return ks.some((k) => k.startsWith('@holysic/') && !k.includes('::'));
        },
        critical: [...BACKED_UP].map((key) => ({ key, validate: SHAPES[key], backupKey:key===HISTORY?slot:undefined })),
        afterUpdate: [
          {
            // iOS gives the app a new container path on every update: re-point saved files once
            // and save it, so every reader (sharing, storage report…) gets the live path
            name: 'rebase-downloads',
            run: async () => {
              if (Platform.OS === 'web') return;
              const r = await durable.read<Record<string, DownloadedTrackMeta>>(KEYS.DOWNLOADS, {
                fallback: {},
                validate: SHAPES[KEYS.DOWNLOADS],
              });
              if (r.source !== 'stored') return;
              let changed = false;
              const next: Record<string, DownloadedTrackMeta> = {};
              for (const [k, m] of Object.entries(sanitizeDownloads(r.value).value)) {
                const uri = rebaseDocumentUri(m.localUri);
                const artworkLocalUri = m.artworkLocalUri ? rebaseDocumentUri(m.artworkLocalUri) : undefined;
                if (uri !== m.localUri || artworkLocalUri !== m.artworkLocalUri) changed = true;
                next[k] = uri === m.localUri && artworkLocalUri === m.artworkLocalUri
                  ? m
                  : { ...m, localUri: uri, ...(artworkLocalUri ? { artworkLocalUri } : {}) };
              }
              if (changed) await durable.writeNow(KEYS.DOWNLOADS, next);
            },
          },
        ],
      });
      }).catch(() => null);
    return bootPromise;
  },

  /** events worth telling the user about (data restored from a backup…); each returned once */
  takeNotices: (): DurableEvent[] => notices.splice(0, notices.length),

  /** what the last loads had to repair (Settings › data report) */
  repairs: () => ({ prefs: lastPrefRepairs, library: libraryRepairs }),

  /**
   * The library lists were loaded and merged with anything added meanwhile: let saves through.
   * Call BEFORE saving the merged lists.
   */
  openLibraryWrites: () => durable.open(LIBRARY_KEYS),

  /** wait for every queued save */
  flush: async () => {await playlistOwner.flush();await flushListening();await durable.flush();},

  loadPreferences: async (): Promise<HolySicPreferences> => {
    await StorageService.boot();
    const saved = await readJson<unknown>(KEYS.PREFS, {});
    const r = sanitizePrefs(saved, DEFAULT_PREFERENCES, prefEnums());
    lastPrefRepairs = r.fixed;
    return upgradePrefs(r.value, saved);
  },

  // A preview may be open during unrelated writes. Read the current, primary
  // version only; a failed read must never replace it with fallback settings.
  readSetupPrefs: async () => {
    const raw = await AsyncStorage.getItem(KEYS.PREFS);
    if (raw === null) return null;
    const data = JSON.parse(raw);
    if (!isPlainObject(data)) throw Error('Invalid preferences');
    return upgradePrefs(sanitizePrefs(data, DEFAULT_PREFERENCES, prefEnums()).value, data);
  },
  ownsPreferences: async (value: HolySicPreferences) =>
    (await AsyncStorage.getItem(KEYS.PREFS)) === JSON.stringify(value),

  savePreferencesChecked: (prefs: HolySicPreferences) => durable.writeChecked(KEYS.PREFS,prefs),
  savePreferences: (prefs: HolySicPreferences) => writeJson(KEYS.PREFS, prefs),

  /** Settings from a backup laid over the current ones, then checked and upgraded exactly like a
   *  load — a backup from an older build (old Home block ids, retired options, wrong types) must
   *  not reach the running app as-is. */
  preparePrefsImport: (
    current: HolySicPreferences,
    patch: Partial<HolySicPreferences>
  ): HolySicPreferences => {
    const raw = { ...current, ...(isPlainObject(patch) ? patch : {}) };
    const r = sanitizePrefs(raw, DEFAULT_PREFERENCES, prefEnums());
    return upgradePrefs(r.value, raw);
  },

  loadLikedTracks: async () => {
    await StorageService.boot();
    return sanitizeLiked(await readJson<unknown>(KEYS.LIKED, [])).value;
  },
  saveLikedTracks: (tracks: Track[]) => writeJson(KEYS.LIKED, tracks),

  loadPlaylists: async (strict=false) => {
    await StorageService.boot();
    // Boot repair/backup recovery can write, so it participates in the owner lock, too.
    if(Platform.OS==='web'&&(typeof navigator==='undefined'||!navigator.locks?.request)){
      const raw=await AsyncStorage.getItem(KEYS.PLAYLISTS);
      return sanitizePlaylists(raw?JSON.parse(raw):[]).value; // read-only compatibility
    }
    return playlistOwner.lock(async()=>{
      if(strict){
        const primary=await AsyncStorage.getItem(KEYS.PLAYLISTS);
        const value:unknown=primary===null?[]:JSON.parse(primary);
        if(!Array.isArray(value))throw Error('playlist_storage_unavailable');
        return sanitizePlaylists(value).value;
      }
      return sanitizePlaylists(await readJson<unknown>(KEYS.PLAYLISTS, [])).value;
    });
  },
  savePlaylistsChecked: (before:Playlist[],after:Playlist[]) =>
    playlistOwner.mutate(current=>mergePlaylistIntent(before,after,current)),
  savePlaylists: (before:Playlist[],after:Playlist[]) =>
    playlistOwner.mutate(current=>mergePlaylistIntent(before,after,current)),

  loadHistory: async ():Promise<ListeningSnapshot> => {
    await StorageService.boot();
    return listeningLock(async()=>{
      const epoch=await historyEpoch();
      const raw=await durable.read(HISTORY,{fallback:[],validate:isArr,backup:true,backupKey:recoverySlot(epoch)});
      return {epoch,events:sanitizeHistory(raw.value).value};
    }).catch(()=>({epoch:'!unavailable',events:[]}));
  },
  saveHistory: (events:ListeningEvent[],epoch:string) => listeningLock(async()=>{
    if(await historyEpoch()!==epoch){refreshHistory();return;}
    await writeJson(HISTORY,events.slice(0,HISTORY_CAP));
  }).catch(()=>undefined),

  loadAudioLab: async (): Promise<AudioLabSettings> => {
    await StorageService.boot();
    const saved = await readJson<Partial<AudioLabSettings>>(KEYS.AUDIOLAB, {});
    const r = sanitizePrefs(saved, DEFAULT_AUDIO_LAB);
    return {
      ...r.value,
      bands:
        Array.isArray(saved.bands) &&
        saved.bands.length === 10 &&
        saved.bands.every((b) => Number.isFinite(b))
          ? saved.bands
          : DEFAULT_EQ_BANDS,
    };
  },
  saveAudioLab: (lab: AudioLabSettings) => writeJson(KEYS.AUDIOLAB, lab),

  loadMonochromeServers: async (): Promise<ModuleServerConfig[]> => {
    await StorageService.boot();
    const raw = await readJson<unknown>(KEYS.MONOCHROME_SERVERS, []);
    const saved = (Array.isArray(raw) ? raw : []).filter(
      (s: any) => isPlainObject(s) && typeof s.url === 'string'
    ) as ModuleServerConfig[];
    if (!saved.some((s) => s.builtIn)) {
      return [DEFAULT_MONOCHROME_SERVER, ...saved];
    }
    return saved;
  },
  saveMonochromeServers: (servers: ModuleServerConfig[]) =>
    writeJson(KEYS.MONOCHROME_SERVERS, servers),

  loadSearchHistory: async () => {
    await StorageService.boot();
    return sanitizeStrings(await readJson<unknown>(KEYS.SEARCH_HISTORY, []), 15);
  },
  saveSearchHistory: (queries: string[]) => writeJson(KEYS.SEARCH_HISTORY, queries.slice(0, 15)),

  loadSession: async () => {
    const s = await readJson<PlaybackSession | null>(KEYS.SESSION, null);
    if (!s || !Array.isArray(s.queue)) return null;
    if(s.cursor!==undefined){
      const row=s.queue[s.index] as ReturnType<typeof packRow>|undefined;
      if(!Number.isInteger(s.index)||typeof s.cursor!=='string'||!s.cursor||
          row?._playerRow?.key!==s.cursor||s.queue.filter(t=>
            (t as ReturnType<typeof packRow>)?._playerRow?.key===s.cursor).length!==1)return null;
    }
    const {queue,index,same} = projectQueue(s.queue,s.index,(t) => isPlainObject(t) && typeof t.id === 'string');
    if (!queue.length) return null;
    return {
      ...s,
      savedSessionId:same&&queue.length===s.queue.length&&typeof s.savedSessionId==='string'&&
        /^[a-z0-9]+-[a-z0-9]{1,10}$/.test(s.savedSessionId)?s.savedSessionId:undefined,
      look:s.look?snapshotLook(s.look):undefined,
      queue:queue.map(unpackRow),
      index,
      positionSec: same && Number.isFinite(s.positionSec) ? s.positionSec : 0,
      shuffle: !!s.shuffle,
      repeat: (['OFF', 'ALL', 'ONE'] as const).includes(s.repeat) ? s.repeat : 'OFF',
    };
  },
  // The resume record is a window, not an unlimited copy of a live queue.
  // Check the actual projection before allowing a durable reviewed append.
  fitsResumeAppend:(queue:readonly Track[],index:number,add:readonly Track[])=>{
    const window=resumeWindow([...queue,...add],index).queue;
    return add.every((t,i)=>window[window.length-add.length+i]===t);
  },
  // A stale web tab may not have received a storage event. Compare actual
  // persisted occurrence keys (not just titles, lengths or the track ID).
  sameResumeOwner:(queue:readonly Track[],index:number)=>{
    if(Platform.OS!=='web')return true;
    try{
      const raw=window.localStorage.getItem(KEYS.SESSION);
      const disk=raw&&JSON.parse(raw);
      const view=resumeWindow(queue,index);
      if(!disk)return !view.queue.length;
      return disk.phase!=='prepared'&&Array.isArray(disk.queue)&&disk.queue.length===view.queue.length&&
        disk.cursor===disk.queue[view.index]?._playerRow?.key&&
        disk.index===view.index&&view.queue.every((track,i)=>{
          const row=disk.queue[i],packed=packRow(track),key=packed._playerRow?.key;
          // An app can preserve the occurrence while correcting an edition.
          // A passive pagehide checkpoint must not revert that correction.
          return !!key&&row?._playerRow?.key===key&&JSON.stringify(row)===JSON.stringify(packed);
        });
    }catch{return false}
  },
  // No recovery, backup write or quarantine while inspecting a receipt.
  checkReviewedAppend:async(id:string,count:number)=>{
    try{return provesReviewedAppend(await AsyncStorage.getItem(KEYS.SESSION),id,count)}
    catch{return false}
  },
  saveSession: (s: PlaybackSession) => writeJson(KEYS.SESSION,packSession(s)),
  forgetSession: async () => {
    const cleared=await durable.writeChecked(KEYS.SESSION,null);
    try{await forgetReceipt()}catch{return false}
    return cleared;
  },

  // Both phases use the same legacy key and projection. A newer coalesced
  // write is not proof of ownership, so check the bytes before publishing.
  checkpointSession: async (s:PlaybackSession) => {
    const snapshot=packSession(s);
    const bytes=JSON.stringify(snapshot);
    if(s.phase==='prepared')await anchorTransfer(bytes);
    if(!await durable.writeChecked(KEYS.SESSION,snapshot))return false;
    if(s.phase==='committed'){
      if(await AsyncStorage.getItem(KEYS.SESSION)!==bytes)return false;
      await persistTransfer(snapshot);
    }else if(s.phase==='restored')await forgetReceipt();
    return await AsyncStorage.getItem(KEYS.SESSION)===bytes;
  },

  loadDownloads: async () => {
    await StorageService.boot();
    const read=await durable.read<unknown>(KEYS.DOWNLOADS,{fallback:{},validate:isObj,backup:true});
    // A failed, temporarily unavailable or corrupt index is not proof that
    // every audio file is an orphan. Keep cleanup closed until a valid load.
    if(read.source==='unreadable'||read.source==='fallback')return {};
    return restoreDownloads(sanitizeDownloads(read.value).value);
  },

  /** Write a fresh, private copy. Publish the index only after durable bytes exist. */
  downloadTrackFile: async (
    track: Track,
    streamUrl: string,
    qualityLabel: string,
    headers?: Record<string, string>,
    onProgress?: (received: number, total: number) => void
  ): Promise<{row:DownloadedTrackMeta; release:()=>void}> => {
    const audioCopy=newCopy();
    if (Platform.OS !== 'web') {
      const offlineDir = new Directory(Paths.document, 'holysic-offline');
      if (!offlineDir.exists) offlineDir.create({ intermediates: true, idempotent: true });
      const ext = /flac/i.test(qualityLabel)?'flac':/mp3/i.test(qualityLabel)?'mp3':'m4a';
      const target = new File(offlineDir, audioCopy+'.'+ext);
      if(target.exists)throw Error('download collision');
      const release=downloadingFile(target.uri);
      try {
        const file=await downloadWithProgress(streamUrl,target,headers,onProgress);
        if(!file.exists||!file.size)throw Error('empty download');
        const reader=file.open();
        try{
          const hint=sniffBytes(reader.readBytes(Math.min(file.size,SNIFF_BYTES)));
          if(hint&&hint.kind!=='audio'&&hint.kind!=='video')throw Error('not audio');
        }finally{reader.close()}
        return {row:{track,audioCopy,localUri:file.uri,sizeBytes:file.size,
          downloadedAt:Date.now(),qualityLabel},release};
      }catch(error){
        release();
        try{if(target.exists)target.delete()}catch{/* retained until cache cleanup */}
        throw error;
      }
    }
    if(typeof window==='undefined'||!('caches' in window))
      throw new Error('Offline downloads are not supported by this browser');
    const res=await fetch(streamUrl,headers?{headers}:undefined);
    if(!res.ok||res.status===206||/^(?:text\/|image\/|application\/(?:json|xml|(?:x-)?(?:mpegurl|m3u8)|vnd\.apple\.mpegurl))/i.test(res.headers.get('content-type')||''))
      throw new Error('Not a complete audio response');
    const blob=await res.blob();
    if(!blob.size)throw new Error('The downloaded audio was empty');
    const hint=sniffBytes(new Uint8Array(await blob.slice(0,SNIFF_BYTES).arrayBuffer()));
    if(hint&&hint.kind!=='audio'&&hint.kind!=='video')throw Error('not audio');
    const cache=await window.caches.open(WEB_OFFLINE_AUDIO_CACHE);
    const uri=URL.createObjectURL(blob);
    try{
      await cache.put(webOfflineAudioKey(track.id,audioCopy),new Response(blob));
      return {row:{track,audioCopy,localUri:uri,sizeBytes:blob.size,
        downloadedAt:Date.now(),qualityLabel},release:()=>{}};
    }catch(e){URL.revokeObjectURL(uri);throw e}
  },
};
