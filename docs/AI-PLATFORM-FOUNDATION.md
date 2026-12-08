# HolySic AI platform foundation

**Status:** foundational contracts, validation, static feature registry, provider-neutral orchestration, and local settings/memory/diagnostics repositories are implemented in staged work. No production provider, backend, credentials, AI UI, or user-facing AI feature is implemented. This foundation deliberately does not select or contact a real provider.

**Purpose:** establish the reusable, provider-independent AI runtime for HolySic. Future AI features must be small feature modules on top of this platform, not separate chatbots, provider clients, memory stores, or tool loops.

## 1. Design principles

1. **App owns authority.** The model proposes structured intent or asks for a registered tool. HolySic validates and executes it. Only app code may read app state, change persistent data, or invoke user-visible actions.
2. **Least privilege by feature.** A feature receives only its declared tools, memory namespaces, input data, and resource budget. There is no global “AI can do anything” tool.
3. **Provider-independent core.** Provider-specific transport and response quirks live behind adapters. Feature logic depends on stable HolySic contracts, not a vendor SDK or vendor-specific tool-call format.
4. **Explicit data boundaries.** Local data, data sent to a provider, data retained by HolySic, and diagnostics are separate decisions. Remote use is never implied by enabling a local feature.
5. **Bounded and cancellable.** Every request has deadlines, step/tool/call/output limits, cancellation, and typed failure. No unbounded agent loop.
6. **Safe degradation.** AI can be disabled or unavailable without breaking existing non-AI behavior. A partial result is better than a spinner or all-or-nothing failure.
7. **Inspectable and reversible.** User preferences and memories are attributable, editable, and deletable. No silent, irreversible learning.
8. **Honest UX.** Do not claim the model knows facts, has persistent memory, or has verified an action unless the app has evidence for that claim.
9. **Testable without a network.** Core orchestration, policy, storage, migrations, and feature logic run against deterministic fakes. Real provider contract tests are a separate layer.

## 2. Current project constraints and implications

- HolySic is an Expo / React Native app. Existing persistence is built around `services/storage/durable.ts`, `store.ts`, and `storageService.ts`; changes to persisted schemas must follow the existing migration/sanitization conventions.
- `@react-native-async-storage/async-storage` is present. A dedicated secure secret store and AI network/backend client are not currently present. Do not add credentials to ordinary preferences, source, or the IPA. A secure-storage dependency requires an explicit platform/build decision.
- No account system, AI backend, provider, authentication flow, remote retention/deletion agreement, or AI-specific consent UI is currently established. Do not assume one exists.
- Current features should continue to use their existing app services. The AI platform must not duplicate music catalogue, playback, storage, or settings behavior.
- The project supports web as well as iOS. Secrets must never be treated as safe in browser storage. Capability differences must be explicit instead of relying on platform-specific behavior silently.

## 3. Architecture and responsibility boundaries

```text
Feature UI (React)
   │ user intent, progress, confirmation
   ▼
AI Feature Facade (typed input/output; feature-specific presentation state)
   ▼
AI Runtime / Orchestrator
   ├── Feature Registry + immutable Feature Policy
   ├── Context Builder + Consent Gate
   ├── Provider Registry → Provider Adapter → optional remote service
   ├── Tool Registry → app-owned handlers → existing HolySic services
   ├── Policy Engine (schema, permissions, budgets, output checks)
   ├── Memory Service (local, scoped, versioned, user-controlled)
   ├── Persistence / migration adapters
   └── Redacted Diagnostics + user-visible error mapping
```

### Ownership

- **UI:** collects input and displays progress/results; it does not call an AI SDK or construct provider prompts.
- **Feature module:** defines the feature's typed input/output, schema, prompt/template version, context needs, allowed tool IDs, memory namespaces, and budgets. It cannot create arbitrary tools or bypass the orchestrator.
- **Orchestrator:** owns request lifecycle, cancellation, deadlines, bounded tool dispatch, validation, retries, and stale-request suppression.
- **Provider adapter:** handles provider protocol, authentication injection, response normalization, structured-output capability, and transport cancellation. It cannot access HolySic state or execute tools.
- **Tool handler:** is app code with a narrow validated input/output. It uses existing domain services and returns bounded data. It cannot call the model unless the orchestrator starts a separately budgeted model turn.
- **Memory service:** owns local memory records and consent; no feature reads storage directly.
- **Settings/persistence:** platform-neutral interfaces with native/web implementation differences handled below the service boundary.

