# AI DJ — feature design

**Status:** implementation is connected end-to-end behind explicit opt-in and consent. The app uses its existing catalogues, a bounded local curation pipeline, and a configurable OpenAI-compatible endpoint; the model returns only a validated search intent, never tracks or queue actions. The Home composer supports intent review/editing, catalogue preview, replacement/removal, Try another, and explicit Play/Add/Save actions. Mix It one-tap remains independent. No provider is contacted until the user configures one, enables AI/AI DJ, grants prompt consent, and submits a request. Native API keys and custom-header values use SecureStore; web credentials are memory-only. The custom provider supports both Chat Completions and Responses structured-output formats. Automated typecheck/service tests pass; a live-provider/device QA pass is still needed before release.

## 1. Product definition

**AI DJ turns a plain-language request into a reviewable queue of real tracks found by HolySic's existing catalogues.** The AI interprets the request into a small structured search plan. HolySic searches the enabled sources, applies deterministic rules, ranks candidates locally, and lets the user choose what happens to the queue.

“DJ” in the first release means **curating and ordering songs**, not live mixing audio. It does not promise BPM matching, key matching, beat transitions, spoken DJ links, lyric understanding, or an accurate emotional arc. Current track metadata has optional genre/year/explicit fields, but no normalized BPM, mood, energy or lyric-sentiment data.

### Non-goals for v1

- Do not replace or silently alter the existing one-tap Mix It behavior.
- Do not let the model return song names as final queue entries or fabricate IDs.
- Do not autoplay or overwrite the current queue without a user action.
- Do not upload raw play history, liked library, full playlist collection or track candidate results to the model by default.
- Do not create a permanent prompt transcript or infer durable preferences from skips/removals.
- Do not claim a catalogue result is playable/full-length until the player resolves it; the resolver can fail or a remote stream can expire.
- Do not search local files, radio, video, Deezer, Audius, SoundCloud or Bandcamp in v1 unless separately added as an explicitly supported source capability. Existing `searchTracks('all')` does not include all of those source-specific modes.

## 2. Existing app behavior and real data

### Reuse

- Home already has a **Mix It · DJ tự động** card and a Mixes shelf. The one-tap action calls `startInstantMix`; it currently searches iTunes using a seed/default query, falls back to VN trending, filters the blacklist, shuffles, then starts the first result with that list as the new queue. Preserve this behavior as the non-AI path.
- `searchTracks(query, 'all')` currently queries iTunes and configured JioSaavn, Monochrome, InnerTube and Zing sources; Zing is intended for iOS only. Optional modules are governed by `enabledModules`; iTunes is included for `all`. The service deduplicates by normalized title/artist and filters the blacklist.
- `Track` has stable ID, title, artist, artwork, duration, source and optional explicit/genre/release-year data. It does **not** carry a verified playback URL in all cases, a reliable language/mood, or BPM. `source` is the catalogue record's source, not necessarily the source the resolver will ultimately play.
- Listening history is on-device (`ListeningEvent`: track, timestamp, listened seconds). `tasteOf` only yields its aggregate after at least 20 plays and 3 distinct artists, using the last 7 days when sufficient, otherwise 30 days. `likedTracks` and the blacklist are also available locally.
- `resolvePlayableStream` is the playback resolver; it tries enabled source modules. It may return a preview depending on settings. The normal player resolves again when a track actually starts. A successful check at mix-generation time could never guarantee a remote stream stays valid later.
- `playTrack(track, newQueue)` starts playback and replaces the queue with `newQueue`; `queueTracks(tracks)` appends tracks to the existing queue; `savePlaylistFromTracks` is the existing persistence path for playlists.

### Important implementation caveat

`searchTracks('all')` currently combines source promises using `Promise.all`; a rejecting provider can reject the whole search. AI DJ needs per-source partial success, so implementation must add or extract a `CatalogSearchService` that:

1. derives an allowlist from enabled modules and platform capability (never trust a model-supplied source);
2. runs each allowed source independently with bounded concurrency and settled results;
3. returns canonical candidates plus every catalogue match/source rank and per-source success/failure metadata;
4. applies blacklist filtering in app code and again before commit/play/save.

