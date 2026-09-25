/**
 * How the user was relating to a part in one entry (GOO-377) — recorded per
 * appearance, never averaged. There is deliberately no aggregate: no score, no
 * streak, no "most common stance". The vocabulary is roughly ordered but it is a
 * LABEL, not a number, and nothing here may turn it into one.
 *
 * The same five words exist in SEVEN places, which is a known hazard, not an
 * oversight — the value crosses a process boundary and a network boundary:
 *
 *   1. `backend/worker/src/stages/types.ts` — THE ENFORCEMENT for entries.
 *      The single point where a model-supplied value becomes a stored one.
 *   2. The `CHECK` constraint on `entry_parts.stance` — the backstop, in case
 *      anything ever writes that row without going through (1).
 *   3. The analyze prompt — only a REQUEST. A model can and will return
 *      something else, so nothing downstream may assume it did not.
 *   4. The `CHECK` constraint on `part_visits.stance` (GOO-607).
 *   5. `create_visit`'s own check, which refuses an unknown word with
 *      `invalid_visit_stance` before the insert reaches (4).
 *   6. `data/partStances.ts` — the write side: the words a Visit offers and
 *      sends (GOO-609). backend/scripts/visit-stances.test.mjs fails if it,
 *      (4) and (5) disagree.
 *   7. Here — the display end. This file is why the client survives (3) drifting
 *      ahead of a shipped build: anything it does not recognise degrades
 *      STRUCTURALLY (no chip at all), it is never guessed at or defaulted.
 *
 * Matching is exact and case-sensitive, unlike `mentionTypeGlyph`, which trims and
 * lower-cases. The vocabulary is defined as lower-case; a value arriving in any
 * other spelling did not come from (1), so treating it as recognised would be
 * asserting something about the user's inner life that nothing actually verified.
 *
 * The table is written out rather than derived from a Set of the tokens so the
 * word the user reads can be reworded without a migration or a worker deploy.
 */
const STANCE_LABELS: Record<string, string> = {
  blended: 'blended',
  critical: 'critical',
  observing: 'observing',
  curious: 'curious',
  compassionate: 'compassionate',
};

/**
 * The user-facing word for a recorded stance, or null when there is none to show.
 *
 * Null means "we do not have this", and the caller must render exactly as it would
 * with no stance at all — no chip, no placeholder, no reserved space. That covers a
 * historical row (the column post-dates almost every appearance in the database and
 * is NEVER back-filled with a guess), a row the analyzer left unset, and any value
 * outside the five. An unrecognised stance has no sensible fallback, so unlike
 * `partRoleGlyph` — where an unknown role still has a neutral glyph and "Unsettled"
 * to fall back on — there is nothing to fall back to and it returns null.
 */
export function partStanceLabel(stance: string | null | undefined): string | null {
  // `Object.hasOwn` rather than a bare lookup: STANCE_LABELS is an object literal, so it
  // inherits from Object.prototype, and `STANCE_LABELS['toString']` returns a FUNCTION.
  // `?? null` cannot catch that — a function is neither null nor undefined — so the bare
  // form hands React a function to render for any input colliding with a prototype member
  // ('toString', 'constructor', 'valueOf', 'hasOwnProperty'). Not reachable from the
  // database today, since the CHECK constraint admits only the five labels or NULL, but
  // this function's contract is that ANY unrecognised string yields null, and it is the
  // last line before render.
  //
  // And no `?? null` after the guard: hasOwn has already proved the key is present, so a
  // fallback there would be an unreachable branch — which the 100% branch gate catches.
  if (!stance || !Object.hasOwn(STANCE_LABELS, stance)) return null;
  return STANCE_LABELS[stance];
}