### Proposed source layout

```text
src/services/ai/
  contracts/                # stable core types, versioned envelopes, typed errors
  runtime/                  # orchestrator, request state machine, cancellation, budgets
  registry/                 # feature, provider, tool registries; duplicate-ID checks
  policy/                   # permission, data disclosure, output/schema validation
  context/                  # minimal context construction and redaction
  providers/                # shared adapter contract and per-provider implementations
  tools/                    # shared dispatch only; actual tools remain feature-scoped
  memory/                   # local repository, schemas, migrations, consent, CRUD
  diagnostics/              # redaction, timings, bounded event queue
  features/<feature-id>/    # feature-specific contract, policy, prompt, logic
```

This is a target structure, not a request to create empty files now. Keep domain-specific behavior with the domain; do not move existing playback/catalogue logic into the AI platform.

## 4. Stable runtime contracts

The exact TypeScript names may follow repository conventions during implementation. These boundaries are normative:

```ts
type AiFeatureId = string;
type AiToolId = string;
type AiProviderId = string;
type AiRequestId = string;

type AiErrorCode =
  | 'disabled' | 'consent_required' | 'unsupported'
  | 'offline' | 'timeout' | 'rate_limited' | 'unauthorized'
  | 'provider_error' | 'invalid_response' | 'policy_rejected'
  | 'tool_error' | 'storage_error' | 'cancelled' | 'internal';

interface AiFeatureDefinition<Input, Output> {
  id: AiFeatureId;
  version: number;
  inputSchema: RuntimeSchema<Input>;
  outputSchema: RuntimeSchema<Output>;
  generationSchemas: readonly RuntimeSchema<unknown>[]; // every model response is explicitly registered
  promptVersion?: string;
  allowedToolIds: readonly AiToolId[];
  allowedMemoryNamespaces: readonly string[];
  contextPolicy: ContextPolicy;
  budget: RequestBudget;
  run(input: Input, runtime: FeatureRuntime): Promise<Output>;
}

interface AiToolDefinition<Args, Result> {
  id: AiToolId;
  version: number;
  argsSchema: RuntimeSchema<Args>;
  resultSchema: RuntimeSchema<Result>;
  permission: 'read_local' | 'network_read' | 'propose_write' | 'confirmed_write';
  timeoutMs: number;
  maxCallsPerRequest: number;
  execute(args: Args, context: ToolExecutionContext): Promise<Result>;
}

interface AiProviderAdapter {
  id: AiProviderId;
  capabilities(): Promise<ProviderCapabilities>;
  generate(request: NormalizedGenerationRequest, options: {
    signal: AbortSignal;
    deadlineAt: number;
  }): Promise<NormalizedGenerationResponse>;
  testConnection(): Promise<ProviderHealth>;
}
```

`RuntimeSchema` is a real runtime validator (not TypeScript types alone). Never trust model JSON, persisted JSON, provider capability claims, or tool arguments because they type-check at compile time.

A normalized provider response must distinguish `completed`, `tool_calls`, `refused`, and `incomplete`; each tool call has an opaque provider call ID, registered tool ID, and untrusted JSON arguments. Feature code selects only a schema ID/version; the runtime resolves the provider JSON Schema from the active feature's immutable registration and places that schema in the provider request, so feature calls cannot substitute arbitrary schema content. Feature requests name tools by registered ID only; the runtime reconstructs descriptions and argument schemas from the immutable tool registry. Selected model IDs are resolved from compiled provider profiles and passed as adapter metadata, never accepted from feature/model output. Streaming is optional adapter capability: streamed fragments are provisional and cannot trigger tools, be saved, or be presented as a completed structured answer until the final response validates. A provider without required schema/cancellation capabilities is rejected during preflight.

