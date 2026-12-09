// Durable storage for DJ conversations. Shape and rules live in `sessions.ts`.
//
// One key holds all sessions: they are small, they are read together (the list), and splitting them
// would mean a partial write could leave the list and the content disagreeing.

import { appDurable } from '../storage/store';
import {
  AI_DJ_LEGACY_CONVERSATION_KEY,
  adoptLegacyConversation,
  normalizeSessions,
  pruneSessions,
  reportPrunedSessions,
  type AiDjSession,
} from './sessions';

const STORAGE_KEY = '@holysic/ai/ai_dj_sessions_v1';

/**
 * The transcript from before conversations existed, once.
 *
 * Read, folded into the session list and then removed: keeping it would mean the same text lives in
 * two places and "delete this conversation" would only delete one of them.
 */
async function adoptLegacyInto(sessions: readonly AiDjSession[]): Promise<readonly AiDjSession[]> {
  let legacy: unknown;
  try {
    const result = await appDurable.read<unknown>(AI_DJ_LEGACY_CONVERSATION_KEY, {
      fallback: undefined,
      validate: (value) => value === undefined || Array.isArray(value),
      backup: false,
    });
    legacy = result.value;
  } catch {
    return sessions;
  }
  if (legacy === undefined) return sessions;
  const adopted = adoptLegacyConversation(legacy);
  const next = adopted ? normalizeSessions([adopted, ...sessions]) : sessions;
  try {
    if (adopted) await appDurable.writeChecked(STORAGE_KEY, next);
    await appDurable.remove(AI_DJ_LEGACY_CONVERSATION_KEY);
  } catch {
    // Either write can fail on a full or locked device. The adopted session has a fixed id, so the
    // next open folds the same text in again instead of creating a second copy — and if the old key
    // could not be removed, the text is at least visible and deletable rather than hidden.
  }
  return next;
}

export async function loadAiDjSessions(): Promise<readonly AiDjSession[]> {
  try {
    const result = await appDurable.read<unknown>(STORAGE_KEY, {
      fallback: [],
      validate: (value) => Array.isArray(value),
      backup: false,
    });
    const normalized = normalizeSessions(result.value);
    const { kept, dropped } = pruneSessions(normalized);
    // Write the pruned list back, or the text stays in storage while being invisible to the app —
    // which is the worst of both: the person thinks it is gone and it is not.
    if (dropped > 0) {
      reportPrunedSessions(dropped);
      await appDurable.writeChecked(STORAGE_KEY, kept);
    }
    return await adoptLegacyInto(kept);
  } catch {
    return [];
  }
}

export async function saveAiDjSessions(sessions: readonly AiDjSession[]): Promise<void> {
  try {
    await appDurable.writeChecked(STORAGE_KEY, normalizeSessions(sessions));
  } catch {
    // A lost session list is survivable; breaking the chat in progress is not.
  }
}

export async function clearAiDjSessions(): Promise<void> {
  try {
    await appDurable.remove(STORAGE_KEY);
  } catch {
    // ignore
  }
}
