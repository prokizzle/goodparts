# 032 — PostHog identifies by a random analytics id; account deletion erases the PostHog person and the RevenueCat customer

**Status:** decided (GOO-867), 2026-10-01. Supersedes 030 §3 for PostHog; RevenueCat is unchanged.
Amended 2026-10-09 by GOO-1017: one analytics id per app (§1a).
**Related:** 007 (RevenueCat), 029 (PostHog privacy guardrails), 030 (taxonomy and identity),
GOO-666 (processor contracts, findings E7, E8, E12), GOO-670 (deletion register), GOO-764

## Context

030 §3 made PostHog's `distinct_id` the RevenueCat `app_user_id`, which is the journal uid. GOO-666
found three problems with that, and with deletion:

1. **The uid joins across vendors.** RevenueCat holds the uid, and for web billing the email.
   A PostHog dataset keyed by the same uid joins straight to an email address. For a
   consumer-health app that is the identifier we least want to hand two vendors.
2. **GeoIP was on.** `disableGeoip` was never set, and the SDK default (`@posthog/core` 1.55.2) is
   `false`, so PostHog would enrich every event with a location derived from the device IP.
3. **Deletion stopped at our database.** `delete_account` removed the account and registered
   Storage and AssemblyAI residue, but nothing deleted the PostHog person or the RevenueCat
   customer. PostHog keeps data for up to seven years by default.

No build ships `EXPO_PUBLIC_POSTHOG_*` yet, so the identity can change without migrating anyone.

## Decision

### 1. PostHog's distinct id is `profiles.analytics_id`

- Each profile carries `analytics_id uuid not null default gen_random_uuid()`
  (`20261001000004_vendor_erasure_on_account_delete.sql`).
- The app gets its own through `analytics_identity()`. That RPC is SECURITY DEFINER, pinned with
  `assert_expected_caller`, and creates the profile if it is missing.
- `src/services/analyticsIdentity.ts` caches the id per uid. `src/services/posthog.ts` maps
  uid → analytics id inside a serial queue before every alias or identify, so the order of the
  transitions in 030 §3 holds.
- The provider still passes the uid. The swap happens in the service.
- If the lookup fails, PostHog stays on its anonymous device id and the next sync retries. A
  reset drops any identify still waiting on a lookup.

**Why random, not an HMAC of the uid:**

- **Client-side HMAC:** the key ships in the app, so it is not secret.
- **Server-side HMAC:** needs a key nobody has set and Vault use this repo does not have yet.
  Rotating the key would orphan every id the deletion drain must delete by.

A random id has no secret to manage and still joins to the account through our own `profiles`
table, so the purchase funnel can still be joined to subscription state on our side. A vendor
cannot make that join.

### 1a. One id per app (GOO-1017, 2026-10-09)

The account is shared by GoodParts, BecomingOne, Simple Rituals and another app, and the GOO-850
decision (2026-10-08) forbids using data across apps. One id per account would join the apps'
events the day a second app adopted PostHog. So the id is per (account, app):

- GoodParts keeps `profiles.analytics_id`, unchanged. Every GoodParts person already in PostHog
  keeps its id, and nothing in the app changes.
- Each other app gets its own random id in `public.app_analytics_ids` (`user_id`, `app`,
  `analytics_id`), created on first use. Server-only: no client privilege.
- `analytics_identity()` keeps its zero-argument signature and reads the app from the token's
  `app` claim. A `goodparts` claim and no claim at all both return `profiles.analytics_id`: every
  GoodParts build before its session bind runs unbound, so old bundles are unaffected.
- Every id is erased the same way (§4): the vendor trigger registers each per-app id beside the
  GoodParts one, a claimed or erased source's per-app ids are kept in `claimed_analytics_ids`, and
  `analytics_ids_owned` counts them. The worker deletes each `posthog_person` row by its ref and
  needed no code change.
- `delete_app_data(p_app)` still leaves analytics ids alone; they go with the account.

`backend/supabase/migrations/20261009012000_analytics_id_per_app.sql`; pgTAP
`analytics_id_per_app_test.sql`.

### 2. RevenueCat keeps the uid

- `app_user_id` is the worker webhook's join key and web billing's customer id.
- Changing it would need a mapping in the worker.
- RevenueCat only receives subscription state, so a pseudonym would gain little.

### 3. GeoIP is off

`buildGoodPartsPostHogOptions` sets `disableGeoip: true`, and `assertGeoipDisabled` throws if it
is ever missing. The project-level settings are owner items (see Consequences).

### 4. Account deletion registers both vendor records; the worker erases them