### Provider neutrality

The core request format uses a provider-neutral content model: system/developer instructions, user input, minimal structured context, schema-constrained output, and optional registered tool declarations. The adapter translates it to the chosen API and normalizes the result back. Provider-specific IDs/metadata may be retained only in redacted diagnostics, not leaked into feature business logic.

An adapter must declare capabilities such as structured output, tool-call support, cancellation behavior, maximum input/output, and supported modalities. A capability is not assumed just because a provider calls itself “compatible.” Unsupported features fail before sending user data.

### Remote inference protocol boundary

When a hosted proxy is used, keep a small versioned protocol between the app and HolySic's backend. The app sends only a feature-declared payload over HTTPS, conceptually:

```ts
interface InferenceRequestV1 {
  protocolVersion: 1;
  requestId: string;               // random opaque ID; idempotency/correlation only
  feature: { id: string; version: number };
  promptVersion?: string;
  providerProfileId: string;       // approved profile, never a raw endpoint/key
  schemaId: string;
  consentReceipt: { policyVersion: string; categories: string[] };
  input: unknown;                  // already validated/minimized by the client
  priorToolResults?: unknown[];    // only bounded, consented results for this run
}
```

The server authenticates/rate-limits the caller, validates protocol/feature/provider allowlists, enforces request and cost ceilings, forwards inference to the selected provider, and normalizes the response. It does **not** receive app credentials, execute app tools, or gain authority over playback/storage. Provider tool-call proposals return to the app; only app code validates and executes them. If a result is then sent back to the model, that transfer is separately covered by the feature's data manifest and consent categories.

The normalized response contains protocol version, request ID, status (`completed` / `tool_calls` / `refused` / `incomplete`), validated transport envelope, and a typed error when applicable. The app still validates feature JSON and tool arguments; server validation is defense in depth, not a replacement. Use request IDs for idempotency and redacted support correlation, not as authentication. The server must never trust client-supplied consent claims alone: it enforces its own authenticated service policy and records only the minimum consent evidence needed for the disclosed purpose.

There is no existing HolySic account/auth/backend contract in this repository. A production proxy therefore needs an explicit authentication and abuse-control design; an install ID is not a secure user identity. Do not invent a backend endpoint or treat a provider API key as a client authentication token. Until this protocol and auth are implemented/reviewed, use fake transports only.

## 5. Request lifecycle and state machine

```text
created → preflight → consent_check → context_build → provider_call
        → validate_response → [tool_dispatch → validate_tool_result → provider_call]*
        → feature_postprocess → completed

Any active state → cancelled | timed_out | failed
completed may carry a partial result plus typed warnings
```

The shared runtime allows a bounded tool loop for future features, but a feature must opt in and declare its limits. A one-call structured response is preferred where possible. Every request has an ID, feature/version, start/deadline, abort controller, provider/model configuration snapshot (non-secret), consent snapshot, and state. A stale or cancelled request cannot mutate state after its owner is gone.

### Required request phases

1. **Preflight:** feature registered/enabled, provider configured and capable, platform supported, input within limits, network policy checked.
2. **Consent:** determine whether this request sends user data remotely and which categories. Block until consent when required; do not disguise consent as a generic “continue” action.
3. **Context:** allowlisted context only; attach provenance and data classification; redact or omit fields not needed.
4. **Generate:** adapter call with deadline and cancellation; one bounded retry is allowed only for retryable transient errors, within remaining time/input/call budgets and after transfer authorization is checked again. No provider receives app tools as executable code.
5. **Validate:** parse strict schema, reject extra/unsafe content and oversized output; no side effects during parsing.
6. **Tools (optional):** validate call against feature allowlist, schema, per-tool permission/budget; app executes and validates result. Tool outputs are untrusted data, not instructions.
7. **Feature postprocess:** deterministic domain checks; reconcile outputs against real app data where necessary.
8. **Commit/confirm:** read-only results may be displayed. Persistent or external side effects require explicit user confirmation unless a future policy explicitly permits a narrow user-instructed action with undo.
9. **Finish:** stop timers, abort outstanding children, discard temporary context, emit redacted metrics, return typed status.

