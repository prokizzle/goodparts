// node --test apps/goodparts/scripts/ota-sourcemaps.test.mjs
// Outside jest's testMatch (__tests__/**/*.test.ts(x)) on purpose; ci.yml runs it with node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PLATFORM_PROJECTS,
  RollBackToEmbeddedError,
  assertDebugId,
  locateFile,
  parseUpdatesJson,
  planUploads,
  resolveDistRoot,
  sentryCliArgs,
  withDebugIdField,
} from './lib/ota-sourcemaps.mjs';
import { run } from './upload-ota-sourcemaps.mjs';

test('workflow interpolates published update ids in job env before the upload steps', () => {
  const workflow = readFileSync(new URL('../.eas/workflows/publish-production-update.yml', import.meta.url), 'utf8');
  const job = workflow.split('\n  upload_sourcemaps:\n')[1];
  assert.ok(job, 'source-map upload job exists');
  const [jobConfig, steps] = job.split('\n    steps:\n');
  assert.ok(steps, 'source-map upload steps exist');
  // GOO-823: EAS passed this expression literally when it lived in step env.
  assert.match(jobConfig, /^    env:\n      UPDATES_JSON: \$\{\{ needs\.publish_update\.outputs\.updates_json \}\}$/m);
  assert.doesNotMatch(steps, /UPDATES_JSON:/, 'a step override must not replace the interpolated job value');
});

const IOS_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const ANDROID_ID = 'ffeeddcc-bbaa-4998-8776-655443322110';
const BUNDLES = {
  ios: '_expo/static/js/ios/entry-ea102c54b43534796a0e85151b13069e.hbc',
  android: '_expo/static/js/android/entry-893d9c791f165fdea06783db6724bbe4.hbc',
};
const metadata = (fileMetadata) => ({ version: 0, bundler: 'metro', fileMetadata });
const BOTH = metadata({
  ios: { bundle: BUNDLES.ios, assets: [] },
  android: { bundle: BUNDLES.android, assets: [] },
});
const UPDATES = JSON.stringify([
  { id: 'u-ios', group: 'g1', runtimeVersion: '3c55007e', platform: 'ios' },
  { id: 'u-android', group: 'g1', runtimeVersion: 'c52c8091', platform: 'android' },
]);

// A fake export: the bytes only need to contain (or not) the debug ID marker.
function writeExport({ ids = { ios: IOS_ID, android: ANDROID_ID }, register = true, prefix = '' } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'ota-sourcemaps-test-'));
  const root = join(base, prefix);
  for (const platform of ['ios', 'android']) {
    const bundle = join(root, BUNDLES[platform]);
    mkdirSync(join(bundle, '..'), { recursive: true });
    const marker = register ? `sentry-dbid-${ids[platform]}` : 'no marker';
    writeFileSync(bundle, Buffer.concat([Buffer.from([0xc6, 0x1f, 0xbc, 0x03]), Buffer.from(marker)]));
    writeFileSync(`${bundle}.map`, JSON.stringify({ version: 3, mappings: 'AAAA', debugId: ids[platform] }));
  }
  writeFileSync(join(root, 'metadata.json'), JSON.stringify(BOTH));
  return { base, root };
}

