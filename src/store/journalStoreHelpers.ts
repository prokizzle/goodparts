import * as Sentry from '@sentry/react-native';
import { toError } from '../utils/errors';
import type { SessionScope } from './sessionScope';
import { SessionUnreadableError } from '../services/sessionUnreadableEscape';
import type { JournalState } from './journalStoreTypes';

/** One budget for auth, pending merge and the first journal load (GOO-529). */
export const BOOTSTRAP_TIMEOUT_MS = 15_000;
/** What that deadline rejects with; bootstrapFailure.ts tells it from every other failure by it. */
export const BOOTSTRAP_TIMEOUT_MESSAGE = 'Loading your journal timed out. Please try again.';

/** Shared so both submit paths reject with the identical, user-facing wording. */
export const SUBMIT_TIMEOUT_MESSAGE = 'Saving timed out. Please try again.';

/**
 * Bound on the caller's post-submit hook. Short on purpose: by the time it runs the
 * entry is already committed, so this is bookkeeping, and a hung hook must never turn
 * a successful save into a rejection the worker would retry.
 */
export const SUBMIT_HOOK_TIMEOUT_MS = 5_000;

// The entry save runs on the decoupled background-transcription worker, which has
// no timeout of its own (removing that avoids turning a slow post-submit reload
// into a false failure + duplicate). So bound the two legs HERE: the irreversible
// SUBMIT is bounded so a hung network can't wedge the single-flight worker; the
// post-submit REFRESH is bounded AND swallowed so a slow reload never fails an
// already-succeeded save. Generous on submit so a genuinely slow (not hung)
// network isn't turned into a spurious retry/duplicate.
export const SUBMIT_TIMEOUT_MS = 45_000;
export const RELOAD_TIMEOUT_MS = 30_000;

/** Feed page size for the initial load and each infinite-scroll page. */
export const PAGE_SIZE = 20;

/** Cap how many entries a full reload re-fetches, so a deeply-scrolled feed
 *  doesn't refetch hundreds/thousands on every loadAll (save / pipeline-complete). */
export const MAX_RELOAD = 200;

/**
 * Insights marked read locally this session, whose server write may not have landed yet.
 *
 * `loadAll` replaces the whole insights array, so an optimistic `isRead` can be clobbered
 * by a reload whose fetch started before the write committed — the card would then show
 * the insight the user just opened, again. This is the set that survives that.
 *
 * Safe to keep for the whole session with no expiry because `isRead` is MONOTONIC: an
 * insight that has been read never becomes unread, so re-applying the flag can only ever
 * agree with the server. That is what makes this a one-line merge rather than a
 * reconciliation with timestamps.
 *
 * Module-level rather than store state: it must not trigger renders of its own, and it is
 * read inside the loadAll mapping rather than by any component. Cleared on reset() so a
 * different account never inherits it.
 */
export const locallyReadInsightIds = new Set<string>();

export function withStoreTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

/**
 * The catch arm of the detail-screen loaders (insight, entry parts/persons, part and mention
 * appearances, related parts, part, mention). They rethrow instead of resolving `[]`/`null`
 * because the screens tell a failed load (inline error + Retry) from an empty one ("not
 * found", "none yet"): swallowing the error rendered every outage as missing data. A session
 * that moved while the request was in flight still resolves empty, failure or not — that
 * answer belongs to an account that is gone, so there is nothing to retry (GOO-556).
 */
export function rethrowUnlessStale<T>(error: unknown, session: SessionScope, empty: T): T {
  if (!session.isCurrent()) return empty;
  throw error;
}

/**
 * Return a detail-loader result only to the session that started its read. These loaders hand
 * rows straight to a screen, so writing no store state is not enough to prevent a session swap
 * from rendering another account's data (GOO-556).
 */
export async function loadForCurrentSession<T>(
  load: () => Promise<T>,
  session: SessionScope,
  empty: T,
): Promise<T> {
  const result = await load();
  return session.isCurrent() ? result : empty;
}

/**
 * Detail loaders report a genuine failed read, but discard any answer once its account changes.
 * Keeping that ordering here stops individual loaders drifting into treating an outage as an
 * empty screen or returning an old account's error to the new one (GOO-556).
 */
export async function loadForCurrentSessionWithMonitoring<T>(
  load: () => Promise<T>,
  session: SessionScope,
  empty: T,
  tags: Record<string, string>,
): Promise<T> {
  try {
    return await loadForCurrentSession(load, session, empty);
  } catch (error) {
    Sentry.captureException(toError(error), { tags });
    return rethrowUnlessStale(error, session, empty);
  }
}

/** What the empty state needs to know about a bootstrap failure that was an unreadable session. */
export function sessionUnreadableFrom(error: unknown): JournalState['sessionUnreadable'] {
  return error instanceof SessionUnreadableError ? { offerFreshStart: error.offerFreshStart } : null;
}