A BEFORE DELETE trigger on `auth.users`, `register_vendor_erasure_on_user_delete`, writes rows to
`vendor_erasure_inbox`. It follows the `purge_pgmq_on_user_delete` pattern:

- It sees every removal path.
- It swallows its own errors, with no uid in the warning.
- It always returns `old`.

What it registers:

| Kind | Ref | When |
|---|---|---|
| `revenuecat_subscriber` | uid | Every removal except the claim handoff. The handoff is a consumed `account_merge_claims` row for `old.id`; it records the source against the destination instead (below). |
| `revenuecat_subscriber` | each `claimed_revenuecat_customers` row naming this account as destination | Every removal, on any path (GOO-881). |
| `posthog_person` | `analytics_id` | A profile exists, and the account is permanent or deleting itself. |
| `posthog_person` | each `claimed_analytics_ids` row naming this account as destination | Same condition. |
| `posthog_person_if_orphan` | `analytics_id`, and each `claimed_analytics_ids` row naming this account as destination | An anonymous account removed with no JWT and no `account_merge_claims` row for it: an operator sweep (GOO-882, `20261001000006`). |

**Swept anonymous accounts (GOO-882).** An anonymous account's analytics id may have been aliased
into an account the device later signed in to, so the person it resolves to can be a live
account's merged person. That is why `posthog_person` skips it. The conditional kind lets the
drain decide at erase time instead:

- It looks the person up (`GET /api/projects/{id}/persons/?distinct_id=`, scope `person:read`).
- An id is **owned** when it is a live `profiles.analytics_id` or a `claimed_analytics_ids` row
  (`analytics_ids_owned`, SQL so pgTAP holds the rule). The owner's own deletion will register it.
- No owned id: delete the person by its **uuid** (`bulk_delete` with `ids`), so the person
  deleted is the one inspected even if a merge lands in between.
- An owned id: settle the row as covered. `erased_at` is set, so `erased_at is null` keeps
  meaning "still owed" everywhere, and `deletion_register.settled_as = 'covered'` says nothing was
  deleted.
- No person: settled as erased; there is nothing to delete.
- More than one person, no uuid, a person without the swept id, or 100 distinct ids or more: an
  attempt is charged and nothing is deleted. Deleting a live person cannot be undone.

A 403 on the lookup (a key without `person:read`) suspends only this kind; `posthog_person`
keeps draining.

**Claimed anonymous ids.** The app aliases an anonymous analytics id into the account it signs in
to, but PostHog refuses that merge when the destination person is already identified (an account
first used on another device). The anonymous id then stays a separate person. The source cannot
register it itself: `claim_anonymous_data` deletes the source's profile, and its analytics id,
before it deletes the source user. So a BEFORE DELETE trigger on `profiles`,
`record_claimed_analytics_id`, writes the id to `claimed_analytics_ids` against the destination
when a signed-in account other than the owner deletes a profile that an unconsumed claim names.
That matches `claim_anonymous_data` and `delete_claimed_anonymous_accounts` and nothing else. The
destination's deletion then registers those ids next to its own. If the merge did happen, both ids
resolve to the same person, and deleting twice is harmless.

**Claimed RevenueCat customers (GOO-881).** The rule: a claimed source's RevenueCat customer
lives exactly as long as its destination. The app calls `Purchases.logIn(uid)` for the anonymous
uid too, and `logIn(destination)` after sign-in switches customers without aliasing them, so a
customer named by the source outlives the source. At the handoff the trigger writes
`(source uid, auth.uid())` to `claimed_revenuecat_customers`, and the destination's deletion
registers each recorded source under the destination's uid, next to its own customer. The worker
deletes a `revenuecat_subscriber` row by its `artifact_ref` alone, so it needed no change. A source
that was itself a destination hands its recorded customers and its `claimed_analytics_ids` rows on
to the new destination, so a chain of claims orphans neither a customer nor a PostHog person. A
failure to record logs its own warning, `claimed revenuecat customer not recorded`, and never
blocks the claim; nothing can rebuild a lost record afterwards.

The source is not erased at the claim, on purpose. Until a Restore on the destination transfers
it (the post-claim `syncPurchases`, decision 007), a purchase made while anonymous stays on the
source's customer, and that sync can fail. Deleting the customer then would cancel nothing at the
store and take no entitlement from the destination, whose carried access is its `profiles` copy
(GOO-765). But RevenueCat would stop tracking the orphaned receipt until a Restore. Waiting for the
destination's deletion costs nothing, because by then there is no access left to protect. Only
the erase-instead-of-merge path (`delete_claimed_anonymous_accounts`) erases a source at once,
under its own uid, as before: its claim is never consumed. Claims redeemed before
`20261001000005` kept no destination and cannot be attributed; cleaning their customers up is a
one-off operator decision, not a migration.

