import type {DownloadedTrackMeta, Track} from '../../types/music';
import {sameAudio} from './downloadRecord';
import {cleanIntent,copyOwner,readIntents,sameOwner,writeIntents,type OfflineIntent} from './offlineIntent';
export {OFFLINE_INTENT_KEY} from './offlineIntent';

/** A plan contains intentions, not resolved URLs. A retry always resolves a
 * fresh source. Song IDs never stand in for ownership of a downloaded copy. */
export const assets = ['audio', 'cover', 'lyrics', 'mv'] as const;
export type Asset = typeof assets[number];
export type Result = 'done' | 'timed' | 'plain' | 'edited' | 'excluded' | 'missing' | 'unreadable'
  | 'sources' | 'failed' | 'offline' | 'wifi' | 'quality' | 'none' | 'hls' | 'cancelled' | 'changed' | 'picked';
export type Step = Result | 'queued' | 'busy' | 'committing' | 'waiting' | 'stopping' | 'paused';
export type Parts = Partial<Record<Asset, Step>>;
export interface OfflineTask {
  readonly track: Track;
  readonly parts: Parts;
  /** Only present on work attached to a specific download. */
  readonly copy?: DownloadedTrackMeta;
  readonly quality: number;
  readonly fromPlayer: boolean;
}
export interface Work {
  task: OfflineTask;
  part: Asset;
  signal: AbortSignal;
  /** Irreversible publication: this is not a cancellable network transfer. */
  committing: (expected?: DownloadedTrackMeta) => Promise<void>;
}
export type Runner = (job: Work) => Promise<Result | DownloadedTrackMeta>;
export interface OfflineJournal {
  read: () => Promise<string|null>;
  /** For web this can compare with the last read/write before replacing it. */
  write: (raw: string) => Promise<boolean>;
  find: (id: string) => DownloadedTrackMeta | undefined;
  inspect: (task: OfflineTask, asset: 'lyrics'|'mv') => Promise<Result | undefined>;
  currentVideo: (track: Track) => string | null | undefined;
}
const limits = {audio: 2, cover: 2, lyrics: 1, mv: 1};
const JOURNAL_BUDGET_MS = 1250;
export const inFlight = (s?: Step) => s === 'queued' || s === 'busy' || s === 'committing' || s === 'stopping';
export const complete = (s?: Step) => s === 'done' || s === 'timed' || s === 'plain' || s === 'edited';
export const retryable = (s?: Step) => !!s && !inFlight(s) && !complete(s) && s !== 'changed' && s !== 'excluded' && s !== 'waiting';
// A bulk retry is for interrupted work, not a vote to undo individual stops
// or to re-run an unavailable source before the user picks another video.
const bulkStep = (s?: Step) => retryable(s) &&
  s !== 'cancelled' && s !== 'none' && s !== 'hls' && s !== 'picked' && s !== 'quality';
export const running = (t: OfflineTask) => assets.some(a => inFlight(t.parts[a]));
export const needsRetry = (t: OfflineTask) => !running(t) && assets.some(a => retryable(t.parts[a]));
export const bulkRetryable = (t: OfflineTask) => !running(t) && assets.some(a => bulkStep(t.parts[a]));
export const stoppable = (t: OfflineTask) => assets.some(a => t.parts[a] === 'queued' || t.parts[a] === 'busy');
type Interruption = 'offline' | 'wifi' | 'cancelled' | 'changed';
type Active = {controller:AbortController; reason?:Interruption; changedVideo?:Result; pendingOwner?:OfflineIntent['owner']; drop?:boolean};
type Entry = {row: OfflineTask; active: Partial<Record<Asset, Active>>};

// A wedged storage bridge must not prevent a foreground download. If a native
// write settles late, its record is still an inert intention; no auto replay.
function localBudget<T>(call:()=>Promise<T>,fallback:T,ms=JOURNAL_BUDGET_MS) {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    Promise.resolve().then(call).catch(()=>fallback),
    new Promise<T>(resolve=>{timer=setTimeout(()=>resolve(fallback),ms)}),
  ]).finally(()=>clearTimeout(timer));
}


