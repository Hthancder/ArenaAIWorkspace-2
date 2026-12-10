// Conversations with the DJ: more than one, with names, and a way to get back to them.
//
// A single rolling transcript is enough to prove the feature works and not enough to live with:
// "the mix for tonight" and "what was that song" are different conversations, and the second one
// should not push the first out. This module is the pure part — shape, titles, ordering, bounds.
// `sessionStore.ts` does the reading and writing.
//
// Bounds matter here more than anywhere else in the feature: a session holds text the person typed
// and text a model produced, so it is capped in count, turns and length, and it is normalized on
// every read. Nothing is inferred from it.

export type AiDjSessionRole = 'user' | 'assistant';

export interface AiDjSessionTurn {
  /** Set only by the app after a new answer was evaluated for private-scope provenance. */
  readonly scopeVersion?: 1;
  readonly privateScopes?: readonly ('library'|'memory'|'playback_context'|'listening_history')[];
  readonly privateRecipient?: string;
  readonly role: AiDjSessionRole;
  readonly text: string;
}

export interface AiDjSession {
  /** Retain an intentionally empty, rewound session instead of reopening an older one. */
  readonly rewound?: true;
  readonly localMessageCap?:100;
  readonly revision?: string; // changes on every committed edit (including an empty rewind)
  readonly id: string;
  /** Always set: an untitled conversation is unfindable. Derived from the first turn, then editable. */
  readonly title: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly turns: readonly AiDjSessionTurn[];
}

export const AI_DJ_SESSION_MAX_TURNS = 40;
export const AI_DJ_SESSION_MAX_COUNT = 30;
/** Reserve both messages before any normal provider request, or just the answer for a continuation. */
export function aiDjLocalMessageCap(session?:Pick<AiDjSession,'localMessageCap'>):40|100{return session?.localMessageCap===100?100:40;}
export function aiDjThreadHasRoom(messages:number, continuation=false,cap:40|100=40):boolean {
  return Number.isSafeInteger(messages) && messages>=0 && messages+(continuation?1:2)<=cap;
}
export const AI_DJ_SESSION_MAX_TITLE = 60;
export const AI_DJ_SESSION_TURN_MAX_CHARS = 4_000;
/**
 * How long an untouched conversation is kept.
 *
 * These turns are the person's own words and the DJ's answers — text that stays on the device
 * forever unless something removes it. A month is long enough to come back to an idea and short
 * enough that "delete everything" is not the only real choice. Pinned by a test.
 */
export const AI_DJ_SESSION_MAX_AGE_DAYS = 30;

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,40}$/;

function normalizeTurn(value: unknown): AiDjSessionTurn | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const role = raw.role === 'user' || raw.role === 'assistant' ? raw.role : undefined;
  const text = typeof raw.text === 'string' ? raw.text : '';
  if (!role || !text.trim() || text.length > AI_DJ_SESSION_TURN_MAX_CHARS) return undefined;
  const scopes = Array.isArray(raw.privateScopes) ? [...new Set(raw.privateScopes.filter((x): x is 'library'|'memory'|'playback_context'|'listening_history' =>
    x === 'library' || x === 'memory' || x === 'playback_context' || x === 'listening_history'))] : [];
  const trusted = raw.scopeVersion === 1 && (raw.privateScopes===undefined || (Array.isArray(raw.privateScopes) &&
    raw.privateScopes.every(x=>scopes.includes(x)))) && (scopes.length ? (typeof raw.privateRecipient==='string' && raw.privateRecipient.length>0 && raw.privateRecipient.length<=500) : raw.privateRecipient===undefined);
  return Object.freeze({role,text,...(trusted ? {scopeVersion:1 as const}:{}),...(scopes.length ? {privateScopes:scopes,
    ...(typeof raw.privateRecipient === 'string' && raw.privateRecipient.length <= 500 ? {privateRecipient:raw.privateRecipient} : {})} : {})});
}

export function normalizeSessionTitle(value: string): string {
  return value.trim().replace(/\s+/g, ' ').slice(0, AI_DJ_SESSION_MAX_TITLE);
}

/**
 * A title from the first thing said.
 *
 * Deliberately mechanical: no model call to name a conversation, because that would spend a request
 * and send text to a provider for something a substring already does.
 */
