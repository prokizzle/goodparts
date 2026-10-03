# Rollback runbook: OTA, store build, worker, migrations

What to do when something that just shipped is bad. Every command below was checked against the
CLI help on 2026-10-02 (eas-cli 24.10.0, Google Cloud SDK 587.0.0, the `asc` CLI) and against
the real production state that day; none was run as a rollback. Each section says how to confirm the
rollback took effect, because "the command succeeded" and "users are back on good code" are
different facts here (GOO-555 and the 2026-10-02 Play managed-publishing incident both showed it).

Rollback is a production change. Nick decides, in his own session, before any of these runs.

| What broke | Fastest safe move | Then |
|---|---|---|
| A GoodParts OTA (JS) | `eas update:rollback <bad group>` per platform (§1) | Revert the commit on `main` before anything else merges |
| A store build (native) | Pause the rollout (§2); fix by OTA if the bug is JS | New build with a higher build number / versionCode |
| The worker (Cloud Run) | `update-traffic --to-revisions <previous>=100` (§3) | Fix forward, then `--to-latest` |
| A migration | No rollback: write a forward fix (§4) | Database restore only as a last resort |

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

## 3. Worker (Cloud Run): roll back to the previous revision

The worker is `goodparts-worker` in `goodparts-prod`, `us-central1`, deployed only by
`backend/worker/deploy.sh`. On 2026-10-02 its revisions were:

```
goodparts-worker-00088-6fv  2026-10-03T00:33Z  (100% traffic, latest)
goodparts-worker-00087-mn9  2026-10-02T20:20Z
goodparts-worker-00086-x4n  2026-10-02T20:10Z
goodparts-worker-00085-cnb  2026-10-02T18:28Z
goodparts-worker-00084-pc7  2026-10-02T17:39Z
```

**3a. Find the previous revision and what has traffic now.**

```bash
gcloud run revisions list --service goodparts-worker --region us-central1 --project goodparts-prod --limit 6
gcloud run services describe goodparts-worker --region us-central1 --project goodparts-prod \
  --format='value(status.traffic)'
```

**3b. Shift all traffic back** (example: 00088 is bad, 00087 was good):

```bash
gcloud run services update-traffic goodparts-worker --region us-central1 --project goodparts-prod \
  --to-revisions goodparts-worker-00087-mn9=100
```

**3c. Confirm.** `status.traffic` shows `goodparts-worker-00087-mn9` at 100. Watch the worker's logs
for the next queue poll: `gcloud run services logs read goodparts-worker --region us-central1 --project goodparts-prod --limit 50`.
Then check that the bad revision has stopped working the queues. This lists log lines per revision
since the switch; only the good revision should still appear after a minute or two:

```bash
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="goodparts-worker" AND timestamp>="<switch time, UTC>"' \
  --project goodparts-prod --limit 2000 --format='value(resource.labels.revision_name)' | sort | uniq -c
```

On 2026-10-02 this showed only `00088-6fv` logging within minutes of 00087 losing its traffic, so an
untagged revision with no traffic does scale down.

**Caveats.**
- **Do not roll back past GOO-620 PR 2.** Once any imported entry exists, an older worker runs
  imports through the whole take pipeline. Fix forward instead (`backend/CLAUDE.md`, decision 017).
  Every revision listed above is well past it, but check before going further back than a few days.
- **It is a pull worker.** Traffic only decides which revision serves HTTP (webhooks and `/health`).
  Queue work is done by every revision with a running instance, so the bad revision keeps pulling jobs
  until it scales down, as in every deploy. A **tagged** revision (a `canary`) inherits `minScale: 1`
  and never scales down, so a bad canary needs its tag removed
  (`update-traffic ... --remove-tags canary`), not just its traffic.
- **Traffic is now pinned.** With traffic pinned to a revision name, the next `deploy.sh` creates a
  revision and leaves it at 0%. After the forward fix is deployed, unpin:
  `gcloud run services update-traffic goodparts-worker --region us-central1 --project goodparts-prod --to-latest`
  (add `--remove-tags canary` if a canary tag exists), then check `status.traffic` again.
- **The schema does not roll back with it.** If the bad revision shipped together with a migration,
  check that the older revision's code works against the new schema before shifting traffic; if it
  does not, fix forward (§4) and redeploy instead.
- The canary path (`deploy.sh --canary`, then `--to-tags canary=100`) is the way to avoid needing this.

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
