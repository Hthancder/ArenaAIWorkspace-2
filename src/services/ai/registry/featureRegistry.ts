import {
  AiDataCategory,
  AiFeatureDefinition,
  AiFeatureId,
} from '../contracts/types';
import { isPlainRecord, validateJsonValue } from '../contracts/validation';

const FEATURE_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const DATA_CATEGORIES = new Set<AiDataCategory>([
  'prompt',
  'local_preference', 'listener_profile', 'requested_memory', 'playback_status',
  'memory',
  'catalogue_query', 'web_query', 'web_page', 'web_result',
  'playback_context', 'catalogue_result',
  'library',
  'listening_history', 'music_details',
  'diagnostics',
]);

function assertId(value: string, path: string): void {
  if (!FEATURE_ID.test(value)) throw new TypeError(`${path} must be a stable kebab-case ID`);
}

function assertPositiveInteger(value: number, path: string, max: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new TypeError(`${path} must be an integer between 1 and ${max}`);
  }
}

function assertUniqueIds(values: readonly string[], path: string): void {
  if (!Array.isArray(values)) throw new TypeError(`${path} must be an array`);
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') throw new TypeError(`${path} contains a non-string ID`);
    assertId(value, path);
    if (seen.has(value)) throw new TypeError(`${path} contains duplicate ID: ${value}`);
    seen.add(value);
  }
}

function assertCategories(values: readonly AiDataCategory[], path: string): void {
  if (!Array.isArray(values)) throw new TypeError(`${path} must be an array`);
  const seen = new Set<string>();
  for (const value of values) {
    if (!DATA_CATEGORIES.has(value)) throw new TypeError(`${path} contains an unknown category`);
    if (seen.has(value)) throw new TypeError(`${path} contains a duplicate category`);
    seen.add(value);
  }
}

function isSubset<T>(values: readonly T[], allowed: ReadonlySet<T>): boolean {
  return values.every((value) => allowed.has(value));
}

