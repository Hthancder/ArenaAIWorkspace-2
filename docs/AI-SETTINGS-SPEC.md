# HolySic AI settings — product and behavior specification

**Status:** the shared settings contract remains the product baseline. The current app also implements an opt-in custom OpenAI-compatible provider profile for AI DJ, including Chat Completions/Responses formats, model discovery/manual ID, secure API-key and custom-header-value storage, and consent controls. This spec complements [`AI-PLATFORM-FOUNDATION.md`](./AI-PLATFORM-FOUNDATION.md); AI DJ behavior is detailed in [`AI-DJ-FEATURE-SPEC.md`](./AI-DJ-FEATURE-SPEC.md).

## 1. Purpose

AI must be easy to turn off, understandable before it sends data, and configurable without exposing dangerous internals. The Settings area is the user's control plane for AI: availability, provider connection, privacy, personalization/memory, diagnostics, and deletion. Feature-specific settings belong to their feature page and are discovered from the feature registry; they must not be hard-coded into a generic chatbot screen.

The settings contract is platform-neutral. iOS and web may show different connection capabilities, but neither may claim a setting is supported when it is not.

## 2. Entry point and information architecture

Add one top-level **AI & Privacy / AI & Quyền riêng tư** page to Settings. It must be visible in both Basic and Full settings modes, because the master AI switch and privacy controls are not advanced-only. It participates in the existing Settings search and bilingual labels, like other Settings pages.

The current settings navigation is a list of page IDs with a single page view. Keep the first implementation simple: one AI page with clear grouped sections and sub-panels/sheets for record editing and confirmations. Do not add a new global tab or a generic AI chat. If settings later grow enough to need subpages, add explicit page IDs following the existing `SettingsPageId` routing pattern; avoid a hidden stack of nested settings.

Suggested page order:

1. AI availability (master switch + status)
2. Features (registry-driven list)
3. Provider & model
4. What data AI can use/send
5. Memory & personalization
6. Network, limits & response preferences
7. Diagnostics
8. Your AI data / reset

Show a short status summary under the Settings row: `Off`, `Needs setup`, `Connected`, `Consent needed`, or `Unavailable`. Never show a green “connected” state based only on a saved provider name; it means the last explicit connection test succeeded and its timestamp is visible. Invalidate that status after a provider/model/credential change and mark it stale after a bounded freshness window (initial recommendation: 24 hours); a stale check never blocks retry but must not be presented as current health.

## 3. Settings behavior contract

- AI is **off by default**. Upgrades never enable it without user action.
- Turning the master switch off cancels active AI requests, prevents new provider calls and feature tool runs, and preserves local memories unless the user separately chooses to delete them. Non-AI app behavior remains unaffected.
- Turning on AI opens the setup state, not a network call. The user selects/configures an available provider profile, reads the data disclosure, and grants consent before a first remote request.
- Revoking remote-processing consent immediately blocks new remote requests. Active requests are cancelled where possible; any late result is discarded. It does not silently fall back to another provider.
- Privacy preferences (such as “use local listening patterns”) do not imply permission to send those patterns remotely. Local use and remote transfer are separate controls.
- A setting is saved only after validation. Invalid provider/model/limits stay unapplied and show a localized explanation.
- Each feature must declare which settings it supports and its safe fallback. Unsupported settings are hidden or disabled with a reason, not ignored.
- User preferences cannot weaken core safety requirements: schema validation, allowlisted tools, hard tool budgets, consent, secret redaction and confirmation for external side effects are not user-disableable.

## 4. Detailed settings catalog

### A. AI availability and features

| Setting | Control / default | Behavior |
|---|---|---|
| Use AI features | Master switch; Off | Gates all AI calls and AI-only tools. Local non-AI services remain usable. Turning off cancels live runs; it does not automatically delete memory or provider connection details. |
| Per-feature enablement | Registry-driven switches; every feature Off until explicitly enabled | A feature appears only if registered and its requirements are available. Feature switch cannot override master-off, consent, or missing provider capability. Newly added features are off by default. |
| Feature status | Read-only status and reason | Examples: disabled, setup required, unsupported on this platform, provider unavailable, ready. Never imply feature-level readiness if required consent is absent. |
| Pause all AI activity | Immediate action | Cancels all active requests; does not erase settings or saved memory. Useful if a user is mid-session. |