/**
 * One process-wide owner; navigation and Now Playing are deliberately absent.
 * Only the audio commit unlocks sidecars. A broken sidecar cannot hold another
 * media lane, roll back the audio or force it to be fetched again.
 */
export class OfflinePlan {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private snapshot?: readonly OfflineTask[];
  private notifying = false;
  private capacity = {...limits};
  private scheduled = false;
  private runner?: Runner;
  private journalStore?: OfflineJournal;
  private opening?: Promise<void>;
  private reading = false;
  private writing?: Promise<void>;
  private persisted: string | null = null;
  private revision = 0;

  /** Set after validated local downloads and video picks open. Never enqueue
   * from disk: every interrupted transfer comes back parked for explicit retry. */
  connectJournal(store: OfflineJournal) {
    if(this.opening)return this.opening;
    this.reading=true;
    this.opening=Promise.resolve().then(async()=>{
      const raw=await localBudget<string|null|undefined>(store.read,undefined);
      if(raw===undefined)return;
      const saved=readIntents(raw);
      if(!saved)return; // Don't overwrite a future version or unreadable journal.
      const deadline=Date.now()+JOURNAL_BUDGET_MS;
      const inspect=(row:OfflineTask,part:'lyrics'|'mv')=>{
        const remaining=deadline-Date.now();
        return remaining>0?localBudget(()=>store.inspect(row,part),undefined,remaining):undefined;
      };
      const revive = async (intent: OfflineIntent) => {
        const id=intent.track.id;
        if(this.entries.has(id))return;
        const copy=store.find(id);
        const owner=intent.owner??(sameOwner(intent.pendingOwner,copy)?intent.pendingOwner:undefined);
        // Never infer a generation from a matching track ID or timestamp.
        if(owner ? !sameOwner(owner,copy)||copy?.ambiguousLegacy : !!intent.parts.audio&&!!copy)return;
        const track=copy && owner ? copy.track : intent.track;
        const parts={...intent.parts};
        if(owner&&parts.audio)parts.audio='done';
        if(parts.audio && !copy && intent.needsSource) {
          // A direct URL is neither safe to store nor safe to replace by a
          // cross-provider title search after restart. Keep independent MV.
          delete parts.audio;delete parts.cover;delete parts.lyrics;
          if(parts.mv==='waiting')parts.mv='paused';
        }
        if(!copy && track.source==='local' && parts.mv && intent.video===undefined)return;
        const row:OfflineTask={track,parts,copy:owner?copy:undefined,quality:intent.quality,fromPlayer:false};
        if(parts.cover && copy && parts.cover!=='excluded')
          parts.cover=copy.artworkLocalUri?'done':'paused';
        if(parts.lyrics && copy && parts.lyrics!=='excluded') {
          const actual=await inspect(row,'lyrics');
          if(complete(actual)||actual==='excluded')parts.lyrics=actual;
          else if(complete(parts.lyrics))parts.lyrics=actual==='unreadable'?'unreadable':'paused';
        }
        if(parts.mv && parts.mv!=='excluded') {
          const current=store.currentVideo(track);
          const actual=await inspect(row,'mv');
          if(current===null)parts.mv='excluded';
          else if(actual==='done')parts.mv='done';
          else if(current!==intent.video)parts.mv=current?'picked':'none';
          else if(complete(parts.mv))parts.mv='paused';
        }
        if(this.entries.has(id) || owner && !sameOwner(owner,store.find(id)) ||
           !owner && parts.audio && store.find(id) || !needsRetry(row))return;
        this.entries.set(id,{row,active:{}});
      };
      // Avoid turning a large album into hundreds of parallel local reads.
      for(let i=0;i<saved.length;i+=8)
        await Promise.all(saved.slice(i,i+8).map(row=>revive(row).catch(()=>{})));
      this.journalStore=store;
      this.persisted=raw;
      this.changed();
    }).catch(()=>{/* foreground downloads still work without a writable journal */}).finally(()=>{
      this.reading=false;
      this.flushJournal();
      this.schedule();
    });
    return this.opening;
  }

