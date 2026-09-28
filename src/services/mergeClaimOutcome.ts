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

export type PendingClaimOutcome = (
  /** Another claim actor holds the gate; it owns the outcome. */
  | { kind: 'busy' }
  /** No claim is pending. */
  | { kind: 'none' }
  /** A claim is pending but this session may not redeem it. Nothing was sent or changed. */
  | { kind: 'held'; reason: 'destination' | 'destination-unknown' | 'not-permanent' | 'session-moved' }
  | { kind: 'merged' }
  /**
   * The server says the claim can never succeed; it has been cleared. `repeat`: this process had
   * already seen this token settle, redeemed or refused as spent, so the clear after that did not
   * persist (the storage adapter swallows a failed delete) and the same token was refused again.
   * `consumed`, on `claim_not_found` only: the claim cannot have expired, so an earlier attempt used
   * it; see `claimNotFoundProvesConsumed`.
   */
  | {
      kind: 'spent';
      reason: 'claim_not_found' | 'not_anonymous' | 'cannot_claim_self';
      repeat?: true;
      consumed?: true;
    }
  /** The attempt failed without spending the claim; it stays for a later attempt. */
  | { kind: 'kept'; reason: 'aborted' | 'session_mismatch' | 'session_moved' | 'error' }
) & {
  /** Per-claim results when one redeem pass attempted multiple claims. */
  readonly outcomes?: readonly PendingClaimOutcome[];
};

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

/**
 * What auth.ts knows about the token beyond the server's answer, from `mergeClaimTokenLedger`. Kept
 * outcomes ignore both.
 *
 * `settledBefore`: this process already saw the same token settle, redeemed or refused as spent.
 * `consumed`: `claimNotFoundProvesConsumed` holds for the token; only `claim_not_found` uses it.
 */
export interface ClaimFailureEvidence {
  readonly settledBefore?: boolean;
  readonly consumed?: boolean;
}

export function outcomeForFailure(
  failure: ClaimRpcFailure,
  evidence: ClaimFailureEvidence = {},
): PendingClaimOutcome {
  switch (failure) {
    case 'claim_not_found':
    case 'not_anonymous':
    case 'cannot_claim_self':
      return {
        kind: 'spent',
        reason: failure,
        ...(evidence.settledBefore ? { repeat: true as const } : {}),
        ...(evidence.consumed && failure === 'claim_not_found' ? { consumed: true as const } : {}),
      };
    default:
      return { kind: 'kept', reason: failure };
  }
}

/**
 * How long after this process started minting a claim a `claim_not_found` still proves the claim
 * was consumed rather than expired. It was set under the server's old one-hour lifetime
 * (`merge_claim_ttl()`), with margin for wall-clock adjustments. GOO-545 raised that lifetime to 24
 * hours, which only makes a proof inside this window safer, so it is left where it was rather
 * than widened (GOO-750).
 */
export const MERGE_CLAIM_CONSUMED_PROOF_MS = 45 * 60_000;

/**
 * Whether a `claim_not_found` proves the claim was consumed (GOO-524 review).
 *
 * The server raises it when no unconsumed claim younger than its lifetime matches the token. A token
 * this process minted less than that lifetime ago cannot have expired, so an earlier redemption used
 * it: a response that was lost, an abort after the server committed, or a success whose clear did
 * not persist. The rows are already in the account, and saying they could not be confirmed would be
 * a false alarm over a journal that has them. Measured from before the mint request to after the
 * answer, so it overcounts the server's own elapsed time. A clock that went backwards proves nothing,
 * and neither does a token this process did not mint (a cold launch): that one keeps the neutral
 * notice.
 */
export function claimNotFoundProvesConsumed(
  mintStartedAtMs: number | undefined,
  answeredAtMs: number,
): boolean {
  if (mintStartedAtMs === undefined) return false;
  const elapsed = answeredAtMs - mintStartedAtMs;
  return elapsed >= 0 && elapsed < MERGE_CLAIM_CONSUMED_PROOF_MS;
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
  if (outcome.outcomes) return outcome.outcomes.some(reloadOwedAfter);
  if (outcome.kind === 'merged') return true;
  return outcome.kind === 'spent' && outcome.reason === 'claim_not_found';
}

/**
 * Whether an outcome proves the anonymous journal moved into the account that asked, so the takes
 * still queued under the anonymous uid may be re-owned by it (GOO-526).
 *
 * Stricter than {@link reloadOwedAfter} on purpose. A reload after a `claim_not_found` that only
 * expired costs one refresh; re-owning takes after it would put a recording in an account the
 * anonymous journal never reached. So only two outcomes count: a redemption the server answered as
 * done, and a `claim_not_found` for a token this process minted too recently to have expired
 * (`consumed`). A `repeat` of either still counts: re-owning is idempotent.
 */
