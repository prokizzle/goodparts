# Feature: Subscription and Trial

## What

GoodParts is free to try and paid after that. Every user gets five free entries, on iPhone and
on Android; then the upgrade screen offers the store's 3-day trial on the Annual plan: the App
Store's on iPhone (goodparts-7sf) and Google Play's on Android (goodparts-91h)
([decision 042](../decisions/042-ios-store-trial-replaces-free-entries.md) and its amendments).
From 2026-10-30 to 2026-11-04 the trial replaced the free entries and the upgrade screen opened on
the first record tap; almost no new user got past it, so the entries came back (goodparts-npww).

**The free entries.** A user without GoodParts Pro records five entries. With one left, and once
they are used, home and the entry page show the approved free-entry notices, and the upgrade
screen names the parts those entries found. The record tap after the fifth entry opens it.

**The store trial.** A store trial counts as GoodParts Pro. When the store offers this account the free
3-day period on Annual, the screen says so: its subheadline, a line under the Annual price, a
"Start free trial" button on Annual, and billing terms that name the trial's length, plan, price
after it, renewal and where to cancel, in the words of that store. When the store does not, or
cannot say, the screen is the same as without a trial. On iPhone the store is asked whether this
Apple ID is eligible; on Android, Google Play hands the app only the offers this account can
have, and the trial shows when the option the purchase will buy starts with it.

**The gate.** Tapping record without GoodParts Pro, the five free entries used, does not start a take — the upgrade screen
appears instead. The check runs *before* the microphone opens, so a blocked user never records
audio that will be refused. If the check fails open (RevenueCat unsettled or failed, catalog
unavailable, entitlement not yet read, paywall switch off) and the server refuses the entry for
having no free entries left, the upgrade screen appears at that point instead. The gate is checked
ahead of any other recording prompt, so a blocked user always sees the upgrade screen rather
than some other dialog.

**Plans.** Two purchase options are offered: monthly and annual. Prices are shown in
the user's local currency as supplied by the store, and the purchase button reads
"Subscribe", or "Start free trial" on Annual when the iPhone trial is offered.

There is no lifetime purchase. The store catalog has never contained one, and the
marketing site no longer offers one (GOO-574). `paywallCopy` still maps a LIFETIME
product to "Lifetime" / "Get Lifetime" so that a non-renewing purchase could never be
described as a subscription — that mapping is a guard against a product appearing, not
evidence that one does.

**What a subscriber gets.** The upgrade screen states the offer as unlimited voice
entries, advanced IFS analysis, the full parts map, historical insights, and priority
support. The only limit the app itself enforces is the free-entry count: once
subscribed, recording and analysis are no longer gated. A separate per-day submission
limit exists on the server as an abuse control; the app treats reaching it as an
expected outcome to be shown to the user, not as an error to report.

**Restore.** A user who already bought on another device, or who reinstalled, can
restore their purchase from either the upgrade screen or Settings. Restore reports
honestly: if no active purchase is found it says so rather than implying success.

**Status and management.** Settings shows the current plan, the renewal date (or
"Lifetime" for the one-time purchase), and an "Active" badge while the entitlement is
live. A free user sees "Upgrade to unlock everything" and a Free badge on their
profile card; a subscriber sees a Plus badge. Tapping the subscription row opens the
store's own subscription management for a subscriber and the upgrade screen for
everyone else.

**Required disclosures.** The upgrade screen states that payment is charged to the
user's store account and that a subscription renews automatically unless cancelled at
least 24 hours before the period ends. It links to the privacy policy and the terms of
use.

**Degraded states.** If plans cannot be loaded, the upgrade screen says so and offers
a retry rather than showing an empty screen or a dead button. If purchasing is
unavailable entirely, it says purchases aren't available right now. A purchase the
user cancels themselves is not reported as a failure.

