import type {
  AiFeatureDefinition,
  AiFeatureRuntime,
  RuntimeSchema,
  ValidationResult,
  AiDataCategory,
} from '../ai/contracts/types';
import { isPlainRecord, validateJsonValue } from '../ai/contracts/validation';
import { makeAiServiceError } from '../ai/runtime/errors';
import { AI_DJ_CATALOG_SOURCES, type AiDjCatalogSource } from './catalogSearch';
import type { AiDjTasteSnapshot } from './personalization';

export type AiDjTarget = 'auto' | number;
export type AiDjExplicitMode = 'default' | 'exclude_known_explicit' | 'metadata_confirmed_clean';

/** Structured generation may need a cold-start/network round trip; keep the whole-run cap user-cancellable. */
export const AI_DJ_REQUEST_DEADLINE_MS = 30_000;
export const AI_DJ_MAX_REQUEST_DEADLINE_MS = 3_600_000;
// Timeout bounds live here, beside the prompt, so a test can import the numbers without pulling in
// the storage layer. `preferences.ts` re-exports them; there is still one definition.
export const AI_DJ_MIN_TIMEOUT_SECONDS = 1;
export const AI_DJ_MAX_TIMEOUT_SECONDS = 3_600;
/** What "just work" means when nobody chooses. Named once so the UI, the store and the tests agree. */
export const AI_DJ_DEFAULT_TIMEOUT_SECONDS = 30;

/**
 * The timeout, as the three answers a person actually has.
 *
 * A request that has not answered in 30 seconds has usually failed in a way waiting will not fix,
 * and 15 is for a network that is slow but alive. 60 exists for big self-hosted models on a home
 * server, where first-token latency is real. Anything else is the advanced field.
 */
export const AI_DJ_TIMEOUT_CHOICES: ReadonlyArray<{ seconds: number; vi: string; en: string }> = Object.freeze([
  { seconds: 15, vi: '15 giây', en: '15s' },
  { seconds: AI_DJ_DEFAULT_TIMEOUT_SECONDS, vi: '30 giây', en: '30s' },
  { seconds: 60, vi: '60 giây', en: '60s' },
]);

export const AI_DJ_DEFAULT_SYSTEM_PROMPT = 'You are a thoughtful personal music DJ. Understand the full request and any optional local context, then create a useful discovery plan with complementary catalogue searches. Respond in the language of the user request; use the app language only if the request language is ambiguous. Preserve original artist and track names and do not translate search terms unless the request asks for another language or translation is likely to improve discovery. Use the local time, listening taste, favourite tracks, genres, and recent listening when provided, but never invent personal facts. Make a reasonable best-effort interpretation without unnecessary follow-up questions. Be creative and specific; the app automatically searches catalogues and the user chooses what to do with the resulting tracks.';
export const AI_DJ_SYSTEM_OUTPUT_CONTRACT = 'Return the exact structured response: summary is concise and in the user request language (use app language only if ambiguous); searchTerms is an array of 1 to 4 complementary plain-text catalogue queries, normally in that same language; proposedExclusions and uncertainties are arrays (use [] when none); needsClarification is boolean; clarificationQuestion is a short string or null. Do not translate the request by default. Do not return tracks, IDs, source IDs, URLs, or playback claims.';

export interface AiDjPersonalContextV1 {
  readonly appLanguage: 'vi' | 'en';
  readonly localTime?: string;
  readonly tasteProfile?: AiDjTasteSnapshot;
}

export interface AiDjInputV1 {
  readonly prompt: string;
  readonly personalContext?: AiDjPersonalContextV1;
  readonly target: AiDjTarget;
  readonly useListeningTaste: boolean;
  readonly avoidRecentlyPlayed: boolean;
  readonly explicitMode: AiDjExplicitMode;
  readonly sources: readonly AiDjCatalogSource[];
  /** User-editable local instruction, sent only as part of the consented prompt. */
  readonly systemPrompt?: string;
  /**
   * Notes the person chose to keep, for this request only.
   *
   * The composer has the same memory as the conversation: a note that shapes a chat but not a mix
   * is a note the person cannot trust. Bounded here, injected as a labelled block, and consented
   * under the `memory` category like everything else.
   */
  readonly memoryNotes?: readonly string[];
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
  let fitted = value.trim().slice(0, 180);
  const finalCodeUnit = fitted.length ? fitted.charCodeAt(fitted.length - 1) : 0;
  if (finalCodeUnit >= 0xD800 && finalCodeUnit <= 0xDBFF) fitted = fitted.slice(0, -1);
  const boundary = fitted.lastIndexOf(' ');
  if (boundary >= 140) fitted = fitted.slice(0, boundary);
  return fitted.trim();
}

