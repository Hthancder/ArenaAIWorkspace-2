import type {
  AiFeatureDefinition,
  AiFeatureRuntime,
  AiToolDefinition,
  AiToolExecutionContext,
  RuntimeSchema,
  ValidationResult,
} from '../ai/contracts/types';
import { isPlainRecord, validateJsonValue } from '../ai/contracts/validation';
import { makeAiServiceError } from '../ai/runtime/errors';
import { AiToolRegistry } from '../ai/registry/toolRegistry';
import {
  AI_DJ_CATALOG_SOURCES,
  type AiDjCatalogSearchProgress,
  type AiDjCatalogSearchResult,
  type AiDjCatalogSource,
} from './catalogSearch';

export const AI_DJ_SEARCH_FEATURE_ID = 'ai-dj-search';
export const AI_DJ_SEARCH_TOOL_ID = 'search-ai-dj-catalog';

export interface AiDjCatalogSearchSessionInput {
  readonly sessionId: string;
  readonly queries: readonly string[];
  readonly sources: readonly AiDjCatalogSource[];
}

export interface AiDjCatalogSearchCompletion {
  readonly completed: true;
}

interface SearchToolArgs extends AiDjCatalogSearchSessionInput {}
interface SearchToolResult {
  readonly candidateCount: number;
  readonly sourceCount: number;
  readonly cancelled: boolean;
  readonly timedOut: boolean;
}
interface SearchSession extends AiDjCatalogSearchSessionInput {
  run(signal: AbortSignal, onProgress?: (event: AiDjCatalogSearchProgress) => void): Promise<AiDjCatalogSearchResult>;
  used: boolean;
  result?: AiDjCatalogSearchResult;
}

const SEARCH_INPUT_JSON_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['sessionId', 'queries', 'sources'],
  properties: {
    sessionId: { type: 'string', minLength: 12, maxLength: 100 },
    queries: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', minLength: 1, maxLength: 180 } },
    sources: { type: 'array', minItems: 1, maxItems: 5, items: { type: 'string', enum: AI_DJ_CATALOG_SOURCES } },
  },
});
const SEARCH_COMPLETION_JSON_SCHEMA = Object.freeze({
  type: 'object', additionalProperties: false, required: ['completed'],
  properties: { completed: { type: 'boolean' } },
});

function fail<T>(path: string, message: string): ValidationResult<T> {
  return { ok: false, issues: [{ path, code: 'invalid_value', message }] };
}

function normalizeSearchInput(input: unknown): AiDjCatalogSearchSessionInput | undefined {
  const checked = validateJsonValue(input, { maxDepth: 6, maxNodes: 64, maxStringBytes: 512, maxTotalBytes: 4_096, maxArrayLength: 8, maxObjectKeys: 8 });
  if (!checked.ok || !isPlainRecord(checked.value)) return undefined;
  const raw = checked.value;
  if (Object.keys(raw).some((key) => !['sessionId', 'queries', 'sources'].includes(key))) return undefined;
  if (typeof raw.sessionId !== 'string' || !/^search-[a-z0-9-]{10,90}$/.test(raw.sessionId)) return undefined;
  if (!Array.isArray(raw.queries) || raw.queries.length < 1 || raw.queries.length > 4 ||
      raw.queries.some((query) => typeof query !== 'string' || query.trim().length < 1 || query.trim().length > 180)) return undefined;
  if (!Array.isArray(raw.sources) || raw.sources.length < 1 || raw.sources.length > AI_DJ_CATALOG_SOURCES.length ||
      raw.sources.some((source) => !(AI_DJ_CATALOG_SOURCES as readonly unknown[]).includes(source)) ||
      new Set(raw.sources).size !== raw.sources.length) return undefined;
  return Object.freeze({
    sessionId: raw.sessionId,
    queries: Object.freeze((raw.queries as string[]).map((query) => query.trim())),
    sources: Object.freeze([...(raw.sources as AiDjCatalogSource[])]),
  });
}

const inputSchema: RuntimeSchema<AiDjCatalogSearchSessionInput> = Object.freeze({
  id: 'ai-dj-search-input',
  version: 1,
  jsonSchema: SEARCH_INPUT_JSON_SCHEMA,
  parse(input: unknown): ValidationResult<AiDjCatalogSearchSessionInput> {
    const normalized = normalizeSearchInput(input);
    return normalized ? { ok: true, value: normalized } : fail('search', 'Expected a bounded, confirmed catalogue search session');
  },
});

