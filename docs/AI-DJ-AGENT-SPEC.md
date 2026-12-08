# AI DJ agent — design, boundaries, roadmap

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
| 4 | `orchestrator.ts` computed `inputBytes` once before the loop → the per-turn budget was wrong for rounds 2…n | medium | open, §5 |
| 5 | Dead platform surface: `context/contextBuilder.ts` (181 lines), `memory/memoryRepository.ts` (412), `diagnostics/localDiagnostics.ts` (175), `registry/providerRegistry.ts` (83) — **zero** production references, reachable only from `scripts/tests/ai-persistence.test.ts` and `ai-platform.test.ts` | medium | open, decision needed, §4 |
| 6 | Duplicated consent orchestration: `revokeAiDjPromptConsent`/`saveAiDjProviderConfig` hard-code one array literal each; `grantAiDjPromptConsent` another — the second list is why gap 1 existed | medium | needs helper, §5 |
| 7 | `scripts/tests/ai-dj-agent.test.ts` fakes `generate()` and calls tools itself instead of driving `runtime.executeTool`, so it would not have caught gap 2 | medium | **fixed**, see §3 |
| 8 | `appRuntime.ts` imports `../ai-dj/agent` twice (lines 14–22 and 24) | low | **fixed** |
| 9 | `AiDjChatModal.tsx` is 400 lines with 6 `useState` and the tool host inline; past the point where the next feature should be added here | low | boundary set, §6 |
| 10 | Spec drift: agent missing from `AI-DJ-FEATURE-SPEC.md`; its §5 rule now false | doc | this file |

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

## 4. Dead platform surface — decision needed

`contextBuilder`, `memoryRepository`, `localDiagnostics`, `providerRegistry` are fully implemented,
schema-validated, tested… and unused by the app. They are not cruft to delete blindly (they encode
privacy rules) but they are *not* a foundation the current features use either — the agent builds
its own two-line context in `toProviderMessages()`.

Recommended, cheapest first: **keep `contextBuilder`/`memoryRepository` only if memory is on the
roadmap within the next milestone; otherwise delete all four with their tests and re-add from git
history when needed.** Do not leave them imported by nothing while a fourth copy of the same idea
grows in `ai-dj/`. Ask before deleting — it is 850 lines and a test file.

## 5. Open items, in the order they should be fixed

1. **Per-round input budget** (`orchestrator.ts`, `inputBytes` computed once). Conversations are the
   first feature where the request grows per call; fix by measuring per generation.
2. **Consent helper**: replace the three hard-coded feature lists with `AI_DJ_CONSENT_FEATURES`
   iteration in grant/revoke/config-change.
3. **`tool_call_id`**: tool results are `{role:'tool', content}` with no correlation ID. Tolerated by
   the custom OpenAI-compatible endpoint today; if a stricter provider is ever supported, the
   message shape needs the call ID. Add a provider capability flag rather than a branch.

## 6. Roadmap — what may be added, and what may not

**Now (v1, shipped):** composer + conversation, three tools, propose-only safety, 18 agent checks.

**Next, only when there is a real need:**
- persistent conversation per session (today it lives in component state and dies on close)
- a `dj-save-playlist` tool *proposing* a playlist (still user-confirmed)
- memory recall, if §4 keeps `memoryRepository`

**Not without a new decision here:** any tool that mutates playback; any second autonomous loop;
any second place that builds AI prompts; any feature that skips `AI_DJ_CONSENT_FEATURES`.

**Boundary rules for whoever adds the next feature**
1. New model-visible behaviour = new `AiFeatureDefinition` with its own budget, schemas and consent.
2. A feature may only reach app capabilities through `runtime.executeTool` + sealed registries.
3. Every new tool gets a test asserting it cannot start playback.
4. No new file under `src/services/ai/` may be written “for later” — the four in §4 are the cautionary
   example, not the pattern.

---

## 7. One feature, two doors (UI contract)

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
