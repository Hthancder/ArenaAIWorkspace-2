// Durable storage for the DJ's memory notes. Shape and rules live in `memoryNotes.ts`.

import { aiDjStorageVersion, aiDjStorageCurrent, whileErasingAiDj } from './erasure';
import { appDurable } from '../storage/store';
import { normalizeMemoryNotes, type AiDjMemoryNote } from './memoryNotes';

const STORAGE_KEY = '@holysic/ai/ai_dj_memory_v1';

export async function loadAiDjMemoryNotes(): Promise<readonly AiDjMemoryNote[]> {
  const epoch = aiDjStorageVersion('notes');
  try {
    const result = await appDurable.read<unknown>(STORAGE_KEY, {
      fallback: [],
      validate: (value) => Array.isArray(value),
      backup: false,
    });
    return aiDjStorageCurrent('notes', epoch) ? normalizeMemoryNotes(result.value) : [];
  } catch {
    return [];
  }
}

export async function saveAiDjMemoryNotes(notes: readonly AiDjMemoryNote[], expected = aiDjStorageVersion('notes')): Promise<readonly AiDjMemoryNote[]> {
  if (!aiDjStorageCurrent('notes', expected)) throw new Error('Local AI data was reset');
  const bounded = normalizeMemoryNotes(notes);
  if (!(await appDurable.writeChecked(STORAGE_KEY, bounded))) throw new Error('Could not save DJ notes');
  return bounded;
}

export async function clearAiDjMemoryNotes(): Promise<void> {
  await whileErasingAiDj('notes', async () => {
    for (const key of [STORAGE_KEY + '::bak', STORAGE_KEY + '::corrupt', STORAGE_KEY]) {
      if (!(await appDurable.removeChecked(key))) throw new Error('Could not erase DJ notes');
    }
  });
}
