#!/usr/bin/env node
// Fails when a tracked file mentions a term that must not appear in this public repository.
//
// The terms themselves are never committed: a list in the repo would publish the very names it
// guards, and a hash list is no better, because hashes of short dictionary words can be
// brute-forced. Instead the terms come from one of two places, newline-separated:
//
//   - the BANNED_TERMS environment variable (a GitHub repository secret in CI), or
//   - a git-ignored `.banned-terms` file at the repository root, for local runs.
//
// When neither is set the check skips with a warning and exits 0, so a fork's PR (which gets no
// secrets) still passes. Matching is case-insensitive and also catches each term spelled
// backwards. A hit is reported as `file:line` only, never with the matched text, so the CI log
// does not leak the term either.
//
// Usage: node scripts/check-banned-terms.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TERMS_FILE = '.banned-terms';
const MIN_TERM_LENGTH = 3;

/** Parse newline-separated terms: trimmed, lower-cased, blank and `#` comment lines dropped. */
export function parseTerms(text) {
  if (typeof text !== 'string') return [];
  const terms = text
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  const tooShort = terms.filter((term) => term.length < MIN_TERM_LENGTH);
  if (tooShort.length > 0) {
    throw new Error(`Every banned term needs at least ${MIN_TERM_LENGTH} characters (${tooShort.length} too short).`);
  }
  return [...new Set(terms)];
}

/** Each term plus its reversed spelling, deduplicated. */
export function expandTerms(terms) {
  const reversed = terms.map((term) => [...term].reverse().join(''));
  return [...new Set([...terms, ...reversed])];
}

/** Where the terms come from: the env var wins over the local file. Returns null when neither is set. */
export function loadTermsSource({ env = process.env, root = process.cwd(), exists = existsSync, read = readFileSync } = {}) {
  const fromEnv = env.BANNED_TERMS;
  if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) {
    return { origin: 'BANNED_TERMS', text: fromEnv };
  }
  const file = join(root, TERMS_FILE);
  if (exists(file)) {
    return { origin: TERMS_FILE, text: read(file, 'utf8') };
  }
  return null;
}

/**
 * The 1-based line numbers in `content` that contain any of `needles` (already lower-cased).
 * Binary content (a NUL byte) is skipped.
 */
export function matchingLines(content, needles) {
  if (content.includes('\u0000')) return [];
  const lines = content.split('\n');
  const hits = [];
  lines.forEach((line, index) => {
    const lower = line.toLowerCase();
    if (needles.some((needle) => lower.includes(needle))) hits.push(index + 1);
  });
  return hits;
}

/** Scan `files` (paths relative to root) and return `file:line` locations only. */
export function scanFiles(files, needles, { root = process.cwd(), read = readFileSync } = {}) {
  const locations = [];
  for (const file of files) {
    if (file === TERMS_FILE) continue;
    let content;
    try {
      content = read(join(root, file), 'utf8');
    } catch {
      continue; // Deleted in the working tree, or not a regular file.
    }
    for (const line of matchingLines(content, needles)) locations.push(`${file}:${line}`);
  }
  return locations;
}

function trackedFiles(root) {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return out.split('\u0000').filter(Boolean);
}

export function main({ env = process.env, root = process.cwd(), log = console.log, warn = console.warn } = {}) {
  const source = loadTermsSource({ env, root });
  if (source === null) {
    warn(`check-banned-terms: skipped. Set BANNED_TERMS or create a git-ignored ${TERMS_FILE} file.`);
    return 0;
  }
  const needles = expandTerms(parseTerms(source.text));
  if (needles.length === 0) {
    warn(`check-banned-terms: skipped. ${source.origin} holds no terms.`);
    return 0;
  }
  const locations = scanFiles(trackedFiles(root), needles, { root });
  if (locations.length === 0) {
    log(`check-banned-terms: no banned terms in tracked files (terms from ${source.origin}).`);
    return 0;
  }
  log(`check-banned-terms: ${locations.length} line(s) mention a banned term:`);
  for (const location of locations) log(`  ${location}`);
  return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`check-banned-terms: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
