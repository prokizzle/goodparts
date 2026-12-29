#!/usr/bin/env node
/**
 * Gate for PRs that change dependencies, Dependabot's or anyone's.
 *
 * Two distinct risks, and only one of them is what people expect:
 *
 * 1. SDK MISALIGNMENT. Expo pins the versions of its own packages that a given SDK is
 *    tested against. A bump to a version SDK 57 does not expect can break the native
 *    build, or worse, build fine and misbehave at runtime.
 *
 * 2. OTA SEVERANCE, the non-obvious one. app.json sets `runtimeVersion.policy:
 *    fingerprint`, so when the fingerprint moves, every already-shipped build stops being
 *    an eligible target for OTA updates until a new native build ships.
 *
 *    WHAT ACTUALLY MOVES IT, measured rather than assumed. An earlier version of this
 *    file claimed @expo/fingerprint hashes package.json *contents*, so that ANY change to
 *    package.json severed OTA. That is wrong, and it made this gate cry wolf on changes
 *    that provably cost nothing. `fingerprint:generate` reports exactly five `contents`
 *    sources:
 *
 *        expoAutolinkingConfig:ios   expoConfig   package:react-native
 *        packageJson:scripts         rncoreAutolinkingConfig:ios
 *
 *    package.json therefore contributes only through its `scripts` field. Verified on
 *    this repo against a fixed baseline hash: adding a devDependency, changing an
 *    `overrides` entry, and bumping a JS-only dependency all left the hash byte-identical;
 *    adding one npm script moved it.
 *
 *    Dependency versions still matter, but INDIRECTLY: they change what gets installed,
 *    and installing a different set of autolinked native modules changes
 *    `expoAutolinkingConfig`. That cannot be determined without installing the PR's tree,
 *    so this gate reports the possibility rather than pretending to certainty.
 *
 * WHY THE BASELINE IS READ FROM DISK RATHER THAN FROM `expo install --check`.
 * The first version of this gate shelled out to `expo install --check`, which inspects the
 * INSTALLED tree. That made the gate useless in exactly the case it exists for: when a
 * dependency PR proposes a set that npm cannot resolve, `npm ci` fails first and the gate
 * never runs, so the PR reports an opaque npm error instead of the reason. PR #198 hit
 * this. The workflow now installs the BASE branch's lockfile (always resolvable, main is
 * green) purely to obtain `expo/bundledNativeModules.json`, and this script compares the
 * PR's DECLARED versions against it. Nothing here needs the PR's tree to install, so the
 * report is produced either way.
 *
 * Comparing declared ranges is also closer to the question being asked. The PR's intent is
 * what changed in package.json; a range is aligned when its lowest satisfying version is
 * still inside the range the SDK pins, so a patch bump within the SDK's own `~` range
 * passes and a major does not.
 *
 * NPM VERSION MATTERS. npm 10 and npm 11 resolve peer conflicts differently: npm 11 will
 * silently accept trees that npm 10 rejects, including ones that would install two copies
 * of a native module. CI pins Node (and therefore npm) exactly for this reason. If you are
 * reproducing a CI dependency failure locally on a newer npm and it passes, that is the
 * resolver difference, not a fluke. Use `npx npm@10 ci --dry-run`.
 *
 * AN SDK UPGRADE IS JUDGED AGAINST THE SDK IT MOVES TO (goodparts-8yb). The base tree's
 * pins describe the SDK being left, so against them every package of an SDK upgrade reads as
 * misaligned and the gate could never pass one (GOO-466, SDK 57 -> 58). When the `expo` range
 * in package.json changes major between base and head, the baseline is that new SDK's own
 * `bundledNativeModules.json`, read from the published `expo` tarball (`npm pack`) rather
 * than from an install, for the same reason the base is: a head tree npm cannot resolve
 * still gets a report. A pin off the NEW SDK still fails. The major is read from the two
 * package.json ranges, the declared intent, not from the lockfile.
 *
 * Usage:  node scripts/check-dependency-bump.mjs <base-ref>
 * Exits 1 only on risk 1 attributable to this PR. Risk 2 is reported loudly but does not
 * fail, because it is a correct and intended consequence, not a defect.
 */
