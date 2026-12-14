// A proposed memory is not a write. Only an explicit tap may turn one of the user's own
// musical preferences into a local note. Do not give the provider the note list or rejection reason.
import { boundedNoteText, groundedMemoryEvidence,canAutoRemember,hasDistinctSaveEvidence,readMemoryDecision, type DjMemoryDecision } from './memoryDecision';
import { aiDjStorageCurrent, aiDjStorageVersion } from './erasure';
import { createMemoryNote, AI_DJ_MEMORY_MAX_NOTES, type AiDjMemoryNote } from './memoryNotes';

export interface AiDjMemorySuggestion {
  readonly text: string;
  readonly notesVersion: number;
  readonly sessionsVersion: number;
  /** Only used to restore an exact revision in the current UI, never serialized. */
  readonly previous?:AiDjMemoryNote;
}
interface ReviewGate {
  getMemorySuggestionVersion(): number;
  whileMemorySuggestionsAllowed<T>(version: number, save: () => Promise<T>, mode?:'review'|'explicit'): Promise<T | undefined>;
}
const issued = new WeakMap<AiDjMemorySuggestion, { gate: ReviewGate; version: number; occurredAt:number; base: readonly AiDjMemoryNote[];direct?:DjMemoryDecision;requestedFor?:string }>();
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[’‘]/g, "'").replace(/[-‐‑]/g, ' ').replace(/\s+/g, ' ').trim();
const key = (s: string) => fold(s).replace(/[.!]+$/, '').trim();

// Editor validity is structural, never a dictionary of what the listener may prefer.
export const validAiDjSuggestedPreference=boundedNoteText;

export function createAiDjMemorySuggestionSession(injectedGate?: ReviewGate) {
  // Lazy resolution keeps this pure preview usable without native providers in unit tests.
  const gate = injectedGate ?? (require('../ai/appRuntime') as typeof import('../ai/appRuntime')).aiSettingsRepository;
  const seen = new Set<string>();
  let turn = 0;
  return {
    openTurn(userMessage: string, existingNotes: readonly AiDjMemoryNote[],
      release?:{recipient:string;disclosed:readonly AiDjMemoryNote[]}, occurredAt=Date.now()) {
      const mine = ++turn;
      const version = gate.getMemorySuggestionVersion();
      const notesVersion = aiDjStorageVersion('notes'), sessionsVersion = aiDjStorageVersion('sessions');
      let proposed = false;
      return (value:unknown): AiDjMemorySuggestion | undefined => {
        const decision=readMemoryDecision(value);
        if(!decision)return;
        const direct=hasDistinctSaveEvidence(userMessage,decision)||canAutoRemember(userMessage,decision);
        if(decision.action==='save_requested' && !direct && !groundedMemoryEvidence(userMessage,decision.requestEvidence))return;
        const quote=decision.quote;
        const requestedFor=direct && decision.action==='save_requested' && release &&
          /^[0-9a-f]{64}$/.test(release.recipient)?release.recipient:undefined;
        const targets=decision.replaces && requestedFor?release!.disclosed.filter(n=>n.text===decision.replaces &&
          n.requestedFor===requestedFor && n.autoLocalOnly && existingNotes.includes(n)):[];
        if(decision.replaces && targets.length!==1)return;
        const previous=targets[0];
        if (mine !== turn || proposed || (decision.action!=='save_requested'&&seen.size>=24) || !validAiDjSuggestedPreference(quote) ||
            !aiDjStorageCurrent('notes', notesVersion) || !aiDjStorageCurrent('sessions', sessionsVersion) ||
            (!previous && existingNotes.length >= AI_DJ_MEMORY_MAX_NOTES)) return;
        // Exact, complete utterance. Do not turn "I like jazz tonight" into an everlasting
        // "I like jazz", or extract somebody else's words from a quotation or example.
        if(!direct&&!groundedMemoryEvidence(userMessage,quote))return;
        const literal=quote;
        const k = key(quote);
        if ((decision.action!=='save_requested'&&seen.has(k)) || existingNotes.some(n => key(n.text) === k)) return;
        proposed = true; if(decision.action!=='save_requested')seen.add(k);
        const suggestion = Object.freeze({ text: literal, notesVersion, sessionsVersion,...(previous?{previous}:{}) });
        issued.set(suggestion, { gate, version, occurredAt, base: existingNotes,...(requestedFor?{requestedFor}:{}),...(direct?{direct:decision}:{}) });
        return suggestion;
      };
    },
  };
}

