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

export interface AiDjMemoryNote {
  readonly id: string;
  readonly text: string;
  readonly createdAt: number;
  /** How many times the note has been included in a prompt, for the "was it useful" question. */
  readonly usedCount: number;
}

export const AI_DJ_MEMORY_MAX_NOTES = 20;
export const AI_DJ_MEMORY_MAX_NOTE_LENGTH = 160;
/** Total length of the memory block. Beyond this it stops helping and starts crowding. */
export const AI_DJ_MEMORY_BLOCK_MAX_CHARS = 900;

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,40}$/;

export function normalizeMemoryNote(value: unknown): AiDjMemoryNote | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === 'string' && ID_PATTERN.test(raw.id) ? raw.id : undefined;
  const text = typeof raw.text === 'string' ? raw.text.trim().replace(/\s+/g, ' ') : '';
  if (!id || !text || text.length > AI_DJ_MEMORY_MAX_NOTE_LENGTH) return undefined;
  const createdAt = Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : 0;
  const usedCount = Number.isFinite(raw.usedCount) ? Math.max(0, Math.floor(Number(raw.usedCount))) : 0;
  return Object.freeze({ id, text, createdAt, usedCount });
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

export function createMemoryNote(text: string, now = Date.now()): AiDjMemoryNote | undefined {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > AI_DJ_MEMORY_MAX_NOTE_LENGTH) return undefined;
  const id = `n${now.toString(36)}${Math.floor(Math.random() * 1_296).toString(36)}`;
  return Object.freeze({ id, text: cleaned, createdAt: now, usedCount: 0 });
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
  language: 'vi' | 'en' = 'en'
): readonly AiDjMemoryNote[] {
  const selected: AiDjMemoryNote[] = [];
  let length = memoryBlockHeader(language).length;
  for (const note of notes) {
    const cost = note.text.length + 3; // "- " and the newline
    if (length + cost > maxChars) break;
    selected.push(note);
    length += cost;
  }
  return Object.freeze(selected);
}