Feature controls are generated from a safe metadata manifest (`id`, localized name/description, capability requirements, settings schema, data manifest). Do not execute downloaded/remote feature definitions.

### B. Provider & model

| Setting | Control / default | Behavior |
|---|---|---|
| Provider | Picker populated only from approved compiled/provider-registry profiles; none selected | Never accept a model/provider identifier supplied by feature output. Changing provider shows a data/retention notice and rechecks consent because the recipient changes. |
| Model | Picker limited to models verified by the selected adapter; recommended model marked | The adapter reports actual capabilities/limits. An unknown model cannot be saved as ready until capability test passes. Do not display model options as supported just because an endpoint accepts a string. |
| Connection status | Read-only with last tested time | `Not configured`, `Testing`, `Connected`, `Failed`, `Expired`, or `Unavailable`. Connection tests are user-triggered, redact secret and do not send listening history or feature prompts. |
| Test connection | Explicit button | Tests authentication and minimum required capabilities, not feature correctness. Show concise result and optional request ID; never display raw headers/body. |
| Disconnect provider | Confirmed action | Clears the selected provider profile and any local authorization/session reference, marks the provider unavailable, and blocks requests. In the recommended proxy-first baseline there is no provider API key on-device. If backend account authorization is added later, explain whether disconnecting only removes this device's session or also revokes server authorization. |
| Advanced provider profile | Collapsed section | Show adapter-supported options only. The AI DJ custom profile is an explicit feature exception with a validated base URL, documented API format and secure custom-header values; do not turn this into a generic arbitrary-endpoint registry. Never expose provider keys in plaintext after entry. |

The architecture default is one provider adapter initially, not one-provider assumptions throughout the code. Provider switch has no automatic silent cross-provider fallback. If the provider is not configured, show setup or the feature's explicitly labeled non-AI fallback.

**Current AI DJ custom profile:** the user enters an API base URL, selects `Chat Completions` or `Responses`, and may add up to 10 custom HTTP headers. Header names are ordinary bounded configuration; header values and the API key are credentials and must be stored in native SecureStore (web keeps them memory-only). Custom headers are allowlisted by name for both explicit `/models` discovery and generation requests; reserved transport headers are rejected. The API base URL is combined with `/chat/completions` or `/responses` according to the selected format. A manually entered model ID remains usable when `/models` discovery is unsupported. Never fall back to AsyncStorage if secure credential storage fails.

### C. Data use, privacy, and consent

Present a plain-language **What leaves this device?** card above toggles. It must be generated from the active provider and feature data manifest so it reflects real payload categories and every network recipient—not only the AI inference provider, but also any enabled catalogue/search service invoked by an app-owned tool. Explain which fields go to each destination and keep those consent/data flows distinct.

| Setting | Control / default | Behavior |
|---|---|---|
| Allow remote AI processing | Consent with recipient, purpose and retention disclosure; not granted until accepted | A required gate before first prompt is sent. Version the disclosure; materially changed recipient/data/retention requires renewed consent. |
| Send current request text | Consent category; Off until user opts in/consents | No feature may transmit typed input without declaring it and passing the gate. If a prompt may contain personal data, say so. |
| Use local app data for personalization | Off by default; local-only permission | Allows a feature to read declared local aggregates. It does not authorize uploading them. Each feature can request a more specific opt-in when needed. |
| Send selected memory to provider | Off by default, separate opt-in | If enabled, display exactly which memory fields are eligible and let the user disable individual records/categories. Raw history/library are never implicitly included. |
| Use history/library | Per data category, Off by default | A feature must state why it needs a category and how it is minimized. Disabling it removes that context from subsequent requests and invalidates dependent cached context. |
| Diagnostics upload | Off; local diagnostics can still be available | No network upload by default. If a future service adds it, obtain separate opt-in and offer a redacted preview. |
| Consent details | Read-only disclosure sheet | Shows provider/recipient, data categories, purpose, known retention/training terms, and policy version/date. Unknown terms must be labeled unknown. |
| Revoke consent | Immediate action | Stops future requests, cancels in-flight work and clears consent. Keeps/deletes memory according to separate choice, explained at the point of action. |

