# AI feature exploration — parked pending platform foundation

**Status:** exploratory feature-level notes only; not an approved product design. No AI provider, credentials, backend, or AI feature is enabled. The reusable platform architecture and its completion gates now live in [`AI-PLATFORM-FOUNDATION.md`](./AI-PLATFORM-FOUNDATION.md).

The Mix It / AI DJ notes below are historical exploration and have been superseded by the separate proposal [`AI-DJ-FEATURE-SPEC.md`](./AI-DJ-FEATURE-SPEC.md), created after the user asked to design that feature. Use the feature spec as the current proposal; neither document authorizes implementation or provider calls.

## Exploratory notes (not an approved feature contract)

The original discussion used a natural-language mix in the existing Mix It flow as a possible first AI feature. That is only a future candidate, not a selected launch feature. The reusable platform architecture is defined in `AI-PLATFORM-FOUNDATION.md`; feature-specific decisions here remain parked until the user begins that separate design phase.

The safety ideas below are retained as historical exploration, not implementation requirements for the foundation. Do not build a feature, provider request flow, or Mix It changes from this document alone.

V1 does **not** promise audio understanding such as BPM, energy curves, or lyric sentiment. Current `Track` metadata includes fields such as title, artist, genre, duration and explicitness; it has no trustworthy mood/BPM annotation. Personalization must be described in terms of the evidence the app actually has.

## Current code that this design reuses

- `HolySicContext.startInstantMix` currently searches iTunes using a query, falls back to VN trending, applies the blacklist and shuffles. It is the current behavior to preserve as the non-AI fallback.
- `HolySicContext.searchTracks` searches configured music catalogues and applies the blacklist. The AI path should use this capability through an adapter, not duplicate providers.
- `Track` is the candidate record; `ListeningEvent` records a track, play time and listened seconds.
- `tasteOf` in `services/home/tasteSignals.ts` deliberately withholds a taste summary until it has at least 20 plays and 3 distinct artists. Below that threshold the mix must be prompt-led, not falsely described as personalized.
- `resolvePlayableStream` is the existing playback resolver. A search result is metadata, not proof that a full-length stream will still work when playback starts.

## High-level modules

```text
Mix It UI
  └─ AIRequestController (state machine, cancellation, deadline, request ID)
       ├─ FeatureRegistry → MixFeature definition (schemas, prompt version, tools, policy)
       ├─ ContextBuilder → request-scoped, minimal context + approved memory
       ├─ AIProviderAdapter → strict structured MixPlan (provider is swappable)
       ├─ ToolRegistry → allowlisted app functions; app executes all tools
       ├─ CandidatePipeline → catalog results → deterministic filters/rank → playable checks
       ├─ MemoryService → inspect / propose / commit / forget with provenance
       └─ Diagnostics → stage timings and error codes; never raw prompts by default
```

Suggested source layout (names can change during implementation):

```text
src/services/ai/
  contracts.ts             # provider, feature, tool, request/result, error contracts
  providerRegistry.ts      # selected provider profile and capability checks
  orchestrator.ts          # bounded request lifecycle; no feature-specific UI
  toolRegistry.ts          # schemas, permissions, timeouts, concurrency limits
  contextBuilder.ts        # assembles only the context approved for this request
  policy.ts                # hard constraints, privacy, budgets, output validation
  memory/                  # local records, migrations, summaries, edit/forget
  features/mix/            # MixPlan schema, prompts, candidate/ranking policy
  adapters/                # provider-specific transport; add one only after selection
```

A feature registers an ID/version, input and output validators, prompt version, allowed tools, memory namespaces, policy and execution function. It does not own an API key, network client, global memory, or unrestricted tool loop. A second AI feature can register separately without gaining Mix It's tools by default.

## Mix request state machine

```text
idle → validating → planning → searching → checking_playability → preview_ready
                    ↘ fallback       ↘ partial_result       ↘ no_results
Any active state → cancelled | failed
```

Every run gets a unique request ID and cancellation signal. Results from an old request are ignored if the user edits the prompt, starts another run, or closes the sheet. The existing queue/current track is not changed until the user confirms Play or Save.

### 1. Validate the user's request

- Bound prompt length, strip control characters, preserve language, and reject empty input.
- Separate **hard constraints** (explicit “avoid this artist/song”, blacklist, explicit-content choice) from **soft preferences** (genre, mood words, novelty).
- If the requested duration or constraint is ambiguous, use safe defaults or ask one targeted clarification; do not silently invent detailed preferences.