import { execFileSync } from 'child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath } from 'url';
import semver from 'semver';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * npm `overrides` pin versions too, and changing one moves the installed tree and the
 * package.json fingerprint exactly like a dependency bump does. Reading only
 * dependencies/devDependencies meant an override-only PR reported "nothing to check" and
 * skipped BOTH gates below, including the OTA warning, which is unconditional for any
 * package.json change.
 *
 * The block is recursive and only its leaves are versions, so it is flattened to
 * path-keyed entries (`overrides>foo>bar`) instead of being spread into the dependency
 * namespace: an override for a package that is ALSO a direct dependency would otherwise
 * mask it and hide a real bump.
 */
function flattenOverrides(node, path, out) {
  for (const [key, value] of Object.entries(node ?? {})) {
    if (typeof value === 'string') out[[...path, key].join('>')] = value;
    else if (value && typeof value === 'object') flattenOverrides(value, [...path, key], out);
  }
  return out;
}

/**
 * The package a flattened override path actually pins, for the alignment check below.
 * npm uses a `.` key to mean "the package this block is keyed on", so `overrides>foo>.`
 * pins `foo` while `overrides>foo>bar` pins `bar` within foo's subtree.
 */
function overrideTarget(pathKey) {
  const segments = pathKey.split('>').slice(1);
  const leaf = segments.at(-1);
  return leaf === '.' ? segments.at(-2) : leaf;
}

const merge = (json) => ({
  ...(json.dependencies ?? {}),
  ...(json.devDependencies ?? {}),
  ...flattenOverrides(json.overrides, ['overrides'], {}),
});

/**
 * `git show REF:path` resolves the path from the REPO ROOT, not the working directory, so
 * the bare `package.json` this used to pass stopped resolving the moment the app moved
 * under `apps/goodparts/`. That failure is silent in the worst way: the read throws, the
 * catch below degrades to `{}`, and a gate whose whole job is noticing dependency changes
 * reports that none were made. A false green, not a red.
 *
 * So the path is derived from where this checkout actually puts the app rather than
 * assumed, and a ref that predates the move is read from the old root path instead. Drop
 * the fallback once no open PR has a base older than the monorepo fold.
 */
function repoPrefix() {
  try {
    return run('git', ['rev-parse', '--show-prefix']).trim();
  } catch {
    return '';
  }
}

function packageJsonAtRef(ref) {
  for (const path of [`${repoPrefix()}package.json`, 'package.json']) {
    try {
      return run('git', ['show', `${ref}:${path}`]);
    } catch {
      // Try the next candidate; both failing is handled by the caller.
    }
  }
  throw new Error(`no package.json at ${ref}`);
}

/** Dependency map from package.json at a git ref, or {} if unreadable. */
function depsAtRef(ref) {
  try {
    return merge(JSON.parse(packageJsonAtRef(ref)));
  } catch {
    return {};
  }
}

/**
 * Head is read from DISK, not from `git show HEAD`. The working tree is what npm installs,
 * so comparing anything else can disagree with the thing being validated. (It also makes
 * this script testable without committing.)
 */
function depsOnDisk() {
  try {
    return merge(JSON.parse(readFileSync('package.json', 'utf8')));
  } catch {
    return {};
  }
}

/**
 * The versions the base branch's SDK pins for the packages Expo manages. Installed from the
 * BASE lockfile by the workflow, so this file describes the baseline the PR is being judged
 * against and never the PR's own proposal.
 *
 * A missing file is fatal. The failure mode of a checker is passing everything, and a
 * silently empty baseline would mark every bump aligned.
 */