function captureRun(argv, env = {}, spawn) {
  const out = [];
  const err = [];
  const code = run({ argv, env, spawn, log: (m) => out.push(m), error: (m) => err.push(m) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('planUploads maps each platform to its own project and a sibling .map', () => {
  const plan = planUploads(BOTH, '/dist');
  assert.deepEqual(plan, [
    { platform: 'ios', project: 'goodparts-ios', bundlePath: `/dist/${BUNDLES.ios}`, mapPath: `/dist/${BUNDLES.ios}.map` },
    {
      platform: 'android',
      project: 'goodparts-android',
      bundlePath: `/dist/${BUNDLES.android}`,
      mapPath: `/dist/${BUNDLES.android}.map`,
    },
  ]);
  assert.deepEqual(PLATFORM_PROJECTS, { ios: 'goodparts-ios', android: 'goodparts-android' });
});

test('planUploads refuses a missing, extra or non-Hermes platform', () => {
  assert.throws(() => planUploads(metadata({ ios: { bundle: BUNDLES.ios } }), '/d'), /expected exactly \[android, ios\]/);
  assert.throws(
    () => planUploads(metadata({ ...BOTH.fileMetadata, web: { bundle: 'x.js' } }), '/d'),
    /\[android, ios, web\]/,
  );
  assert.throws(
    () => planUploads(metadata({ ios: { bundle: 'a.js' }, android: { bundle: BUNDLES.android } }), '/d'),
    /ios: bundle is "a.js"/,
  );
  assert.throws(() => planUploads({}, '/d'), /no fileMetadata/);
  assert.throws(() => planUploads(undefined, '/d'), /no fileMetadata/);
});

test('assertDebugId accepts a map whose id the bundle registers', () => {
  assert.equal(assertDebugId({ debugId: IOS_ID }, Buffer.from(`..sentry-dbid-${IOS_ID}..`)), IOS_ID);
});

test('assertDebugId names the Metro plugin when the id is absent, malformed or unregistered', () => {
  assert.throws(() => assertDebugId({}, Buffer.from('')), /no valid debugId.*getSentryExpoConfig/);
  assert.throws(() => assertDebugId({ debugId: 'nope' }, Buffer.from('sentry-dbid-nope')), /no valid debugId/);
  assert.throws(() => assertDebugId(null, Buffer.from('')), /no valid debugId/);
  assert.throws(
    () => assertDebugId({ debugId: IOS_ID }, Buffer.from(`sentry-dbid-${ANDROID_ID}`)),
    /does not register sentry-dbid-.*getSentryExpoConfig/,
  );
});

test('withDebugIdField mirrors debugId without mutating the input', () => {
  const map = Object.freeze({ version: 3, debugId: IOS_ID });
  assert.deepEqual(withDebugIdField(map), { version: 3, debugId: IOS_ID, debug_id: IOS_ID });
  assert.equal('debug_id' in map, false);
});

test('parseUpdatesJson returns one update per platform', () => {
  assert.deepEqual(parseUpdatesJson(UPDATES), {
    ios: { id: 'u-ios', group: 'g1', runtimeVersion: '3c55007e' },
    android: { id: 'u-android', group: 'g1', runtimeVersion: 'c52c8091' },
  });
});

test('parseUpdatesJson refuses bad JSON, a non-array, a missing platform, a duplicate and a rollback', () => {
  assert.throws(() => parseUpdatesJson(''), /not JSON/);
  assert.throws(() => parseUpdatesJson('{}'), /not an array/);
  assert.throws(() => parseUpdatesJson(JSON.stringify([{ id: 'a', platform: 'ios' }])), /0 android updates/);
  const dup = JSON.parse(UPDATES).concat({ id: 'x', platform: 'ios' });
  assert.throws(() => parseUpdatesJson(JSON.stringify(dup)), /2 ios updates/);
  const rollback = JSON.parse(UPDATES).map((u) => ({ ...u, isRollBackToEmbedded: u.platform === 'android' }));
  assert.throws(() => parseUpdatesJson(JSON.stringify(rollback)), (e) => {
    assert.ok(e instanceof RollBackToEmbeddedError);
    assert.match(e.message, /android update u-android is a roll back/);
    return true;
  });
});

test('sentryCliArgs passes org, project and URL explicitly and never a release or dist', () => {
  const args = sentryCliArgs({ project: 'goodparts-android', bundle: 'b.hbc', map: 'b.hbc.map' });
  assert.deepEqual(args, [
    '--url',
    'https://sentry.io/',
    'sourcemaps',
    'upload',
    '--org',
    'feeling-mindful',
    '--project',
    'goodparts-android',
    '--debug-id-reference',
    'b.hbc',
    'b.hbc.map',
  ]);
  assert.equal(args.some((a) => /release|dist/.test(a)), false);
});

test('resolveDistRoot finds metadata.json in a directory, at any depth', () => {
  const { base, root } = writeExport({ prefix: 'dist' });
  assert.deepEqual(resolveDistRoot(base), { root, searchRoot: base });
});

test('resolveDistRoot extracts a .tar.gz artifact (by content, whatever its name)', () => {
  const { base } = writeExport({ prefix: 'dist' });
  const archive = join(mkdtempSync(join(tmpdir(), 'ota-sourcemaps-archive-')), 'artifact');
  assert.equal(spawnSync('tar', ['-czf', archive, '-C', base, 'dist']).status, 0);
  const { root, searchRoot } = resolveDistRoot(archive);
  assert.equal(root, join(searchRoot, 'dist'));
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'metadata.json'), 'utf8')), BOTH);
});

