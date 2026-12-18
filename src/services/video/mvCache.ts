// Saved music videos: kept on the device so the picture plays offline (and starts at once).
//
//  • saved on request (the MV button's menu in the player) or together with a download
//    (the "Tải kèm MV" choice) — one at a time, in the order asked
//  • native: Documents/.holysic-mv/<copy>.mp4 (H.264, the quality chosen in Settings ›
//    Music video, never HLS) · web: Cache Storage, when the video host allows it (CORS)
//  • the player uses a saved copy when offline, or when it is at least the quality asked for
//  • Settings › Storage lists them (size, delete one by one)

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import {MvOptimizeNative,hasMvOptimize,type MvCandidate,type MvOutcome} from '../../../modules/holysic-mv-optimize';
import {acceptMvCandidate,compactable,readReviewPath,type ReviewSource} from './mvOptimizePolicy';
import { Track } from '../../types/music';
import { rebaseDocumentUri } from '../library/libraryTools';
import { MvTransfers, type MvWrite, type MvSaveResult } from './mvTransfers';
import { nativeVideo, webVideo } from './mvDownload';
export type { MvTransfer, MvSaveResult } from './mvTransfers';
import { findMusicVideo, resolveVideoStream, mvChoiceOf, peekMusicVideo, warmVideoCache, MvPicks } from './videoService';

export interface SavedMv {
  videoId: string;
  trackId: string;
  /** Additional users of this one physical download; never transfer ownership by title. */
  linkedTracks?: string[];
  title: string;
  artist: string;
  artworkUrl: string;
  /** Metadata of the actual explicit video choice, not the song title. */
  videoTitle?: string;
  videoChannel?: string;
  bytes: number;
  height: number;
  label: string;
  savedAt: number;
  /** native: file URI · web: Cache Storage key */
  file: string;
  review?: MvCandidate;
  compact?: boolean;
}


const KEY = '@holysic/mv_saved_v1';
export const MV_DIR = '.holysic-mv';
const WEB_CACHE = 'holysic-mv-v1';
const isWeb = Platform.OS === 'web';

let index: Record<string, SavedMv> = {};
let byOwner: Map<string,SavedMv[]> | undefined;
let loaded: Promise<void> | null = null;
let version = 0;
const subs = new Set<() => void>();
const emit = () => {
  byOwner = undefined;
  version++;
  subs.forEach((f) => f());
};
let writes=Promise.resolve();
let loadedWebIndex: string | null | undefined;
function checked(next:Record<string,SavedMv>){
  const raw=JSON.stringify(next);
  const run=writes.then(async()=>{
    // A tab opened before a deletion (or another successful save) must not
    // re-publish its stale index. No await between web compare and write.
    if (isWeb) {
      if (window.localStorage.getItem(KEY) !== loadedWebIndex) return false;
      window.localStorage.setItem(KEY, raw);
      if (window.localStorage.getItem(KEY) !== raw) return false;
      loadedWebIndex = raw;
      return true;
    }
    await AsyncStorage.setItem(KEY,raw);
    return await AsyncStorage.getItem(KEY)===raw;
  });
  writes=run.then(()=>{},()=>{});
  return run.catch(()=>false);
}
const persist=()=>checked(index);
const fresh=new Set<string>();
const tried=new Set<string>();
let job:{id:string;videoId:string;cancelled:boolean;discarded:boolean}|undefined;
let savedMode: 'off'|'ask'|'download'|'idle'='off';
let requested:{id:string;source:ReviewSource}|undefined;
const optimizeGate={safe:():boolean=>false};
let optimizingWake: ReturnType<typeof setTimeout>|undefined;
let result: {videoId:string;status:MvOutcome['status']| 'disk'} | undefined;
const snapshot=(m:SavedMv):ReviewSource=>({file:m.file,bytes:m.bytes,savedAt:m.savedAt});
const same=(m:SavedMv|undefined,x:ReviewSource)=>!!m&&m.file===x.file&&m.bytes===x.bytes&&m.savedAt===x.savedAt;
const ownedMv=(uri:string)=>{
  const root=new Directory(Paths.document,MV_DIR).uri.replace(/\/?$/,'/');
  return uri.startsWith(root)&&/^[A-Za-z0-9_-]+\.(mp4|mov)$/.test(uri.slice(root.length));
};
const volatileSafe=()=>!isWeb&&AppState.currentState==='active'&&!!optimizeGate.safe()&&!transfers.count();
function removeReview(file?:string){
  if(!file||!ownedMv(file)||!readReviewPath(file))return;
  try{
    const target=new File(file);
    if(target.exists)target.delete();
  }catch{/* verified cleanup only on app start */}
}

