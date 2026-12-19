# AI DJ agent — design, boundaries, roadmap

## Shipped revision: context, memory, tools and consent (v4)

For the subsequent personal-agent release, see [Personal AI DJ: usage, consent and verification](AI-DJ-PERSONAL-AGENT.md). It extends the five-tool baseline described below.

This section describes the implemented behaviour; the design and roadmap below provide historical context.

- **Conversations:** AI DJ keeps local, searchable sessions. A follow-up such as “the second one” can recall a proposal still visible in the current session. A reopened transcript contains text, not a replayable list of track references. Only tapping Play, Add or Save changes the library/player.
- **Context:** The latest request takes priority, then the newest complete conversation context, then manually saved notes that fit. The configured history limit (0–40 prior messages) is honoured. Before each subsequent provider call, the agent estimates the *whole* prompt including tool exchanges, dropping old history and complete tool-call/result groups. If even the essential request plus latest result does not fit, it asks for a shorter request or larger context. The configured answer reserve also caps the provider’s output in both API formats. Fewer than 16 reserved tokens is rejected locally. Input counts are estimates, not provider tokenizer measurements.
- **Memory:** People add, edit or delete their own notes; there is no inferred profile. For the current question, the app prioritises matching notes (including Vietnamese typed without accents). Local use and sending notes to the configured endpoint are separate choices. Disabling sharing affects future requests; it cannot retract past disclosures. Clear notes and clear conversations are separate actions. Failed writes are reported; deleting all AI data cancels any running conversation and invalidates in-memory drafts. A single 30-day retention rule keeps recent conversations intact.
- **Five scoped tools:** Search enabled catalogues, recall the last visible proposal, inspect the current track and up to eight upcoming entries (only with optional player-context consent), and propose a queue. Search exposes at most 24 compact results. Results include per-turn handles and bounded display metadata; local track IDs, artwork/stream URLs and queue objects are not sent. A model cannot invent playable IDs, enqueue directly, or reuse a player position as a catalogue handle.
- **Recipient boundaries:** The v4 consent dialog distinguishes prompt/transcript to the selected AI endpoint, search phrases to music catalogues and compact catalogue results back to the endpoint. Personal notes and playback context are separate choices. v3 receipts need fresh confirmation. Changing recipient or withdrawing permission stops existing requests; each transfer rechecks consent. Switching endpoints clears the previous API key and custom header values; unsaved model discovery never inherits another recipient’s credentials. The intent-only composer does not send catalogue results to the model.
- **Verification:** After installing project dependencies, run `npm run typecheck` and the existing TypeScript test harness on `scripts/tests/ai*.test.ts`. In particular, `npx tsx scripts/tests/ai-dj-app-handoff.test.ts` exercises the actual app entry point and policy using offline network/keychain/storage fixtures. For the UI smoke: export with `npm run build:web -- --output-dir /tmp/holy-export`, then run `node scripts/tests/ai-dj-web-smoke.cjs /tmp/holy-export` with jsdom 26 resolvable (optional test-only dependency). The smoke starts with missing, partial (composer only), old-version, and wrong-provider grants. It opens the actual Settings dialog, grants permission, and verifies both reopened and new chats receive replies without restarting. Settings and chat share one receipt/category check; old or partial receipts require explicit regrant. Mounted views refresh only after a successful write. These checks do not substitute for a native-device or live-provider test.

---

Written before the chat feature grows further, because the previous version of
`docs/AI-DJ-FEATURE-SPEC.md` states a rule that the agent now deliberately breaks:

> “### No autonomous model tool loop in v1 — The model makes one structured intent call… does not
> receive candidate results for a second reasoning turn.”

That was right for v1 and is wrong as an invariant. This document supersedes it, says what is
actually true today, and draws the line that must not move again without a decision here.

Scope: everything under `src/services/ai/` and `src/services/ai-dj/`. Product spec for the composer
path stays in `AI-DJ-FEATURE-SPEC.md`; the platform under it stays in `AI-PLATFORM-ARCHITECTURE.md`.

---

## 1. Two flows, one runtime

