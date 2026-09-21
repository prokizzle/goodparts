# 027 — Bundle license notices in the native apps

## Decision

GOO-578: use react-native-legal's native license screens and build integration in all three
mobile apps. LicensePlist collects CocoaPods acknowledgements; AboutLibraries collects Gradle
libraries. Feed our existing npm collector into those native lists so upstream copyright,
Apache NOTICE and vendored license texts survive, alongside licenses for local font assets.
Generate from each app's own installed lockfile; fail prebuild on missing attribution and
check release bundle attribution in CI. Keep the native lists offline once built.

This adds a native module and requires new store builds. Measure both platform fingerprints
before and after. Move BecomingOne from appVersion to fingerprint. Include emitted npm/font notices and the
Android archive collector in all three fingerprints: an OTA must not change dependencies
while leaving their embedded native notices behind. Ordinary app-code OTA updates remain possible.
Do not submit builds or publish updates as part of this change.