  journal() {
    const rows:OfflineIntent[]=[];
    for(const {row,active} of this.entries.values()) {
      const parts={...row.parts};
      for(const a of assets)
        if(parts[a]==='cancelled'||parts[a]==='changed'||active[a]?.drop||
           active[a]?.reason==='cancelled'||active[a]?.reason==='changed')
          delete parts[a];
      // The artwork/lyric intention without its audio is not actionable.
      if(!row.copy&&!parts.audio){delete parts.cover;delete parts.lyrics;}
      const owner=copyOwner(row.copy);
      if(row.copy&&!owner)continue;
      const saved=cleanIntent({track:row.track,parts,quality:row.quality,owner,
        pendingOwner:active.audio?.pendingOwner,video:this.journalStore?.currentVideo(row.track),needsSource:!!row.track.streamUrl});
      if(saved)rows.push(saved);
    }
    return rows;
  }

  private flushJournal() {
    if(this.reading || this.writing || !this.journalStore)return;
    const rows=this.journal();
    if(!rows.length&&this.persisted===null)return;
    const raw=writeIntents(rows);
    if(raw===this.persisted)return;
    const store=this.journalStore;
    const rev=this.revision;
    this.writing=localBudget(()=>store.write(raw),false).then(ok=>{
      if(ok)this.persisted=raw;
      else this.journalStore=undefined; // read-only or replaced by another tab
    }).finally(()=>{
      this.writing=undefined;
      if(rev!==this.revision)this.flushJournal();
      this.schedule();
    });
  }
  subscribe = (f: () => void) => { this.listeners.add(f); return () => {this.listeners.delete(f);}; };
  list = () => this.snapshot ??= Array.from(this.entries.values(), e=>e.row);
  get = (id: string) => this.entries.get(id)?.row;
  setRunner(run: Runner) { this.runner = run; this.schedule(); }

  add(track: Track, selected: readonly Asset[], quality: number, copy?: DownloadedTrackMeta, fromPlayer = false) {
    if (!selected.length || (copy && copy.track.id !== track.id) ||
        (selected.includes('audio') && copy) ||
        (!copy && !selected.includes('audio') && (selected.length !== 1 || selected[0] !== 'mv'))) return false;
    const old=this.entries.get(track.id);
    if (old && running(old.row)) {
      // A listener may start with a standalone MV, then add its audio, or
      // ask to save the picture while its audio is still arriving.
      const prev=old.row;
      if ((prev.copy && copy && !sameAudio(prev.copy,copy)) ||
          (prev.track.source !== track.source && !copy) ||
          (prev.track.albumId && track.albumId && prev.track.albumId !== track.albumId) ||
          (prev.track.isrc && track.isrc && prev.track.isrc !== track.isrc)) return false;
      const addAudio=selected.includes('audio') && !prev.parts.audio && !prev.copy;
      const addMv=selected.includes('mv') && !prev.parts.mv;
      if (!addAudio && !addMv) return false;
      const parts={...prev.parts};
      for(const part of selected) if(!parts[part]) parts[part]='queued';
      old.row={...prev,parts,copy:prev.copy??copy,fromPlayer:prev.fromPlayer||fromPlayer,
        quality:addMv?quality:prev.quality};
      this.changed();
      return true;
    }
    const parts: Parts = {};
    for (const part of selected) parts[part] = 'queued';
    // Retry an explicit new request as a new intention, bound to the new
    // visible copy; do not inherit old failed transfers the user didn't select.
    this.entries.delete(track.id);
    this.entries.set(track.id, {row: {track, parts, quality, copy, fromPlayer}, active: {}});
    this.changed();
    return true;
  }

  requestVideo(id:string, quality:number) {
    const e=this.entries.get(id);
    if(!e || running(e.row)||e.row.parts.mv!=='picked'||
       (e.row.parts.audio&&e.row.parts.audio!=='done'))return false;
    e.row={...e.row,quality};
    this.update(e,'mv','queued');
    return true;
  }

