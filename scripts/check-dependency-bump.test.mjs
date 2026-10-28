// node --test apps/goodparts/scripts/check-dependency-bump.test.mjs
// Outside jest's testMatch on purpose. ci.yml runs it in the `deps` job, after the base install
// that supplies `semver`. Offline: no test reaches npm or git.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attributablePackages,
  classifyMisaligned,
  headExpoVersion,
  otaReport,
  sdkMajorBump,
  selectBaseline,
} from './check-dependency-bump.mjs';

// Two SDKs' pins, trimmed to the packages these tests touch.
const SDK57 = { 'expo-audio': '~57.0.5', 'react-native': '0.86.3', 'react-native-reanimated': '4.5.1' };
const SDK58 = { 'expo-audio': '~58.0.10', 'react-native': '0.88.0', 'react-native-reanimated': '4.7.1' };

const pkg = (expo, extra = {}) => ({ dependencies: { expo, ...extra } });

test('an expo major change is a bump, read from the two package.json ranges', () => {
  assert.deepEqual(sdkMajorBump(pkg('~57.0.24'), pkg('~58.0.20')), { from: 57, to: 58 });
});

test('a patch or minor inside the same expo major is not a bump', () => {
  assert.equal(sdkMajorBump(pkg('~57.0.24'), pkg('~57.0.26')), null);
  assert.equal(sdkMajorBump(pkg('~58.0.20'), pkg('^58.1.0')), null);
});

test('a missing or unparseable expo range is not a bump, so the base baseline stays', () => {
  assert.equal(sdkMajorBump({}, pkg('~58.0.20')), null);
  assert.equal(sdkMajorBump(pkg('~57.0.24'), {}), null);
  assert.equal(sdkMajorBump(pkg('github:expo/expo'), pkg('~58.0.20')), null);
});

test('the head SDK version is the locked one when it satisfies the declared range', () => {
  const lock = { packages: { 'node_modules/expo': { version: '58.0.21' } } };
  assert.equal(headExpoVersion(pkg('~58.0.20'), lock), '58.0.21');
});

test('the head SDK version falls back to the range floor when the lock disagrees or is absent', () => {
  const stale = { packages: { 'node_modules/expo': { version: '57.0.26' } } };
  assert.equal(headExpoVersion(pkg('~58.0.20'), stale), '58.0.20');
  assert.equal(headExpoVersion(pkg('~58.0.20'), {}), '58.0.20');
});

test('same major: the base tree baseline is used and the head reader is never called', () => {
  const chosen = selectBaseline({
    bump: null,
    readBase: () => SDK57,
    readHead: () => assert.fail('head baseline read without a major bump'),
  });
  assert.deepEqual(chosen, { baseline: SDK57, source: 'base' });
});

test('major bump: the head SDK baseline is used', () => {
  const chosen = selectBaseline({ bump: { from: 57, to: 58 }, readBase: () => SDK57, readHead: () => SDK58 });
  assert.deepEqual(chosen, { baseline: SDK58, source: 'head' });
});

test('major bump: an unreadable head baseline fails closed rather than passing everything', () => {
  assert.throws(
    () =>
      selectBaseline({
        bump: { from: 57, to: 58 },
        readBase: () => SDK57,
        readHead: () => {
          throw new Error('npm pack failed');
        },
      }),
    /SDK 58.*npm pack failed/s,
  );
});

test('same major: a pin moved off the base SDK is introduced and fails', () => {
  const head = { expo: '~57.0.24', 'expo-audio': '~58.0.10' };
  const { introduced, inherited } = classifyMisaligned(head, new Set(['expo-audio']), SDK57);
  assert.deepEqual(introduced.map((m) => m.pkg), ['expo-audio']);
  assert.equal(inherited.length, 0);
});

test('major bump: pins aligned to the new SDK pass against the head baseline', () => {
  const head = { expo: '~58.0.20', 'expo-audio': '~58.0.10', 'react-native': '0.88.0', 'react-native-reanimated': '4.7.1' };
  const changed = new Set(Object.keys(head));
  assert.equal(classifyMisaligned(head, changed, SDK58).introduced.length, 0);
  // The same tree against the old SDK is the failure this gate used to report.
  assert.equal(classifyMisaligned(head, changed, SDK57).introduced.length, 3);
});

test('major bump: a pin off the new SDK still fails', () => {
  const head = { expo: '~58.0.20', 'expo-audio': '~58.0.10', 'react-native': '0.88.0', 'react-native-reanimated': '4.5.1' };
  const { introduced } = classifyMisaligned(head, new Set(Object.keys(head)), SDK58);
  assert.deepEqual(introduced, [
    { pkg: 'react-native-reanimated', declared: '4.5.1', expected: '4.7.1', introduced: true },
  ]);
});

test('major bump: a pin left at the old SDK version fails, not filed as inherited drift', () => {
  // Unchanged between base and head, so not in the PR's diff. The upgrade still owns it.
  const head = { expo: '~58.0.20', 'expo-audio': '~58.0.10', 'react-native-reanimated': '4.5.1' };
  const owned = attributablePackages(new Set(['expo', 'expo-audio']), head, { from: 57, to: 58 });
  const { introduced, inherited } = classifyMisaligned(head, owned, SDK58);
  assert.deepEqual(introduced.map((m) => m.pkg), ['react-native-reanimated']);
  assert.equal(inherited.length, 0);
});

test('same major: only the packages this PR changed are attributable', () => {
  const changed = new Set(['expo-audio']);
  assert.equal(attributablePackages(changed, { expo: '~57.0.24', 'expo-audio': '~57.0.6' }, null), changed);
});

test('the OTA-severance warning still prints for native packages in a major bump', () => {
  const report = otaReport({ scriptsChanged: false, nativeCandidates: ['expo', 'react-native'], changedCount: 2 });
  assert.match(report, /OTA SEVERANCE, possible/);
  assert.match(report, /expo, react-native/);
});

test('a scripts change makes the OTA severance certain', () => {
  const report = otaReport({ scriptsChanged: true, nativeCandidates: [], changedCount: 1 });
  assert.match(report, /OTA SEVERANCE, certain/);
});
