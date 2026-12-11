// A proposed memory is not a write. Only an explicit tap may turn one of the user's own
// musical preferences into a local note. Do not give the provider the note list or rejection reason.
import { aiDjStorageCurrent, aiDjStorageVersion } from './erasure';
import { createMemoryNote, AI_DJ_MEMORY_MAX_NOTES, type AiDjMemoryNote } from './memoryNotes';

export interface AiDjMemorySuggestion {
  readonly text: string;
  readonly notesVersion: number;
  readonly sessionsVersion: number;
}
interface ReviewGate {
  getMemorySuggestionVersion(): number;
  whileMemorySuggestionsAllowed<T>(version: number, save: () => Promise<T>): Promise<T | undefined>;
}
const issued = new WeakMap<AiDjMemorySuggestion, { gate: ReviewGate; version: number; base: readonly AiDjMemoryNote[] }>();
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[’‘]/g, "'").replace(/[-‐‑]/g, ' ').replace(/\s+/g, ' ').trim();
const key = (s: string) => fold(s).replace(/[.!]+$/, '').trim();

// Intentionally a narrow grammar, not a blacklist of sensitive topics. Unknown names, clauses,
// one-off moods, reasons, addresses, account IDs, markup and instructions do not qualify.
// People can still add arbitrary notes themselves in the existing manual editor.
const styles = new Set(('jazz bebop swing soul funk disco pop rock rap hip hop acoustic acoustics instrumental instrumentals piano guitar bass drums violin orchestral orchestra classical baroque opera ambient techno house electronic edm indie folk country bluegrass blues ballad ballads metal punk reggae dubstep lofi lo fi bossa nova samba salsa bolero flamenco soundtrack soundtracks synth synthwave chillwave karaoke melody melodies music songs tracks vocals vocal live mellow upbeat heavy soft slow fast quiet gentle experimental fusion latin progressive alternative smooth contemporary traditional chill trinh nhac khong loi co dien khuc dan ca que huong giao huong tru tinh nhe nhe nhang soi dong tiet tau nhanh cham moc guitar ghi ta duong cam hoa tau dien tu ngot indie vpop v pop kpop k pop r&b rnb').split(' '));
const genres = new Set(('jazz bebop swing soul funk disco pop rock rap hip acoustic acoustics instrumental instrumentals piano guitar bass drums violin orchestral orchestra classical baroque opera ambient techno house electronic edm indie folk country bluegrass blues ballad ballads metal punk reggae dubstep lofi lo fi bossa nova samba salsa bolero flamenco soundtrack soundtracks synth synthwave chillwave karaoke vocals vocal fusion trinh nhac giao huong ghi ta cam hoa tau ngot vpop kpop r&b rnb').split(' '));
export function validAiDjSuggestedPreference(value: unknown): value is string {
  if (typeof value !== 'string' || value !== value.trim() || value.length < 6 || value.length > 120 ||
      /[^\p{L}\p{M} '&’!.-]/u.test(value)) return false;
  const s = key(value);
  const m = /^(?:i (?:really |usually |always )?(?:like|love|prefer|enjoy|dislike|hate|don't like|do not like) (?:listening to |to listen to )?|my favou?rite (?:genre|instrument|music style) is |i (?:usually|always) listen to |(?:toi|minh|to|em) (?:thuong|luon) nghe |(?:toi|minh|to|em) (?:rat |luon |thuong )?(?:thich|yeu thich|khong thich|ghet|chuong) (?:nghe )?)(.+)$/.exec(s);
  if (!m) return false;
  const words = m[1].split(' ');
  return words.length <= 10 && words.some(w => genres.has(w)) &&
    words.every(w => styles.has(w) || ['and', 'va', 'or', 'hoac'].includes(w));
}

export function createAiDjMemorySuggestionSession(injectedGate?: ReviewGate) {
  // Lazy resolution keeps this pure preview usable without native providers in unit tests.
  const gate = injectedGate ?? (require('../ai/appRuntime') as typeof import('../ai/appRuntime')).aiSettingsRepository;
  const seen = new Set<string>();
  let turn = 0;
  return {
    openTurn(userMessage: string, existingNotes: readonly AiDjMemoryNote[]) {
      const mine = ++turn;
      const version = gate.getMemorySuggestionVersion();
      const notesVersion = aiDjStorageVersion('notes'), sessionsVersion = aiDjStorageVersion('sessions');
      let proposed = false;
      return (quote: unknown): AiDjMemorySuggestion | undefined => {
        if (mine !== turn || proposed || seen.size >= 24 || !validAiDjSuggestedPreference(quote) ||
            !aiDjStorageCurrent('notes', notesVersion) || !aiDjStorageCurrent('sessions', sessionsVersion) ||
            existingNotes.length >= AI_DJ_MEMORY_MAX_NOTES) return;
        // Exact, complete utterance. Do not turn "I like jazz tonight" into an everlasting
        // "I like jazz", or extract somebody else's words from a quotation or example.
        if (!userMessage.includes(quote)) return;
        const clauses = userMessage.split(/[.!?;\n]+|,\s*(?=(?:find|play|make|build|please|hãy|tìm|phát|tạo)\b)/iu);
        const literal = quote.replace(/[.!]+$/, '');
        const ix = clauses.findIndex(c => c.trim() === literal);
        if (ix === -1 || /^(?:just (?:today|tonight|for now)|only (?:today|tonight|for now)|not (?:usually|always)|chi (?:hom nay|toi nay|bay gio)|khong phai luc nao)\b/.test(fold(clauses[ix + 1] ?? ''))) return;
        const k = key(quote);
        if (seen.has(k) || existingNotes.some(n => key(n.text) === k)) return;
        proposed = true; seen.add(k);
        const suggestion = Object.freeze({ text: literal, notesVersion, sessionsVersion });
        issued.set(suggestion, { gate, version, base: existingNotes });
        return suggestion;
      };
    },
  };
}

export function dismissAiDjMemorySuggestion(suggestion: AiDjMemorySuggestion): void {
  issued.delete(suggestion);
}
export type AiDjSuggestionSave =
  | { ok: true; notes: readonly AiDjMemoryNote[] }
  | { ok: false; reason: 'invalid' | 'duplicate' | 'full' | 'changed' | 'expired' | 'storage' };
let writes: Promise<unknown> = Promise.resolve();
export function confirmAiDjMemorySuggestion(suggestion: AiDjMemorySuggestion, edited: string, assertConversation?: () => Promise<void>): Promise<AiDjSuggestionSave> {
  const current = () => issued.has(suggestion) && aiDjStorageCurrent('notes', suggestion.notesVersion) &&
    aiDjStorageCurrent('sessions', suggestion.sessionsVersion);
  async function run(): Promise<AiDjSuggestionSave> {
    if (!current()) return { ok: false, reason: 'expired' };
    if (!validAiDjSuggestedPreference(edited)) return { ok: false, reason: 'invalid' };
    try {
      const { mutateAiDjMemoryNote, AiDjMemoryConflict } = require('./memoryStore') as typeof import('./memoryStore');
      const note = createMemoryNote(edited);
      const lease = issued.get(suggestion);
      if (!note || !lease) return { ok: false, reason: 'expired' };
      let expired = false;
      try {
        const saved = await mutateAiDjMemoryNote({kind:'add',note}, suggestion.notesVersion, {
          base: lease.base, equivalent: (a, b) => key(a) === key(b),
          authorizedWrite: async write => {
            try { await assertConversation?.(); }
            catch (error) {
              if (!(error instanceof Error) || error.message !== 'Conversation changed') throw error;
              expired = true; return undefined;
            }
            const saved = await lease.gate.whileMemorySuggestionsAllowed(lease.version, async () => current() ? write() : undefined);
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
