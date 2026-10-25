/**
 * Whether one part has enough history to say how it has been (GOO-615).
 *
 * The "How has this part been?" card (GOO-603, GOO-617) and the stance arc on part detail
 * (GOO-433) ask the same question: are there enough stance-bearing appearances, over enough
 * time, for "earlier versus lately" to be a true sentence? This is the one gate for both. GOO-433
 * reads `PART_ARC_DENSITY` when it is built; it must not grow a second threshold.
 *
 * Below the gate the card renders nothing at all, not an empty state (GOO-603). Shipping a
 * permanently blank frame is what GOO-433 was deferred to avoid.
 *
 * Not `INSIGHT_ELIGIBILITY` (`src/data/insight-eligibility.ts`): that is generated from the
 * worker's synthesis cadence and gates the whole journal on takes and days. This gates one part
 * on its stances and calendar months.
 */

export const PART_ARC_DENSITY = {
  /**
   * Appearances that carry a stance. Total appearances do not count: rows older than the stance
   * column (GOO-377) say nothing about movement. Five is GOO-433's `parts_ready` bar
   * (`with_stance >= 5` in its re-measurement query).
   */
  minStanceAppearances: 5,
  /**
   * Distinct calendar months with an appearance, counted like GOO-433's
   * `count(distinct date_trunc('month', created_at))`. GOO-433 found two months cannot support a
   * first-versus-recent contrast, so three is the least that leaves an earlier and a recent month
   * apart. Nick chose three over two on 2026-10-24 (relayed by the GOO cycle coordinator).
   */
  minMonthsSpanned: 3,
} as const;

export interface PartDensity {
  /** Every appearance of the part, with or without a stance. */
  readonly appearances: number;
  /** Appearances that carry a stance; never more than `appearances`. */
  readonly stanceAppearances: number;
  /** Distinct calendar months the appearances fall in. */
  readonly monthsSpanned: number;
}

const isCount = (n: number): boolean => Number.isInteger(n) && n >= 0;

/**
 * True when the part clears both thresholds. Counts that cannot be true (negative, fractional,
 * NaN, more stances than appearances, or more months than appearances) read as not eligible: hiding a card is safe, and showing
 * one on bad counts is not.
 */
export function isPartArcEligible(density: PartDensity): boolean {
  const { appearances, stanceAppearances, monthsSpanned } = density;
  if (!isCount(appearances) || !isCount(stanceAppearances) || !isCount(monthsSpanned)) return false;
  if (stanceAppearances > appearances || monthsSpanned > appearances) return false;
  return (
    stanceAppearances >= PART_ARC_DENSITY.minStanceAppearances
    && monthsSpanned >= PART_ARC_DENSITY.minMonthsSpanned
  );
}
