// What the DJ remembers about your taste, and how it gets into a prompt.
//
// This is deliberately not an inference engine: an earlier schema-validated, consent-gated inferred
// memory repository existed under `services/ai/memory/` and was deleted because no feature used it.
// What remains is the small, explicit, inspectable set of notes the person
// *chooses* to keep: "thích Ngọt", "không thích rap nhanh", "buổi tối hợp ballad".
//
// Design rules, because this is the part of an assistant that quietly becomes creepy:
//  1. A note is only written because the person asked for it. Nothing is inferred and stored here.
//  2. Every note is visible, editable and deletable — it is not hidden state.
//  3. It leaves the device only if memory sharing is explicitly enabled, and it is inserted as a
//     clearly-labelled block so the model can tell it from the person's own words.
//  4. It is bounded in count and length, and it is dropped entirely before history is trimmed: a
//     remembered preference is worth less than the sentence you just typed.
//
// This module is pure: storage lives in `memoryStore.ts`.

import { validNoteTopic, type NoteTopic } from './localNoteLookup';

export interface AiDjMemoryNote {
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
  const requestedFor=id.startsWith('nauto-') && raw.autoLocalOnly===true &&
    typeof raw.requestedFor==='string' && /^[0-9a-f]{64}$/.test(raw.requestedFor)?raw.requestedFor:undefined;
  return Object.freeze({ id, text, createdAt, ...(requestedFor?{requestedFor}:{}), ...(validNoteTopic(raw.topic)?{topic:raw.topic}:{}), ...(raw.autoLocalOnly===true||id.startsWith('nauto-')?{autoLocalOnly:true as const}:{}), ...(revision ? {revision} : {}), ...(updatedAt !== undefined ? {updatedAt} : {}), usedCount });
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
  return !!a && !!b && a.id === b.id && a.topic===b.topic && a.requestedFor===b.requestedFor && a.autoLocalOnly===b.autoLocalOnly && a.text === b.text && a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt && a.usedCount === b.usedCount && a.revision === b.revision;
}

export function createMemoryNote(text: string, now = Date.now()): AiDjMemoryNote | undefined {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > AI_DJ_MEMORY_MAX_NOTE_LENGTH) return undefined;
  const id = 'n' + newAiDjNoteRevision().replace(/-/g, '').slice(0, 40);
  return Object.freeze({ id, text: cleaned, createdAt: now, usedCount: 0 });
}

/** Change the content of the same note. An unchanged edit does not rewrite its history. */
export function editAiDjMemoryNote(note: AiDjMemoryNote, value: string, now = Date.now()): AiDjMemoryNote | undefined {
  const existing = normalizeMemoryNote(note);
  const text = value.trim().replace(/\s+/g, ' ');
  if (!existing || !text || text.length > AI_DJ_MEMORY_MAX_NOTE_LENGTH || !validDate(now)) return undefined;
  if (text === existing.text) return existing;
  const {topic:_oldTopic,requestedFor:_oldRelease,...rest}=existing; // Editing its meaning invalidates the previous classification.
  return Object.freeze({ ...rest, text, updatedAt: Math.max(existing.createdAt, existing.updatedAt ?? 0, now) });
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
    if(note.autoLocalOnly)continue;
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
  query = ''
): readonly AiDjMemoryNote[] {
  const selected: AiDjMemoryNote[] = [];
  let length = memoryBlockHeader(language).length;
  // The user already granted this receiver access to manual/reviewed notes. If there is
  // positive task evidence, do not fill the remaining window with unrelated personal notes.
  // Standing response/accessibility preferences can apply to any task; no label is inferred.
  // With no lexical signal preserve the existing bounded, newest-first general recommendations.
  const generic = new Set('a an the for and or to i my me like prefer really music song songs listen listening want please find play nhac bai hat nghe thich toi minh cho tim hay giup mot voi cua cac nhe khi luc dang buoi nao nhung gi goi y can nen nhu the trong cung thuong that please some suggest when while should would'.split(' '));
  const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase().replace(/đ/g, 'd')
    // Equivalent musical terms only, not guesses about someone's personality or mood.
    .replace(/\bkhong loi\b/g, 'instrumental').replace(/\bco dien\b/g, 'classical')
    .replace(/\bdien tu\b/g, 'electronic').replace(/\bghi ta\b/g, 'guitar').replace(/\binstrumentals\b/g, 'instrumental')
    .split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !generic.has(w));
  const terms = new Set(words(query));
  // Filter before scoring: a device-only note must not affect what is sent even indirectly.
  const eligible=notes.filter(note=>!note.autoLocalOnly);
  const scored=eligible.map((note,index)=>({note,index,score:[...new Set(words(note.text))].filter(w=>terms.has(w)).length}));
  const matched=scored.some(row=>row.score>0);
  const ranked=matched?scored.filter(r=>r.score>0||r.note.topic==='interaction_style'||r.note.topic==='accessibility_preference')
    .sort((a,b)=>b.score-a.score||a.index-b.index).map(r=>r.note):eligible;
  for (const note of ranked) {
    if(note.autoLocalOnly)continue;
    const cost = note.text.length + 3; // "- " and the newline
    if (length + cost > maxChars) continue;
    selected.push(note);
    length += cost;
  }
  return Object.freeze(selected);
}
