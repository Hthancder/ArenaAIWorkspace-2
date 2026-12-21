// A model decision is not a write. Durable writes require review or verified
// direct mode; keep note contents, existence and local failures off the tool wire.
import { boundedNoteText, groundedMemoryEvidence,canAutoRemember,hasDistinctSaveEvidence,readMemoryDecision, type DjMemoryDecision } from './memoryDecision';
import {recalledCorrectionTarget, type NoteReadReceipt} from './noteRecall';
import { aiDjStorageCurrent, aiDjStorageVersion } from './erasure';
import { createMemoryNote, currentDjNote, AI_DJ_MEMORY_MAX_NOTES, type AiDjMemoryNote } from './memoryNotes';

export type DjNoteIssue='disabled'|'invalid'|'duplicate'|'lapsed'|'full'|'changed'|'expired'|'storage'|'target';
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
// Accent folding is useful for search, not identity. “Anh thích cá” and
// “Anh thích cà” are different facts even if a search would return both.
const key = (s: string) => s.normalize('NFC').toLocaleLowerCase()
  .replace(/[’‘]/g,"'").replace(/\s+/g,' ').replace(/[.!]+$/,'').trim();

// Editor validity is structural, never a dictionary of what the listener may prefer.
export const validAiDjSuggestedPreference=boundedNoteText;

export function createAiDjMemorySuggestionSession(injectedGate?: ReviewGate) {
  // Lazy resolution keeps this pure preview usable without native providers in unit tests.
  const gate = injectedGate ?? (require('../ai/appRuntime') as typeof import('../ai/appRuntime')).aiSettingsRepository;
  const seen = new Set<string>();
  let turn = 0;
  return {
    openTurn(userMessage: string, existingNotes: readonly AiDjMemoryNote[],
      release?:{recipient:string;disclosed:readonly AiDjMemoryNote[]}, occurredAt=Date.now(),
      onIssue?:(reason:DjNoteIssue)=>void) {
      const mine = ++turn;
      const version = gate.getMemorySuggestionVersion();
      const notesVersion = aiDjStorageVersion('notes'), sessionsVersion = aiDjStorageVersion('sessions');
      let proposed = false;
      return (value:unknown,lookup?:NoteReadReceipt): AiDjMemorySuggestion | undefined => {
        const reject=(reason:DjNoteIssue)=>{onIssue?.(reason);return undefined;};
        const decision=readMemoryDecision(value);
        if(!decision)return reject('invalid');
        const direct=hasDistinctSaveEvidence(userMessage,decision)||canAutoRemember(userMessage,decision);
        if(decision.action==='save_requested' && !direct && !groundedMemoryEvidence(userMessage,decision.requestEvidence))return reject('invalid');
        const quote=decision.quote;
        const requestedFor=direct && decision.action==='save_requested' && release &&
          /^[0-9a-f]{64}$/.test(release.recipient)?release.recipient:undefined;
        const targets=decision.replaces && requestedFor?release!.disclosed.filter(n=>n.text===decision.replaces &&
          n.requestedFor===requestedFor && n.autoLocalOnly && existingNotes.includes(n)):[];
        if(!targets.length&&decision.replaces&&requestedFor&&lookup){
          const linked=recalledCorrectionTarget(lookup,decision,requestedFor,existingNotes,userMessage);
          if(linked)targets.push(linked);
        }
        if(decision.replaces && targets.length!==1)return reject('target');
        const previous=targets[0];
        if (mine !== turn || proposed || (decision.action!=='save_requested'&&seen.size>=24) || !validAiDjSuggestedPreference(quote) ||
            !aiDjStorageCurrent('notes', notesVersion) || !aiDjStorageCurrent('sessions', sessionsVersion)) return reject('expired');
        // Exact, complete utterance. Do not turn "I like jazz tonight" into an everlasting
        // "I like jazz", or extract somebody else's words from a quotation or example.
        if(!direct&&!groundedMemoryEvidence(userMessage,quote))return reject('invalid');
        const literal=quote;
        const k = key(quote);
        // Never treat a repeated request as a successful new write or silently
        // restore an expired permission. Existence stays local, not in tool output.
        const existing=existingNotes.find(n=>key(n.text)===k);
        if(existing)return reject(currentDjNote(existing)?'duplicate':'lapsed');
        if(!previous && existingNotes.length>=AI_DJ_MEMORY_MAX_NOTES)return reject('full');
        if(decision.action!=='save_requested'&&seen.has(k))return reject('expired');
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