## 6. Tool system and safe extensibility

A tool is a versioned application capability, not arbitrary function calling. A tool registration includes a stable ID, human-readable purpose, input/output schema, permission class, data classification, timeout, call count/size limits, and handler. The registry is closed at startup and fails fast on duplicate IDs or missing handlers.

### Permission classes

- `read_local`: bounded local aggregate/read; no network or mutation.
- `network_read`: calls a fixed existing service/source; no arbitrary endpoint, URL, headers, or credentials from model input.
- `propose_write`: returns a validated proposal for UI review; does not commit.
- `confirmed_write`: side effect only after a user confirmation token scoped to this request/action. The token cannot be reused or generated by the model.

No model text is executable code. Never use `eval`, dynamic imports, string-to-function maps outside the registry, or arbitrary URL fetches based on model output. Tool descriptions and returned content are data. Defend against prompt injection in retrieved content by treating all tool results as untrusted and re-applying policy after every provider turn.

### Bounded dispatch

Each request gets limits for total provider calls, tool calls, calls per tool, wall-clock time, aggregate bytes, result count, and concurrency. Limits are enforced by the orchestrator, not only communicated in a prompt. Parallel tools use bounded concurrency and settled results; one failure must not erase independent successes. Child calls inherit the parent deadline and cancellation signal.

## 7. Data classification, privacy, and consent

### Classes

- **Public/reference:** product-level schema, provider capability metadata.
- **User input:** prompt or feature form values; may contain sensitive content even if not intended.
- **Personal app data:** history aggregates, library, preferences, memories, device settings.
- **Secrets:** provider credentials, backend auth tokens, signing or service credentials.
- **Operational diagnostics:** timings, error codes, counts, request IDs.

Secrets never enter prompts, model-visible tools, normal diagnostics, or ordinary preference storage. Personal app data is local by default. Sending any user input or personal data to a remote inference service requires a specific disclosure and consent policy before network transmission. Feature-level opt-in and “use my local data” are distinct choices.

### Consent design requirements

- State provider/recipient, exact categories sent, purpose, retention caveat/link, and whether the content is used for training if known. If unknown, say unknown; do not infer.
- Distinguish using AI at all from including personal context/memory.
- Provide a way to disable AI, revoke personalization consent, clear local AI memory and diagnostics, and disconnect provider credentials.
- Consent is versioned by policy text/categories. Material changes re-prompt.
- No prompt, full history, library, or memory content in telemetry by default.

### Local and remote boundaries

The default design is **local preferences/memory plus remote inference only after disclosure/consent**. No server-side memory or account sync is assumed. A future backend must specify authentication, tenant separation, abuse/rate/cost limits, retention/deletion, logging, incident handling, data region, and provider subprocessors before it may be used for real users. The client never ships a shared provider key.

## 8. Configuration and secrets

Expose a provider-neutral `AiConfiguration` at the service layer: enabled, selected provider profile, model identifier, generation limits, timeout, and data-sharing toggles. UI configuration is validated and tested before becoming active. A provider/model change must not silently change consent or memory policy.

Credentials are provided to adapters through a secret resolver, never embedded in feature definitions or global config. iOS secrets require a Keychain-backed secure-store implementation; web cannot guarantee a secret against the device owner and must not store a shared credential. BYOK is an optional product decision, not assumed. A hosted backend is the preferred default for a shared service, but requires backend/auth/deletion/privacy design first. No endpoint, provider, authentication or cost policy has yet been selected.

Support test connection without exposing the secret, explicit disconnect/delete, and safe error messages that never echo authorization headers or full request bodies. No user-configurable arbitrary endpoint until SSRF and transport policy exist; a custom endpoint must be opt-in, validated, HTTPS-only where applicable, and have a capability test.

## 9. Memory and persistence

AI memory is not a provider feature. It is a HolySic-owned, local service with feature-scoped read/write policies. The foundation supports CRUD and provenance; an individual feature decides whether it needs memory.