export function isExplicitAiDjMemoryReview(s:AiDjMemorySuggestion){return !!issued.get(s)?.direct;}
export function dismissAiDjMemorySuggestion(suggestion: AiDjMemorySuggestion): void {
  issued.delete(suggestion);
}
export type AiDjSuggestionSave =
  | { ok: true; notes: readonly AiDjMemoryNote[] }
  | { ok: false; reason: 'invalid' | 'duplicate' | 'full' | 'changed' | 'expired' | 'storage' };
let writes: Promise<unknown> = Promise.resolve();
export function confirmAiDjMemorySuggestion(suggestion: AiDjMemorySuggestion, edited: string, assertConversation?: () => Promise<void>, direct?:DjMemoryDecision): Promise<AiDjSuggestionSave> {
  const current = () => issued.has(suggestion) && aiDjStorageCurrent('notes', suggestion.notesVersion) &&
    aiDjStorageCurrent('sessions', suggestion.sessionsVersion);
  async function run(): Promise<AiDjSuggestionSave> {
    if (!current()) return { ok: false, reason: 'expired' };
    const proof=issued.get(suggestion)?.direct;
    if(direct && (!proof || proof.action!==direct.action || direct.quote!==suggestion.text || edited!==suggestion.text ||
       direct.replaces!==proof.replaces || direct.requestEvidence!==proof.requestEvidence || direct.category!==proof.category || direct.subject!==proof.subject || direct.horizon!==proof.horizon))return {ok:false,reason:'invalid'};
    if (!validAiDjSuggestedPreference(edited)) return { ok: false, reason: 'invalid' };
    try {
      const { mutateAiDjMemoryNote, AiDjMemoryConflict } = require('./memoryStore') as typeof import('./memoryStore');
      const fresh=createMemoryNote(edited);
      // Keep a grounded category for an unchanged, user-reviewed preference as well.
      // If they edit its meaning, the model's old classification does not survive.
      const topic=proof && edited===suggestion.text ?
        (proof.category??(proof.action==='save_requested'?'personal_preference':undefined)):undefined;
      const requestedFor=direct ? issued.get(suggestion)?.requestedFor : undefined;
      const origin=direct?(proof?.action==='save_requested'?'requested':'automatic'):'reviewed';
      const occurredAt=edited===suggestion.text?issued.get(suggestion)?.occurredAt:undefined;
      const note:AiDjMemoryNote|undefined=fresh?Object.freeze({...fresh,origin,occurredAt,
        ...(origin==='automatic'?{confirmedAt:undefined}:{}),...(requestedFor?{requestedFor}:{}),...(topic?{topic}:{}),...(direct?{id:('nauto-'+fresh.id.slice(1)).slice(0,40),autoLocalOnly:true as const}:{})}):fresh;
      const lease = issued.get(suggestion);
      if (!note || !lease || (suggestion.previous&&!requestedFor)) return { ok: false, reason: 'expired' };
      let expired = false;
      try {
        const saved = await mutateAiDjMemoryNote(suggestion.previous?{kind:'correct',base:suggestion.previous,note}:{kind:'add',note}, suggestion.notesVersion, {
          base: lease.base, equivalent: (a, b) => key(a) === key(b),
          authorizedWrite: async write => {
            try { await assertConversation?.(); }
            catch (error) {
              if (!(error instanceof Error) || error.message !== 'Conversation changed') throw error;
              expired = true; return undefined;
            }
            const saved = await lease.gate.whileMemorySuggestionsAllowed(lease.version, async () => current() ? write() : undefined,direct?'explicit':'review');
            expired = !saved;
            return saved;
          },
        });
        issued.delete(suggestion);
        return { ok: true, notes: saved };
      } catch (e) {
        if (e instanceof AiDjMemoryConflict) {
          const reason = expired || !current() ? 'expired' : e.reason;
          if (reason === 'changed' || reason === 'expired') issued.delete(suggestion);
          return {ok:false, reason};
        }
        throw e;
      }
    } catch { return { ok: false, reason: 'storage' }; }
  }
  const pending = writes.then(run, run);
  writes = pending.catch(() => undefined);
  return pending;
}
