// One owner for the existing note list. Mutations merge against the primary copy under a lock;
// a stale screen can add a different note, but can never replace another editor's changes.
import { aiDjStorageVersion, aiDjStorageCurrent, whileErasingAiDj } from './erasure';
import {markForgottenNotes} from './portableFence';
import { appDurable } from '../storage/store';
import {
  AI_DJ_MEMORY_MAX_NOTES, confirmDjNotePeriod, currentDjNote, editAiDjMemoryNote, newAiDjNoteRevision, normalizeMemoryNote,
  normalizeMemoryNotes, sameAiDjMemoryNote, type AiDjMemoryNote,
} from './memoryNotes';

const STORAGE_KEY = '@holysic/ai/ai_dj_memory_v1';
const RESET_KEY = STORAGE_KEY + '::reset'; // Opaque invalidation marker; contains no personal data.
const resetMarks = new WeakMap<readonly AiDjMemoryNote[], string | null | false>();
const rowReset = new WeakMap<AiDjMemoryNote, string | null>();
let serial: Promise<unknown> = Promise.resolve();
const web = () => typeof window !== 'undefined' && typeof document !== 'undefined';
async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (web()) {
    if (!globalThis.navigator?.locks?.request) return Promise.reject(new Error('Secure note changes are unavailable'));
    return await navigator.locks.request('holysic.ai.notes.v1', work);
  }
  const next = serial.then(work, work);
  serial = next.catch(() => undefined);
  return next;
}

async function primary(): Promise<readonly AiDjMemoryNote[]> {
  const [list, mark] = await Promise.all([
    appDurable.read<unknown>(STORAGE_KEY, { fallback: [], validate: Array.isArray, primaryOnly: true }),
    appDurable.read<string | null>(RESET_KEY, { fallback: null, validate: v => typeof v === 'string', primaryOnly: true }),
  ]);
  const ok = (s: string) => s === 'empty' || s === 'stored';
  if (!ok(list.source) || !ok(mark.source) || !Array.isArray(list.value)) throw Error('Could not read DJ notes');
  return bindPrimaryRows(list.value,mark.value);
}
function bindPrimaryRows(raw:unknown,mark:unknown): readonly AiDjMemoryNote[] {
  if(!Array.isArray(raw)||(mark!==null&&typeof mark!=='string'))throw Error('Unverified DJ notes');
  const normalized = normalizeMemoryNotes(raw);
  if (normalized.length !== raw.length || new Set(normalized.map(n => n.id)).size !== normalized.length)
    throw Error('Ambiguous DJ note storage');
  resetMarks.set(normalized, mark);
  normalized.forEach(row => rowReset.set(row, mark));
  return normalized;
}

/** AsyncStorage web uses these primary keys. Another tab can change them while a read,
 * credential lookup or the separate authority check is awaiting; never restore a backup. */
export function aiDjMemoryNotesAtCommit(previous:readonly AiDjMemoryNote[]):readonly AiDjMemoryNote[] {
  if (!web()||resetMarks.get(previous)===false) return previous;
  try {
    return bindPrimaryRows(JSON.parse(window.localStorage.getItem(STORAGE_KEY)??'[]'),
      JSON.parse(window.localStorage.getItem(RESET_KEY)??'null'));
  } catch { const unavailable:readonly AiDjMemoryNote[]=[];resetMarks.set(unavailable,false);return unavailable; }
}
export async function loadAiDjMemoryNotes(): Promise<readonly AiDjMemoryNote[]> {
  const epoch = aiDjStorageVersion('notes');
  try {
    const notes = await (web() && !globalThis.navigator?.locks?.request ? primary() : exclusive(primary));
    if (aiDjStorageCurrent('notes', epoch)) return notes;
  } catch { /* Unverified notes never enter an AI request or authorise a mutation. */ }
  const unavailable: readonly AiDjMemoryNote[] = [];
  resetMarks.set(unavailable, false);
  return unavailable;
}

// For an in-flight provider transfer both references must originate from a verified primary
// read. Recreating identical legacy bytes after a purge cannot re-authorize the earlier capture.
export function sameStoredAiDjMemoryNote(a: AiDjMemoryNote, b: AiDjMemoryNote): boolean {
  return currentDjNote(a) && currentDjNote(b) && rowReset.has(a) && rowReset.has(b) && rowReset.get(a) === rowReset.get(b) && sameAiDjMemoryNote(a,b);
}

export const aiDjNotesReadable = (notes: readonly AiDjMemoryNote[]) => resetMarks.get(notes) !== false;

