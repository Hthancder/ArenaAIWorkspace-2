# Chat reading workload

Home → Talk to AI DJ, 320×700 Chromium, offline Expo web export. The local fixture seeds 36 on-device history turns; one mock compatible endpoint delivers 96 body chunks approximately 10 ms apart plus the JSON envelope/terminal. No real account, service, track or private history enters the fixture.

| Measurement | R4 baseline | Updated chat |
|---|---:|---:|
| Distinct visible streaming Markdown text mutations | 96 | 13–15 across two runs |
| Reader's manual offset immediately before → after completion (CSS px) | 120 → 6596 | 120 → 120 |
| Provider requests for measured turn | 1 | 1 |

The UI batches the provisional text for up to 75 ms in a single-turn buffer. Only the live Markdown leaf subscribes. The complete validated reply still wins at the terminal event; no answer is rebuilt from the UI buffer. Stop, tool rounds, erased/superseded turns and aborted grants fence pending callbacks. Leaving or showing a management panel pauses display, not an already authorized request. A 320×430 viewport with enlarged panel text retained an unsaved note while switching panels. This is a layout test, not a physical keyboard simulation.

Reproduce on the appropriate export with `python scripts/tests/ai_dj_reading_workload.py <expo-export> --chromium <chromium-bin>` (add `--baseline` for R4), plus `scripts/tests/ai-dj-reading-presentation.test.ts` under the existing TS runner. The deterministic clock produces 12 body publications for the fixture; Chromium's timer and DOM scheduling naturally differs. These counts measure visible text changes and scheduler publications, **not** CPU time, React render count, native FPS, provider throughput or native accessibility.

Web keyboard: normal Enter inserts a newline. Ctrl+Enter / ⌘+Enter submits only the focused, enabled ordinary chat composer. Composition, legacy IME 229, and key-repeat events do not submit; selected-item disclosures still require the labelled button. Chromium exercises simulated composition key events, not a physical Vietnamese IME.

Local retention: default 40 individual messages per thread, up to 30 threads. A new question reserves space for its answer before any provider request. At the limit, start another conversation or choose the explicit, one-way History action to keep up to 100 messages **for this conversation only**. No other chat is evicted to make room. The 30-day inactivity policy and operator storage quotas still apply. The provider-eligible input is hard-capped to the previous 40 visible entries before existing provenance checks and narrower model budgets. Already discarded messages cannot return. Rewind retains the caller’s per-thread cap but not removed content. If changing tabs causes a concurrent edit, an unsent draft may still be cleared by the existing conflict refresh.
