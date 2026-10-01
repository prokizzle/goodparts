// node --test apps/goodparts/scripts/play-api.test.mjs
// Outside jest's testMatch (__tests__/**/*.test.ts(x)) on purpose; ci.yml runs it with node:test.
// No test here reaches Google: fetch is stubbed, and the script runs stop at the missing key.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PACKAGE_NAME, callApi, resolvePackageName, withEdit } from './lib/play-api.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SR = 'com.feelingmindful.simplerituals';
const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Records every request and answers each with `{ id: 'e1' }` (an edit insert's shape). */
function stubFetch() {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method });
    return new Response(JSON.stringify({ id: 'e1' }), { status: 200 });
  };
  return calls;
}

test('defaults to GoodParts when nothing names a package', () => {
  assert.equal(DEFAULT_PACKAGE_NAME, 'com.feelingmindful.goodparts');
  assert.equal(resolvePackageName(['node', 'x'], {}), DEFAULT_PACKAGE_NAME);
});

test('takes PLAY_PACKAGE_NAME, and rejects one that is set but blank', () => {
  assert.equal(resolvePackageName(['node', 'x'], { PLAY_PACKAGE_NAME: ` ${SR} ` }), SR);
  assert.equal(resolvePackageName(['node', 'x'], {}), DEFAULT_PACKAGE_NAME);
  assert.throws(() => resolvePackageName(['node', 'x'], { PLAY_PACKAGE_NAME: '   ' }), /set but blank/);
  assert.throws(() => resolvePackageName(['node', 'x'], { PLAY_PACKAGE_NAME: '' }), /set but blank/);
});

test('lets --package win over PLAY_PACKAGE_NAME', () => {
  const argv = ['node', 'x', '--package', SR, '--json'];
  assert.equal(resolvePackageName(argv, { PLAY_PACKAGE_NAME: 'com.example.other' }), SR);
});

test('refuses a --package with no value instead of falling back to GoodParts', () => {
  for (const argv of [['node', 'x', '--package'], ['node', 'x', '--package', '--json'], ['node', 'x', '--package', ' ']]) {
    assert.throws(() => resolvePackageName(argv, {}), /--package needs a Play package name/);
  }
});

test('accepts --package=<name>, so the inline form cannot fall back to GoodParts', () => {
  const argv = ['node', 'x', `--package=${SR}`, '--track', 'alpha'];
  assert.equal(resolvePackageName(argv, { PLAY_PACKAGE_NAME: 'com.example.other' }), SR);
  assert.throws(() => resolvePackageName(['node', 'x', '--package='], {}), /--package needs a Play package name/);
  assert.throws(() => resolvePackageName(['node', 'x', '--package=nope'], {}), /"nope" is not a Play package name/);
});

test('refuses a value that is not a package name', () => {
  for (const name of ['simplerituals', 'com..x', '1com.x', 'com.x/../y']) {
    assert.throws(() => resolvePackageName(['node', 'x', '--package', name], {}), /is not a Play package name/);
  }
});

test('callApi addresses the default package unless told otherwise', async () => {
  const calls = stubFetch();
  await callApi('t', 'GET', 'edits/e1/tracks');
  await callApi('t', 'GET', 'edits/e1/tracks', { packageName: SR });
  assert.match(calls[0].url, /\/applications\/com\.feelingmindful\.goodparts\/edits\/e1\/tracks$/);
  assert.match(calls[1].url, /\/applications\/com\.feelingmindful\.simplerituals\/edits\/e1\/tracks$/);
});

test('callApi names the package in a permission failure', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'denied' } }), { status: 403 });
  await assert.rejects(callApi('t', 'GET', 'edits', { packageName: SR }), new RegExp(`Release manager" on the Play app ${SR.replaceAll('.', '\\.')}`));
});

test('withEdit opens and abandons the edit on the same package', async () => {
  const calls = stubFetch();
  const result = await withEdit('t', async (editId) => editId, { packageName: SR });
  assert.equal(result, 'e1');
  assert.deepEqual(
    calls.map(({ method, url }) => `${method} ${url.slice(url.indexOf('/applications/') + 14)}`),
    [`POST ${SR}/edits`, `DELETE ${SR}/edits/e1`],
  );
});

/** Runs a script with a key path that cannot exist, so it stops before any network call. */
function runScript(script, args, env = {}) {
  const base = { ...process.env };
  delete base.PLAY_PACKAGE_NAME;
  return spawnSync(process.execPath, [join(HERE, script), ...args], {
    encoding: 'utf8',
    env: { ...base, ...env, PLAY_SERVICE_ACCOUNT_KEY_PATH: join(HERE, 'no-such-key.json') },
  });
}

test('play-status names the package it reads before anything else', () => {
  const flagged = runScript('play-status.mjs', ['--package', SR]);
  assert.equal(flagged.status, 1);
  assert.match(flagged.stderr, new RegExp(`Reading Play state for ${SR.replaceAll('.', '\\.')}\\n`));
  assert.match(flagged.stderr, /No Play service account/);

  const fromEnv = runScript('play-status.mjs', ['--json'], { PLAY_PACKAGE_NAME: SR });
  assert.match(fromEnv.stderr, /Reading Play state for com\.feelingmindful\.simplerituals/);
  assert.equal(fromEnv.stdout, '');

  const byDefault = runScript('play-status.mjs', []);
  assert.match(byDefault.stderr, /Reading Play state for com\.feelingmindful\.goodparts/);
});

test('play-promote prints the package and rejects a bad one before reading the key', () => {
  const ok = runScript('play-promote.mjs', ['--package', SR, '--track', 'alpha', '--version-code', '3']);
  assert.equal(ok.status, 1);
  assert.match(ok.stdout, /^Play app: com\.feelingmindful\.simplerituals$/m);
  assert.match(ok.stderr, /No Play service account/);

  const bad = runScript('play-promote.mjs', ['--package', 'nope', '--track', 'alpha', '--version-code', '3']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /"nope" is not a Play package name/);
  assert.equal(bad.stdout, '');
});

test('play-promote honours --package=<name>', () => {
  const result = runScript('play-promote.mjs', [`--package=${SR}`, '--track', 'alpha', '--version-code', '3']);
  assert.match(result.stdout + result.stderr, new RegExp(SR.replaceAll('.', '\\.')));
  assert.doesNotMatch(result.stdout + result.stderr, /com\.feelingmindful\.goodparts/);
});

test('play-promote still refuses production for any package', () => {
  const result = runScript('play-promote.mjs', ['--package', SR, '--track', 'production', '--version-code', '3']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Refusing to promote to production/);
});
