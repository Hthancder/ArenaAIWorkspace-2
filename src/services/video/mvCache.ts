// Saved music videos: kept on the device so the picture plays offline (and starts at once).
//
//  • saved on request (the MV button's menu in the player) or together with a download
//    (the "Tải kèm MV" choice) — one at a time, in the order asked
//  • native: Documents/.holysic-mv/<videoId>.mp4 (H.264, the quality chosen in Settings ›
//    Music video, never HLS) · web: Cache Storage, when the video host allows it (CORS)
//  • the player uses a saved copy when offline, or when it is at least the quality asked for
//  • Settings › Storage lists them (size, delete one by one)

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import {MvOptimizeNative,hasMvOptimize,type MvCandidate,type MvOutcome} from '../../../modules/holysic-mv-optimize';
import {acceptMvCandidate,compactable,readReviewPath,validSavedVideoHeader,type ReviewSource} from './mvOptimizePolicy';
import { Track } from '../../types/music';
import { rebaseDocumentUri } from '../library/libraryTools';
import { findMusicVideo, resolveVideoStream, mvChoiceOf, peekMusicVideo, warmVideoCache } from './videoService';

export interface SavedMv {
  videoId: string;
  trackId: string;
  title: string;
  artist: string;
  artworkUrl: string;
  bytes: number;
  height: number;
  label: string;
  savedAt: number;
  /** native: file URI · web: Cache Storage key */
  file: string;
  review?: MvCandidate;
  compact?: boolean;
}

export type MvSaveResult = 'saved' | 'exists' | 'none' | 'failed' | 'hls' | 'quality';

const KEY = '@holysic/mv_saved_v1';
export const MV_DIR = '.holysic-mv';
const WEB_CACHE = 'holysic-mv-v1';
const isWeb = Platform.OS === 'web';