Consent is stored as a record of policy version and categories accepted, not as a single boolean that accidentally covers new providers/features. A feature may request less data than the global maximum, never more without renewed consent.

### D. Memory & personalization

Memory settings are available even when AI is disabled so the user can inspect/delete stored data.

| Setting/action | Default | Behavior |
|---|---|---|
| Use saved AI memory | On only after user has opted into a feature that uses memory; no records means no effect | Governs app-side memory reads. Independent from provider sharing. |
| Share memory with provider | Off | When off, memory may be used for deterministic local behavior only if that feature is permitted; never serialize memory into a remote context. |
| Memory entries | List by feature/category with source, created/updated date, enabled state and expiry where relevant | Each record can be opened, edited, disabled, or forgotten. Show whether it was explicitly entered by the user or accepted as an inference. |
| Add/edit memory | Structured editor or validated user-language interpretation with preview | Show the normalized value before save. Preserve provenance as user-confirmed; never store raw model reasoning. |
| Inferred preferences | Off; require repeated evidence and explicit user approval | No individual play/skip automatically becomes a durable dislike/preference. If a feature proposes an inference, it appears as a pending review item, not active memory. |
| Memory expiry | Feature-defined safe expiry, shown per item; explicit preferences do not silently expire unless stated | Expired records stop being used; user can renew or delete. Never extend expiry silently from model output. |
| Clear all AI memory | Destructive confirmation with record count; separate from history deletion | Deletes AI memory and memory indexes/caches only, not listening history, liked songs, playlists, or provider credentials. Idempotent. |
| Export AI memory | User-initiated local export | Export only the user's AI memory in a readable format. No secrets or provider transcripts. Clearly label the file as sensitive. |

Memory is stored locally in the app's versioned AI namespace. If persistence is not available/valid, memory-backed features run without memory or show a recoverable error; no fallback that silently writes elsewhere.

### E. Network, limits, and response preferences

| Setting | Control / default | Behavior |
|---|---|---|
| Network use | `Wi-Fi and cellular` / `Wi-Fi only`; recommended initial default: Wi-Fi and cellular only after AI is enabled and consented | Respect platform reachability. “Wi-Fi only” queues no hidden request: show that the feature is waiting/offline and let the user retry. This control never bypasses consent. |
| Data saver | Off; if enabled, feature-specific reduction | Allows the feature to request smaller context/output and fewer optional tool calls. It cannot weaken safety or skip validation. |
| Response language | Follow app language by default; optionally “match my request” | Applies to user-facing text only. Structured IDs/enum values remain canonical. |
| Response detail | `Concise` default; `Balanced`; `Detailed` | Normalized presentation preference. A feature may map it to its output schema; does not change tool permissions. |
| Creativity | Feature-specific, only if the feature can define meaningful levels; default Balanced | Do not expose raw temperature/top-p values globally; providers do not share identical semantics. Hide when unsupported and explain scope. |
| Latency/quality preference | `Faster` / `Balanced` default / `More thorough`, optional per-feature | Maps to predefined, bounded profiles. Each profile stays below hard global request/tool/cost ceilings. No infinite/agent mode. |
| Usage information | Read-only when backend exposes reliable counters | Show current period/limits only when server data is authoritative. Do not invent token or cost estimates. If unavailable, say unavailable. |

Per-user spend caps, account quotas, and server-side rate limits must be enforced by backend policy, not by a client setting. If account/usage data does not exist, do not display these controls as if they work.

### F. Diagnostics

