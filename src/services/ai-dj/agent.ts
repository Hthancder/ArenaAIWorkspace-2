// AI DJ agent — a real conversation with tools, not one call.
//
// The v1 feature (`ai-dj`) makes exactly one model call: prompt in, a validated search intent
// out, and the app does everything else. That is safe and predictable, but it is not a DJ you can
// talk to: it cannot look something up and then change its mind, cannot say "only three matches,
// want me to widen it?", and cannot act on your behalf.
//
// This feature is the multi-turn loop. The runtime already supports it — `generate()` can answer
// with `tool_calls`, `executeTool()` dispatches registered tools, and the custom provider streams
// both text and tool-call deltas. What was missing was a feature that uses it.
//
// What the model may do, and what it may not:
//
//   tools (read)      search the catalogues, ask what is playing, check the candidate pool
//   tools (propose)   put tracks in the queue — but ONLY as a proposal. The tool returns a
//                     proposal ID; the user taps to accept. Nothing the model calls can start,
//                     stop or reorder playback.
//
// Every tool is app-registered and closed (AiToolRegistry refuses dynamic tools). Arguments are
// re-validated locally. The loop is bounded by the feature budget: calls, tool calls, per-tool
// calls, result bytes and wall clock.

import type {
  AiFeatureDefinition,
  ProviderMessage,
  AiFeatureRuntime,
  AiDataCategory,
  AiStreamEvent,
  RuntimeSchema,
  ValidationResult,
} from '../ai/contracts/types';
import type { Track } from '../../types/music';
import { isPlainRecord, validateJsonValue } from '../ai/contracts/validation';
import { makeAiServiceError } from '../ai/runtime/errors';
import { AI_DJ_CATALOG_SOURCES, type AiDjCatalogSource } from './catalogSearch';

export const AI_DJ_AGENT_FEATURE_ID = 'ai-dj-agent';

export const AI_DJ_AGENT_TOOLS = Object.freeze({
  search: 'dj-search-catalogue',
  nowPlaying: 'dj-now-playing',
  propose: 'dj-propose-queue',
});

/** Hard ceiling on the whole conversation turn, tool round trips included. */
export const AI_DJ_AGENT_DEADLINE_MS = 120_000;

/** How many turns of the conversation are sent back to the model. */
export const AI_DJ_AGENT_MAX_HISTORY = 12;

