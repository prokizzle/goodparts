#!/usr/bin/env node
/**
 * Promote an already-uploaded AAB to a Play testing track.
 *
 * Promotion is not submission. The AAB is already on the account — `eas submit` uploaded it —
 * so moving it to another track means assigning the existing versionCode, not sending the
 * bundle again. Running `eas submit` a second time re-uploads and Play rejects the duplicate
 * versionCode, which is the mistake this script exists to make unnecessary.
 *
 * It also replaces the target track's release list outright, which is how a stale `draft` on
 * that track gets cleared. That is deliberate and worth knowing before you run it: the
 * 2026-09-13 and 2026-09-16 readings both found a closed-testing draft that had been started
 * and never rolled out, reaching nobody and holding a promotion open (GOO-488).
 *
 * PRODUCTION IS REFUSED. Not because the API cannot do it, but because a production rollout
 * wants the Console's staged-rollout UI — start at 10-20%, watch Sentry and Play vitals for the
 * new versionCode, halt there if they are not clean. `docs/android-play-release-runbook.md` §1
 * owns that path, and a one-line CLI that rolls to 100% is exactly the shortcut that makes
 * skipping the staging feel reasonable. The one exception the runbook notes — a first release
 * on a track cannot be staged — is a Console decision too, made while looking at the dialog
 * that says so.
 *
 * Read before you write: `node scripts/play-status.mjs` prints every track's releases and their
 * statuses. This script prints the same before-and-after around its own change.
 *
 * Usage:
 *   node scripts/play-promote.mjs --track alpha --version-code 16 --confirm
 *   node scripts/play-promote.mjs --track alpha --version-code 16            # dry run
 *   node scripts/play-promote.mjs --package com.feelingmindful.simplerituals --track alpha --version-code 3
 *
 * `--package` (or PLAY_PACKAGE_NAME) picks the app; it defaults to GoodParts. The package is
 * printed first, so a dry run shows which app a --confirm would change.
 *
 * Deliberately not an npm script: `package.json`'s `scripts` field is one of the five contents
 * the runtime fingerprint hashes, so adding an entry would move the runtime version and make
 * every shipped binary ineligible for the production OTA — see the header of
 * `scripts/check-dependency-bump.mjs` for the measurement.
 */

import {
  KEY_OVERRIDE,
  KEY_PATH,
  TRACK_LABEL,
  callApi,
  fetchAccessToken,
  loadServiceAccount,
  resolvePackageName,
  withEdit,
} from './lib/play-api.mjs';

// production is absent on purpose — see the header.
const PROMOTABLE = ['internal', 'alpha', 'beta'];

function flag(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

function parseArgs() {
  const track = flag('track');
  const versionCode = flag('version-code');
  const confirm = process.argv.includes('--confirm');

  if (!track || !versionCode) {
    throw new Error(
      'Usage: node scripts/play-promote.mjs [--package <name>] --track <internal|alpha|beta> ' +
        '--version-code <n> [--confirm]',
    );
  }
  if (track === 'production') {
    throw new Error(
      'Refusing to promote to production from the CLI. A production rollout belongs in Play ' +
        'Console, where it can be staged and halted — see docs/android-play-release-runbook.md §1.',
    );
  }
  if (!PROMOTABLE.includes(track)) {
    throw new Error(`Unknown track "${track}". Promotable tracks: ${PROMOTABLE.join(', ')}.`);
  }
  if (!/^\d+$/.test(versionCode)) {
    throw new Error(`--version-code must be a whole number, got "${versionCode}".`);
  }
  return { track, versionCode, confirm, packageName: resolvePackageName() };
}

/** One release as a single line, matching play-status's phrasing so the two agree. */
function describeRelease(release) {
  const codes = (release.versionCodes ?? []).join(', ') || 'no versionCode';
  const name = release.name ? ` "${release.name}"` : '';
  return `${release.status ?? 'unknown'} ${codes}${name}`;
}

function describeTrack(releases) {
  if (!releases || releases.length === 0) return '  (no releases)';
  return releases.map((release) => `  ${describeRelease(release)}`).join('\n');
}

async function main() {
  const { track, versionCode, confirm, packageName } = parseArgs();
  console.log(`Play app: ${packageName}`);
  const key = loadServiceAccount(KEY_PATH, { overridden: KEY_OVERRIDE !== undefined });
  const token = await fetchAccessToken(key);
  const api = (method, path, options = {}) => callApi(token, method, path, { ...options, packageName });

  await withEdit(token, async (editId, state) => {
    // Verify the versionCode exists on the account BEFORE writing a track that names it. Play
    // accepts a track update naming a versionCode it does not have and fails at commit, which
    // reports as a commit error rather than "that build is not uploaded".
    const bundles = await api('GET', `edits/${editId}/bundles`);
    const uploaded = (bundles.bundles ?? []).map((bundle) => String(bundle.versionCode));
    if (!uploaded.includes(versionCode)) {
      throw new Error(
        `versionCode ${versionCode} is not uploaded to ${packageName}. Uploaded: ` +
          `${uploaded.join(', ') || 'none'}. Build and submit it first.`,
      );
    }

    const tracksBody = await api('GET', `edits/${editId}/tracks`);
    const before = (tracksBody.tracks ?? []).find((entry) => entry.track === track);

    console.log(`${TRACK_LABEL[track]} (${track}) before:`);
    console.log(describeTrack(before?.releases));

    // One release, replacing whatever was there. `completed` means rolled out to the whole
    // tester list — a testing track has no staged rollout to preserve, and leaving it `draft`
    // is the failure mode this repo has now hit twice.
    const release = { versionCodes: [versionCode], status: 'completed' };

    if (!confirm) {
      console.log(`\nDRY RUN. Would set ${track} to:`);
      console.log(describeTrack([release]));
      console.log('\nRe-run with --confirm to apply. The edit is abandoned, nothing changed.');
      return;
    }

    await api('PUT', `edits/${editId}/tracks/${track}`, {
      body: { track, releases: [release] },
    });
    await api('POST', `edits/${editId}:commit`, { expectBody: false });
    // Committed, so the finally in withEdit must not try to abandon it.
    state.committed = true;

    console.log(`\n${TRACK_LABEL[track]} (${track}) after:`);
    console.log(describeTrack([release]));
    console.log(`\nCommitted. Re-read with: node scripts/play-status.mjs --package ${packageName}`);
  }, { packageName });
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