export function provesMergeCommitted(outcome: PendingClaimOutcome): boolean {
  if (outcome.outcomes) return outcome.outcomes.some(provesMergeCommitted);
  if (outcome.kind === 'merged') return true;
  return outcome.kind === 'spent' && outcome.reason === 'claim_not_found' && outcome.consumed === true;
}

/** A `claim_not_found` notice waiting for the reload owed to `uid` to land. */
export interface OwedClaimNotice {
  readonly uid: string;
}

/** One point at which the retry learns something that bears on a spent claim's notice. */
export interface ClaimNoticeStep {
  /** The account this step redeemed or reloaded for. */
  readonly uid: string;
  readonly outcome: PendingClaimOutcome;
  /** Whether this outcome object reaches the notice for the first time. The bootstrap hands one over twice. */
  readonly fresh: boolean;
  /** Whether a reload for `uid` landed; null when none ran, or when the store is no longer on `uid`. */
  readonly loadLanded: boolean | null;
}

export interface ClaimNoticeDecision {
  readonly owed: OwedClaimNotice | null;
  readonly publish: ObservableClaimFailure | null;
}

/**
 * When the user is told that a deferred merge claim came back spent (GOO-524).
 *
 * `not_anonymous` is shown at once. The server refused before moving or deleting anything and no
 * reload is owed, so nothing still to come can change what the notice says.
 *
 * `claim_not_found` waits for the reload it owes to land for the same account. The server gives that
 * answer both for a claim that expired and for one an earlier attempt already consumed, and a reload
 * still to come may put moved rows on screen, so showing it while one is pending could be contradicted
 * a moment later. A landed reload is not proof that rows moved either: it decides only when the notice
 * shows, never whether. Telling consumed from expired in general needs a signal from the server
 * (GOO-545); the one case the client can prove, a token it minted too recently to have expired, is
 * marked `consumed` and treated like a merge: its reload is still owed, and it is not shown.
 *
 * An owed notice for another account is dropped. An outcome already seen (`fresh` false), a repeat
 * of a token already seen settled, and a claim proven consumed record nothing new, but still settle a
 * notice already owed.
 */
export function decideClaimNotice(
  owed: OwedClaimNotice | null,
  step: ClaimNoticeStep,
): ClaimNoticeDecision {
  const carried = owed !== null && owed.uid === step.uid ? owed : null;
  const { outcome } = step;
  const recordable =
    step.fresh && outcome.kind === 'spent' && !outcome.repeat && !outcome.consumed;
  const spent = recordable ? outcome.reason : null;
  const pending = spent === 'claim_not_found' ? { uid: step.uid } : carried;
  const settled = pending !== null && step.loadLanded === true;
  if (spent === 'not_anonymous') return { owed: settled ? null : pending, publish: 'not_anonymous' };
  if (settled) return { owed: null, publish: 'claim_not_found' };
  return { owed: pending, publish: null };
}

/**
 * Whether the bootstrap hands a redeem outcome to the retry before its load, as well as after it.
 *
 * loadAll has no deadline, so a hand-over made only after the load is lost with a load that never
 * settles. Two kinds of outcome cannot wait for it. One that owes a reload (`reloadOwedAfter`) would
 * leave the moved rows hidden with nothing left to retry. A fresh `not_anonymous` is a notice
 * `decideClaimNotice` shows at once, and it would never show. Everything else either waits for the
 * load anyway or has nothing for the retry to act on. The hand-over after the load still runs; the
 * retry recognises the same outcome object and records it once (GOO-523, GOO-524).
 */
export function handsOverBeforeLoad(outcome: PendingClaimOutcome): boolean {
  if (reloadOwedAfter(outcome)) return true;
  return (outcome.outcomes ?? [outcome]).some(
    (claimOutcome) => claimOutcome.kind === 'spent' && claimOutcome.reason === 'not_anonymous' && !claimOutcome.repeat,
  );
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

/**
 * One outcome for a redeem pass that settled several claims (GOO-579), for callers that take one.
 * `kept` ranks first, so a claim still owed a retry keeps the follow-up chain running; then what
 * the user must hear about (`spent`), then success, then nothing to do. Ties keep the first.
 */
const OUTCOME_RANK: Record<PendingClaimOutcome['kind'], number> = {
  kept: 5,
  spent: 4,
  merged: 3,
  held: 2,
  none: 1,
  busy: 0,
};

export function combineClaimOutcomes(outcomes: readonly PendingClaimOutcome[]): PendingClaimOutcome {
  return outcomes.reduce<PendingClaimOutcome>(
    (best, next) => (OUTCOME_RANK[next.kind] > OUTCOME_RANK[best.kind] ? next : best),
    outcomes[0] ?? { kind: 'none' },
  );
}