  retry(id: string, quality?: number, bulk = false, only?: Asset) {
    const entry = this.entries.get(id);
    if (!entry) return false;
    const parts = {...entry.row.parts};
    const allowed = bulk?bulkStep:retryable;
    // An explicit retry of just the MV can queue independently of lyrics or
    // artwork. It cannot leap over uncommitted audio or an active copy of itself.
    if(only ? (!allowed(parts[only])||only!=='audio'&&parts.audio&&parts.audio!=='done')
      : !(bulk?bulkRetryable:needsRetry)(entry.row))return false;
    for (const a of assets)
      if ((!only||a===only)&&(allowed(parts[a])||parts[a]==='waiting'))parts[a]='queued';
    // Retrying a batch keeps each original cap, never the latest default.
    // A new cap is accepted only for an explicit single-task MV retry.
    const cap=!bulk&&(!only||only==='mv')?quality:undefined;
    entry.row = {...entry.row, parts, quality: cap ?? entry.row.quality};
    this.changed();
    return true;
  }

  stop(id: string, only?: Asset, reason: Interruption = 'cancelled') {
    const entry = this.entries.get(id);
    if (!entry) return;
    for (const a of assets) {
      if (only && a !== only) continue;
      const s = entry.row.parts[a];
      if (s === 'queued') this.update(entry, a, reason);
      if (s === 'busy') {
        this.update(entry, a, 'stopping');
        const pending=entry.active[a];
        if(pending) {
          pending.reason=reason;
          pending.controller.abort();
        }
      }
    }
  }

  // Persisting a new choice is not an instruction to transfer another file.
  // Do not leave a chooser loop after selection, nor reuse the old job.
  changeVideo(id:string, pick:string|null|undefined, available:boolean) {
    const entry=this.entries.get(id);
    if(!entry?.row.parts.mv)return;
    const step:Result=pick===null?'excluded':available?'done':pick?'picked':'none';
    const pending=entry.active.mv;
    if(pending){
      pending.changedVideo=step;
      this.stop(id,'mv');
    }else this.update(entry,'mv',step);
  }

  // The pre-existing, bounded reconnect repair may finish a missing cover.
  // Adopt its receipt for this exact copy; never undo a listener's stop.
  holdsArtwork(copy:DownloadedTrackMeta,network=true) {
    const t=this.get(copy.track.id);
    return !!t && sameAudio(copy,t.copy) &&
      (inFlight(t.parts.cover)||(network&&t.parts.cover==='paused')||t.parts.cover==='cancelled');
  }

  artworkSaved(copy:DownloadedTrackMeta) {
    const e=this.entries.get(copy.track.id);
    if(!e?.row.parts.cover||!copy.artworkLocalUri||!sameAudio(copy,e.row.copy))return;
    if(!this.holdsArtwork(copy,false)&&retryable(e.row.parts.cover))this.update(e,'cover','done');
  }

  // Clearing stored lyrics must not leave a receipt for a now missing copy
  // or discard a companion transfer (e.g. the album's last video).
  forgetSavedLyrics(ids:readonly string[]) {
    for (const id of ids) {
      const e=this.entries.get(id);
      if(!e)continue;
      if(e.row.parts.lyrics!=='timed'&&e.row.parts.lyrics!=='plain')continue;
      const parts={...e.row.parts};
      delete parts.lyrics;
      if(!Object.keys(parts).length)this.entries.delete(id);
      else e.row={...e.row,parts};
      this.changed();
    }
  }

  interrupt() {
    // Never silently turn reconnection (possibly metered) into a new transfer.
    for (const id of this.entries.keys()) this.stop(id, undefined, 'offline');
  }

  forget(id: string) {
    const entry = this.entries.get(id);
    if (entry && !running(entry.row)) { this.entries.delete(id); this.changed(); }
  }

