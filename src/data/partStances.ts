/**
 * The stance words a part Visit may send (GOO-609): the app's write side of the GOO-377 vocabulary.
 *
 * A stance is a LABEL for how the user met a part, never a number, and nothing may average it.
 * The same five words are restated wherever the value crosses a boundary:
 *
 *   - backend/worker/src/stages/types.ts: the `stance` union and VALID_STANCES, which enforce
 *     what the analyzer may store on an entry.
 *   - The `entry_parts_stance_known` CHECK (20260813000002_entry_parts_stance.sql).
 *   - The `part_visits.stance` CHECK and create_visit's own check
 *     (20260925000003_part_visits.sql).
 *   - `components/partStanceLabel.ts`: the display end, which drops any word it does not know.
 *   - Here: the words the Visit offers and sends.
 *
 * backend/scripts/visit-stances.test.mjs fails if this list and create_visit's differ. A word the
 * server refuses fails the save as `invalid_visit_stance`, which the Visit cannot retry.
 */

export const PART_STANCES = ['blended', 'critical', 'observing', 'curious', 'compassionate'] as const;

export type PartStance = (typeof PART_STANCES)[number];

/** Exact and case-sensitive, like partStanceLabel: create_visit neither trims nor folds case. */
export function isPartStance(value: unknown): value is PartStance {
  return typeof value === 'string' && (PART_STANCES as readonly string[]).includes(value);
}

/** Alphabetical, so the picker never reads as a ladder (GOO-377, decision 017). */
export const PART_STANCE_PICKER_ORDER: readonly PartStance[] = [...PART_STANCES].sort();
