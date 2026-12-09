# Building the IPA

The app is built by GitHub Actions, not by this sandbox. This note says exactly how, what the
outputs are, and what has been verified — so "the IPA was built" is a claim with a run id behind it
rather than something to take on trust.

## How a build happens

`.github/workflows/ios-ipa.yml` runs on every push to `arena/fcb84bcf-arenaaiworkspace-2` (and on
`workflow_dispatch`, and on `v*` tags). On `macos-26` it:

1. `npm ci`, `npm run typecheck`
2. `node scripts/ios/stamp-build.js` — stamps `CFBundleVersion` and `src/constants/buildInfo.ts`
3. `npx expo prebuild --platform ios --clean`
4. `node scripts/ios/harden-widget-target.js`, `node scripts/ios/patch-expo-audio.js`
5. `pod install`, then `xcodebuild -configuration Release -sdk iphoneos` with signing disabled
6. Verifies `MinimumOSVersion` is 15.1 and that `main.jsbundle` exists (a missing bundle is the
   blank-screen failure)
7. Packages `HolySic-unsigned.ipa` and, with `ldid`, `HolySic-TrollStore.tipa`

Artifacts on the run page: `HolySic-unsigned-IPA`, `HolySic-TrollStore` (when `ldid` worked), plus
`xcodebuild-log` and `npm-ci-log` — read those first when a build fails.

## Where the binaries are

- GitHub → **Actions** → "Build iOS IPA …" → the run for the commit → **Artifacts**.
- Nothing is committed: `*.ipa`, `*.tipa` and `ios/` are ignored (prebuild output is generated).

## What can and cannot be checked from a Linux sandbox

Verified here for every commit in this branch:

- `tsc --noEmit` clean, all `scripts/tests/*.test.ts` suites green (the AI ones: 19 suites, ~181
  checks), `expo export --platform ios` produces a Hermes bundle. That catches TypeScript, the
  bundler graph and missing modules — not Swift, not CocoaPods, not signing.

Not available here, and therefore only proven by the workflow run:

- `xcodebuild`, `pod install`, the widget target, `ldid` entitlements, the final `.ipa`.
- Signing/installing on a device (AltStore/SideStore/TrollStore re-sign the unsigned build).

`expo prebuild --platform ios` was run once in the sandbox to confirm the config generates a project
(it warned only about a missing `ios.appleTeamId`, which the unsigned build does not need), and the
generated `ios/` directory was deleted afterwards.

## Last verified build

Run **48236038499** for commit `7645074` — success, 8m30s, all 21 steps green.
This is the build that carries the consent fix (a granted receipt is no longer
discarded on the next read). 48234849360 (`4c73d58`) built the same code.

| Artifact | Size |
|---|---|
| `HolySic-unsigned-IPA` | 40 MB |
| `HolySic-TrollStore` (`ldid`-signed, App Group embedded) | 40 MB |
| `xcodebuild-log`, `npm-ci-log` | for reading, not installing |

Download from the run page: Actions → "Build iOS IPA …" → that run → Artifacts.
Install with AltStore/SideStore (unsigned IPA is re-signed on import) or
TrollStore (the `.tipa`, which already carries the `TROLLTROLL` team id and
the widget's App Group).

Earlier verified runs: 48192810257 (`c3d417f`, 10m11s) and 48119449017
(`656eb48`). Both are superseded — install from the newest successful run.

Because the workflow has `concurrency: ios-ipa-${{ github.ref }}` with
`cancel-in-progress`, a push supersedes a build that has not reached the
runner yet — so if you push again, wait for the newest run rather than
downloading the older artifact. macOS runners also queue: a run can sit for
minutes before the first step starts, which is not a failure.
