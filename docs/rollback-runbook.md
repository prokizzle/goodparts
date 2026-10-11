# Rollback runbook: OTA, store build, worker, migrations, auth hook

What to do when something that just shipped is bad. Every command in §1, §2 and §4 was checked against the
CLI help on 2026-10-02 (eas-cli 24.10.0, the `asc` CLI) and against
the real production state that day; none was run as a rollback. Each section says how to confirm the
rollback took effect, because "the command succeeded" and "users are back on good code" are
different facts here (GOO-555 and the 2026-10-02 Play managed-publishing incident both showed it).
§3 was rewritten on 2026-10-07 (GOO-999) after the worker moved from Cloud Run to AWS EC2
(GOO-945). Its commands come from `backend/worker/aws/README.md`, `backend/worker/deploy.sh` and
`backend/worker/aws/deploy.mjs`;
none was run as a rollback.

Rollback is a production change. Nick decides, in his own session, before any of these runs.

| What broke | Fastest safe move | Then |
|---|---|---|
| A GoodParts OTA (JS) | `eas update:rollback <bad group>` per platform (§1) | Revert the commit on `main` before anything else merges |
| A store build (native) | Pause the rollout (§2); fix by OTA if the bug is JS | New build with a higher build number / versionCode |
| The worker (AWS EC2) | `./worker/deploy.sh --image <previous ECR image>` (§3) | Fix forward with a normal `./worker/deploy.sh` |
| A migration | No rollback: write a forward fix (§4) | Database restore only as a last resort |
| The custom access token hook | Before GOO-857: turn the hook off (§5) | After GOO-857: fix forward with `create or replace` |
| The paywall, recording or cloud voice, while a fix is in progress | Turn off its kill switch with one UPDATE (`backend/docs/kill-switches.md`) | Turn it back on once the fix has shipped |

## 1. GoodParts: a bad OTA update

**How OTAs ship.** Every push to `main` runs `.eas/workflows/publish-production-update.yml`, which
publishes to the `production` branch with `--environment production`. Each run publishes **one update
group per platform**, each under that platform's fingerprint runtime (`app.json`:
`runtimeVersion.policy: fingerprint`). On 2026-10-02 the latest groups were:

```
2ab84c42-2f5a-4db1-9b3a-7151be674460  ios      runtime 697f86bb…  fix(db): … GOO-937
3915f8d7-2112-47c3-9a9b-201c10d60de8  android  runtime 923b7593…  fix(db): … GOO-937
e4e4da76-0f5d-45bb-8ca3-4ec8eff64e91  ios      runtime 697f86bb…  fix(worker): … (the one before)
c23d3083-bcbb-4328-9d1c-7a0dae2ad7ce  android  runtime 923b7593…  fix(worker): … (the one before)
```

Run everything from `apps/goodparts` (EAS resolves the project there).

**1a. Find the bad group(s).**

```bash
npx eas-cli update:list --branch production --limit 10 --json --non-interactive
npx eas-cli update:view <group-id> --json     # platform, runtimeVersion, gitCommitHash
```

**1b. Roll back.** `update:rollback` takes the bad group, which must be the latest on its branch and
runtime, and republishes the group published before it (or rolls back to the embedded bundle if
there is none). Do it once per platform group:

```bash
npx eas-cli update:rollback 2ab84c42-2f5a-4db1-9b3a-7151be674460 -m "Roll back <what> (iOS)"
npx eas-cli update:rollback 3915f8d7-2112-47c3-9a9b-201c10d60de8 -m "Roll back <what> (Android)"
```

- To go back further than one group, republish a specific good group instead:
  `npx eas-cli update:republish --group <good-group-id> -m "…"` (`-p ios|android` to scope it).
- To drop every OTA and run the JS embedded in the store binary:
  `npx eas-cli update:roll-back-to-embedded --branch production --runtime-version <runtime> -p <platform>`.
  This is what recovered builds 72-76 in the appVersion incident recorded in the workflow's header.
- Prefer these three over publishing again from an older commit. They reuse a group that was already
  built with the production environment. A hand-run `eas update` that forgets
  `--environment production` ships a bundle with none of the production `EXPO_PUBLIC_*` values.
