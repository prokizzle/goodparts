# 039 — Consent comes right after Welcome, as two unbundled cards, and onboarding steps are measured

**Status:** accepted (GOO-1102), 2026-10-14. Amends 034 §1 (the events) and §2 (which grant opens
the gate). Card copy and the 2026-10-14 analytics text wait on Nick's re-sign before merge.
**Related:** 003 (consent ledger), 023 (strict re-consent for collection), 030 (taxonomy),
034 (funnel and analytics consent gate), GOO-918, GOO-969

## Context

Since the store release (2026-10-11) about ten likely-real GoodParts accounts exist. Three granted
collection consent, none granted analytics, and seven have no consent row at all. PostHog sees one
person, the owner. Two causes:

1. Every onboarding step before the consent card (then the fourth step) had Skip, and Skip ended
   onboarding without passing the card and left no record.
2. The card bundled analytics with cloud storage, with unequal buttons ("Allow both" as the filled
   call to action, "Continue" as the outlined one). That is a deceptive-design risk under
   RCW 19.373.010(6), CGS 42-515 and EDPB guidelines 03/2022.

Every route needs opt-in: Apple 5.1.1(ii) applies even to anonymous data, as do Washington's My
Health My Data Act, the EEA and UK rules and our own public promises. Research checklist, not legal
advice.

## Decision (Nick, 2026-10-14)

### 1. Placement

The steps are `ONBOARDING_STEP_KEYS` (`src/components/onboarding/onboardingStepCopy.ts`): Welcome,
the cloud card, the analytics card, then IFS, How it works, permissions, first part, focus and the
first reflection. Skip shows only after both cards (`canSkip`); Welcome and the cards have no Skip.
No route ends onboarding without passing them.

### 2. Two cards, equal answers

- **Cloud storage and analysis** (`OnboardingCollectionConsent`): the signed collection title and
  summary with the full text behind See details (`CloudDisclosureNotice`), one line of chrome, then
  Allow and Not now. Allow records the grant as before (`saveCloudChoiceWithConsent`,
  `app_onboarding`); a failed write keeps the card with a Retry. Not now records nothing, after a
  fresh read; a grant that read finds (one that landed after the card was shown) is held instead,
  since taking it back is a withdrawal, which lives in Settings.
- **Usage analytics** (`OnboardingAnalyticsConsent`): the signed analytics text whole
  (`AnalyticsConsentChoice`), then Allow and Not now. Allow records the grant
  (`grantAnalyticsConsent`, `app_onboarding`); a slow or failed send never blocks, the grant
  queued for the next sync, but a grant storage refused keeps the card with the same Retry line as
  a failed decline, and Retry grants again. Not now records nothing when no
  grant can be in force. When one may be (in force, of an earlier text, carried in by a claim,
  still on its way, or the ledger has not answered yet), it is revoked (`declineAnalyticsConsent`)
  before the flow moves on, so a grant the card could not see yet never outlives Not now, and no
  ask after onboarding puts the question again. A decline storage cannot keep holds the card with
  the cloud card's Retry line: a grant left stored could be bound or sent later.
- Both answers share one style (`ConsentChoiceButtons`), and neither is preselected: there is no
  switch to leave on. Back to a card whose grant is in force shows it held, with a caption and a
  single Continue, never a Not now that could look like it undid the grant. A card offers no answer
  until it has read whether one is in force, and follows later answers (the consent state, the
  ledger, consent writes), so a grant read late still shows as held.

### 3. Step events (amends 034 §1)

| Event | Fires | Properties |
|---|---|---|
| `onboarding_step_viewed` | each showing of a step, Back included | `step` |
| `onboarding_step_completed` | each step answered and moved on from; the last step's three ways out, and Done | `step` |
| `onboarding_skipped` | Skip ends onboarding | `at_step` |
| `onboarding_permission_result` | each answer on the permissions step | `permission`, `result` |
| `onboarding_exited` | the app goes to the background on a step, except while onboarding's own permission prompt is open (Android reports that dialog as a background) | `at_step` |

`step` and `at_step` are the step keys; `permission` is `microphone`, `notifications` or `app_lock`;
`result` is `granted`, `denied`, `unavailable`, `failed` or `dismissed` (a backed-out biometric
prompt). Closed enums only: no free text, no part names, no focus values. The events go through
`trackFunnel`, so 034's gate holds: nothing is sent before the analytics card is answered Allow,
and nothing is queued for later. `before_send` derives its allowlist from the taxonomy, so the new
events and keys pass it and nothing else does.

### 4. A new analytics text, and strict re-consent (amends 034 §2)

The analytics disclosure has to name what the app sends, so version 2026-10-14 adds the onboarding
events to the 2026-10-08 text; every other sentence is unchanged. A migration seeds 2026-10-14 and
retires 2026-10-08 for new grants; 2026-10-08 stays registered with its hash, so grants made under
it stay verifiable.

The gate now counts only a grant of `ANALYTICS_CONSENT_VERSION` (`gatedAnalyticsVersions`). Before,
it counted any registered version. A 2026-10-08 grant attested words that did not name the step
events, so counting it would send events the person was never told about. This matches decision 023
for collection.

An account whose live grant is of an earlier text is asked once more (`analyticsRegrantAskDue`),
through the same sheet as the ask after a claim (`AnalyticsClaimPrompt`), after onboarding only.
Allow records a 2026-10-14 grant. Not now, or a dismissal, revokes the earlier grant, which no longer
counts anyway, so the ask is settled for the account on every device. A claim ask, when both are due,
comes first. A live earlier grant reads `none`, not `withdrawn`, even beside an older revoked row, so
someone who opted in, out and in again is still asked.

A grant of 2026-10-08 still unsent on the device is dropped, never sent
(`withoutOutdatedAnalyticsGrants`): it attested the old words, and grant_consent refuses it once that
text retires, so kept it would be resent forever and read as On while nothing was sent. An own
revoke it waited behind stays, as the answer.

## Consequences

- Drop-off before the analytics card is not visible in PostHog. That is the gate working. The
  ledger still shows how many accounts recorded a collection answer.
- People who say Not now to analytics send nothing, so the step events describe consenters only.
- Ships as an OTA: no package or lockfile change, and the fingerprint is unchanged.
- Deploy order follows the migration's header. A new bundle before the migration lands keeps its
  grant and resends it. An old bundle after it keeps sending under its 2026-10-08 grant, whose text
  matches what that bundle sends.
- goodparts.ai's subprocessor list and the account-and-devices help page quote the new events and
  the new card copy.

## Alternatives considered

- **Keep one card, make the buttons equal.** Rejected: a single answer for two consents is still
  bundling, and the cloud consent is the one the app needs to work.
- **Keep counting 2026-10-08 grants.** Rejected: it would send events the signed text does not name.
- **Send the step events before consent, then drop them at PostHog.** Rejected: 034 rejected any
  queue held about someone who has not said yes.
- **Leave Skip on Welcome but route it to the cards.** Rejected: a Skip that does not skip is a
  dark pattern of its own. Removing it says what happens.
