# 042 — On iPhone, a 3-day App Store trial replaces the five free entries

**Status:** Accepted 2026-10-30 (goodparts-7sf, epic goodparts-ei2, plan items T4, T5, T6, T10).
Extended to Android 2026-11-01 (goodparts-91h, plan item T3); see the second amendment.
**Amended 2026-11-04 (goodparts-npww):** the five free entries are back on iOS and Android, before
the paywall and its 3-day trial; see the third amendment. The trial no longer replaces them.
Nick decided each point below and approved every string on 2026-10-30.
**Related:** decision 007 (IAP via RevenueCat), backend decision 034 (server-side kill switches),
goodparts-9yw (Android cannot sell yet), goodparts-x37 (the App Store intro offer),
goodparts-tt3 (the marketing site's copy).

## Context

GoodParts 1.0.3 gives every user five free entries, then gates recording on GoodParts Pro. The
count lives in `src/data/trial.ts` (`TRIAL_LIMIT = 5`) and on the server
(`c_trial_limit := 5`, refusing with `trial_exhausted`).

GoodParts 1.0.4 moves iPhone to the App Store's own free trial: 3 days of Pro on the Annual
plan, as an introductory offer on `com.feelingmindful.goodparts.annual` (goodparts-x37). Android
cannot sell at all until Play's base plans open to new subscribers (goodparts-9yw), so a trial
there would gate users on something they cannot buy.

## Decision

- **iOS only.** `usesStoreTrial(os)` is true on iOS. There, recording needs an active
  entitlement, and a store trial is one. The free-entry count is not read.
- **Android is unchanged**, byte for byte: five free entries, the "one free entry left" notice on
  home, the "last free entry" notice on the entry page, the parts reveal on the paywall, and
  `SAVE_GATE_MESSAGE`.
- **The paywall shows on the first record tap** for an iPhone user with no entitlement.
- **The trial is on Annual only.** Monthly has none.
- **The trial's words show only when the store will apply it.** `readAnnualTrialOffer`
  (`src/revenuecat/annualTrialOffer.ts`) needs both:
  - the annual product's `introPrice` is exactly one free period of 3 days; and
  - `checkTrialOrIntroductoryPriceEligibility` returns ELIGIBLE for this Apple ID.
  Anything else (no offer yet, an offer of another shape, a used trial, an unknown status, a
  failed check) shows today's paywall: "Subscribe" and today's billing terms. The paywall never
  promises a trial the store would not apply.
- **3.1.2 disclosure.** With the trial, the billing terms name its length, the plan, the price
  charged when it ends, the renewal, and where to cancel (`paywallBillingTerms`).
- **The iOS save-gate message** is `STORE_TRIAL_SAVE_GATE_MESSAGE`. It says "subscribe", not
  "start your free trial": eligibility is unknown when a save fails, and the paywall offers the
  trial itself when it applies.
- **The reveal and both notices are retired on iOS** (`trialMoment` returns `none`,
  `trialReveal` returns generic). They describe a count iOS no longer has.
- **Fail-open is kept.** No block while RevenueCat is unsettled, on a provider error, when the
  catalog is known unavailable, or while the `paywall` kill switch is off. iOS also fails open
  while RevenueCat holds no customer info for the account (identification pending or failed after
  bootstrap), because `isPro` then reads false whatever the account owns. An iPhone user can
  then record until the server's limit refuses them.
- **The server limit stays 5.** It is the backstop for the fail-open cases above, on both
  platforms. No migration.
- **No grandfathering.** An iPhone user with free entries left on 1.0.3 meets the paywall on
  1.0.4's first record tap.

## Analytics

`paywall_viewed{source:'trial_gate'}` keeps its name and meaning: the record tap that hit the
gate. No property was added. A `period_type` on `purchase_completed` would change what the
subprocessor list says is collected, which is copy Nick has not approved. Trial starts and
conversions come from RevenueCat's charts instead.

## Rollout

- `src/` only, so OTA-safe. Fingerprints are unchanged: iOS
  `c7099a3c508e846b05ba821665921333675aa48a`, Android `bdf17d66ce6439f9393755867ba07411aff3ca43`.
  That runtime is TestFlight 1.0.4 (builds 107 and 108). Live 1.0.3 (iOS build 106, Android
  `versionCode` 20) is on another runtime and does not receive the OTA.
- The intro offer (goodparts-x37) was planned to go live with this paywall's release. It went live
  first, by Nick's choice; see the amendment below.
- The site's copy waits for the release. The billing help article (its own goodparts-web PR) and
  the marketing pages (goodparts-tt3) merge after App Review approves 1.0.4, so goodparts.ai never
  describes a trial the shipped App Store build does not have.

## Alternatives considered

- **A trial on both platforms.** Rejected: Android cannot sell yet.
- **Keep the five entries on iOS and offer the trial after them.** Not taken: Nick chose the
  paywall on the first record tap.
- **Show the trial copy whenever the offer exists, without the eligibility check.** Rejected: an
  Apple ID that already had a trial would be promised one and charged at once.
- **Fail closed on an outage.** Not taken: Nick approved fail-open. Failing closed would stop
  every free iPhone user from journaling while RevenueCat is down.

### Amendment: the intro offer went live before 1.0.4 (goodparts-7sf), 2026-10-31

The intro offer was created on 2026-10-31 at about 01:00 UTC (ASC startDate 2026-10-30), before
1.0.4 shipped, so TestFlight build 109 could be device-tested on the trial path. Nick chose this
explicitly, after seeing the gap it opens:

- Until 1.0.4 is live, a new Annual buyer on iOS 1.0.3 gets the 3-day trial. Apple's purchase
  sheet states it; the 1.0.3 paywall does not, because only 1.0.4's paywall carries the trial
  terms.
- There were no subscribers when it was created.

The offer is a free trial of 3 days, one period, on the annual product only (App Store id
6761342267), in every territory. That is the one shape `readAnnualTrialOffer` accepts. The rest
of this decision is unchanged.

### Amendment: Android joins, on Google Play's own trial (goodparts-91h), 2026-11-01

Play's base plans opened to new subscribers (goodparts-9yw), and on 2026-10-31 Nick made the
offer `free-trial-3d` Active on `goodparts_pro` / `annual`: one phase, 3 days free, eligibility
"new customer acquisition", no tags. With that, the reason for "iOS only" is gone, and plan item
T3 of goodparts-ei2 applies:

- `usesStoreTrial(os)` is true on Android as well. The Android points above ("Android is
  unchanged") no longer hold: the paywall shows on the first record tap, the free-entry count is
  not read, the reveal and both notices are retired there too, and the save-gate copy is
  `STORE_TRIAL_SAVE_GATE_MESSAGE` and `LETTER_COPY.failedStoreTrialGate`. Only a platform with no
  store (web) still counts entries.
- **The trial's words show only when the store will apply it**, as on iOS, by Play's own
  mechanism rather than an eligibility call. Google Play returns only the offers this account is
  eligible for, and RevenueCat's `purchasePackage` buys the product's `defaultOption`, the option
  with the longest free trial. `androidAnnualTrialCandidate` offers the trial exactly when that
  default option is an offer whose free phase is one free `P3D` cycle, and reads the after-trial
  price from its full-price phase (the product's `priceString` reports the default option on
  Play). `checkTrialOrIntroductoryPriceEligibility` is not called: RevenueCat's guide says it
  "will not return a valid eligibility on Android".
- **Billing terms** get a Google Play twin of the 3.1.2 clause: Google Play account, cancel in
  Google Play, no 24-hour rule (Play has none), approved by Nick on 2026-11-01. The other trial
  strings are the approved iOS ones, reused as they are.
- Fail-open, the server limit of 5 and no grandfathering apply as above. `src/` only; the
  fingerprints above are unchanged.

### Amendment: five free entries come back, before the trial (goodparts-npww), 2026-11-04

A funnel trace on 2026-11-04 covered every signup since 2026-10-11: 58 signups, 37 consents, 2
strangers who ever saved an entry, 0 subscriptions. With the paywall on the first record tap, a
new user had to start a store trial before seeing one reflection or one part, and almost nobody
did. Nick delegated the call on 2026-11-04; the coordinator decided:

- **Five free entries on every platform, then the paywall.** `usesStoreTrial` is gone.
  `shouldBlockRecordingForTrial` counts entries everywhere, as it did before this decision: no
  block until `trialEntriesUsed` reaches `TRIAL_LIMIT` (5).
- **The paywall keeps the 3-day trial on Annual.** `readAnnualTrialOffer` and the trial's billing
  terms are unchanged, so the paywall a user meets after the fifth entry offers the trial wherever
  the store will apply it.
- **The approved free-entry copy returns:** the "one free entry left" notice on home, the "last
  free entry" notice on the entry page, the parts reveal on the paywall and `SAVE_GATE_MESSAGE`,
  on both platforms, for typed letters too. No new strings. `STORE_TRIAL_SAVE_GATE_MESSAGE` and
  `LETTER_COPY.failedStoreTrialGate` are retired with the branch that used them.
- **An unread entitlement still fails open** (`entitlementKnown`), now on every platform: a
  subscriber past the five entries is never sent to the paywall while RevenueCat identifies them.
- **The server limit was 5 throughout**, so no migration. Cost is about $0.025 an entry, about
  $0.13 a free user.
- **No grandfathering either way.** An account that used entries under the old model keeps its
  server count: one with fewer than five recorded has the rest to use.
- `src/` only, so OTA-safe. Fingerprints are unchanged (iOS 226 sources, Android 181).