let index: Record<string, SavedMv> = {};
let loaded: Promise<void> | null = null;
let version = 0;
const subs = new Set<() => void>();
const emit = () => {
  version++;
  subs.forEach((f) => f());
};
let writes=Promise.resolve();
function checked(next:Record<string,SavedMv>){
  const raw=JSON.stringify(next);
  const run=writes.then(async()=>{await AsyncStorage.setItem(KEY,raw);return await AsyncStorage.getItem(KEY)===raw});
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
const volatileSafe=()=>!isWeb&&AppState.currentState==='active'&&!!optimizeGate.safe()&&!running;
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


// one save at a time: videos are big, and the music keeps streaming meanwhile
type Job = { track: Track; quality: number; resolve: (r: MvSaveResult) => void };
const queue: Job[] = [];
let active: string | null = null;
let running = false;

// web: object URLs made for saved videos this session (revoked when deleted)
const webUrls = new Map<string, string>();

function safeName(id: string) {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

async function saveOne(track: Track, quality: number): Promise<MvSaveResult> {
  const videoId = await findMusicVideo(track).catch(() => null);
  if (!videoId) return 'none';
  if (index[videoId] && (await exists(index[videoId]))) {
    // same video, another song (or the same one): link it instead of a second copy
    if (index[videoId].trackId !== track.id) {
      index[videoId] = { ...index[videoId], trackId: track.id };
      persist();
      emit();
    }
    return 'exists';
  }
  const stream = await resolveVideoStream(videoId, quality).catch(() => null);
  if (!stream) return 'failed';
  if (stream.isHls) return 'hls';
  if (!Number.isFinite(stream.height)||stream.height<=0||stream.height>quality)return 'quality';
  const base: Omit<SavedMv, 'bytes' | 'file'> = {
    videoId,
    trackId: track.id,
    title: track.title,
    artist: track.artist,
    artworkUrl: track.artworkUrl || '',
    height: stream.height,
    label: stream.label.replace(/ · YouTube.*$/, ''),
    savedAt: Date.now(),
  };
  try {
    if (!isWeb) {
      const dir = new Directory(Paths.document, MV_DIR);
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const dest = new File(dir, `${safeName(videoId)}.mp4`);
      let f: File | null = await File.downloadFileAsync(stream.url, dest, {
        idempotent: true,
        ...(stream.headers ? { headers: stream.headers } : {}),
      }).catch(() => null);
      // YouTube serves big adaptive files in ranges: a one-shot request can be refused or cut
      // short — then fetch it in 8 MB pieces and join them
      const want = stream.bytes || 0;
      const short = !f || (f.size || 0) < 50_000 || (want > 0 && (f.size || 0) < want * 0.98);
      if (short && want > 0 && /googlevideo\.com/.test(stream.url))
        f = await rangedDownload(stream.url, stream.headers, want, dest).catch(() => null);
      if (!f) return 'failed';
      const bytes = f.size || 0;
      // a tiny file is an error page, not a video
      if (bytes < 50_000) {
        try {
          f.delete();
        } catch {
          // ignore
        }
        return 'failed';
      }
      const reader=f.open();
      try{
        if(!validSavedVideoHeader(reader.readBytes(12),false)){
          reader.close();if(f.exists)f.delete();return 'failed';
        }
      } finally { try{reader.close()}catch{} }
      index[videoId] = { ...base, bytes, file: f.uri };
    } else {
      if (typeof window === 'undefined' || !('caches' in window)) return 'failed';
      const res = await fetch(stream.url);
      if (!res.ok||res.status===206) return 'failed';
      const blob = await res.blob();
      if (blob.size < 50_000||!validSavedVideoHeader(new Uint8Array(await blob.slice(0,12).arrayBuffer()),true)) return 'failed';
      const cache = await window.caches.open(WEB_CACHE);
      const key = `/__holysic_mv__/${safeName(videoId)}`;
      await cache.put(
        key,
        new Response(blob, { headers: { 'Content-Type': blob.type || 'video/mp4' } })
      );
      index[videoId] = { ...base, bytes: blob.size, file: key };
    }
  } catch {
    return 'failed';
  }
  const row=index[videoId];
  if(!await persist()){
    if(index[videoId]===row)delete index[videoId];
    // An uncertain disk write must not create a false receipt or discard a
    // possibly referenced file. Orphan review happens on the next load.
    emit();
    return 'failed';
  }
  fresh.add(row.file);
  emit();
  return 'saved';
}

/** download `url` in byte ranges (YouTube's `range=` parameter) and append them into `dest` */
async function rangedDownload(
  url: string,
  headers: Record<string, string> | undefined,
  total: number,
  dest: File
): Promise<File | null> {
  const CHUNK = 8 * 1024 * 1024;
  const part = new File(Paths.cache, `mv-part-${Date.now().toString(36)}`);
  try {
    if (dest.exists) dest.delete();
    dest.create();
    const out = dest.open();
    try {
      for (let at = 0; at < total; at += CHUNK) {
        const end = Math.min(total, at + CHUNK) - 1;
        const sep = url.includes('?') ? '&' : '?';
        const got = await File.downloadFileAsync(`${url}${sep}range=${at}-${end}`, part, {
          idempotent: true,
          ...(headers ? { headers } : {}),
        });
        const bytes = await got.bytes();
        if (bytes.length !== end - at + 1) throw new Error('short range');
        out.writeBytes(bytes);
      }
    } finally {
      out.close();
    }
    return dest;
  } catch {
    try {
      if (dest.exists) dest.delete();
    } catch {
      // ignore
    }
    return null;
  } finally {
    try {
      if (part.exists) part.delete();
    } catch {
      // ignore
    }
  }
}

async function exists(s: SavedMv): Promise<boolean> {
  if (!isWeb) {
    try {
      return new File(s.file).exists;
    } catch {
      return false;
    }
  }
  try {
    const cache = await window.caches.open(WEB_CACHE);
    return !!(await cache.match(s.file));
  } catch {
    return false;
  }
}

async function pump() {
  if (running) return;
  running = true;
  while (queue.length) {
    const job = queue.shift()!;
    active = job.track.id;
    emit();
    const r = await saveOne(job.track, job.quality).catch(() => 'failed' as MvSaveResult);
    job.resolve(r);
  }
  active = null;
  running = false;
  emit();
  offerMore();
}

export const MvCache = {
  ready(): Promise<void> {
    if (!loaded)
      loaded = AsyncStorage.getItem(KEY)
        .then((s) => {
          const raw = s ? JSON.parse(s) : {};
          if (raw && typeof raw === 'object') index = { ...raw, ...index };
          // native: forget entries whose file went away (deleted from Files, restored backup…)
          if (!isWeb)
            for (const [id, m] of Object.entries(index))
              try {
                // iOS moves the app's container on every IPA update: re-point the file
                const file = rebaseDocumentUri(m.file);
                if (file !== m.file) index[id] = { ...m, file };
                if (!new File(file).exists) delete index[id];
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
          if (!isWeb && !running)
            try {
              const dir = new Directory(Paths.document, MV_DIR);
              if (dir.exists) {
                // by file name: the same file can show up as /var/… or /private/var/…
                const nameOf = (u: string) => decodeURIComponent(u.split('/').pop() || '');
                const keep = new Set(Object.values(index).flatMap((m) => [nameOf(m.file),...(m.review?[nameOf(m.review.file)]:[])]));
                for (const e of dir.list()) {
                  const name=nameOf(e.uri);
                  if(e instanceof File&&!keep.has(name)&&
                    (/^[a-zA-Z0-9_-]{11}\.mp4$/.test(name)||readReviewPath(e.uri)))e.delete();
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
    return Object.values(index).find(m=>m.trackId===trackId);
  },
  totalBytes: () => Object.values(index).reduce((n,m)=>n+(m.bytes||0)+(m.review?.bytes||0),0),
  count: () => Object.keys(index).length,

  /** being saved right now, or waiting its turn */
  isSaving: (trackId: string) => active === trackId || queue.some((j) => j.track.id === trackId),
  pending: () => queue.length + (active ? 1 : 0),

  /** save a song's music video (queued; resolves when done) */
  save(track: Track, quality: number): Promise<MvSaveResult> {
    return Promise.all([MvCache.ready(),warmVideoCache()]).then(()=>MvCache.queueSave(track,quality));
  },
  queueSave(track: Track, quality: number): Promise<MvSaveResult> {
    if (track.isLive || track.source === 'radio' || track.source === 'synth')
      return Promise.resolve('none');
    const had = MvCache.byTrack(track.id);
    if (had) return Promise.resolve('exists');
    if (MvCache.isSaving(track.id)) return Promise.resolve('exists');
    return new Promise<MvSaveResult>((resolve) => {
      queue.push({ track, quality, resolve });
      emit();
      pump();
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
    if(!review||!same(m,snapshot(expected))||m.review!==expected.review||job||running||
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
  removeForTracks(trackIds: string[]): Promise<void> {
    const ids = Object.values(index)
      .filter((m) => trackIds.includes(m.trackId))
      .map((m) => m.videoId);
    return ids.length ? MvCache.remove(ids) : Promise.resolve();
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
