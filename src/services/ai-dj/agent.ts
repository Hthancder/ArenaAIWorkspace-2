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
import { DEFAULT_CONTEXT_BUDGET, planContext } from './contextPlan';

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
  /**
   * Notes the person chose to keep. Injected as a labelled system block, never as their words, and
   * only when memory sharing is on. Bounded by the schema.
   */
  readonly memory?: string;
  /** Overrides the settings default for this turn (the UI passes the configured window). */
  readonly contextBudget?: { readonly contextWindowTokens: number; readonly reserveForOutputTokens: number; readonly charsPerToken: number; readonly maxHistoryTurns: number };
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
  /** Set by the app, not the model: how many older turns were dropped to fit the context window. */
  readonly droppedTurns?: number;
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
    // Memory block: bounded, and a caller that sends more than this is refused rather than trimmed
    // silently, because an oversized memory block is a bug in the caller, not a long note.
    const memory = text(raw.memory, 2_000, 0);
    if (raw.memory !== undefined && !memory) return fail('memory', 'Expected 1–2000 characters');
    let contextBudget: AiDjAgentInputV1['contextBudget'];
    if (raw.contextBudget !== undefined) {
      if (!isPlainRecord(raw.contextBudget)) return fail('contextBudget', 'Expected an object');
      const window = Number(raw.contextBudget.contextWindowTokens);
      const reserve = Number(raw.contextBudget.reserveForOutputTokens);
      const ratio = Number(raw.contextBudget.charsPerToken);
      const turns = Number(raw.contextBudget.maxHistoryTurns);
      if (!Number.isSafeInteger(window) || window < 1_024 || window > 2_000_000) return fail('contextBudget.contextWindowTokens', 'Out of range');
      if (!Number.isSafeInteger(reserve) || reserve < 0 || reserve > window / 2) return fail('contextBudget.reserveForOutputTokens', 'Out of range');
      if (!Number.isFinite(ratio) || ratio < 1 || ratio > 8) return fail('contextBudget.charsPerToken', 'Out of range');
      if (!Number.isSafeInteger(turns) || turns < 0 || turns > 40) return fail('contextBudget.maxHistoryTurns', 'Out of range');
      contextBudget = { contextWindowTokens: window, reserveForOutputTokens: reserve, charsPerToken: ratio, maxHistoryTurns: turns };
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
        ...(memory ? { memory } : {}),
        ...(contextBudget ? { contextBudget } : {}),
      },
    };
  },
});

