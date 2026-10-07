# 036 — Declare iOS collected data through Expo config

## Context

GOO-919 found that builds 99 and 100 carried required-reason API declarations but no
collected-data entries in the app's `PrivacyInfo.xcprivacy`. The App Store privacy label
already declares eleven collected types; an OTA cannot change a bundled native manifest.

## Decision

Use Expo SDK 57's `ios.privacyManifests` in `app.json`, following the existing Simple
Rituals config. Declare the eleven published types, their purposes, linked collection and
no tracking. Keep the existing FileTimestamp, UserDefaults and SystemBootTime reasons.

Keep an independently verified label snapshot in `docs/app-store/privacy-label.json`.
The existing config contract test compares its collected-data declarations with `app.json`;
future label changes must update both after reading App Store Connect.

The 2026-10-07 UTC published preview lists Other User Content under both linked and unlinked
data, while the summary says linked and the edit wizard selects unlinked. Declare linked
collection because the published preview includes it and journals are account-owned. Do not
change the remote label as part of this native-config fix. Record the discrepancy in the
[verification evidence](../../docs/app-store/GOO-672-verification.md).

## Delivery

Measure both platform fingerprints from the same clean dependency tree before and after.
Deliver the manifest with the next iOS binary, then inspect that IPA's app-level manifest
with `unzip` and `plutil`. Local prebuild evidence cannot replace the packaged-IPA check.

## Related

- [Privacy controls](../intent/feature-privacy-controls.md)
- [OTA runtime version](008-ota-runtime-version.md)
- [Config contract test](../knowledge/patterns/config-contract-test.md)
- [Expo SDK 57 config](https://docs.expo.dev/versions/v57.0.0/config/app/#privacymanifests)

## Status

- **Created**: 2026-10-07
- **Status**: Accepted
