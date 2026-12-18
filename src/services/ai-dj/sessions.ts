import {readLocalAction,type LocalAction} from './localAction';
import { readSharedMusicMessage, isLegacyShareTitle } from './sharedMusic';
import {decodeDjGoalCheckpoint,type DjGoalCheckpoint} from './goalCheckpoint';
import {readChatPlaylistReceipt,type ChatPlaylistReceipt} from './chatPlaylistReceipt';
import {pendingSearchReceipt,publicTurnReceipt,type SavedDjActivity} from './localActivityReceipt';
import { validDjRoleId, validConversationMode, type ConversationMode } from './conversationMode';
import type { QueueAppendReceipt } from '../playback/queueAppendReceipt';
// Conversations with the DJ: more than one, with names, and a way to get back to them.
//
// A single rolling transcript is enough to prove the feature works and not enough to live with:
// "the mix for tonight" and "what was that song" are different conversations, and the second one
// should not push the first out. This module is the pure part — shape, titles, ordering, bounds.
// `sessionStore.ts` does the reading and writing.
//
// Only the model's input has a history window. Local history is the user's archive:
// neither its age, the active conversation's length, nor another chat can evict it.

export type AiDjSessionRole = 'user' | 'assistant';

export interface AiDjSessionTurn {
  /** Factual public tool metadata on this device. Explicitly absent from the provider history projection. */
  readonly localActivity?:SavedDjActivity;
  readonly localAction?:LocalAction;
  readonly playlistReceipt?: ChatPlaylistReceipt;
  readonly queueReceipt?: QueueAppendReceipt;
  readonly delivery?: 'unconfirmed';
  readonly interrupted?: true;
  readonly interruptedRecipient?: string;
  /** Keep the exchange locally readable, never replay it as later model context. */
  readonly messageOnly?: true;
  /** Imported archival text is not a new request, even when rewinding to this turn. */
  readonly fromFile?: true;
  /** Set only by the app after a new answer was evaluated for private-scope provenance. */
  readonly scopeVersion?: 1;
  readonly privateScopes?: readonly ('library'|'memory'|'playback_context'|'listening_history'|'music_details')[];
  readonly privateRecipient?: string;
  /** Time is ambient context, not a tool. Reuse prose only with the same grant and recipient. */
  /** Local only. An answer may reflect a role, so reuse it only under the same revision. */
  readonly roleStamp?: string;
  readonly clockRecipient?: string;
  readonly profileStamp?: string;
  readonly hasPlaybackStatus?:true;
  readonly role: AiDjSessionRole;
  readonly text: string;
}

export interface AiDjSession {
  /** One app-verified unfinished public music goal. Not a transcript turn or queued command. */
  readonly goalCheckpoint?:DjGoalCheckpoint;
  readonly goalExhausted?:true;
  readonly responseMode?: ConversationMode;
  /** Retain an intentionally empty, rewound session instead of reopening an older one. */
  readonly rewound?: true;
  readonly revision?: string; // changes on every committed edit (including an empty rewind)
  readonly id: string;
  /** Always set: an untitled conversation is unfindable. Derived from the first turn, then editable. */
  readonly title: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly turns: readonly AiDjSessionTurn[];
}

/** Upper bound on *candidate* turns before the provider budget/privacy filter, not on storage. */
export const AI_DJ_SESSION_MAX_TURNS = 40;
export const AI_DJ_SESSION_MAX_TITLE = 60;
export const AI_DJ_SESSION_TURN_MAX_CHARS = 4_000;

// Reusing decoded rows across locked edits avoids validating every untouched conversation
// a second time. Only our own immutable projections are trusted, never an arbitrary frozen input.
const decoded = new WeakSet<AiDjSession>();
function freezeDecoded<T>(value:T):T {
  if (value && typeof value==='object') {
    for (const v of Object.values(value)) freezeDecoded(v);
    Object.freeze(value);
  }
  return value;
}

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,40}$/;