  /** Deleting a saved sidecar must not erase the other selected parts. */
  forgetPart(id:string, part:Exclude<Asset,'audio'>) {
    const entry=this.entries.get(id);
    if(!entry?.row.parts[part]||entry.row.parts[part]==='committing')return false;
    const active=entry.active[part];
    if(active){
      active.drop=true;
      this.stop(id,part);
      this.changed();
    }else this.dropPart(entry,part);
    return true;
  }

  private dropPart(entry:Entry,part:Asset){
    const parts={...entry.row.parts};
    delete parts[part];
    if(!Object.keys(parts).length)this.entries.delete(entry.row.track.id);
    else entry.row={...entry.row,parts};
    this.changed();
  }

  private update(entry: Entry, a: Asset, step: Step) {
    entry.row = {...entry.row, parts: {...entry.row.parts, [a]: step}};
    this.changed();
  }

  private changed() {
    // Checking 300 rows at once must not allocate 300 full snapshots or
    // trigger 300 context updates. Synchronous reads still see the new data.
    this.snapshot=undefined;
    this.revision++;
    if(this.notifying)return;
    this.notifying=true;
    void Promise.resolve().then(()=>{
      this.notifying=false;
      // Never evict live transfers or lose the first failure in a long batch.
      if(this.entries.size>500) {
        for(const [id,e] of this.entries) {
          if(this.entries.size<=500)break;
          if(!running(e.row)&&!needsRetry(e.row)){
            this.entries.delete(id);
            this.snapshot=undefined;
          }
        }
      }
      this.flushJournal();
      this.schedule();
      this.listeners.forEach(f=>f());
    });
  }

  private schedule() {
    if (this.scheduled || !this.runner || this.reading || this.writing || this.notifying) return;
    this.scheduled = true;
    void Promise.resolve().then(() => {
      this.scheduled = false;
      if(this.reading||this.writing||this.notifying)return;
      for (const entry of this.entries.values()) {
        for (const part of assets) {
          const {parts} = entry.row;
          if (parts[part] !== 'queued') continue;
          if (part !== 'audio' && parts.audio && parts.audio !== 'done') {
            if (!inFlight(parts.audio)) this.update(entry, part, 'waiting');
            continue;
          }
          if (this.capacity[part] > 0) void this.perform(entry, part, this.runner!);
        }
      }
    });
  }

  private async perform(entry: Entry, part: Asset, run: Runner) {
    this.capacity[part]--;
    const controller = new AbortController();
    const {signal} = controller;
    const active:Active={controller};
    entry.active[part] = active;
    this.update(entry, part, 'busy');
    const committing = async (expected?: DownloadedTrackMeta) => {
      if (signal.aborted || entry.active[part]!==active || entry.row.parts[part]!=='busy')return;
      if(part==='audio'&&expected?.track.id===entry.row.track.id)
        active.pendingOwner=copyOwner(expected);
      this.update(entry, part, 'committing');
      if(active.pendingOwner&&this.journalStore) {
        // Flush the precise prospective owner before the audio index write.
        // An older in-progress write must finish first, then the new snapshot.
        await Promise.resolve();
        while(this.writing)await this.writing;
      }
    };
    let result: Result = 'failed';
    try {
      const value = await run({task: entry.row, part, signal, committing});
      if (typeof value !== 'string') {
        if (part === 'audio' && value.track.id === entry.row.track.id) {
          entry.row = {...entry.row, copy:value};
          result = 'done';
        }
      } else if (part !== 'audio' || !complete(value)) result = value;
    } catch { /* private URLs and native errors never become receipts */ }
    finally {
      delete entry.active[part];
      this.capacity[part]++;
      if (signal.aborted && !complete(result)) result = active.reason ?? 'cancelled';
      if(active.drop)this.dropPart(entry,part);
      else this.update(entry, part, active.changedVideo ?? result);
    }
  }
}
export const OfflineQueue = new OfflinePlan();
export const ownsCopy = (task: OfflineTask, live?: DownloadedTrackMeta) => !task.copy || sameAudio(task.copy, live);
