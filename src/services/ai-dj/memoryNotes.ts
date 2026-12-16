// Notes preserve the listener’s words, not a personality profile inferred from behaviour.
// A typed or reviewed note can use manual sharing. Model-selected automatic notes stay
// on-device. A direct request can additionally travel only under its exact release.
// Imported records always start local. Local display and selection share this same
// normalized data, without sending timestamps, receipts or local IDs.
// Storage and its concurrency guarantees live in memoryStore.ts.

import { validNoteTopic, type NoteTopic } from './localNoteLookup';

export interface AiDjMemoryNote {
  /** Metadata never crosses the provider wire. Unknown provenance stays unknown. */
  readonly origin?: 'manual'|'reviewed'|'requested'|'automatic'|'imported';
  /** When the listener made this statement, NOT when the activity it describes took place. */
  readonly occurredAt?:number;
  /** Only a direct save, user review or correction counts; not recall, projection or import. */
  readonly confirmedAt?:number;
  readonly expiresAt?:number;
  readonly importedAt?:number;
  /** Identifies the original note on a local re-import. Not a grant. */
  readonly portableId?:string;
  /** Model-selected category for local retrieval of the verified original statement. */
  readonly topic?:NoteTopic;
  readonly id: string;
  readonly text: string;
  /** Ambient/automatic capture is a local authorization, not authority to export
   * new personal data under an older grant for manually retained notes. */
  readonly autoLocalOnly?:true;
  /** Separate from manual note sharing. A matching live Chat grant AND the same
   * provider/listener partition are required. Legacy automatic notes never gain it. */
  readonly requestedFor?:string;
  /** Epoch milliseconds when this note was saved locally, not when music was played. Zero = unknown legacy date. */
  readonly createdAt: number;
  readonly updatedAt?: number;
  /** Local mutation identity, not sent to the provider. Legacy rows need no migration. */
  readonly revision?: string;
  /** How many times the note has been included in a prompt, for the "was it useful" question. */
  readonly usedCount: number;
}

export const AI_DJ_MEMORY_MAX_NOTES = 200;
export const AI_DJ_MEMORY_MAX_NOTE_LENGTH = 160;
/** Total length of the memory block. Beyond this it stops helping and starts crowding. */
export const AI_DJ_MEMORY_BLOCK_MAX_CHARS = 900;

const validDate = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0 && x <= 8.64e15;
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,40}$/;

export function normalizeMemoryNote(value: unknown): AiDjMemoryNote | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === 'string' && ID_PATTERN.test(raw.id) ? raw.id : undefined;
  const text = typeof raw.text === 'string' ? raw.text.trim().replace(/\s+/g, ' ') : '';
  if (!id || !text || text.length > AI_DJ_MEMORY_MAX_NOTE_LENGTH) return undefined;
  const createdAt = validDate(raw.createdAt) ? raw.createdAt : 0;
  const updatedAt = validDate(raw.updatedAt) && raw.updatedAt >= createdAt ? raw.updatedAt : undefined;
  const usedCount = Number.isFinite(raw.usedCount) ? Math.max(0, Math.floor(Number(raw.usedCount))) : 0;
  const revision = typeof raw.revision === 'string' && /^[a-z0-9-]{1,80}$/.test(raw.revision) ? raw.revision : undefined;
  const imported=raw.origin==='imported'||raw.importedAt!==undefined||raw.portableId!==undefined;
  const source=raw.origin;
  const origin=imported?'imported':source==='manual'||source==='reviewed'||source==='requested'||source==='automatic'?source:undefined;
  const requestedFor=!imported && (!origin||origin==='requested') && id.startsWith('nauto-') && raw.autoLocalOnly===true &&
    typeof raw.requestedFor==='string' && /^[0-9a-f]{64}$/.test(raw.requestedFor)?raw.requestedFor:undefined;
  const localOnly=imported||origin==='automatic'||origin==='requested'||raw.autoLocalOnly===true||id.startsWith('nauto-');
  // Expiry values must not silently disappear on a malformed restore. An expired note can
  // still be opened and explicitly renewed, but never enters a lookup or outgoing request.
  const expiresAt=raw.expiresAt===undefined?undefined:validDate(raw.expiresAt)?raw.expiresAt:1;
  const importedAt=imported&&validDate(raw.importedAt)?raw.importedAt:undefined;
  const confirmedAt=validDate(raw.confirmedAt)&&raw.confirmedAt>=Math.max(createdAt,importedAt??0)?raw.confirmedAt:undefined;
  const occurredAt=validDate(raw.occurredAt)&&raw.occurredAt<=Math.max(createdAt,updatedAt??0)?raw.occurredAt:undefined;
  return Object.freeze({ id, text, createdAt, ...(origin?{origin}:{}), ...(requestedFor?{requestedFor}:{}),
    ...(validNoteTopic(raw.topic)?{topic:raw.topic}:{}), ...(localOnly?{autoLocalOnly:true as const}:{}),
    ...(expiresAt?{expiresAt}:{}), ...(occurredAt?{occurredAt}:{}), ...(confirmedAt?{confirmedAt}:{}),
    ...(importedAt?{importedAt}:{}),
    ...(imported && typeof raw.portableId==='string' && ID_PATTERN.test(raw.portableId)?{portableId:raw.portableId}:{}),
    ...(revision?{revision}:{}), ...(updatedAt!==undefined?{updatedAt}:{}), usedCount });
}

