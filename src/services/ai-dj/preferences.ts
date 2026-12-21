import { clearDjRoles } from './roleStore';
import { appDurable } from '../storage/store';
import { makeAiServiceError } from '../ai/runtime/errors';
import {
  AI_DJ_DEFAULT_SYSTEM_PROMPT,
  AI_DJ_DEFAULT_TIMEOUT_SECONDS,
  AI_DJ_MAX_TIMEOUT_SECONDS,
  AI_DJ_MIN_TIMEOUT_SECONDS,
} from './intent';

const STORAGE_KEY = '@holysic/ai/ai_dj_preferences_v1';
// Defined in `intent.ts` (no storage imports, so tests can reach them) and re-exported here so
// every existing importer keeps working.
export {
  AI_DJ_DEFAULT_TIMEOUT_SECONDS,
  AI_DJ_MAX_TIMEOUT_SECONDS,
  AI_DJ_MIN_TIMEOUT_SECONDS,
  AI_DJ_TIMEOUT_CHOICES,
} from './intent';

export interface AiDjPreferences {
  /** Set only when the person explicitly saves a timeout without the legacy 120-second cap. */
  readonly exactChatTimeout?: true;
  readonly systemPrompt: string;
  readonly timeoutSeconds: number;
  readonly temperature: number;
}

export const DEFAULT_AI_DJ_PREFERENCES: AiDjPreferences = Object.freeze({
  systemPrompt: AI_DJ_DEFAULT_SYSTEM_PROMPT,
  timeoutSeconds: AI_DJ_DEFAULT_TIMEOUT_SECONDS,
  temperature: 0.2,
});

function normalize(value: unknown): AiDjPreferences | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const timeoutSeconds = raw.timeoutSeconds;
  const systemPrompt = raw.systemPrompt;
  const temperature = raw.temperature ?? DEFAULT_AI_DJ_PREFERENCES.temperature;
  if (typeof timeoutSeconds !== 'number' || !Number.isInteger(timeoutSeconds) ||
      timeoutSeconds < AI_DJ_MIN_TIMEOUT_SECONDS || timeoutSeconds > AI_DJ_MAX_TIMEOUT_SECONDS ||
      typeof systemPrompt !== 'string' || systemPrompt.length > 4_000 ||
      typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 1) return undefined;
  return Object.freeze({ systemPrompt, timeoutSeconds, temperature, ...(raw.exactChatTimeout === true ? {exactChatTimeout: true as const} : {}) });
}

// Older versions capped Chat at 120 s, even if the same preference configured longer Composer steps.
// Older settings keep their effective interval until the listener explicitly edits the field.
export function effectiveChatTimeoutSeconds(p: Pick<AiDjPreferences, 'timeoutSeconds'|'exactChatTimeout'>): number {
  return p.exactChatTimeout ? p.timeoutSeconds : Math.min(p.timeoutSeconds, 120);
}

export async function loadAiDjPreferences(): Promise<AiDjPreferences> {
  const result = await appDurable.read(STORAGE_KEY, {
    fallback: DEFAULT_AI_DJ_PREFERENCES,
    validate: (value) => !!normalize(value),
    backup: true,
  });
  return normalize(result.value) || DEFAULT_AI_DJ_PREFERENCES;
}

export async function saveAiDjPreferences(value: AiDjPreferences): Promise<AiDjPreferences> {
  const normalized = normalize(value);
  if (!normalized) throw makeAiServiceError('storage_error');
  if (!(await appDurable.writeChecked(STORAGE_KEY, normalized))) throw makeAiServiceError('storage_error');
  return normalized;
}

/**
 * Back to the defaults, for "Reset AI settings".
 *
 * Deliberately writes the defaults instead of removing the key: a removed key and a saved default
 * look the same on the next read, but only one of them can fail in a way worth reporting. The
 * prompt, timeout and temperature go back too — a reset that keeps a custom system prompt would be
 * a reset that leaves the most personal text on the device.
 */
export async function resetAiDjPreferences(): Promise<AiDjPreferences> {
  await clearDjRoles();
  return saveAiDjPreferences(DEFAULT_AI_DJ_PREFERENCES);
}