An internal result can be shaped as `CatalogCandidate { track: Track; matches: { sourceId; rank }[] }` plus `SourceSearchStatus { sourceId; status; latencyMs; resultCount; errorCode? }`. This provenance is local and bounded; it is not sent to the model. Deduping should merge source matches instead of losing the evidence that another catalogue also found the same song.

Do not call explicit source filters merely because the model requested them: the existing explicit-filter path can bypass the usual enabled-module gate. The adapter enforces that gate itself. Keep catalogue origin separate from resolved playback source in UI and diagnostics.

## 3. Entry point and user flow

### Entry point

Keep the current Home Mix It card and one-tap Mix It intact. Add a small, separate **“Mô tả mix / Describe a mix”** action in the card's action area (not as the card's primary tap); the existing card tap keeps its current behavior. The AI path is visibly separate; if AI is off, show a short reason and a link to **Settings → AI & Privacy**. Never turn AI on as a side effect of tapping the entry.

The AI DJ composer can also be opened from the Mixes shelf, but do not create a global chatbot tab.

### Main flow

```text
Mix It → Describe a mix
  → check feature/provider/consent
  → enter request + optional controls
  → one structured AI intent call
  → show “I understood” summary; user confirms or edits
  → search enabled catalogues in app code
  → blacklist/hard-filter/dedupe/local rank
  → preview tracks and actual source metadata
  → Play mix | Add to queue | Save playlist | Edit / try another
```

1. **Composer:** required multi-line request (maximum 500 characters, with a visible counter; reject over-limit rather than silently truncate) and example chips; a length selector (`Auto`, 15, 30, 45, 60, 90 minutes; default `Auto`, with optional custom 15–180 minutes); “Use my listening taste” and “Avoid recently played” toggles (both off by default); optional source narrowing among currently enabled sources; a collapsed **Must avoid** field for exact artist/song exclusions; and an explicit-content selector (`Default`, `Exclude known explicit`, `Only metadata-confirmed clean`; default `Default`). Track-menu seed entry points can be considered later; v1 starts from the Mix It composer so its behavior is consistent and easy to explain.
2. **Interpretation summary:** after parsing, display the detected request, search terms, proposed exclusions, length and any unsupported/uncertain constraints. Natural-language extraction is probabilistic and can miss a negation; do not claim otherwise. The user can edit/confirm exclusion chips and enter exact exclusions in the dedicated **Must avoid** field. Only exclusions explicitly present there or reviewed and confirmed become app-enforced hard constraints. For a critical exclusion, the UI should direct the user to verify/add it there. The app blacklist remains an app-owned hard rule and is not editable from this screen.
3. **Progress:** show truthful stages such as “Đang hiểu yêu cầu”, “Đang tìm trong nguồn đã bật”, and “Đang sắp xếp kết quả”. Each stage has cancellation; no indefinite spinner.
4. **Preview:** actual catalogued tracks with title, artist, artwork, catalogue-source badge, duration when known, and reason based on visible evidence (“khớp cụm tìm kiếm”, “nghệ sĩ bạn đã chọn”), not fabricated music facts. Make clear that the streaming source is resolved when playback starts.
5. **Actions:**
   - **Play mix:** on explicit tap, call the app's normal `playTrack` with the reviewed tracks as the new queue. Confirm in UI that this replaces the current queue when a queue already exists.
   - **Add to queue:** on explicit tap, call `queueTracks` to append; do not alter the current track or queue index.
   - **Save playlist:** on explicit tap, use existing playlist persistence; do not save prompts, AI transcript, or memory into playlist metadata.
   - **Edit / remove:** edit criteria or remove a track; re-run deterministic filters before any action.
6. **Fallback:** if AI is unavailable, show an explicit **“Dùng Mix It thường”** action that invokes the existing one-tap flow only after the user chooses it. If a queue exists, disclose that the existing flow starts a new mix and replaces it before the user confirms. Never silently start the legacy mix after an AI error.

If the user closes the UI or starts another request, abort when possible and discard late results by request ID. The old playback queue is untouched through interpretation, search, preview, failure, and cancellation.

