import type {
  AiFeatureDefinition,
  AiFeatureRuntime,
  RuntimeSchema,
  ValidationResult,
} from '../ai/contracts/types';
import { isPlainRecord, validateJsonValue } from '../ai/contracts/validation';
import { makeAiServiceError } from '../ai/runtime/errors';
import { AI_DJ_CATALOG_SOURCES, type AiDjCatalogSource } from './catalogSearch';

export type AiDjTarget = 'auto' | number;
export type AiDjExplicitMode = 'default' | 'exclude_known_explicit' | 'metadata_confirmed_clean';

/** Structured generation may need a cold-start/network round trip; keep the whole-run cap user-cancellable. */
export const AI_DJ_REQUEST_DEADLINE_MS = 30_000;

export interface AiDjInputV1 {
  readonly prompt: string;
  readonly target: AiDjTarget;
  readonly useListeningTaste: boolean;
  readonly avoidRecentlyPlayed: boolean;
  readonly explicitMode: AiDjExplicitMode;
  readonly sources: readonly AiDjCatalogSource[];
}

/** Suggestions only. Proposed exclusions are not hard filters until the user reviews/confirms them. */
export interface AiDjIntentV1 {
  readonly summary: string;
  readonly searchTerms: readonly string[];
  readonly proposedExclusions: readonly string[];
  readonly uncertainties: readonly string[];
  readonly needsClarification: boolean;
  readonly clarificationQuestion?: string;
}

const fail = <T>(path: string, code: 'type' | 'required' | 'too_small' | 'too_large' | 'invalid_value', message: string): ValidationResult<T> => ({
  ok: false,
  issues: [{ path, code, message }],
});

const isText = (value: unknown, max: number, min = 1): value is string =>
  typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;

function inspectObject(input: unknown, maxBytes: number): Record<string, unknown> | undefined {
  const checked = validateJsonValue(input, {
    maxDepth: 8,
    maxNodes: 300,
    maxStringBytes: maxBytes,
    maxTotalBytes: maxBytes,
    maxArrayLength: 32,
    maxObjectKeys: 32,
  });
  return checked.ok && isPlainRecord(checked.value) ? checked.value : undefined;
}

export const aiDjIntentSchema: RuntimeSchema<AiDjIntentV1> = Object.freeze({
  id: 'ai-dj-intent',
  version: 1,
  jsonSchema: Object.freeze({
    type: 'object',
    additionalProperties: false,
    // OpenAI strict JSON Schema requires every key to be required. Represent the optional
    // clarification as nullable; local parsing below still enforces lengths and array bounds.
    required: ['summary', 'searchTerms', 'proposedExclusions', 'uncertainties', 'needsClarification', 'clarificationQuestion'],
    properties: {
      summary: { type: 'string' },
      searchTerms: { type: 'array', items: { type: 'string' } },
      proposedExclusions: { type: 'array', items: { type: 'string' } },
      uncertainties: { type: 'array', items: { type: 'string' } },
      needsClarification: { type: 'boolean' },
      clarificationQuestion: { type: ['string', 'null'] },
    },
  }),
  parse(input: unknown): ValidationResult<AiDjIntentV1> {
    const raw = inspectObject(input, 4_096);
    if (!raw) return fail('intent', 'type', 'Expected bounded plain JSON intent');
    const allowed = new Set(['summary', 'searchTerms', 'proposedExclusions', 'uncertainties', 'needsClarification', 'clarificationQuestion']);
    if (Object.keys(raw).some((key) => !allowed.has(key))) return fail('intent', 'invalid_value', 'Intent contains an unknown field');
    if (!isText(raw.summary, 240)) return fail('summary', 'invalid_value', 'Summary must contain 1–240 characters');
    if (!Array.isArray(raw.searchTerms) || raw.searchTerms.length < 1 || raw.searchTerms.length > 2 || !raw.searchTerms.every((term) => isText(term, 120))) {
      return fail('searchTerms', 'invalid_value', 'Intent must contain one or two search terms, each at most 120 characters');
    }
    const stringList = (value: unknown, maxItems: number, maxLength: number) =>
      Array.isArray(value) && value.length <= maxItems && value.every((item) => isText(item, maxLength));
    if (!stringList(raw.proposedExclusions, 8, 100)) return fail('proposedExclusions', 'invalid_value', 'Proposed exclusions are malformed');
    if (!stringList(raw.uncertainties, 4, 160)) return fail('uncertainties', 'invalid_value', 'Uncertainties are malformed');
    if (typeof raw.needsClarification !== 'boolean') return fail('needsClarification', 'type', 'needsClarification must be boolean');
    if (raw.clarificationQuestion !== undefined && raw.clarificationQuestion !== null && !isText(raw.clarificationQuestion, 180)) {
      return fail('clarificationQuestion', 'invalid_value', 'Clarification question is malformed');
    }
    if (raw.needsClarification && !isText(raw.clarificationQuestion, 180)) {
      return fail('clarificationQuestion', 'required', 'A clarification question is required when intent is uncertain');
    }
    return {
      ok: true,
      value: Object.freeze({
        summary: raw.summary.trim(),
        searchTerms: Object.freeze((raw.searchTerms as string[]).map((term) => term.trim())),
        proposedExclusions: Object.freeze((raw.proposedExclusions as string[]).map((term) => term.trim())),
        uncertainties: Object.freeze((raw.uncertainties as string[]).map((term) => term.trim())),
        needsClarification: raw.needsClarification,
        ...(typeof raw.clarificationQuestion === 'string' ? { clarificationQuestion: raw.clarificationQuestion.trim() } : {}),
      }),
    };
  },
});

