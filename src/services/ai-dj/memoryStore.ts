// Durable storage for the DJ's memory notes. Shape and rules live in `memoryNotes.ts`.

import { appDurable } from '../storage/store';
import { normalizeMemoryNotes, type AiDjMemoryNote } from './memoryNotes';

const STORAGE_KEY = '@holysic/ai/ai_dj_memory_v1';

export async function loadAiDjMemoryNotes(): Promise<readonly AiDjMemoryNote[]> {
  try {
    const result = await appDurable.read<unknown>(STORAGE_KEY, {
      fallback: [],
      validate: (value) => Array.isArray(value),
      backup: false,
    });
    return normalizeMemoryNotes(result.value);
  } catch {
    return [];
  }
}

export async function saveAiDjMemoryNotes(notes: readonly AiDjMemoryNote[]): Promise<readonly AiDjMemoryNote[]> {
  const bounded = normalizeMemoryNotes(notes);
  try {
    await appDurable.writeChecked(STORAGE_KEY, bounded);
  } catch {
    // A note that fails to persist is annoying, not fatal; do not break the conversation for it.
  }
  return bounded;
}

export async function clearAiDjMemoryNotes(): Promise<void> {
  try {
    await appDurable.remove(STORAGE_KEY);
  } catch {
    // ignore
  }
}
