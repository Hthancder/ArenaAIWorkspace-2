import { AiDataCategory, AiToolDefinition, AiToolId } from '../contracts/types';
import { isPlainRecord, validateJsonValue } from '../contracts/validation';

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const CATEGORIES = new Set<AiDataCategory>([
  'prompt', 'local_preference', 'listener_profile', 'requested_memory', 'playback_status', 'memory', 'catalogue_query', 'web_query', 'web_page', 'web_result', 'playback_context', 'catalogue_result', 'library', 'listening_history', 'music_details', 'diagnostics',
]);

function assertSchema(schema: { id: string; version: number; parse: unknown }, path: string): void {
  if (
    !schema || typeof schema !== 'object' || !ID.test(schema.id) ||
    !Number.isSafeInteger(schema.version) || schema.version < 1 || typeof schema.parse !== 'function'
  ) throw new TypeError(`${path} is invalid`);
}

function assertCategoryArray(values: readonly AiDataCategory[], path: string): void {
  if (!Array.isArray(values) || values.length > CATEGORIES.size) throw new TypeError(`${path} is invalid`);
  const seen = new Set<AiDataCategory>();
  for (const category of values) {
    if (!CATEGORIES.has(category) || seen.has(category)) throw new TypeError(`${path} has an invalid or duplicate category`);
    seen.add(category);
  }
}

function freezeJson<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) freezeJson(child);
    Object.freeze(value);
  }
  return value;
}

function validateTool(tool: AiToolDefinition): void {
  if (!tool || typeof tool !== 'object' || !ID.test(tool.id)) throw new TypeError('Invalid AI tool ID');
  if (!Number.isSafeInteger(tool.version) || tool.version < 1 || tool.version > 1_000_000) {
    throw new TypeError(`${tool.id} has an invalid version`);
  }
  if (typeof tool.description !== 'string' || tool.description.trim().length < 1 || tool.description.length > 500) {
    throw new TypeError(`${tool.id} has an invalid description`);
  }
  if (!['read_local', 'network_read', 'propose_write', 'confirmed_write'].includes(tool.permission)) {
    throw new TypeError(`${tool.id} has an invalid permission`);
  }
  assertSchema(tool.argsSchema, `${tool.id} argument schema`);
  assertSchema(tool.resultSchema, `${tool.id} result schema`);
  const providerSchema = validateJsonValue(tool.argsSchema.jsonSchema, {
    maxDepth: 16,
    maxNodes: 5_000,
    maxStringBytes: 256_000,
    maxTotalBytes: 256_000,
    maxArrayLength: 2_000,
    maxObjectKeys: 2_000,
  });
  if (!providerSchema.ok || !isPlainRecord(providerSchema.value)) {
    throw new TypeError(`${tool.id} must register a bounded provider argument JSON Schema`);
  }
  if (typeof tool.execute !== 'function') throw new TypeError(`${tool.id} has no handler`);
  if (!Number.isSafeInteger(tool.timeoutMs) || tool.timeoutMs < 1 || tool.timeoutMs > 3_600_000) {
    throw new TypeError(`${tool.id} has an invalid timeout`);
  }
  if (!Number.isSafeInteger(tool.maxCallsPerRequest) || tool.maxCallsPerRequest < 1 || tool.maxCallsPerRequest > 100) {
    throw new TypeError(`${tool.id} has an invalid per-request call limit`);
  }
  if (!tool.dataAccess || !Array.isArray(tool.dataAccess.localCategories) || !Array.isArray(tool.dataAccess.transfers)) {
    throw new TypeError(`${tool.id} has no valid data access declaration`);
  }
  assertCategoryArray(tool.dataAccess.localCategories, `${tool.id} local categories`);
  if (tool.dataAccess.transfers.length > 16) throw new TypeError(`${tool.id} declares too many data transfers`);
  const destinations = new Set<string>();
  for (const transfer of tool.dataAccess.transfers) {
    if (!transfer || typeof transfer.destinationId !== 'string' || !ID.test(transfer.destinationId) || destinations.has(transfer.destinationId)) {
      throw new TypeError(`${tool.id} has an invalid or duplicate transfer destination`);
    }
    destinations.add(transfer.destinationId);
    assertCategoryArray(transfer.categories, `${tool.id} transfer categories`);
    if (!transfer.categories.length) throw new TypeError(`${tool.id} transfer has no data categories`);
  }
  if (tool.permission === 'read_local' && tool.dataAccess.transfers.length > 0) {
    throw new TypeError(`${tool.id} read_local permission cannot declare network transfers`);
  }
  if (tool.permission === 'network_read' && tool.dataAccess.transfers.length === 0) {
    throw new TypeError(`${tool.id} network_read permission requires a declared transfer`);
  }
}

function immutableCopy<Args, Result>(tool: AiToolDefinition<Args, Result>): AiToolDefinition<Args, Result> {
  const argsSchema = validateJsonValue(tool.argsSchema.jsonSchema, {
    maxDepth: 16,
    maxNodes: 5_000,
    maxStringBytes: 256_000,
    maxTotalBytes: 256_000,
    maxArrayLength: 2_000,
    maxObjectKeys: 2_000,
  });
  return Object.freeze({
    ...tool,
    argsSchema: Object.freeze({
      ...tool.argsSchema,
      jsonSchema: argsSchema.ok ? freezeJson(argsSchema.value as Record<string, unknown>) : undefined,
    }),
    resultSchema: Object.freeze({ ...tool.resultSchema }),
    dataAccess: Object.freeze({
      localCategories: Object.freeze([...tool.dataAccess.localCategories]),
      transfers: Object.freeze(tool.dataAccess.transfers.map((transfer) => Object.freeze({
        destinationId: transfer.destinationId,
        categories: Object.freeze([...transfer.categories]),
      }))),
    }),
  });
}

/** App-owned closed registry. Tools cannot be installed dynamically from network/model output. */
export class AiToolRegistry {
  private readonly entries = new Map<AiToolId, AiToolDefinition>();
  private sealed = false;

  register<Args, Result>(tool: AiToolDefinition<Args, Result>): void {
    if (this.sealed) throw new Error('AI tool registry is sealed');
    validateTool(tool);
    if (this.entries.has(tool.id)) throw new TypeError(`Duplicate AI tool ID: ${tool.id}`);
    this.entries.set(tool.id, immutableCopy(tool) as AiToolDefinition);
  }

  seal(): void { this.sealed = true; }
  get(toolId: AiToolId): AiToolDefinition | undefined { return this.entries.get(toolId); }
  listIds(): readonly AiToolId[] { return Object.freeze([...this.entries.keys()]); }
}