export const aiDjInputSchema: RuntimeSchema<AiDjInputV1> = Object.freeze({
  id: 'ai-dj-input',
  version: 1,
  parse(input: unknown): ValidationResult<AiDjInputV1> {
    const raw = inspectObject(input, 2_048);
    if (!raw) return fail('input', 'type', 'Expected bounded plain JSON input');
    const allowed = new Set(['prompt', 'target', 'useListeningTaste', 'avoidRecentlyPlayed', 'explicitMode', 'sources']);
    if (Object.keys(raw).some((key) => !allowed.has(key))) return fail('input', 'invalid_value', 'Input contains an unknown field');
    if (!isText(raw.prompt, 500)) return fail('prompt', 'invalid_value', 'Request must contain 1–500 characters');
    if (!(raw.target === 'auto' || (typeof raw.target === 'number' && Number.isSafeInteger(raw.target) && raw.target >= 15 && raw.target <= 180))) return fail('target', 'invalid_value', 'Target must be Auto or an integer duration from 15 to 180 minutes');
    if (typeof raw.useListeningTaste !== 'boolean' || typeof raw.avoidRecentlyPlayed !== 'boolean') return fail('controls', 'type', 'Personalization controls must be boolean');
    if (!['default', 'exclude_known_explicit', 'metadata_confirmed_clean'].includes(String(raw.explicitMode))) return fail('explicitMode', 'invalid_value', 'Explicit mode is unsupported');
    if (!Array.isArray(raw.sources) || raw.sources.length > AI_DJ_CATALOG_SOURCES.length ||
      raw.sources.some((source) => !(AI_DJ_CATALOG_SOURCES as readonly unknown[]).includes(source)) ||
      new Set(raw.sources).size !== raw.sources.length) return fail('sources', 'invalid_value', 'Source selection is invalid');
    return {
      ok: true,
      value: Object.freeze({
        prompt: raw.prompt.trim(),
        target: raw.target as AiDjTarget,
        useListeningTaste: raw.useListeningTaste,
        avoidRecentlyPlayed: raw.avoidRecentlyPlayed,
        explicitMode: raw.explicitMode as AiDjExplicitMode,
        sources: Object.freeze([...(raw.sources as AiDjCatalogSource[])]),
      }),
    };
  },
});

/** Provider-neutral, one-call intent feature. No catalogue or queue tool is exposed to the model. */
export const aiDjFeature: AiFeatureDefinition<AiDjInputV1, AiDjIntentV1> = Object.freeze({
  id: 'ai-dj',
  version: 1,
  inputSchema: aiDjInputSchema,
  outputSchema: aiDjIntentSchema,
  generationSchemas: Object.freeze([aiDjIntentSchema]),
  promptVersion: 'ai-dj-intent-v1',
  allowedToolIds: Object.freeze([]),
  allowedMemoryNamespaces: Object.freeze([]),
  contextPolicy: Object.freeze({
    allowedLocalCategories: Object.freeze([]),
    allowedMemoryNamespaces: Object.freeze([]),
    remoteCategories: Object.freeze(['prompt'] as const),
  }),
  dataManifest: Object.freeze({
    localCategories: Object.freeze([]),
    destinations: Object.freeze([
      Object.freeze({ id: 'ai-inference', kind: 'inference_provider' as const, label: 'AI inference provider', categories: Object.freeze(['prompt'] as const) }),
    ]),
  }),
  budget: Object.freeze({
    deadlineMs: AI_DJ_REQUEST_DEADLINE_MS,
    maxProviderCalls: 1,
    maxToolCalls: 1,
    maxCallsPerTool: 1,
    maxToolConcurrency: 1,
    maxInputBytes: 8_192,
    maxOutputBytes: 4_096,
    maxToolResultBytes: 1_024,
  }),
  async run(input: AiDjInputV1, runtime: AiFeatureRuntime): Promise<AiDjIntentV1> {
    const response = await runtime.generate({
      schemaId: aiDjIntentSchema.id,
      schemaVersion: aiDjIntentSchema.version,
      messages: [
        {
          role: 'system',
          content: 'Interpret the user request as a concise music-catalogue search plan. Return only the registered structured intent. Do not invent tracks, IDs, sources, BPM, mood measurements, or playback claims. Search terms are suggestions. Proposed exclusions are not enforced until the user reviews and confirms them. If a negation or constraint is ambiguous, set needsClarification and ask one short question.',
        },
        {
          role: 'user',
          content: JSON.stringify({ request: input.prompt, target: input.target, explicitMode: input.explicitMode }),
        },
      ],
      dataCategories: ['prompt'],
      maxOutputBytes: 4_096,
    });
    if (response.status !== 'completed') throw makeAiServiceError('invalid_output', runtime.requestId);
    const parsed = aiDjIntentSchema.parse(response.output);
    if (!parsed.ok) throw makeAiServiceError('invalid_output', runtime.requestId, undefined, undefined, parsed.issues[0]?.path);
    return parsed.value;
  },
});