| Setting/action | Default | Behavior |
|---|---|---|
| Local diagnostics | Minimal operational metadata enabled only as needed for support; bounded retention | Store feature/provider ID, request ID, status, stage timings and count buckets; no prompt, memory, transcript, library records, credentials or full request URLs. |
| Verbose diagnostics | Off; temporary opt-in | May add redacted stage/tool errors. Explain scope and auto-expiry; never stores prompts or secrets. |
| Retention | Fixed bounded local window (recommended 7 days) | Old entries expire automatically. Do not present a retention selector until actual storage policy supports it. |
| View diagnostics | Read-only list grouped by request/time | Show concise codes and timings. Sensitive fields stay redacted. |
| Export diagnostic report | Explicit action with preview/redaction confirmation | Export only selected redacted operational metadata and request IDs. User decides where to share. Not uploaded automatically. |
| Clear diagnostics | Immediate or confirm if verbose data exists | Deletes AI diagnostic ring buffer only; does not alter app music history or preferences. |

If app diagnostics are entirely disabled, the runtime still returns errors to the current screen; it simply does not persist them.

### G. Data management and reset

Offer a distinct section with clearly scoped actions:

- **Export AI data:** memory plus AI-specific settings in a human-readable local file; never include credentials, prompts/transcripts, or raw listening history.
- **Clear AI memory:** see section D; leaves feature settings, provider and app music data alone.
- **Clear AI diagnostics:** see section F.
- **Forget provider credentials / disconnect:** removes credential references and makes provider unavailable; preserves memory only if user chooses.
- **Reset AI settings:** returns AI toggles, consent, provider selection, memory-use/sharing options and response preferences to safe defaults; must explain separately whether memories, diagnostics, and credentials will be deleted. Recommended behavior: ask three independent checkboxes, none preselected, instead of one ambiguous “reset everything.”
- **Delete all AI data:** final destructive action lists exactly what will be removed and what remains (e.g. app listening history, music library). Require explicit confirmation; operation must be idempotent and report partial failures.

Do not offer “delete data from provider” unless the backend/provider actually supports it and the app can verify completion. If provider retention cannot be controlled, disclose that limitation rather than claiming complete erasure.

## 5. Configuration model and persistence boundaries

Settings should be stored as a versioned, sanitized AI configuration separate from the broad `HolySicPreferences` object when the module is implemented. This isolates AI schema migrations and prevents unrelated settings writes from overwriting provider configuration.

Illustrative structure (not a finalized code API):

```ts
interface AiSettingsV1 {
  masterEnabled: boolean;                       // default false
  enabledFeatureIds: string[];                  // default []
  providerProfileId?: string;                   // selected registry profile, not secret
  modelId?: string;                             // validated by adapter
  localPersonalization: 'off' | 'allowed';      // default off
  remoteDataCategories: string[];               // default []
  memory: {
    useLocally: boolean;                         // default false
    shareWithProvider: boolean;                  // default false
    inferredPreferences: 'off' | 'review';       // default off
  };
  network: 'wifi_only' | 'any';                 // feature network still needs consent
  response: {
    language: 'app' | 'request' | string;
    detail: 'concise' | 'balanced' | 'detailed';
    profile: 'faster' | 'balanced' | 'thorough';
  };
  diagnostics: { local: boolean; verboseUntil?: number };
  consents: ConsentRecord[];                     // versioned by recipient + category
}
```

Do not place secrets, memory records, diagnostics payloads, or provider transcripts in this configuration. Use separate repositories and migration/sanitization. Persist only settings supported by installed adapters; unknown IDs are sanitized to unconfigured/off without crashing. Migrations never opt a user into remote data transfer.

## 6. Settings search and localization

The new page and its individual controls must be searchable by both the setting name and plain-language intent, in Vietnamese and English. Search terms should include equivalents of: AI, trí tuệ nhân tạo, privacy, quyền riêng tư, provider/model, nhà cung cấp/mô hình, memory, ghi nhớ, data sharing, dữ liệu gửi đi, consent, đồng ý, diagnostics, nhật ký, clear/delete, xoá, and disconnect.
It must also be searchable by the words the controls display *after* they were simplified: "context
window", "cửa sổ ngữ cảnh", "trí nhớ", "nhớ lâu", "temperature", "cách diễn đạt", "timeout", "thời
hạn chờ". Renaming a card without teaching search its new name makes a setting unfindable, which is
the exact failure the search keywords were added to prevent.