const hasZip = spawnSync('zip', ['-v']).status === 0 && spawnSync('unzip', ['-v']).status === 0;
test('resolveDistRoot extracts a .zip artifact', { skip: !hasZip && 'zip/unzip not installed' }, () => {
  const { base } = writeExport({ prefix: 'dist' });
  const archive = join(mkdtempSync(join(tmpdir(), 'ota-sourcemaps-zip-')), 'ota-dist.zip');
  assert.equal(spawnSync('zip', ['-qr', archive, 'dist'], { cwd: base }).status, 0);
  const { root, searchRoot } = resolveDistRoot(archive);
  assert.equal(root, join(searchRoot, 'dist'));
});

test('resolveDistRoot reports an archive that does not extract', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ota-sourcemaps-corrupt-'));
  writeFileSync(join(dir, 'ota-dist.tgz'), Buffer.from([0x1f, 0x8b, 0x00, 0x01, 0x02]));
  assert.throws(() => resolveDistRoot(join(dir, 'ota-dist.tgz')), /could not extract .* with tar/);
});

test('resolveDistRoot refuses a missing path, a plain file, and zero or two metadata.json', () => {
  assert.throws(() => resolveDistRoot('/nonexistent/ota'), /does not exist/);
  const dir = mkdtempSync(join(tmpdir(), 'ota-sourcemaps-bad-'));
  writeFileSync(join(dir, 'plain.txt'), 'hello');
  assert.throws(() => resolveDistRoot(join(dir, 'plain.txt')), /neither a directory nor/);
  assert.throws(() => resolveDistRoot(dir), /found 0/);
  mkdirSync(join(dir, 'a'));
  mkdirSync(join(dir, 'b'));
  writeFileSync(join(dir, 'a', 'metadata.json'), '{}');
  writeFileSync(join(dir, 'b', 'metadata.json'), '{}');
  assert.throws(() => resolveDistRoot(dir), /found 2/);
});

test('locateFile falls back to a unique basename match when the layout is flattened', () => {
  const { base, root } = writeExport();
  const expected = join(root, BUNDLES.ios);
  assert.equal(locateFile(expected, base), expected);
  assert.equal(locateFile(join(base, 'elsewhere', 'entry-ea102c54b43534796a0e85151b13069e.hbc'), base), expected);
  assert.throws(() => locateFile(join(base, 'missing.hbc'), base), /found 0/);
});

test('check passes on an export whose bundles register their debug IDs', () => {
  const { base } = writeExport({ prefix: 'dist' });
  const result = captureRun(['check', base]);
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, new RegExp(`\\[ios\\] project=goodparts-ios debugId=${IOS_ID}`));
  assert.match(result.out, new RegExp(`\\[android\\] project=goodparts-android debugId=${ANDROID_ID}`));
});

test('check fails per platform when the bundles do not register the id (plain getDefaultConfig)', () => {
  const { base } = writeExport({ register: false });
  const result = captureRun(['check', base]);
  assert.equal(result.code, 1);
  assert.match(result.err, /OTA SOURCE MAP CHECK FAILED \[ios\]: bundle does not register/);
  assert.match(result.err, /OTA SOURCE MAP CHECK FAILED \[android\]: bundle does not register/);
});

test('usage errors exit 2', () => {
  assert.equal(captureRun([]).code, 2);
  assert.equal(captureRun(['publish', '/x']).code, 2);
  assert.equal(captureRun(['check']).code, 2);
});

test('upload fails fast without SENTRY_AUTH_TOKEN and never calls sentry-cli', () => {
  const { base } = writeExport();
  const calls = [];
  const result = captureRun(['upload', base], { UPDATES_JSON: UPDATES }, (...a) => calls.push(a));
  assert.equal(result.code, 1);
  assert.match(result.err, /OTA SOURCE MAP UPLOAD FAILED \[all\]: SENTRY_AUTH_TOKEN is not set/);
  assert.equal(calls.length, 0);
});

