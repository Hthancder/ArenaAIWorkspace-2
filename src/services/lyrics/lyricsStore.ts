// Lyrics the user owns: choices that stick and copies kept for offline listening.
//
//   override  the user picked other lyrics, wrote / pasted their own, or said "no lyrics"
//   saved     an offline copy (kept automatically for downloaded / on-device songs, or on request)
//
// Order when a song plays: override → the file's own .lrc / tags → saved → online.
// A title, artist and approximate length cannot identify a recording. Use exact IDs; only
// an explicit move or the user's Copy action can transfer lyrics between two IDs.

import AsyncStorage from '@react-native-async-storage/async-storage';
import {lyricEvidence} from '../ai-dj/songEvidence';
import { withSearchDeadline } from '../discovery/searchBroker';
import { lyricsLock } from './lyricsLock';
import { loadLyricsDraftSnapshot, saveLyricsDraft } from './lyricsDrafts';
import {editionKey} from '../playback/recordingIdentity';
import { devicePlaybackOnly } from '../audio/devicePlayback';
import { useSyncExternalStore } from 'react';
import { LyricsData, Track } from '../../types/music';
import { isLocalTrack, LocalLibrary } from '../local/localLibrary';
import { lyricsFromText } from './lyricsService';
import { fetchOnlineLyrics, LyricsSourceId, queryOf } from './lyricsSources';

const INDEX_KEY = '@holysic/lyrics_index_v1';
const DATA_KEY = (id: string) => `@holysic/lyrics_v1/${id}`;

export type StoredKind = 'override' | 'saved' | 'none';

export interface StoredLyricsInfo {
  kind: StoredKind;
  provider: LyricsData['provider'];
  /** the provider the lyrics came from when the user picked a candidate */
  from?: string;
  synced: boolean;
  lines: number;
  fp: string;
  savedAt: number;
  bodyId?: string;
}

let index: Record<string, StoredLyricsInfo> = {};
let loaded: Promise<void> | null = null;
let version = 0;
const subs = new Set<() => void>();
const memory = new Map<string, {revision:string;data:LyricsData}>();

const emit = () => {
  version++;
  subs.forEach((f) => f());
};

function ensure(): Promise<void> {
  if (!loaded) {
    loaded = AsyncStorage.getItem(INDEX_KEY)
      .then((raw) => {
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed && typeof parsed === 'object') index = parsed;
      })
      .catch(() => {})
      .then(() => emit());
  }
  return loaded;
}

async function readIndex():Promise<Record<string, StoredLyricsInfo>> {
  const raw = await AsyncStorage.getItem(INDEX_KEY);
  if (raw === null) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      Object.values(parsed).some((x:any)=>!x || !['none','saved','override'].includes(x.kind) || typeof x.fp !== 'string'))
    throw Error('lyrics_unreadable');
  return parsed;
}
const stamp = (row?:StoredLyricsInfo) => row ? JSON.stringify([row.kind,row.savedAt,row.bodyId??'']) : '';
export async function lyricsRevision(t: Track):Promise<string> {
  const rows = await readIndex();
  const id = keyFor(t,rows);
  return stamp(id ? rows[id] : undefined);
}
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '');

export const fingerprint = (t: Track) =>
  `${norm(t.title)}|${norm(t.artist || '')}|${Math.round((t.durationSec || 0) / 4)}`;

/** Bind transient reads/preview to edition and pinned copy, not title or id alone. */
export function lyricRecordingKey(t:Track|null|undefined):string {
  return t?JSON.stringify([editionKey(t),!!t.isLive,!!t.exactAppleRecording,t.savedAlbumAt]):'';
}

function keyFor(t: Track, indexRows = index): string | null {
  return Object.prototype.hasOwnProperty.call(indexRows, t.id) ? t.id : null;
}

/** re-renders when stored lyrics change */
export function useStoredLyrics(): number {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      ensure();
      return () => subs.delete(f);
    },
    () => version,
    () => version
  );
}

export function storedLyricsInfo(t: Track | null | undefined): StoredLyricsInfo | null {
  if (!t) return null;
  const k = keyFor(t);
  return k ? index[k] : null;
}

