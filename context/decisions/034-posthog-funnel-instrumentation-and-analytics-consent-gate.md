# 034 — The funnel is instrumented behind an analytics consent gate, with product-only properties

**Status:** accepted (GOO-776), 2026-10-02. Amends 030 §1 and §2 (the properties). Amended by 039
(GOO-1102): five onboarding step events, and the gate counts only a grant of the text this build shows.
**Related:** 003 (consent ledger, GOO-893), 029 (PostHog privacy guardrails), 030 (taxonomy),
032 (pseudonymous identity), GOO-772, GOO-774, GOO-775

## Context

GOO-776 wires the eight funnel events 030 named. GoodParts is close to a mental-health app, so
under Washington's My Health My Data Act and the FTC's Health Breach Notification Rule even
`app_opened` sent to PostHog can count as consumer health data. Three things in the code as it
stood did not fit that:

1. 030 gave events account properties (`isAnonymous`, `isSignedIn`, `trialState`,
   `subscriptionState`) and `durationMs`. The purchase rule for GOO-776 allows only `product_id`
   and `period`.
2. No `analytics` consent existed. The ledger's kinds are `collection`, `sharing` and
   `sms_verification` (`backend/supabase/migrations/20261002000001_consent_ledger.sql`), and
   `consent-disclosures.json` has no analytics disclosure.
3. The PostHog client was built at cold start. Feature flags, remote config and `reset()` each
   call PostHog with the distinct id, whether or not anything is captured.

## Decision

### 1. Properties are product metadata only (amends 030 §1)

| Event | Fires | Properties |
|---|---|---|
| `app_opened` | `cold_start` once per JS process, at the first moment it can be sent (consent and the identify both landed); `resume` on each background → active | `source`: `cold_start` \| `resume` |
| `onboarding_completed` | once per install, after onboarding is marked complete | none |
| `first_session_started` | once per install, when the first take starts recording | `source`: `journal` \| `prompt` \| `insight` |
| `first_session_completed` | once per install, on the first save after that start | `source`: as started |
| `paywall_viewed` | once per showing | `source`: `trial_gate` \| `settings` \| `upgrade_button` |
| `purchase_started` | each purchase that passes the provider's preflight checks, just before the SDK call | `product_id`, `period` |
| `purchase_completed` | that purchase resolving with GoodParts Pro active; never on cancel or error | `product_id`, `period` |
| `purchase_restored` | a restore (paywall or Settings) resolving with GoodParts Pro active | `product_id`, `period` |

`product_id` is `com.feelingmindful.goodparts.annual`, `com.feelingmindful.goodparts.monthly`
(App Store), `goodparts_pro.annual`, `goodparts_pro.monthly` (Play's `goodparts_pro:<base plan>`,
its `:` reported as `.`; goodparts-9yw) or `other`; `period` is `annual`, `monthly` or `other`. No price, currency, receipt or transaction.

`isAnonymous`, `isSignedIn`, `trialState` and `subscriptionState` are dropped: they describe the
account, not the product. `durationMs` is dropped: how long someone journaled is behavioural data.
Every value is a string from a closed enum. `upgrade_button` is new: the top bar's Pro button
opens the same paywall, and calling that `trial_gate` would mislabel it.

**Source mapping.** A reflection on an insight is `insight`; a take on a prompt card (a server
prompt or a local one) is `prompt`; everything else is `journal`, including reflections on a
part, a mention or an entry.

**First session.** Per install, because onboarding is per install (030: "first journal session
after onboarding"). If the account already has entries, or the server has counted any, when its
first take on this install starts, both flags are set and nothing is sent, so an OTA does not
report an existing user's next session as their first. A take that starts before the journal has
loaded (`loadsApplied` still 0, which includes a failed first load) claims nothing: the store's
empty defaults say nothing about the account, so the next take decides. The completion is the first save after the
counted start. It is not tied to that take's job, so a take started second but saved first would
complete it.

**Once-flags record the moment, consent or not.** Otherwise someone who consents later would
have a later session reported as their first.

### 2. Every capture passes an analytics consent gate

`src/services/analyticsConsentState.ts` (pure) derives `none | granted | declined | withdrawn`:

- `granted`: the account's own live `analytics` row for `goodparts` (not carried from a claimed
  journal), for a version registered in `consent-disclosures.json`, with no processing withdrawal.
- `withdrawn`: any active processing withdrawal, either scope, or a revoked analytics row with no
  live one. A withdrawal of anything stops analytics too.
- `declined`: a device-local setter the future consent UI will call. Nothing calls it yet.
- `none`: anything else, including every case today: no analytics disclosure is registered.

`consentLedger.restore()` feeds it on every account change and foreground. A withdrawal made on
this device (Privacy & data, either scope) closes the gate at once
(`noteAnalyticsProcessingWithdrawn`), then re-reads the ledger. Sign-out goes through
`syncConsentLedger(null)`, which also clears the foreground watch's account, so a foreground
after sign-out never reads the departed account's ledger again. An account change
drops to `none` before the ledger is read; an unreadable ledger is `none`, not the last answer.
That `none` is marked transient: the ledger was asked for the same account and did not answer.