/** Newest first, deduplicated by text, capped. Duplicate memory is worse than no memory. */
export function normalizeMemoryNotes(value: unknown): readonly AiDjMemoryNote[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const notes: AiDjMemoryNote[] = [];
  for (const entry of value) {
    const note = normalizeMemoryNote(entry);
    if (!note) continue;
    const key = note.text.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    notes.push(note);
    if (notes.length >= AI_DJ_MEMORY_MAX_NOTES) break;
  }
  return Object.freeze(notes);
}

export const newAiDjNoteRevision = () => globalThis.crypto?.randomUUID?.() ??
  Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2);

/** Check content as well as revision: legacy or external writers may keep the same ID/stamp. */
export function sameAiDjMemoryNote(a: AiDjMemoryNote | undefined, b: AiDjMemoryNote | undefined) {
  return !!a && !!b && a.id === b.id && a.origin===b.origin && a.expiresAt===b.expiresAt &&
    a.occurredAt===b.occurredAt && a.importedAt===b.importedAt && a.confirmedAt===b.confirmedAt &&
    a.portableId===b.portableId && a.topic===b.topic && a.requestedFor===b.requestedFor && a.autoLocalOnly===b.autoLocalOnly && a.text === b.text && a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt && a.usedCount === b.usedCount && a.revision === b.revision;
}

export function createMemoryNote(text: string, now = Date.now()): AiDjMemoryNote | undefined {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > AI_DJ_MEMORY_MAX_NOTE_LENGTH) return undefined;
  const id = 'n' + newAiDjNoteRevision().replace(/-/g, '').slice(0, 40);
  return Object.freeze({ id, text: cleaned, createdAt: now, confirmedAt:now, origin:'manual' as const, usedCount: 0 });
}

/** Change the content of the same note. An unchanged edit does not rewrite its history. */
export function editAiDjMemoryNote(note: AiDjMemoryNote, value: string, now = Date.now()): AiDjMemoryNote | undefined {
  const existing = normalizeMemoryNote(note);
  const text = value.trim().replace(/\s+/g, ' ');
  if (!existing || !text || text.length > AI_DJ_MEMORY_MAX_NOTE_LENGTH || !validDate(now)) return undefined;
  if (text === existing.text) return existing;
  const {topic:_oldTopic,requestedFor:_oldRelease,occurredAt:_oldQuote,portableId:_oldImport,...rest}=existing; // Editing its meaning invalidates the previous classification.
  const time=Math.max(existing.createdAt,existing.importedAt??0,existing.updatedAt??0,now);
  return Object.freeze({ ...rest, text, origin:existing.origin==='imported'?'imported':'manual', updatedAt:time, confirmedAt:time });
}