// A transfer must only use the exact recording selected in the picker.
// In particular, never resolve a missing source through the destination's fingerprint.
export function exactLyricsInfo(id: string) {
  return Object.prototype.hasOwnProperty.call(index,id) ? index[id] : undefined;
}

export function savedLocalLyricsIds() {
  return Object.keys(index).filter(id => id.startsWith('lf:') && index[id].kind !== 'none');
}

export async function readLyricsSource(source: Track, destinationId: string) {
  if (source.id === destinationId) throw Error('lyrics_same_track');
  const rows = await readIndex();
  const row = Object.prototype.hasOwnProperty.call(rows,source.id) ? rows[source.id] : undefined;
  if (row?.kind === 'none') return null;
  if (row?.kind !== 'override') {
    const own = await ownLyrics(source,true,true);
    if (own) return own;
  }
  if (!row) return null;
  const data = await readData(row.bodyId ?? source.id);
  if (!data || data.trackId !== source.id) throw Error('lyrics_unreadable');
  return data;
}

export const storedLyricsCount = () => {
  let saved = 0;
  let overrides = 0;
  for (const id in index) {
    if (index[id].kind === 'saved') saved++;
    else overrides++;
  }
  return { saved, overrides };
};

// Offline, read-only: no provider lookup, title search, editor draft or filesystem fallback.
// Exact ID is necessary. The fingerprint may veto stale metadata; it never selects a body.
export async function readDjLyricEvidence(t:Track){
  const rows=await readIndex(),id=keyFor(t,rows),row=id?rows[id]:undefined;
  if(!id||!row||row.kind!=='saved'||row.provider==='User'||row.provider==='Local'||t.localIdentity||
    t.source==='local'||t.source==='offline'||t.id.startsWith('lf:'))return lyricEvidence(t,row?.kind,row?.provider);
  if(row.fp!==fingerprint(t)||row.bodyId&&!row.bodyId.startsWith(id+'/rev-'))return {status:'unavailable' as const};
  const body=await readData(row.bodyId??id);
  if(!body||body.lines.length!==row.lines||body.synced!==row.synced||
    stamp((await readIndex())[id])!==stamp(row))return {status:'unavailable' as const};
  return lyricEvidence(t,row.kind,row.provider,body);
}

async function readData(id: string): Promise<LyricsData | null> {
  try {
    const raw = await AsyncStorage.getItem(DATA_KEY(id));
    if (!raw) return null;
    const d = JSON.parse(raw) as LyricsData;
    return Array.isArray(d?.lines) ? d : null;
  } catch {
    return null;
  }
}

// A new immutable body is staged first; the shared index is the single publication point.
// Old bodies still back the old index if quota/IO fails. Web Locks prevent stale whole-index writes.
const mutation = <T,>(f: (rows:Record<string,StoredLyricsInfo>)=>Promise<T>) =>
  lyricsLock(INDEX_KEY,async()=>{await ensure();return f(await readIndex());});
async function publish(rows:Record<string,StoredLyricsInfo>) {
  await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(rows));
  index = rows; memory.clear(); emit();
}
function checkRevision(row:StoredLyricsInfo|undefined,expected?:string) {
  if (expected !== undefined && expected !== stamp(row)) throw Error('lyrics_conflict');
}
async function writeInIndex(rows:Record<string,StoredLyricsInfo>, t: Track, kind: StoredKind,
  data: LyricsData | null, from?: string, expected?:string,
  guard?: { owner: () => boolean; committing?: () => void }) {
  const old = keyFor(t,rows), previous = old ? rows[old] : undefined;
  checkRevision(previous,expected);
  if (kind==='saved' && previous && previous.kind!=='saved') return false;
  const lines = data?.lines.length ?? 0;
  const bodyId = data && lines ? t.id + '/rev-' + Date.now().toString(36) + Math.random().toString(36).slice(2) : undefined;
  if(bodyId) await AsyncStorage.setItem(DATA_KEY(bodyId), JSON.stringify({...data,trackId:t.id,origin:undefined}));
  const priorExact = rows[t.id];
  rows[t.id] = {kind,provider:data?.provider??'None',from,synced:!!data?.synced,lines,fp:fingerprint(t),savedAt:Math.max(Date.now(),(previous?.savedAt??0)+1),bodyId};
  try {
    // A queued supplemental save can lose ownership while staging the new
    // body. Never publish it over a new edit or after cancellation.
    if (guard && (await loadLyricsDraftSnapshot(t.id) || !guard.owner())) {
      if (bodyId) await AsyncStorage.removeItem(DATA_KEY(bodyId)).catch(() => {});
      return false;
    }
    guard?.committing?.();
    await publish(rows);
  }
  catch(e){if(bodyId) await AsyncStorage.removeItem(DATA_KEY(bodyId)).catch(()=>{});throw e;}
  if(priorExact && priorExact.kind!=='none') await AsyncStorage.removeItem(DATA_KEY(priorExact.bodyId??t.id)).catch(()=>{});
  return stamp(rows[t.id]);
}

