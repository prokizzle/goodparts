import { localDayNumber } from '../src/hooks/useHomePromptOptions';

// Shared by the tests that pick a day on which the daily prompt does what a case needs (the
// onboarding seed changes the pick, a part's pick moves, the pick turns at midnight). The daily
// pick rotates by local day number, which depends on the machine's timezone, so a case finds its
// day rather than hard-coding one.
//
// Kept outside src/: the coverage gate counts every .ts file there, and this one is test code.

export const DAY_MS = 86_400_000;
export const BASE_MS = Date.UTC(2026, 8, 1, 12);
const DAYS_SEARCHED = 60;

/** The first time from BASE_MS, a day apart, whose local day number passes `ok`. Throws when no
 *  day in range does, so a fixture no day fits fails loudly instead of testing nothing. */
export function findDay(ok: (day: number) => boolean): { now: number; day: number } {
  for (let i = 0; i < DAYS_SEARCHED; i += 1) {
    const now = BASE_MS + i * DAY_MS;
    const day = localDayNumber(now);
    if (ok(day)) return { now, day };
  }
  throw new Error('No day in range fits the fixture');
}

/** Pins `Date.now` to the time findDay returns and gives back its day. A spy, so the caller's
 *  `jest.restoreAllMocks()` releases the clock. */
export function pinDay(ok: (day: number) => boolean): number {
  const { now, day } = findDay(ok);
  jest.spyOn(Date, 'now').mockReturnValue(now);
  return day;
}