export interface AiDjAgentTurn {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

export interface AiDjAgentContext {
  readonly appLanguage: 'vi' | 'en';
  readonly nowPlaying?: { readonly title: string; readonly artist: string };
  readonly queueLength: number;
  /** Sources the app actually has enabled; the model may not invent one. */
  readonly sources: readonly AiDjCatalogSource[];
}

export interface AiDjAgentInputV1 {
  readonly message: string;
  readonly history: readonly AiDjAgentTurn[];
  readonly context: AiDjAgentContext;
}

/** What the user sees the agent doing, while it does it. */
export type AiDjAgentActivity =
  | { readonly kind: 'thinking' }
  | { readonly kind: 'writing'; readonly text: string }
  | { readonly kind: 'searching'; readonly queries: readonly string[] }
  | { readonly kind: 'reading_now_playing' }
  | { readonly kind: 'proposing'; readonly trackCount: number };

export interface AiDjAgentProposal {
  readonly proposalId: string;
  readonly tracks: readonly Track[];
  /** One short sentence the agent wrote about this proposal, shown above the tracks. */
  readonly note?: string;
}

export interface AiDjAgentOutputV1 {
  readonly reply: string;
  /** Present only when the agent actually called the propose tool. Never auto-played. */
  readonly proposal?: AiDjAgentProposal;
  readonly searched: boolean;
  readonly toolCallCount: number;
}

// ── schemas ───────────────────────────────────────────────────────────────

const fail = <T>(path: string, message: string): ValidationResult<T> => ({
  ok: false,
  issues: [{ path, code: 'invalid_value', message }],
});

const text = (value: unknown, max: number, min = 1): string | undefined =>
  typeof value === 'string' && value.trim().length >= min && value.trim().length <= max
    ? value.trim()
    : undefined;

export const aiDjAgentInputSchema: RuntimeSchema<AiDjAgentInputV1> = Object.freeze({
  id: 'ai-dj-agent-input',
  version: 1,
  parse(input: unknown): ValidationResult<AiDjAgentInputV1> {
    const checked = validateJsonValue(input, {
      maxDepth: 8, maxNodes: 600, maxStringBytes: 8_000,
      maxTotalBytes: 32_000, maxArrayLength: 40, maxObjectKeys: 24,
    });
    if (!checked.ok || !isPlainRecord(checked.value)) return fail('input', 'Expected a bounded plain object');
    const raw = checked.value;
    const message = text(raw.message, 2_000);
    if (!message) return fail('message', 'Expected 1–2000 characters');
    // The conversation is the UI's to own: keep the last AI_DJ_AGENT_MAX_HISTORY turns rather than
    // refusing a long chat. Only a genuinely unbounded array is rejected.
    if (!Array.isArray(raw.history) || raw.history.length > 40) {
      return fail('history', 'Expected an array of at most 40 turns');
    }
    const history: AiDjAgentTurn[] = [];
    for (const entry of raw.history) {
      if (!isPlainRecord(entry)) return fail('history', 'Expected turn objects');
      const role = entry.role === 'user' || entry.role === 'assistant' ? entry.role : undefined;
      const content = text(entry.content, 2_000);
      if (!role || !content) return fail('history', 'Expected {role, content}');
      history.push({ role, content });
    }
    const ctx = raw.context;
    if (!isPlainRecord(ctx)) return fail('context', 'Expected a context object');
    const appLanguage = ctx.appLanguage === 'vi' ? 'vi' : ctx.appLanguage === 'en' ? 'en' : undefined;
    if (!appLanguage) return fail('context.appLanguage', 'Expected vi or en');
    if (!Array.isArray(ctx.sources) || ctx.sources.length > AI_DJ_CATALOG_SOURCES.length) {
      return fail('context.sources', 'Expected a bounded source array');
    }
    const sources = ctx.sources.filter((source): source is AiDjCatalogSource =>
      typeof source === 'string' && (AI_DJ_CATALOG_SOURCES as readonly string[]).includes(source));
    if (!sources.length) return fail('context.sources', 'At least one enabled source is required');
    const queueLength = Number(ctx.queueLength);
    if (!Number.isSafeInteger(queueLength) || queueLength < 0 || queueLength > 10_000) {
      return fail('context.queueLength', 'Expected a bounded integer');
    }
    let nowPlaying: AiDjAgentContext['nowPlaying'];
    if (isPlainRecord(ctx.nowPlaying)) {
      const title = text(ctx.nowPlaying.title, 200);
      const artist = text(ctx.nowPlaying.artist, 200);
      if (title && artist) nowPlaying = { title, artist };
    }
    return {
      ok: true,
      value: {
        message,
        history: history.slice(-AI_DJ_AGENT_MAX_HISTORY),
        context: { appLanguage, sources, queueLength, ...(nowPlaying ? { nowPlaying } : {}) },
      },
    };
  },
});

export const aiDjAgentOutputSchema: RuntimeSchema<AiDjAgentOutputV1> = Object.freeze({
  id: 'ai-dj-agent-output',
  version: 1,
  parse(input: unknown): ValidationResult<AiDjAgentOutputV1> {
    if (!isPlainRecord(input)) return fail('output', 'Expected a plain object');
    const reply = text(input.reply, 4_000);
    if (!reply) return fail('reply', 'Expected 1–4000 characters');
    let proposal: AiDjAgentProposal | undefined;
    if (input.proposal !== undefined && input.proposal !== null) {
      if (!isPlainRecord(input.proposal)) return fail('proposal', 'Expected a plain object');
      const proposalId = text(input.proposal.proposalId, 100);
      if (!proposalId) return fail('proposal.proposalId', 'Expected an ID');
      if (!Array.isArray(input.proposal.tracks) || input.proposal.tracks.length > 40) {
        return fail('proposal.tracks', 'Expected a bounded track array');
      }
      proposal = {
        proposalId,
        tracks: input.proposal.tracks as Track[],
        ...(text(input.proposal.note, 300) ? { note: text(input.proposal.note, 300)! } : {}),
      };
    }
    return {
      ok: true,
      value: {
        reply,
        ...(proposal ? { proposal } : {}),
        searched: input.searched === true,
        toolCallCount: Number.isSafeInteger(input.toolCallCount) ? (input.toolCallCount as number) : 0,
      },
    };
  },
});

// ── provider-facing schemas for the tools ─────────────────────────────────

export const djSearchArgsSchema: RuntimeSchema<{ queries: string[] }> = Object.freeze({
  id: 'dj-search-args',
  version: 1,
  jsonSchema: Object.freeze({
    type: 'object',
    additionalProperties: false,
    required: ['queries'],
    properties: {
      queries: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', minLength: 1, maxLength: 160 } },
    },
  }),
  parse(input: unknown): ValidationResult<{ queries: string[] }> {
    if (!isPlainRecord(input) || !Array.isArray(input.queries)) return fail('queries', 'Expected an array');
    const queries = input.queries
      .filter((query): query is string => typeof query === 'string')
      .map((query) => query.trim())
      .filter((query) => query.length > 0 && query.length <= 160)
      .slice(0, 3);
    if (!queries.length) return fail('queries', 'Expected 1–3 queries');
    return { ok: true, value: { queries } };
  },
});

export const djNowPlayingArgsSchema: RuntimeSchema<Record<string, never>> = Object.freeze({
  id: 'dj-now-playing-args',
  version: 1,
  jsonSchema: Object.freeze({ type: 'object', additionalProperties: false, required: [], properties: {} }),
  parse(): ValidationResult<Record<string, never>> {
    return { ok: true, value: {} };
  },
});

export const djProposeArgsSchema: RuntimeSchema<{ trackIds: string[]; note?: string }> = Object.freeze({
  id: 'dj-propose-args',
  version: 1,
  jsonSchema: Object.freeze({
    type: 'object',
    additionalProperties: false,
    required: ['trackIds', 'note'],
    properties: {
      // The model may only name tracks the app just returned to it — never invent one.
      trackIds: { type: 'array', minItems: 1, maxItems: 40, items: { type: 'string', minLength: 1, maxLength: 200 } },
      note: { type: 'string', maxLength: 300 },
    },
  }),
  parse(input: unknown): ValidationResult<{ trackIds: string[]; note?: string }> {
    if (!isPlainRecord(input) || !Array.isArray(input.trackIds)) return fail('trackIds', 'Expected an array');
    const trackIds = input.trackIds
      .filter((id): id is string => typeof id === 'string')
      .map((id) => id.trim())
      .filter((id) => id.length > 0 && id.length <= 200)
      .slice(0, 40);
    if (!trackIds.length) return fail('trackIds', 'Expected 1–40 track IDs');
    const note = text(input.note, 300);
    return { ok: true, value: { trackIds, ...(note ? { note } : {}) } };
  },
});

// ── the loop ──────────────────────────────────────────────────────────────

/** Tool result the runtime hands to the model as the tool message. Must stay small. */
export interface DjSearchToolResult {
  readonly tracks: ReadonlyArray<{ readonly id: string; readonly title: string; readonly artist: string; readonly seconds: number }>;
  readonly note?: string;
}

const describeTrack = (track: Track) => ({
  id: track.id.slice(0, 200),
  title: track.title.slice(0, 120),
  artist: (track.artists?.[0] || track.artist || '').slice(0, 120),
  seconds: Number.isFinite(track.durationSec) ? Math.max(0, Math.round(track.durationSec)) : 0,
});

export function buildAiDjAgentSystemPrompt(language: 'vi' | 'en'): string {
  const base = [
    'You are the DJ inside HolySic, a music player. You talk to the person who is listening and you can look things up.',
    'You have tools. Use them instead of guessing: search the catalogue before naming any song, and read what is playing before talking about it.',
    'You never start, stop, skip or reorder playback yourself. To offer songs you call the propose tool; the person then decides. Say plainly that you are offering them.',
    'Never invent song titles, artists, IDs or playback facts. If a search returns nothing useful, say so and suggest a different angle — do not fill the gap with plausible-sounding music.',
    'Keep replies short and conversational: two or three sentences. No lists of everything you searched for, no markdown headings.',
    'Do not claim to know the person\'s mood, energy level, BPM or the emotional arc of the music: the app has no such data.',
  ].join(' ');
  const localised =
    language === 'vi'
      ? ' Trả lời bằng tiếng Việt, giữ nguyên tên bài và tên nghệ sĩ như catalogue.'
      : ' Reply in English, keeping song and artist names exactly as the catalogue spells them.';
  return base + localised;
}

function toProviderMessages(input: AiDjAgentInputV1): ProviderMessage[] {
  const context = input.context;
  const contextLine = [
    context.nowPlaying ? `now playing: ${context.nowPlaying.title} — ${context.nowPlaying.artist}` : 'nothing is playing',
    `queue: ${context.queueLength} tracks`,
    `enabled sources: ${context.sources.join(', ')}`,
    `app language: ${context.appLanguage}`,
  ].join(' · ');
  return [
    { role: 'system', content: buildAiDjAgentSystemPrompt(context.appLanguage) },
    { role: 'system', content: `Current state — ${contextLine}` },
    ...input.history.map((turn): ProviderMessage => ({ role: turn.role, content: turn.content })),
    { role: 'user', content: input.message },
  ];
}

/**
 * The agent turn. Bounded explicitly rather than by hope: at most `MAX_TOOL_ROUNDS` round trips
 * after which the model must answer in words, and the runtime budget is enforced underneath.
 */
const MAX_TOOL_ROUNDS = 4;

export interface AiDjAgentRuntime extends AiFeatureRuntime {
  /** App-owned: run the catalogue search and remember the tracks the model may reference. */
  searchCatalogue(queries: readonly string[]): Promise<readonly Track[]>;
  /** App-owned: what is playing right now. */
  readNowPlaying(): Promise<{ title: string; artist: string } | undefined>;
  /** App-owned: turn a set of already-seen track IDs into a proposal the UI can offer. */
  proposeTracks(trackIds: readonly string[], note?: string): Promise<AiDjAgentProposal | undefined>;
}

export const aiDjAgentFeature: AiFeatureDefinition<AiDjAgentInputV1, AiDjAgentOutputV1> = Object.freeze({
  id: AI_DJ_AGENT_FEATURE_ID,
  version: 1,
  inputSchema: aiDjAgentInputSchema,
  outputSchema: aiDjAgentOutputSchema,
  generationSchemas: Object.freeze([aiDjAgentOutputSchema]),
  promptVersion: 'ai-dj-agent-v1',
  allowedToolIds: Object.freeze([AI_DJ_AGENT_TOOLS.search, AI_DJ_AGENT_TOOLS.nowPlaying, AI_DJ_AGENT_TOOLS.propose]),
  allowedMemoryNamespaces: Object.freeze([]),
  contextPolicy: Object.freeze({
    allowedLocalCategories: Object.freeze([]),
    allowedMemoryNamespaces: Object.freeze([]),
    remoteCategories: Object.freeze(['prompt', 'catalogue_query', 'library'] as const),
  }),
  dataManifest: Object.freeze({
    localCategories: Object.freeze([]),
    destinations: Object.freeze([
      Object.freeze({
        id: 'ai-inference',
        kind: 'inference_provider' as const,
        label: 'AI inference provider',
        categories: Object.freeze(['prompt', 'catalogue_query'] as const),
      }),
      Object.freeze({
        id: 'ai-dj-catalogue',
        kind: 'catalogue' as const,
        label: 'Music catalogues',
        categories: Object.freeze(['catalogue_query'] as const),
      }),
    ]),
  }),
  budget: Object.freeze({
    deadlineMs: AI_DJ_AGENT_DEADLINE_MS,
    maxProviderCalls: 5,          // the agent loop
    maxToolCalls: 8,
    maxCallsPerTool: 4,
    maxToolConcurrency: 1,        // one thing at a time reads as a person working
    maxInputBytes: 48_000,        // the conversation grows with every round trip
    maxOutputBytes: 16_000,
    maxToolResultBytes: 12_000,
  }),
  async run(input: AiDjAgentInputV1, runtime: AiFeatureRuntime): Promise<AiDjAgentOutputV1> {
    const agent = runtime as AiDjAgentRuntime;
    if (typeof agent.searchCatalogue !== 'function') {
      throw makeAiServiceError('unsupported', runtime.requestId);
    }
    const messages: ProviderMessage[] = toProviderMessages(input);
    const seenIds = new Set<string>();
    let searched = false;
    let toolCallCount = 0;
    let proposal: AiDjAgentProposal | undefined;
    const dataCategories: AiDataCategory[] = ['prompt'];

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const forceAnswer = round === MAX_TOOL_ROUNDS;
      const response = await runtime.generate({
        schemaId: aiDjAgentOutputSchema.id,
        schemaVersion: aiDjAgentOutputSchema.version,
        messages,
        ...(forceAnswer ? {} : { tools: aiDjAgentFeature.allowedToolIds, toolChoice: 'auto' as const }),
        dataCategories,
        temperature: 0.4,
        maxOutputBytes: 16_000,
      });

      if (response.status === 'tool_calls') {
        if (forceAnswer) break; // out of rounds: answer in words on the next pass
        toolCallCount += response.calls.length;
        for (const call of response.calls) {
          // The provider returns raw args; the runtime already validated them against the tool's
          // registered schema before handing them over.
          if (call.toolId === AI_DJ_AGENT_TOOLS.search) {
            const parsed = djSearchArgsSchema.parse(call.args);
            if (!parsed.ok) continue;
            messages.push({ role: 'tool', content: JSON.stringify({ tool: 'search', queries: parsed.value.queries }) });
            const tracks = await agent.searchCatalogue(parsed.value.queries);
            searched = true;
            tracks.forEach((track) => seenIds.add(track.id));
            messages.push({
              role: 'tool',
              content: JSON.stringify({
                tool: 'search',
                results: tracks.slice(0, 24).map(describeTrack),
                note: tracks.length ? `${tracks.length} tracks` : 'no results — try a different angle',
              }),
            });
            continue;
          }
          if (call.toolId === AI_DJ_AGENT_TOOLS.nowPlaying) {
            const now = await agent.readNowPlaying();
            messages.push({
              role: 'tool',
              content: JSON.stringify({ tool: 'now_playing', ...(now ? { now } : { nothingPlaying: true }) }),
            });
            continue;
          }
          if (call.toolId === AI_DJ_AGENT_TOOLS.propose) {
            const parsed = djProposeArgsSchema.parse(call.args);
            if (!parsed.ok) continue;
            // Only tracks the app itself returned this turn may be proposed.
            const allowed = parsed.value.trackIds.filter((id) => seenIds.has(id));
            if (!allowed.length) {
              messages.push({
                role: 'tool',
                content: JSON.stringify({
                  tool: 'propose',
                  rejected: true,
                  reason: 'those track IDs were not in any search result — search first, then propose',
                }),
              });
              continue;
            }
            const built = await agent.proposeTracks(allowed, parsed.value.note);
            if (!built) continue;
            proposal = built;
            messages.push({
              role: 'tool',
              content: JSON.stringify({
                tool: 'propose',
                accepted: true,
                proposalId: built.proposalId,
                trackCount: built.tracks.length,
              }),
            });
            continue;
          }
          // A tool the feature did not declare cannot arrive (the runtime rejects it), but be safe.
        }
        continue;
      }

      if (response.status === 'completed') {
        const output = aiDjAgentOutputSchema.parse(response.output);
        if (!output.ok) throw makeAiServiceError('invalid_output', runtime.requestId, undefined, undefined, output.issues[0]?.path);
        return Object.freeze({
          reply: output.value.reply,
          ...(proposal ? { proposal } : {}),
          searched,
          toolCallCount,
        });
      }
      if (response.status === 'refused') throw makeAiServiceError('provider_refused', runtime.requestId);
      if (response.status === 'incomplete') throw makeAiServiceError('incomplete_response', runtime.requestId);
    }
    throw makeAiServiceError('invalid_output', runtime.requestId);
  },
});

/** Map a runtime stream event to what the UI should show the person. */
export function aiDjAgentActivity(event: AiStreamEvent): AiDjAgentActivity | undefined {
  switch (event.type) {
    case 'tool_started':
      if (event.toolId === AI_DJ_AGENT_TOOLS.search) {
        const args = event.arguments as { queries?: unknown } | undefined;
        const queries = Array.isArray(args?.queries)
          ? args.queries.filter((q): q is string => typeof q === 'string').slice(0, 3)
          : [];
        return { kind: 'searching', queries };
      }
      if (event.toolId === AI_DJ_AGENT_TOOLS.nowPlaying) return { kind: 'reading_now_playing' };
      if (event.toolId === AI_DJ_AGENT_TOOLS.propose) {
        const args = event.arguments as { trackIds?: unknown } | undefined;
        const count = Array.isArray(args?.trackIds) ? args.trackIds.length : 0;
        return { kind: 'proposing', trackCount: count };
      }
      return { kind: 'thinking' };
    case 'text_delta':
      return { kind: 'writing', text: event.delta };
    default:
      return undefined;
  }
}