async function write(t: Track, kind: StoredKind, data: LyricsData | null, from?: string, expected?:string) {
  return mutation(rows => writeInIndex(rows, t, kind, data, from, expected));
}

/** Called only for a confirmed download → local file adoption, not from search or
 * scanning. Keep source bytes available if the listener re-downloads or a write fails. */
export async function copyLyricsToLocal(source: Track, destination: Track): Promise<void> {
  if (source.id === destination.id) return;
  if (!isLocalTrack(destination) || isLocalTrack(source)) throw Error('lyrics_invalid_move');
  return mutation(async rows => {
    const row = Object.prototype.hasOwnProperty.call(rows, source.id) ? rows[source.id] : undefined;
    const draft = await loadLyricsDraftSnapshot(source.id);
    if (!row && !draft) return;
    if (keyFor(destination, rows) || await loadLyricsDraftSnapshot(destination.id))
      throw Error('lyrics_conflict');
    let revision = '';
    if (row) {
      const body = row.kind === 'none' ? null : await readData(row.bodyId ?? source.id);
      if (row.kind !== 'none' && (!body?.lines.length || body.trackId !== source.id))
        throw Error('lyrics_unreadable');
      const receipt = await writeInIndex(rows, destination, row.kind, body, row.from, '');
      if (typeof receipt !== 'string') throw Error('lyrics_conflict');
      revision = receipt;
    }
    // Stale drafts must still show the editor's conflict notice after a move.
    if (draft) {
      const currentBase = draft.base === undefined || draft.base === stamp(row);
      await saveLyricsDraft(destination.id, draft.text, null, currentBase ? revision : 'source_changed', null);
    }
  });
}

/** Follow the move itself, never a title or a duration. An existing target offset wins. */
export function remapLyricOffsets(offsets: Record<string, number>, map: Record<string, Track>) {
  const next = { ...offsets };
  for (const [oldId, target] of Object.entries(map)) {
    if (oldId === target.id || !Number.isFinite(offsets[oldId]) || !isLocalTrack(target)) continue;
    if (!Object.prototype.hasOwnProperty.call(next, target.id)) next[target.id] = offsets[oldId];
    delete next[oldId];
  }
  return next;
}
export function setLyricsOverride(t:Track,data:LyricsData,from?:string,expected?:string) {
  return write(t,'override',data,from,expected);
}
export function markNoLyrics(t:Track, expected?:string) {return write(t,'none',null,undefined,expected);}
export async function clearStoredLyrics(t:Track, expected?:string) {
  return mutation(async rows=>{
    const id=keyFor(t,rows);checkRevision(id?rows[id]:undefined,expected);
    if(!id)return;
    if(id!==t.id)throw Error('lyrics_shared_copy');
    const old=rows[id];delete rows[id];await publish(rows);
    if(old.kind!=='none')await AsyncStorage.removeItem(DATA_KEY(old.bodyId??id));
  });
}
export type SavedLyricsReview = { count:number; revision:string };
const savedOnly = (rows:Record<string,StoredLyricsInfo>) => Object.entries(rows)
  .filter(([,row])=>row.kind==='saved');