export class AiDjMemoryConflict extends Error {
  constructor(readonly reason: 'changed' | 'duplicate' | 'full' | 'invalid', readonly notes: readonly AiDjMemoryNote[]) {
    super('DJ note: ' + reason);
  }
}
export type AiDjNoteMutation =
  | {kind: 'add'; note: AiDjMemoryNote; baseNotes?: readonly AiDjMemoryNote[]}
  | {kind: 'edit'; base: AiDjMemoryNote; text: string}
  | {kind: 'confirm'; base:AiDjMemoryNote; period:'today'|'ongoing'}
  | {kind: 'correct'; base: AiDjMemoryNote; note: AiDjMemoryNote}
  | {kind: 'remove'; base: AiDjMemoryNote};

async function rotateReset() {
  const mark = newAiDjNoteRevision();
  if (!await appDurable.writeChecked(RESET_KEY, mark)) throw Error('Could not invalidate old DJ note reviews');
  return mark;
}
function assertMark(base: readonly AiDjMemoryNote[], live: readonly AiDjMemoryNote[]) {
  const mark = resetMarks.get(base);
  if (mark === false) throw Error('DJ notes could not be verified');
  if ((mark ?? null) !== (resetMarks.get(live) ?? null)) throw new AiDjMemoryConflict('changed', live);
}

