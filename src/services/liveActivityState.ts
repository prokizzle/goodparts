/**
 * What the Live Activity renders, derived purely from the in-flight aggregate.
 *
 * The labels here are a PRIVACY BOUNDARY, not just copy. A Lock Screen is readable
 * by anyone near the phone, so the in-app stage vocabulary ("Listening for parts",
 * "Noticing who came up") must never reach this surface. The bar carries the truth;
 * the words stay generic.
 */
export interface LiveActivityContent {
  /** Neutral, safe to display on a Lock Screen. */
  label: string;
  /** 0-1, clamped. */
  progress: number;
  /**
   * Epoch ms after which iOS should treat the activity as stale.
   *
   * NOT WIRED UP: `expo-widgets@57.0.3` hardcodes `staleDate: nil` at all three of
   * its Swift call sites (start, update, end), and no `staleDate` parameter exists
   * anywhere in its JS API. This value is still computed and carried on the content
   * object so the field is ready the moment a later library version or the push
   * path can apply it, but nothing today reads it. Do not treat its presence here
   * as evidence that staleness is enforced.
   */
  staleAt: number;
  /** True once nothing is in flight, meaning the activity should end. */
  isTerminal: boolean;
}

/**
 * How long an un-refreshed activity stays trustworthy.
 *
 * Sized for Part 1, which has no push path: the only thing that can refresh the
 * activity is the app being foregrounded, so this must outlast a whole pipeline
 * run rather than the gap between two stages. Fifteen minutes clears a normal run
 * and still degrades long before the activity's own 8 hour ceiling. Part 2 should
 * shorten it to a small multiple of the longest stage once pushes arrive.
 *
 * Same caveat as `staleAt`: `expo-widgets@57.0.3` cannot apply a stale date, so this
 * constant is dead weight until the library (or the push path) supports it.
 */
export const STALE_WINDOW_MS = 900_000;

/**
 * Derive the activity's content.
 *
 * `endedCount` exists only to pick the terminal label's plurality, and is passed in
 * rather than remembered so this stays a pure function of its arguments. It is zero
 * whenever work is still in flight.
 *
 * `failedCount` decides whether the terminal label reports success or asks for
 * attention. PRODUCT DECISION: a failure always wins over a success, even when
 * other entries in the same batch finished cleanly. A false "ready" about an entry
 * that failed is the thing this design refuses to ship.
 */
export function liveActivityContent(
  inFlightCount: number,
  leadingProgress: number,
  now: number,
  endedCount: number,
  failedCount: number,
): LiveActivityContent {
  const isTerminal = !Number.isFinite(inFlightCount) || inFlightCount <= 0;
  const clamped = Number.isFinite(leadingProgress) ? Math.min(Math.max(leadingProgress, 0), 1) : 0;
  const label = isTerminal
    ? terminalLabel(endedCount, failedCount)
    : inFlightCount === 1
      ? 'Working on your entry'
      : `Working on ${inFlightCount} entries`;
  return {
    label,
    progress: isTerminal ? 1 : clamped,
    staleAt: now + STALE_WINDOW_MS,
    isTerminal,
  };
}

/**
 * How many entries a finished batch ended with, used only for the terminal label's
 * plurality. Zero while work is still in flight.
 *
 * `max`, not `+`. A job that fails leaves the in-flight set, so during a normal run it
 * is already counted in `previousCount` and adding `failedCount` would double it. On a
 * cold start `previousCount` is still zero because this JS context never saw the work
 * running, so `failedCount` is the only witness that several entries ended.
 *
 * Lives here rather than in the bridge because it is a decision, and decisions in this
 * repo belong in a covered module.
 */
export function endedCountFor(
  inFlightCount: number,
  previousCount: number,
  failedCount: number,
): number {
  if (inFlightCount !== 0) return 0;
  return Math.max(previousCount, failedCount);
}

function terminalLabel(endedCount: number, failedCount: number): string {
  if (failedCount > 0) {
    return endedCount > 1 ? 'Your entries need attention' : 'Your entry needs attention';
  }
  return endedCount > 1 ? 'Your entries are ready' : 'Your entry is ready';
}