export const currentDjNote=(note:AiDjMemoryNote, now=Date.now())=>
  note.expiresAt===undefined || (validDate(note.expiresAt)&&note.expiresAt>now);

/** A calendar boundary, not a timer measured in 24-hour chunks (including DST).
 * The chosen instant is stored once. Later travel never extends the grant. */
export function confirmDjNotePeriod(note:AiDjMemoryNote, period:'today'|'ongoing', now=Date.now()) {
  const {expiresAt:_old,...base}=note;
  const day=new Date(now);
  const midnight=new Date(day.getFullYear(),day.getMonth(),day.getDate()+1).getTime();
  return normalizeMemoryNote({...base,confirmedAt:now,...(period==='today'?{expiresAt:midnight}:{})});
}

/** For local display only. Never attach dates or use counts to the provider's note block. */
export function describeAiDjMemoryDate(note: AiDjMemoryNote, language: 'vi' | 'en'): string | undefined {
  const when = (ms: number) => {
    const d = new Date(ms);
    try { return d.toLocaleDateString(language === 'vi' ? 'vi-VN' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' }); }
    catch { return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
  };
  const parts: string[] = [];
  if (validDate(note.createdAt)) parts.push((language === 'vi' ? 'Đã lưu ' : 'Saved ') + when(note.createdAt));
  if (validDate(note.updatedAt) && note.updatedAt >= note.createdAt) parts.push((language === 'vi' ? 'đã sửa ' : 'edited ') + when(note.updatedAt));
  return parts.length ? parts.join(' · ') : undefined;
}

/** The label that keeps the model from reading a note as part of the request. */
export function memoryBlockHeader(language: 'vi' | 'en'): string {
  return language === 'vi'
    ? 'Điều người dùng đã tự ghi nhớ (do họ đặt, không phải suy đoán):'
    : 'Notes the person chose to keep (their words, not guesses):';
}

/** Empty when memory sharing is off: the whole point is that it is a choice. */
export function buildMemoryBlock(notes: readonly AiDjMemoryNote[], options: { share: boolean; language: 'vi' | 'en' }): string | undefined {
  if (!options.share || !notes.length) return undefined;
  const header = memoryBlockHeader(options.language);
  const lines: string[] = [];
  let length = header.length;
  for (const note of notes) {
    if(note.autoLocalOnly||!currentDjNote(note))continue;
    const line = `- ${note.text}`;
    if (length + line.length + 1 > AI_DJ_MEMORY_BLOCK_MAX_CHARS) break;
    lines.push(line);
    length += line.length + 1;
  }
  if (!lines.length) return undefined;
  return [header, ...lines].join('\n');
}

/**
 * Which notes go into this request. Kept separate from `buildMemoryBlock` so the caller can record
 * usage (so a note the person kept but the DJ never uses is visible as unused).
 *
 * The header is charged to the same cap that `buildMemoryBlock` enforces, so "how many notes fit"
 * and "how many are sent" are the same number. They disagreed once, and the UI promised notes the
 * block silently dropped.
 */
export function selectMemoryNotes(
  notes: readonly AiDjMemoryNote[],
  maxChars: number,
  language: 'vi' | 'en' = 'en',
  query?:string,
  now=Date.now()
): readonly AiDjMemoryNote[] {
  const selected: AiDjMemoryNote[] = [];
  let length = memoryBlockHeader(language).length;
  // An omitted query is a local capacity calculation only. All real requests supply
  // their exact text, including an empty draft. Never fill unused room with recent facts.
  const eligible=notes.filter(note=>!note.autoLocalOnly&&currentDjNote(note,now));
  const ranked=query===undefined?eligible:matchingDjNotes(eligible,query);
  for (const note of ranked) {
    const cost = note.text.length + 3; // "- " and the newline
    if (length + cost > maxChars) continue;
    selected.push(note);
    length += cost;
  }
  return Object.freeze(selected);
}

// The model still decides what a listener means. This local, conservative projection
// answers a narrower question: which already-authorized details does this turn need?
const noise=new Set(('a an the for and or to i my me like prefer really music song songs listen listening want please find play '+
  'nhac bai hat nghe thich toi minh cho tim hay giup mot voi cua cac nhe khi luc dang buoi nao nhung gi goi y can nen nhu the trong cung thuong that '+
  'some suggest when while should would try you your have do did is what how we that this it choose about tell remember prefer favorite favourite '+
  'da va bi thi ma cung vi van hoac lai cho toi no nhieu chi tren duoi trong ngoai vao ra luc gan nua nhung cung xong thoi ' +
  'nguoi anh em ban miu dj xin duoc la se muon hay nho roi ve nay de co khong nhat dung cung them chon moi hay hoac day do thu tung rat thuong').split(' '));
const foldWords=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d')
  .replace(/\bkhong loi\b/g,'instrumental').replace(/\bco dien\b/g,'classical')
  .replace(/\bdien tu\b/g,'electronic').replace(/\bghi ta\b/g,'guitar').replace(/\binstrumentals\b/g,'instrumental')
  .replace(/\bcolou?rs?\b/g,'mau').replace(/\b(?:drawing|ngoi ve|ve tranh)\b/g,'drawing');
export const noteTerms=(s:string)=>new Set(foldWords(s).split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>1&&!noise.has(w)));
// A shared final syllable after two different multi-word subjects is weak
// evidence (e.g. "hổ phách" vs "mấy phách"). Don't attach the whole fact
// automatically. An explicit phrase, topic or overview remains available.
export function noteTermOverlap(text:string,terms:ReadonlySet<string>){
  const fact=[...noteTerms(text)];
  const common=fact.filter(w=>terms.has(w));
  return common.length===1&&terms.size>=3&&fact.length>=3&&
    fact.at(-1)===common[0]&&[...terms].at(-1)===common[0]?0:common.length;
}
const musicRequest=/\b(?:music|songs?|listen|listening|playlist|mix|nhac|bai hat|bai nhac)\b/;
const musical=/\b(?:nhac|bai hat|music|artists?|singers?|bands?|jazz|classical|pop|rock|soul|bolero|edm|metal|hip hop|piano|instrumental|cello|violin|guitar|album|ca si|nghe si)\b/;
function matchingDjNotes(eligible:readonly AiDjMemoryNote[],query:string){
  const normalized=foldWords(query),terms=noteTerms(normalized);
  const generalMusic=musicRequest.test(normalized)&&!noteTerms(normalized
    .replace(/\b(?:playlist|mix|phu hop|hop gu|hop|gu|danh rieng|theo so thich|for me|recommend|suits me|suggestions)\b/g,' ')).size;
  const ranked=eligible.map((note,index)=>{
    const common=noteTermOverlap(note.text,terms);
    const standing=note.topic==='interaction_style'||note.topic==='accessibility_preference';
    // A genuinely open music request can use musical preferences, not the newest
    // general personal fact. A specific search with zero overlap does not take this path.
    const music=generalMusic&&(note.topic==='listening_preference'||
      (!note.topic && musical.test(foldWords(note.text))));
    return {note,index,score:common||music?common+1:standing?0:-1};
  }).filter(row=>row.score>=0);
  const priority=(n:AiDjMemoryNote)=>Math.max(n.updatedAt??0,n.confirmedAt??0);
  ranked.sort((a,b)=>b.score-a.score||priority(b.note)-priority(a.note)||a.index-b.index);
  // A standing rule is useful even when unrelated taste is not. Choose just the
  // most recently confirmed standing hint per kind on a non-matching request.
  const seen=new Set<AiDjMemoryNote['topic']>();
  return ranked.filter(({score,note})=>{
    if(score===0&&seen.has(note.topic))return false;
    seen.add(note.topic);return true;
  }).slice(0,5).map(r=>r.note);
}
