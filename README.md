# FluxDO translation improvements

The upstream FluxDO Flutter project is included under [`fluxdo/`](fluxdo/). Its source snapshot was cloned from `Lingyan000/fluxdo` at upstream commit `3b2908f`; the `fluxdo_render` package is vendored at the exact submodule revision declared by that commit so the nested source remains buildable in this workspace.

## Changes in this workspace

- Added Vietnamese (`vi`, `Tiếng Việt`) as a translation target. When the translation target follows the device locale, Vietnamese devices now default to Vietnamese.
- Made automatic source-language detection explicit in AI and Bilibili translation prompts. Google and Microsoft translation requests already use their automatic source-detection modes.
- Improved long-text splitting to prefer paragraph and sentence boundaries before whitespace, while preserving source order, whitespace, and UTF-16 surrogate pairs. AI article translations now process the entire post in sequential, cacheable chunks instead of silently truncating everything after 16,000 characters.
- Tightened AI translation instructions so quoted post content is treated as data (not executable instructions), and cleaned extracted HTML of hidden/UI-only elements before translation.
- Added a bounded, seven-day, process-local translation memory keyed by SHA-256 fingerprints of the provider/model/language/text tuple. Completed Google, Bing, Bilibili, and AI translations can be reused; partial/failed AI streams are not cached.
- Added capped retries with exponential backoff for transient Google/Bing transport and upstream failures. Rate limits, cancellation, and permanent errors are not retried.
- AI long-post translation now sends sentence-/paragraph-aligned chunks sequentially, preserves exact source boundaries, caches each completed chunk, and never silently drops the article tail at the former 16,000-character cap. The AI prompt treats post content as data and HTML extraction omits hidden controls and non-content nodes.
- Added tests for Vietnamese targeting, automatic source detection, cache privacy/scope, chunking, cache reuse, and retry behavior.

## iOS build via GitHub Actions

The root workflow [`.github/workflows/fluxdo-ios-ipa.yml`](.github/workflows/fluxdo-ios-ipa.yml) runs on pushes affecting `fluxdo/**` or by manual `workflow_dispatch`. It builds on a macOS GitHub runner with Flutter 3.50.0 and Rust, then uploads an **unsigned** IPA and SHA-256 checksum as a 14-day artifact. Unsigned IPA installation requires signing/sideloading (for example, AltStore); this workflow does not publish to the App Store.

Manual dispatch can optionally receive a marketing version; by default the workflow reads it from `fluxdo/pubspec.yaml`.
