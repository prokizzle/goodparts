#!/usr/bin/env node
/**
 * Reads the current Google Play state for GoodParts (or, with `--package`, another app on the
 * same Play account, such as Simple Rituals) straight from the Play Developer API.
 *
 * Exists because the answer to "how is the Android beta looking?" was only ever obtainable
 * by logging into Play Console, and the one thing worth knowing — whether a release is a
 * *rolled-out* release or a *draft* nobody started — is invisible from `eas build:list`.
 * The 2026-08-19 audit's candidate (vC14) reached the internal track and then stopped at a
 * draft on closed testing; nothing in the repo could have told you that.
 *
 * READ-ONLY in effect, but not in mechanism: the Play Developer API exposes track state
 * only through an *edit* — a transactional session that must be created and then abandoned.
 * This script creates one, reads, and deletes it in a `finally`. An edit left open blocks
 * nobody (Play expires them), but leaking one per run would accumulate, so the delete is
 * not optional and its failure is reported rather than swallowed.
 *
 * Auth is the same gitignored service account `eas submit` uses
 * (`submit.*.android.serviceAccountKeyPath` in eas.json), which needs *Release manager* on
 * the Play app. The JWT is signed here with node:crypto rather than pulling in
 * google-auth-library: the whole flow is one RS256 assertion and two endpoints, and this
 * repo's rule is that a dependency has to earn its place in the fingerprint.
 *
 * Prints names, versions and statuses only — never the private key, never the token.
 *
 * Deliberately NOT an npm script. `package.json`'s `scripts` field is one of the five contents
 * the runtime fingerprint hashes — `scripts/check-dependency-bump.mjs:18-27` records the
 * measurement, including that adding a single script moved the hash while dependency bumps left
 * it byte-identical. A script entry here would therefore move the runtime version and make every
 * shipped binary ineligible for the production OTA, severing OTA to the current beta candidate
 * in exchange for a shorter command.
 *
 *   node scripts/play-status.mjs            # human summary
 *   node scripts/play-status.mjs --json     # machine-readable
 *   node scripts/play-status.mjs --package com.feelingmindful.simplerituals
 *   PLAY_PACKAGE_NAME=com.feelingmindful.simplerituals node scripts/play-status.mjs
 *
 * Exits 0 on a successful read regardless of what it finds; exit 1 means the read itself
 * failed (no key, auth rejected, permission denied, API error). "The beta is stalled" is a
 * successful read, not a failure, so it does not set an exit code — wire it into a CI gate
 * only once you have decided which states you want to fail on.
 */
import {
  KEY_OVERRIDE,
  KEY_PATH,
  TRACK_LABEL,
  TRACK_ORDER,
  callApi,
  fetchAccessToken,
  loadServiceAccount,
  resolvePackageName,
} from './lib/play-api.mjs';

// A release Play is actually serving. `draft` and `halted` are not; they are the states
// where a promotion has been started and not finished, which is the thing to surface.
const ROLLED_OUT = new Set(['completed', 'inProgress']);

// Play answers the testers endpoint for a non-testing track with 400 "The track 'x' is not a
// testing track." Expected, not a failure — see the classification in main().
const NOT_A_TESTING_TRACK = /is not a testing track/i;

const asJson = process.argv.includes('--json');

const b64url = (input) => Buffer.from(input).toString('base64url');

/** Play's release objects are sparse — absent fields mean "not set", not "zero". */
function summarizeRelease(release) {
  return {
    name: release.name ?? null,
    status: release.status ?? 'unknown',
    userFraction: release.userFraction ?? null,
    versionCodes: (release.versionCodes ?? []).map(String),
    rolledOut: ROLLED_OUT.has(release.status ?? ''),
  };
}

function describeHuman(report) {
  const lines = [];
  lines.push(`Google Play — ${report.packageName}`);
  lines.push(`uploaded AABs: ${report.uploadedVersionCodes.length === 0 ? '(none)' : report.uploadedVersionCodes.join(', ')}`);
  lines.push('');

  for (const track of TRACK_ORDER) {
    const releases = report.tracks[track] ?? [];
    const label = `${track} (${TRACK_LABEL[track]})`;
    if (releases.length === 0) {
      lines.push(`${label}: no releases`);
      continue;
    }
    lines.push(`${label}:`);
    for (const release of releases) {
      const versions = release.versionCodes.length > 0 ? ` vC${release.versionCodes.join(', vC')}` : ' (no versionCode)';
      const fraction = release.userFraction === null ? '' : ` @ ${release.userFraction * 100}%`;
      lines.push(`  ${release.status}${versions}${fraction}${release.name ? `  "${release.name}"` : ''}`);
    }
  }

  // The tester list is an email list Play does not expose through this API, so absence of
  // groups is not absence of testers — say that rather than implying a track has none. A track
  // whose read FAILED is a third state again: unknown, and it must never render as "none".
  const configured = Object.entries(report.testers).filter(([, groups]) => groups.length > 0);
  const unread = Object.keys(report.testersUnread ?? {});
  // Named, because production is structurally excluded: saying only "none configured" would imply
  // every track was asked and none had testers.
  const readable = Object.keys(report.testers);
  lines.push('');
  if (configured.length === 0 && unread.length === 0) {
    lines.push(
      `tester google-groups: none on ${readable.join(', ')} (the email tester list is not readable from this API — check Play Console)`,
    );
  } else {
    const parts = [];
    if (configured.length > 0) {
      parts.push(configured.map(([track, groups]) => `${track}=[${groups.join(', ')}]`).join(' '));
    }
    if (unread.length > 0) {
      parts.push(`UNREAD on ${unread.join(', ')} (error, not an empty result)`);
    }
    lines.push(`tester google-groups: ${parts.join('; ')}`);
  }

  const stalled = report.stalledPromotions;
  const shells = report.unversionedDrafts;
  lines.push('');
  if (stalled.length === 0 && shells.length === 0) {
    lines.push('No draft releases parked on a track.');
  } else {
    if (stalled.length > 0) {
      lines.push('Draft releases — started, not rolled out, so no tester is receiving them:');
      for (const s of stalled) {
        lines.push(
          `  ${s.track} (${TRACK_LABEL[s.track]}): vC${s.versionCodes.join(', vC')} — ${s.status}`,
        );
      }
      lines.push('  Finish or discard these in Play Console → Releases before trusting any');
      lines.push('  "we are in closed testing" claim: a draft starts no testers and no clock.');
    }
    if (shells.length > 0) {
      lines.push('');
      lines.push('Empty draft release shells (no versionCode, so nothing can roll out):');
      for (const s of shells) {
        lines.push(`  ${s.track} (${TRACK_LABEL[s.track]}): ${s.status}`);
      }
    }
  }

  return lines.join('\n');
}