function offerMore(){
  clearTimeout(optimizingWake);
  if(!hasMvOptimize()||!volatileSafe()||job||savedMode==='off'||
     (!requested&&savedMode!=='idle'&&savedMode!=='download')||
     Object.values(index).some(m=>!!m.review))return;
  optimizingWake=setTimeout(()=>{
    if(!volatileSafe()||job||Object.values(index).some(m=>!!m.review))return;
    const picked=requested&&index[requested.id];
    if(requested&&picked&&same(picked,requested.source)){
      requested=undefined;void MvCache.makeReview(picked.videoId);return;
    }
    requested=undefined;
    const m=Object.values(index).sort((a,b)=>b.savedAt-a.savedAt).find(x=>
      compactable(x)&&!tried.has(x.file)&&(savedMode==='idle'||savedMode==='download'&&fresh.has(x.file)));
    if(m)void MvCache.makeReview(m.videoId);
  },savedMode==='idle'?11000:2200);
}


// Byte progress only wakes download displays, not every video player.
const transfers = new MvTransfers(() => {
  emit();
  if (!transfers.count()) offerMore();
});
const webUrls = new Map<string, string>();
const owners = (m: SavedMv) => [m.trackId, ...(Array.isArray(m.linkedTracks) ? m.linkedTracks : [])];
const emptyChoices:readonly SavedMv[]=[];
function ownedChoices(trackId:string):readonly SavedMv[] {
  if(!byOwner){
    byOwner=new Map();
    for(const row of Object.values(index)){
      if(!row||typeof row.file!=='string')continue;
      for(const id of new Set(owners(row))){
        const list=byOwner.get(id);
        if(list)list.push(row);
        else byOwner.set(id,[row]);
      }
    }
  }
  return byOwner.get(trackId)??emptyChoices;
}
const eligibleChoice=(m:SavedMv,trackId:string)=>
  owners(m).includes(trackId)||mvChoiceOf({id:trackId})?.id===m.videoId;


async function publish(row: SavedMv, write: MvWrite, previous?: SavedMv) {
  if (!write.valid() || index[row.videoId] !== previous) return false;
  write.saving();
  index[row.videoId] = row;
  const ok = await persist();
  if (index[row.videoId] !== row) return false;
  if (!ok || !write.valid()) {
    if (previous) index[row.videoId] = previous;
    else delete index[row.videoId];
    if (ok) await persist();
    emit();
    return false;
  }
  emit();
  return true;
}

// Discovery can be shared with playback. Stop waiting without cancelling
// someone else's request; its eventual response cannot start a file write.
function whileWanted<T>(work: Promise<T>, signal: AbortSignal): Promise<T | null> {
  return new Promise(resolve => {
    const stop = () => resolve(null);
    signal.addEventListener('abort', stop);
    work.then(resolve, stop).finally(() => signal.removeEventListener('abort', stop));
    if (signal.aborted) stop();
  });
}

