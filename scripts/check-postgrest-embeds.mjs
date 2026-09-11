#!/usr/bin/env node
/**
 * Fails when a PostgREST select in src/supabase/ embeds a relation the live schema
 * does not have.
 *
 * This exists because of an outage nothing else could have caught. #205 added
 * `insight_entries(entries(...))` to loadInsights while the migration creating that
 * table lived in the other repo and had never been committed. PostgREST rejects the
 * WHOLE select when it cannot resolve an embed:
 *
 *     400 PGRST200
 *     Could not find a relationship between 'insights' and 'insight_entries'
 *     in the schema cache
 *
 * The reader threw, it was the only unguarded member of a Promise.all, and every tab
 * in the app showed an error state. Typecheck passed. 1058 tests passed. None of them
 * talk to a database, so a query naming a table that does not exist is invisible to
 * every other gate in the pipeline — exactly like the Metro resolution failure #217
 * fixed by adding a bundle step.
 *
 * The check is deliberately schema-shaped rather than query-shaped: it asks PostgREST
 * what tables it can see and compares, rather than executing the app's queries, so it
 * needs no user data, no auth beyond the public anon key, and returns no rows.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SOURCE_DIR = 'src/supabase';
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_KEY;

if (!url || !key) {
  console.error(
    'check-postgrest-embeds: EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY are required.\n' +
      'In CI these come from repository secrets; locally they come from .env.local.',
  );
  process.exit(1);
}

/**
 * Relation names embedded in a `.select(...)` argument.
 *
 * PostgREST embed syntax is `relation(cols)`, and embeds nest. A bare column never has
 * a parenthesis after it, so `name(` is the whole signal. Casts (`col::type`) and
 * renames (`alias:col`) never precede `(`, so they cannot produce a false positive.
 */
function embeddedRelations(selectArg) {
  return [...selectArg.matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)\(/g)].map((m) => m[1]);
}

/**
 * Every string literal in the file.
 *
 * Deliberately NOT "the arguments to .select()". Select strings are routinely built from
 * named constants and concatenation — loadInsights composes
 * `${INSIGHT_COLUMNS},${INSIGHT_EVIDENCE_EMBED}` — so matching on the call site misses
 * exactly the code this check exists for. An earlier version of this script did, found
 * zero embeds, and passed while the app was broken.
 *
 * Scanning every literal over-collects rather than under-collects, which is the right
 * direction: a false positive is a loud failure someone investigates, a false negative
 * is another outage.
 */
function stringLiterals(source) {
  return [...source.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)]
    .map((m) => m[1] ?? m[2])
    // A PostgREST select contains no whitespace — spaces would have to be encoded — so
    // requiring that excludes prose (error messages, comments-as-strings) which is where
    // every false positive came from, without excluding any real select string.
    .filter((s) => s && s.includes('(') && !/\s/.test(s));
}

/**
 * Whether PostgREST can see this relation at all.
 *
 * Existence and permission are different answers and only one of them is a bug here:
 *
 *   404 PGRST205  the table does not exist          <- what broke production
 *   401 42501     it exists, this role cannot read  <- fine; insight_entries is exactly
 *                                                      this, anon's grants are revoked
 *   200           it exists and is readable
 *
 * So only PGRST205 fails the check. Treating a permission error as absence would make
 * this fail on every correctly-locked-down table.
 *
 * `limit=0` returns no rows — the check never reads user data.
 */
async function relationExists(relation) {
  const res = await fetch(`${url}/rest/v1/${relation}?limit=0`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (res.status !== 404) return true;
  const body = await res.json().catch(() => ({}));
  return body.code !== 'PGRST205';
}

// Sanity-check the probe itself before trusting a pass: a name that cannot exist must
// come back missing. Without this, a misconfigured URL that 200s everything would let
// the check pass vacuously and report success while verifying nothing.
if (await relationExists('goodparts_probe_should_not_exist')) {
  console.error(
    'check-postgrest-embeds: the probe reported a nonexistent table as present.\n' +
      'The endpoint is not behaving like PostgREST; refusing to pass vacuously.',
  );
  process.exit(1);
}

const relations = new Map();
for (const file of readdirSync(SOURCE_DIR).filter((f) => f.endsWith('.ts'))) {
  const source = readFileSync(join(SOURCE_DIR, file), 'utf8');
  for (const literal of stringLiterals(source)) {
    for (const relation of embeddedRelations(literal)) {
      if (!relations.has(relation)) relations.set(relation, { file, select: literal.slice(0, 90) });
    }
  }
}

const checked = relations.size;

// Refuse to pass vacuously. If the extraction finds nothing, the extraction is broken —
// this codebase embeds relations in several readers — and a green check would mean the
// opposite of what it claims. This is not hypothetical: the first version of this script
// matched on `.select(` call sites, found zero, and passed while production was down.
if (checked === 0) {
  console.error(
    `check-postgrest-embeds: found no embedded relations in ${SOURCE_DIR}.\n` +
      'That means the extraction is broken, not that the code is clean. Failing loudly.',
  );
  process.exit(1);
}
const missing = [];
for (const [relation, where] of relations) {
  if (!(await relationExists(relation))) missing.push({ relation, ...where });
}

if (missing.length > 0) {
  console.error(`check-postgrest-embeds: ${missing.length} embed(s) the live schema cannot resolve.\n`);
  for (const m of missing) {
    console.error(`  ${SOURCE_DIR}/${m.file}  ->  ${m.relation}`);
    console.error(`    in select: ${m.select}...`);
    console.error(`    PostgREST will answer this select with 400 PGRST200, not partial data.\n`);
  }
  console.error('If the table is new, its migration has not been deployed yet.');
  process.exit(1);
}

console.log(`check-postgrest-embeds: ${checked} embed(s) across ${SOURCE_DIR} all resolve against the live schema.`);
