const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** The day number that rotates the daily prompt. Offset by the local timezone, so the day
 *  turns at local midnight, not UTC. */
export function localDayNumber(nowMs: number): number {
  return Math.floor((nowMs - new Date(nowMs).getTimezoneOffset() * MINUTE_MS) / DAY_MS);
}

/** How long from `nowMs` until the next local midnight, where `localDayNumber` turns. From the
 *  calendar rather than a fixed day length, so a daylight-saving change is counted. */
export function msUntilNextLocalDay(nowMs: number): number {
  const now = new Date(nowMs);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - nowMs;
}
