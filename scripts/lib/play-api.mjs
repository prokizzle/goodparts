/**
 * The Play Developer API client shared by the scripts in this directory.
 *
 * Extracted from `play-status.mjs` when `play-promote.mjs` needed the same four things: find
 * the gitignored service account, mint an RS256 assertion, call the API, and fail loudly with
 * a message that names the real cause. Duplicating a JWT signer across two scripts is the kind
 * of copy that drifts silently, and the error handling here is not incidental — every message
 * in it was written in response to a failure that had previously reported the wrong thing.
 *
 * Signed with node:crypto rather than google-auth-library: the whole flow is one assertion and
 * two endpoints, and this repo's rule is that a dependency has to earn its place in the
 * fingerprint.
 *
 * Prints nothing, and never echoes the private key or the access token — see the individual
 * error paths for which response bodies can carry secret material.
 */

import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The app these tools read and change when nothing else is named. Simple Rituals
// (com.feelingmindful.simplerituals) lives on the same Play account, so `--package <name>` or
// PLAY_PACKAGE_NAME selects another app; the service account needs access to that app as well.
export const DEFAULT_PACKAGE_NAME = 'com.feelingmindful.goodparts';

// Play's applicationId shape: two or more dot-separated segments, each starting with a letter.
// Checked before any request, so a typo is reported as a typo and not as a 404 from Play.
const PACKAGE_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;

/**
 * The Play package to act on: `--package <name>` (or `--package=<name>`) wins over PLAY_PACKAGE_NAME, which wins over
 * the GoodParts default. An empty or whitespace-only PLAY_PACKAGE_NAME means unset, as
 * PLAY_SERVICE_ACCOUNT_KEY_PATH does. A `--package` with no value is an error rather than a
 * silent fall-back to GoodParts: a promote aimed at the wrong app is the failure to avoid.
 */
export function resolvePackageName(argv = process.argv, env = process.env) {
  const index = argv.indexOf('--package');
  // `--package=<name>` is accepted too: ignoring it would act on GoodParts while the operator
  // believed they had named another app.
  const inline = argv.find((arg) => arg.startsWith('--package='));
  let name;
  if (index !== -1 || inline !== undefined) {
    const value = index !== -1 ? argv[index + 1] : inline.slice('--package='.length);
    if (value === undefined || value.startsWith('--') || value.trim() === '') {
      throw new Error('--package needs a Play package name, e.g. --package com.feelingmindful.simplerituals.');
    }
    name = value.trim();
  } else {
    // Absent means GoodParts. Present but blank is an error, not a fall-back: an operator who
    // exported the variable meant some app, and play-promote --confirm must not move GoodParts.
    if (env.PLAY_PACKAGE_NAME === undefined) {
      name = DEFAULT_PACKAGE_NAME;
    } else if (env.PLAY_PACKAGE_NAME.trim() === '') {
      throw new Error('PLAY_PACKAGE_NAME is set but blank; unset it for GoodParts or name a package.');
    } else {
      name = env.PLAY_PACKAGE_NAME.trim();
    }
  }
  if (!PACKAGE_NAME_PATTERN.test(name)) {
    throw new Error(`"${name}" is not a Play package name (expected something like com.example.app).`);
  }
  return name;
}
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const API_ROOT = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

// Play's track names, not EAS's profile names. `alpha` is what Play Console calls closed
// testing, and `eas.json` maps the `internal` submit profile onto the `internal` track —
// conflating the two is how a "we're in beta" claim gets made about an internal build.
export const TRACK_ORDER = ['internal', 'alpha', 'beta', 'production'];
export const TRACK_LABEL = {
  internal: 'internal testing',
  alpha: 'closed testing',
  beta: 'open testing',
  production: 'production',
};

// The app directory, derived from this file rather than from cwd.
//
// The key sits at the app root next to eas.json, which references it as
// `./play-service-account.json` — a path EAS resolves against the app directory. Before the
// monorepo fold the app root WAS the repo root and a bare relative path agreed with eas.json
// from anywhere; afterwards it only agreed when a script happened to be run from
// apps/goodparts. Run from the repo root — the obvious place — it reported the key as missing
// and the whole Play state as unreadable, which is indistinguishable from "no key was ever
// downloaded" (GOO-488).
const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

