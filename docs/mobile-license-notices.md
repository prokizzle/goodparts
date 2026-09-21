# Mobile license notices (GOO-578)

All three mobile apps expose **Settings → Open-source licenses**. BecomingOne's Settings is
reached from the gear on You. The native screen works offline and displays library versions
and full license/notices text.

## Regeneration and checks

`../../scripts/withMobileNotices.cjs` runs during Expo prebuild in each app. It uses
`mobile-notices.mjs` and the existing `generate-notices.mjs` collector, preserving upstream
copyright, Apache NOTICE and vendored licenses. Each app reads its own installed lockfile.
No dependency or lockfile is shared between apps.

- iOS: LicensePlist merges these entries with CocoaPods acknowledgements into Settings.bundle
  on every build. `check-ios-notices.mjs` checks the generated files and the complete captured
  npm/font text; LicensePlist can otherwise exit zero after a file-write failure.
- Android: AboutLibraries collects Gradle metadata on each native build. The attached Gradle
  step also copies LICENSE/NOTICE text from resolved third-party AARs/JARs (including nested
  classes.jar) and rejects missing license bodies before packaging.
- CI exports **both** native bundles with source maps and checks every bundled npm package
  has a notice. Known build/web-only packages with no upstream license file are explicitly
  listed by version in `mobile-license-sources.json`; the bundle check prevents them shipping
  without attribution. Linked first-party modules retain UNLICENSED metadata.
- Fonts: captures retain the copyright/RFN from the actual font name tables and the full
  upstream SIL OFL. A hash check requires rechecking attribution when any font file changes.

From the repository root, after installing the relevant app:

```sh
node --test scripts/mobile-notices.test.mjs
node scripts/mobile-notices.mjs apps/goodparts /path/to/expo-export
```

Use `expo export --platform ios --platform android --source-maps` in each app to produce the
export directory. Prebuild regenerates native metadata automatically; no manually maintained
npm package list is needed. The older GoodParts JSON inventory and its existing staleness
check remain available for license-audit tooling.

Missing npm text fails prebuild: capture the exact installed version's upstream license,
record the immutable URL and body in `scripts/mobile-license-sources.json`, and rerun the
checks. Never substitute an MIT/BSD template without the original holder. Android POM-only
license gaps have captured full text in the same file. Their URLs record provenance; the
screen does not need to fetch them.

## Release requirement

This adds `react-native-legal` 1.8.1 and its native dependencies. All three apps require new
store binaries. BecomingOne moves from appVersion to fingerprint; GoodParts and Shanks
retain fingerprint policy. All three fingerprints include the emitted notices so a dependency
change cannot reach an older binary with stale attribution. App-code-only OTAs still work. No build submission or release is part of this issue.

## Validation — 2026-09-21

All three apps pass typecheck, their test/coverage gates, both-platform Metro exports and
source-map attribution checks. GoodParts: 3,917 tests, 100% statements/branches/functions/lines.
BecomingOne: 364 tests; Shanks: 3 tests. Root license/generator checks and actionlint pass.

GoodParts native validation: iOS simulator app build passed with 953 verified notices.
Android release metadata contains 1,207 entries, no missing license bodies, and embedded
notices from 28 dependency archives. The ReactNativeLegal Android module compiles. Both
meditation apps passed iOS/Android prebuild with the same collector. An EAS archive inspection
confirmed the root generators and captures are included. No store builds were submitted.

Fingerprints measured with each installed SDK’s `@expo/fingerprint` CLI, with generated
`ios/` and `android/` directories absent on both sides. Source counts are in parentheses.
The before measurement predates this issue; intervening main merges changed no native app dependencies.

| App | Platform | Before | After |
| --- | --- | --- | --- |
| goodparts | ios | `8eb2e003d8e96e44445df14b75ea067aa97ba8a1` (190) | `460dc791ae593cbdc4a6e9ebd0455788803b3dec` (235) |
| goodparts | android | `5b7c2ed3412059635bb0921b1a6ac5c03cdf44ed` (191) | `28e36fb1ef9484c4376a85cdcedd4db89eb9f766` (236) |
| becomingone | ios | `3ef9bb07d60b67301fb7fb109838a0748257bc8d` (141) | `03e41f1dea873d862925179a6752cab233e9fd8f` (186) |
| becomingone | android | `f5d13b34f7fe9e7b65e9243fb8888ef135183d7f` (140) | `3c64b109e1feecb67ac45317b180b9660aecc8f3` (185) |
| shanks-awareness | ios | `aeb3ee1ef6cf8f1efda0c700a0adbb70ddff71f6` (109) | `a95306947ba6ce8691bb86ac5c726eeaa4c7ff83` (154) |
| shanks-awareness | android | `c51e15c862e9fc8073b90e5f3206f425de93a462` (109) | `2dad6033108b20050784f2ea3570d7539d95de11` (154) |
