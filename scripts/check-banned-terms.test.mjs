// node --test scripts/check-banned-terms.test.mjs
// Dependency-free. The fixtures use made-up words, never a real banned term.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  TERMS_FILE,
  expandTerms,
  loadTermsSource,
  main,
  matchingLines,
  parseTerms,
  scanFiles,
} from './check-banned-terms.mjs';

test('parseTerms trims, lower-cases, dedupes and drops blank and comment lines', () => {
  assert.deepEqual(parseTerms('  Zorblat \n\n# a comment\nzorblat\r\nQuuxly\n'), ['zorblat', 'quuxly']);
});

test('parseTerms returns nothing for a non-string', () => {
  assert.deepEqual(parseTerms(undefined), []);
});

test('parseTerms refuses a term too short to match safely, without echoing it', () => {
  assert.throws(() => parseTerms('ok\nzorblat'), (error) => {
    assert.match(error.message, /at least 3 characters/);
    assert.doesNotMatch(error.message, /\bok\b/);
    return true;
  });
});

test('expandTerms adds each term spelled backwards', () => {
  assert.deepEqual(expandTerms(['zorblat']), ['zorblat', 'talbroz']);
});

test('expandTerms does not duplicate a palindrome', () => {
  assert.deepEqual(expandTerms(['abcba']), ['abcba']);
});

test('loadTermsSource prefers the env var over the local file', () => {
  const source = loadTermsSource({ env: { BANNED_TERMS: 'zorblat' }, root: '/r', exists: () => true, read: () => 'quuxly' });
  assert.deepEqual(source, { origin: 'BANNED_TERMS', text: 'zorblat' });
});

test('loadTermsSource falls back to the git-ignored file when the env var is blank', () => {
  const source = loadTermsSource({ env: { BANNED_TERMS: '  ' }, root: '/r', exists: (p) => p === join('/r', TERMS_FILE), read: () => 'quuxly' });
  assert.deepEqual(source, { origin: TERMS_FILE, text: 'quuxly' });
});

test('loadTermsSource returns null when neither source is set', () => {
  assert.equal(loadTermsSource({ env: {}, root: '/r', exists: () => false }), null);
});

test('matchingLines finds a term case-insensitively and reports 1-based lines', () => {
  assert.deepEqual(matchingLines('one\nthe ZORBLAT app\nthree\ntalbroz', ['zorblat', 'talbroz']), [2, 4]);
});

test('matchingLines skips binary content', () => {
  assert.deepEqual(matchingLines('zorblat\u0000', ['zorblat']), []);
});

test('scanFiles reports file:line only and ignores the terms file itself', () => {
  const files = { 'a.md': 'clean\nZorblat here', [TERMS_FILE]: 'zorblat', 'gone.md': null };
  const read = (path) => {
    const name = path.split('/').pop();
    if (files[name] === null) throw new Error('ENOENT');
    return files[name];
  };
  assert.deepEqual(scanFiles(Object.keys(files), ['zorblat'], { root: '/r', read }), ['a.md:2']);
});

function tempRepo(fileContents) {
  const root = mkdtempSync(join(tmpdir(), 'banned-terms-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  for (const [name, content] of Object.entries(fileContents)) {
    writeFileSync(join(root, name), content);
  }
  execFileSync('git', ['add', '.'], { cwd: root });
  return root;
}

test('main skips with a warning and exit 0 when no terms are configured', () => {
  const root = tempRepo({ 'a.md': 'zorblat' });
  try {
    const warnings = [];
    assert.equal(main({ env: {}, root, log: () => {}, warn: (m) => warnings.push(m) }), 0);
    assert.match(warnings.join('\n'), /skipped/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('main fails on a tracked hit, including a reversed spelling, and never prints the term', () => {
  const root = tempRepo({ 'a.md': 'fine\nZorblat app', 'b.md': 'talbroz', 'c.md': 'clean' });
  try {
    const out = [];
    assert.equal(main({ env: { BANNED_TERMS: 'zorblat' }, root, log: (m) => out.push(m), warn: () => {} }), 1);
    const text = out.join('\n');
    assert.match(text, /a\.md:2/);
    assert.match(text, /b\.md:1/);
    assert.doesNotMatch(text, /c\.md/);
    assert.doesNotMatch(text, /zorblat|talbroz/i);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('main passes when no tracked file mentions a term', () => {
  const root = tempRepo({ 'a.md': 'clean' });
  try {
    assert.equal(main({ env: { BANNED_TERMS: 'zorblat' }, root, log: () => {}, warn: () => {} }), 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