## 4. Request and data policy

### Data allowed to the model (v1 default)

- The user's current prompt, sent to the selected inference provider to produce a proposed intent. The user-confirmed structured plan is then used locally by the catalogue tool; v1 does not send it back in another model call.
- No app preference or chart-market data is sent separately in v1; the model can infer the prompt language from the user's text, and the app localizes UI from its own settings.
- No play history, library, liked-song list, blacklist contents, candidate tracks, source credentials, stream URLs, or raw preferences.

Local music personalization runs **after** catalogue search and stays on device. If the user enables “Use my listening taste”, HolySic may compute `tasteOf` locally and use the aggregate for ranking. The v1 model does not need that aggregate. If evidence is below threshold, show that taste personalization is unavailable rather than claiming to know the listener.

The current prompt is transmitted to the selected AI provider only after AI DJ is enabled and the AI Settings consent/data disclosure authorizes that data category. After the user confirms the interpreted plan, the resulting bounded search terms are sent to the music catalogue sources selected for this run. Those are separate recipients/data flows: the AI Settings disclosure for AI DJ must name both the inference provider (prompt/intent) and the enabled catalogue sources (search terms). Show the actual sources before search; do not send the original full prompt to catalogues unless it is itself a validated search term and the user sees/accepts it. Search requests otherwise follow the user's enabled source modules and existing network behavior; they are not AI-provider requests. Candidate tracks and result lists stay local and are not sent back to the AI provider in v1.

### Data never allowed to the model in v1

Raw history, full library, blacklist records, credentials, resolved stream URLs/headers, playback position, device identifiers beyond the platform's protocol request ID, and unfiltered catalog results. A future memory/provider-sharing option must be separately enabled in AI Settings and explicitly declared by the feature manifest.

## 5. AI contract: intent, not songs

Use the shared provider-independent AI runtime. AI DJ registers its own feature ID/version, output schema, allowed app tools, data manifest and budget. Do not implement a separate provider client.

### Normalized intent schema (illustrative)

```ts
interface MixIntentV1 {
  language: 'vi' | 'en' | 'other' | 'unspecified';
  includeTerms: string[];       // 1–2 bounded catalogue queries, not facts about tracks
  proposedExcludeArtists: string[]; // model proposal; user review required
  proposedExcludeTracks: string[];   // model proposal; user review required
  softPreferences: string[];         // search/ranking hints only, never a guarantee
  proposedMinutes?: number;          // user control overrides; otherwise user confirms
  proposedContentMode?: 'default' | 'exclude_known_explicit' | 'only_known_clean';
                                      // user control overrides; otherwise user confirms
  unsupportedOrUncertain: string[];
}
```

The response schema has strict enums, string/count/length limits and no unknown fields. No track IDs, catalog source selection, URLs, playback commands, user-setting changes or memory writes are accepted. The model cannot claim it found songs or verified playback.

An output with missing/unclear hard constraints is not silently executed: the UI asks the user to confirm or edit the intent summary. Unsupported asks (“same BPM”, “lyrics about…”, “perfectly sad but uplifting”, exact language not in metadata) are called out as unverified; they can remain soft search terms only if the user wants to proceed.

### No autonomous model tool loop in the composer path

**Scope note (2026-12-08):** this rule applies to the composer feature `ai-dj`. A separate feature,
`ai-dj-agent` (see `AI-DJ-AGENT-SPEC.md`), deliberately runs a bounded tool loop because the person
is having a conversation with it. The safety line did not move, it was *re-specified*: the agent
never plays anything, and may only name track IDs the app itself returned during that turn. Anything
that widens that needs a decision in the agent spec first.

In the composer, the model makes one structured intent call. The orchestrator then invokes the registered `catalogSearch` tool in app code with validated terms and an app-derived source allowlist. The model does not select or execute arbitrary tools and does not receive candidate results for a second reasoning turn. This bounds latency/cost and avoids a retrieved song description becoming an instruction. All ranking and final selection is deterministic HolySic code.

## 6. Candidate pipeline

