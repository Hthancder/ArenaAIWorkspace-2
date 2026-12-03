import { AiFeatureId, AiJsonValue, RuntimeSchema } from '../contracts/types';
import { makeAiServiceError } from '../runtime/errors';
import { AiDurableStore } from '../contracts/storage';
import { validateJsonValue } from '../contracts/validation';

export type AiMemorySource = 'user' | 'user_confirmed_inference';

export interface AiMemoryRecord {
  readonly id: string;
  readonly schemaVersion: number;
  readonly namespace: string;
  readonly value: AiJsonValue;
  readonly source: AiMemorySource;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly lastConfirmedAt?: number;
  readonly expiresAt?: number;
  readonly enabled: boolean;
}

interface MemoryEnvelope {
  version: 1;
  records: AiMemoryRecord[];
}

export interface AiMemoryNamespace<T = unknown> {
  readonly id: string;
  readonly schema: RuntimeSchema<T>;
  readonly maxValueBytes?: number;
}

export interface AiMemoryAccess {
  readonly featureId: AiFeatureId;
  readonly allowedNamespaces: readonly string[];
}

export interface AiMemoryRuntimePolicy {
  readonly useLocally: boolean;
  readonly shareWithProvider: boolean;
  /** True only after current provider/feature consent includes the `memory` category. */
  readonly remoteMemoryConsent: boolean;
}

const STORAGE_KEY = '@holysic/ai/memory_v1';
const MAX_RECORDS = 500;
const DEFAULT_VALUE_BYTES = 16_384;
const ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const EMPTY: MemoryEnvelope = { version: 1, records: [] };

function isEnvelope(value: unknown): value is MemoryEnvelope {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    (value as any).version === 1 && Array.isArray((value as any).records);
}

function freezeJson<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) freezeJson(child);
    Object.freeze(value);
  }
  return value;
}

function finiteTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parseNamespaceValue<T>(definition: AiMemoryNamespace<T>, value: unknown): AiJsonValue | undefined {
  try {
    const parsed = definition.schema.parse(value);
    if (!parsed.ok) return undefined;
    const safe = validateJsonValue(parsed.value, {
      maxDepth: 12,
      maxNodes: 2_000,
      maxStringBytes: definition.maxValueBytes ?? DEFAULT_VALUE_BYTES,
      maxTotalBytes: definition.maxValueBytes ?? DEFAULT_VALUE_BYTES,
      maxArrayLength: 500,
      maxObjectKeys: 500,
    });
    if (!safe.ok) return undefined;
    return safe.value;
  } catch {
    return undefined;
  }
}

