# Lyrics editor: measured clock and typing work

Offline Chromium 132, production Expo web exports, with identical 120-second cached WAV and synthetic 500-line drafts. Open the real editor through Search → Play → Lyrics → Sync. Count full fixture row-array `map` and `forEach` traversals for six seconds of real playback, after rendering settles; count fixture source splits across six raw keystrokes; verify Undo restores the exact draft. Timing is not synthesized. The extra unknown header is retained. Both groups use the same instrumentation.

| Observable | Audited R4 | Revised |
| --- | ---: | ---: |
| Timed: full-list maps / scans | 14 / 90 | 0 / 0 |
| Timed: mapped / scanned row visits | 7,014 / 45,090 | 0 / 0 |
| Untimed: scans / scanned row visits | 90 / 45,090 | 0 / 0 |
| Full-source splits during six keystrokes, both drafts | 12 | 1 |
| Automatic seek at natural end | 120s → 117s | None; paused at 120s, editor open |

The new playhead maintains a sorted timing index and signals just the old and new singing rows. The revised timed run visibly changed highlight from row 0006 to 0018 over six seconds. Parsing for the preview waits for a typing pause. Explicit timing controls still seek on request. Save and Undo operate on actual editor text, not a delayed preview.

Reproduce with each export: `python scripts/tests/lyrics_editor_clock_benchmark.py PATH_TO_EXPORT --chromium PATH_TO_CHROMIUM --kind timed --check-end fixed`, then repeat with `--kind untimed`. Use `--check-end observe` for the original baseline. The benchmark needs Python Playwright and Chromium; external requests are blocked. Counts are scoped to these specific instrumented work paths, not all React work, CPU, frames per second or memory. No iOS/Android hardware performance claim.