function normalizeTurn(value: unknown): AiDjSessionTurn | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const role = raw.role === 'user' || raw.role === 'assistant' ? raw.role : undefined;
  const text = typeof raw.text === 'string' ? raw.text : '';
  if (!role || !text.trim() || text.length > AI_DJ_SESSION_TURN_MAX_CHARS) return undefined;
  if(raw.fromFile!==undefined){
    // restoreEntry attaches a transient render id before a rewind/new turn.
    // Keep the marker and discard UI metadata, never combine file text with a grant.
    if(raw.fromFile!==true||raw.messageOnly!==true||raw.privateScopes!==undefined||raw.privateRecipient!==undefined||
       raw.localAction!==undefined||raw.queueReceipt!==undefined||raw.playlistReceipt!==undefined||raw.profileStamp!==undefined||raw.clockRecipient!==undefined)return undefined;
    return Object.freeze({role,text,messageOnly:true as const,fromFile:true as const});
  }
  const scopes = Array.isArray(raw.privateScopes) ? [...new Set(raw.privateScopes.filter((x): x is 'library'|'memory'|'playback_context'|'listening_history'|'music_details' =>
    x === 'library' || x === 'memory' || x === 'playback_context' || x === 'listening_history' || x === 'music_details'))] : [];
  const clockRecipient=typeof raw.clockRecipient==='string' && raw.clockRecipient.length>0 && raw.clockRecipient.length<=500
    ? raw.clockRecipient : undefined;
  const roleStamp=role==='assistant'&&validDjRoleId(raw.roleStamp)?raw.roleStamp:undefined;
  const profileStamp=typeof raw.profileStamp==='string' && /^[a-f0-9]{64}$/.test(raw.profileStamp)
    ? raw.profileStamp : undefined;
  const trusted = (raw.roleStamp===undefined||!!roleStamp) && (raw.profileStamp===undefined || !!profileStamp) && raw.scopeVersion === 1 && (raw.clockRecipient===undefined||!!clockRecipient) &&
    (raw.hasPlaybackStatus===undefined||(raw.hasPlaybackStatus===true&&scopes.includes('playback_context'))) && (raw.privateScopes===undefined || (Array.isArray(raw.privateScopes) &&
    raw.privateScopes.every(x=>scopes.includes(x)))) && (scopes.length ? (typeof raw.privateRecipient==='string' && raw.privateRecipient.length>0 && raw.privateRecipient.length<=500) : raw.privateRecipient===undefined);
  const receipt = raw.queueReceipt as Partial<QueueAppendReceipt> | undefined;
  const queueReceipt = role==='assistant' && receipt && typeof receipt.id==='string' && /^[a-z0-9-]{1,72}$/.test(receipt.id) &&
    typeof receipt.count==='number' && Number.isSafeInteger(receipt.count) && receipt.count>0 && receipt.count<=50 &&
    (receipt.status==='unknown'||receipt.status==='applied'||receipt.status==='not_applied')
    ? {id:receipt.id,count:receipt.count,status:receipt.status} : undefined;
  const playlistReceipt=role==='assistant'&&trusted&&scopes.every(x=>x==='library')&&raw.messageOnly===true&&text==='Saved playlist receipt'?readChatPlaylistReceipt(raw.playlistReceipt):undefined;
  if(playlistReceipt?.publicCopyV1&&scopes.length)return undefined; // A public copy capability cannot be attached to a private receipt.
  if(raw.playlistReceipt!==undefined&&!playlistReceipt)return undefined; // Reject a malformed local receipt, do not strip its privacy tags.
  const localAction=role==='assistant'&&trusted&&!raw.interrupted&&!raw.delivery&&!raw.playlistReceipt&&!raw.queueReceipt
    ?readLocalAction(raw.localAction):undefined;
  if(raw.localAction!==undefined&&!localAction)return undefined;
  const localActivity=role==='assistant'&&trusted&&!scopes.length&&!raw.interrupted&&!raw.delivery&&!raw.messageOnly
    ? publicTurnReceipt(raw.localActivity??raw.trace)
    : role==='user' && raw.delivery==='unconfirmed' && raw.messageOnly===undefined && !raw.interrupted &&
      raw.privateScopes===undefined && raw.privateRecipient===undefined && raw.clockRecipient===undefined && raw.profileStamp===undefined &&
      raw.hasPlaybackStatus===undefined && !readSharedMusicMessage(text)
      ? pendingSearchReceipt(raw.localActivity,true) : undefined;
  return Object.freeze({role,text,...(roleStamp?{roleStamp}:{}),...(profileStamp?{profileStamp}:{}),...(clockRecipient?{clockRecipient}:{}),
    ...(raw.hasPlaybackStatus===true?{hasPlaybackStatus:true as const}:{}),...(localAction?{localAction}:{}),...(playlistReceipt?{playlistReceipt}:{}),...(localActivity?{localActivity}:{}),...(queueReceipt?{queueReceipt}:{}),...(role==='user' && raw.delivery==='unconfirmed'?{delivery:'unconfirmed' as const}:{}),
    ...(role==='assistant' && raw.interrupted===true?{interrupted:true as const,
    ...(typeof raw.interruptedRecipient==='string' && raw.interruptedRecipient.length<=500
      ? {interruptedRecipient:raw.interruptedRecipient} : {})}:{}),
    ...(raw.messageOnly!==undefined?{messageOnly:true as const}:{}),...(trusted ? {scopeVersion:1 as const}:{}),...(scopes.length ? {privateScopes:scopes,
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
/** Pre-R28 UI rows have no user-side classification. Drop a potentially private
 * source alongside the model's paraphrase before other filters can separate them.
 * Modern public questions remain useful even if a style hint shaped the answer.
 * This is a projection; the local transcript,
 * queue, role and playlist are not rewritten when a listener forgets something. */
export function withoutDjMemorySources<T extends AiDjSessionTurn>(turns:readonly T[]){
  return turns.filter((turn,i)=>!turn.privateScopes?.includes('memory') &&
    !(turn.role==='user' && turn.scopeVersion!==1 && turns[i+1]?.role==='assistant' && turns[i+1]?.privateScopes?.includes('memory')));
}

/** Old conversations stay readable; a pre-provenance assistant reply may contain a playing
 * track or a private note. Never upgrade it to shareable just because the person opened or rewound it. */
export function aiDjShareableHistory(turns:readonly AiDjSessionTurn[], recipient:string|undefined, interruptedRoute?:string, shareLocalTime=false, roleStamp?:string, profileStamp?:string) {
  // Legacy scope tags identify the category, not the particular notes used. A later
  // edit or deletion must not be undone by replaying the assistant's paraphrase.
  return turns.filter(t => !t.fromFile && !t.messageOnly && !t.privateScopes?.includes('memory') && !t.playlistReceipt && !t.queueReceipt && t.delivery!=='unconfirmed' &&
    (!t.profileStamp || t.profileStamp===profileStamp) &&
    (!t.roleStamp || t.roleStamp===roleStamp) &&
    (!t.clockRecipient || (shareLocalTime && t.clockRecipient===recipient)) &&
    (!t.interrupted || (!!interruptedRoute && t.interruptedRecipient===interruptedRoute)) &&
    (t.role==='user' || (t.scopeVersion===1 && !t.privateScopes?.includes('music_details') && !t.privateScopes?.includes('memory') && (!t.privateScopes?.length ||
    (!!recipient && t.privateRecipient===recipient))))).map(t=>({role:t.role,
      content:t.interrupted ? '[Interrupted reply; incomplete and unverified]\n' + t.text : t.text,
      ...(t.privateScopes?.length ? {privateScopes:t.privateScopes}: {})}));
}

/** An explicit "Continue writing" request can quote only a public, adjacent
 * question and its unfinished answer, and only to the same recipient. It is not
 * a way to replay an old tool call or to unlock excluded one-shot context. */
export function interruptedDjPair(turns:readonly AiDjSessionTurn[], route:string|undefined,roleStamp?:string) {
  const pair=turns.slice(-2);
  const [question,answer]=pair;
  if(!route || question?.role!=='user' || answer?.role!=='assistant' || !answer.interrupted ||
      pair.some(t=>!!t.roleStamp&&t.roleStamp!==roleStamp || t.profileStamp || t.clockRecipient || t.privateScopes?.length || t.privateRecipient || t.messageOnly || t.delivery ||
        t.queueReceipt || t.playlistReceipt) || readSharedMusicMessage(question.text)) return;
  const safe=aiDjShareableHistory(pair,undefined,route,false,roleStamp);
  return safe.length===2 ? safe : undefined;
}

/** A list of public recordings can still encode a private recommendation.
 * Only library-origin cards have a live owner able to recheck their referenced rows. */
export function reusableAiDjCard(
  turn: AiDjSessionTurn,
  library: { readonly authorized: boolean; readonly recipient?: string; readonly originRecipient?: string; readonly hasOrigins: boolean },
): boolean {
  if (turn.role !== 'assistant' || turn.scopeVersion !== 1 || turn.messageOnly || turn.interrupted || turn.delivery) return false;
  const scopes = turn.privateScopes ?? [];
  if (scopes.some(scope => scope !== 'library')) return false;
  if (scopes.length && (!library.hasOrigins || turn.privateRecipient !== library.recipient)) return false;
  return !library.hasOrigins || (library.authorized && !!library.recipient && library.originRecipient === library.recipient);
}

export function deriveSessionTitle(turns: readonly AiDjSessionTurn[], vi: boolean): string {
  const first = turns.find((turn) => turn.role === 'user');
  if (!first) return vi ? 'Cuộc trò chuyện mới' : 'New conversation';
  if (readSharedMusicMessage(first.text)) return vi ? 'Gửi cho DJ' : 'Send to DJ';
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
  if(decoded.has(value as AiDjSession))return value as AiDjSession;
  const id = typeof raw.id === 'string' && ID_PATTERN.test(raw.id) ? raw.id : undefined;
  if (!id) return undefined;
  const turns: AiDjSessionTurn[] = [];
  if (Array.isArray(raw.turns)) {
    for (const entry of raw.turns) {
      const turn = normalizeTurn(entry);
      if (turn) turns.push(turn);
    }
  }
  const createdAt = Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : 0;
  const updatedAt = Number.isFinite(raw.updatedAt) ? Number(raw.updatedAt) : createdAt;
  const title = typeof raw.title === 'string' && !isLegacyShareTitle(raw.title) && normalizeSessionTitle(raw.title)
    ? normalizeSessionTitle(raw.title)
    : deriveSessionTitle(turns, true);
  const candidate=decodeDjGoalCheckpoint(raw.goalCheckpoint);
  const anchor=candidate&&turns[candidate.requestIndex];
  // An invalid skipped turn would shift absolute goal indices. Never reattach to a different request.
  const checkpoint=Array.isArray(raw.turns)&&turns.length===raw.turns.length&&anchor?.role==='user'&&!anchor.messageOnly?candidate:undefined;
  const session:AiDjSession=freezeDecoded({ id, title, createdAt, updatedAt,...(checkpoint?{goalCheckpoint:checkpoint,...(raw.goalExhausted===true?{goalExhausted:true as const}:{})}:{}), ...(validConversationMode(raw.responseMode)&&raw.responseMode!=='standard'?{responseMode:raw.responseMode}:{}), turns, ...(typeof raw.revision === 'string' && /^[a-zA-Z0-9-]{1,96}$/.test(raw.revision) ? {revision:raw.revision} : {}), ...(raw.rewound === true ? {rewound:true as const} : {}) });
  decoded.add(session);
  return session;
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
  return Object.freeze(sessions.sort((a, b) => b.updatedAt - a.updatedAt));
}

/** Age-based cleanup is explicit only. Opening the app or searching never deletes a chat. */
export function pruneSessions(
  sessions: readonly AiDjSession[],
  now = Date.now(),
  maxAgeDays = Infinity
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
 * (both roles, full validated transcript), so a migrated conversation is not a special case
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
  // A fixed id, so folding the old transcript in twice (the removal failed, or the app was killed
  // between the two writes) is a no-op instead of a duplicate conversation. `normalizeSessions`
  // drops repeated ids, and any existing primary session takes precedence over a migration.
  const seed = { ...createSession(now), id: 'legacy-transcript', turns: Object.freeze(turns) };
  return Object.freeze({ ...seed, title: deriveSessionTitle(turns, true) });
}

export function createSession(now = Date.now()): AiDjSession {
  const id = 's' + (globalThis.crypto?.randomUUID?.() ??
    [now.toString(36),Math.random().toString(36).slice(2),Math.random().toString(36).slice(2)].join('-').slice(0,40));
  return Object.freeze({ id, title: '', createdAt: now, updatedAt: now, turns: Object.freeze([]) });
}

/**
 * Append a turn and keep the session consistent: title follows the first user turn until the person
 * renames it, `updatedAt` moves it to the top of the list.
 */
export function appendTurn(
  session: AiDjSession,
  turn: AiDjSessionTurn,
  options: { now?: number; vi?: boolean; renameTitle?: boolean } = {}
): AiDjSession {
  const now = options.now ?? Date.now();
  const turns = Object.freeze([...session.turns, turn]);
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
  return Object.freeze(normalizeSessions(sessions).filter((session) => session.turns.length > 0 || !!session.rewound || !!session.responseMode));
}