**Why an inbox.** Merging the migration applies it to prod within minutes; the worker that knows
the new kinds ships only when someone deploys it. The worker already running reads
`deletion_register` oldest first, 25 rows a pass, and skips unknown kinds without charging an
attempt. Vendor rows written straight into the register would fill that batch after about a dozen
deletions and stop Storage and AssemblyAI erasure until the redeploy. Only the admit functions
read the inbox, and only a worker calls them, at the start of every drain pass. They move rows
into `deletion_register` with their `recorded_at`. Deploying the worker is what turns vendor
erasure on, and no row is lost before then.

The admit is by kind (GOO-882). `admit_vendor_erasures()` moves only `posthog_person` and
`revenuecat_subscriber`, the kinds a GOO-867-era worker can erase. The current worker calls
`admit_vendor_erasure_kinds(kinds)` with the kinds it knows. A kind a later migration adds waits
in the inbox until a worker that knows it is deployed, so it can never starve an older one.

The rows land after `delete_account` counts residue, so the client's "confirmed / recorded for
erasure" copy is unchanged.

The drain in `backend/worker/src/deletion-register.ts` erases them:

- **PostHog:** `POST /api/projects/{id}/persons/bulk_delete/` with `distinct_ids` and
  `delete_events`.
- **RevenueCat:** `DELETE /v2/projects/{project_id}/customers/{uid}` with a V2 secret key
  (GOO-883). The uid is URL-encoded; the project id comes from `REVENUECAT_PROJECT_ID`. A 2xx
  means RevenueCat queued the deletion, and a 404 means the customer is already gone; both
  count as erased. (Amended 2026-10-01: this was `DELETE /v1/subscribers/{uid}`, but RevenueCat
  no longer issues v1 secret keys and refuses a v2 key on v1 paths.)

A PostHog 2xx is not enough on its own: a non-empty `deletion_errors` counts as a failure and
charges an attempt. RevenueCat failures are answered by status (GOO-883): 401/403 means the key
is wrong, so the kind stops for the rest of the process, charges no row and alerts once; 429,
423 and 5xx pause the kind for the `Retry-After` (capped at 15 minutes; a doubling backoff from
30 seconds without one) and charge one attempt; any other 4xx blocks that row at once. Neither
the response body nor the key is ever logged.

Each kind is gated on its own credentials. While a kind is unconfigured, its rows are left out of
the work query, cost no attempt and are logged once per process. Vendor rows are read only after
15 minutes, so the app's last flush and `Purchases.logOut` cannot recreate what was just deleted.
`deleteAccount()` also flushes PostHog, resets its identity and empties the SDK's persisted send
queues before `delete_account`. The queues matter: `reset()` keeps them (`@posthog/core` 1.55.2
puts `Queue`, `AiQueue`, `AiCaptureQueue` and `LogsQueue` on its keep list), so a batch the
2-second flush did not send would go out on some later flush, long after the 15-minute settle
window, and recreate the person. `posthogQueues.test.ts` checks this against the real
`PostHogCore`.

**Where else it could have run:**

- **pg_net from SQL:** no retry or confirmation bookkeeping.
- **An edge function:** none touches deletion, and it would need its own deploy.

The worker drain already has the outbox, the retry ceiling and the confirmation rule.

## Consequences

- **What "erased" means for PostHog.** PostHog deletes asynchronously. For `posthog_person`,
  `erased_at` means PostHog **accepted** the request, which is weaker than the Storage and
  AssemblyAI confirmations.