async function main() {
  const packageName = resolvePackageName();
  // Named before anything else, on stderr so `--json` output stays parseable: a read of the
  // wrong app looks exactly like a read of the right one.
  console.error(`Reading Play state for ${packageName}`);
  const key = loadServiceAccount(KEY_PATH, { overridden: KEY_OVERRIDE !== undefined });
  const token = await fetchAccessToken(key);
  const api = (method, path, options = {}) => callApi(token, method, path, { ...options, packageName });

  const editsPath = 'edits';
  // Deliberately outside the try/finally. This call is what *produces* the id that the finally
  // block deletes, so a failure here leaves nothing addressable to clean up — and in the case
  // sentry[bot] raised (Play accepted the create but we could not read the response), the id is
  // precisely the part that was unreadable. Moving it inside the try would change no outcome.
  // What it needed was for the failure to be loud, which callApi now provides: an unparseable
  // body throws with the status and byte count instead of arriving as `{}` and surfacing as a
  // confusing "did not return an edit id".
  const edit = await api('POST', editsPath);
  if (typeof edit.id !== 'string') {
    throw new Error('Play did not return an edit id; cannot read track state.');
  }

  let report;
  try {
    const tracksBody = await api('GET', `edits/${edit.id}/tracks`);
    const bundlesBody = await api('GET', `edits/${edit.id}/bundles`);

    const tracks = {};
    for (const track of tracksBody.tracks ?? []) {
      tracks[track.track] = (track.releases ?? []).map(summarizeRelease);
    }

    // Play rejects the testers endpoint in two distinguishable ways, and they must not share a
    // bucket. `production` is not a *testing* track, so it answers 400 "The track 'production'
    // is not a testing track." — a structural fact, and reporting it as a failure would cry wolf
    // on every healthy run. Anything else (5xx, rate limit, missing permission) is genuinely
    // unknown, and an unknown must never render as an empty result: "none configured" is a
    // positive claim about configuration, and deriving it from a discarded error is the
    // false-claim failure this repo calls out in honest-data-presentation.
    const testers = {};
    const testersUnread = {};
    for (const track of TRACK_ORDER) {
      try {
        const body = await api('GET', `edits/${edit.id}/testers/${track}`);
        testers[track] = body.googleGroups ?? [];
      } catch (cause) {
        if (!NOT_A_TESTING_TRACK.test(cause.message)) testersUnread[track] = cause.message;
      }
    }

    report = {
      packageName,
      uploadedVersionCodes: (bundlesBody.bundles ?? [])
        .map((b) => Number(b.versionCode))
        .sort((a, b) => a - b),
      tracks,
      testers,
      testersUnread,
      // A draft *with* a versionCode is a promotion in flight; a draft without one is a release
      // shell Play created that nobody filled. Different states, and the summary used to conflate
      // them — printing `production: draft (no versionCode)` and then, directly below,
      // "No draft releases parked on a track."
      stalledPromotions: TRACK_ORDER.flatMap((track) =>
        (tracks[track] ?? [])
          .filter((r) => r.status === 'draft' && r.versionCodes.length > 0)
          .map((r) => ({ track, status: r.status, versionCodes: r.versionCodes })),
      ),
      unversionedDrafts: TRACK_ORDER.flatMap((track) =>
        (tracks[track] ?? [])
          .filter((r) => r.status === 'draft' && r.versionCodes.length === 0)
          .map((r) => ({ track, status: r.status })),
      ),
    };
  } finally {
    // Abandoning the edit is what keeps this read-only. Reported if it fails, because a
    // silent failure here would quietly leave an edit open on every run.
    try {
      await api('DELETE', `edits/${edit.id}`, { expectBody: false });
    } catch (cause) {
      console.error(`WARN: could not abandon Play edit ${edit.id}: ${cause.message}`);
    }
  }

  console.log(asJson ? JSON.stringify(report, null, 2) : describeHuman(report));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
