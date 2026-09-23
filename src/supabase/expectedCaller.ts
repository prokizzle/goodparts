/**
 * Telling an account-scoped RPC which account the caller means to act for (GOO-557).
 *
 * `submit_entry`, `submit_audio_entry`, `seed_prompts` and `claim_anonymous_data` take the
 * account from `auth.uid()`, i.e. from whichever session the request carries when it is sent.
 * If a sign-in completes between an action starting and its request going out, the call would
 * run for the new account — a transcript admitted into someone else's journal. The server
 * rejects that with `session_mismatch` when the request names the account it was started for
 * (migration 20260913000001_rpcs_reject_unexpected_caller.sql).
 *
 * Pure, and typed against the one method it needs, so it is tested without supabase-js.
 */

/** The request header `assert_expected_caller()` reads. PostgREST lower-cases header names. */
export const EXPECTED_CALLER_HEADER = 'x-goodparts-expected-uid';

/** The rejection the server raises when the header names a different account. */
export const SESSION_MISMATCH = 'session_mismatch';

interface HeaderSettable<T> {
  setHeader(name: string, value: string): T;
}

/**
 * Returns the request with the expected-caller header set, or unchanged when the caller has no
 * account to state.
 *
 * Unchanged rather than blank when there is none: the server treats a missing or blank header
 * as "no expectation", which is also how installs on older bundles behave, so a caller that
 * genuinely has no uid yet keeps the previous behaviour instead of being rejected.
 */
export function withExpectedCaller<T extends HeaderSettable<T>>(
  request: T,
  expectedUid: string | null | undefined,
): T {
  if (!expectedUid) return request;
  return request.setHeader(EXPECTED_CALLER_HEADER, expectedUid);
}

/** Whether an RPC error is the server refusing a call for an unexpected account. */
export function isSessionMismatch(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const message = (e as { message?: unknown }).message;
  // fromPostgrestError appends diagnostic fields after the original server message.
  return typeof message === 'string' &&
    (message === SESSION_MISMATCH || message.startsWith(`${SESSION_MISMATCH} [`));
}
