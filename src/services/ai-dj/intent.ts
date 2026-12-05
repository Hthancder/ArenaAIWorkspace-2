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
export const AI_DJ_MAX_REQUEST_DEADLINE_MS = 3_600_000;
export const AI_DJ_DEFAULT_SYSTEM_PROMPT = 'Create a simple music-catalogue search plan from the request. Keep the query broad enough to find real tracks. Do not return markdown, extra fields, tracks, IDs, sources, BPM, mood measurements, or playback claims. Search terms are suggestions only. If unsure, prefer a useful best-effort query over asking a question unless the request cannot be interpreted.';
export const AI_DJ_SYSTEM_OUTPUT_CONTRACT = 'Follow the response format exactly: summary is a short sentence; searchTerms is ONE short plain-text query (not an array); proposedExclusions and uncertainties are arrays, use [] when none; needsClarification is true or false; clarificationQuestion is a short string when true and null when false. Do not ignore this output contract.';

export interface AiDjInputV1 {
  readonly prompt: string;
  readonly target: AiDjTarget;
  readonly useListeningTaste: boolean;
  readonly avoidRecentlyPlayed: boolean;
  readonly explicitMode: AiDjExplicitMode;
  readonly sources: readonly AiDjCatalogSource[];
  /** User-editable local instruction, sent only as part of the consented prompt. */
  readonly systemPrompt?: string;
  readonly temperature?: number;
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

function fitSearchTerm(value: string): string {
  let fitted = value.trim().slice(0, 120);
  const finalCodeUnit = fitted.length ? fitted.charCodeAt(fitted.length - 1) : 0;
  if (finalCodeUnit >= 0xD800 && finalCodeUnit <= 0xDBFF) fitted = fitted.slice(0, -1);
  const boundary = fitted.lastIndexOf(' ');
  if (boundary >= 72) fitted = fitted.slice(0, boundary);
  return fitted.trim();
}

function normalizeSearchTerms(value: unknown, summary: string): string[] {
  const candidates = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  const terms = candidates
    .filter((item): item is string => typeof item === 'string')
    .map(fitSearchTerm)
    .filter(Boolean)
    .slice(0, 2);
  return terms.length ? terms : [fitSearchTerm(summary)].filter(Boolean);
}

function normalizeTextList(value: unknown, maxItems: number, maxLength: number): string[] {
  const items = typeof value === 'string' ? value.split(/[;\r\n]+/) : Array.isArray(value) ? value : [];
  return items
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item.length <= maxLength)
    .slice(0, maxItems);
}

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
      searchTerms: { type: 'string' },
      proposedExclusions: { type: 'array', items: { type: 'string' } },
      uncertainties: { type: 'array', items: { type: 'string' } },
      needsClarification: { type: 'boolean' },
      clarificationQuestion: { type: ['string', 'null'] },
    },
  }),
  parse(input: unknown): ValidationResult<AiDjIntentV1> {
    const raw = inspectObject(input, 4_096);
    if (!raw) return fail('intent', 'type', 'Expected bounded plain JSON intent');
    // Providers vary widely: accept the preferred single query string, legacy arrays, and
    // a best-effort query derived from the model's summary. Only the final canonical shape
    // leaves this parser; catalogue search remains bounded to two short terms.
    const rawSummary = typeof raw.summary === 'string' && isText(raw.summary, 240) ? raw.summary.trim() : '';
    const searchTerms = normalizeSearchTerms(raw.searchTerms, rawSummary);
    const summary = rawSummary || searchTerms[0] || '';
    if (!summary) return fail('summary', 'invalid_value', 'A short summary or usable search query is required');
    if (!searchTerms.length) return fail('searchTerms', 'invalid_value', 'A usable catalogue query is required');
    const proposedExclusions = normalizeTextList(raw.proposedExclusions, 8, 100);
    const uncertainties = normalizeTextList(raw.uncertainties, 4, 160);
    const question = typeof raw.clarificationQuestion === 'string' && isText(raw.clarificationQuestion, 180)
      ? raw.clarificationQuestion.trim()
      : undefined;
    const clarificationFlag = raw.needsClarification;
    const wantsClarification = clarificationFlag === true || clarificationFlag === 'true' ||
      (clarificationFlag !== false && clarificationFlag !== 'false' && !!question);
    // A missing follow-up must not make otherwise usable output fail closed.
    const needsClarification = wantsClarification && !!question;
    return {
      ok: true,
      value: Object.freeze({
        summary,
        searchTerms: Object.freeze(searchTerms),
        proposedExclusions: Object.freeze(proposedExclusions),
        uncertainties: Object.freeze(uncertainties),
        needsClarification,
        ...(question ? { clarificationQuestion: question } : {}),
      }),
    };
  },
});

export const aiDjInputSchema: RuntimeSchema<AiDjInputV1> = Object.freeze({
  id: 'ai-dj-input',
  version: 1,
  parse(input: unknown): ValidationResult<AiDjInputV1> {
    const raw = inspectObject(input, 20_000);
    if (!raw) return fail('input', 'type', 'Expected bounded plain JSON input');
    const allowed = new Set(['prompt', 'target', 'useListeningTaste', 'avoidRecentlyPlayed', 'explicitMode', 'sources', 'systemPrompt', 'temperature']);
    if (Object.keys(raw).some((key) => !allowed.has(key))) return fail('input', 'invalid_value', 'Input contains an unknown field');
    if (raw.systemPrompt !== undefined && (typeof raw.systemPrompt !== 'string' || raw.systemPrompt.length > 4_000)) return fail('systemPrompt', 'invalid_value', 'System prompt must be at most 4000 characters');
    if (raw.temperature !== undefined && (typeof raw.temperature !== 'number' || !Number.isFinite(raw.temperature) || raw.temperature < 0 || raw.temperature > 1)) return fail('temperature', 'invalid_value', 'Temperature must be between 0 and 1');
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
        ...(typeof raw.systemPrompt === 'string' ? { systemPrompt: raw.systemPrompt } : {}),
        ...(typeof raw.temperature === 'number' ? { temperature: raw.temperature } : {}),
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
    deadlineMs: AI_DJ_MAX_REQUEST_DEADLINE_MS,
    maxProviderCalls: 1,
    maxToolCalls: 1,
    maxCallsPerTool: 1,
    maxToolConcurrency: 1,
    maxInputBytes: 20_000,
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
          content: (input.systemPrompt?.trim() || AI_DJ_DEFAULT_SYSTEM_PROMPT).slice(0, 4_000),
        },
        {
          role: 'system',
          content: AI_DJ_SYSTEM_OUTPUT_CONTRACT,
        },
        {
          role: 'user',
          content: JSON.stringify({ request: input.prompt, target: input.target, explicitMode: input.explicitMode }),
        },
      ],
      dataCategories: ['prompt'],
      temperature: input.temperature ?? 0.2,
      maxOutputBytes: 4_096,
    });
    if (response.status !== 'completed') throw makeAiServiceError('invalid_output', runtime.requestId);
    const parsed = aiDjIntentSchema.parse(response.output);
    if (!parsed.ok) throw makeAiServiceError('invalid_output', runtime.requestId, undefined, undefined, parsed.issues[0]?.path);
    return parsed.value;
  },
});