// `??` alone would treat PLAY_SERVICE_ACCOUNT_KEY_PATH="" as an override and resolve it to the
// CWD — an empty export in a shell profile would then report the working directory as the
// missing key, with EISDIR as the underlying error. An empty or whitespace-only value means
// the same thing as unset.
export const KEY_OVERRIDE = process.env.PLAY_SERVICE_ACCOUNT_KEY_PATH?.trim() || undefined;
export const KEY_PATH = KEY_OVERRIDE ?? resolve(APP_ROOT, 'play-service-account.json');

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

export function loadServiceAccount(path, { overridden = false } = {}) {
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
    throw new Error(
      `Play service account at ${absolute} is not valid JSON${jsonSyntaxLocation(cause)}.`,
    );
  }
  if (typeof key.client_email !== 'string' || typeof key.private_key !== 'string') {
    throw new Error(
      `Play service account at ${absolute} is missing client_email or private_key. ` +
        `Download the JSON key, not the OAuth client.`,
    );
  }
  return key;
}

export async function fetchAccessToken(key) {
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

export async function callApi(
  token,
  method,
  path,
  { expectBody = true, body, packageName = DEFAULT_PACKAGE_NAME } = {},
) {
  // A write (PUT on a track, POST to commit) carries JSON; a POST with no body of its own still
  // needs `{}`, which is what edits.insert expects. GET and DELETE carry neither — sending a
  // content-type on those is what makes some proxies reject the request outright.
  const sendsJson = body !== undefined || method === 'POST';
  const response = await fetch(`${API_ROOT}/${packageName}/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(sendsJson ? { 'content-type': 'application/json' } : {}),
    },
    ...(sendsJson ? { body: JSON.stringify(body ?? {}) } : {}),
  });
  // `response.ok` is checked BEFORE the no-body short-circuit. `expectBody: false` means "don't
  // parse a body", not "cannot fail" — short-circuiting first made a rejected DELETE return `{}`,
  // so the abandon warning in play-status could never fire while the edit stayed open on every run.
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const detail = errorBody.error?.message ?? response.statusText;
    // 401/403 is nearly always the service account lacking Release manager on the app, or
    // being from the wrong Cloud project — worth naming, because the raw error does not.
    const hint =
      response.status === 401 || response.status === 403
        ? ` Check that the service account has "Release manager" on the Play app ${packageName} and was created in Cloud project 775330661162.`
        : '';
    // Names the method, not just the path. The first version hardcoded "GET", so a failed edit
    // creation or abandon was reported as a failed read and pointed at the wrong call.
    throw new Error(`${method} ${path} failed (${response.status}): ${detail}.${hint}`);
  }
  if (response.status === 204 || !expectBody) return {};
  // A 200 with an unparseable body must NOT become `{}`. Every read these tools perform is of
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

/**
 * Run `work` inside a Play edit, abandoning it whichever way `work` ends.
 *
 * Play exposes track state only through an edit — a transactional session that must be created
 * and then either committed or abandoned. A read-only caller abandons; a write commits and then
 * has nothing left to abandon, which is why `committed` is reported back rather than assumed.
 *
 * The insert is deliberately OUTSIDE the try: it is the call that produces the id the finally
 * block would delete, so a failure there leaves nothing addressable to clean up.
 */
export async function withEdit(token, work, { packageName = DEFAULT_PACKAGE_NAME } = {}) {
  const edit = await callApi(token, 'POST', 'edits', { packageName });
  if (typeof edit.id !== 'string') {
    throw new Error('Play did not return an edit id; cannot read or change track state.');
  }
  const state = { committed: false };
  try {
    return await work(edit.id, state);
  } finally {
    if (!state.committed) {
      try {
        await callApi(token, 'DELETE', `edits/${edit.id}`, { expectBody: false, packageName });
      } catch (cause) {
        console.error(`WARN: could not abandon Play edit ${edit.id}: ${cause.message}`);
      }
    }
  }
}
