/**
 * How a one-shot move runs under the live Reduce Motion reading (goodparts-jss): on a timing
 * curve of the given token when motion is allowed, never a spring (DESIGN.md). `null` means
 * at once: what Reduce Motion asks for, and what an unknown setting (`null`, still being read)
 * gets, so nothing moves before the OS answers.
 */
export function timingUnlessReduced(reduceMotion: boolean | null, duration: number): { duration: number } | null {
  return reduceMotion === false ? { duration } : null;
}
