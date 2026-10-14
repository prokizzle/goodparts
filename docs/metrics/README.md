# GoodParts PostHog v1 notes

This folder records the privacy boundary for GOO-773: the PostHog React Native SDK is in the
next GoodParts native binary, but the app treats it as explicit metrics plumbing rather than as a
general telemetry sink.

## Env variables

- `EXPO_PUBLIC_POSTHOG_API_KEY` — enables the SDK when paired with a host.
- `EXPO_PUBLIC_POSTHOG_HOST` — the PostHog client API host for the GoodParts project.
- `EXPO_PUBLIC_POSTHOG_PROJECT_ID` — documentation placeholder only until Nick confirms the live
  GoodParts project id. Do **not** reuse Simple Rituals project `378625` or Hermes project
  `598655` by assumption.

If the API key or host is absent, GoodParts leaves PostHog disabled and startup continues.

## What v1 may collect

Only low-sensitivity operational metadata through `src/services/posthogCapture.ts`. Event names
must come from its fixed allowlist; runtime-provided names are rejected. The detailed v1 funnel,
its eight original event names, and the allowed finite enum values live in
`context/decisions/030-posthog-v1-taxonomy-and-identity-alignment.md`; `src/services/posthogEvents.ts`
is the authority for the current thirteen.

GOO-776 cut the properties to product metadata (decision 034): `source` enums, and on purchase
events `product_id` and `period` only. Every value is a string from a closed enum; no booleans,
numbers, account state or durations.

GOO-1102 added five onboarding events (decision 039), to see where people stop:

| Event | Fires | Properties |
|---|---|---|
| `onboarding_step_viewed` | each showing of a step, Back included | `step` |
| `onboarding_step_completed` | each step answered and moved on from | `step` |
| `onboarding_skipped` | Skip ends onboarding (offered only after both consent cards) | `at_step` |
| `onboarding_permission_result` | each answer on the permissions step | `permission`: `microphone` \| `notifications` \| `app_lock`; `result`: `granted` \| `denied` \| `unavailable` \| `failed` \| `dismissed` |
| `onboarding_exited` | the app goes to the background on a step, except while onboarding's own permission prompt is open (Android reports that dialog as a background) | `at_step` |

`step` and `at_step` name the step's place in the flow (`welcome`, `collection_consent`,
`analytics_consent`, `ifs_intro`, `how_it_works`, `permissions`, `first_part`, `focus`,
`first_recording`), never what was picked on it. The analytics card is the third step, so nothing
about Welcome or the cloud card is sent the first time through: the gate drops it.

The allowlist is deliberate. Adding a new property key is a code change, not a dashboard edit, and
adding an event is a new analytics disclosure version (decision 039).

## Analytics consent (GOO-776)

Nothing reaches PostHog without analytics consent. With none recorded, no client is built and
nothing is queued. Consent is the account's own live `analytics` row in the consent ledger for the
disclosure version this build shows (`ANALYTICS_CONSENT_VERSION`, 2026-10-14 since GOO-1102). A
grant of an earlier text does not count: the app asks once more (strict re-consent, decision 039). A withdrawal or decline opts out, resets and empties the SDK's queues,
building the client opted out for that alone if this process had none. An unreadable ledger only
pauses capture. `before_send` drops everything but the funnel and identity events, strips person
properties, `$ip` and device fields. `context/decisions/034-posthog-funnel-instrumentation-and-analytics-consent-gate.md`
has the details.

## Identity and deletion (GOO-867)

- PostHog never receives the journal uid. It identifies by the account's random
  `profiles.analytics_id`, which `src/services/analyticsIdentity.ts` gets from the
  `analytics_identity()` RPC. RevenueCat keeps the uid.
- GeoIP enrichment is off in the SDK (`disableGeoip: true`, asserted).
- Deleting an account flushes and resets PostHog first, and empties the SDK's send queues, which
  `reset()` keeps. The server then registers the PostHog person and the RevenueCat customer for
  the worker's deletion drain.

`context/decisions/032-posthog-pseudonymous-identity-and-vendor-erasure.md` has the details,
including the owner settings that must be live before any build ships `EXPO_PUBLIC_POSTHOG_*`.

## What v1 must not collect

No journal content or content-derived payloads:

- no transcript text
- no entry titles, summaries, reflections, prompts or bodies
- no part, mention or insight names
- no arrays or nested objects copied from content screens
- no session replay

The only capture helper refuses forbidden keys, drops unknown values, and rejects event names
outside the allowlist before they can reach the SDK.

## ATT / privacy-label implications

GOO-773 does **not** add an ATT prompt or IDFA use. This ticket keeps replay off and uses only
explicit app-driven capture. App Store Connect privacy-label review and any related policy updates
remain sibling work in GOO-778.