/** Old conversations stay readable; a pre-provenance assistant reply may contain a playing
 * track or a private note. Never upgrade it to shareable just because the person opened or rewound it. */
export function aiDjShareableHistory(turns:readonly AiDjSessionTurn[], recipient:string|undefined) {
  return turns.filter(t => t.role==='user' || (t.scopeVersion===1 && (!t.privateScopes?.length ||
    (!!recipient && t.privateRecipient===recipient)))).map(t=>({role:t.role,content:t.text,
      ...(t.privateScopes?.length ? {privateScopes:t.privateScopes}: {})}));
}

export function deriveSessionTitle(turns: readonly AiDjSessionTurn[], vi: boolean): string {
  const first = turns.find((turn) => turn.role === 'user');
  if (!first) return vi ? 'Cuộc trò chuyện mới' : 'New conversation';
  const oneLine = first.text.trim().replace(/\s+/g, ' ');
  // Cut on a word boundary so a title never ends mid-word.
  if (oneLine.length <= AI_DJ_SESSION_MAX_TITLE) return oneLine;
  const cut = oneLine.slice(0, AI_DJ_SESSION_MAX_TITLE);
  const space = cut.lastIndexOf(' ');
  return (space > 20 ? cut.slice(0, space) : cut).trim() + '…';
}

export function normalizeSession(value: unknown): AiDjSession | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === 'string' && ID_PATTERN.test(raw.id) ? raw.id : undefined;
  if (!id) return undefined;
  const turns: AiDjSessionTurn[] = [];
  if (Array.isArray(raw.turns)) {
    for (const entry of raw.turns) {
      const turn = normalizeTurn(entry);
      if (turn) turns.push(turn);
    }
  }
  const cap=raw.localMessageCap===100?100:40;
  const bounded = turns.slice(-cap);
  const createdAt = Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : 0;
  const updatedAt = Number.isFinite(raw.updatedAt) ? Number(raw.updatedAt) : createdAt;
  const title = typeof raw.title === 'string' && normalizeSessionTitle(raw.title)
    ? normalizeSessionTitle(raw.title)
    : deriveSessionTitle(bounded, true);
  return Object.freeze({ id, title, createdAt, updatedAt, ...(cap===100?{localMessageCap:100 as const}:{}), turns: Object.freeze(bounded), ...(typeof raw.revision === 'string' && /^[a-zA-Z0-9-]{1,96}$/.test(raw.revision) ? {revision:raw.revision} : {}), ...(raw.rewound === true ? {rewound:true as const} : {}) });
}

/** Most recently used first — that is the order a person looks for a conversation in. */
export function normalizeSessions(value: unknown): readonly AiDjSession[] {
  if (!Array.isArray(value)) return [];
  const sessions: AiDjSession[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const session = normalizeSession(entry);
    if (!session || seen.has(session.id)) continue;
    seen.add(session.id);
    sessions.push(session);
  }
  return Object.freeze(sessions.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, AI_DJ_SESSION_MAX_COUNT));
}

/**
 * Drop conversations nobody has touched for `AI_DJ_SESSION_MAX_AGE_DAYS`.
 *
 * Separate from `normalizeSessions` on purpose: normalization answers "is this a valid session",
 * which must not depend on today's date, while retention is a storage policy the store applies when
 * it reads. The count is returned so the UI can say what happened instead of a list quietly
 * shrinking between visits.
 */
/**
 * How many conversations the last read dropped for age — reported once.
 *
 * Retention happened invisibly: the store pruned and wrote back, so a person who came back after a
 * month found a shorter list with nothing said. The count is handed to whoever asks, once, so it can
 * be shown as a sentence and then forgotten. A stored flag would nag on every open, and importing
 * the store from a test would drag in storage — this counter is pure, so it can be tested.
 */
let pendingPruneReport = 0;

export function reportPrunedSessions(dropped: number): void {
  if (dropped > 0) pendingPruneReport += dropped;
}

export function takeSessionPruneReport(): number {
  const dropped = pendingPruneReport;
  pendingPruneReport = 0;
  return dropped;
}

