#!/usr/bin/env node
/**
 * Reads the current Google Play state for GoodParts straight from the Play Developer API.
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
 *
 * Exits 0 on a successful read regardless of what it finds; exit 1 means the read itself
 * failed (no key, auth rejected, permission denied, API error). "The beta is stalled" is a
 * successful read, not a failure, so it does not set an exit code — wire it into a CI gate
 * only once you have decided which states you want to fail on.
 */
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_NAME = 'com.feelingmindful.goodparts';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const API_ROOT = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

// The app directory, derived from this file rather than from cwd.
//
// The key sits at the app root next to eas.json, which references it as
// `./play-service-account.json` — a path EAS resolves against the app directory. Before the
// monorepo fold the app root WAS the repo root and a bare relative path agreed with eas.json
// from anywhere; afterwards it only agreed when the script happened to be run from
// apps/goodparts. Run from the repo root — the obvious place — it reported the key as missing
// and the whole Play state as unreadable, which is indistinguishable from "no key was ever
// downloaded". This script exists because Play state is otherwise invisible; a path bug that
// makes it silently unreadable defeats the point of having it.
const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// The one path that is gitignored and therefore easy to be missing on a fresh clone. An
// explicit PLAY_SERVICE_ACCOUNT_KEY_PATH is honoured as given (resolved against cwd, so a
// relative override behaves the way a shell argument should); the default is anchored to the
// app root so it agrees with eas.json from any working directory.
// `??` alone would treat PLAY_SERVICE_ACCOUNT_KEY_PATH="" as an override and resolve it to the
// CWD — an empty export in a shell profile would then report the working directory as the
// missing key, with EISDIR as the underlying error. An empty or whitespace-only value means
// the same thing as unset.
const KEY_OVERRIDE = process.env.PLAY_SERVICE_ACCOUNT_KEY_PATH?.trim() || undefined;
const KEY_PATH = KEY_OVERRIDE ?? resolve(APP_ROOT, 'play-service-account.json');

// Play's track names, not EAS's profile names. `alpha` is what Play Console calls closed
// testing, and `eas.json` maps the `internal` submit profile onto the `internal` track —
// conflating the two is how a "we're in beta" claim gets made about an internal build.
const TRACK_ORDER = ['internal', 'alpha', 'beta', 'production'];
const TRACK_LABEL = {
  internal: 'internal testing',
  alpha: 'closed testing',
  beta: 'open testing',
  production: 'production',
};

// A release Play is actually serving. `draft` and `halted` are not; they are the states
// where a promotion has been started and not finished, which is the thing to surface.
const ROLLED_OUT = new Set(['completed', 'inProgress']);

// Play answers the testers endpoint for a non-testing track with 400 "The track 'x' is not a
// testing track." Expected, not a failure — see the classification in main().
const NOT_A_TESTING_TRACK = /is not a testing track/i;

const asJson = process.argv.includes('--json');

const b64url = (input) => Buffer.from(input).toString('base64url');

/**
 * Where a JSON.parse failed, without the input. `cause.message` quotes up to ten characters of
 * the input for an unexpected token (`Unexpected token 'p', "private_ke"... is not valid JSON`),
 * and both inputs this is used for can hold a secret: the service-account key file and the
 * token endpoint's response. The location is enough to find a truncation or a stray edit.
 */
function jsonSyntaxLocation(cause) {
  const location = /at position \d+(?: \(line \d+ column \d+\))?/.exec(cause.message)?.[0];
  if (location) return ` ${location}`;
  return /Unexpected end/.test(cause.message) ? ': it ends early' : '';
}

function loadServiceAccount(path, { overridden = false } = {}) {
  const absolute = resolve(path);
  let raw;
  try {
    raw = readFileSync(absolute, 'utf8');
  } catch (cause) {
    // Two different mistakes, so two different hints. On the default path the useful advice
    // is where the file belongs; on an explicit PLAY_SERVICE_ACCOUNT_KEY_PATH it is that the
    // override is what pointed here — telling someone who set it deliberately that the key
    // "belongs at the app root" reads as "move your file", which is the wrong instruction and
    // hides the actual cause. Both name the absolute path, which is what a relative override
    // resolved against the cwd makes non-obvious.
    const hint = overridden
      ? `PLAY_SERVICE_ACCOUNT_KEY_PATH is set to "${path}", which resolved to that path; ` +
        `check the override, or unset it to use the app-root default.`
      : `It belongs at the app root, next to eas.json, which references it as ` +
        `./play-service-account.json. Set PLAY_SERVICE_ACCOUNT_KEY_PATH to use another.`;
    throw new Error(
      `No Play service account at ${absolute}. It is gitignored, so a fresh clone will not ` +
        `have it; download it from Google Cloud (project 775330661162). ${hint} ` +
        `Underlying error: ${cause.message}`,
    );
  }
  let key;
  try {
    key = JSON.parse(raw);
  } catch (cause) {
    // A truncated or hand-edited file is realistic, and a bare SyntaxError from here names
    // neither the file nor the reason. Neither the raw text nor cause.message is echoed: the
    // file holds a private key.
    throw new Error(`${absolute} is not valid JSON${jsonSyntaxLocation(cause)}.`);
  }
  for (const field of ['client_email', 'private_key', 'token_uri']) {
    if (typeof key[field] !== 'string' || key[field] === '') {
      throw new Error(`${absolute} is not a service account key: missing "${field}".`);
    }
  }
  return key;
}