async function saveOne(track: Track, quality: number, write: MvWrite, refresh: boolean): Promise<MvSaveResult> {
  const known = peekMusicVideo(track);
  if (!known) {
    // An old association is sufficient for local reuse, never permission to
    // request a remote stream (in particular, for local device recordings).
    const local = MvCache.byTrack(track.id);
    if (local && await exists(local))
      return write.valid() && index[local.videoId] === local ? 'exists' : 'cancelled';
    if (!write.valid()) return 'cancelled';
  }
  const videoId = known ?? await whileWanted(findMusicVideo(track), write.signal);
  if (!write.valid()) return 'cancelled';
  if (!videoId || !/^[a-zA-Z0-9_-]+$/.test(videoId) || Object.prototype.hasOwnProperty.call(Object.prototype, videoId)) return 'none';
  const previous = index[videoId];
  if (previous && await exists(previous)) {
    if (!write.valid() || index[videoId] !== previous) return 'cancelled';
    if (owners(previous).includes(track.id)) return 'exists';
    const linked = {...previous, linkedTracks: [...(previous.linkedTracks ?? []), track.id]};
    return await publish(linked, write, previous) ? 'exists' : 'failed';
  }
  if (!write.valid() || index[videoId] !== previous) return 'cancelled';
  const stream = await whileWanted(resolveVideoStream(videoId, quality, refresh), write.signal);
  if (!write.valid()) return 'cancelled';
  if (!stream) return 'failed';
  if (stream.isHls) return 'hls';
  if (!Number.isFinite(stream.height) || stream.height <= 0 || stream.height > quality) return 'quality';
  const explicit=mvChoiceOf(track);
  const choice=explicit?.id===videoId?explicit:undefined;
  const videoTitle=typeof choice?.title==='string'?choice.title.trim().slice(0,180):'';
  const videoChannel=typeof choice?.channel==='string'?choice.channel.trim().slice(0,128):'';
  const base = {
    videoId, trackId: track.id, title: track.title, artist: track.artist,
    ...(videoTitle?{videoTitle}:{}),
    ...(videoChannel?{videoChannel}:{}),
    artworkUrl: track.artworkUrl || '', height: stream.height,
    label: stream.label.replace(/ · YouTube.*$/, ''), savedAt: Date.now(),
    linkedTracks: previous ? owners(previous).filter(id => id !== track.id) : undefined,
  };
  write.progress(0, stream.bytes || 0);
  if (!write.valid()) return 'cancelled';
  // Distinct attempts cannot overwrite/delete a newer copy at the same URL.
  const name = 'mv-save-' + uuidForMv();
  let row: SavedMv;
  if (isWeb) {
    if (typeof window === 'undefined' || !('caches' in window)) return 'failed';
    const blob = await webVideo(stream, write);
    if (!write.valid()) return 'cancelled';
    if (!blob) return 'failed';
    const cache = await window.caches.open(WEB_CACHE);
    const file = '/__holysic_mv__/' + name;
    if (!write.valid()) return 'cancelled';
    await cache.put(file, new Response(blob, {
      headers: { 'Content-Type': blob.type || 'video/mp4', 'Content-Length': String(blob.size) },
    }));
    row = { ...base, bytes: blob.size, file };
  } else {
    const file = await nativeVideo(new Directory(Paths.document, MV_DIR), name, stream, write);
    if (!file) return write.valid() ? 'failed' : 'cancelled';
    row = { ...base, bytes: file.size, file: file.uri };
  }
  if (!await publish(row, write, previous)) {
    // A failed read-back is ambiguous. Only remove our own attempt and only
    // when the on-disk index confirms no published pointer still needs it.
    try {
      const stored = JSON.parse((await AsyncStorage.getItem(KEY)) || '{}');
      if (stored[videoId]?.file !== row.file) {
        if (isWeb) await (await window.caches.open(WEB_CACHE)).delete(row.file);
        else new File(row.file).delete();
      }
    } catch { /* prefer a recoverable orphan over deleting a referenced video */ }
    return write.valid() ? 'failed' : 'cancelled';
  }
  if (previous) webUrls.delete(videoId);
  fresh.add(row.file);
  return 'saved';
}

