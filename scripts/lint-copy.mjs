#!/usr/bin/env node
/**
 * Lints the prose the USER reads — the string literals and JSX text that ship in
 * the app — with vale.
 *
 * This exists because typecheck, tests and coverage all pass with equal
 * enthusiasm whether a button says "Discard recording" or "Dsicard recroding".
 * Copy is the one part of the app that every gate in the pipeline is blind to,
 * and it is the part the user actually looks at. GOO-345 shipped two strings
 * with spaced em dashes into a codebase where no other user-facing string had
 * ever used one; nothing could have caught it.
 *
 * Vale reads prose, not TypeScript, so pointing it at a .tsx file would lint
 * identifiers, import paths and (in this repo especially) very long explanatory
 * comments. The extraction below is the whole trick: strip comments, take the
 * string literals and JSX text that look like sentences, and lint only those —
 * carrying each one's real source line through so a finding points at the code.
 *
 * Usage:
 *   node scripts/lint-copy.mjs [files...]        # defaults to all of src/ and app/
 *   node scripts/lint-copy.mjs --quiet-if-missing ...   # for the editor hook
 *
 * Exit codes: 0 clean, 2 findings. A machine without vale is never blocked — but
 * it IS told, unless --quiet-if-missing is passed. Silence there would report a
 * missing linter as a clean bill of health, which is worse than no check at all.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

const ROOTS = ['src', 'app'];
const LINTABLE = /\.(ts|tsx)$/;

/**
 * Blank out comments while preserving every newline, so the line numbers of what
 * remains still match the file on disk. Deleting them would shift every finding.
 *
 * A scanner rather than a regex, because `//` and `/*` are ordinary characters
 * inside a string: `"https://example.com"` would otherwise start a comment at the
 * `//` and blank the rest of the line — closing quote included — which silently
 * swallows every later literal on that line. Tracking quote state is the only way
 * to tell a comment from a URL.
 */
function stripComments(source) {
  let out = '';
  let i = 0;
  // null when in code, otherwise the quote character we are waiting to close on.
  let quote = null;

  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];

    if (quote) {
      if (c === '\\') {            // escape: copy the pair verbatim
        out += c + (next ?? '');
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      // An unterminated quote cannot span a newline for ' and ", so reset there
      // rather than treating the rest of the file as one string.
      else if (c === '\n' && quote !== '`') quote = null;
      out += c;
      i += 1;
      continue;
    }

    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') { out += ' '; i += 1; }
      continue;
    }
    if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      for (; i < stop; i += 1) out += source[i] === '\n' ? '\n' : ' ';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;

    out += c;
    i += 1;
  }
  return out;
}

/**
 * Strings that are addressed to a machine rather than a person. Cheap to list and
 * far more reliable than trying to detect the opposite: a Sentry tag, a route, an
 * AsyncStorage key and a MIME type all read as "words" to a prose linter.
 */
function isTechnical(text) {
  return (
    /[<>{}$\\]/.test(text) ||          // template/JSX fragments, escapes
    /^[a-z0-9._-]+$/i.test(text) ||    // a single bare token: id, key, enum member
    /\//.test(text) ||                 // paths, routes, MIME types, URLs
    /_/.test(text) ||                  // snake_case: RPC names, columns, statuses
    /^#[0-9a-f]{3,8}$/i.test(text) ||  // colour literals
    /^\d/.test(text)                   // dimensions, versions
  );
}

/**
 * Does this read like something a person is meant to read? Two words minimum, and
 * at least one lowercase letter so SCREAMING_CONSTANTS and acronyms drop out.
 */