**Account changes and purchase readiness (GOO-1061).** Before a purchase, the store customer must
be the signed-in account: logged in as that account, or logged out for a session with no account.
When the store's SDK already holds an anonymous customer, it refuses to log that customer out.
Nothing is identified, so the logout's goal already holds, and the app treats the refusal as a
completed logout. Sign-in then attaches the account as usual and a purchase can go ahead. The
refusal is not reported as an error and is not retried. Any other logout failure is still
reported and retried, and purchases stay unavailable until the store customer matches the
account.

**Paywall kill switch (GOO-1019).** While the server's `paywall` switch is off, the trial gate
is skipped: no account sees the upgrade screen at record, and the server admits entries past
the trial too. It lets everyone keep journaling while the paywall or the store is broken. The
daily cap still applies. The app uses the last switches it read; with none read yet, the
paywall counts as on ([decision 034](../../../../backend/context/decisions/034-server-side-kill-switches.md)).

## Why

Analysis of an entry costs money on every submission, so an unlimited free tier is not
viable. Five entries is enough for a new user to see the app do its actual job —
transcribe a spoken entry, name the parts in it, and produce an insight — before being
asked to pay. Gating on entries rather than on time means the trial is spent on use,
not on the calendar; a user who journals once a month still gets the full trial.

Gating before the microphone opens rather than after submission avoids the worst
outcome: a user speaks a real, personal entry and is then told it cannot be kept.

Subscription revenue is the only revenue. The app carries no ads and sells no data,
which is stated to the user directly in the privacy screen — that promise is only
credible if the paid tier works.

## Acceptance Criteria

- On iPhone and on Android, a user with no subscription records five entries, then sees the
  upgrade screen on the next record tap, and no recording starts.
- On iPhone, the trial's words show only when the annual product carries one free 3-day intro
  period and the store says this Apple ID is eligible; otherwise the screen reads as without a
  trial.
- On Android, the trial's words show only when the option Google Play will sell for Annual
  starts with one free 3-day phase; otherwise the screen reads as without a trial. The billing
  terms then name Google Play, not a 24-hour rule.
- Both platforms show the "one free entry left" notice, the "last free entry" notice and the
  parts reveal on the upgrade screen.
- A subscriber is never blocked by the entry count, whatever that count is.
- While the `paywall` kill switch is off, no account is blocked by the entry count, and a
  submission is not refused for having no free entries left.
- If the entry count check passes locally but the submission is refused for having no
  free entries left, the upgrade screen is shown.
- The upgrade screen offers monthly and annual purchase options with local prices.
- If a non-renewing product ever appears in an offering, its button never reads
  "Subscribe".
- Restoring with no active purchase reports that none was found; restoring with an
  active purchase unlocks the app and closes the upgrade screen.
- Settings shows the active plan and its renewal date, or "Lifetime" where there is no
  expiry.
- A free user's profile card reads "Free"; a subscriber's reads "Plus".
- A subscriber tapping the subscription row reaches store subscription management; if
  that cannot be opened, they are told where to manage it instead.
- Renewal and billing terms and links to the privacy policy and terms of use are
  present on the upgrade screen.
- When plans fail to load, the user gets an explanation and a retry control.
- Cancelling a purchase mid-flow produces no error message.
- When the store SDK refuses to log out an already-anonymous customer, the logout counts as
  done: sign-in and a following purchase both proceed, and nothing is reported or retried.

## Related

- [007 — IAP via RevenueCat](../decisions/007-iap-revenuecat.md) — how purchases,
  entitlements, and restore are implemented.
- [Voice journaling](feature-voice-journaling.md) — the surface the trial gate sits in
  front of.
- [Insights](feature-insights.md) — part of what the paid tier is sold on.
- [IFS parts](feature-ifs-parts.md) — the parts map named in the offer.
- [Onboarding](feature-onboarding.md) — where a new user's first free entries begin.
- [Backend decision 034: Server-side kill switches](../../../../backend/context/decisions/034-server-side-kill-switches.md) — what turning
  the paywall off means.

## Status

- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active
- **Note**: Documented from existing implementation