for (const [label, updatesJson] of [
  ['unset', undefined],
  ['empty', ''],
  ['reshaped', JSON.stringify({ updates: [] })],
]) {
  test(`upload warns and still uploads both platforms when UPDATES_JSON is ${label}`, () => {
    const { base } = writeExport();
    const projects = [];
    const spawn = (_bin, args) => {
      projects.push(args[args.indexOf('--project') + 1]);
      return { status: 0 };
    };
    const env = { SENTRY_AUTH_TOKEN: 't', ...(updatesJson === undefined ? {} : { UPDATES_JSON: updatesJson }) };
    const result = captureRun(['upload', base], env, spawn);
    assert.equal(result.code, 0, result.err);
    assert.deepEqual(projects, ['goodparts-ios', 'goodparts-android']);
    assert.match(result.out, /WARNING: updates_json unreadable .*; continuing without update ids/);
    assert.doesNotMatch(result.out, /update=/);
  });
}

test('upload refuses a roll back to embedded before touching Sentry', () => {
  const { base } = writeExport();
  const calls = [];
  const rollback = JSON.parse(UPDATES).map((u) => ({ ...u, isRollBackToEmbedded: true }));
  const env = { SENTRY_AUTH_TOKEN: 't', UPDATES_JSON: JSON.stringify(rollback) };
  const result = captureRun(['upload', base], env, (...a) => calls.push(a));
  assert.equal(result.code, 1);
  assert.match(result.err, /OTA SOURCE MAP UPLOAD FAILED \[all\]: .* is a roll back to embedded/);
  assert.equal(calls.length, 0);
});

test('upload sends each platform to its project from a staged copy, leaving the artifact untouched', () => {
  const { base, root } = writeExport({ prefix: 'dist' });
  const mapBefore = readFileSync(join(root, `${BUNDLES.ios}.map`), 'utf8');
  const calls = [];
  const spawn = (bin, args, options) => {
    const map = JSON.parse(readFileSync(args.at(-1), 'utf8'));
    calls.push({ bin, args, map, env: options.env });
    return { status: 0 };
  };
  const env = { SENTRY_AUTH_TOKEN: 'secret-token', UPDATES_JSON: UPDATES };
  const result = captureRun(['upload', base], env, spawn);

  assert.equal(result.code, 0, result.err);
  assert.deepEqual(
    calls.map((c) => c.args[c.args.indexOf('--project') + 1]),
    ['goodparts-ios', 'goodparts-android'],
  );
  assert.match(calls[0].bin, /node_modules\/\.bin\/sentry-cli$/);
  assert.equal(calls[0].map.debug_id, IOS_ID);
  assert.equal(calls[1].map.debug_id, ANDROID_ID);
  assert.ok(!calls[0].args.at(-2).startsWith(base), 'uploads a staged copy, not the artifact');
  assert.equal(readFileSync(join(root, `${BUNDLES.ios}.map`), 'utf8'), mapBefore);
  assert.match(result.out, /\[ios\] project=goodparts-ios .* update=u-ios group=g1 runtimeVersion=3c55007e/);
  assert.equal(`${result.out}${result.err}`.includes('secret-token'), false);
});

test('upload tries both platforms and exits 1 when one sentry-cli call fails', () => {
  const { base } = writeExport();
  const projects = [];
  const spawn = (_bin, args) => {
    const project = args[args.indexOf('--project') + 1];
    projects.push(project);
    return project === 'goodparts-ios' ? { status: 1 } : { status: 0 };
  };
  const result = captureRun(['upload', base], { SENTRY_AUTH_TOKEN: 't', UPDATES_JSON: UPDATES }, spawn);
  assert.equal(result.code, 1);
  assert.deepEqual(projects, ['goodparts-ios', 'goodparts-android']);
  assert.match(result.err, /OTA SOURCE MAP UPLOAD FAILED \[ios\]: sentry-cli exited 1/);
  assert.match(result.out, /\[android\] uploaded to goodparts-android/);
});

test('upload reports a spawn error (sentry-cli missing) as a failure', () => {
  const { base } = writeExport();
  const spawn = () => ({ error: new Error('spawn ENOENT'), status: null });
  const result = captureRun(['upload', base], { SENTRY_AUTH_TOKEN: 't', UPDATES_JSON: UPDATES }, spawn);
  assert.equal(result.code, 1);
  assert.match(result.err, /\[android\]: sentry-cli spawn ENOENT/);
});