What each state does (`src/services/posthog.ts`). Each state reaches PostHog with the account it
belongs to:

- `none`: **no PostHog client is built.** No network, nothing queued.
- `granted`: build the client, `optIn()`, then identify the current account, but only if the
  consent is that account's. A grant for account B while the provider still follows account A
  identifies nobody until the provider moves to B.
- A transient `none` (unreadable ledger, same account): pause. `optOut()` only. The identity and
  the queue stay, because they hold only what consent allowed and nothing says it was taken back.
  An offline foreground therefore does not discard the events captured just before it. The next
  answer decides: a grant opts back in, a withdrawal purges.
- `withdrawn` / `declined`, or a non-transient `none` once a client exists: `optOut()`, `reset()`,
  and empty the persisted send queues that `reset()` keeps.
- `withdrawn` / `declined` in a process that never built a client: an earlier, granted process
  may have left a queue and an identity in the SDK's storage, and a later grant would load and
  send them. The client is built opted out only to empty both, after the SDK has loaded its
  storage (an earlier write would be overwritten by the load) and ahead of any identify.
- Re-grant: `optIn()` and identify again.
- A grant that arrives before RootLayout's `configurePostHog()` still builds the client: it
  configures from the process env itself.

Nothing is captured until the account's identify has landed, so no event is ever filed under the
anonymous id. Events are never held back to send later: `trackFunnel` drops an event when consent
is not `granted`. `cold_start` waits in memory only for this process, and it waits for captures to
open (`onPostHogCaptureOpen`: consent granted and the identify landed), not for the consent
change. The ledger's grant and the RevenueCat provider's identify race at cold start; a grant that
lands first would otherwise have spent the once-guard on a capture the gate refused.

`reset()` clears the SDK's persisted opt state, which then falls back to `defaultOptIn: false`.
The client therefore re-asserts the opt state after every reset, including the one inside a
plain identify, or the `$identify` that follows would be dropped.

### 3. The SDK config (asserted by `assertConsentGated`)

`defaultOptIn: false`, `personProfiles: 'identified_only'`, `setDefaultPersonProperties: false`,
`preloadFeatureFlags: false`, `disableRemoteFeatureFlags: true`, `disableRemoteConfig: true`,
`disableSurveys: true`, `errorTracking.autocapture: false`, `capturePushNotificationOpened: false`,
plus 029/032's replay off, lifecycle off and `disableGeoip: true`.

`customAppProperties` keeps only `$os_name` and `$app_version`. The `before_send` hook
(`src/services/posthogBeforeSend.ts`, pure) drops every event but the eight and the SDK's
`$identify` / `$create_alias`, strips `$set` and `$set_once`, and keeps only the event's own keys
plus `token`, `distinct_id`, `$lib`, `$lib_version`, `$process_person_profile`, `$geoip_disable`,
`$os_name`, `$app_version` (and `$anon_distinct_id` / `alias` on the identity events). `$ip`, the
device name and model, locale, timezone and session id never leave. Discarding the client IP at
ingestion stays an owner setting (032).

`disableRemoteFeatureFlags` goes past the design's `preloadFeatureFlags: false`: `reset()` and
`identify()` reload flags unless remote flags are off, and that request is not opt-out gated.

### 4. Content checks

`posthogCapture.ts` refuses a key on its own fragment list or the Sentry scrubber's content
denylist (`isContentKey`), and drops any value that is not a string from its key's enum.

## Consequences

- Production captures nothing until an analytics disclosure is registered, which needs disclosure
  text and UI from Nick and a backend migration widening the ledger's kind check.
- That consent UI has to re-derive consent right after recording a grant (`syncConsentLedger(uid)`,
  or `applyLedgerAnalyticsConsent` with the grant's receipt), before onboarding completes.
  Otherwise the gate opens only at the next foreground, and `onboarding_completed` and
  `first_session_started`, whose once-flags are claimed consent or not, are lost for good.
- Stripping `$ip` in `before_send` does not stop PostHog from reading the IP off the request, so
  032's owner setting to discard the client IP at the project is load-bearing.
- GOO-774 (flags) has to bring consent with it: flags are off at the source now.
- Live verification in PostHog project 631857 needs the EAS env keys and 032's owner settings.

## Alternatives considered

- **Keep 030's properties.** Rejected: account state and durations are not product metadata.
- **Queue events until consent.** Rejected: a queue is data held about someone who has not said
  yes, and it would send their past on a later grant.
- **Build the client at cold start, opted out.** Rejected: construction alone schedules flag and
  config traffic; no client is the only state with no network. The one exception is a withdrawal
  or decline, where the client is built opted out to purge what an earlier process persisted.
- **Purge on an unreadable ledger too.** Rejected: offline is exactly when the SDK still holds
  unsent, consented events, and every failed read would force a fresh reset and identify.
