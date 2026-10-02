# 030 — PostHog v1 uses an eight-event funnel and the RevenueCat app user id as analytics identity

**Status:** accepted (GOO-775), 2026-09-27  
**Related:** 007 (RevenueCat), 011 (testing strategy), 029 (PostHog privacy guardrails), GOO-770, GOO-772, GOO-776

## Context

GOO-773 put `posthog-react-native` into the GoodParts binary with replay off, no autocapture, and
one allowlisted capture path. That left two unanswered questions for the next ticket:

1. **Which events exist in v1?** The app needs a bounded funnel rather than an open-ended
   "capture whatever seems useful" surface. GOO-775's locked core funnel is:
   `app_opened → onboarding_completed → first_session_started / first_session_completed →
   paywall_viewed → purchase_started / purchase_completed (+ purchase_restored)`.
2. **Which identity owns those events?** GoodParts starts on an anonymous Supabase session,
   sometimes links that session in place, and sometimes claims it into an existing account
   (GOO-770). RevenueCat already keys subscriptions by the app user id, and PostHog has to follow
   the same id through those transitions or the purchase funnel splits in two.

Hermes's metrics naming (`feeling-mindful/hermes-client-expo`, `src/lib/metrics.ts` and the Hermes
metrics taxonomy wiki) is the non-binding reference GOO-775 named. GoodParts follows the same
snake_case event style where it fits, but keeps its own stricter privacy and identity rules.

## Decision

### 1. The v1 taxonomy is exactly eight events

> **Properties amended by 034 (GOO-776).** The events stand; their properties are now product
> metadata only (`source` enums, and `product_id` / `period` on purchases), and every capture
> passes an analytics consent gate. 034 has the current table.

No extra operational events are added in this ticket. The v1 list is the core funnel only:

| Event | When it fires | Allowed properties |
|---|---|---|
| `app_opened` | When GoodParts counts an app open for the funnel. | `source` (`cold_start` \| `resume`), `isAnonymous`, `isSignedIn` |
| `onboarding_completed` | When onboarding finishes and the app is ready for a first journal session. | `isAnonymous`, `isSignedIn` |
| `first_session_started` | When the user starts their first journal session after onboarding. | `source` (`journal` \| `prompt` \| `insight`), `isAnonymous`, `isSignedIn` |
| `first_session_completed` | When that first journal session is saved or submitted successfully. | `source` (`journal` \| `prompt` \| `insight`), `durationMs`, `isAnonymous`, `isSignedIn` |
| `paywall_viewed` | When the upgrade/paywall UI becomes visible. | `source` (`trial_gate` \| `settings`), `trialState` (`trial_available` \| `trial_exhausted` \| `unknown`), `subscriptionState` (`free` \| `active` \| `grace` \| `unknown`), `isSignedIn` |
| `purchase_started` | When the user begins a RevenueCat-backed purchase from the paywall. | `source` (`paywall`), `subscriptionState` (`free` \| `active` \| `grace` \| `unknown`) |
| `purchase_completed` | When RevenueCat returns an active entitlement after a purchase. | `source` (`paywall`), `subscriptionState` (`active` \| `grace`) |
| `purchase_restored` | When RevenueCat restore returns an active entitlement. | `source` (`paywall` \| `settings`), `subscriptionState` (`active` \| `grace`) |

The code authority is `src/services/posthogEvents.ts`. GOO-776 may instrument only from this list
unless a later decision expands it.

### 2. Event properties stay finite, typed, and content-free

- GoodParts still captures only through `src/services/posthogCapture.ts`.
- Event names are allowlisted, not caller-provided.
- Property keys are event-specific, not globally "whatever is safe".
- String values are allowed only as finite enums approved in the table above.
- Booleans and numbers remain allowed where the taxonomy names them.
- Keys associated with journal content — transcript, entry, text, body, summary, reflection,
  prompt, part, mention, insight, title, audio and similar aliases — still hard-fail the capture
  attempt rather than being sent.

This keeps the privacy boundary from 029 intact while making the funnel specific enough to be
useful.

### 3. PostHog identity follows the RevenueCat app user id

> **Superseded for PostHog by 032 (GOO-867).** PostHog now identifies by the account's random
> `profiles.analytics_id`, never the uid. The transitions below still hold, applied to that id.
> RevenueCat keeps the uid.

The identity rule is: **PostHog's `distinct_id` should represent the same app user id RevenueCat is
currently using.** The current app user id is GoodParts' journal uid — anonymous at bootstrap,
permanent after a successful link or claim.

The transition rules:

- **Anonymous bootstrap:** once the journal uid exists, RevenueCat `logIn(uid)` and PostHog
  `alias(uid)` while the anonymous distinct id is current, then `identify(uid)` so future events
  use the permanent id.
- **Identity linked in place:** when Supabase `linkIdentity` upgrades the anonymous user without
  changing the uid, neither SDK resets or aliases again. The same uid remains the identity.
- **Anonymous journal claimed into an existing account:** when the uid changes, RevenueCat
  `logIn(newUid)` and PostHog `alias(newUid)` while the previous anonymous distinct id is current,
  then `identify(newUid)` so pre-claim events attach to the claimed account.
- **Sign-out / account reset:** PostHog `reset()` and RevenueCat `logOut()` run when the app drops
  back to no current uid. The next anonymous bootstrap then aligns both SDKs to the new anonymous
  uid.

The pure planning logic lives in `src/services/posthogIdentity.ts`; the live wiring is in
`src/revenuecat/provider.tsx`.

## Consequences

- GOO-776 should call the shared PostHog helpers, not the SDK directly.
- The same uid now keys analytics identity and RevenueCat webhook identity, so purchase-funnel
  analysis can join cleanly to server-side subscription state.
- Changing the event list or allowed enum values is a code review decision, not a dashboard edit.

## Alternatives Considered

- **Broader v1 taxonomy with extra auth / subscription health events.** Rejected: GOO-775 asked for
  roughly 8–12 events and locked the core funnel already reaches eight.
- **Keep string properties globally disabled.** Rejected: finite enums are useful here and still
  bounded tightly enough to stay within the privacy posture from 029.
- **Identify PostHog only after permanent sign-in.** Rejected: RevenueCat already keys the
  anonymous bootstrap to the journal uid, so delaying PostHog would make the anonymous→claimed
  path the one place the two systems disagree.

## Outcomes

- `src/services/posthogEvents.ts`, `posthogCapture.ts`, `posthogIdentity.ts`, and
  `src/revenuecat/provider.tsx` now hold one coherent taxonomy + identity model.
- The allowlist and identity transitions are covered by focused tests:
  `posthogCapture.test.ts`, `posthog.test.ts`, `posthogIdentity.test.ts`, and
  `providerIdentity.test.tsx`.
- `docs/metrics/README.md` remains the short privacy note; this decision is the detailed taxonomy
  and identity record for GOO-775.