| | Composer (`ai-dj`) | Conversation (`ai-dj-agent`) |
|---|---|---|
| File | `src/services/ai-dj/intent.ts` | `src/services/ai-dj/agent.ts` |
| Model does | one call, returns an **intent** (no song names) | multi-round loop, calls tools, returns prose + optional proposal |
| Who picks songs | deterministic app code (`curate.ts`) | the model, **but only IDs the app returned this turn** |
| Tools | none | `dj-search-catalogue`, `dj-now-playing`, `dj-propose-queue` |
| Can playback start? | only when the user taps | only when the user taps |
| Support features | `ai-dj-search` (catalog query text) | same, shared |

Both run on the same orchestrator, registry, consent repository and error taxonomy. The agent is an
**additive** feature, not a rewrite: `ai-dj` and its composer are untouched and still pass their
suites. The one shared platform change was allowing `assistant`/`tool` message roles in
`ProviderMessage` and the orchestrator allowlist.

### The line that must not move

1. **No tool may start, stop, skip or reorder playback.** Enforced structurally: no tool declares
   `confirmed_write`; `scripts/tests/ai-dj-agent.test.ts` asserts it.
2. **The model may not name a track it did not receive.** Two independent gates: the tool registry
   is rebuilt per run (`agentTools.ts:97`) so `seenTrackIds` cannot leak across turns, and
   `agent.ts` filters proposed IDs against what the runtime handed out this run.
   Both are tested with invented IDs.
3. **Nothing is sent without a per-feature consent receipt on the same policy version.**
4. **Prompt text never becomes music data.** No code path writes prompt/history into a playlist,
   queue or metadata. Proposals are transient until the user accepts.

Anything that would change 1–4 needs a new decision in this file first, not a patch.

---

## 2. Gaps found on 2026-12-08, and what was done