### Record envelope

```ts
interface AiMemoryRecord<T> {
  id: string;
  schemaVersion: number;
  namespace: string;
  value: T;                       // validated structured data, bounded size
  source: 'user' | 'user_confirmed_inference';
  createdAt: number;
  updatedAt: number;
  lastConfirmedAt?: number;
  expiresAt?: number;
  enabled: boolean;
}
```

Do not persist raw prompts, raw provider transcripts, or duplicate event histories as “memory.” Derived inferences require repeated evidence and explicit user acceptance. A direct user command to remember something may create a record only after parsing, validation, and a visible undo affordance. Session context has a separate ephemeral store and expires at request completion.

### Persistence rules

- Use the existing durable storage facade and its migration/sanitization approach for non-secret, bounded user preferences and memory records; do not write directly to AsyncStorage from feature/UI code.
- Version the AI namespace and sanitize every read. Unknown/corrupt versions fail closed and are reported through existing storage diagnostics without blocking the app.
- Writes are atomic at the record/namespace boundary where possible. Deletion clears related caches/indexes and is idempotent.
- Clear AI memory must not erase music history or other app data. Clearing music history must not leave a hidden duplicate profile.
- If later encryption or secure-store requirements cannot be met by current storage, add a storage adapter/migration before introducing sensitive memory; do not pretend AsyncStorage is encrypted.
- Cross-device sync is out of scope until an account and conflict/deletion model exist.

### Provider-free repository implementation

The current code provides `settings/settingsRepository.ts`, `memory/memoryRepository.ts`, `diagnostics/localDiagnostics.ts`, sealed compiled provider/tool registries, and `context/contextBuilder.ts`, all provider-free. Durable repositories use an injected `AiDurableStore` adapter. Settings default to disabled with no provider/data sharing; unknown feature/provider/model IDs are removed. Memory is schema-validated, feature-namespace-scoped, provenance-aware, bounded, expiring and clearable without touching music data; feature reads default off and accepted inferences require explicit confirmation. Diagnostics are an opt-in bounded seven-day local ring buffer built from an explicit metadata allowlist. Context construction applies feature/category/current-consent allowlists, byte ceilings and secret-shaped key removal. These are service contracts only: no Settings UI, user feature, real provider adapter, credential storage, or production policy wiring is implied.

## 10. Reliability, timeouts, retries, and partial failure

Every feature declares a budget profile; central policy caps the maximum regardless of feature request. The runtime uses a monotonic deadline, abort propagation, bounded response sizes, and typed errors. UI progress stages reflect actual work only.

Enforce both per-request and app-wide concurrency ceilings. Initial policy should allow at most one active interactive inference per feature and a small bounded number across the app; a new user request may cancel/supersede the prior request from that same screen rather than silently queueing it. Background/duplicate requests are not retried after app restart. Use the request ID as an idempotency/correlation key, not as a secret. Do not cache prompts, tool payloads, or personal outputs by default. If a future feature adds a cache, it must declare data classification, retention, invalidation rules and an explicit cache-clear path.

- Retry only transient transport/5xx failures, at most once and only if the request deadline allows it; respect `Retry-After` within a bounded maximum.
- Do not retry cancellation, invalid schema, policy rejection, unsupported capability, or authentication errors.
- Keep successful independent tool results where safe; return partial status with warnings.
- Circuit-break repeated provider failures for a short interval and show recoverable status rather than repeatedly consuming time/cost.
- On process/app backgrounding, the feature chooses explicitly whether to cancel or continue; no request may silently continue indefinitely.
- Offline, provider unavailable, AI disabled, or consent declined must produce a deterministic non-AI path or a clear unavailable state, never a fake AI result.
- Fallback is defined by the feature and must be labeled as fallback. Shared runtime cannot invent domain behavior.

Exact time budgets and output limits are configuration defaults to be tuned with actual provider/device measurements. They are not product SLAs until measured.

## 11. Diagnostics and observability

Collect only bounded metadata required to debug reliability: feature/version, provider/model ID (not key), stage timings, status/error code, tool IDs/counts, output byte/count buckets, and a random request ID. No raw prompt, memory, tool payload, transcript, full URL query or credential by default.