function savedReview(entries:[string,StoredLyricsInfo][]):SavedLyricsReview {
  return { count:entries.length, revision:JSON.stringify(entries.map(([id,row])=>[id,stamp(row)]).sort()) };
}
export async function reviewSavedLyrics():Promise<SavedLyricsReview> {
  return savedReview(savedOnly(await readIndex()));
}
export async function clearReviewedLyrics(review:SavedLyricsReview, canClear:()=>boolean) {
  return mutation(async rows=>{
    const drop=savedOnly(rows), current=savedReview(drop);
    if(current.revision!==review.revision)return {status:'changed' as const, review:current};
    if(!canClear())return {status:'busy' as const};
    if(!drop.length)return {status:'cleared' as const, ids:[], cleanupPending:false};
    drop.forEach(([id])=>{delete rows[id];});
    // Publishing the index is the decision. A failed body cleanup cannot
    // bring those entries back or justify invalidating unrelated downloads.
    await publish(rows);
    let cleanupPending=false;
    try{await AsyncStorage.multiRemove(drop.map(([id,x])=>DATA_KEY(x.bodyId??id)));}
    catch{cleanupPending=true;}
    return {status:'cleared' as const, ids:drop.map(([id])=>id), cleanupPending};
  });
}
export async function saveLyricsOffline(t:Track,data:LyricsData,expected?:string) {
  if(!data.lines.length||data.provider==='Built-in'||data.provider==='Local')return false;
  return mutation(rows=>writeInIndex(rows,t,'saved',data,undefined,expected,{owner:()=>true}));
}
const NONE = (id: string, origin?: LyricsData['origin']): LyricsData => ({
  trackId: id,
  provider: 'None',
  synced: false,
  wordSynced: false,
  lines: [],
  origin,
});

/** the song's own lyrics: built-in catalogue, or the .lrc / tags of an on-device file */
export async function ownLyrics(t: Track, requireComplete=false, exactPath=false): Promise<LyricsData | null> {
  if (isLocalTrack(t)) {
    const own = await LocalLibrary.lyricsFor(t,requireComplete,exactPath).catch(error=>{if(requireComplete)throw error;return null;});
    const d = own ? lyricsFromText(own.text, t.durationSec) : null;
    if (d && own) return { ...d, trackId: t.id, editText:own.text };
  }
  return null;
}

// Strict local cue source for Jukebox. Don't trust a title-matched online
// lyric or a mutable editor draft for decisions about an audible recording.
export async function readLocalPairLyrics(t:Track):Promise<LyricsData|null> {
  const rows=await readIndex(),id=keyFor(t,rows),row=id?rows[id]:undefined;
  if(row?.kind==='none')return null;
  if(row?.kind==='override'&&id){
    const body=await readData(row.bodyId??id);
    if(!body || body.trackId!==id || row.fp!==fingerprint(t) ||
       stamp((await readIndex())[id])!==stamp(row))return null;
    return body;
  }
  return ownLyrics(t,true,true);
}

/** Editor always opens device-only. Revision and displayed authored bytes come from the same snapshot. */
export async function editorLyricsSnapshot(t:Track,playing?:LyricsData|null) {
  await ensure();
  const rows = await readIndex(), id=keyFor(t,rows), row=id?rows[id]:undefined;
  const revision=stamp(row);
  if(row?.kind==='none')return {revision,data:NONE(t.id,'override')};
  if(row && id) {
    const stored=await readData(row.bodyId??id);
    if(!stored)throw Error('lyrics_unreadable');
    if(row.kind==='override')return {revision,data:{...stored,trackId:t.id,origin:'override' as const}};
    const own=await ownLyrics(t,true);
    return {revision,data:own??{...stored,trackId:t.id,origin:'saved' as const}};
  }
  return {revision,data:(await ownLyrics(t,true))??(playing?.trackId===t.id?playing:null)??NONE(t.id)};
}
export interface LoadOptions {
  /** skip the in-memory cache and ask the sources again (still honours overrides) */
  refresh?: boolean;
  /** keep what the sources return as an offline copy */
  keepOffline?: boolean;
  sources?: Partial<Record<LyricsSourceId, boolean>>;
  /** no network: answer from the device only, without waiting on the sources to time out */
  offline?: boolean;
}

/** Evidence for a supplement request. An in-memory playback result (including a
 * cached miss) is never a receipt. Only the exact on-device copy counts. */
export type OfflineLyricsState = 'timed' | 'plain' | 'edited' | 'excluded' | 'missing' | 'unreadable';