| # | Gap | Severity | Status |
|---|---|---|---|
| 1 | Agent sent the prompt **without a consent receipt**: `authorizeFeature`, `authorizeTransfer` and `grantAiDjPromptConsent` only knew `ai-dj` and `ai-dj-search`, so `ai-dj-agent` could never be authorized — the transfer check would have thrown `policy_rejected` in the middle of a run | high | **fixed**, see §3 |
| 2 | Two tool layers: `agentTools.ts` (closed registry, declared `network_read` transfer) plus `agent.ts` bypassing `executeTool` via three ad-hoc runtime methods. The declared permission was decorative, and its redaction/max-result logic was skipped | high | **fixed**, see §3 |
| 3 | `aiDjAgentFeature.contextPolicy.remoteCategories` claimed `library`; nothing in the agent reads the library | medium | **fixed** |
| 4 | `orchestrator.ts` computed `inputBytes` once before the loop → the per-turn budget was wrong for rounds 2…n | medium | open, §6.3 |
| 5 | Dead platform surface: `context/contextBuilder.ts` (181 lines), `memory/memoryRepository.ts` (412), `diagnostics/localDiagnostics.ts` (175), `registry/providerRegistry.ts` (83) — **zero** production references, reachable only from `scripts/tests/ai-persistence.test.ts` and `ai-platform.test.ts` | medium | **deleted**, §4 |
| 6 | Duplicated consent orchestration: `revokeAiDjPromptConsent`/`saveAiDjProviderConfig` hard-code one array literal each; `grantAiDjPromptConsent` another — the second list is why gap 1 existed | medium | needs helper, §6.1 |
| 7 | `scripts/tests/ai-dj-agent.test.ts` fakes `generate()` and calls tools itself instead of driving `runtime.executeTool`, so it would not have caught gap 2 | medium | **fixed**, see §3 |
| 8 | `appRuntime.ts` imports `../ai-dj/agent` twice (lines 14–22 and 24) | low | **fixed** |
| 9 | `AiDjChatModal.tsx` is 400 lines with 6 `useState` and the tool host inline; past the point where the next feature should be added here | low | boundary set, §7 |
| 11 | The composer kept three local readiness booleans (`aiReady`, `endpointReady`, `consentReady`) after moving to `checkAiDjReadiness`; nothing reset them, so `allGuardsReady` was permanently false and **the send button could not be pressed** while the banner said everything was fine | **high** | **fixed**, §3 |
| 12 | The conversation trimmed history to a hard-coded 12 turns, overriding the `maxHistoryTurns` the person set in settings, and under-reported how many turns were left out | high | **fixed**, §10 |
| 13 | Deleting a conversation did not stay deleted: `persist` closed over the old `sessionId` and recreated the session on the next message; two quick deletes could resurrect the first | **high** | **fixed**, §10 |
| 14 | The memory panel counted notes with `selectMemoryNotes`, which ignored the block header, so "3/4 notes fit" promised a note `buildMemoryBlock` dropped | medium | **fixed**, §10 |
| 15 | Rename shared its text field with the note box: a half-written note could become a conversation title or vanish | medium | **fixed**, §10 |
| 16 | The chat checked readiness once, when the sheet opened; consent revoked behind the sheet would still send (including memory notes) | high | **fixed**, §10 |
| 17a | A stopped turn left the question in the transcript, as if it had been asked and ignored; accepting a proposal that was already fully queued wrote "added 0 tracks"; a track that refused to play failed silently | medium | **fixed**, §10 |
| 20 | The composer's "Replace queue" button called `playOne`, which asked "this will replace the queue, continue?" again — on a device already playing something the mix could never start | **high** | **fixed**, §3 |
| 21 | `playTrack` returns `'failed'`/`'superseded'` and never throws, but every caller wrapped it in try/catch; a failed start closed the sheet and left the old track playing, as if it had worked | **high** | **fixed**, §3 |
| 22 | Removing a track from the preview did not return it to the replacement pool, so "swap" starved exactly while a person curated; the header counted on-screen tracks while Play/Add/Save used the filtered list | medium | **fixed**, §3 |
| 23 | `testConnection()` existed on the adapter with **no caller**: the only way to learn an endpoint or key was wrong was to spend consent and a request | medium | **fixed**, §11 |
| 24 | Conversations were kept with no age limit — a year-old transcript stayed in storage indefinitely | medium | **fixed**, §10 |
| 25 | The chat planned context with an empty `head` and sent the memory block beside the plan, so notes were never charged to the window and the estimate under-reported the prompt | **high** | **fixed**, §10 |
| 26 | The starter suggestions in the chat did nothing at all while the gate was shut: no message, no reason | low | **fixed**, §10 |
| 19 | The memory panel appended new notes at the end while `normalizeMemoryNotes` keeps the first 20, so the 21st note was saved and then silently discarded on the next read; the panel neither refused it nor showed a count | medium | **fixed**, §10 |
| 18 | With `apiFormat: 'responses'`, the assistant's `toolCalls` were dropped when building `input`: the result became a `function_call_output` with no preceding `function_call`, which OpenAI-compatible gateways reject with 400 mid-round. Only the *first* request of a conversation was covered by a test, so nothing caught the second | **high** | **fixed**, §9 |
| 17 | `validateProviderResponse` parsed **tool arguments** with the tool's own schema and threw `policy_rejected`, so one malformed argument from the model killed the whole turn — the literal "the AI hangs" report. Arguments are now shape-checked there and refused inside `executeTool`, which the agent turns into a tool error the model reads and corrects | **high** | **fixed**, §3 |
| 10 | Spec drift: agent missing from `AI-DJ-FEATURE-SPEC.md`; its §5 rule now false | doc | this file |
| 27 | A turn that finished after the person deleted / switched / closed its conversation still appended its answer, and "Retry" could push a failed question into a different conversation | **high** | **fixed**, §10 |
| 28 | The pre-sessions transcript (`conversation.ts`, its own storage key) had no reader: the text stayed on the device, visible to no screen and deletable by none | high | **fixed**, §10 |
| 29 | Nothing enumerated the AI-owned stores, so "delete all AI data" did not exist and a future key could have survived it | medium | **fixed**, §4 |
| 30 | The "Open settings" button on a chat error appeared for every refusal and never for anything else; the composer sent people to settings for a rate limit | medium | **fixed**, §3 |
| 31 | Settings search indexed only ai/privacy/provider/model, so "ghi nhớ", "cuộc trò chuyện", "đồng ý", "xoá dữ liệu" found nothing (spec §6 lists them) | low | **fixed** |

---

## 3. Changes made in this pass (structure, no new features)

