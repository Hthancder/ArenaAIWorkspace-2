// How much conversation actually fits in a model's context window.
//
// Everything here is pure: given a message list and a budget, decide what to send. No storage, no
// React Native, no provider — so the trimming rules are testable, which is the only way to trust
// that a long conversation degrades instead of failing.
//
// Why it exists: the chat sent a fixed 12 turns and hoped. Context windows differ wildly between
// endpoints (8k, 32k, 128k, and gateways that lie), and "12 turns" is both too much for a small
// window and too little for a large one. The right unit is *your* budget, in tokens or bytes, and
// the rule when it overflows must be "drop the oldest turns", never "fail the request".

export interface AiContextBudget {
  /** Total context window the model accepts, in tokens, as configured by the person. */
  readonly contextWindowTokens: number;
  /** Tokens reserved for the answer. Everything else may be used by the prompt. */
  readonly reserveForOutputTokens: number;
  /** Conservative characters-per-token. Vietnamese and code tokenise worse than English prose. */
  readonly charsPerToken: number;
  /** Hard cap on how many past turns are considered at all. */
  readonly maxHistoryTurns: number;
}

export const DEFAULT_CONTEXT_BUDGET: AiContextBudget = Object.freeze({
  contextWindowTokens: 8_192,
  reserveForOutputTokens: 1_024,
  // 3 is deliberately pessimistic: Vietnamese with diacritics is commonly 2–3 tokens per char,
  // and underestimating the budget is recoverable while overestimating means a rejected request.
  charsPerToken: 3,
  maxHistoryTurns: 12,
});

/**
 * Two presets, not a settings panel.
 *
 * Knowing whether your endpoint's window is 8k or 128k, how many tokens the answer needs, and what
 * a "chars per token" ratio means is model-provider trivia — and a person who guesses wrong gets
 * either a giant unhelpful prompt or a rejected request. Every one of those numbers used to be a
 * field in Settings. Now they are derived: pick one of two modes and the numbers follow, with the
 * worst case still guaranteed to fit.
 *
 * - `standard` — what most free/self-hosted OpenAI-compatible endpoints accept (8k). Safe default.
 * - `big` — a large window; sends more history *and* reserves more for the answer.
 */
export type AiContextSize = 'standard' | 'big';

export const AI_CONTEXT_SIZE_PRESETS: Record<AiContextSize, AiContextBudget> = Object.freeze({
  standard: DEFAULT_CONTEXT_BUDGET,
  big: Object.freeze({
    contextWindowTokens: 32_768,
    reserveForOutputTokens: 4_096,
    charsPerToken: DEFAULT_CONTEXT_BUDGET.charsPerToken,
    maxHistoryTurns: 40,
  }),
});

/** Recognize the *whole* persisted preset; custom history/output limits must not look standard. */
export function contextSizeOf(budget: AiContextBudget): AiContextSize | 'custom' {
  const b = normalizeContextBudget(budget);
  for (const size of ['standard', 'big'] as const) {
    const p = AI_CONTEXT_SIZE_PRESETS[size];
    if (b.contextWindowTokens === p.contextWindowTokens && b.reserveForOutputTokens === p.reserveForOutputTokens
        && b.maxHistoryTurns === p.maxHistoryTurns && b.charsPerToken === p.charsPerToken) return size;
  }
  return 'custom';
}

export const CONTEXT_WINDOW_MIN = 1_024;
export const CONTEXT_WINDOW_MAX = 2_000_000;

/** Draft fields reject invalid input as typed; never silently turn "-1"/"1.5" into 1/15. */
export function parseAiInteger(text: string, min: number, max: number): number | undefined {
  const raw = text.trim();
  if (!/^[0-9]{1,9}$/.test(raw)) return undefined;
  const value = Number(raw);
  return value >= min && value <= max ? value : undefined;
}

export function parseContextFields(window: string, reserve: string, turns: string, charsPerToken: number):
    { value: AiContextBudget; error?: undefined } | { error: 'window' | 'reserve' | 'turns'; value?: undefined } {
  const contextWindowTokens = parseAiInteger(window, CONTEXT_WINDOW_MIN, CONTEXT_WINDOW_MAX);
  if (contextWindowTokens === undefined) return { error: 'window' };
  const reserveForOutputTokens = parseAiInteger(reserve, 16, Math.floor(contextWindowTokens / 2));
  if (reserveForOutputTokens === undefined) return { error: 'reserve' };
  const maxHistoryTurns = parseAiInteger(turns, 0, 40);
  if (maxHistoryTurns === undefined) return { error: 'turns' };
  return { value: { contextWindowTokens, reserveForOutputTokens, maxHistoryTurns, charsPerToken } };
}