function canLookUp(t: Track) {
  return !devicePlaybackOnly(t, true) && !t.localIdentity && !t.isLive &&
    t.source !== 'radio' && t.source !== 'synth';
}

function usableLines(data: LyricsData) {
  return typeof data.synced === 'boolean' && data.lines.length > 0 && data.lines.every(line =>
    typeof line?.text === 'string' && Number.isFinite(line.startSec) &&
    (line.endSec === undefined || Number.isFinite(line.endSec)) &&
    (line.words === undefined || (Array.isArray(line.words) && line.words.every(w =>
      typeof w?.text === 'string' && Number.isFinite(w.startSec) && Number.isFinite(w.endSec))))) &&
    data.lines.some(line => !!line.text.trim());
}

// Inventory opens in small groups. Share one index parse within the same
// synchronous group only; never cache an index across an awaited disk write.
let inventory: ReturnType<typeof readIndex> | undefined;
function inventoryRows() {
  if (!inventory) {
    inventory = readIndex();
    void Promise.resolve().then(() => { inventory = undefined; });
  }
  return inventory;
}

export async function readOfflineLyrics(t: Track): Promise<OfflineLyricsState> {
  try {
    if (!t.id || Object.prototype.hasOwnProperty.call(Object.prototype, t.id)) return 'unreadable';
    const rows = await inventoryRows();
    const row = keyFor(t, rows) ? rows[t.id] : undefined;
    if (row?.kind === 'none') return 'excluded';
    if (row?.kind !== 'override' && isLocalTrack(t)) {
      const local = await ownLyrics(t, true, true);
      if (local?.lines.length) return local.synced ? 'timed' : 'plain';
    }
    if (!row) {
      if (!canLookUp(t) || await loadLyricsDraftSnapshot(t.id)) return 'excluded';
      return 'missing';
    }
    if (row.bodyId !== undefined && !row.bodyId.startsWith(t.id + '/rev-')) return 'unreadable';
    const body = await readData(row.bodyId ?? t.id);
    if (!body || body.trackId !== t.id || !usableLines(body) ||
        body.lines.length !== row.lines || body.synced !== row.synced ||
        stamp((await inventoryRows())[t.id]) !== stamp(row)) return 'unreadable';
    if (row.kind === 'override') return 'edited';
    return body.synced ? 'timed' : 'plain';
  } catch {
    return 'unreadable';
  }
}

// The ordinary player cleans "(Live)" etc. for broad discovery. A persistent
// download of a named edition instead needs a labelled result from the source.
// Unlabelled probes and near-matches are left for the manual picker.
const edition = /\b(live|studio|cover|remix|mix|karaoke|demo|acoustic|unplugged|version|instrumental|sped up|slowed|remaster(?:ed)?|clean|explicit|edit|extended|piano|lo[ -]?fi|nightcore|mashup)\b/i;

function recordingLyrics(t:Track,sources:LoadOptions['sources'],active:()=>boolean,signal?:AbortSignal) {
  const q = queryOf(t);
  const namedEdition = edition.test(q.title) || edition.test(q.album || '');
  // Bound even a native provider or response body which ignores cancellation.
  // A late resolver can neither publish nor proceed to a new fallback.
  return withSearchDeadline(s => fetchOnlineLyrics(q, sources, {
    owner: active, signal: s, namedEdition,
    matches: c => !!c.title && norm(c.title) === norm(q.title) &&
      !!c.artist && [q.artist, t.artist].some(a => norm(a) === norm(c.artist)) &&
      (q.album && c.album ? norm(q.album) === norm(c.album) : !edition.test(q.album || c.album || '')) &&
      !!c.durationSec && !t.durationEstimated && Math.abs(t.durationSec - c.durationSec) <= 3,
  }), signal, 45_000).catch(() => undefined);
}

/** Only add missing lyrics; never refresh, copy by title or alter listener edits,
 * drafts and timing corrections. Owner tracks download identity, not playback. */