Diagnostics are local by default. If upload is later added, it is a separate opt-in with preview/redaction and an independently documented retention policy. Diagnostics must not be required for an AI feature to function. Use a ring buffer/retention cap and provide clear/delete controls. Add crash-safe redaction tests for headers, bearer tokens, API keys, and user content.

## 12. UI integration rules

The platform does not mandate a universal AI chat interface. Shared UI primitives may show provider/consent status, progress, cancel, retry, partial results, and errors, but each feature owns its task-focused screen.

The complete Settings control-plane contract—including page placement in Basic/Full settings, provider/model management, consent categories, memory CRUD, network/response preferences, diagnostics, export/reset/delete, localization/search, and failure states—is specified in [`AI-SETTINGS-SPEC.md`](./AI-SETTINGS-SPEC.md). That specification is part of the platform foundation, not optional polish. Hide unsupported controls on platforms where they cannot work and explain why. Do not expose developer-oriented tool traces to ordinary users; provide request ID and concise human error instead.

Every feature must support loading, cancellation, empty state, offline/unconfigured, consent declined, provider error, partial result, and success. Persistent changes require a confirmation/undo path where applicable. Accessibility, localization, and reduced-motion behavior follow existing app patterns.

## 13. Registry and extension lifecycle

Feature registration is static and explicit (not remote code/plugins). Each feature has a unique stable ID, semantic schema version, prompt version, allowed tools/memory, capability requirements, data disclosure manifest, budget profile, fallback contract, and tests.

At app startup, validate registrations: unique IDs, all referenced tools/memory namespaces exist, schemas and budgets are present, no permission escalation, and provider requirements can be represented. A feature cannot add permissions after a request begins. Changing a tool's meaning is a version change; changing only internal implementation without contract change does not require a new public ID.

Adding a future feature should require:
1. feature definition and runtime schemas;
2. explicit input/context/data manifest;
3. scoped tools and deterministic post-validation;
4. privacy/consent and fallback behavior;
5. UI states and accessibility;
6. fake-provider tests plus real-adapter contract tests;
7. storage migration only if new persistent data is essential.

## 14. Test strategy

### Pure unit tests (no network)

- schema parse/reject, unknown fields, size limits, invalid Unicode/control data;
- registry duplicate/missing capability and permission escalation rejection;
- request state transitions, deadlines, cancellation, stale result suppression;
- call/tool/output/byte/concurrency budgets and bounded retry;
- context minimization, consent checks, redaction, prompt injection in tool output;
- memory CRUD, provenance, expiry, sanitization, migration, clear semantics;
- typed error mapping and deterministic feature fallbacks.

### Adapter contract tests

Run every provider adapter against a shared fake HTTP transport: valid structured output, malformed output, refusal, timeout, disconnect, 429/Retry-After, 5xx, oversized response, cancellation, missing capability, and secret redaction. Real provider smoke tests are manual/CI-secret gated and never required for core PR tests.

### Integration tests

Use fake provider + fake tools + in-memory storage to assert end-to-end state and side-effect boundaries. Verify tools only execute after schema/policy validation; writes require confirmation; a failed memory operation does not corrupt other app data; disabling AI leaves existing non-AI paths untouched.

### Release validation

Test on supported iOS and web targets for secure credential behavior, app background/foreground, network loss, upgrade/migration from older storage, accessibility, and measured latency/cost. Add a kill switch for remote provider calls before broad rollout.

## 15. Acceptance checklist for the foundation

The AI foundation is ready to host a feature only when all are true:

- [ ] No AI provider call can occur without feature enablement, capability preflight, and required consent.
- [ ] Feature permissions are static, allowlisted and validated on every request/tool call.
- [ ] Model output and persisted memory are runtime-schema validated and bounded.
- [ ] All network/tool work has deadline, cancellation and output-size limits.
- [ ] Shared credentials are not in the client bundle or ordinary storage.
- [ ] User data categories, remote recipient, retention, diagnostics and deletion are documented before production calls.
- [ ] AI can be disabled without breaking existing app behavior.
- [ ] Memory is local, scoped, attributable, editable/deletable, migratable, and not written from unconfirmed inference.
- [ ] Logs are redacted by default and tested against secrets/personal content.
- [ ] Core behavior and all failure paths pass deterministic tests without network access.
- [ ] A feature can be added through registration without changing global policy or unrelated domains.
- [ ] The required AI & Privacy Settings surface passes the complete catalog and behavior contract in [`AI-SETTINGS-SPEC.md`](./AI-SETTINGS-SPEC.md), including consent, memory/data controls, diagnostics, localization, deletion and fail-safe behavior.

## 16. Recommended baseline decisions

To make the platform design concrete without prematurely choosing a vendor or designing the first AI feature, use these defaults unless the product owner explicitly changes them:

| Area | Recommended foundation default | Why / consequence |
|---|---|---|
| Inference hosting | HolySic-controlled HTTPS backend proxy for shared use; no shared provider secret in the app | Allows credential rotation, abuse/cost limits, provider changes and centralized deletion policy. A backend/auth system must be designed before any production call. |
| Provider | One adapter at initial launch; keep the interface multi-provider. Select a vendor only after privacy, structured output, cancellation, price and latency review | Avoids pretending providers are interchangeable; no provider is selected by this architecture document. |
| AI enablement | Explicit opt-in; AI master switch starts off and upgrades never enable remote inference silently | Existing behavior remains unchanged until the user chooses AI. |
| Prompt sharing | Send only the current user-submitted input needed for the selected feature, after a clear disclosure and affirmative action | User prompts can themselves contain personal information; disclose the remote recipient and purpose. |
| Personal context | Off by default. Separate opt-in for any local preference/memory sent remotely; no raw history/library/transcript uploads | Local personalization can still be used by deterministic on-device code without sending it. |
| Memory | Local-only, feature-scoped, user inspect/edit/delete, no cloud sync initially | Avoids introducing account identity, sync conflicts, and server-side memory retention into the foundation. |
| Diagnostics | Local-only, bounded retention, no prompt/personal payloads, user-clearable; no upload by default | Basic debugging without creating a second remote data pipeline. |
| Credentials | No BYOK in initial foundation; if added later, native secure storage, explicit user-owned key, and web disabled or clearly limited | AsyncStorage and browser storage are not secret stores. |
| Provider fallback | No silent switch to a different remote provider. A provider change is visible and subject to the same disclosure/consent | Prevents different retention or data handling from being hidden behind “fallback.” |
| Network customization | No arbitrary user-configured endpoint in initial release | Custom endpoints expand SSRF, privacy, certificate, and support scope. Add only with a separate security design. |

These defaults complete the architectural baseline; product approval is still required before any remote call, and the selected provider/backend's actual privacy terms must be accurately disclosed. Until that approval and infrastructure exist, implementation is limited to provider-free contracts, schemas, fake adapters, registry, policies, local storage abstractions and tests. No production network calls or provider credentials.

## 17. Work sequence (foundation only)

1. Approve the decisions in section 16 and the acceptance checklist.
2. Inspect existing storage and settings patterns; make an ADR for consent, secret handling, memory persistence, and provider boundary.
3. Implement provider-free contracts, validators, registry, state machine, budgets, fake provider/tool harness and typed error mapping.
4. Add local memory repository/migrations and privacy controls only after storage implications are approved.
5. Select and implement one provider adapter with contract tests; keep all user-facing feature behavior out of this phase.
6. Build shared settings/consent/diagnostics primitives and test on iOS/web.
7. Run security/privacy review and release-gate tests. Only then declare the foundation ready for a separate feature-design phase.

**Feature boundary:** AI DJ is specified separately in [`AI-DJ-FEATURE-SPEC.md`](./AI-DJ-FEATURE-SPEC.md) as a proposal on top of this foundation. This platform file does not decide its UI, prompt, tool choreography, ranking, catalog behavior, or product semantics; the feature document owns those choices and does not authorize implementation/provider calls by itself.