export function normalizeContextBudget(value: unknown): AiContextBudget {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return DEFAULT_CONTEXT_BUDGET;
  const raw = value as Record<string, unknown>;
  const window = Number(raw.contextWindowTokens);
  const reserve = Number(raw.reserveForOutputTokens);
  const ratio = Number(raw.charsPerToken);
  const turns = Number(raw.maxHistoryTurns);
  const bounded = (n: number, min: number, max: number, fallback: number) =>
    Number.isFinite(n) && Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  const contextWindowTokens = bounded(window, CONTEXT_WINDOW_MIN, CONTEXT_WINDOW_MAX, DEFAULT_CONTEXT_BUDGET.contextWindowTokens);
  return Object.freeze({
    contextWindowTokens,
    // The reserve can never eat the whole window: at least a quarter stays for the prompt.
    reserveForOutputTokens: Math.min(
      bounded(reserve, 0, 1_000_000, DEFAULT_CONTEXT_BUDGET.reserveForOutputTokens),
      Math.floor(contextWindowTokens / 2)
    ),
    charsPerToken: Number.isFinite(ratio) && ratio >= 1 && ratio <= 8 ? ratio : DEFAULT_CONTEXT_BUDGET.charsPerToken,
    maxHistoryTurns: bounded(turns, 0, 40, DEFAULT_CONTEXT_BUDGET.maxHistoryTurns),
  });
}

export interface AiBudgetedMessage {
  readonly role: string;
  readonly content: string;
}

/** Cheap, provider-free estimate. Never exact — always used conservatively. */
export function estimateTokens(text: string, charsPerToken = DEFAULT_CONTEXT_BUDGET.charsPerToken): number {
  if (!text) return 0;
  // +1 per message accounts for the role markers most providers add around content.
  return Math.ceil(text.length / Math.max(1, charsPerToken)) + 1;
}

export interface AiContextPlan<M extends AiBudgetedMessage> {
  /** The messages to send, oldest to newest, always including every system message. */
  readonly messages: readonly M[];
  /** Turns dropped from the front to fit. */
  readonly droppedTurns: number;
  /** Estimated prompt tokens after trimming. */
  readonly estimatedTokens: number;
  /** Room left for the answer. Negative means even the trimmed prompt does not fit. */
  readonly remainingForOutputTokens: number;
  /** True when history had to be shortened — the UI says so instead of pretending otherwise. */
  readonly trimmed: boolean;
}

/**
 * Fit `history` + `head` + `tail` into the budget.
 *
 * `head` is everything that must always be sent (system prompts, memory, current state) and `tail`
 * is what must be sent last (the person's new message). History is trimmed from the oldest end,
 * because the newest turns are the ones the model needs to follow the conversation. A single turn
 * larger than the remaining budget is dropped rather than split: half a sentence is worse than none.
 */
export function planContext<M extends AiBudgetedMessage>(
  input: {
    readonly head: readonly M[];
    readonly history: readonly M[];
    readonly tail: readonly M[];
  },
  budgetInput: AiContextBudget
): AiContextPlan<M> {
  const budget = normalizeContextBudget(budgetInput);
  const promptBudget = Math.max(0, budget.contextWindowTokens - budget.reserveForOutputTokens);
  const headTokens = input.head.reduce((sum, m) => sum + estimateTokens(m.content, budget.charsPerToken), 0);
  const tailTokens = input.tail.reduce((sum, m) => sum + estimateTokens(m.content, budget.charsPerToken), 0);

  const candidates = budget.maxHistoryTurns ? input.history.slice(-budget.maxHistoryTurns) : [];
  const kept: M[] = [];
  let used = headTokens + tailTokens + 1; // +1 for the message-list overhead
  let dropped = input.history.length - candidates.length;

  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const turnTokens = estimateTokens(candidates[i].content, budget.charsPerToken);
    if (used + turnTokens > promptBudget) {
      // Everything older than this is older still: stop here rather than skipping a hole in the
      // middle of the conversation, which reads as non sequiturs to the model.
      dropped += i + 1;
      break;
    }
    kept.unshift(candidates[i]);
    used += turnTokens;
  }

  return Object.freeze({
    messages: Object.freeze([...input.head, ...kept, ...input.tail]),
    droppedTurns: dropped,
    estimatedTokens: used,
    remainingForOutputTokens: budget.contextWindowTokens - used,
    trimmed: dropped > 0 || candidates.length < input.history.length,
  });
}

/** One line the UI can show when history was shortened. */
export function describeContextPlan(plan: Pick<AiContextPlan<AiBudgetedMessage>, 'trimmed' | 'droppedTurns'>, vi: boolean): string | undefined {
  if (!plan.trimmed) return undefined;
  // No mention of tokens, windows, ratios or budgets: the person's question was "why did it forget
  // the beginning of my conversation", and the useful half of the answer is how much was left out.
  return vi
    ? `DJ đã lược bỏ ${plan.droppedTurns} lượt cũ khỏi yêu cầu này.`
    : `${plan.droppedTurns} older message${plan.droppedTurns === 1 ? ' was' : 's were'} left out of this request.`;
}
