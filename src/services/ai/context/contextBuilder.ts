import { AiDataCategory, AiJsonValue, ProviderMessage } from '../contracts/types';
import { isPlainRecord, utf8ByteLength, validateJsonValue } from '../contracts/validation';
import { makeAiServiceError } from '../runtime/errors';

const CATEGORIES = new Set<AiDataCategory>([
  'prompt', 'local_preference', 'memory', 'catalogue_query', 'catalogue_result', 'library', 'listening_history', 'diagnostics',
]);
const SECRET_KEY_PARTS = ['authorization', 'auth', 'password', 'passwd', 'secret', 'token', 'credential', 'apikey', 'api_key', 'cookie', 'header'];

export interface AiContextField {
  readonly key: string;
  readonly category: AiDataCategory;
  readonly value: unknown;
}

export interface AiContextPolicy {
  readonly allowedLocalCategories: readonly AiDataCategory[];
  readonly remoteCategories: readonly AiDataCategory[];
  /** Current user consent for this provider/feature pair, independent from local personalization. */
  readonly consentedRemoteCategories: readonly AiDataCategory[];
  readonly maxBytes: number;
}

export interface AiBuiltContext {
  readonly local: Readonly<Record<string, AiJsonValue>>;
  readonly remoteMessage?: ProviderMessage;
  readonly remoteCategories: readonly AiDataCategory[];
  readonly redactedFieldCount: number;
}

function isSecretKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return SECRET_KEY_PARTS.some((part) => normalized.includes(part.replace('_', '')));
}

function readField(raw: unknown): AiContextField | undefined {
  try {
    if (!isPlainRecord(raw)) return undefined;
    const key = Object.getOwnPropertyDescriptor(raw, 'key');
    const category = Object.getOwnPropertyDescriptor(raw, 'category');
    const value = Object.getOwnPropertyDescriptor(raw, 'value');
    if (
      !key || !key.enumerable || !('value' in key) ||
      !category || !category.enumerable || !('value' in category) ||
      !value || !value.enumerable || !('value' in value)
    ) return undefined;
    return { key: key.value, category: category.value, value: value.value } as AiContextField;
  } catch {
    return undefined;
  }
}

function freezeJson<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) freezeJson(child);
    Object.freeze(value);
  }
  return value;
}

function stripSecretFields(value: AiJsonValue): { value: AiJsonValue; redacted: number } {
  if (Array.isArray(value)) {
    let redacted = 0;
    const next = value.map((item) => {
      const result = stripSecretFields(item);
      redacted += result.redacted;
      return result.value;
    });
    return { value: next, redacted };
  }
  if (!isPlainRecord(value)) return { value, redacted: 0 };
  let redacted = 0;
  const next: Record<string, AiJsonValue> = Object.create(null);
  for (const [key, child] of Object.entries(value)) {
    if (isSecretKey(key)) {
      redacted++;
      continue;
    }
    const safeChild = stripSecretFields(child);
    redacted += safeChild.redacted;
    next[key] = safeChild.value;
  }
  return { value: next, redacted };
}

function safeCategoryList(values: readonly AiDataCategory[]): Set<AiDataCategory> {
  if (!Array.isArray(values) || values.length > CATEGORIES.size || values.some((value) => !CATEGORIES.has(value))) {
    throw makeAiServiceError('policy_rejected');
  }
  return new Set(values);
}

function validateContextSize(value: Record<string, AiJsonValue>, maxBytes: number): Record<string, AiJsonValue> {
  const safe = validateJsonValue(value, {
    maxDepth: 16,
    maxNodes: 6_000,
    maxStringBytes: maxBytes,
    maxTotalBytes: maxBytes,
    maxArrayLength: 2_000,
    maxObjectKeys: 2_000,
  });
  if (!safe.ok || !isPlainRecord(safe.value)) throw makeAiServiceError('policy_rejected');
  let bytes: number;
  try {
    bytes = utf8ByteLength(JSON.stringify(safe.value));
  } catch {
    throw makeAiServiceError('policy_rejected');
  }
  if (bytes > maxBytes) throw makeAiServiceError('policy_rejected');
  return safe.value as Record<string, AiJsonValue>;
}

/** Builds detached, bounded context views; only the remote view is serialized for provider use. */
export function buildAiContext(fields: readonly AiContextField[], policy: AiContextPolicy): AiBuiltContext {
  if (
    !Array.isArray(fields) || fields.length > 200 ||
    !Number.isSafeInteger(policy.maxBytes) || policy.maxBytes < 1 || policy.maxBytes > 1_000_000
  ) throw makeAiServiceError('policy_rejected');
  const localAllowed = safeCategoryList(policy.allowedLocalCategories);
  const remoteAllowed = safeCategoryList(policy.remoteCategories);
  const consented = safeCategoryList(policy.consentedRemoteCategories);
  const seen = new Set<string>();
  const local: Record<string, AiJsonValue> = Object.create(null);
  const remote: Record<string, AiJsonValue> = Object.create(null);
  const remoteCategories = new Set<AiDataCategory>();
  let redactedFieldCount = 0;
  let localBytes = 2;
  let remoteBytes = 2;

  for (const rawField of fields) {
    const field = readField(rawField);
    if (
      !field || typeof field.key !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(field.key) ||
      !CATEGORIES.has(field.category) || seen.has(field.key)
    ) throw makeAiServiceError('policy_rejected');
    seen.add(field.key);
    if (isSecretKey(field.key)) {
      redactedFieldCount++;
      continue;
    }
    const localIncluded = localAllowed.has(field.category);
    const remoteIncluded = remoteAllowed.has(field.category) && consented.has(field.category);
    if (!localIncluded && !remoteIncluded) continue;
    const fieldByteLimit = Math.min(policy.maxBytes, 256_000);
    const safe = validateJsonValue(field.value, {
      maxDepth: 16,
      maxNodes: 2_000,
      maxStringBytes: fieldByteLimit,
      maxTotalBytes: fieldByteLimit,
      maxArrayLength: 2_000,
      maxObjectKeys: 2_000,
    });
    if (!safe.ok) throw makeAiServiceError('policy_rejected');
    const redacted = stripSecretFields(safe.value);
    redactedFieldCount += redacted.redacted;
    const fieldBytes = utf8ByteLength(field.key) + utf8ByteLength(JSON.stringify(redacted.value)) + 3;
    if (localIncluded) {
      localBytes += fieldBytes;
      if (localBytes > policy.maxBytes) throw makeAiServiceError('policy_rejected');
      local[field.key] = redacted.value;
    }
    if (remoteIncluded) {
      remoteBytes += fieldBytes;
      if (remoteBytes > policy.maxBytes) throw makeAiServiceError('policy_rejected');
      remote[field.key] = redacted.value;
      remoteCategories.add(field.category);
    }
  }

  const safeLocal = validateContextSize(local, policy.maxBytes);
  const safeRemote = validateContextSize(remote, policy.maxBytes);
  const remoteMessage = Object.keys(safeRemote).length
    ? Object.freeze({ role: 'developer' as const, content: JSON.stringify(safeRemote) })
    : undefined;
  return Object.freeze({
    local: freezeJson(safeLocal),
    ...(remoteMessage ? { remoteMessage } : {}),
    remoteCategories: Object.freeze([...remoteCategories]),
    redactedFieldCount,
  });
}