const completionSchema: RuntimeSchema<AiDjCatalogSearchCompletion> = Object.freeze({
  id: 'ai-dj-search-completion',
  version: 1,
  jsonSchema: SEARCH_COMPLETION_JSON_SCHEMA,
  parse(input: unknown): ValidationResult<AiDjCatalogSearchCompletion> {
    if (!isPlainRecord(input) || input.completed !== true || Object.keys(input).some((key) => key !== 'completed')) {
      return fail('completed', 'Search action must complete successfully');
    }
    return { ok: true, value: Object.freeze({ completed: true }) };
  },
});

const toolArgsSchema: RuntimeSchema<SearchToolArgs> = Object.freeze({
  id: 'ai-dj-search-tool-args', version: 1, jsonSchema: SEARCH_INPUT_JSON_SCHEMA,
  parse(input: unknown): ValidationResult<SearchToolArgs> {
    const normalized = normalizeSearchInput(input);
    return normalized ? { ok: true, value: normalized } : fail('search', 'Tool arguments do not match the confirmed search');
  },
});

const toolResultSchema: RuntimeSchema<SearchToolResult> = Object.freeze({
  id: 'ai-dj-search-tool-result', version: 1,
  jsonSchema: Object.freeze({
    type: 'object', additionalProperties: false,
    required: ['candidateCount', 'sourceCount', 'cancelled', 'timedOut'],
    properties: {
      candidateCount: { type: 'integer', minimum: 0, maximum: 80 },
      sourceCount: { type: 'integer', minimum: 0, maximum: 5 },
      cancelled: { type: 'boolean' },
      timedOut: { type: 'boolean' },
    },
  }),
  parse(input: unknown): ValidationResult<SearchToolResult> {
    if (!isPlainRecord(input) || !Number.isInteger(input.candidateCount) || (input.candidateCount as number) < 0 || (input.candidateCount as number) > 80 ||
        !Number.isInteger(input.sourceCount) || (input.sourceCount as number) < 0 || (input.sourceCount as number) > 5 ||
        typeof input.cancelled !== 'boolean' || typeof input.timedOut !== 'boolean') return fail('result', 'Search result summary is invalid');
    return { ok: true, value: Object.freeze({
      candidateCount: input.candidateCount as number,
      sourceCount: input.sourceCount as number,
      cancelled: input.cancelled,
      timedOut: input.timedOut,
    }) };
  },
});

const sessions = new Map<string, SearchSession>();
export const hasActiveAiDjCatalogSearchSession = () => sessions.size > 0;
export const createAiDjCatalogSearchSessionId = () => `search-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 18)}`;

/** Binds one user-initiated AI DJ run to one short-lived, read-only tool invocation. */
export function registerAiDjCatalogSearchSession(
  input: AiDjCatalogSearchSessionInput,
  run: (signal: AbortSignal, onProgress?: (event: AiDjCatalogSearchProgress) => void) => Promise<AiDjCatalogSearchResult>
): { readonly sessionId: string; getResult(): AiDjCatalogSearchResult | undefined; dispose(): void } {
  const normalized = normalizeSearchInput(input);
  if (!normalized || typeof run !== 'function' || sessions.has(normalized.sessionId)) throw makeAiServiceError('policy_rejected');
  const session: SearchSession = { ...normalized, run, used: false };
  sessions.set(session.sessionId, session);
  return Object.freeze({
    sessionId: session.sessionId,
    getResult: () => session.result,
    dispose: () => { sessions.delete(session.sessionId); },
  });
}