- **One tool path.** The feature's `run()` now gets APP capabilities through `runtime.executeTool`
  (`agent.ts`), so permission, schema, timeout, result-size ceiling and redaction come from the
  runtime. Tool IDs are the closed set in `AI_DJ_AGENT_TOOLS`. The host adapter is one function
  (`appRuntime.ts` → `agentToolHost`) instead of an ad-hoc runtime extension; the duplicated
  `AiDjAgentToolHost`/`AiDjAgentHost` pair is one type.
- **Consent knows all three features.** `AI_DJ_CONSENT_FEATURES` is a single list; grant, revoke and
  the runtime policy iterate it, so adding a fourth AI DJ feature cannot silently lose its receipt.
- **The agent's declared data is what it uses.** `remoteCategories` is `['prompt','catalogue_query']`
  (the search tool's own transfer still declares `catalogue_query`); `library` removed.
- **Tests drive the real dispatch path**, including a check that a disallowed tool ID is refused.

**Four layers, four different failures — do not confuse them.** `scripts/tests/ai-dj-agent-conversation.test.ts`
drives the orchestrator exactly as `appRuntime.runAiDjAgentTurn` wires it, with a provider that
behaves like a model having a conversation:

| The model does | Where it is caught | What the person sees |
|---|---|---|
| names a tool the feature may never call | request-shape validation (`validateProviderResponse`) | the turn fails: `policy_rejected` |
| names an allowed tool with unusable arguments | `executeTool` → tool args schema | the model is told, and it answers anyway |
| calls a tool that throws or times out | `executeTool` → answered with a reason | same: the turn continues |
| proposes an ID no search returned | the tool's own gate | `accepted: false` with "search first" |

Only the first is fatal, and that is deliberate: it means the conversation would be sent with a
call this feature is not allowed to make. The other three are the model being wrong about a call,
which is recoverable information, not a policy violation.

## 4. Dead platform surface — deleted

`contextBuilder`, `memoryRepository`, `localDiagnostics`, `providerRegistry` were fully implemented,
schema-validated, tested… and unused by the app. They encoded real privacy rules but they were *not*
a foundation the current features use: the agent builds its own context in `toProviderMessages()`,
and the notes the DJ remembers are the user-authored, inspectable ones in `ai-dj/memoryNotes.ts`.

**Decision (asked, answered): delete all four plus their tests.** ~850 lines removed; the two test
files keep what still guards production code (`normalizeProviderCapabilities`, `toolRegistry`,
settings/consent persistence). Nothing was re-implemented elsewhere to replace them, and git history
holds the old code if an inferred-memory feature is ever decided on (§7).

The rule that outlives them: **no new file under `src/services/ai/` may be written "for later".** If a
module has zero production importers, it does not ship.

### "Delete all AI data" is one list, and a test keeps it whole

`services/ai/dataParts.ts` names every AI-owned store and the storage keys each one owns;
`appRuntime.clearAllAiData()` walks it, catches per part and returns which parts refused. The
settings screen shows the outcome per part instead of a blanket "done". A test walks `src/` for
`@holysic/ai/...` keys and fails if any key is not covered — the failure it prevents is a future key
that survives "delete everything" while the screen says it did not. Music data (history, likes,
playlists, downloads, library) is deliberately not a part, and the test says so.

## 5. Settings that should not be settings

A context window, tokens reserved for the answer, a characters-per-token ratio and a maximum-turn
count were four editable fields on one card. Nobody knows their endpoint's window by heart, a wrong
answer either overflows the request or throws away half the conversation, and the estimate was a
guess anyway. **The card is now one question with two answers** — `standard` (8k window, 12 turns)
and `longer memory` (32k, 40 turns) — applied on tap, saved immediately, with the pill reverting and
saying so if the write fails. The numbers still exist (`AI_CONTEXT_SIZE_PRESETS`), are still bounded,
and are still reachable under *Advanced options* for somebody who actually knows their model; what
disappeared is the requirement to understand them.

The same rule applied to the explanation: `describeContextPlan` used to say "left out N older turns
to fit the model's context" — context and tokens are the implementation, not the experience. It now
says the DJ only remembers the last few turns and how many were left out. A test asserts the line
contains no jargon.

The behaviour card followed. It opened with a 4,000-character system prompt and a timeout in seconds;
neither is a decision a person has. It now asks the two questions that are: **how long to wait** — 15
/ 30 / 60 s pills, with 30 highlighted because that is the default (`AI_DJ_DEFAULT_TIMEOUT_SECONDS`,
one constant shared by the store, the pills and a test) — and **how the DJ should word things** —
Steady / Balanced / Loose, which map to temperature ranges rather than a number from 0 to 1. The
prompt and an exact timeout are one tap away under *Custom prompt & exact timeout*, and Save is
disabled while nothing has changed, with the card saying "Using exactly what is saved."

Two smaller dead ends in the chat: "Remember this" was not rendered at all on a message over 160
characters, and a second tap on an already-kept message returned silently. A long message now keeps
its first 160 characters and says so in the line under the note; a repeat tap says the note exists.

Retention is the third quiet one. Conversations are pruned at 30 days when they are read, and the
store used to write the shorter list back without a word — a person returning after a month saw
conversations missing. `takeSessionPruneReport()` now hands the count to the chat once, which says
how many older conversations were removed. Once, not as a banner: the fact is worth stating and not
worth repeating. The count is now accompanied by the age of the oldest conversation ("oldest 12 days
ago"), and the same 30-day rule is offered as a *Delete ones older than 30 days* button — one
definition of "old", passed as an argument to `pruneSessions` rather than reimplemented in the
screen. "Delete all conversations" stays for people who want exactly that.

## 5b. "I allowed it in settings and still cannot chat" (2026-12-09)

Reported from real use, with the two halves of the app disagreeing: Settings showed the consent
granted, the chat showed *consent needed* and kept the input shut. Nothing threw, so no test failed.
Three causes, all in the same seam between what Settings writes and what the chat reads:

1. **Consent receipts were discarded on the next read.** `sanitize` dropped any receipt whose
   categories were not already in `remoteDataCategories`. The grant path writes the receipts first
   and the category list second, so the receipt existed for one read and then vanished. It now keeps
   every valid receipt; the overlap between a receipt and `remoteDataCategories` is still required —
   at the gate, where `checkAiDjReadiness` demands both, which is the place that decides whether data
   may leave. Keeping the record and allowing the transfer are different questions.
2. **Each consent write erased the others.** `recordConsent` and `revokeConsent` rebuilt the receipt
   list from the *sanitized* view, so the second of three grants (one per feature) took the first
   away. Both now edit the stored records and persist, which is also why a revoke for one feature
   can no longer take another one with it.
3. **A model typed by hand was dropped.** The sanitizer validates `modelId` against the cached
   provider catalogue; `saveAiDjProviderConfig` wrote settings before that cache was refreshed, so
   the model was checked against the previous list and discarded — leaving "Setup needed, no model
   selected" on a card the person had just filled in. The save now refreshes the cache first.

And the screen-level half: the conversation answered "can I run?" once, when the sheet opened.
Settings opens *over* it, so returning after consenting met the stale answer. It now re-asks on
foreground (`AppState`), re-asks before a send is refused, and Settings reports what was written
rather than what was requested.

`ai-dj-readiness.test.ts` now walks the whole order against the real repository — enable, save
provider, type a model, grant three receipts, set categories — and asserts the chat is ready at the
end. That test fails on any of the three bugs.

## 6. Open items

1. ~~Consent helper~~ — done: one `AI_DJ_CONSENT_FEATURES` list (§3).
2. ~~`tool_call_id`~~ — done: `ProviderMessage` carries `toolCallId`, `name` and `toolCalls`; the
   orchestrator validates and forwards them; the adapter maps them to `tool_call_id` / `tool_calls`
   (Chat Completions) and `function_call_output` (Responses). The agent replays the assistant call
   before its result.
3. **Per-round input budget.** `inputBytes` is still measured once per generation call, which is
   correct: each call sends a bigger message array and is measured on its own. What remains is the
   *run* ceiling (`maxInputBytes` per call vs `providerInputBytes` accumulated) — it is conservative
   but not wrong. Leave it; change only with a measurement.

### What actually made tool rounds stall (2026-12-08)

Recorded because "the AI hangs" was the report and none of it was the model:

| Cause | Effect | Fix |
|---|---|---|
| Tool results sent without `tool_call_id`, assistant `tool_calls` never replayed | provider rejects the follow-up or the model loses its own thread | message correlation, §6.2 |
| Responses API replay dropped the `function_call` item, keeping only the output | 400 on the second request of every tool round on that API format | one message may yield several input items, tested on the replay request |
| One failed/refused tool call threw out of the loop | run died mid-conversation with a generic error | the call is always answered, with a reason the model can act on |
| Whole-run tool byte budget reused the per-result ceiling | a single large search result exhausted the allowance; every later call failed | `maxToolResultTotalBytes`, separate number |
| `stream: true` answered with plain JSON (or the wrong content type) | `invalid_response` mid-run | sniff the body, not the header |
| Streamed deltas are the JSON envelope | chat showed `{"reply":"` instead of words | `streamedReplyText()` reads the sentence out of the envelope |
| `invalid_response` treated as non-retryable | one dropped stream = one dead turn | retried once; genuinely malformed output still fails |
| `supportsModel` required the model to be in the fetched list | manual model IDs failed with `unsupported` on gateways that block discovery | the configured model is accepted |

## 7. Roadmap — what may be added, and what may not

**Now (v1, shipped):**
- composer + conversation, three tools, propose-only safety
- a proposal can be played, queued **or saved as a playlist** — the chat offers the same three
  outcomes as the composer preview, because a good result should not vanish with the conversation
- conversations persisted across sheet closes (30 kept, renameable, deletable), memory notes the
  person writes or promotes from a message, a context window they set
- tests: 19 suites under `scripts/tests/ai*.test.ts`, ~181 checks — 22 agent, 8 conversation through
  the real orchestrator, 20 adapter, 21 context/memory-budget/turn-scope, 16 insight, 8 readiness,
  10 streaming, 6 settings-persistence (including the storage-key coverage check), 2
  capability/tool-registry, plus consent, curate, catalogue, composer, intent, personalization,
  startup and error-copy checks. Run them with `npx tsx scripts/tests/ai-dj-context.test.ts` etc.

**Next, only when there is a real need:**
- a `dj-save-playlist` tool *proposing* a playlist (still user-confirmed)
- memory recall — `ai-dj/memoryNotes.ts` covers the user-authored case, and that is the only kind of
  memory that ships. *Inferred* preferences were removed with §4 and would need a product decision
  (and a new module) to come back
- a real tokenizer instead of the conservative characters-per-token estimate

**Not without a new decision here:** any tool that mutates playback; any second autonomous loop;
any second place that builds AI prompts; any feature that skips `AI_DJ_CONSENT_FEATURES`.

**Boundary rules for whoever adds the next feature**
1. New model-visible behaviour = new `AiFeatureDefinition` with its own budget, schemas and consent.
2. A feature may only reach app capabilities through `runtime.executeTool` + sealed registries.
3. Every new tool gets a test asserting it cannot start playback.
4. No new file under `src/services/ai/` may be written “for later” — the four in §4 are the cautionary
   example, not the pattern.

---

## 8. One feature, two doors (UI contract)

Added after the first build: the conversation existed but was unfindable, and it silently failed
while the composer worked. That was not a styling problem, it was a contract problem.

**The contract**

| Rule | Where |
|---|---|
| Every door computes readiness through `checkAiDjReadiness()` — never inline, never skipped | `src/services/ai-dj/readiness.ts` |
| A blocked state is shown **before** typing, names the one blocker, and links to the page that fixes it | `AiDjChatModal.tsx` banner |
| Settings links deep-link to the AI page (`openSettingsPage('ai')`), not to whatever page was last open | `SettingsScreen.tsx` |
| Each door links to the other, in one tap | chat intro → composer; composer hero → chat |
| The conversation is the primary home entry; the form lives one tap inside it | Home masthead |

**Why one readiness function.** The composer computed it inline as `aiReady && endpointReady &&
consentReady`, while the chat computed nothing. A person whose settings satisfied the composer got a
chat box that accepted a message and then failed with a generic error. Two screens, two answers, one
wrong — the same shape of bug as the consent list in §2. Requirements are declared once
(`aiDjComposerRequirements`, `aiDjConversationRequirements`) and the conversation deliberately
requires exactly what the composer does, so the two doors cannot disagree about the same feature.

**Copy rules.** Never "check your settings" — say what is missing and offer the one action that fixes
it. If the message would be identical for two different problems, it is not specific enough.

**Open UI work, in priority order**
1. The chat loses its conversation when closed (component state). Persisting it per session is the
   next real improvement, not another tool.
2. A proposal in the chat has Play / Add-to-queue; the composer also has *replace queue* with a
   confirmation naming the track. The chat needs the same affordance or the two doors stay unequal.
3. No entry point shows *why* AI DJ is unavailable until you are inside it. A dot on the masthead
   pill when ready would let the person know it is usable without opening it.

**Not allowed:** a third entry point, a second readiness calculation, or a new AI surface that does
not appear in this table.

---

## 9. Streaming and mid-run resilience (contract)

**Streaming is real, and it is not the reply.** Every feature forces a structured response, so the
provider streams the *envelope*. `streamedReplyText()` turns it back into prose for the chat; the
provider adapter emits `text_delta` per chunk, `tool_call_delta` while a call is being written, and
`tool_progress` while a tool runs. The chat shows: streaming text → tool activity line → finished
bubble. No spinner without a verb.

**A run may not die of one bad tool call.** `executeTool` failures other than cancel/timeout are
converted into a tool message the model can read (`TOOL_ERROR_MESSAGES`), and the loop continues.
Cancel and timeout still end the run, because the person or the clock said so.

**Transient transport failures are retried once.** `invalid_response` is retryable: dropped streams,
proxies answering JSON, truncated tool deltas. Deterministic failures (`invalid_output`,
`policy_rejected`, `provider_refused`) are not.

**Failures are described, not lumped.** `describeAiDjFailure(code, vi)` maps every error code to a
next step; the chat renders it with a one-tap Retry of the failed turn. Cancelling is not an error.

**The transcript outlives the sheet.** `sessions.ts` (shape, bounds, titles, retention, tested) and
`sessionStore.ts` (durable IO) keep up to 30 named conversations of 40 turns each on device. The
older single-transcript modules (`conversation.ts`, `conversationStore.ts`) were deleted with the
storage key they owned — after the first read, `adoptLegacyConversation` folds that text into a
conversation and the old key is removed, so text a person typed is never left in storage with no
screen that can show or delete it.

**Nothing is written into a conversation that is no longer the one on screen.** A turn carries the
session it was asked in and a monotonic token (`turnScope.ts`, tested); `Stop` keeps its scope so the
optimistic question can still be taken back out, while delete / new / open-another / close all
abandon it. Without this, a late answer appended itself to a conversation the person had just
deleted or replaced. Retry follows the same rule: the failed text and the conversation are stored
together, and the button only appears in that conversation.

**What is still not done, honestly**
- No token-level cancellation of an in-flight provider request beyond aborting the fetch.
- The composer does not stream its progress text the way the chat does.
- Under a multi-round conversation, tool results are re-sent every round; a cheap dedupe would cut
  input bytes, but it needs a measurement before it becomes an optimisation.

---

## 10. Context, memory and conversations (contract)

Four things that look like features and are really one question: *what does the model get to see,
and who decides?*

| Concern | Module | The rule |
|---|---|---|
| How much fits | `ai-dj/contextPlan.ts` (pure) | Budget in tokens from settings; trim history from the oldest end; never split a turn; say how many were left out |
| What the person chose to remember | `ai-dj/memoryNotes.ts` (pure) + `memoryStore.ts` | Only user-written notes, visible and deletable; sent only when sharing is on; dropped before history if space is short |
| Which conversation | `ai-dj/sessions.ts` (pure) + `sessionStore.ts` | Up to 30 sessions × 40 turns; titled from the first message, renameable; newest first |
| Whether it may be sent at all | `ai-dj/readiness.ts` | Whatever is actually in the prompt must be in the consent receipt: turning memory on adds the `memory` category to the gate |

**Context budget is endpoint state, not feature state.** It lives in `AiSettingsV1.context`
(`contextWindowTokens`, `reserveForOutputTokens`, `charsPerToken`, `maxHistoryTurns`) because it
describes the model, not the DJ. The estimate is deliberately pessimistic — 3 characters per token
by default — because underestimating the prompt is recoverable and overestimating means a rejected
request. The default window is 8k; the picker offers 4k…128k.

**Memory here is not the memory feature under `services/ai/memory`.** That one stores
schema-validated inferences about the person, gated behind review and consent, and is still unused by
any feature (§4). This one stores sentences the person typed into a box. Keeping them separate is
deliberate: an assistant that quietly infers your taste is a different product decision, and this is
not that decision.

**Nothing here is inferred.** No note is created from listening history, search results or model
output. `createMemoryNote` only accepts text a person typed. That is the line: memory that is
inspectable and authored is a feature; memory that is guessed is a liability.

**Three places to look, one list.** The conversation panel, the composer's privacy line and the
settings card all read the same stored notes, and settings can delete them: a note that can only be
removed from inside a chat is not really "deletable at any time". Counts shown in those three places
come from `selectMemoryNotes`, so they agree with what is actually sent.

**Two doors into the same memory.** The conversation panel lets a person write a note by hand; a
message they already sent can also become a note in one tap (`createMemoryNote` on the message text
only, capped at 160 characters, duplicates ignored). The composer sends the same `memoryNotes`
through `interpretAiDjRequest`, so "make me a playlist" and "keep talking to the DJ" see one list,
not two. Both paths add the `memory` category to the consent gate.

**The gate is asked twice, on purpose.** `checkAiDjReadiness` fills the banner when the sheet opens;
`isAiDjRequestAuthorized` — with the same `aiDjConversationRequirements` input, plus the categories
of what is *actually* in this request — is asked again immediately before the model call, because
consent and the endpoint can change while a sheet is open. The memory block is built from that
second reading, so a note is never sent without the `memory` category. A refusal removes the
optimistically-added user turn and puts the text back in the box: a message that looks sent but was
never sent is worse than an error message.

**Export is an exit, and on web there is no share sheet.** `expo-sharing`'s `shareAsync` does not
work in a browser, and this repo ships a web build (`vercel.json`). Rather than hide the button, the
web path copies the same JSON to the clipboard with a line saying what is in it — and still points
at reading it as sensitive. The native path is unchanged (file in the cache directory + share sheet).

**The two doors offer the same actions.** The composer preview has Play / Add / Save for the tracks
you reviewed; the chat proposal now does too (Save names the playlist after the conversation, capped
at 80 characters, and never invents a name from model text). Anything that mutates playback is still
one tap away from the model, and only ever yours.

**Still open, stated plainly**
- The context estimate is characters-based. A real tokenizer would be better and is not worth a
  dependency yet; the pessimistic ratio absorbs most of the error.
- Memory notes are not shown to the model as structured fields, only as a labelled system block. If
  they need to be filterable later (e.g. "never suggest this artist"), that becomes a tool.
- The chat's "Play" replaces what is playing and "Add to queue" appends; there is no context API to
  insert the proposal at an arbitrary position, so the card says plainly how many tracks are already
  queued instead of implying it reorders them.

## 11. Checking a connection without spending a request

`testConnection()` is on the adapter, but the useful question a person has is narrower than the
adapter method: *does what I just typed work?* The settings screen performs the same declared request
(`GET` the model list, with the key and custom headers from the draft, nothing saved) and reports:

- latency in milliseconds — the difference between "wrong" and "slow"
- how many models came back, or the failure code mapped to a sentence that names the fix
- what the check does **not** prove: the list loading does not mean the chosen model can generate.
  Saying that is cheaper than a false green.

The draft is used deliberately. A check that required saving first would revoke consent on an
endpoint change, which is the wrong order for "let me see if this works".

"Check connection" and "Fetch models" were two buttons behind one GET to the model list, and people
had to choose between them for no reason. They are now one button — *Check & load models* — which
reports latency and the outcome and fills the list in the same pass. The draft, the "what this does
not prove" line and the separate error mapping all stay.

---
