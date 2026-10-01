#!/usr/bin/env node
/**
 * Asserts the EXPO_PUBLIC_* contract the app depends on at runtime.
 *
 * Exists because the unit suite deliberately cannot check this. Tests isolate themselves
 * from ambient config on purpose — src/services/transcription/__tests__/registry.test.ts
 * deletes EXPO_PUBLIC_CLOUD_TRANSCRIBE and EXPO_PUBLIC_USE_SUPABASE in beforeEach, with a
 * comment noting that inheriting the real values would flip its expectations. So running
 * the suite with `environment: production` would not test "what ships"; it would make unit
 * tests depend on EAS environment state, which is strictly worse.
 *
 * That leaves the configuration itself unverified, which is a real gap: as of build 78,
 * EXPO_PUBLIC_SUPABASE_ANON_KEY did not exist in any EAS environment, and Supabase only
 * connected via the `|| EXPO_PUBLIC_SUPABASE_KEY` fallback in src/supabase/config.ts. That
 * is the class of problem this catches.
 *
 * Prints names and presence only — never values. Several of these are secrets, and CI logs
 * are not a safe place for them.
 */

// Each entry names a variable and the source file that reads it, so a failure points at
// the code that will break rather than just at a missing name.
const REQUIRED = [
  // Resolved per platform by resolveSentryDsn(), so the two names are read from the same
  // place; the reported line is the shared one.
  { name: 'EXPO_PUBLIC_SENTRY_DSN', readBy: 'app/_layout.tsx:53' },
  { name: 'EXPO_PUBLIC_SUPABASE_URL', readBy: 'src/supabase/config.ts:5' },
  // Presence is not the contract here — see EXACT below.
  {
    name: 'EXPO_PUBLIC_USE_SUPABASE',
    readBy: 'src/supabase/config.ts:11',
    expected: 'true',
    why: 'compared with === "true"; any other value silently selects the legacy Firebase path',
  },
  // Both platform keys, because this workflow publishes to `android, ios` — an iOS-only
  // check would pass while shipping Android a build whose paywall cannot configure.
  // resolveRevenueCatApiKey throws when the key for the running platform is absent;
  // RevenueCatProvider catches it (provider.tsx:104), so the app does not crash — it
  // degrades to purchases-unavailable, which is quieter and therefore easier to ship.
  { name: 'EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY', readBy: 'src/revenuecat/config.ts:19' },
  { name: 'EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY', readBy: 'src/revenuecat/config.ts:20' },
  // configureGoogle() throws on both of these (src/supabase/auth.ts:42-47) — the web id
  // unconditionally as the id_token audience Supabase validates against, the iOS id on
  // iOS only. Sign-in is a screen the user reaches deliberately, so a missing value shows
  // up as a broken button rather than anything the publish itself would reveal.
  { name: 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID', readBy: 'src/supabase/auth.ts:32' },
  { name: 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID', readBy: 'src/supabase/auth.ts:33' },
  // Presence only, deliberately: this one does not have a correct value, it has a DELIBERATE
  // one. Which value ships is a compliance decision (GOO-652) -- it selects whether a
  // recording is uploaded to AssemblyAI or transcribed on-device, and the site tells users
  // our transcription provider account is opted out of model training, which depends on an
  // opt-out elected in AssemblyAI's dashboard rather than on anything in this repository.
  //
  // What was actually wrong was that the state was UNKNOWABLE. .env.local is an untracked
  // snapshot, this script asserted nothing either way, and the answer turned out to be
  // `true` since 2026-07-25 -- eight weeks during which no checkout could tell you. Pinning
  // an expected value would be worse than useless, because turning it off is a legitimate
  // response to the opt-out not being elected. Requiring it to be SET makes the choice
  // explicit and visible in a failed build, which is the property that was missing.
  {
    name: 'EXPO_PUBLIC_CLOUD_TRANSCRIBE',
    readBy: 'src/services/transcription/registry.ts:10',
    why: 'selects the cloud transcription path; must be an explicit choice, not an accident of environment',
  },
];

// src/supabase/config.ts:8 reads `ANON_KEY || KEY`. Either satisfies the app, so requiring
// both would fail a working configuration.
const SUPABASE_KEY_ALTERNATIVES = [
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'EXPO_PUBLIC_SUPABASE_KEY',
];

// Trimmed, because a variable set to whitespace is missing in every way that matters —
// the app gets a truthy string and fails downstream instead of here, which is the exact
// inversion this script exists to prevent.
const present = (name) => {
  const value = process.env[name];
  return typeof value === 'string' && value.trim() !== '';
};

// Some variables are compared by value, not merely read. For those, "set" is the wrong
// question: EXPO_PUBLIC_USE_SUPABASE='True' is present, non-empty, and routes production
// to the legacy Firebase backend.
const wrongValue = (v) =>
  v.expected !== undefined && present(v.name) && process.env[v.name] !== v.expected;

const missing = REQUIRED.filter((v) => !present(v.name));
const misvalued = REQUIRED.filter(wrongValue);
const haveSupabaseKey = SUPABASE_KEY_ALTERNATIVES.some(present);

for (const v of REQUIRED) {
  const status = !present(v.name) ? 'MISSING' : wrongValue(v) ? 'WRONG  ' : 'ok     ';
  const expectation = v.expected === undefined ? '' : ` [expects "${v.expected}"]`;
  console.log(`${status} ${v.name}${expectation}  (${v.readBy})`);
}

// Read by the app, but not REQUIRED: absence is a valid configuration and must not fail a
// publish, while a value that is present and malformed must. EXPO_PUBLIC_SENTRY_DSN_ANDROID
// is only read on Android and falls back to the shared DSN when unset
// (src/services/sentry.ts), so it belongs here rather than in REQUIRED above.
const OPTIONAL = ['EXPO_PUBLIC_SENTRY_DSN_ANDROID'];

// Stray whitespace survives a copy-paste into the EAS dashboard and breaks the consumer,
// not this check — a URL with a trailing newline fails in a way that names neither.
//
// Fatal rather than a warning. An earlier draft only warned, which contradicted that
// reasoning: if the value breaks the app, a job whose whole purpose is blocking a broken
// config should not exit 0. There is also no case where surrounding whitespace on a URL,
// key or flag is intended, so there is nothing legitimate to let through.
const whitespaced = [
  ...REQUIRED.map((v) => v.name),
  ...SUPABASE_KEY_ALTERNATIVES,
  ...OPTIONAL,
].filter((name) => {
  const value = process.env[name];
  return typeof value === 'string' && value.trim() !== '' && value !== value.trim();
});

for (const name of whitespaced) {
  console.error(`\n${name} has leading or trailing whitespace.`);
}
console.log(
  `${haveSupabaseKey ? 'ok     ' : 'MISSING'} ${SUPABASE_KEY_ALTERNATIVES.join(' | ')}  (src/supabase/config.ts:8)`,
);

// Informational only, and deliberately mild. An earlier version of this warning claimed
// the docs "point at a variable that does not exist" — that was wrong: src/supabase/config.ts
// reads `ANON_KEY || KEY` and its throw message names both, and CLAUDE.md lists both. So
// nothing is broken and no one is misled. It is noted purely so the name production
// actually uses is visible in the publish log, since ANON_KEY is the conventional Supabase
// spelling and a reader may expect it.
if (haveSupabaseKey && !present('EXPO_PUBLIC_SUPABASE_ANON_KEY')) {
  console.warn(
    '\nnote: connecting via EXPO_PUBLIC_SUPABASE_KEY. Both names are accepted ' +
      '(src/supabase/config.ts reads ANON_KEY || KEY); ANON_KEY is simply the more ' +
      'conventional spelling and is not set here.',
  );
}

// Informational, and deliberately not in REQUIRED yet (GOO-498). `resolveSentryDsn`
// (src/services/sentry.ts) splits Android onto its own Sentry project when
// EXPO_PUBLIC_SENTRY_DSN_ANDROID is present, and falls back to the shared DSN until then —
// so an unset value is the old behaviour, not a broken build. Adding it to REQUIRED would
// fail this job the moment it landed, before the EAS variable could exist, and this script
// runs from .eas/workflows/publish-production-update.yml. Promote it to REQUIRED in the
// same change that creates the variable, not before.
if (present('EXPO_PUBLIC_SENTRY_DSN') && !present('EXPO_PUBLIC_SENTRY_DSN_ANDROID')) {
  console.warn(
    '\nnote: Android is reporting under the shared Sentry project. Until ' +
      'EXPO_PUBLIC_SENTRY_DSN_ANDROID is set, Android crashes arrive as GOODPARTS-IOS-* ' +
      'in the goodparts-ios project and are triaged as iOS regressions (GOO-498).',
  );
}

for (const v of misvalued) {
  // Never interpolates the actual value, even though the only variable with an `expected`
  // today is a non-secret flag. An earlier draft printed it, which contradicted this
  // script's own stated principle and — worse — set a pattern that would silently leak a
  // RevenueCat key the first time someone added an `expected` to one. The expected value
  // is a literal in this file, so echoing that discloses nothing.
  console.error(`\n${v.name} has an incorrect value (expected "${v.expected}") — ${v.why}.`);
}

if (missing.length > 0 || misvalued.length > 0 || whitespaced.length > 0 || !haveSupabaseKey) {
  const names = missing.map((v) => v.name);
  if (!haveSupabaseKey) names.push(SUPABASE_KEY_ALTERNATIVES.join(' or '));
  if (names.length > 0) {
    console.error(`\nMissing required production configuration: ${names.join(', ')}`);
  }
  // Covers both failure kinds — absent and mis-set — without claiming either. Earlier
  // drafts said "cannot reach its backend" (true only of the Supabase pair) and then
  // "missing configuration" (untrue when a value is merely wrong). The per-variable lines
  // above carry the specificity; this line only has to be accurate.
  console.error('Refusing to publish: production configuration does not match what the app reads.');
  process.exit(1);
}

console.log('\nProduction configuration complete.');