export function pruneSessions(
  sessions: readonly AiDjSession[],
  now = Date.now(),
  /**
   * How old is too old. The default is the retention policy; a smaller number lets the settings
   * screen answer "delete the ones I will never open again" with the same rule the store applies,
   * instead of a second definition that would drift.
   */
  maxAgeDays = AI_DJ_SESSION_MAX_AGE_DAYS
): { kept: readonly AiDjSession[]; dropped: number } {
  const cutoff = now - Math.max(0, maxAgeDays) * 24 * 60 * 60 * 1_000;
  const kept = sessions.filter((session) => !Number.isFinite(session.updatedAt) || session.updatedAt >= cutoff);
  return Object.freeze({ kept: Object.freeze(kept), dropped: sessions.length - kept.length });
}

/** Whole days since a conversation was last touched, for "oldest N days ago". */
export function sessionAgeDays(session: AiDjSession, now = Date.now()): number {
  if (!Number.isFinite(session.updatedAt)) return 0;
  return Math.max(0, Math.floor((now - session.updatedAt) / (24 * 60 * 60 * 1_000)));
}

/** The single transcript this feature used before it had named conversations. */
export const AI_DJ_LEGACY_CONVERSATION_KEY = '@holysic/ai/ai_dj_conversation_v1';

const LEGACY_TURN_MAX_CHARS = 4_000;

/**
 * Read the pre-sessions transcript into a conversation.
 *
 * Sessions replaced one rolling transcript, and the old key was left behind: the text the person
 * had typed was still in storage, invisible to the app and impossible to delete from any screen —
 * which is the opposite of what this feature promises. The rules are the same as `normalizeSession`
 * (both roles, trimmed, bounded, tail kept), so a migrated conversation is not a special case
 * anywhere else. Returns `undefined` when there is nothing worth keeping.
 */
export function adoptLegacyConversation(value: unknown, now = Date.now()): AiDjSession | undefined {
  if (!Array.isArray(value)) return undefined;
  const turns: AiDjSessionTurn[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const raw = entry as Record<string, unknown>;
    const role = raw.role === 'user' || raw.role === 'assistant' ? raw.role : undefined;
    const text = typeof raw.text === 'string' ? raw.text.trim() : '';
    if (!role || !text || text.length > LEGACY_TURN_MAX_CHARS) continue;
    turns.push(Object.freeze({ role, text }));
  }
  if (!turns.length) return undefined;
  const bounded = turns.slice(-AI_DJ_SESSION_MAX_TURNS);
  // A fixed id, so folding the old transcript in twice (the removal failed, or the app was killed
  // between the two writes) is a no-op instead of a duplicate conversation. `normalizeSessions`
  // drops repeated ids, and any existing primary session takes precedence over a migration.
  const seed = { ...createSession(now), id: 'legacy-transcript', turns: Object.freeze(bounded) };
  return Object.freeze({ ...seed, title: deriveSessionTitle(bounded, true) });
}

export function createSession(now = Date.now()): AiDjSession {
  const id = `s${now.toString(36)}${Math.floor(Math.random() * 1_296).toString(36)}`;
  return Object.freeze({ id, title: '', createdAt: now, updatedAt: now, turns: Object.freeze([]) });
}

/**
 * Append a turn and keep the session consistent: title follows the first user turn until the person
 * renames it, `updatedAt` moves it to the top of the list, and the turn list stays bounded.
 */
export function appendTurn(
  session: AiDjSession,
  turn: AiDjSessionTurn,
  options: { now?: number; vi?: boolean; renameTitle?: boolean } = {}
): AiDjSession {
  const now = options.now ?? Date.now();
  const turns = Object.freeze([...session.turns, turn].slice(-aiDjLocalMessageCap(session)));
  const title = options.renameTitle !== false && turn.role === 'user' && !session.turns.some((t) => t.role === 'user')
    ? deriveSessionTitle(turns, options.vi ?? true)
    : session.title;
  return Object.freeze({ ...session, title, turns, updatedAt: now });
}

export function renameSession(session: AiDjSession, title: string): AiDjSession {
  const next = normalizeSessionTitle(title);
  return next ? Object.freeze({ ...session, title: next }) : session;
}

/** Sessions with nothing said are not worth showing in the list. */
export function listSessions(sessions: readonly AiDjSession[]): readonly AiDjSession[] {
  return Object.freeze(normalizeSessions(sessions).filter((session) => session.turns.length > 0 || !!session.rewound));
}