export async function fillOfflineLyrics(
  t: Track, sources: LoadOptions['sources'], owner: () => boolean,
  committing?: () => void, signal?: AbortSignal
): Promise<OfflineLyricsState | 'failed'> {
  const active = () => !signal?.aborted && owner();
  const first = await readOfflineLyrics(t);
  if (first !== 'missing' || !active()) return first;
  const data=await recordingLyrics(t,sources,active,signal);
  if (!data || !usableLines(data) || !active()) {
    const state = await readOfflineLyrics(t);
    return data === undefined && state === 'missing' && active() ? 'failed' : state;
  }
  try {
    const receipt = await mutation(async rows => {
      if (keyFor(t, rows) || !active()) return false;
      return writeInIndex(rows, t, 'saved', data, undefined, '', {owner: active, committing});
    });
    const state = await readOfflineLyrics(t);
    return receipt && state === 'missing' ? 'unreadable' : state;
  } catch {
    return 'unreadable';
  }
}

/** Ordinary playback is not permission to disclose imported file tags. Explicit remote lyrics
 * search in the editor remains a separate action; embedded/override/saved copies still work. */
export function loadPlaybackLyrics(track:Track,online:boolean,options:Omit<LoadOptions,'offline'>={}):Promise<LyricsData>{
  return loadLyrics(track,{...options,offline:devicePlaybackOnly(track,online)});
}

/** A persisted choice, never a process cache, is the authority for each playback/refresh. */
export async function loadLyrics(t: Track, opts: LoadOptions = {}): Promise<LyricsData> {
  const choice = async () => {
    const rows=await readIndex(), id=keyFor(t,rows), row=id?rows[id]:undefined;
    return {id,row,revision:stamp(row)};
  };
  type Choice=Awaited<ReturnType<typeof choice>>;
  const stored=async (c:Choice):Promise<LyricsData>=>{
    const origin = c.row?.kind==='saved' ? 'saved' : 'override';
    if (!c.row || c.row.kind==='none' || !c.id) return NONE(t.id,origin);
    const body=await readData(c.row.bodyId??c.id);
    // Published user choices never authorize a network fallback on missing/unreadable bytes.
    return body ? {...body,trackId:t.id,origin} : NONE(t.id,origin);
  };
  try {
    const first=await choice();
    const cacheKey=lyricRecordingKey(t);
    const cached=memory.get(cacheKey);
    if(cached && cached.revision!==first.revision)memory.delete(cacheKey);
    if(first.row && first.row.kind!=='saved')return await stored(first);
    const own=await ownLyrics(t);
    if(own)return own;
    if(first.row && !opts.refresh)return await stored(first);
    // A prior broad playback search can have found the studio version.
    // It is not evidence for saving a named Live/Remix edition to disk.
    const namedSave=opts.keepOffline && (edition.test(t.title)||edition.test(t.album||''));
    if(!opts.refresh && !namedSave && cached?.revision===first.revision){
      if(opts.keepOffline && cached.data.lines.length && !first.row){
        const receipt=await saveLyricsOffline(t,cached.data,first.revision).catch(()=>false);
        if(receipt)return {...cached.data,origin:'saved'};
        const latest=await choice();
        if(latest.revision!==first.revision)return await stored(latest);
      }
      return cached.data;
    }
    if(opts.offline || devicePlaybackOnly(t,true))return first.row?await stored(first):NONE(t.id);
    // Reading tags may take time. Revalidate before discovery and don't accept a response
    // obtained while a different tab was setting an override or explicitly choosing no lyrics.
    const before=await choice();
    if(before.revision!==first.revision)return await stored(before);
    const online=namedSave?await recordingLyrics(t,opts.sources,()=>true):
      await fetchOnlineLyrics(queryOf(t),opts.sources).catch(()=>null);
    const after=await choice();
    if(after.revision!==before.revision)return await stored(after);
    if(!online?.lines.length)return after.row?await stored(after):NONE(t.id);
    const data={...online,trackId:t.id};
    memory.set(cacheKey,{revision:after.revision,data});
    if(opts.keepOffline) {
      const receipt=await saveLyricsOffline(t,data,after.revision).catch(()=>false);
      if(receipt)return {...data,origin:'saved'};
      const latest=await choice();
      if(latest.revision!==after.revision)return await stored(latest);
    }
    return data;
  }catch{return NONE(t.id);}
}

export { lyricsToLrc } from './lyricWords';
