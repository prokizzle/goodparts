/**
 * The bounded, user-chosen way out of a session blob that cannot be read (GOO-535).
 *
 * `ensureSupabaseAuth` refuses to mint an anonymous user while a persisted session blob is
 * present or unreadable (GOO-490): minting over a session that is only TEMPORARILY unreadable
 * orphans a journal. A permanently invalidated Android Keystore key produces that refusal on
 * every launch, forever, and nothing else gets the user out. So the app counts unreadable
 * LAUNCHES, and once the count says this is not a blip it offers the user a choice — never an
 * automatic account. Retries inside one launch do not count: a Keystore hiccup can fail several
 * taps in a row and still recover on the next cold start.
 *
 * Pure so every rule is tested; the I/O is in `src/supabase/config.ts`.
 */

import type { SecureStoreFailureKind } from './secureStoreAccess';

/** Unreadable launches before the fresh start is offered. */
export const UNREADABLE_LAUNCHES_BEFORE_FRESH_START = 3;

/** AsyncStorage key for the count. Non-secret: it holds a number, never a token. */
export const SESSION_UNREADABLE_COUNT_KEY = 'goodparts.sessionUnreadableLaunches';

export const SESSION_UNREADABLE_ERROR_TEXT = "Couldn't open your journal on this device. Tap to try again.";
export const FRESH_START_ACTION_LABEL = 'Start fresh on this device';
export const FRESH_START_CONFIRM_TITLE = 'Start a new journal here?';
export const FRESH_START_CONFIRM_BODY =
  "This device can't unlock your previous journal. If you'd signed in before, sign in again afterwards to get it back. If you never signed in, the earlier entries can't be recovered.";
export const FRESH_START_CONFIRM_BUTTON = 'Start fresh';

/** The stored count, or 0 for anything that is not a whole, non-negative decimal number. */
export function parseUnreadableCount(raw: string | null): number {
  if (raw === null || !/^\d+$/.test(raw)) return 0;
  return Number(raw);
}

/**
 * The count after an unreadable bootstrap: at most one more per process launch, so a Retry
 * tapped inside the same launch never moves it.
 */
export function nextUnreadableCount(prev: number, alreadyCountedThisLaunch: boolean): number {
  const base = Number.isFinite(prev) && prev > 0 ? prev : 0;
  return alreadyCountedThisLaunch ? base : base + 1;
}

/**
 * Whether a refused bootstrap counts toward the offer. A locked iOS keychain (before first
 * unlock, or a background wake while locked) is transient by definition: counting it would
 * raise the offer on a device whose session reads the moment it is unlocked. Every other
 * refusal counts, including one with no read failure behind it (a blob present but unusable).
 */
export function shouldCountUnreadableLaunch(failure: SecureStoreFailureKind | null): boolean {
  return failure !== 'interaction-denied';
}

/** Whether enough launches have failed the same way to offer starting fresh. */
export function offerFreshStart(count: number): boolean {
  return count >= UNREADABLE_LAUNCHES_BEFORE_FRESH_START;
}

/**
 * What the bootstrap throws when it refuses to mint over an unreadable session blob.
 *
 * Defined here rather than in `config.ts` (which re-exports it) so the journal store can tell
 * this case apart without importing the Supabase client, which its tests mock wholesale.
 */
export class SessionUnreadableError extends Error {
  readonly offerFreshStart: boolean;

  constructor(offerFreshStart: boolean) {
    // User-safe: says what happened and what to do, and carries no storage detail.
    super('Your session could not be read from secure storage. Please try again.');
    this.name = 'SessionUnreadableError';
    this.offerFreshStart = offerFreshStart;
  }
}
