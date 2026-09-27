# 029 — PostHog v1 ships as opt-in plumbing with replay disabled and no content payloads

**Status:** accepted (GOO-773), 2026-09-27
**Related:** 010 (Sentry privacy defaults), 011 (testing strategy), 018 (analytics register), GOO-772, GOO-778

## Context

GoodParts needs the PostHog React Native SDK in the next native binary so later tickets can add
feature flags, taxonomy events and dashboards without another store build. The app's privacy
posture is stricter than a typical mobile analytics integration: journal entries, transcripts,
part names and reflections are mental-health content, and sending them to analytics would violate
the same product promise recorded in 010's Sentry decision and in the privacy surfaces.

The first ticket in the sequence therefore has a narrower job than "turn analytics on":

- land the native SDK in the binary now;
- keep startup safe when analytics env vars are absent;
- hard-disable session replay;
- make the only capture path refuse content-bearing properties; and
- document the env placeholders and the remaining App Store privacy-label work.

## Decision

- **Use `posthog-react-native` in the GoodParts app.** No provider or autocapture surface is
  enabled in v1. The SDK is initialised from a singleton service during cold start so later
  event work can reuse one client without adding another native dependency.
- **Boot is fail-closed and non-fatal.** The PostHog service enables itself only when both
  `EXPO_PUBLIC_POSTHOG_API_KEY` and `EXPO_PUBLIC_POSTHOG_HOST` are present. Missing values leave
  analytics disabled rather than crashing launch. `EXPO_PUBLIC_POSTHOG_PROJECT_ID` is recorded as
  documentation-only metadata until the live GoodParts project id is confirmed.
- **Session replay stays off by code and by test.** The boot helper sets
  `enableSessionReplay: false`, exposes a pure assertion that rejects replay-enabled fixtures, and
  uses a contract test to pin the cold-start wiring to that helper.
- **Capture is typed and allowlisted.** GoodParts emits analytics only through a helper whose
  properties are limited to a documented allowlist of low-sensitivity operational fields
  (screen, source, flow, status, error code, booleans and numeric counters). Keys associated with
  journal content — transcript, text, body, entry, part, prompt, reflection, summary, title and
  similar — are refused or stripped before they can reach the SDK.
- **Document the privacy boundary in-repo.** The app keeps a short metrics note naming what this
  ticket does and does not collect, that ATT is not introduced here, and that App Store Connect
  privacy-label work lives in GOO-778.

## Consequences

- Later metrics tickets must call the shared capture helper rather than the SDK directly.
- Confirming the live GoodParts PostHog project requires filling the env placeholders rather than
  editing code.
- Replay is a deliberate future decision, not a dashboard toggle: changing it requires updating
  the pure guard, its deterministic test, and the privacy note together.

## Alternatives Considered

- **Wait to add the SDK until event taxonomy work.** Rejected: the next native binary must carry
  the dependency even if event capture stays narrow for now.
- **Enable PostHogProvider/autocapture immediately.** Rejected: v1 needs explicit capture paths
  and a smaller privacy surface than provider defaults imply.
- **Reuse another product's project id.** Rejected: Simple Rituals (`378625`) is the wrong product,
  and Hermes's project id is not authority for GoodParts.

## Outcomes

- `posthog-react-native` is present in the GoodParts lockfile for the next native binary, and
  the cold-start layout initialises it only when `EXPO_PUBLIC_POSTHOG_API_KEY` and
  `EXPO_PUBLIC_POSTHOG_HOST` are both set.
- A pure guard rejects any config fixture that enables replay or sets replay config, and the
  root-layout contract test pins the boot call to that helper.
- The shared capture helper now accepts only the documented allowlist of operational keys and
  refuses content-bearing aliases before they can reach the SDK.
- `docs/metrics/README.md` records the env placeholders, the allowlist, the replay-off rule,
  the non-use of ATT/IDFA here, and the hand-off to GOO-778 for App Store privacy-label work.