### 2. Build context

The app—not the model—collects a request-scoped context:

- explicit preferences the user has allowed the feature to use;
- a small, on-device taste summary when enough history exists;
- recent track IDs for repeat avoidance;
- enabled sources, country/language setting and blacklist.

Raw play history and the full library are not sent. By default, the model receives only the prompt and the minimum structured request context. If an optional memory is sent to a remote provider, disclose that exact behavior and require the relevant personalization/AI consent.

### 3. Get a strict plan, not a list of song names

One provider call returns validated JSON matching a versioned `MixPlan`, for example:

- a small bounded set of search queries;
- country/market and safe search options;
- hard exclusions and soft preferences;
- target length and desired diversity.

The plan cannot contain arbitrary URLs, source credentials, track IDs, playback commands, or memory writes. Invalid JSON/schema, unsupported fields, or an over-broad plan are rejected before any tool runs. The provider adapter normalizes different APIs into this same contract.

### 4. Execute allowlisted tools in the app

The model may request only registered tools. The application validates each tool's arguments and executes it. V1 tools should be narrowly scoped:

| Tool | Reads/writes | Limit |
|---|---|---|
| `searchCatalog` | Existing enabled catalogue search; returns real `Track` candidates | bounded query count/result count; no arbitrary URL |
| `getTasteSummary` | Local aggregate only | no raw history; disabled below evidence threshold |
| `getRecentTrackIds` | Local IDs for repeat filtering | IDs need not be sent to the model |
| `checkPlayable` | Existing resolver for a candidate | only candidates returned by catalog search |
| `proposeMemoryChange` | Creates a pending proposal, not a committed memory | validated namespace and value; no direct write |

The app executes provider searches with bounded concurrency and `Promise.allSettled`, so one slow or failed source does not discard successful results. The model never receives full candidate lists for a second “thinking” round by default; deterministic app code deduplicates, filters and ranks them. This avoids repeated model calls, excess data transfer and unbounded agent loops.

### 5. Filter, rank and verify candidates

1. Accept only candidates returned by enabled catalogues; deduplicate by stable ID and normalized title/artist.
2. Enforce hard exclusions, blacklist, market and explicit-content settings. Hard constraints are never relaxed automatically.
3. Apply transparent local ranking: text/genre match, user's enabled taste signals, artist/track repetition penalty and diversity. When history is insufficient, rank primarily from the prompt and catalogue data.
4. Check the best small batch through `resolvePlayableStream`; exclude failed results and previews when the request asks for full songs. Use a small concurrency cap and stop when enough playable candidates are found.
5. At playback time, run the normal player resolver/fallback again. A successful preflight cannot guarantee a remote URL will remain available seconds later.

If fewer results survive, report the actual count. Offer to relax a **soft** preference; never relax a hard exclusion, blacklist, or explicit user instruction without consent. Never fill an empty result with bundled/demo content.

## Memory model: persistent app data, not a model's hidden state

The model is stateless between requests. HolySic owns the memory store, decides what to read, passes only an approved relevant subset, validates all proposed changes, and provides edit/forget controls. This distinction must be visible in code and UX.

Use separate namespaces:

1. **Explicit preference** — user said “remember …”; structured value, source `user`, confirmed timestamp, enabled/disabled. A direct “remember” command may save after schema validation and show Undo.
2. **Inferred preference** — aggregate derived from repeated real evidence. The model may propose a readable explanation, but the app requires user acceptance before converting it into a persistent natural-language preference. A single skip is not evidence of dislike.
3. **Session context** — current prompt, candidate IDs and temporary exclusions; expires after the run and is not promoted to long-term memory automatically.

Each durable record needs an ID, version, namespace, structured value, provenance, created/updated/last-confirmed times, confidence/evidence summary and optional expiry. Store no duplicate copy of raw listening history. The user can inspect, edit, disable or clear the memory. Failed memory read/write must not block a mix.

For auditability, every tool result records which memory revision was used. A correction invalidates any cached mix based on the superseded revision.

## Provider/configuration boundary

No AI provider or AI backend is currently selected in the project. The app is a client; a shared provider secret must **not** be embedded in the IPA. Before production, choose one of:

- **Backend proxy (recommended for a shared service):** provider credentials remain server-side; add authentication, per-user rate limits, budget caps, request size limits, abuse protection and a deletion/retention policy.
- **Bring your own key (advanced opt-in):** key stored using platform secure storage, clearly described as user-provided and not perfectly secret from the device owner; never sync/log it.

The provider interface should support structured output, cancellation, timeout and capability discovery. Tool execution remains provider-independent. Custom endpoints/models can be configurable only if they pass a connection/capability test; do not promise tool calling on every “OpenAI-compatible” server. The UI should show provider name, model, status, key/test action, timeout/budget and whether memory is sent.

## Failure and latency policy

Initial engineering targets (to be measured against real providers, not guaranteed product SLAs):

- one planning call; about 6 seconds maximum;
- per catalogue source around 4–5 seconds, collected independently;
- total run deadline around 15 seconds;
- at most a small bounded number of search intents and tool calls; playability checks capped to a small top batch with concurrency 2.

Use typed errors (`timeout`, `offline`, `rate_limited`, `unauthorized`, `invalid_plan`, `provider_error`, `tool_error`, `no_playable_results`, `cancelled`). Retry at most once for transient network/5xx failures if time remains; honor a short `Retry-After` for rate limits. Do not retry invalid plans, authentication failures or user cancellation. Use circuit breaking/backoff for a failing provider and preserve successful partial results.

Fallback order:

1. One transient retry within the overall deadline.
2. Continue with other enabled catalogue sources and any cached local candidates.
3. If AI planning fails, offer the existing deterministic Mix It flow using the user's text/query; clearly label it as fallback.
4. If no playable candidates exist, keep the current queue intact and explain whether search or playback resolution failed.
5. If memory fails, continue without it; do not reset or overwrite user preferences.

Progress states must be truthful. No endless spinner, silent relaxation of constraints, autoplay, or loss of the previous queue.

## UI and user controls

- Entry point: a compact **“Describe a mix”** action inside Mix It / Your Mixes on Home; no permanent chatbot tab.
- Composer: prompt plus simple optional controls (use my taste, avoid recent tracks, duration, explicit content). Do not require filling a long form.
- Preview: list actual tracks, catalogue/source badge, concise reason, remove/swap, refresh, Play and Save as playlist. The reason must be explainable from real metadata/signals, not fabricated model claims.
- Memory: a separate editable **AI memory** section under personalization settings, with disable/clear/export actions. User can turn off all AI and still use normal Mix It.
- Provider: separate advanced settings, never mix keys into the regular prompt UI.

## Diagnostics and privacy

Record timings by stage, provider ID, error category, candidate count and playable ratio. Do not log prompts, memory text, library contents or API keys by default. User-initiated diagnostics may include redacted request IDs. Any remote prompt/profile transfer requires a clear notice; data retention and deletion must be defined before production.

## Acceptance criteria before release

- No model-generated song can enter the queue unless it maps to a real catalog result.
- Every displayed result has a source; failed playability checks are not labeled ready.
- Blacklist and explicit hard exclusions always hold.
- Cancel/close prevents stale results from mutating UI/queue.
- Provider timeout, invalid JSON, rate-limit, one-source failure, memory failure and zero playable tracks each have deterministic tests and user-visible fallback.
- AI disabled/provider unavailable leaves the current Mix It path functional.
- Memory changes are attributable, editable, reversible and covered by tests; no implicit permanent preference from one event.
- Measure end-to-end latency and successful playback rate on real devices and enabled providers before widening rollout.

## Implementation phases

1. **Lock product/privacy decisions:** shared backend vs BYOK; whether a relevant explicit memory may be sent to a provider; default AI opt-in; data retention.
2. **Provider-free core:** contracts, state machine, tool registry, schemas/validators, memory service, deterministic candidate ranking, mock provider and pure tests. No network AI call yet.
3. **One real provider adapter:** structured planning only, cancellation/timeout, safe configuration and diagnostics; test failure modes before UI exposure.
4. **Mix It preview UI:** staged progress, partial results, cancellation, manual edits, play/save; retain current Mix It fallback.
5. **Memory UX and learning:** explicit memory first; inferred memory proposals only after sufficient evidence and user confirmation.
6. **Future AI capabilities:** add a feature definition with its own prompt/schema/tool allowlist/memory namespace and budgets; do not expand the global tool permissions by default.
