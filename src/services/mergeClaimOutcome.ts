/**
 * What a merge-claim redemption did, and what each caller should do about it (GOO-523).
 *
 * `redeemPendingMergeClaim` used to answer with a boolean, "did the journal move". That was
 * enough while bootstrap was its only caller, because bootstrap reloads the journal whatever the
 * answer. A foreground retry does not, so it needs to tell apart outcomes the boolean folded
 * together: nothing to do, someone else is doing it, held for another account, spent, and kept
 * for a later attempt.
 *
 * Pure so every classification is pinned by tests; `supabase/auth.ts`, which acts on it, is
 * outside the coverage gate.
 */

import { isSessionMismatch } from '../supabase/expectedCaller';
import { isNoSupabaseSession } from '../supabase/sessionRead';
import type { ClaimGateSnapshot } from './mergeClaimGate';

export type MergeClaimCaller = 'bootstrap' | 'foreground';

export type ClaimRpcFailure =
  | 'aborted'
  | 'session_mismatch'
  | 'claim_not_found'
  | 'not_anonymous'
  | 'cannot_claim_self'
  | 'session_moved'
  | 'error';

export type ObservableClaimFailure = 'claim_not_found' | 'not_anonymous';

export type PendingClaimOutcome =
  /** Another claim actor holds the gate; it owns the outcome. */
  | { kind: 'busy' }
  /** No claim is pending. */
  | { kind: 'none' }
  /** A claim is pending but this session may not redeem it. Nothing was sent or changed. */
  | { kind: 'held'; reason: 'destination' | 'destination-unknown' | 'not-permanent' | 'session-moved' }
  | { kind: 'merged' }
  /** The server says the claim can never succeed; it has been cleared. */
  | { kind: 'spent'; reason: 'claim_not_found' | 'not_anonymous' | 'cannot_claim_self' }
  /** The attempt failed without spending the claim; it stays for a later attempt. */
  | { kind: 'kept'; reason: 'aborted' | 'session_mismatch' | 'session_moved' | 'error' };

const SPENT_CODES = ['claim_not_found', 'not_anonymous', 'cannot_claim_self'] as const;

export function isObservableClaimFailure(failure: ClaimRpcFailure): failure is ObservableClaimFailure {
  return failure === 'claim_not_found' || failure === 'not_anonymous';
}

function messageOf(error: unknown): string {
  if (typeof error !== 'object' || error === null) return '';
  const { message } = error as { message?: unknown };
  return typeof message === 'string' ? message : '';
}

/**
 * Names a failed `claim_anonymous_data` call. First match wins, and the order is the point:
 *
 * An abort comes first because it says nothing about the server. The request may have committed
 * after the client stopped listening, so it can never be read as spent, whatever the error
 * text says.
 *
 * The server's own codes come before "the session moved", because a code is a fact about the
 * claim and a session change is only a reason the client might have failed.
 */
export function classifyClaimFailure(
  error: unknown,
  context: { aborted: boolean; sessionMoved: boolean },
): ClaimRpcFailure {
  if (context.aborted) return 'aborted';
  if (isSessionMismatch(error)) return 'session_mismatch';
  const message = messageOf(error);
  const code = SPENT_CODES.find((c) => message.includes(c));
  if (code) return code;
  if (isNoSupabaseSession(error) || context.sessionMoved) return 'session_moved';
  return 'error';
}

export function outcomeForFailure(failure: ClaimRpcFailure): PendingClaimOutcome {
  switch (failure) {
    case 'claim_not_found':
    case 'not_anonymous':
    case 'cannot_claim_self':
      return { kind: 'spent', reason: failure };
    default:
      return { kind: 'kept', reason: failure };
  }
}

/**
 * Whether a caller that does not reload on its own must reload the journal after this outcome.
 *
 * `claim_not_found` counts, not only `merged`. An earlier attempt whose response was lost, or
 * that was aborted after the server committed, shows up on the NEXT attempt as `claim_not_found`:
 * the rows moved, and nothing has loaded them. An extra reload after a genuinely expired claim
 * costs one refresh.
 */
export function reloadOwedAfter(outcome: PendingClaimOutcome): boolean {
  if (outcome.kind === 'merged') return true;
  return outcome.kind === 'spent' && outcome.reason === 'claim_not_found';
}

/**
 * Whether a failure is worth a Sentry event.
 *
 * Silent: the guard refusing a call made under a session that has already gone
 * (`session_mismatch`, `session_moved`) and `cannot_claim_self`, whose sign-in never switched.
 * Observable spent outcomes (`claim_not_found`, `not_anonymous`) are reported so a claim that is
 * gone, and no longer retrying, does not disappear in silence (GOO-524).
 *
 * A foreground retry reports a real failure once per token. It runs on every resume, and an
 * offline device would otherwise send the same event on each one for as long as the claim lives.
 */
export function shouldReportClaimFailure(
  failure: ClaimRpcFailure,
  caller: MergeClaimCaller,
  alreadyReportedForToken: boolean,
): boolean {
  if (isObservableClaimFailure(failure)) {
    if (caller === 'bootstrap') return true;
    return !alreadyReportedForToken;
  }
  if (failure !== 'error' && failure !== 'aborted') return false;
  if (caller === 'bootstrap') return true;
  return !alreadyReportedForToken;
}

/**
 * Whether the gate has been held long enough to be reported as wedged. A hang the claim RPC's
 * abort cannot reach — a stuck token refresh or SecureStore call before the request is sent —
 * would otherwise disable every retry silently.
 */
export function isGateWedged(
  snapshot: ClaimGateSnapshot | null,
  nowMs: number,
  thresholdMs: number,
): snapshot is ClaimGateSnapshot {
  return snapshot !== null && nowMs - snapshot.heldSinceMs >= thresholdMs;
}