- Add `--force-end-active-rollout` only if a percentage rollout is in progress on that runtime.

**1c. Stop it coming back.** The next push to `main` publishes `main` again, bad change included.
Revert the PR on `main` (`gh pr revert` or a revert commit through the normal PR flow) before anything
else merges. The workflow's `verify` job then publishes the reverted tree, and that is the durable fix.
If the revert lands quickly, it can be the whole fix: the rollback is the stopgap for the minutes in
between.

**1d. Confirm.** `npx eas-cli update:list --branch production --limit 4` shows the republished group on
top for each platform. Installs pick it up on their next update check (cold start or foreground), so
expect a tail, not an instant switch. `npx eas-cli update:view <group-id> --insights` shows launches
and crash rate per group, so the bad group's launches should stop climbing.

**Runtime rules that matter here.** An update only reaches binaries whose fingerprint equals its
runtime. A rollback never crosses runtimes, so a bad native build cannot be rolled back by OTA; see §2.
Two binaries on different runtimes (an older store build) need a rollback per runtime, and only if a
bad group was published on that runtime.

## 2. GoodParts: a bad store build

A store binary cannot be un-shipped. Installed copies stay; the store only lets you stop new installs
of the bad version and replace it with a newer one.

**If the bug is in JS**, the fastest fix is an OTA on that build's runtime: revert or fix on `main`;
the workflow publishes to every binary whose fingerprint matches. Check the build's runtime with
`npx expo-updates runtimeversion:resolve --platform ios|android` on the commit it was built from.

**iOS.**
- Before release, while in review or pending developer release: reject or cancel the submission in
  App Store Connect and submit a fixed build.
- During a phased release (1%, 2%, 5%, 10%, 20%, 50% and 100% over 7 days), pause it. This stops new
  automatic updates; manual updates from the App Store still get the bad build.

```bash
asc versions phased-release view --version-id <VERSION_ID>                 # read the phased-release id
asc versions phased-release update --id <PHASED_ID> --state PAUSED
```

- After a full release, ship a new build with a higher build number through review. Ask for an
  expedited review if users are blocked. Apple has no rollback to a previous build.

**Android.** Production rollouts are staged in Play Console, never from the CLI: `play-promote.mjs`
refuses `production` on purpose (`docs/android-play-release-runbook.md` §1). On a bad staged rollout,
**Halt rollout** in Play Console → Release → Production. Play cannot roll back to a lower versionCode,
so the fix is a new AAB with a higher versionCode, built from the good commit. Check the release state
with `node apps/goodparts/scripts/play-status.mjs`.

Check Publishing overview before committing a fix. With managed publishing OFF, an API `edits.commit`,
or switching managed publishing off, sends every pending change to review at once (Simple Rituals,
2026-10-02).

## 3. Worker (AWS EC2): roll back to the previous image

Since 2026-10-07 (GOO-945) the worker runs as the container `goodparts-worker` on one EC2 host in
AWS `us-east-1` (CloudFormation stack `goodparts-worker`), served at `https://worker.goodparts.ai`.
It is released only by `backend/worker/deploy.sh`, from images in the ECR repository
`goodparts-worker`. ECR keeps the last ten releases. Decision 026 has the host choice.

The Cloud Run service `goodparts-worker` in `goodparts-prod` is now only a request-only relay. It
forwards pending webhook callbacks to the AWS worker and runs no worker code. Every old worker
revision was deleted at cutover, so a Cloud Run traffic shift can no longer roll back the worker.
Do not use `gcloud run services update-traffic` for this.