function isProse(text) {
  const trimmed = text.trim();
  if (trimmed.length < 8) return false;
  if (!/\s/.test(trimmed)) return false;
  if (!/[a-z]{2}/.test(trimmed)) return false;
  if (!/^[A-Z"'“]/.test(trimmed)) return false;
  return !isTechnical(trimmed);
}

/**
 * Every prose candidate in one file, with the 1-indexed source line it starts on.
 *
 * Each candidate is emitted as ONE line of the temp document, so a vale line number
 * maps back to exactly one entry. Any newline inside a candidate would shift every
 * entry after it and report findings against the wrong file and line — a linter
 * that points somewhere else is worse than one that stays quiet. `collapse` is what
 * upholds that invariant, and the guard before the temp-file write enforces it.
 */
function candidates(source) {
  const code = stripComments(source);
  const found = [];
  const seen = new Set();

  const collapse = (text) => text.replace(/\s+/g, ' ').trim();

  const push = (raw, index) => {
    const text = collapse(raw ?? '');
    const key = `${index}:${text}`;
    if (!text || seen.has(key) || !isProse(text)) return;
    seen.add(key);
    found.push({ text, line: code.slice(0, index).split('\n').length });
  };

  // Quoted string literals. Template literals are deliberately excluded: they are
  // almost always interpolated, and linting a fragment around a ${...} hole
  // produces findings about sentences that never exist at runtime.
  for (const m of code.matchAll(/'([^'\n\\]*)'|"([^"\n\\]*)"/g)) {
    push(m[1] ?? m[2], m.index);
  }
  // JSX text nodes. Newlines are allowed INSIDE the capture on purpose: prettier
  // puts any sentence of real length on its own line under the opening tag, so a
  // newline-free matcher would miss most rendered copy. The collapse above is what
  // makes that safe.
  for (const m of code.matchAll(/>([^<>{}][^<>{}]*)</g)) {
    push(m[1], m.index);
  }

  return found;
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      out.push(...walk(path));
    } else if (LINTABLE.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

function targets(args) {
  const explicit = args.filter((a) => LINTABLE.test(a));
  const files = explicit.length > 0 ? explicit : ROOTS.flatMap(walk);
  return files
    .map((f) => relative(process.cwd(), f))
    // A test file's strings are assertions about copy, not copy. Linting them
    // reports every finding twice and fails on deliberately malformed fixtures.
    .filter((f) => !f.includes('__tests__') && ROOTS.some((r) => f.startsWith(r)));
}

function valeAvailable() {
  try {
    execFileSync('vale', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const args = process.argv.slice(2);
const quietIfMissing = args.includes('--quiet-if-missing');
const files = targets(args);
if (files.length === 0) process.exit(0);

// Never fail a machine that simply does not have vale — this is a safety net for
// prose, not a dependency of the build. But say so when a human asked for a lint,
// or the absent tool reads as a clean result.
if (!valeAvailable()) {
  if (!quietIfMissing) {
    console.error('vale is not installed — copy lint skipped. Install: brew install vale');
  }
  process.exit(0);
}

// One candidate per line, so a vale line number maps straight back to an entry.
const entries = [];
for (const file of files) {
  let source;
  try {
    source = readFileSync(file, 'utf8');
  } catch {
    continue; // deleted between glob and read
  }
  for (const c of candidates(source)) entries.push({ ...c, file });
}
if (entries.length === 0) process.exit(0);

// The line mapping below is arithmetic on this layout, so verify the layout rather
// than trusting it. A stray newline in one entry would silently shift every finding
// after it onto the wrong file.
const multiline = entries.find((e) => e.text.includes('\n'));
if (multiline) {
  console.error(`lint-copy: internal error — candidate spans lines (${multiline.file}:${multiline.line})`);
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), 'goodparts-copy-'));
const doc = join(dir, 'copy.md');
writeFileSync(doc, entries.map((e) => e.text).join('\n\n') + '\n');

/**
 * Everything below distinguishes "vale linted the copy and it was clean" from
 * "vale never linted the copy". Both look like an empty report, and reporting the
 * second as clean is the same false all-clear the missing-vale branch above is
 * careful to avoid — just harder to notice, because the tool IS installed.
 *
 * A config error (`style 'X' does not exist`) is the live example: vale writes it
 * to stderr, exits non-zero, and leaves stdout EMPTY. Parsing `'' || '{}'` yields
 * a perfectly valid report with no alerts in it.
 */
let raw = '';
let valeError = '';
try {
  raw = execFileSync('vale', ['--output=JSON', '--no-exit', doc], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch (err) {
  // A vale that ran and found problems still exits non-zero on some versions, and
  // its stdout is the report either way — so a throw alone does not mean failure.
  raw = err.stdout ?? '';
  valeError = (err.stderr ?? '').trim();
}

function bail(reason, detail) {
  console.error(`lint-copy: ${reason} — copy was NOT linted.`);
  if (detail) console.error(detail.split('\n').slice(0, 6).join('\n'));
  process.exit(1);
}

if (!raw.trim()) {
  if (valeError) bail('vale failed to run', valeError);
  // No stdout and no error: nothing was linted, and we cannot say why.
  bail('vale returned no output', '');
}

let report;
try {
  report = JSON.parse(raw);
} catch {
  bail('vale produced unreadable output', raw.trim());
}

// Vale reports a runtime error as a single object carrying a `Code`, not as the
// path-keyed map of alert arrays. Treating its values as alerts would print
// nonsense and, worse, imply the copy was checked.
if (report && !Array.isArray(report) && typeof report.Code === 'string') {
  bail(`vale error ${report.Code}`, report.Text ?? '');
}

const alerts = Object.values(report).flat();
if (alerts.length === 0) process.exit(0);

for (const alert of alerts) {
  // Entries are separated by a blank line, so entry i occupies md line 2i+1.
  const entry = entries[Math.floor((alert.Line - 1) / 2)];
  if (!entry) continue;
  console.error(
    `${entry.file}:${entry.line}  ${alert.Check}  ${alert.Message}\n    ${entry.text}`,
  );
}
console.error(`\n${alerts.length} copy finding(s). These are strings the user reads.`);
process.exit(2);