/** Local, feature-scoped and provenance-preserving memory CRUD. No model or feature gets storage access. */
export class AiMemoryRepository {
  private readonly namespaces = new Map<string, AiMemoryNamespace>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly storage: AiDurableStore,
    namespaces: readonly AiMemoryNamespace[],
    private readonly now: () => number = Date.now,
    private readonly createId: () => string = () => `memory-${Math.random().toString(36).slice(2, 14)}`,
    private readonly getRuntimePolicy: () => AiMemoryRuntimePolicy | Promise<AiMemoryRuntimePolicy> = () => ({
      useLocally: false,
      shareWithProvider: false,
      remoteMemoryConsent: false,
    })
  ) {
    for (const namespace of namespaces) {
      if (
        !ID_PATTERN.test(namespace.id) ||
        this.namespaces.has(namespace.id) ||
        !namespace.schema ||
        typeof namespace.schema.parse !== 'function' ||
        !ID_PATTERN.test(namespace.schema.id) ||
        !Number.isSafeInteger(namespace.schema.version) ||
        namespace.schema.version < 1 ||
        (namespace.maxValueBytes !== undefined &&
          (!Number.isSafeInteger(namespace.maxValueBytes) || namespace.maxValueBytes < 1 || namespace.maxValueBytes > 1_000_000))
      ) {
        throw new TypeError('Invalid or duplicate AI memory namespace');
      }
      this.namespaces.set(namespace.id, namespace);
    }
  }

  private async runtimePolicy(): Promise<AiMemoryRuntimePolicy> {
    try {
      const policy = await this.getRuntimePolicy();
      return {
        useLocally: policy?.useLocally === true,
        shareWithProvider: policy?.shareWithProvider === true,
        remoteMemoryConsent: policy?.remoteMemoryConsent === true,
      };
    } catch {
      return { useLocally: false, shareWithProvider: false, remoteMemoryConsent: false };
    }
  }

  private assertAccess(access: AiMemoryAccess, namespace: string): AiMemoryNamespace {
    if (!ID_PATTERN.test(access.featureId) || !access.allowedNamespaces.includes(namespace)) {
      throw new Error('AI memory access denied');
    }
    const definition = this.namespaces.get(namespace);
    if (!definition) throw new Error('AI memory namespace is not registered');
    return definition;
  }

  private async readEnvelope(): Promise<{ envelope: MemoryEnvelope; writable: boolean }> {
    try {
      const result = await this.storage.read(STORAGE_KEY, {
        fallback: EMPTY,
        validate: isEnvelope,
        backup: true,
      });
      let writable = result.source !== 'unreadable' && result.source !== 'fallback';
      if (!isEnvelope(result.value)) return { envelope: { version: 1, records: [] }, writable: false };
      const records: AiMemoryRecord[] = [];
      const ids = new Set<string>();
      if (result.value.records.length > MAX_RECORDS) writable = false;
      for (const raw of result.value.records.slice(0, MAX_RECORDS)) {
        const normalized = this.normalizeRecord(raw);
        if (!normalized || ids.has(normalized.id)) {
          writable = false;
          continue;
        }
        ids.add(normalized.id);
        records.push(normalized);
      }
      return { envelope: { version: 1, records }, writable };
    } catch {
      // Memory is optional for reads, but never overwrite data after a storage read failure.
      return { envelope: { version: 1, records: [] }, writable: false };
    }
  }

  private normalizeRecord(raw: unknown): AiMemoryRecord | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const item = raw as Record<string, unknown>;
    if (
      typeof item.id !== 'string' || !/^memory-[a-z0-9-]{4,40}$/.test(item.id) ||
      typeof item.namespace !== 'string' || !ID_PATTERN.test(item.namespace) ||
      item.schemaVersion !== this.namespaces.get(item.namespace)?.schema.version ||
      (item.source !== 'user' && item.source !== 'user_confirmed_inference') ||
      !finiteTimestamp(item.createdAt) || !finiteTimestamp(item.updatedAt) ||
      item.updatedAt < item.createdAt || typeof item.enabled !== 'boolean' ||
      (item.lastConfirmedAt !== undefined &&
        (!finiteTimestamp(item.lastConfirmedAt) || item.lastConfirmedAt < item.createdAt || item.lastConfirmedAt > item.updatedAt)) ||
      (item.source === 'user_confirmed_inference' && item.lastConfirmedAt === undefined) ||
      (item.expiresAt !== undefined && (!finiteTimestamp(item.expiresAt) || item.expiresAt <= item.createdAt))
    ) return undefined;
    const definition = this.namespaces.get(item.namespace);
    if (!definition) return undefined;
    const value = parseNamespaceValue(definition, item.value);
    if (value === undefined) return undefined;
    return Object.freeze({
      id: item.id,
      namespace: item.namespace,
      schemaVersion: definition.schema.version,
      value: freezeJson(value),
      source: item.source,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      ...(item.lastConfirmedAt === undefined ? {} : { lastConfirmedAt: item.lastConfirmedAt as number }),
      ...(item.expiresAt === undefined ? {} : { expiresAt: item.expiresAt as number }),
      enabled: item.enabled,
    });
  }

  private readQueued<T>(read: () => Promise<T>): Promise<T> {
    const operation = this.queue.then(read);
    this.queue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  private transact<T>(
    mutate: (records: AiMemoryRecord[]) => { records: AiMemoryRecord[]; result: T; write?: boolean }
  ): Promise<T> {
    const operation = this.queue.then(async () => {
      const current = await this.readEnvelope();
      if (!current.writable) throw makeAiServiceError('storage_error');
      const mutation = mutate(current.envelope.records);
      if (mutation.records.length > MAX_RECORDS) throw new TypeError('AI memory record limit reached');
      if (mutation.write !== false) {
        try {
          const envelope = { version: 1, records: mutation.records };
          if (this.storage.writeChecked) {
            if (!(await this.storage.writeChecked(STORAGE_KEY, envelope))) throw makeAiServiceError('storage_error');
          } else {
            await this.storage.write(STORAGE_KEY, envelope);
          }
        } catch {
          throw makeAiServiceError('storage_error');
        }
      }
      return mutation.result;
    });
    this.queue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  async listForManagement(access: AiMemoryAccess, options: { includeDisabled?: boolean } = {}): Promise<AiMemoryRecord[]> {
    const allowed = new Set(access.allowedNamespaces);
    for (const namespace of allowed) this.assertAccess(access, namespace);
    return this.readQueued(async () => {
      const { envelope: { records } } = await this.readEnvelope();
      const now = this.now();
      return records.filter((record) =>
        allowed.has(record.namespace) &&
        (options.includeDisabled === true || record.enabled) &&
        (record.expiresAt === undefined || record.expiresAt > now)
      );
    });
  }

  /** Feature-facing local read; disabled by default and gated by app-owned settings. */
  async readForFeature(access: AiMemoryAccess, namespace: string): Promise<readonly AiMemoryRecord[]> {
    this.assertAccess(access, namespace);
    const policy = await this.runtimePolicy();
    if (!policy.useLocally) return [];
    return (await this.listForManagement(access)).filter((record) => record.namespace === namespace);
  }

  async getForManagement(access: AiMemoryAccess, id: string): Promise<AiMemoryRecord | undefined> {
    return this.readQueued(async () => {
      const record = (await this.readEnvelope()).envelope.records.find((item) => item.id === id);
      if (!record || !access.allowedNamespaces.includes(record.namespace)) return undefined;
      this.assertAccess(access, record.namespace);
      if (record.expiresAt !== undefined && record.expiresAt <= this.now()) return undefined;
      return record;
    });
  }

  async save<T>(input: {
    access: AiMemoryAccess;
    namespace: string;
    value: T;
    source: AiMemorySource;
    confirmed?: boolean;
    expiresAt?: number;
  }): Promise<AiMemoryRecord> {
    const definition = this.assertAccess(input.access, input.namespace);
    if (input.source !== 'user' && input.source !== 'user_confirmed_inference') {
      throw new TypeError('Unsupported AI memory provenance');
    }
    if (input.source === 'user_confirmed_inference' && input.confirmed !== true) {
      throw new Error('Inferred AI memory requires explicit user confirmation');
    }
    const value = parseNamespaceValue(definition, input.value);
    if (value === undefined) throw new TypeError('AI memory value failed its registered schema or size limit');
    const id = this.createId();
    if (!/^memory-[a-z0-9-]{4,40}$/.test(id)) throw new TypeError('AI memory ID generator returned an invalid ID');
    return this.transact((records) => {
      const now = this.now();
      if (!finiteTimestamp(now)) throw new TypeError('AI memory clock returned an invalid timestamp');
      if (input.expiresAt !== undefined && (!finiteTimestamp(input.expiresAt) || input.expiresAt <= now)) {
        throw new TypeError('AI memory expiry must be a future timestamp');
      }
      if (records.some((current) => current.id === id)) throw new TypeError('Duplicate AI memory ID');
      const record: AiMemoryRecord = Object.freeze({
        id,
        schemaVersion: definition.schema.version,
        namespace: input.namespace,
        value: freezeJson(value),
        source: input.source,
        createdAt: now,
        updatedAt: now,
        ...(input.source === 'user_confirmed_inference' ? { lastConfirmedAt: now } : {}),
        ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
        enabled: true,
      });
      return {
        records: [...records.filter((current) => current.expiresAt === undefined || current.expiresAt > now), record],
        result: record,
      };
    });
  }

  async setEnabled(access: AiMemoryAccess, id: string, enabled: boolean): Promise<boolean> {
    if (typeof enabled !== 'boolean') throw new TypeError('AI memory enabled state must be boolean');
    return this.transact((records) => {
      const index = records.findIndex((item) => item.id === id && access.allowedNamespaces.includes(item.namespace));
      if (index < 0) return { records, result: false, write: false };
      this.assertAccess(access, records[index].namespace);
      const now = this.now();
      if (!finiteTimestamp(now)) throw new TypeError('AI memory clock returned an invalid timestamp');
      if (records[index].expiresAt !== undefined && records[index].expiresAt <= now) {
        return { records, result: false, write: false };
      }
      const next = [...records];
      next[index] = Object.freeze({ ...records[index], enabled, updatedAt: now });
      return { records: next, result: true };
    });
  }

  async delete(access: AiMemoryAccess, id: string): Promise<boolean> {
    return this.transact((records) => {
      const current = records.find((item) => item.id === id && access.allowedNamespaces.includes(item.namespace));
      if (!current) return { records, result: false, write: false };
      this.assertAccess(access, current.namespace);
      return { records: records.filter((item) => item.id !== id), result: true };
    });
  }

  async updateRecord<T>(input: {
    access: AiMemoryAccess;
    id: string;
    value: T;
    expiresAt?: number | null;
    confirmed?: boolean;
  }): Promise<AiMemoryRecord | undefined> {
    return this.transact((records) => {
      const index = records.findIndex((item) => item.id === input.id && input.access.allowedNamespaces.includes(item.namespace));
      if (index < 0) return { records, result: undefined, write: false };
      const current = records[index];
      const definition = this.assertAccess(input.access, current.namespace);
      if (current.source === 'user_confirmed_inference' && input.confirmed !== true) {
        throw new Error('Updating inferred AI memory requires explicit user confirmation');
      }
      const value = parseNamespaceValue(definition, input.value);
      if (value === undefined) throw new TypeError('AI memory value failed its registered schema or size limit');
      const now = this.now();
      if (!finiteTimestamp(now)) throw new TypeError('AI memory clock returned an invalid timestamp');
      if (current.expiresAt !== undefined && current.expiresAt <= now) {
        return { records, result: undefined, write: false };
      }
      if (input.expiresAt !== undefined && input.expiresAt !== null &&
        (!finiteTimestamp(input.expiresAt) || input.expiresAt <= now)) {
        throw new TypeError('AI memory expiry must be a future timestamp');
      }
      const updated: AiMemoryRecord = Object.freeze({
        ...current,
        value: freezeJson(value),
        updatedAt: now,
        ...(input.expiresAt === undefined ? {} : input.expiresAt === null ? { expiresAt: undefined } : { expiresAt: input.expiresAt }),
        ...(current.source === 'user_confirmed_inference' ? { lastConfirmedAt: now } : {}),
      });
      const next = [...records];
      next[index] = updated;
      return { records: next, result: updated };
    });
  }

  async clearAll(): Promise<void> {
    const operation = this.queue.then(async () => {
      try {
        // The durable layer keeps a backup; remove it too so cleared memories cannot resurrect.
        const keys = [`${STORAGE_KEY}::bak`, `${STORAGE_KEY}::corrupt`, STORAGE_KEY];
        for (const key of keys) {
          if (this.storage.removeChecked) {
            if (!(await this.storage.removeChecked(key))) throw new Error('remove failed');
          } else {
            await this.storage.remove(key);
          }
        }
      } catch {
        throw makeAiServiceError('storage_error');
      }
    });
    this.queue = operation.then(() => undefined, () => undefined);
    await operation;
  }

  /** Explicit user-initiated export: scoped memory records only, never transcripts or credentials. */
  async exportJson(access: AiMemoryAccess): Promise<string> {
    const exportedAt = this.now();
    if (!finiteTimestamp(exportedAt)) throw new TypeError('AI memory clock returned an invalid timestamp');
    const records = await this.listForManagement(access, { includeDisabled: true });
    return JSON.stringify({ format: 'holysic-ai-memory-v1', exportedAt, records }, null, 2);
  }

  /** Remote inclusion requires both app settings and the current memory-category consent. */
  async getRemoteContext(access: AiMemoryAccess, namespace: string): Promise<readonly AiMemoryRecord[]> {
    this.assertAccess(access, namespace);
    const policy = await this.runtimePolicy();
    if (!policy.useLocally || !policy.shareWithProvider || !policy.remoteMemoryConsent) return [];
    return (await this.listForManagement(access)).filter((record) => record.namespace === namespace);
  }
}