- **Deleting the RevenueCat customer cancels only a web subscription.** A RevenueCat Billing
  (web, Stripe) subscription is cancelled when the customer is deleted; an App Store or Google
  Play subscription lives at the store and keeps billing. Both delete confirmations
  (`deleteAccountCopy`) say the RevenueCat customer record is deleted, that deleting does not
  cancel an App Store or Google Play subscription while a web one is cancelled, and to cancel a
  store subscription first (GOO-891, correcting GOO-867's "does not cancel a subscription").
- **RevenueCat erasure covers one project, `projbf601b57`, and that is complete** (checked
  2026-10-01, GOO-884). The account has a second project, "GoodParts ChatGPT App"
  (`proj87df0bb5`). It creates no customers keyed by the Supabase uid:
  - Read-only RevenueCat API checks on 2026-10-01 found zero customers in `proj87df0bb5` (no
    pagination cursor at limit 100), so there are no uuid, `$RCAnonymousID` or grant-created ids.
    The project has one app, a Test Store app created 2026-08-06, and no RevenueCat Billing,
    Stripe, App Store or Play app. It has no webhook integration, and its audit log records no
    configuration change since 2026-08-01.
  - Nothing on main names `proj87df0bb5`, its app or its entitlement ("GoodParts ChatGPT App
    Pro"). Every uid-keyed customer comes from a path that goes to `projbf601b57`: the mobile
    `logIn(uid)`, web `/upgrade` (`@revenuecat/purchases-js` in
    `apps/goodparts-web/src/app/(service)/upgrade/page.tsx`, which checks the "GoodParts Pro"
    entitlement from `src/lib/subscription.ts`, an entitlement only `projbf601b57` has), and the
    worker's one webhook. Supabase edge functions do not call RevenueCat.
  - The worker erases only in `REVENUECAT_PROJECT_ID` (`backend/worker/service.yaml`,
    `revenueCatErasureFrom` in `src/config.ts`). If a surface is ever pointed at `proj87df0bb5`,
    erasure must first become a list of (project, key) pairs, or that project's customers would
    survive account deletion.
- **Outcomes:**
  - A claim handoff no longer orphans the anonymous uid's RevenueCat customer: it is recorded
    against the destination and erased with it (GOO-881, `20261001000005`).
  - An operator sweep of an anonymous account with no claim no longer keeps its PostHog person:
    the drain deletes it when nothing live owns it, and settles it as covered when something
    does (GOO-882, `20261001000006`). It needs the worker redeployed and `person:read` on the
    key; until then the rows wait in the inbox.
  - An anonymous account deleted with no JWT whose merge claim expired unconsumed (an abandoned
    sign-in) now registers `posthog_person_if_orphan` too; only a consumed claim or one still
    inside `merge_claim_ttl()` blocks it (GOO-890, folded into GOO-898's `20261002000013`).
- **Open:**
  - A server-side transfer of the source's purchase to the destination (v2
    `actions/transfer`) would also carry renewals and refunds, GOO-765's NOT COVERED list. It
    needs a key with subscription and purchase scopes and is a follow-up, not part of erasure.
    It would also remove a residue erasure leaves: deleting a source customer that still owns an
    un-transferred store subscription cancels nothing at the store, so a later renewal or
    receipt post can recreate the customer under the source uid, and nothing registers it again.
  - Residual race in `posthog_person_if_orphan`: the delete is queued at PostHog, so a swept
    device that comes back and aliases a new permanent account into the inspected person in the
    seconds between the lookup and the queued delete loses that account's fresh person too. A
    person merged away before the delete runs answers `persons_found: 0`, which settles as
    `absent`, not `erased`.
  - Do not roll the worker back past GOO-882 once it has admitted `posthog_person_if_orphan`
    rows into `deletion_register`. Older workers read that kind, skip it without charging an
    attempt, and 25 or more such rows at the head of the oldest-first batch would stop their
    Storage and AssemblyAI erasure. To roll back, first move those rows back to
    `vendor_erasure_inbox` or settle them.
  - PostHog API, checked against PostHog's source (`posthog/api/person.py`): the lookup
    `GET /api/projects/{id}/persons/?distinct_id=` needs `person:read` and returns `[]` or one
    person with up to 1000 distinct ids; `persons/bulk_delete/` takes person uuids in `ids`
    (the `uuid` field), needs `person:write`, and answers 202. Confirm with one read-only GET on
    a test person before the worker deploy.
  - The two PostHog kinds back off separately, though PostHog's rate limits are
    organisation-wide. At 25 rows a pass this stays far inside them.
- **Owner items before any build ships `EXPO_PUBLIC_POSTHOG_*`:**
  - Set the secrets: `POSTHOG_PERSONAL_API_KEY` (scopes `person:read` and `person:write` only;
    `person:read` is for the GOO-882 lookup) and
    `REVENUECAT_V2_SECRET_API_KEY` (a V2 key with `customer_information:customers:read_write`;
    GOO-883 replaced the v1 `REVENUECAT_SECRET_API_KEY`).
  - Set the worker env: `POSTHOG_PROJECT_ID`, `POSTHOG_API_HOST` and `REVENUECAT_PROJECT_ID`
    (`projbf601b57`; the worker refuses to boot with the RevenueCat key and a malformed id).
  - Add the `secretKeyRef`s to `service.yaml` and deploy the worker. Until the worker is
    deployed, vendor rows wait in `vendor_erasure_inbox`; the first drain pass of the new worker
    admits them.
  - In the PostHog project:
    - discard client IP data;
    - turn GeoIP enrichment off;
    - set the shortest retention the plan allows;
    - use identified-only person profiles;
    - confirm no RevenueCat → PostHog integration is configured.