async function exists(s: SavedMv): Promise<boolean> {
  if (!isWeb) {
    try {
      const f = new File(s.file);
      return f.exists && f.size === s.bytes;
    } catch {
      return false;
    }
  }
  try {
    const cache = await window.caches.open(WEB_CACHE);
    const saved = await cache.match(s.file);
    const length = saved?.headers.get('Content-Length');
    return !!saved && (!length || Number(length) === s.bytes);
  } catch {
    return false;
  }
}

export const MvCache = {
  ready(): Promise<void> {
    if (!loaded)
      loaded = AsyncStorage.getItem(KEY)
        .then(async (s) => {
          const raw = s ? JSON.parse(s) : {};
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
          index = { ...raw, ...index };
          if (isWeb) {
            loadedWebIndex = s;
            // A site may lose its Cache Storage while localStorage survives.
            // Check the key set, not all the video bodies, during cold start.
            if (Object.keys(index).length) {
              const cache = await window.caches.open(WEB_CACHE);
              const keys = new Set((await cache.keys()).map(r => r.url));
              for (const [id, m] of Object.entries(index)) {
                try {
                  if (!keys.has(new URL(m.file, window.location.href).href)) delete index[id];
                } catch { delete index[id]; }
              }
            }
          }
          // native: forget entries whose file went away (deleted from Files, restored backup…)
          if (!isWeb)
            for (const [id, m] of Object.entries(index))
              try {
                // iOS moves the app's container on every IPA update: re-point the file
                const file = rebaseDocumentUri(m.file);
                if (file !== m.file) index[id] = { ...m, file };
                if (!new File(file).exists || new File(file).size !== m.bytes) delete index[id];
                else if(m.review){
                  let review:MvCandidate|undefined;
                  try{
                    const r={...m.review,file:rebaseDocumentUri(m.review.file)};
                    if(ownedMv(r.file)&&readReviewPath(r.file)&&acceptMvCandidate(snapshot({...m,file}),r)&&
                       new File(r.file).size===r.bytes)review=r;
                  }catch{/* A bad candidate cannot retire its still-valid original. */}
                  index[id]={...m,file,review};
                }
              } catch {
                delete index[id];
              }
          if (!isWeb && raw && Object.keys(raw).length) persist();
          // …and files no entry points at (a save cut short by the app closing)
          if (!isWeb && !transfers.count())
            try {
              const dir = new Directory(Paths.document, MV_DIR);
              if (dir.exists) {
                // by file name: the same file can show up as /var/… or /private/var/…
                const nameOf = (u: string) => decodeURIComponent(u.split('/').pop() || '');
                const keep = new Set(Object.values(index).flatMap((m) => [nameOf(m.file),...(m.review?[nameOf(m.review.file)]:[])]));
                for (const e of dir.list()) {
                  const name=nameOf(e.uri);
                  if(e instanceof File&&!keep.has(name)&&
                    (/^(?:[a-zA-Z0-9_-]{11}|mv-save-[A-F0-9-]{36})\.mp4$/.test(name)||readReviewPath(e.uri)))e.delete();
                }
              }
            } catch {
              // ignore
            }
        })
        .catch(() => {})
        .finally(()=>{emit();offerMore()});
    return loaded;
  },
  subscribe(f: () => void) {
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  },
  version: () => version,

  list: (): SavedMv[] => Object.values(index).sort((a, b) => b.savedAt - a.savedAt),
  byVideo: (videoId: string | null | undefined): SavedMv | undefined =>
    videoId ? index[videoId] : undefined,
  byTrack: (trackId: string): SavedMv | undefined => {
    // Changing a pick is reversible. Keep the old download in Storage, but
    // never display it as the replacement, play it or block saving the pick.
    const pick=mvChoiceOf({id:trackId});
    if(pick) return pick.id ? index[pick.id] : undefined;
    return ownedChoices(trackId)[0];
  },

  /** Keep the current-choice lookup separate from the list of physical
   * alternatives. Nothing in this inventory changes the manual pick. */
  savedChoices(trackId:string):readonly SavedMv[] {
    const owned=ownedChoices(trackId);
    const chosen=mvChoiceOf({id:trackId})?.id;
    const selected=chosen&&Object.prototype.hasOwnProperty.call(index,chosen)?index[chosen]:undefined;
    return selected&&!owned.includes(selected)?[...owned,selected]:owned;
  },

  /** File presence, not a promise about the decoder. A different browser tab
   * can remove the copy while this picker is showing it. */
  async canUseSavedChoice(m:SavedMv,trackId:string):Promise<boolean>{
    const valid=()=>{
      if(!Object.prototype.hasOwnProperty.call(index,m.videoId)||index[m.videoId]!==m||
         typeof m.file!=='string'||!eligibleChoice(m,trackId)||!Number.isSafeInteger(m.bytes)||m.bytes<=0)return false;
      if(!isWeb)return ownedMv(m.file);
      try{
        const raw=window.localStorage.getItem(KEY);
        if(raw===loadedWebIndex)return true;
        const parsed=JSON.parse(raw||'{}');
        if(!Object.prototype.hasOwnProperty.call(parsed,m.videoId))return false;
        const cached=parsed[m.videoId] as SavedMv;
        return !!cached&&same(cached,snapshot(m))&&eligibleChoice(cached,trackId);
      }catch{return false}
    };
    return valid()&&(await exists(m))&&valid();
  },

  /** The picker may prune a vanished row without reloading the playing MV. */
  watchChoices(change:()=>void){
    if(!isWeb)return ()=>{};
    const listener=(event:StorageEvent)=>{if(event.key===null||event.key===KEY)change()};
    window.addEventListener('storage',listener);
    return ()=>window.removeEventListener('storage',listener);
  },
  totalBytes: () => Object.values(index).reduce((n,m)=>n+(m.bytes||0)+(m.review?.bytes||0),0),
  count: () => Object.keys(index).length,

  isSaving: transfers.has,
  pending: transfers.count,
  transfer: transfers.get,
  transfers: transfers.list,
  subscribeTransfers: transfers.subscribe,
  clearTransfer: transfers.clear,
  cancelSave: transfers.cancel,

  /** The same ID joins the same promise. An explicit retry refreshes a stale stream URL. */
  save(track: Track, quality: number, guard?: () => boolean): Promise<MvSaveResult> {
    if (track.isLive || track.source === 'radio' || track.source === 'synth')
      return Promise.resolve('none');
    if (!(quality > 0) || !Number.isFinite(quality)) return Promise.resolve('quality');
    const last = transfers.get(track.id)?.phase;
    const retry = last === 'failed' || last === 'cancelled';
    const ready = Promise.all([MvCache.ready(), warmVideoCache()]).then(() => mvChoiceOf(track));
    return transfers.start(track, quality, () => !guard || guard(), async request => {
      const initial = await ready;
      const samePick = () => initial === mvChoiceOf(track);
      if (!samePick() || !request.valid()) return 'cancelled';
      if (initial?.id === null) return 'none';
      const dispose = MvPicks.subscribe(() => {
        if (!samePick()) transfers.cancel(track.id);
      });
      try {
        return await saveOne(track, quality, {
          ...request, valid: () => request.valid() && samePick(),
        }, retry);
      } finally { dispose(); }
    });
  },

  configureReview(mode:typeof savedMode,safe:()=>boolean){
    const changed=mode!==savedMode;
    if(isWeb)return;
    savedMode=mode;optimizeGate.safe=safe;
    if(mode==='off')requested=undefined;
    if(!volatileSafe()||changed||mode==='off')MvCache.cancelReview();
    offerMore();
  },
  cancelReview(){
    clearTimeout(optimizingWake);
    if(job){job.cancelled=true;MvOptimizeNative?.cancel(job.id);}
  },
  progress:()=>job?.videoId,
  waiting:()=>requested?.id,
  requestReview(videoId:string){
    const m=index[videoId];
    if(savedMode==='off'||!hasMvOptimize()||!m||!compactable(m)||job||
      Object.values(index).some(x=>!!x.review))return false;
    requested={id:videoId,source:snapshot(m)};
    result=undefined;
    emit();offerMore();
    return true;
  },
  cancelQueue(){
    // An explicit stop is a per-file veto for this session, unlike a thermal
    // or playback interruption. A later user request may still try it again.
    if(requested)tried.add(requested.source.file);
    if(job)job.discarded=true;
    requested=undefined;
    MvCache.cancelReview();
    emit();
  },
  result:()=>result,
  candidates:()=>MvCache.list().filter(compactable),
  async makeReview(videoId:string){
    await MvCache.ready();
    const m=index[videoId];
    if(!hasMvOptimize()||savedMode==='off'||!volatileSafe()||job||!m||!compactable(m)||
       Object.values(index).some(x=>!!x.review))return false;
    const owner={id:uuidForMv(),videoId,cancelled:false,discarded:false}, expect=snapshot(m);
    job=owner;result=undefined;tried.add(m.file);emit();
    try{
      const ready=await MvOptimizeNative!.prepare(owner.id,m.file,m.bytes);
      if(ready.status!=='ready'){
        result={videoId,status:ready.status};
        if(!owner.discarded&&(ready.status==='cancelled'||ready.status==='power'||ready.status==='busy'))tried.delete(m.file);
        return false;
      }
      const next=ready.candidate;
      if(!volatileSafe()||owner.cancelled||job!==owner||!same(index[videoId],expect)||
        !acceptMvCandidate(expect,next)){
        removeReview(next.file);result={videoId,status:'cancelled'};if(!owner.discarded)tried.delete(m.file);return false;
      }
      const draft={...index[videoId],review:next};
      index[videoId]=draft;
      if(!await persist()){
        if(index[videoId]===draft)index[videoId]=m;
        result={videoId,status:'disk'};
        return false; // possibly referenced after an unreadable receipt
      }
      if(index[videoId]!==draft)return false;
      result={videoId,status:'ready'};
      return true;
    }catch{result={videoId,status:'failed'};return false}
    finally{if(job===owner){job=undefined;emit();}}
  },
  async resolveReview(expected:SavedMv,replace:boolean){
    const m=index[expected.videoId];
    const review=m?.review;
    if(!review||!same(m,snapshot(expected))||m.review!==expected.review||job||transfers.count()||
      (replace&&!volatileSafe()))return false;
    if(!acceptMvCandidate(snapshot(m),review)||!ownedMv(review.file))return false;
    if(replace){
      if(!await MvOptimizeNative?.verify(m.file,review.originalProof,review.file,review.proof)||
        index[expected.videoId]!==m||!volatileSafe()||job)return false;
    }
    const next={...m,review:undefined,...(replace?{file:review.file,bytes:review.bytes,compact:true}:null)};
    index[expected.videoId]=next;
    if(!await persist()){
      if(index[expected.videoId]===next)index[expected.videoId]=m;
      return false;
    }
    if(index[expected.videoId]!==next)return false;
    if(replace){
      // Source remains intact until the selected replacement was checked
      // and the new index was read back. No directory-wide deletions here.
      if(volatileSafe()&&ownedMv(m.file))
        try{const f=new File(m.file);if(f.exists)f.delete()}catch{/* cleanup later */}
    }else removeReview(review.file);
    result=undefined;emit();offerMore();return true;
  },

  /** a URI the video player can open, or null if the copy is gone */
  async playableUri(m: SavedMv): Promise<string | null> {
    if (!isWeb) return (await exists(m)) ? m.file : null;
    const memo = webUrls.get(m.videoId);
    if (memo) return memo;
    try {
      const cache = await window.caches.open(WEB_CACHE);
      const res = await cache.match(m.file);
      if (!res) return null;
      const url = URL.createObjectURL(await res.blob());
      webUrls.set(m.videoId, url);
      return url;
    } catch {
      return null;
    }
  },

  async remove(videoIds: string[]): Promise<void> {
    for (const id of videoIds) {
      const m = index[id];
      if (!m) continue;
      delete index[id];
      if(requested?.id===id)requested=undefined;
      if(job?.videoId===id)MvCache.cancelReview();
      if(!await persist()){if(!index[id])index[id]=m;continue}
      if (!isWeb) {
        removeReview(m.review?.file);
        try {
          const f = new File(m.file);
          if (ownedMv(m.file)&&f.exists) f.delete();
        } catch {
          // in use / gone
        }
      } else {
        try {
          const cache = await window.caches.open(WEB_CACHE);
          await cache.delete(m.file);
        } catch {
          // ignore
        }
        const u = webUrls.get(id);
        if (u) URL.revokeObjectURL(u);
        webUrls.delete(id);
      }
    }
    persist();
    emit();
  },
  async removeForTracks(trackIds: string[]): Promise<void> {
    const removed = new Set(trackIds);
    for (const id of removed) transfers.cancel(id);
    const erase: string[] = [];
    for (const m of Object.values(index)) {
      const ids = owners(m);
      if(!ids.some(id=>removed.has(id)))continue;
      // An explicit choice can already use a file without pressing Save a
      // second time. Removing the original audio must preserve that choice.
      const keep = [...new Set([...ids,...(MvPicks.forVideo?.(m.videoId)??[])])].filter(id => !removed.has(id));
      if (!keep.length) erase.push(m.videoId);
      else if (index[m.videoId] === m) {
        const linked = {...m, trackId: keep[0], linkedTracks: keep.slice(1)};
        index[m.videoId] = linked;
        if (!await persist() && index[m.videoId] === linked) index[m.videoId] = m;
        emit();
      }
    }
    if (erase.length) await MvCache.remove(erase);
  },
};

