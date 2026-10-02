/**
 * When Home's entry completion card reads its entry again (GOO-911, decision 033).
 *
 * The insight link and the prompt rewrite land 15 to 80 seconds after 'enriched'. Reads are
 * event-driven first (the debounced prompt sync, a reflection arriving); these fallback offsets
 * cover a run where suggest-prompts writes nothing. Every read is one PostgREST request scoped to
 * one entry, and a card never makes more than MAX_FETCHES of them.
 */

/** How long after 'enriched' the card keeps looking for late arrivals. */
export const WATCH_WINDOW_MS = 120_000;
/** Fallback reads, measured from 'enriched'. The last is the one read at window close. */
export const REFETCH_OFFSETS_MS: readonly number[] = [30_000, 75_000, WATCH_WINDOW_MS];
export const MAX_FETCHES = 8;
/** A timer fires late, and a resume lands a little after the close; either still gets its read. */
export const LATE_TIMER_GRACE_MS = 5_000;

/** Delays from now to each fallback read still ahead. Empty once the last one has passed. */
export function remainingRefetchDelays(enrichedAtMs: number, nowMs: number): number[] {
  const elapsed = nowMs - enrichedAtMs;
  return REFETCH_OFFSETS_MS.filter((offset) => offset > elapsed).map((offset) => offset - elapsed);
}

/**
 * Whether a read may start now: under the cap, inside the card's window (plus any grace). The
 * first read always may: a completion found after its window (the app was away while it
 * finished) still needs one read to say what it found.
 */
export function canFetch(fetchesDone: number, windowEndsAtMs: number, nowMs: number, graceMs = 0): boolean {
  if (fetchesDone === 0) return true;
  return fetchesDone < MAX_FETCHES && nowMs <= windowEndsAtMs + graceMs;
}