All user-facing labels, explanations, empty states, confirmation text, dates, sizes and errors must use the existing localization patterns. Do not show provider-specific raw error text. Accessibility labels should state current values and whether remote sharing is on. Confirmation dialogs must name the exact data affected.

## 7. UI states and interaction details

- **AI off:** describe what enabling means; no provider request. One clear switch.
- **AI enabled, not configured:** show setup steps and why no feature can run yet.
- **Provider configured, no consent:** show data categories/recipient and require deliberate consent; back/cancel leaves consent unchanged.
- **Ready:** show provider/model, enabled features and last verified status; allow test/disconnect.
- **Offline / restricted network:** preserve preferences, show current limitation and retry route; no background queue unless the user explicitly starts it.
- **Provider changed:** invalidate connection test and recipient-specific consent; prompt for new disclosure before next remote request.
- **Delete/reset:** preview item counts/categories, distinguish local deletion from remote retention, report partial failure without claiming success.
- **Memory empty:** explain that no persistent AI memory exists and normal app history is not itself “AI memory.”
- **Platform unsupported:** explain which capability is unavailable (e.g. safe credential storage) and avoid presenting an actionable switch that cannot work.

Never block leaving Settings while a consent dialog is open; cancellation is safe and leaves remote access denied.

## 8. Security, validation, and failure cases

- All persisted settings are runtime-validated and clamped to supported enums/ranges on read and write.
- Provider/model IDs are allowlisted against compiled registry profiles; secrets are entered into a secure adapter path and are never re-read into display text.
- Setting change applies atomically. If persistence fails, revert the visible switch and show a recoverable error; do not display a value as active if the saved value failed.
- Corrupt settings default to AI off, remote sharing off, memory sharing off, diagnostics upload off, and no selected provider. Existing music settings/data are untouched.
- Consent checks occur immediately before outbound serialization/request, not only when the settings screen opens. This prevents stale UI consent from authorizing a changed provider/data payload.
- Reset/delete operations use scoped repositories and are idempotent. Partial deletion errors name the remaining categories and offer retry.
- A model cannot alter Settings. Any requested setting change must be shown as a proposed action and require user confirmation; provider/configuration secrets are never exposed to tools.

## 9. Implementation acceptance criteria for Settings

- [ ] AI & Privacy is discoverable in Basic and Full Settings and searchable in Vietnamese and English.
- [ ] Master switch is off on clean install and remains off through upgrades unless the user opts in.
- [ ] Each feature has its own opt-in and truthful readiness status.
- [ ] Provider/model choices come from verified adapters; test/disconnect never expose secrets.
- [ ] Current prompt, local personalization, remote memory, and diagnostics consent are distinct.
- [ ] Remote recipient/data disclosure is versioned and checked before each outbound request.
- [ ] Memory can be viewed, edited, disabled, expired, exported and cleared without deleting music history.
- [ ] Diagnostics are bounded, redacted, local by default, viewable, exportable with confirmation, and clearable.
- [ ] Reset/delete accurately distinguishes settings, memory, diagnostics, credentials and provider-side retention.
- [ ] Unsupported web/iOS provider capabilities are explained and cannot appear falsely enabled.
- [ ] Failed storage updates revert UI state; corrupt values fail safe and do not impact other app data.
- [ ] Accessibility, localization, search, destructive confirmations and all empty/offline/unconfigured states are tested.

## 10. Relationship to the platform foundation

This settings spec implements the platform's control plane; it does not grant a feature additional authority. The feature registry declares which controls it needs and its data manifest. The settings UI exposes only supported, user-meaningful choices. Runtime policy remains the enforcement layer even when Settings says a toggle is on.

Before any AI feature-specific design begins, the platform plan should include this Settings surface, versioned consent model, safe defaults, data deletion semantics, and tests. The first feature can then declare its own minimal data/tool needs rather than inventing separate provider/privacy settings.
