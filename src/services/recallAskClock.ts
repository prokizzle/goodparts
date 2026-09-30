/**
 * When the user last asked their journal (GOO-788), for groundedRecall's cooldown.
 *
 * Module memory, not screen state, so leaving and re-entering the ask screen does not reset the
 * cooldown. Nothing is persisted: a question's time is not a record the app keeps (decision 031),
 * and a relaunch clearing it is harmless because the server's daily cap still holds. The store
 * resets it with the rest of an account's session memory.
 */

let lastAskedAt: number | null = null;

export function readLastAskedAt(): number | null {
  return lastAskedAt;
}

/** Mark an ask at `now`. Returns the previous value, for `restoreLastAskedAt`. */
export function markAsked(now: number): number | null {
  const previous = lastAskedAt;
  lastAskedAt = now;
  return previous;
}

/**
 * Put back the value `markAsked` replaced, but only while `now` is still the latest ask. Used when
 * an ask answered nothing and may be retried, so the retry is not refused as a cooldown.
 */
export function restoreLastAskedAt(markedAt: number, previous: number | null): void {
  if (lastAskedAt === markedAt) lastAskedAt = previous;
}

/** Forget every ask: sign-out, account switch, and tests. */
export function resetRecallClock(): void {
  lastAskedAt = null;
}