/**
 * One RS256 assertion exchanged for an access token. The token is used for a handful of
 * calls and then dropped — no caching, no disk, no env var.
 */
async function fetchAccessToken(key) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const signingInput = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(
    JSON.stringify({
      iss: key.client_email,
      scope: SCOPE,
      aud: key.token_uri,
      iat: issuedAt,
      exp: issuedAt + 3600,
    }),
  )}`;
  const signature = Buffer.from(
    createSign('RSA-SHA256').update(signingInput).sign(key.private_key, 'base64'),
    'base64',
  ).toString('base64url');

  const response = await fetch(key.token_uri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${signingInput}.${signature}`,
    }),
  });

  // Read as text so an unparseable body is reported as unparseable. `.json().catch(() => ({}))`
  // turned a proxy's HTML page or a truncated 200 into "Token exchange failed (200): no detail",
  // which reads like a rejected credential. The body is never echoed: a truncated success
  // response carries part of the access token.
  const raw = await response.text();
  let body;
  try {
    body = JSON.parse(raw);
  } catch (cause) {
    throw new Error(
      `Token exchange returned ${response.status} with a body that is not JSON ` +
        `(${raw.length} bytes)${jsonSyntaxLocation(cause)}.`,
    );
  }
  if (!response.ok || typeof body?.access_token !== 'string') {
    // The credential is the likely culprit but not the only one, so report what Google
    // said rather than guessing at the cause.
    throw new Error(
      `Token exchange failed (${response.status}): ${body?.error_description ?? body?.error ?? 'no detail'}`,
    );
  }
  return body.access_token;
}

async function callApi(token, method, path, { expectBody = true } = {}) {
  const response = await fetch(`${API_ROOT}/${PACKAGE_NAME}/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
    },
    ...(method === 'POST' ? { body: '{}' } : {}),
  });
  // `response.ok` is checked BEFORE the no-body short-circuit. `expectBody: false` means "don't
  // parse a body", not "cannot fail" — short-circuiting first made a rejected DELETE return `{}`,
  // so the abandon warning in main() could never fire while the edit stayed open on every run.
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const detail = errorBody.error?.message ?? response.statusText;
    // 401/403 is nearly always the service account lacking Release manager on the app, or
    // being from the wrong Cloud project — worth naming, because the raw error does not.
    const hint =
      response.status === 401 || response.status === 403
        ? ' Check that the service account has "Release manager" on the Play app and was created in Cloud project 775330661162.'
        : '';
    // Names the method, not just the path. The first version hardcoded "GET", so a failed edit
    // creation or abandon was reported as a failed read and pointed at the wrong call.
    throw new Error(`${method} ${path} failed (${response.status}): ${detail}.${hint}`);
  }
  if (response.status === 204 || !expectBody) return {};
  // A 200 with an unparseable body must NOT become `{}`. Every read this tool performs is of
  // sparse data, so an empty object is a *plausible* answer: `tracks: {}` renders as "no
  // releases" and the command exits 0 having reported a state the API never sent. A dropped
  // connection, a proxy's HTML error page, or a truncated response all land here. Fail loudly
  // instead. The byte count is what distinguishes "empty" from "unreadable"; the body itself is
  // not echoed beyond the short prefix Node's own SyntaxError quotes, which is exactly the
  // fragment that identifies a proxy error page.
  const raw = await response.text();
  try {
    return JSON.parse(raw);
  } catch (cause) {
    throw new Error(
      `${method} ${path} returned ${response.status} with a body that is not JSON ` +
        `(${raw.length} bytes): ${cause.message}`,
    );
  }
}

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
  lines.push(`Google Play — ${PACKAGE_NAME}`);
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
  const key = loadServiceAccount(KEY_PATH, { overridden: KEY_OVERRIDE !== undefined });
  const token = await fetchAccessToken(key);

  const editsPath = 'edits';
  // Deliberately outside the try/finally. This call is what *produces* the id that the finally
  // block deletes, so a failure here leaves nothing addressable to clean up — and in the case
  // sentry[bot] raised (Play accepted the create but we could not read the response), the id is
  // precisely the part that was unreadable. Moving it inside the try would change no outcome.
  // What it needed was for the failure to be loud, which callApi now provides: an unparseable
  // body throws with the status and byte count instead of arriving as `{}` and surfacing as a
  // confusing "did not return an edit id".
  const edit = await callApi(token, 'POST', editsPath);
  if (typeof edit.id !== 'string') {
    throw new Error('Play did not return an edit id; cannot read track state.');
  }

  let report;
  try {
    const tracksBody = await callApi(token, 'GET', `edits/${edit.id}/tracks`);
    const bundlesBody = await callApi(token, 'GET', `edits/${edit.id}/bundles`);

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
        const body = await callApi(token, 'GET', `edits/${edit.id}/testers/${track}`);
        testers[track] = body.googleGroups ?? [];
      } catch (cause) {
        if (!NOT_A_TESTING_TRACK.test(cause.message)) testersUnread[track] = cause.message;
      }
    }

    report = {
      packageName: PACKAGE_NAME,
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
      await callApi(token, 'DELETE', `edits/${edit.id}`, { expectBody: false });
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