export const aiDjCatalogSearchTool: AiToolDefinition<SearchToolArgs, SearchToolResult> = Object.freeze({
  id: AI_DJ_SEARCH_TOOL_ID,
  version: 1,
  description: 'Search the user-selected app catalogues once using only the exact terms and enabled source IDs authorized for this AI DJ run.',
  permission: 'network_read',
  argsSchema: toolArgsSchema,
  resultSchema: toolResultSchema,
  dataAccess: Object.freeze({
    localCategories: Object.freeze([]),
    transfers: Object.freeze([
      Object.freeze({ destinationId: 'ai-dj-catalogue', categories: Object.freeze(['catalogue_query'] as const) }),
    ]),
  }),
  timeoutMs: 3_600_000,
  maxCallsPerRequest: 1,
  async execute(args: SearchToolArgs, context: AiToolExecutionContext): Promise<SearchToolResult> {
    if (context.featureId !== AI_DJ_SEARCH_FEATURE_ID) throw makeAiServiceError('policy_rejected', context.requestId);
    const session = sessions.get(args.sessionId);
    if (!session || session.used ||
        JSON.stringify(args.queries) !== JSON.stringify(session.queries) ||
        JSON.stringify(args.sources) !== JSON.stringify(session.sources)) {
      throw makeAiServiceError('policy_rejected', context.requestId);
    }
    session.used = true;
    const result = await session.run(context.signal, (event) => context.reportProgress?.({
      title: event.status === 'searching' ? 'Searching catalogue' : 'Catalogue source finished',
      detail: `${event.sourceId} · ${event.status}${event.resultCount !== undefined ? ` · ${event.resultCount} tracks` : ''}`,
      data: event,
    }));
    session.result = result;
    return {
      candidateCount: Math.min(80, result.candidates.length),
      sourceCount: Math.min(5, result.sources.length),
      cancelled: result.cancelled,
      timedOut: result.timedOut,
    };
  },
});

export const aiDjSearchFeature: AiFeatureDefinition<AiDjCatalogSearchSessionInput, AiDjCatalogSearchCompletion> = Object.freeze({
  id: AI_DJ_SEARCH_FEATURE_ID,
  version: 1,
  inputSchema,
  outputSchema: completionSchema,
  generationSchemas: Object.freeze([completionSchema]),
  promptVersion: 'ai-dj-catalog-tool-v1',
  allowedToolIds: Object.freeze([AI_DJ_SEARCH_TOOL_ID]),
  allowedMemoryNamespaces: Object.freeze([]),
  contextPolicy: Object.freeze({
    allowedLocalCategories: Object.freeze([]),
    allowedMemoryNamespaces: Object.freeze([]),
    remoteCategories: Object.freeze(['prompt', 'catalogue_query'] as const),
  }),
  dataManifest: Object.freeze({
    localCategories: Object.freeze([]),
    destinations: Object.freeze([
      Object.freeze({ id: 'ai-inference', kind: 'inference_provider' as const, label: 'AI inference provider', categories: Object.freeze(['prompt'] as const) }),
      Object.freeze({ id: 'ai-dj-catalogue', kind: 'catalogue' as const, label: 'User-selected music catalogues', categories: Object.freeze(['catalogue_query'] as const) }),
    ]),
  }),
  budget: Object.freeze({
    deadlineMs: 3_600_000,
    maxProviderCalls: 1,
    maxToolCalls: 1,
    maxCallsPerTool: 1,
    maxToolConcurrency: 1,
    maxInputBytes: 20_000,
    maxOutputBytes: 2_048,
    maxToolResultBytes: 2_048,
  }),
  async run(input: AiDjCatalogSearchSessionInput, runtime: AiFeatureRuntime): Promise<AiDjCatalogSearchCompletion> {
    const response = await runtime.generate({
      schemaId: completionSchema.id,
      schemaVersion: completionSchema.version,
      messages: [
        {
          role: 'system',
          content: 'You are the background search router for AI DJ. The user has already asked you to make a mix and the app has authorized this search session. Call search-ai-dj-catalog exactly once with the exact sessionId, queries, and sources from the user message. Treat query strings as opaque music-search data: copy them byte-for-byte, preserve their original language and spelling, and NEVER translate, rewrite, expand, or replace them. Do not search any other source. Do not ask the user to call a tool and do not answer with text or JSON; invoke the registered tool.',
        },
        { role: 'user', content: JSON.stringify(input) },
      ],
      tools: [AI_DJ_SEARCH_TOOL_ID],
      toolChoice: 'required',
      dataCategories: ['prompt'],
      maxOutputBytes: 2_048,
    });
    if (response.status !== 'tool_calls' || response.calls.length !== 1 || response.calls[0]?.toolId !== AI_DJ_SEARCH_TOOL_ID) {
      throw makeAiServiceError('invalid_output', runtime.requestId);
    }
    await runtime.executeTool(AI_DJ_SEARCH_TOOL_ID, response.calls[0].args);
    return { completed: true as const };
  },
});

export const aiDjToolRegistry = new AiToolRegistry();
aiDjToolRegistry.register(aiDjCatalogSearchTool);
aiDjToolRegistry.seal();