1. **Validate intent:** enforce limits, normalize text for comparison, reject unsafe/empty plans, clamp length, and surface uncertain constraints for confirmation.
2. **Search:** run at most 2 validated search terms against only the app-enabled sources and platform-supported providers, with at most 3 source-query jobs in flight, per-source deadline, and bounded result count. These are initial engineering limits to measure, not a promise that every source returns results.
3. **Partial results:** use `Promise.allSettled` at the source adapter; a failed provider must not erase successful source results. Keep source status local for truthful progress/errors.
4. **Normalize/dedupe:** deduplicate by normalized title + primary artist, while retaining which catalogues found a match. Do not treat a source label as proof of playback source. Exclude live stations and records without usable title/artist; exclude zero/unknown durations if the requested mix is duration-based.
5. **Hard filters:** apply current blacklist first and again at action time; apply user-confirmed exclusions. If strict clean mode is chosen, exclude `explicit === true`; for **only known clean**, also exclude `explicit === undefined`. Never infer explicitness from a model guess. If requested exclusions remove everything, report that rather than dropping them.
6. **Personalize locally (optional):** if allowed, use existing `tasteOf`, liked tracks and recent `ListeningEvent` IDs as aggregate/ranking signals. No raw events are sent to AI. Give preferences a configurable weight; prompt match remains the primary signal. The blacklist is absolute and never a ranking penalty.
7. **Rank/diversify:** apply deterministic stages, not opaque model scoring: (a) start with the catalogue's result rank; apply a modest lexical boost for query terms found in title/artist/available genre, but do not hard-reject a source-ranked result only because a mood word is absent from its metadata; (b) if taste is enabled and qualified, apply a modest local boost for repeatedly heard/liked artists; (c) if recent avoidance is enabled, penalize recently played IDs and exclude exact repeats where enough alternatives exist; (d) greedily diversify so the same primary artist is not adjacent and is capped at 2 tracks in any rolling 4-track window when enough candidates exist; (e) break ties with a request-local seeded order. Do not use hidden BPM/mood/lyrics assumptions. “Try another” changes the seed and excludes already displayed IDs where possible, without another AI call.
8. **Select:** if `Auto`, target 12 tracks; otherwise choose tracks until the requested approximate duration is reached using known `durationSec`, with a hard output cap of 30 tracks. If duration metadata is missing, count the track but report duration as approximate/unknown. Show the actual result count and approximate time. If results are sparse, offer to broaden only soft query preferences. Hard exclusions, blacklist and strict clean mode stay fixed.
9. **Playback truth:** v1 does not pre-resolve every candidate: `resolvePlayableStream` may fan out across modules and many remote streams are ephemeral. Preview labels tracks as catalogue results, not “verified playable”. The ordinary player resolves each track at playback time and applies its existing source/preview fallback rules. The feature must surface track failures from playback as app-level playback errors; it must not claim all songs are guaranteed to start.
10. **Final commit check:** immediately before Play/Add/Save, re-check blacklist and all confirmed hard constraints against current prefs, dedupe again, and reject stale results if the source, consent, blacklist or request snapshot changed. Read the live queue at action time: if Play would replace a queue that changed since preview, show the replacement confirmation against the current state; Add-to-queue dedupe also uses that live queue. No model output is directly committed.

## 7. Explicit-content, duration, and source controls

- Existing `Track.explicit` is optional metadata, not comprehensive. The explicit-content selector has three exact modes: `Default` (no extra filter), `Exclude known explicit` (remove `explicit === true`), and `Only metadata-confirmed clean` (keep only `explicit === false`). Unknown metadata is never called clean.
- The length selector is `Auto` (12 tracks), 15/30/45/60/90 minutes, or custom 15–180 minutes. These are targets, not guarantees; the preview reports actual track count and approximate runtime. If duration data is absent, say the final duration is approximate/unknown. Do not claim exact play time or use 30-second previews as full-song duration.
- Source checkboxes are a per-run subset of sources already enabled in Settings. A feature-level switch cannot enable a source module the user disabled. On web, hide/disable sources unsupported there (especially Zing); do not show disabled modules as searchable.
- Initial source scope should mirror the current `searchTracks('all')` catalogue: iTunes and enabled JioSaavn, Monochrome, InnerTube, plus Zing only on supported iOS. iTunes search currently uses the VN market; v1 has no independent market/region selector, so do not imply the user can select one. Add other providers only via reviewed catalogue capabilities and adapter tests.