function sdkBaseline() {
  const path = 'node_modules/expo/bundledNativeModules.json';
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    console.error(`FAIL: could not read the SDK baseline at ${path}`);
    console.error(
      'The workflow installs the base branch lockfile before this step precisely so this\n' +
        'file exists. Without it there is no baseline and every bump would look aligned.\n' +
        `Underlying error: ${e.message}`,
    );
    process.exit(2);
  }
}

/** The SDK major a package.json declares through its `expo` range, or null if unreadable. */
function expoMajor(json) {
  const range = json?.dependencies?.expo;
  if (!range) return null;
  try {
    return semver.minVersion(range)?.major ?? null;
  } catch {
    return null;
  }
}

/**
 * `{ from, to }` when the `expo` range moves to a different major, else null. A side whose
 * range is missing or unparseable is not a bump, so the gate keeps the base baseline.
 */
export function sdkMajorBump(basePackageJson, headPackageJson) {
  const from = expoMajor(basePackageJson);
  const to = expoMajor(headPackageJson);
  if (from === null || to === null || from === to) return null;
  return { from, to };
}

/**
 * The exact `expo` version to read the head SDK's pins from: the locked one when it
 * satisfies the declared range, else the range's floor, the lowest version npm may install.
 */
export function headExpoVersion(headPackageJson, headLock) {
  const range = headPackageJson.dependencies.expo;
  const locked = headLock?.packages?.['node_modules/expo']?.version;
  if (locked && semver.satisfies(locked, range)) return locked;
  return semver.minVersion(range).version;
}