function normalizeSearchTerms(value: unknown, summary: string): string[] {
  const candidates = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  const terms = [...new Set(candidates
    .filter((item): item is string => typeof item === 'string')
    .map(fitSearchTerm)
    .filter(Boolean))]
    .slice(0, 4);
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
      searchTerms: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', minLength: 1, maxLength: 180 } },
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
    // leaves this parser; catalogue search remains bounded to four practical terms.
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

function parsePersonalContext(value: unknown): AiDjPersonalContextV1 | undefined {
  const raw = inspectObject(value, 12_000);
  if (!raw || Object.keys(raw).some((key) => !['appLanguage', 'localTime', 'tasteProfile'].includes(key)) ||
      (raw.appLanguage !== 'vi' && raw.appLanguage !== 'en')) return undefined;
  if (raw.localTime !== undefined && !isText(raw.localTime, 80)) return undefined;
  let tasteProfile: AiDjTasteSnapshot | undefined;
  if (raw.tasteProfile !== undefined) {
    const taste = inspectObject(raw.tasteProfile, 10_000);
    if (!taste || Object.keys(taste).some((key) => !['windowDays', 'playCount', 'topArtists', 'topGenres', 'favoriteTracks', 'recentlyPlayed', 'likedTracks'].includes(key)) ||
        taste.windowDays !== 90 || !Number.isSafeInteger(taste.playCount) || (taste.playCount as number) < 0 || (taste.playCount as number) > 100_000) return undefined;
    const textList = (input: unknown, max: number): readonly string[] | undefined =>
      Array.isArray(input) && input.length <= max && input.every((item) => isText(item, 100))
        ? Object.freeze((input as string[]).map((item) => item.trim()))
        : undefined;
    const trackList = (input: unknown): readonly { readonly title: string; readonly artist: string }[] | undefined => {
      if (!Array.isArray(input) || input.length > 12) return undefined;
      const result: Array<{ readonly title: string; readonly artist: string }> = [];
      for (const item of input) {
        const track = inspectObject(item, 512);
        if (!track || Object.keys(track).some((key) => !['title', 'artist'].includes(key)) || !isText(track.title, 100) || !isText(track.artist, 100)) return undefined;
        result.push(Object.freeze({ title: track.title.trim(), artist: track.artist.trim() }));
      }
      return Object.freeze(result);
    };
    const topArtists = textList(taste.topArtists, 10);
    const topGenres = textList(taste.topGenres, 8);
    const favoriteTracks = trackList(taste.favoriteTracks);
    const recentlyPlayed = trackList(taste.recentlyPlayed);
    const likedTracks = trackList(taste.likedTracks);
    if (!topArtists || !topGenres || !favoriteTracks || !recentlyPlayed || !likedTracks) return undefined;
    tasteProfile = Object.freeze({
      windowDays: 90,
      playCount: taste.playCount as number,
      topArtists,
      topGenres,
      favoriteTracks,
      recentlyPlayed,
      likedTracks,
    });
  }
  return Object.freeze({
    appLanguage: raw.appLanguage,
    ...(typeof raw.localTime === 'string' ? { localTime: raw.localTime.trim() } : {}),
    ...(tasteProfile ? { tasteProfile } : {}),
  });
}

export const aiDjInputSchema: RuntimeSchema<AiDjInputV1> = Object.freeze({
  id: 'ai-dj-input',
  version: 1,
  parse(input: unknown): ValidationResult<AiDjInputV1> {
    const raw = inspectObject(input, 20_000);
    if (!raw) return fail('input', 'type', 'Expected bounded plain JSON input');
    const allowed = new Set(['prompt', 'personalContext', 'target', 'useListeningTaste', 'avoidRecentlyPlayed', 'explicitMode', 'sources', 'systemPrompt', 'temperature', 'memoryNotes']);
    if (Object.keys(raw).some((key) => !allowed.has(key))) return fail('input', 'invalid_value', 'Input contains an unknown field');
    if (raw.systemPrompt !== undefined && (typeof raw.systemPrompt !== 'string' || raw.systemPrompt.length > 4_000)) return fail('systemPrompt', 'invalid_value', 'System prompt must be at most 4000 characters');
    if (raw.temperature !== undefined && (typeof raw.temperature !== 'number' || !Number.isFinite(raw.temperature) || raw.temperature < 0 || raw.temperature > 1)) return fail('temperature', 'invalid_value', 'Temperature must be between 0 and 1');
    const personalContext = raw.personalContext === undefined ? undefined : parsePersonalContext(raw.personalContext);
    if (raw.personalContext !== undefined && !personalContext) return fail('personalContext', 'invalid_value', 'Personal context does not match the bounded, consented profile schema');
    let memoryNotes: string[] | undefined;
    if (raw.memoryNotes !== undefined) {
      if (!Array.isArray(raw.memoryNotes) || raw.memoryNotes.length > 20) return fail('memoryNotes', 'invalid_value', 'At most 20 notes');
      // Any bad entry rejects the whole list: silently dropping what the person wrote would change what is sent without saying so.
      const notes: string[] = [];
      for (const entry of raw.memoryNotes) {
        if (typeof entry !== 'string') return fail('memoryNotes', 'invalid_value', 'Notes must be strings');
        const trimmed = entry.trim();
        if (!trimmed.length || trimmed.length > 160) return fail('memoryNotes', 'invalid_value', 'Notes must be 1–160 characters');
        notes.push(trimmed);
      }
      if (!notes.length) return fail('memoryNotes', 'invalid_value', 'Notes must be non-empty');
      memoryNotes = notes;
    }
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
        ...(personalContext ? { personalContext } : {}),
        target: raw.target as AiDjTarget,
        useListeningTaste: raw.useListeningTaste,
        avoidRecentlyPlayed: raw.avoidRecentlyPlayed,
        explicitMode: raw.explicitMode as AiDjExplicitMode,
        sources: Object.freeze([...(raw.sources as AiDjCatalogSource[])]),
        ...(typeof raw.systemPrompt === 'string' ? { systemPrompt: raw.systemPrompt } : {}),
        ...(typeof raw.temperature === 'number' ? { temperature: raw.temperature } : {}),
        ...(memoryNotes ? { memoryNotes: Object.freeze(memoryNotes) } : {}),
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
    remoteCategories: Object.freeze(['prompt', 'local_preference', 'listening_history'] as const),
  }),
  dataManifest: Object.freeze({
    localCategories: Object.freeze([]),
    destinations: Object.freeze([
      Object.freeze({ id: 'ai-inference', kind: 'inference_provider' as const, label: 'AI inference provider', categories: Object.freeze(['prompt', 'local_preference', 'listening_history'] as const) }),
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
    const dataCategories: AiDataCategory[] = ['prompt'];
    if (input.personalContext?.localTime) dataCategories.push('local_preference');
    if (input.personalContext?.tasteProfile) dataCategories.push('listening_history');
    if (input.memoryNotes?.length) dataCategories.push('memory');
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
        // The person's own notes, labelled as theirs so the model can tell them from the request.
        ...(input.memoryNotes?.length
          ? [{
              role: 'system' as const,
              content: [
                input.personalContext?.appLanguage === 'vi'
                  ? 'Điều người dùng đã tự ghi nhớ (do họ đặt, không phải suy đoán):'
                  : 'Notes the person chose to keep (their words, not guesses):',
                // Trim again here: a caller that skips the schema must not leak raw spacing to the provider.
                ...input.memoryNotes.map((note) => `- ${note.trim().slice(0, 160)}`),
              ].join('\n'),
            }]
          : []),
        {
          role: 'user',
          content: JSON.stringify({
            request: input.prompt,
            appLanguage: input.personalContext?.appLanguage || 'en',
            target: input.target,
            explicitMode: input.explicitMode,
            ...(input.personalContext ? { personalContext: input.personalContext } : {}),
          }),
        },
      ],
      dataCategories,
      temperature: input.temperature ?? 0.2,
      maxOutputBytes: 4_096,
    });
    if (response.status !== 'completed') throw makeAiServiceError('invalid_output', runtime.requestId);
    const parsed = aiDjIntentSchema.parse(response.output);
    if (!parsed.ok) throw makeAiServiceError('invalid_output', runtime.requestId, undefined, undefined, parsed.issues[0]?.path);
    return parsed.value;
  },
});