// An opaque local file owner, not a secret or credential.
const uuidForMv=()=> 'XXXXXXXX-XXXX-4XXX-YXXX-XXXXXXXXXXXX'.replace(/[XY]/g,c=>{
  const n=Math.floor(Math.random()*16);return (c==='X'?n:(n&3)|8).toString(16).toUpperCase();
});

/** re-renders when saved videos or the save queue change */
export function useMvCache(): number {
  return useSyncExternalStore(MvCache.subscribe, MvCache.version, MvCache.version);
}

export function useMvTransfers() {
  return useSyncExternalStore(transfers.subscribe, transfers.list, transfers.list);
}

export function useMvTransfer(trackId: string) {
  const read = () => transfers.get(trackId);
  return useSyncExternalStore(transfers.subscribe, read, read);
}

/** Describe the choice without implying that an idle decoder is playing.
 * A known online video isn't necessarily available offline. */
export function idleVideoLabel(track:Track,vi:boolean) {
  const pick=mvChoiceOf(track);
  if(pick&&!pick.id)return vi?'Bạn đã tắt MV cho bài này':'You turned off this video';
  const id=peekMusicVideo(track);
  if(id?MvCache.byVideo(id):MvCache.byTrack(track.id))
    return vi?'Đã lưu MV · chạm máy quay để phát':'Video saved · tap the camera to play';
  if(id)return vi?'Đã chọn MV · chạm máy quay để phát':'Video selected · tap the camera to play';
  return vi?'Tự phát MV đang tắt':'Video autoplay is off';
}