export function mutateAiDjMemoryNote(change: AiDjNoteMutation, expected = aiDjStorageVersion('notes'),
  review?: {base: readonly AiDjMemoryNote[]; equivalent: (a: string, b: string) => boolean; authorizedWrite: (write: () => Promise<readonly AiDjMemoryNote[]>) => Promise<readonly AiDjMemoryNote[] | undefined>}): Promise<readonly AiDjMemoryNote[]> {
  return exclusive(async () => {
    const live = await primary();
    const refuse = (reason: AiDjMemoryConflict['reason']): never => { throw new AiDjMemoryConflict(reason, live); };
    if (!aiDjStorageCurrent('notes', expected)) return refuse('changed');
    const base = change.kind !== 'add' ? change.base : undefined;
    const old = base && live.find(n => n.id === base.id);
    if (base && (!sameAiDjMemoryNote(old, base) || (rowReset.has(base) && rowReset.get(base) !== resetMarks.get(live)))) return refuse('changed');
    if (change.kind === 'add' && change.baseNotes) assertMark(change.baseNotes, live);
    let next: readonly AiDjMemoryNote[];
    if (change.kind === 'remove') next = live.filter(n => n.id !== change.base.id);
    else {
      const correction=change.kind==='correct';
      if(correction && (!old?.autoLocalOnly || !old.requestedFor || !currentDjNote(old) ||
        !change.note.autoLocalOnly || change.note.requestedFor!==old.requestedFor))return refuse('invalid');
      const row = correction ? normalizeMemoryNote({...change.note,id:old!.id,createdAt:old!.createdAt,
        // Correcting the content does not silently extend the existing lifetime.
        expiresAt:old!.expiresAt,usedCount:old!.usedCount,updatedAt:Math.max(Date.now(),old!.updatedAt??old!.createdAt)}) :
        change.kind==='add' ? normalizeMemoryNote(change.note) :
        change.kind==='confirm'?confirmDjNotePeriod(old!,change.period):editAiDjMemoryNote(old!,change.text);
      if (!row) return refuse('invalid');
      const equivalent = review?.equivalent ?? ((a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase());
      if (live.some(n => n.id !== base?.id && equivalent(n.text, row.text))) return refuse('duplicate');
      if (change.kind === 'add' && live.length >= AI_DJ_MEMORY_MAX_NOTES) return refuse('full');
      if (review) {
        assertMark(review.base, live);
        if (live.length !== review.base.length || !live.every((n, i) => sameAiDjMemoryNote(n, review.base[i]))) return refuse('changed');
      }
      if (change.kind === 'add' && live.some(n => n.id === row.id)) return refuse('changed');
      if (old && sameAiDjMemoryNote(row,old)) return live;
      const revised = Object.freeze({ ...row, revision: newAiDjNoteRevision() });
      next = correction ? [revised,...live.filter(n=>n.id!==old!.id)] :
        old ? live.map(n => n.id === old.id ? revised : n) : [revised, ...live];
    }
    const write = async () => {
      if (!aiDjStorageCurrent('notes', expected)) return refuse('changed');
      // Invalidate a review issued from [] if the collection was filled then emptied.
      // Rotate first: a partial failure may expire a review but never resurrects a note.
      if (change.kind !== 'add') {
        // Old versions may have quarantined or backed up the sensitive text. Editing/forgetting it
        // must forget those obsolete copies too. A failure keeps the authoritative row unchanged.
        for (const shadow of [STORAGE_KEY+'::bak', STORAGE_KEY+'::corrupt'])
          if (!await appDurable.removeChecked(shadow)) throw Error('Could not remove an obsolete DJ note copy');
      }
      const marker = next.length ? resetMarks.get(live) ?? null : await rotateReset();
      if (!aiDjStorageCurrent('notes', expected)) return refuse('changed');
      if(old && change.kind!=='confirm'){
        await markForgottenNotes([old],change.kind!=='remove');
        if(!aiDjStorageCurrent('notes',expected))return refuse('changed');
      }
      if (!await appDurable.writeChecked(STORAGE_KEY, next)) throw Error('Could not save DJ notes');
      if (review) {
        // A resolved native setItem is not proof of the exact revision. Re-read
        // the primary (never a backup) while both the note and authority leases
        // are still held. Do not publish a receipt for a dropped/coalesced write.
        const stored=await primary();
        if(resetMarks.get(stored)!==marker || stored.length!==next.length ||
           !next.every((n,i)=>sameAiDjMemoryNote(n,stored[i])))throw Error('Could not verify DJ notes');
        if(!aiDjStorageCurrent('notes',expected))return refuse('changed');
        return stored;
      }
      resetMarks.set(next, marker);
      next.forEach(row => rowReset.set(row, marker || null));
      return next;
    };
    if (!review) return write();
    // The settings queue stays owned until the checked write settles. An unrelated note write
    // cannot slip in between the authorization and commit because the notes lock is also held.
    return (await review.authorizedWrite(write)) ?? refuse('changed');
  });
}

/** Legacy one-time import only. A whole-array write must never replace somebody else's notes. */
export function saveAiDjMemoryNotes(notes: readonly AiDjMemoryNote[], expected = aiDjStorageVersion('notes')) {
  return exclusive(async () => {
    const live = await primary();
    if (live.length || !aiDjStorageCurrent('notes', expected)) throw new AiDjMemoryConflict('changed', live);
    const bounded = normalizeMemoryNotes(notes);
    if (!(await appDurable.writeChecked(STORAGE_KEY, bounded))) throw Error('Could not save DJ notes');
    resetMarks.set(bounded, resetMarks.get(live) ?? null);
    return bounded;
  });
}

export async function clearAiDjMemoryNotes(): Promise<void> {
  const erase = async () => {
    const prior=await primary().catch(()=>undefined);
    if(prior?.length)await markForgottenNotes(prior);
    await rotateReset();
    for (const key of [STORAGE_KEY + '::bak', STORAGE_KEY + '::corrupt', STORAGE_KEY]) {
      if (!(await appDurable.removeChecked(key))) throw new Error('Could not erase DJ notes');
    }
  };
  // Older browsers cannot write notes, but must still be able to forget them.
  await whileErasingAiDj('notes', () => web() && !globalThis.navigator?.locks?.request ? erase() : exclusive(erase));
}


/** Selected import commits only the reviewed, still-current note set. Imported
 * material has no authority to turn on sharing or change an existing fact. */
export function appendImportedDjNotes(base:readonly AiDjMemoryNote[], additions:readonly AiDjMemoryNote[], guard:()=>void) {
  const epoch=aiDjStorageVersion('notes');
  const rows=normalizeMemoryNotes(additions);
  return exclusive(async()=>{
    const live=await primary();
    assertMark(base,live);
    if(!resetMarks.has(base)||!aiDjStorageCurrent('notes',epoch)||live.length!==base.length||
      !live.every((n,i)=>sameAiDjMemoryNote(n,base[i])))throw new AiDjMemoryConflict('changed',live);
    if(!rows.length||rows.length!==additions.length||rows.some((n,i)=>n.origin!=='imported'||!n.importedAt||
      !n.autoLocalOnly||n.requestedFor||n.confirmedAt||!sameAiDjMemoryNote(n,additions[i])))
      throw new AiDjMemoryConflict('invalid',live);
    if(live.length+rows.length>AI_DJ_MEMORY_MAX_NOTES)throw new AiDjMemoryConflict('full',live);
    const next=normalizeMemoryNotes([...rows,...live]);
    const refs=next.flatMap(row=>row.portableId?[row.portableId]:[]);
    if(next.length!==rows.length+live.length||new Set(next.map(n=>n.id)).size!==next.length||
      refs.length!==new Set(refs).size)throw new AiDjMemoryConflict('duplicate',live);
    guard();
    if(!await appDurable.writeChecked(STORAGE_KEY,next))throw Error('Could not restore the reviewed notes');
    const mark=resetMarks.get(live)??null;
    resetMarks.set(next,mark);
    next.forEach(row=>rowReset.set(row,mark||null));
    return next;
  });
}