function validateDefinition<I, O>(definition: AiFeatureDefinition<I, O>): void {
  if (!definition || typeof definition !== 'object') throw new TypeError('Feature definition is required');
  assertId(definition.id, 'Feature ID');
  assertPositiveInteger(definition.version, 'Feature version', 1_000_000);
  if (!definition.inputSchema || typeof definition.inputSchema.parse !== 'function') {
    throw new TypeError(`${definition.id} has no runtime input schema`);
  }
  if (!definition.outputSchema || typeof definition.outputSchema.parse !== 'function') {
    throw new TypeError(`${definition.id} has no runtime output schema`);
  }
  if (!Array.isArray(definition.generationSchemas) || definition.generationSchemas.length > 16) {
    throw new TypeError(`${definition.id} must register bounded generation schemas`);
  }
  assertId(definition.inputSchema.id, `${definition.id} input schema ID`);
  assertId(definition.outputSchema.id, `${definition.id} output schema ID`);
  assertPositiveInteger(definition.inputSchema.version, `${definition.id} input schema version`, 1_000_000);
  assertPositiveInteger(definition.outputSchema.version, `${definition.id} output schema version`, 1_000_000);
  const generationSchemaIds = new Set<string>();
  for (const schema of definition.generationSchemas) {
    if (!schema || typeof schema.parse !== 'function') {
      throw new TypeError(`${definition.id} has an invalid generation schema`);
    }
    assertId(schema.id, `${definition.id} generation schema ID`);
    assertPositiveInteger(schema.version, `${definition.id} generation schema version`, 1_000_000);
    if (generationSchemaIds.has(schema.id)) {
      throw new TypeError(`${definition.id} has duplicate generation schema ID: ${schema.id}`);
    }
    const providerSchema = validateJsonValue(schema.jsonSchema, {
      maxDepth: 16,
      maxNodes: 5_000,
      maxStringBytes: definition.budget.maxInputBytes,
      maxTotalBytes: definition.budget.maxInputBytes,
      maxArrayLength: 2_000,
      maxObjectKeys: 2_000,
    });
    if (!providerSchema.ok || !isPlainRecord(providerSchema.value)) {
      throw new TypeError(`${definition.id} generation schema must include a bounded provider JSON Schema`);
    }
    generationSchemaIds.add(schema.id);
  }
  if (typeof definition.run !== 'function') throw new TypeError(`${definition.id} has no runner`);
  if (definition.promptVersion !== undefined && definition.promptVersion.length > 80) {
    throw new TypeError(`${definition.id} prompt version is too long`);
  }

  assertUniqueIds(definition.allowedToolIds, `${definition.id} tool allowlist`);
  assertUniqueIds(definition.allowedMemoryNamespaces, `${definition.id} memory allowlist`);

  const policy = definition.contextPolicy;
  if (!policy) throw new TypeError(`${definition.id} has no context policy`);
  assertCategories(policy.allowedLocalCategories, `${definition.id} local context policy`);
  assertCategories(policy.remoteCategories, `${definition.id} remote context policy`);
  assertUniqueIds(policy.allowedMemoryNamespaces, `${definition.id} context memory allowlist`);
  if (!isSubset(policy.allowedMemoryNamespaces, new Set(definition.allowedMemoryNamespaces))) {
    throw new TypeError(`${definition.id} context policy exceeds the feature memory allowlist`);
  }

  const manifest = definition.dataManifest;
  if (!manifest) throw new TypeError(`${definition.id} has no data manifest`);
  assertCategories(manifest.localCategories, `${definition.id} local data manifest`);
  if (!Array.isArray(manifest.destinations)) throw new TypeError(`${definition.id} destinations must be an array`);
  const destinationIds = new Set<string>();
  const remoteCategories = new Set<AiDataCategory>();
  for (const destination of manifest.destinations) {
    if (!destination || typeof destination !== 'object') {
      throw new TypeError(`${definition.id} has an invalid data destination`);
    }
    assertId(destination.id, `${definition.id} destination ID`);
    if (destinationIds.has(destination.id)) {
      throw new TypeError(`${definition.id} has duplicate destination ID: ${destination.id}`);
    }
    destinationIds.add(destination.id);
    if (!['inference_provider', 'catalogue', 'web_research', 'holysic_service'].includes(destination.kind)) {
      throw new TypeError(`${definition.id} has an invalid destination kind`);
    }
    if (typeof destination.label !== 'string' || destination.label.length < 1 || destination.label.length > 120) {
      throw new TypeError(`${definition.id} destination label is invalid`);
    }
    assertCategories(destination.categories, `${definition.id} destination categories`);
    destination.categories.forEach((category: AiDataCategory) => remoteCategories.add(category));
  }
  if (!isSubset(policy.allowedLocalCategories, new Set(manifest.localCategories))) {
    throw new TypeError(`${definition.id} context policy exceeds local data manifest`);
  }
  if (!isSubset(policy.remoteCategories, remoteCategories)) {
    throw new TypeError(`${definition.id} context policy exceeds remote data manifest`);
  }

  const budget = definition.budget;
  if (!budget) throw new TypeError(`${definition.id} has no request budget`);
  assertPositiveInteger(budget.deadlineMs, `${definition.id} deadlineMs`, 3_600_000);
  assertPositiveInteger(budget.maxProviderCalls, `${definition.id} maxProviderCalls`, 20);
  assertPositiveInteger(budget.maxToolCalls, `${definition.id} maxToolCalls`, 100);
  assertPositiveInteger(budget.maxCallsPerTool, `${definition.id} maxCallsPerTool`, 100);
  assertPositiveInteger(budget.maxToolConcurrency, `${definition.id} maxToolConcurrency`, 16);
  assertPositiveInteger(budget.maxInputBytes, `${definition.id} maxInputBytes`, 2_000_000);
  assertPositiveInteger(budget.maxOutputBytes, `${definition.id} maxOutputBytes`, 2_000_000);
  assertPositiveInteger(budget.maxToolResultBytes, `${definition.id} maxToolResultBytes`, 2_000_000);
  if (budget.maxToolResultTotalBytes !== undefined) {
    assertPositiveInteger(budget.maxToolResultTotalBytes, `${definition.id} maxToolResultTotalBytes`, 2_000_000);
    if (budget.maxToolResultTotalBytes < budget.maxToolResultBytes) {
      throw new TypeError(`${definition.id} maxToolResultTotalBytes cannot be smaller than one result`);
    }
  }
}