## 8. Personalization, feedback, and memory

### V1 local ranking controls

- **Use my taste:** off by default (matches the platform's local personalization default). If on and `tasteOf` has enough evidence, use a local aggregate for artist/track ranking. If not enough history, run prompt-led and state why.
- **Avoid tracks played recently:** an ephemeral checkbox, off by default. When enabled, compare local IDs/timestamps; do not upload the history.
- **Likes:** can be a local boost only when “Use my taste” is on. Being liked never overrides an explicit exclusion.
- **Blacklist:** always applies independently of personalization toggles.

### Feedback

Remove/replace/like feedback affects the current preview and can update local ranking for that session. Do not turn one removal, skip, or dislike tap into persistent AI memory. A direct “remember this preference” action may create an explicit memory through the shared MemoryService; show the normalized entry and Undo. No AI DJ-specific raw prompt archive in v1.

### Future only

Server-side profile, cross-device taste, inferred long-term preferences, collaborative filtering, and hidden prompt histories require separate product/privacy design and are not part of this feature's initial scope.

## 9. Failure, timeout, fallback, and cancellation

Feature budget inherits the platform cap. V1 engineering defaults: one intent-generation request with a 6-second deadline; at most 2 search terms (each ≤120 characters); at most 10 source-query jobs total (two terms × up to five enabled sources), with at most 3 in flight; cap each returned source batch at 10 tracks and the combined raw pool at 80 unique candidates; independent source deadline 4–5 seconds; 15-second total wall-clock budget. Abort remaining work at deadline and keep settled results. These are initial limits to measure, not provider SLAs.

| Failure | User-visible behavior |
|---|---|
| AI disabled, provider unconfigured or consent missing | Explain the exact setting needed; link to Settings; no network call. Offer existing Mix It as a separate user action. |
| AI timeout/offline/rate-limited | Cancel/deadline, preserve current queue, offer retry once if transient or the standard Mix It action. No invented queue. |
| Invalid/unsafe schema | Reject plan, no tools run; one retry only if transient formatting is recoverable and deadline allows, otherwise show a simple rephrase action. |
| One catalogue source fails | Keep other settled results; show a source warning only when useful. Never say all sources searched if they did not. |
| Zero results after hard filters | Explain which confirmed constraints left no candidates; offer edit/relax soft terms, never silently relax hard rules. |
| Candidate later cannot play | Normal playback resolver/fallback handles it; show current player error/skip behavior. Do not invalidate unrelated tracks or replace queue. |
| Settings/blacklist changes during request | Cancel or mark result stale; final action check prevents the stale list being committed. |
| User closes/cancels/starts another mix | Abort child work; old request ID cannot update preview or queue. |
| Memory/storage failure | Continue without memory when safe; do not block search or corrupt music/library data. |

Do not retry unauthorized, policy-rejected, malformed intent, cancellation or a user's explicit refusal. Respect bounded `Retry-After`. No background retry when the screen/app has gone away.

## 10. Feature settings and shared AI Settings

AI DJ uses the platform's **AI & Privacy** settings for master enablement, feature enablement, provider/model, consent, diagnostics and memory sharing. Do not duplicate those settings in the Mix It composer.

Feature-specific defaults:

- AI DJ feature switch: Off until user enables it in AI Settings.
- Use listening taste: Off.
- Avoid recently played: Off (offer as simple per-run control; optionally remember only as an explicit preference later).
- Sources: all currently enabled/available catalogues for the first search; per-run narrowing allowed, no source escalation.
- Content: `Default` with no extra filter; user may choose `Exclude known explicit` or `Only metadata-confirmed clean`, with unknown metadata handled as specified above.
- Target: `Auto` defaults to 12 tracks; per-run alternatives are approximate 15/30/45/60/90-minute targets or a custom 15–180 minutes. Keep this control per-run in v1; add a persistent preference only if use data shows repeated demand.
- Prompt/result retention: prompt is not saved; candidate preview is ephemeral. Saved playlist contains only user-approved tracks and user-visible name/description.

AI DJ settings are generated from feature metadata and localized in Vietnamese/English. The global AI Settings data manifest must list prompt text as remote data and local taste as local-only unless the user separately enables remote memory/data sharing.

## 11. Screen states and interaction details

### State model

```text
idle → preflight → interpreting → review_intent → searching → preview
                                         ↘ clarification       ↘ partial_preview
Any active state → cancelled | timed_out | failed | stale
searching → no_results
```

- `preflight`: validate AI DJ enabled, provider ready, request consent, supported sources and network policy before sending anything.
- `interpreting`: one bounded structured request; progress offers Cancel.
- `review_intent`: show editable include terms, proposed exclusions, duration/content options and unsupported requests. Search does not begin until the user taps **Tìm bài**.
- `clarification`: use when the plan is empty, conflicting, or a negation/meaning is uncertain; ask one short question rather than guessing.
- `searching`: show the sources actually selected/being searched and allow Cancel.
- `preview` / `partial_preview`: show actual count and source failures. A partial result is usable; its source warning stays visible but does not dominate the screen.
- `no_results`: show which hard filters produced no matches; actions are Edit filters and Search again, never silent relaxation.
- `failed` / `timed_out`: show a concise localized explanation and Retry or explicitly choose standard Mix It.
- `stale`: if the blacklist, feature consent, selected sources, provider or prompt changed since the run snapshot, discard and ask to regenerate.

A state transition is keyed by request ID and feature configuration revision. Every async handler checks both before updating UI. Cancel closes the spinner immediately even if a provider cannot stop work server-side; late responses are ignored.

### Proposed Vietnamese-first UI copy

- Composer title: **Tạo mix theo ý bạn**
- Placeholder: **Bạn muốn nghe gì? Ví dụ: indie Việt nhẹ nhàng…**
- Example chips (insert text for editing, never auto-submit): **Indie Việt**, **Acoustic nhẹ**, **Bắt đầu từ nghệ sĩ…**. These are catalogue-search hints, not promises of measured mood/energy.
- Submit: **Tiếp tục** (starts intent interpretation, not playback)
- Intent header: **Mình hiểu là…** with editable criteria and a clear notice that suggestions may need correction
- Search action: **Tìm bài**
- Preview heading: **Mix của bạn** with `N bài · khoảng X phút` (mark approximate when duration metadata is incomplete)
- Main action: **Phát mix**; confirmation copy when it will replace the current queue: **Mix này sẽ thay hàng chờ hiện tại. Tiếp tục?**
- Secondary actions: **Thêm vào hàng chờ**, **Lưu playlist**, **Thử danh sách khác**, **Chỉnh yêu cầu**
- Status label under each source: **Tìm thấy qua [source]**; never call it the confirmed playback source.
- If stream playback later fails: use the player's actual error/skip message; don't retroactively label the whole preview playable.

English strings follow the same meaning and existing app localization conventions. All actions need accessibility labels that include the track title and action; the source and “not pre-verified for playback” explanation must be available to screen readers, not color-only.

### Action semantics

- **Try another list** retains the confirmed intent, hard exclusions, source allowlist and safety mode; changes deterministic tie-break seed and prefers unseen candidate IDs. If the reserve is insufficient, repeat only bounded catalogue searches, not an additional AI call. It never mutates the active queue.
- **Remove** affects this preview only; it is not a dislike or memory write.
- **Replace a track** selects another candidate from the local reserve matching the same confirmed intent. If none exists, offer a bounded catalogue refresh; do not quietly call the model again.
- **Save playlist** asks for an editable name; initial name is a simple local template such as `AI Mix · date` (localized). Playlist contains only reviewed track objects and user-entered name; no prompt, hidden rationale or provider metadata.
- **Play mix** uses `playTrack(first, reviewedTracks)` only after the replacement confirmation when a queue exists. The first track may still fail stream resolution; the normal player owns that fallback.
- **Add to queue** compares against the live queue at tap time and, by default, skips duplicates by normalized title + primary artist (not only provider ID); show the skipped count and allow turning this off in the confirmation. If nothing remains, do not call `queueTracks`. Otherwise call `queueTracks(filteredTracks)` and leave current playback and queue index unchanged.

## 12. Diagnostics and success measures

Local/redacted operational metrics only: request ID, feature/prompt schema versions, stage durations, selected provider/model ID, enabled-source IDs, per-source outcome codes, counts before/after filters, time-to-preview, and playback success/failure codes if player integration can report them. Never log prompt, blacklist values, history, full candidate list, artwork URLs with sensitive query data, stream URLs/headers, or memory values.

Evaluate with opt-in/local or synthetic test sets:

- percentage of plans passing schema and user-confirmed intent accuracy;
- catalog result count and partial-source rate;
- percentage of previews that meet the requested track-count/duration target (report shortfall separately; no minimum is guaranteed);
- time-to-preview p50/p95 and timeout rate;
- candidate-to-first-play success rate (where measurable without collecting private payloads);
- user edits/removals and “try another” use, without translating a single action into durable memory;
- provider cost/usage from authoritative backend counters only.

Do not optimize for click/play alone; measure whether songs actually resolve and whether exclusions/blacklist remain correct.

## 13. Testing and acceptance criteria

### Unit / deterministic tests

- prompt input bounds and strict `MixIntentV1` parsing, including negation/uncertain asks;
- confirmation required before enforcing AI-parsed hard exclusions;
- source allowlist honors disabled modules and web/iOS capability regardless of model output;
- source-level failures preserve independent results and settled statuses;
- dedupe, duration selection, strict clean treatment of true/false/unknown, blacklist and confirmed exclusion filtering;
- ranking with/without enough taste evidence, recent-repeat opt-in, diversity and seeded alternative ordering;
- cancellation/stale request and settings-change invalidation;
- Play replaces only after explicit user action; Add appends; Save persists only reviewed tracks;
- no candidates/partial results/timeouts/consent/provider failure never mutate the current queue;
- prompt, history, candidate list, stream URLs and secrets absent from diagnostics/provider payload unless explicitly disclosed (history/candidates/URLs remain excluded in v1).

### Integration/acceptance

- With AI disabled or unconfigured, existing one-tap Mix It works unchanged.
- With AI enabled/consented, one model call yields an intent—not a track list—and the app returns only real catalogue `Track` objects.
- Every result has a source-of-catalog record and is rechecked against blacklist/hard constraints immediately before Play/Add/Save.
- No preview is described as playback-verified; the player resolves normally at play time.
- Cancelling, closing or starting another request cannot change the old/current queue.
- At least one provider failure, all provider failures, one catalogue failure, no results, strict exclusions and player resolve failure are exercised with fakes.
- Settings, consent and local personalization controls are honored exactly; local data does not go to the model by default.
- Vietnamese and English, accessibility labels, loading/error/empty/offline states, Basic/Full settings discoverability, and iOS/web source differences are verified.

## 14. V1 decision register

These are the proposed product defaults for a complete v1 design. Changes should be explicit rather than left to implementation guesswork.

| Decision | V1 proposal |
|---|---|
| Home entry | Secondary **Describe a mix** action on the existing Mix It card; primary tap and one-tap Mix It behavior unchanged. |
| AI availability | AI master and AI DJ feature are both off until explicitly enabled in AI Settings; consent required before prompt transmission. |
| Request | Required prompt ≤500 characters; one structured intent call; no model-selected songs and no second model/tool loop. |
| Search budget | At most 2 terms × 5 enabled sources, at most 3 in flight, 80 unique candidates, 15-second total budget; limits are centrally enforced. |
| Confirmation | User reviews interpretation and sources before search; exact hard exclusions are entered or confirmed in structured controls. |
| Data disclosure | Consent/disclosure names the AI inference provider and selected catalogue recipients separately; only bounded search terms go to catalogues, and candidate results stay local. |
| Target | `Auto` = 12 tracks; optional 15/30/45/60/90-minute chips and custom 15–180 minutes; output cap 30 tracks. |
| Catalogues | iTunes plus enabled JioSaavn/Monochrome/InnerTube and supported iOS Zing; user may narrow but never enable a disabled module. No extra source families in v1. |
| Content mode | `Default` unless user chooses strict metadata-based explicit filtering; unknown explicit metadata is not called clean. |
| Personalization | Local taste and recent-repeat avoidance off by default; taste only if existing evidence threshold passes; no raw history sent to model. |
| Results | Up to the requested target; any non-zero subset is a partial preview if target was not met, zero is no-results. Report actual count/runtime; never pretend there is a minimum guaranteed number. |
| Playback | No preflight of every track. Preview means catalogued, not playback-verified. User confirms Play (replace queue) or Add (append); Save is explicit. |
| Retention | No prompt/transcript retention; preview is ephemeral; playlist contains only user-approved tracks. |
| Errors | Keep current queue intact; partial catalogue results survive source failures; offer retry or an explicit standard Mix It action. |
| AI DJ meaning | Curated queue/order only; no beatmatching, BPM, lyrics or live DJ audio claims. |

### Required before connecting live intent inference (not blockers for local catalogue/ranking work)

- Choose/approve the AI provider and backend/auth deployment under the platform foundation. This spec intentionally remains provider-neutral.
- Confirm the product defaults above; after approval, record deviations here rather than asking developers to infer them.
- Measure the proposed request/source deadlines, batch caps and latency on the selected provider and real devices. The current values are engineering starting points, not service-level guarantees.
- Ensure the AI Settings disclosure names both the inference provider and the catalogue recipients/search terms for this feature.

## 15. Delivery phases

1. **Catalog reliability prerequisite:** extract per-source settled search results and enforce enabled-source/platform gates; add deterministic tests without AI.
2. **Feature contract:** register `ai-dj` intent schema, prompt version, data manifest, budgets, mock provider and tool adapter. No network AI call yet.
3. **Intent/preview UI:** composer, intent confirmation, progress/cancel, source-aware preview, empty/error states.
4. **Action integration:** explicit Play/Add/Save, final blacklist/exclusion check, cancellation/stale result tests.
5. **Provider adapter:** only after platform/auth/consent gates; measure and tune budgets with real service.
6. **Rollout:** opt-in/feature flag, local diagnostics, validate playback success and privacy boundaries, then wider release.

### Implementation status (2026-12-08)

**Preview now explains itself and can start from any song.** Each preview row carries one reason
built only from facts the app observed — a stored like, a recorded play, two catalogues agreeing
on the same song, an artist the user named, or the catalogue rank (`aiDjReasonFor`). A play button
on every row starts from that track and keeps the rest of the reviewed order behind it
(`queueStartingAt`); replacing an existing queue still asks first, and the confirm box names the
track and how many follow it. The header reports distinct artists, how much of the candidate pool
survived the filters, and whether local taste shaped the order (`aiDjMixSummary`), instead of
repeating the track count. These are pure functions in `src/services/ai-dj/insight.ts`, covered by
`scripts/tests/ai-dj-insight.test.ts` (15 checks). No mood, energy or BPM is claimed: the app has
no such data.

### Implementation status (2026-11-25)

- **Delivered:** per-source bounded catalogue search with partial results/cancellation; provider-neutral intent schema and one-call/no-tools runtime; custom OpenAI-compatible base URL with Chat Completions or Responses format, up to 10 secure custom headers, model discovery/manual model ID, credential storage policy and consent gates; AI & Privacy settings; Home composer; local blacklist/explicit/exclusion/recent/taste filters; reviewed preview with artwork/runtime/provenance, track replacement/removal, alternate mix selection, and final hard-filter checks before queue/playlist actions.
- **Preserved:** the existing `startInstantMix` path and its one-tap entry are not redirected through AI DJ.
- **Automated verification:** typecheck plus provider, AI DJ, orchestrator, settings/persistence, storage and lyrics suites pass in the implementation workspace. Provider requests in automated tests use a mock fetch; no live provider has been exercised.
- **Release follow-up:** verify the selected endpoint's JSON-schema compatibility and CORS/device networking with explicit user consent; test SecureStore behavior on iOS/Android and playback resolver outcomes on real catalog entries. These checks must not enable AI or transmit prompts by default.