export const aiDjAgentOutputSchema: RuntimeSchema<AiDjAgentOutputV1> = Object.freeze({
  id: 'ai-dj-agent-output',
  version: 1,
  /**
   * Required: the feature registry refuses to register a generation schema without one, and it does
   * so while the module is being imported — a missing spec here is a launch crash, not a bad reply.
   *
   * The model returns prose only. The proposal is attached by the app after the run
   * (`withAiDjAgentProposal`), so it must NOT be part of the provider schema: the model is never
   * asked for track data, and a strict provider cannot be made to invent a `proposal` field.
   */
  jsonSchema: Object.freeze({
    type: 'object',
    additionalProperties: false,
    required: ['reply', 'searched', 'toolCallCount'],
    properties: {
      reply: { type: 'string', minLength: 1, maxLength: 4_000 },
      searched: { type: 'boolean' },
      toolCallCount: { type: 'integer', minimum: 0, maximum: 64 },
    },
  }),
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
        ...(Number.isSafeInteger(input.droppedTurns) && (input.droppedTurns as number) > 0
          ? { droppedTurns: input.droppedTurns as number }
          : {}),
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

function toProviderMessages(input: AiDjAgentInputV1): { messages: ProviderMessage[]; plan: ReturnType<typeof planContext<ProviderMessage>> } {
  const context = input.context;
  const contextLine = [
    context.nowPlaying ? `now playing: ${context.nowPlaying.title} — ${context.nowPlaying.artist}` : 'nothing is playing',
    `queue: ${context.queueLength} tracks`,
    `enabled sources: ${context.sources.join(', ')}`,
    `app language: ${context.appLanguage}`,
  ].join(' · ');
  // The head is what every request must carry: who the DJ is, what is happening, and what the person
  // asked it to remember. History is what gets trimmed when the window is small.
  const head: ProviderMessage[] = [
    { role: 'system', content: buildAiDjAgentSystemPrompt(context.appLanguage) },
    { role: 'system', content: `Current state — ${contextLine}` },
  ];
  if (input.memory) head.push({ role: 'system', content: input.memory });
  const plan = planContext(
    {
      head,
      history: input.history.map((turn): ProviderMessage => ({ role: turn.role, content: turn.content })),
      tail: [{ role: 'user', content: input.message }],
    },
    input.contextBudget ?? DEFAULT_CONTEXT_BUDGET
  );
  return { messages: [...plan.messages], plan };
}

/**
 * The agent turn. Bounded explicitly rather than by hope: at most `MAX_TOOL_ROUNDS` round trips
 * after which the model must answer in words, and the runtime budget is enforced underneath.
 */
const MAX_TOOL_ROUNDS = 4;

/**
 * What the model is told when a tool fails. Plain language, no internal codes: the point is that it
 * can adapt (search differently, answer honestly) instead of the run collapsing.
 */
const TOOL_ERROR_MESSAGES: Record<string, string> = Object.freeze({
  policy_rejected: 'that call was refused by the app — it is not allowed for this feature',
  unsupported: 'that tool is not available',
  tool_error: 'the tool failed to produce a result',
  invalid_response: 'the tool returned something unusable',
});

/** Read track IDs out of a tool result without trusting its shape. */
function collectTrackIds(result: unknown, into: Set<string>): void {
  const record = result as { tracks?: unknown; now?: unknown } | undefined;
  const rows = Array.isArray(record?.tracks) ? record.tracks : Array.isArray(record?.now) ? record.now : [];
  for (const row of rows) {
    const id = (row as { id?: unknown } | undefined)?.id;
    if (typeof id === 'string' && id.length > 0 && id.length <= 200) into.add(id);
  }
}

/**
 * Attach the proposal the propose tool actually built to the model's reply.
 *
 * The model cannot say what it offered, and the feature cannot see the track objects — only the app
 * can, because it is the app that resolved them. So the app holds the proposal it built for this
 * turn and merges it here. Pure, so the merge is testable without a provider.
 */
export function withAiDjAgentProposal(
  value: AiDjAgentOutputV1,
  proposal: AiDjAgentProposal | undefined
): AiDjAgentOutputV1 {
  return proposal ? { ...value, proposal } : value;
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
    // What the agent actually sends: the person's words, and the query text the search tool hands
    // to the catalogues. It does not read the library, so it does not declare one.
    remoteCategories: Object.freeze(['prompt', 'catalogue_query'] as const),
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
    maxToolResultBytes: 12_000,   // one search result, 24 tracks with IDs and titles
    maxToolResultTotalBytes: 64_000, // the whole conversation's tool traffic, ~5 rounds

  }),
  async run(input: AiDjAgentInputV1, runtime: AiFeatureRuntime): Promise<AiDjAgentOutputV1> {
    const { messages, plan } = toProviderMessages(input);
    const seenIds = new Set<string>();
    let searched = false;
    let toolCallCount = 0;
    const dataCategories: AiDataCategory[] = ['prompt'];

    // The runtime refuses a generate() call past `maxProviderCalls`. Leaving that collision to the
    // runtime means the turn ends in a generic policy error instead of an answer, so the agent
    // stops one round earlier and asks for prose with the tools withdrawn.
    const answerRound = Math.min(MAX_TOOL_ROUNDS, aiDjAgentFeature.budget.maxProviderCalls - 1);
    for (let round = 0; round <= answerRound; round++) {
      const forceAnswer = round === answerRound;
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
        // Replay the call the model made before replaying its results. Without this the next
        // request contains tool output the model has no record of asking for — which is how a tool
        // round stalls halfway through a conversation.
        messages.push({
          role: 'assistant',
          content: '',
          toolCalls: response.calls.map((call) => ({
            callId: call.callId,
            toolId: call.toolId,
            arguments: JSON.stringify(call.args ?? {}),
          })),
        });
        for (const call of response.calls) {
          // Every app capability goes through `executeTool`: the runtime enforces the feature's
          // tool allowlist, the tool's permission and schema, its timeout, the result byte ceiling
          // and the redaction rules. `agentTools.ts` holds the three definitions; the app supplies
          // what they read and where the proposal goes.
          let payload: { tool: string; result?: unknown; error?: string };
          try {
            const result = await runtime.executeTool(call.toolId, call.args);
            // Everything the model may name has to come from the app; a tool's own output is the
            // only place a track ID can enter this run.
            collectTrackIds(result, seenIds);
            if (call.toolId === AI_DJ_AGENT_TOOLS.search) searched = true;
            payload = { tool: call.toolId, result: result ?? null };
          } catch (error) {
            // A tool that fails, times out or is refused must still answer the call, or the
            // conversation has a dangling tool_call and the provider rejects the whole request.
            // The model gets a readable reason and can carry on; the run does not die here.
            const code = (error as { code?: string } | undefined)?.code ?? 'tool_error';
            if (code === 'cancelled' || code === 'timeout') throw error;
            payload = { tool: call.toolId, error: TOOL_ERROR_MESSAGES[code] ?? TOOL_ERROR_MESSAGES.tool_error };
          }
          messages.push({
            role: 'tool',
            toolCallId: call.callId,
            name: call.toolId,
            content: JSON.stringify(payload),
          });
        }
        continue;
      }

      if (response.status === 'completed') {
        const output = aiDjAgentOutputSchema.parse(response.output);
        if (!output.ok) throw makeAiServiceError('invalid_output', runtime.requestId, undefined, undefined, output.issues[0]?.path);
        return Object.freeze({
          reply: output.value.reply,
          ...(plan.trimmed ? { droppedTurns: plan.droppedTurns } : {}),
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
    case 'tool_progress':
      // The tool itself reported what it is doing ("đang tìm trong catalogue · ngọt"). Prefer that
      // over the generic label: it is the difference between a spinner and visible work.
      return { kind: 'searching', queries: event.detail ? [event.detail] : [event.title] };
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
      // The provider streams the *JSON envelope* of the reply (`{"reply":"…","searched":…}`), not
      // prose: every feature here forces `response_format: json_schema`. Appending it raw is how the
      // chat once showed `{"reply":"` on screen. `readingReply` below turns the envelope back into
      // the sentence the person is meant to read.
      return { kind: 'writing', text: event.delta };
    default:
      return undefined;
  }
}

/**
 * Turn the streamed JSON envelope into the sentence inside it.
 *
 * Streaming a structured response means the deltas are JSON, not prose. This reads `"reply": "…"`
 * out of the buffer as it arrives, handling an escaped quote and stopping at the end of the string,
 * so the chat can show the reply forming instead of showing its own wire format.
 *
 * Deliberately forgiving: a partial buffer is normal here. Before `"reply"` appears this returns
 * '', and an incomplete escape is not emitted until it is complete.
 */
export function streamedReplyText(buffer: string): string {
  const key = /"reply"\s*:\s*"/.exec(buffer);
  if (!key) return '';
  let out = '';
  let index = key.index + key[0].length;
  while (index < buffer.length) {
    const char = buffer[index];
    if (char === '\\') {
      const next = buffer[index + 1];
      if (next === undefined) break; // wait for the rest of the escape
      if (next === 'n') out += '\n';
      else if (next === 't') out += '\t';
      else if (next === 'u') {
        const hex = buffer.slice(index + 2, index + 6);
        if (hex.length < 4) break;
        const code = Number.parseInt(hex, 16);
        out += Number.isFinite(code) ? String.fromCharCode(code) : '';
        index += 6;
        continue;
      } else out += next;
      index += 2;
      continue;
    }
    if (char === '"') break;
    out += char;
    index += 1;
  }
  return out.slice(0, 4_000);
}