Run every AWS command in this section as the deploy role. The profile sets the region (see the
worker's AWS README):

```bash
export AWS_PROFILE=goodparts-worker-deploy
```

**3a. Find the previous image.** The release history is in ECR, and the deploy profile can read it:

```bash
aws ecr describe-images --repository-name goodparts-worker
```

The image to release is `<repository URI>@<imageDigest>`. The `imageDigest` field already starts
with `sha256:`, so the result looks like
`063331380238.dkr.ecr.us-east-1.amazonaws.com/goodparts-worker@sha256:<64 hex characters>`.

A release also records the image it replaced, in `/opt/goodparts-worker/previous-image` and
`/opt/goodparts-worker/current-image` on the host. There is no SSH. Reading them needs SSM Session
Manager, and the deploy profile cannot open a session: use administrator credentials. The instance
is the stack output `InstanceId`. Read `previous-image` before you roll back: the rollback release
overwrites it with the bad image. After a **failed** release the files are not reliable:
`current-image` is only written after a healthy start, so it still names the image that was
replaced, and a later attempt overwrites `previous-image`. Then take the digest from ECR history or
from `deploy.sh`'s output instead.

**3b. Release that image.** Run from `backend/` on an up-to-date `main` with no local or unmerged
migrations. The release runs `supabase db push --linked` from your checkout before it starts the
worker, so a stale or wrong branch pushes its migrations to production (see the schema caveat
below). It also reads Cloud Run in `goodparts-prod`, so you need gcloud with read access there.
It refuses to start the worker if any Cloud Run revision other than the relay is left.

```bash
./worker/deploy.sh --dry-run
./worker/deploy.sh --image 063331380238.dkr.ecr.us-east-1.amazonaws.com/goodparts-worker@sha256:<digest>
```

- The dry run only prints the plan. It does not check the image, the credentials or the host. The
  real run checks the image digest, and the host checks it again.
- The linked-project and migration gates still run, as on every release.
- The release stops the old container before it starts the replacement, so two consumers never
  overlap. A host lock prevents concurrent releases.
- There is no production `--canary`. A zero-traffic pull worker still drains queues.
- If the replacement fails its health check, the release stops it and exits with an error. It does
  **not** roll back automatically, so the worker is then down. Check Sentry and the host logs, then
  release a known good image.

**3c. Confirm.** `deploy.sh` reports the health check. Then check from outside:

```bash
curl -fsS https://worker.goodparts.ai/health
```

On the host (SSM Session Manager, administrator credentials), `systemctl status goodparts-worker` shows the unit running and
`/opt/goodparts-worker/current-image` shows the rolled-back digest. Watch Sentry for the bad
release's errors to stop and for new jobs to finish. The worker's Docker logs on the host are
bounded and short-lived; treat them as potentially sensitive.

If the bad release looked like a resource problem (slow jobs, restarts, an OOM kill), check the
container's limits before blaming the code. `public.worker_host_samples` holds one row a minute,
and `public.worker_host_daily` rolls it up per day. Judge saturation by the rule in
`backend/worker/aws/README.md` ("Host telemetry", **Saturation**): CPU throttling and the cgroup's
memory against `memory.max`, not host-wide CPU or memory. Rolling back to an older image does not
help a worker that is out of its quota or memory.

**Caveats.**
- **Do not roll back past GOO-620 PR 2.** Once any imported entry exists, an older worker runs
  imports through the whole take pipeline. Fix forward instead (`backend/CLAUDE.md`, decision 017).
  Check the image's age before going further back than a few days.
- **The schema does not roll back with it.** If the bad image shipped together with a migration,
  check that the older image's code works against the new schema before releasing it; if it
  does not, fix forward (§4) and redeploy instead. The rollback release still runs
  `supabase db push --linked`, so it can apply migrations but never removes one.
- **Fix forward after.** The next normal `./worker/deploy.sh` from `backend/` releases the fixed
  code. Nothing is pinned, so there is nothing to unpin.

## 4. Migrations: no rollback, fix forward

A PR that adds a file under `backend/supabase/migrations/` is applied to production (`goodparts`,
`leedktubqleobkmejral`) by the Supabase GitHub integration within minutes of merging, before anyone
runs `deploy.sh`. Supabase applies it statement by statement, not in one transaction, and the repo
never edits a migration after it lands. There is no down-migration.

**The forward fix.**
1. Measure first, read-only: what the bad migration changed in production (Supabase MCP
   `list_migrations`, then aggregate queries; never read journal content).
2. Write a new migration with the next free number that restores the intended state. It should be
   idempotent (`create or replace`, `if exists` / `if not exists`, guarded DML) so a partial apply can
   be re-run. Recent examples: the `submit_audio_entry` / `reconcile` refinement chains, and GOO-930's
   two-part mood backfill (worker first, migration second, keyed on facts rather than timestamps).
3. pgTAP for the bad case, RED then GREEN on a scratch stack; Squawk; migration hygiene.
4. Rebase onto the latest `main`, wait for every check, then arm. Arming is the production deploy.
5. Confirm in production: `list_migrations` shows the new version, and a read-only query shows the
   fixed state.

**Data loss.** A migration that deleted or overwrote data cannot be undone by a forward fix. Check
what backups the project has in the Supabase dashboard (Database → Backups); retention depends on the
plan. A restore replaces
the **whole** project, every app that shares it (GoodParts, BecomingOne, Shanks Awareness) and
every write since the backup, so it is a last resort and Nick's call. Prefer reconstructing the lost
rows from what still holds them (`llm_calls`, `pipeline_jobs`, vendor records) where possible.

**Worker ordering.** A migration that the worker depends on goes live at merge, while the worker waits
for `deploy.sh`. A rollback of either half has to keep the other half working: see §3's schema caveat.

## 5. Auth: the custom access token hook

GOO-855 adds `private.custom_access_token_hook`. GoTrue calls it on every token issue and
refresh, for every app on the project (GoodParts, BecomingOne, Shanks Awareness, the ChatGPT
connector). It stamps an `app` claim from `private.session_apps`. The function itself is shipped
by a migration (§4), but whether GoTrue calls it is a project setting the owner changes by hand.
`supabase/config.toml` enables it locally. Production's state is recorded in
`backend/supabase/manifests/auth-config-drift.json`, and `check-auth-drift.mjs` reads it daily.

The hook is written never to raise: on any error it logs a warning and returns the token
unchanged. What it can still break is the claim: a missing or wrong `app`.

This section was written with GOO-855 (2026-10-07), before the hook was first enabled in
production; unlike §1–§4, its commands have not been checked against production yet.

**5a. Before GOO-857 enforces: turn the hook off.** Today nothing reads the `app` claim: no
policy, RPC or edge function checks it yet, so turning the hook off only removes the claim.
GOO-854 then adds RESTRICTIVE policies in report-only form (`app is null or app = owner`); with
those in place the same holds until GOO-857 enforces, because a token with no `app` claim still
reads exactly what it read before GOO-855. Either way, turning the hook off is a safe and
complete rollback. Use either:
- Dashboard → Authentication → Hooks: disable the custom access token hook; or
- the Management API (needs `SUPABASE_ACCESS_TOKEN`):

```bash
curl -sS -X PATCH "https://api.supabase.com/v1/projects/leedktubqleobkmejral/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" \
  -d '{"hook_custom_access_token_enabled": false}'
```

Leave the function and `private.session_apps` in place; nothing else depends on the hook being
on. Re-enable it with the same call (`true`, plus `hook_custom_access_token_uri` =
`pg-functions://postgres/private/custom_access_token_hook`, the string in `config.toml`) once a
forward fix has landed. Turning the hook off also makes `check-auth-drift.mjs` report a
difference from the manifest until the manifest is updated.

**5b. After GOO-857 enforces: fix forward.** Once the policies require the claim, a token with no
`app` sees nothing, so turning the hook off locks every user out of their data. Fix the function
with a new migration that does `create or replace function private.custom_access_token_hook`
with the same signature, owner and grants (§4's forward-fix steps; the pgTAP hook matrix is
`backend/supabase/tests/session_apps_test.sql`). It applies at merge, and the next refresh picks
it up.

**The connector allowlist.** A token with a `client_id` (an OAuth-server token, such as the
ChatGPT connector's) is stamped only when its `client_id` has a row in
`private.oauth_client_apps` **and** names a confidential client in `auth.oauth_clients`: not
deleted, `client_type = 'confidential'`, `token_endpoint_auth_method` not `'none'`. It is then
stamped with the `app` stored in the allowlist row. The table is empty by default, so until the
owner adds a row every `client_id` token passes unstamped. Dynamic client registration is on in
production, which is why any `client_id` is not enough (ADR 022 amendment). These are owner
steps, run as `postgres` in the SQL editor, never by a client. No API role holds any privilege on
the table, `service_role` included.

**Never allowlist a public client.** A public client (PKCE, no secret,
`token_endpoint_auth_method = 'none'`) can be driven by any app's code: BecomingOne or Shanks can
run its authorization flow with their own session and receive its tokens. Its `client_id`
proves nothing about the app. The hook ignores an allowlist row for a public or deleted client,
so such a row is inert, but it must not be added: it records an approval that does not hold, and
it would start stamping if the hook's client check were ever loosened. On 2026-10-07
production's only client is the ChatGPT connector, registered dynamically as public / `none`, so
there is nothing to allowlist yet. GOO-857 needs the connector to have a confidential
registration, or a different binding, before it enforces (ADR 022 amendment).

- **Check the client first** (read-only). `claims.client_id` is the client's `id` uuid;
  `auth.oauth_clients` has no `client_id` column. Allowlist only if this returns exactly one row
  with `client_type` `confidential`, `token_endpoint_auth_method` `client_secret_basic` or
  `client_secret_post`, and `deleted_at` null, and the name and redirect URIs are the
  connector's own registration:

  ```sql
  select id, client_name, client_uri, redirect_uris, registration_type, client_type,
         token_endpoint_auth_method, created_at, deleted_at
  from auth.oauth_clients
  where id = '<client_id>'::uuid;
  ```
- **Allowlist** a reviewed confidential connector: insert one row naming `client_id` (the `id`
  above, as canonical lowercase text: the hook compares it to `claims.client_id` as exact text, so
  always write `'<client_id>'::uuid::text`, never the raw literal; the table's check constraint
  refuses anything but a lowercase uuid), `app` (`goodparts` for the ChatGPT connector; the check allows `goodparts`,
  `becomingone`, `shanks`, `simplerituals`) and `approved_by` (who approved it), plus an
  optional `note`. `approved_at` defaults to now. GOO-857 must not enforce until the connector's
  confidential `client_id`(s) are listed, or its tokens lose access.

  ```sql
  insert into private.oauth_client_apps (client_id, app, approved_by, note)
  values ('<client_id>'::uuid::text, 'goodparts', '<who approved>', '<why>');
  ```
- **Un-allowlist** a `client_id` (a wrong or compromised registration): delete its row. The
  hook reads the table at each token issue, so the next refresh drops the claim; tokens already
  issued keep it until they expire. Cast the id the same way as the insert, then confirm the
  statement reports `DELETE 1`. `DELETE 0` means no row matched, which has two causes: the row
  was already removed (the client is not stamped), or the id was typed differently from the
  stored row (the client is still stamped). Tell them apart with the read-only query below. No
  row means the client is no longer allowlisted. A row means the delete missed it: retry with
  the stored `client_id`.

  ```sql
  delete from private.oauth_client_apps where client_id = '<client_id>'::uuid::text;
  -- After DELETE 0: is the client still allowlisted? (read-only)
  select client_id, app, approved_by, approved_at
    from private.oauth_client_apps
   where client_id = lower(trim('<client_id>'));
  ```

**Never drop or rename `private.custom_access_token_hook` while the hook is enabled.** GoTrue
calls the function by name on every sign-in and refresh. If the function is missing, every
token issue fails, and every app on the project loses sign-in and refresh. The same applies to
revoking `supabase_auth_admin`'s USAGE on `private` or EXECUTE on the function. To retire or
rename it: turn the hook off (or point it at the new name) first, confirm, then migrate.

**5c. Confirm.** Sign in and refresh on a GoodParts TestFlight build (and on BecomingOne or
Shanks and the ChatGPT connector when available). Check Supabase Auth logs for hook errors.
With the hook off, a decoded access token has no `app` claim. With it on, a bound GoodParts
session's token carries `app: "goodparts"` and an unbound one is unchanged.