function freezeJson<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) freezeJson(child);
    Object.freeze(value);
  }
  return value;
}

function immutableCopy<I, O>(feature: AiFeatureDefinition<I, O>): AiFeatureDefinition<I, O> {
  const manifest = Object.freeze({
    localCategories: Object.freeze([...feature.dataManifest.localCategories]),
    destinations: Object.freeze(
      feature.dataManifest.destinations.map((destination) =>
        Object.freeze({ ...destination, categories: Object.freeze([...destination.categories]) })
      )
    ),
  });
  const contextPolicy = Object.freeze({
    allowedLocalCategories: Object.freeze([...feature.contextPolicy.allowedLocalCategories]),
    allowedMemoryNamespaces: Object.freeze([...feature.contextPolicy.allowedMemoryNamespaces]),
    remoteCategories: Object.freeze([...feature.contextPolicy.remoteCategories]),
  });
  return Object.freeze({
    ...feature,
    inputSchema: Object.freeze({ ...feature.inputSchema }),
    outputSchema: Object.freeze({ ...feature.outputSchema }),
    generationSchemas: Object.freeze(
      feature.generationSchemas.map((schema) => {
        const safeSchema = validateJsonValue(schema.jsonSchema, {
          maxDepth: 16,
          maxNodes: 5_000,
          maxStringBytes: feature.budget.maxInputBytes,
          maxTotalBytes: feature.budget.maxInputBytes,
          maxArrayLength: 2_000,
          maxObjectKeys: 2_000,
        });
        return Object.freeze({
          ...schema,
          jsonSchema: safeSchema.ok ? freezeJson(safeSchema.value as Record<string, unknown>) : undefined,
        });
      })
    ),
    allowedToolIds: Object.freeze([...feature.allowedToolIds]),
    allowedMemoryNamespaces: Object.freeze([...feature.allowedMemoryNamespaces]),
    contextPolicy,
    dataManifest: manifest,
    budget: Object.freeze({ ...feature.budget }),
  });
}

/** Static, app-owned feature registry. It has no remote plugin or dynamic-code path. */
export class AiFeatureRegistry {
  private readonly entries = new Map<AiFeatureId, AiFeatureDefinition<unknown, unknown>>();
  private isSealed = false;

  register<I, O>(definition: AiFeatureDefinition<I, O>): void {
    if (this.isSealed) throw new Error('AI feature registry is sealed');
    validateDefinition(definition);
    if (this.entries.has(definition.id)) {
      throw new TypeError(`Duplicate AI feature ID: ${definition.id}`);
    }
    this.entries.set(
      definition.id,
      immutableCopy(definition) as AiFeatureDefinition<unknown, unknown>
    );
  }

  seal(): void {
    this.isSealed = true;
  }

  get<I = unknown, O = unknown>(id: AiFeatureId): AiFeatureDefinition<I, O> | undefined {
    return this.entries.get(id) as AiFeatureDefinition<I, O> | undefined;
  }

  list(): readonly AiFeatureDefinition<unknown, unknown>[] {
    return Object.freeze([...this.entries.values()].sort((a, b) => a.id.localeCompare(b.id)));
  }

  get sealed(): boolean {
    return this.isSealed;
  }
}