/** The head SDK's `bundledNativeModules.json`, from the published tarball. Needs network. */
function packedSdkBaseline(version) {
  const dir = mkdtempSync(join(tmpdir(), 'expo-sdk-'));
  try {
    const tarball = run('npm', ['pack', `expo@${version}`, '--pack-destination', dir, '--silent']).trim();
    return JSON.parse(run('tar', ['-xzOf', join(dir, tarball), 'package/bundledNativeModules.json']));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The pins to judge against: the base tree's, or on an SDK major bump the new SDK's. A head
 * baseline that cannot be read throws. Falling back to the base would fail every package
 * of the upgrade, and an empty baseline would pass every one.
 */
export function selectBaseline({ bump, readBase, readHead }) {
  if (!bump) return { baseline: readBase(), source: 'base' };
  try {
    return { baseline: readHead(), source: 'head' };
  } catch (e) {
    throw new Error(`could not read the SDK ${bump.to} baseline for the ${bump.from} -> ${bump.to} upgrade: ${e.message}`);
  }
}

/**
 * Whether a declared range still sits inside the range the SDK pins. The lowest version
 * the declaration permits is the one npm may install, so that is what gets tested: a patch
 * bump inside the SDK's own `~` range is aligned, a major is not.
 *
 * Unparseable ranges (git URLs, `file:` links, `*`) are treated as aligned. This gate is
 * not the place to police them, and guessing would fail honest PRs.
 */
function isAligned(declared, expected) {
  const lowest = semver.minVersion(declared);
  if (!lowest) return true;
  return semver.satisfies(lowest, expected, { includePrerelease: true });
}

/**
 * The packages whose misalignment this PR answers for. Normally the ones it changed: drift
 * already on the base branch is not its doing. An SDK upgrade owns every pin, though. A
 * package left at the old SDK's version is unchanged in the diff yet off the new SDK, and
 * filing it as inherited drift would wave through exactly the half-finished upgrade this
 * gate exists to stop.
 */
export function attributablePackages(changedPackages, head, bump) {
  if (!bump) return changedPackages;
  return new Set(Object.keys(head).map((name) => (name.startsWith('overrides>') ? overrideTarget(name) : name)));
}

/**
 * Risk 1, SDK misalignment, scoped to this PR's own changes. `introduced` fails the gate;
 * `inherited` is drift already on the base branch and is only reported.
 *
 * `head` may hold flattened override paths, but the baseline is keyed by real package
 * names, so map back before comparing. An override that pins an Expo package off-baseline
 * is a real misalignment and must not be filed as inherited drift.
 */
export function classifyMisaligned(head, changedPackages, baseline) {
  // Keyed by package, not by the entry it came from. One package can appear in `head` more
  // than once, since a direct dependency and an `overrides` entry both resolve to the same
  // name, and listing it twice would read as two separate problems.
  const misalignedByPkg = new Map();
  for (const [name, declared] of Object.entries(head)) {
    const pkg = name.startsWith('overrides>') ? overrideTarget(name) : name;
    const expected = baseline[pkg];
    // Packages Expo does not manage (typescript, jest, supabase, ...) have no baseline to
    // compare against. Their bumps are out of scope for an SDK alignment gate.
    if (!expected) continue;
    if (isAligned(declared, expected)) continue;
    // An override wins the report when both are misaligned: it is what npm ends up
    // enforcing on the tree, so it is the version the reader has to change.
    if (misalignedByPkg.has(pkg) && !name.startsWith('overrides>')) continue;
    misalignedByPkg.set(pkg, { pkg, declared, expected, introduced: changedPackages.has(pkg) });
  }
  const misaligned = [...misalignedByPkg.values()];
  return {
    introduced: misaligned.filter((m) => m.introduced),
    inherited: misaligned.filter((m) => !m.introduced),
  };
}

/**
 * Packages that could plausibly change the autolinked native set: the intersection of
 * changed, Expo-managed, and SHIPPED.
 *
 * The production-dependency test is load-bearing, not belt-and-braces. `changed` spans
 * dependencies, devDependencies and overrides, and some SDK-managed packages are dev-only,
 * `jest-expo` being the one in this repo today. A test preset is never bundled into a
 * build, so it cannot move `expoAutolinkingConfig`, and warning about it would reintroduce
 * exactly the false alarm this section was rewritten to remove.
 *
 * Known gap: an override that retargets a native module which is NOT itself a direct
 * dependency will not be listed here. Overrides on transitive native modules are rare and
 * the alignment check above still covers the version question.
 *
 * A newly added package cannot be inspected in the base tree. Treat that as a candidate
 * rather than assuming it is harmless: a missed native change is a silently broken OTA
 * channel, while a spurious line here costs one command to disprove.
 */
function nativeCandidatesOf(changedPackages, headPackageJson, baseline) {
  const productionDeps = new Set(Object.keys(headPackageJson.dependencies ?? {}));
  return [...changedPackages]
    .filter((pkg) => productionDeps.has(pkg))
    .filter((pkg) => baseline[pkg] || looksNative(pkg) !== false);
}

/**
 * Whether an installed package carries native code, and so can change what autolinking
 * produces. Checked against the BASE tree, which is the one the workflow installed.
 *
 * Membership in the SDK baseline is not sufficient on its own: it covers only packages
 * Expo manages, and this app depends on third-party native modules Expo knows nothing
 * about. `whisper.rn`, the module the entire on-device transcription path runs on, is the
 * clearest example, and an earlier version of this check reported "no OTA impact" for a
 * `whisper.rn` major. That is the dangerous direction to be wrong in.
 *
 * `android/` or `ios/` separates them cleanly. Measured across this tree: whisper.rn,
 * react-native-purchases, google-signin, expo-audio and reanimated all carry at least one;
 * typescript, jest, @supabase/supabase-js, firebase, semver and react-native-url-polyfill
 * carry none.
 */
function looksNative(pkg) {
  const dir = `node_modules/${pkg}`;
  if (!existsSync(dir)) return null; // not in the base tree, so undecidable here
  if (existsSync(`${dir}/android`) || existsSync(`${dir}/ios`)) return true;
  if (existsSync(`${dir}/expo-module.config.json`)) return true;
  try {
    return Boolean(JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')).codegenConfig);
  } catch {
    return false;
  }
}

/**
 * Risk 2, OTA severance, reported in proportion to what can actually be known. `scripts` is
 * the only part of package.json the fingerprint hashes directly, so a change there is the one
 * case this gate can call with certainty. Everything else is mediated by what npm installs,
 * which is not knowable here.
 */
export function otaReport({ scriptsChanged, nativeCandidates, changedCount }) {
  const lines = [];
  const log = (text) => lines.push(text);
  if (scriptsChanged) {
    log(`
================================================================================
OTA SEVERANCE, certain. Read before merging.
================================================================================
package.json "scripts" changed, and that field is hashed directly by
@expo/fingerprint. app.json uses runtimeVersion.policy: fingerprint, so merging
this MOVES the runtime version and EVERY ALREADY-SHIPPED BUILD STOPS RECEIVING
OTA UPDATES until a new native build is submitted and installed.

Until that build is live, you cannot hotfix the builds testers are running.
================================================================================`);
    // Severance is already certain, so the "possible" banner below would only contradict
    // it. The package list still carries independent value once you are cutting a build
    // anyway: it is what to exercise on device before shipping it.
    if (nativeCandidates.length > 0) {
      log(
        `\nAlso changed, and worth testing on the build this forces: ${nativeCandidates.length} shipped package${nativeCandidates.length === 1 ? '' : 's'} carrying native code.\n  ${nativeCandidates.join(', ')}`,
      );
    }
  } else if (nativeCandidates.length > 0) {
    log(`
================================================================================
OTA SEVERANCE, possible. Verify before merging.
================================================================================
${nativeCandidates.length} shipped package${nativeCandidates.length === 1 ? '' : 's'} carrying native code changed:
  ${nativeCandidates.join(', ')}

Dependency versions are not hashed directly. They move the fingerprint only when
the installed set of autolinked native modules changes, which cannot be decided
without installing this PR's tree. If it does move, every shipped build stops
receiving OTA updates until a new native build ships.

To settle it, on a checkout of this branch with its dependencies installed,
measure BOTH platforms — the autolinked module sets differ, so one can move
while the other stays put. From the repo root, the guarded way:

  node scripts/check-fingerprint.mjs goodparts

It loads fingerprint.config.cjs first and refuses a hash when the config throws
(Expo swallows that and still prints a hash: 76 sources, not 226) or a platform's
sources fall below scripts/fingerprint-floors.json (goodparts-6kx). The raw commands:

  node node_modules/@expo/fingerprint/bin/cli.js fingerprint:generate --platform ios
  node node_modules/@expo/fingerprint/bin/cli.js fingerprint:generate --platform android

The PROJECT-PINNED binary, not \`npx @expo/fingerprint\`, which resolves the latest
published version instead — 0.20.13 against the 0.20.7 this app pins, as of writing.
A hash produced by a different version than the build used is not a comparison.

Check the source count before trusting a hash. The autolinking sourcers swallow
their own failures, so a tree that is not installed yields a near-empty source list
and a plausible-looking hash rather than an error. This app measures ~189 sources on
iOS; a third app measures 109, and 3 when node_modules is missing. A count in single
digits means the measurement failed, not that the app has few inputs.

Then compare each hash against the runtimeVersion of the build currently on that
store — TestFlight for iOS, the Play track for Android (both visible in
\`eas build:list\`). Equal means OTA still reaches it on that platform.
================================================================================`);
  } else if (changedCount > 0) {
    log(
      '\nNo OTA impact expected. The changed packages are confined to devDependencies,\n' +
      'overrides, or packages Expo does not manage, none of which are fingerprint inputs\n' +
        'and none of which change the autolinked native module set.',
    );
  }
  return lines.join('\n');
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
}

function main(baseRef) {
  const headPackageJson = readJson('package.json');
  let basePackageJson = {};
  try {
    basePackageJson = JSON.parse(packageJsonAtRef(baseRef));
  } catch {
    // Unreadable base package.json. depsAtRef() degrades to {} for the same reason, and no
    // SDK bump can be read from it, so the base tree's baseline stays.
  }
  const base = depsAtRef(baseRef);
  const head = depsOnDisk();

  // Added or re-versioned. Removals cannot introduce a misalignment.
  const changed = Object.keys(head).filter((name) => base[name] !== head[name]);

  if (changed.length === 0) {
    console.log(`No dependency version changes against ${baseRef}. Nothing to check.`);
    process.exit(0);
  }

  console.log(`Dependency changes vs ${baseRef} (${changed.length}):`);
  for (const name of changed) {
    console.log(`  ${name}: ${base[name] ?? '(added)'} -> ${head[name]}`);
  }

  const bump = sdkMajorBump(basePackageJson, headPackageJson);
  let chosen;
  try {
    chosen = selectBaseline({
      bump,
      readBase: sdkBaseline,
      readHead: () => packedSdkBaseline(headExpoVersion(headPackageJson, readJson('package-lock.json'))),
    });
  } catch (e) {
    console.error(`FAIL: ${e.message}`);
    process.exit(2);
  }
  const { baseline } = chosen;
  const sdk = bump ? bump.to : expoMajor(basePackageJson) ?? 'base';
  if (bump) {
    console.log(
      `\nSDK upgrade, ${bump.from} -> ${bump.to}: judging against SDK ${bump.to}'s own pins, not the base tree's.`,
    );
  }

  const changedPackages = new Set(
    changed.map((name) => (name.startsWith('overrides>') ? overrideTarget(name) : name)),
  );
  const { introduced, inherited } = classifyMisaligned(head, attributablePackages(changedPackages, head, bump), baseline);

  if (inherited.length > 0) {
    console.log(
      `\nInherited drift, not this PR's doing (${inherited.length} package${inherited.length === 1 ? '' : 's'} off the SDK baseline on ${baseRef}). Not failing on these.`,
    );
    for (const { pkg, declared, expected } of inherited) {
      console.log(`  ${pkg}: ${declared}, SDK expects ${expected}`);
    }
  }

  const scriptsOf = (json) => JSON.stringify(json.scripts ?? {});
  const scriptsChanged = Object.keys(basePackageJson).length > 0 && scriptsOf(basePackageJson) !== scriptsOf(headPackageJson);
  const report = otaReport({
    scriptsChanged,
    nativeCandidates: nativeCandidatesOf(changedPackages, headPackageJson, baseline),
    changedCount: changed.length,
  });
  if (report) console.log(report);

  if (introduced.length > 0) {
    const verb = bump ? 'this SDK upgrade leaves packages off' : 'this PR moves packages away from';
    console.error(`\nFAIL, ${verb} the SDK ${sdk} baseline:\n`);
    for (const { pkg, declared, expected } of introduced) {
      console.error(`  ${pkg}@${declared}, SDK expects ${expected}`);
    }
    console.error(
      '\nExpo pins the versions of its own packages that each SDK is tested against.\n' +
        'A version the SDK does not expect can break the native build, or build cleanly\n' +
        'and misbehave at runtime. Re-pin with `npx expo install <package>` rather than\n' +
        'taking the bump as offered.\n\n' +
        'If npm also refused to install this PR, that is usually the same problem seen\n' +
        'from the other side: a package pulled outside the range an Expo module peers on,\n' +
        'which npm can only satisfy by installing a second copy of a native module.',
    );
    process.exit(1);
  }

  console.log(`\nOK, no package changed by this PR is misaligned with the SDK ${sdk} baseline.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baseRef = process.argv[2];
  if (!baseRef) {
    console.error('usage: node scripts/check-dependency-bump.mjs <base-ref>');
    process.exit(2);
  }
  main(baseRef);
}
