import { GoogleSignin } from '@react-native-google-signin/google-signin';
import type { Session, User } from '@supabase/supabase-js';

import * as Sentry from '@sentry/react-native';

import { supabase } from './config';
import { toError } from '../utils/errors';
import { AuthCancelledError, appleToken, googleToken } from './nativeIdentityTokens';

export { AuthCancelledError };
import {
  AnonymousDataMergeDeferredError,
  anonymousDataWouldBeLostError,
  type AnonymousDataAtRisk,
  SignInBusyError,
  SignInSupersededError,
  shouldBlockExistingAccountSignIn,
  signInAdmission,
} from '../services/anonymousDataGuard';
import {
  UNBOUND_CLAIM_DESTINATION,
  isPermanentSessionUserFor,
  pendingClaimVerdict,
} from '../services/pendingClaimRedemption';
import { createClaimGate } from '../services/mergeClaimGate';
import { claimTokensToErase } from '../services/claimsToErase';
import { erasedClaims } from '../services/erasedClaims';
import type { DeletionOutcome } from '../services/audioPurgeOutcome';
import {
  classifyClaimFailure,
  combineClaimOutcomes,
  isObservableClaimFailure,
  isGateWedged,
  outcomeForFailure,
  shouldReportClaimFailure,
  type MergeClaimCaller,
  type PendingClaimOutcome,
} from '../services/mergeClaimOutcome';
import { createMergeClaimTokenLedger } from '../services/mergeClaimTokenLedger';
import { mergedTakeOwnerFor } from '../services/mergedTakeOwners';
import {
  adoptMergedTakes,
  adoptOwnerlessTakesFor,
  consentWaitingTakeCount,
  pendingTakeCount,
  holdRecordingForSignIn,
} from '../services/recording';
import { createClaimSecureStore, type DurableWrite } from '../services/claimSecureStore';
import { createPendingClaimStore } from '../services/pendingClaimStore';
import {
  addPendingClaim,
  bindPendingClaim,
  CLAIM_CLIENT_TTL_MS,
  oldestFirst,
  removePendingClaim,
  type PendingMergeClaim,
} from '../services/pendingMergeClaims';
import { claimAnonymousData, createMergeClaim } from './journal';
import { isSessionMismatch, withExpectedCaller } from './expectedCaller';
import { deleteAccount as runAccountDeletion } from './accountDeletion';
import { bindMintedSession, oweBoundSessionRefresh, type BindEvidence, type BindSite } from './sessionBind';

export { AccountSessionChangedError } from './accountDeletion';

// Native (id-token) auth integration. This is device-only, side-effecting glue —
// it acquires an Apple/Google id token, then converts the CURRENT anonymous
// Supabase user *in place* via linkIdentity (same uid → journal data preserved),
// falling back to signInWithIdToken when the identity already belongs to an
// account (returning user / fresh install) AND the anonymous session has nothing
// to strand. Excluded from unit coverage; the testable decisions live in
// `services/accountAuth.ts` and `services/anonymousDataGuard.ts`.

export type NativeProvider = 'apple' | 'google';

/** The user dismissed the native sheet. Callers treat this as a silent no-op. */
/** How long a sign-in waits for another claim actor to finish before refusing. */
const MERGE_CLAIM_GATE_WAIT_MS = 15_000;
/**
 * The client's bound on one claim_anonymous_data request. Generous on purpose: a merge moves a
 * whole journal in one transaction, and abandoning one the server would have finished only turns
 * a slow success into a retry.
 */
const MERGE_CLAIM_RPC_TIMEOUT_MS = 75_000;
/** How long the gate may be held before a caller that finds it busy reports a wedge. */
const MERGE_CLAIM_WEDGE_REPORT_MS = 180_000;

/** The one lane for every claim actor; see mergeClaimGate.ts for the races it closes. */
const mergeClaimGate = createClaimGate();
/**
 * How long a native sign-in may go without progress before a new one may supersede it; see
 * nativeSignIn. Above the longest bounded RUN between two progress marks, not just the longest
 * single step: after the last `step()` that is the 20s session bind (GOO-855), the 75s claim RPC
 * and the 20s re-own of the merged account's queued takes behind it (GOO-526), so a flow that is
 * working is never superseded. No `step()` can go between them: it throws once superseded, and
 * the switch has already happened. Anything else added to that run has to stay inside this budget.
 *
 * Not covered: the switch itself, `signInWithIdToken`, also runs after the last `step()` and has
 * no bound of its own (auth-js takes no abort signal). A switch that hangs past this budget lets a
 * second sign-in supersede a flow that may still complete. Bounding it is a separate change to
 * sign-in timing, deliberately left out of GOO-855.
 */
const NATIVE_SIGN_IN_STALE_MS = 140_000;
/**
 * The stale window while the native Apple/Google sheet is still up, when the user is the one being
 * waited on (a password, a 2FA prompt). Longer, but not unlimited: a sheet can fail to resolve at
 * all, for instance when Android recreates the activity under it.
 */
const NATIVE_SIGN_IN_SHEET_STALE_MS = 600_000;
/**
 * The bound on each sign-in step that can carry an abort: the stranded-entry count and the mint.
 * Both run under the claim gate, so an unanswered request would hold it.
 */
const SIGN_IN_STEP_TIMEOUT_MS = 20_000;
/*
 * Session binding (GOO-855, ADR 022). Every session a sign-in mints is bound to GoodParts right
 * after the mint, with the sign-in's own id_token and the access token of the session the mint
 * returned: after linkIdentity, in signInWithoutClaim, in switchAndRedeemClaim before the claim is
 * bound or redeemed, and after a failed switch that did land (failedSwitchError for a carrying
 * account, bindSessionFailedSwitchSaved for an empty one, in switchAndRedeemClaim and in
 * signInWithoutClaim alike). Claim redemption is an RPC and mints nothing. Each bind, its retries
 * of a provider or auth outage included, is bounded by SIGN_IN_STEP_TIMEOUT_MS and never fails the
 * sign-in; see sessionBind.ts for the failure policy. The refresh a 'done' bind owes is not part of
 * any of that: nativeSignIn records it once the whole flow has settled, and the store's next
 * bootstrap starts it, unawaited, after its own claim redemption and load (a stalled refresh holds
 * auth-js's session lock, which those need). An anonymous session no sign-in bound is handled at
 * launch (ensureBoundOnLaunch.ts), which asks isNativeSignInActive first.
 */
/** The bound on an auth session read made while holding the claim gate. */
const SESSION_READ_TIMEOUT_MS = 15_000;
/** Binds a session this sign-in minted, with the evidence given, under the step bound. Never throws. */
type FlowBind = (session: Session | null | undefined, evidence: BindEvidence, site: BindSite) => Promise<void>;
/** A FlowBind with this sign-in's own id_token as the evidence. */
type BindSession = (session: Session | null | undefined, site: BindSite) => Promise<void>;
/** The native sign-in running now, and when it last made progress; see nativeSignIn. */
let activeSignIn: { lastProgressAt: number; staleAfterMs: number } | null = null;

/** Whether a native sign-in is running now. The launch bind waits for it to finish. */
export function isNativeSignInActive(): boolean {
  return activeSignIn !== null;
}
/** Whether the claim gate is held by a sign-in rather than a retry, for the busy copy. */
let gateHeldBySignIn = false;
/** The gate holder a wedge was last reported for, so a wedge is one event rather than one per resume. */
let wedgeReportedForHolder: number | null = null;
/** Tokens whose foreground redemption failure has already been reported. */
const foregroundFailureReportedFor = new Set<string>();
/**
 * When this process started minting each token, and which tokens have already settled here: redeemed,
 * or refused as spent. A failed SecureStore delete leaves a settled token in place, so the same claim
 * can be refused again, and that refusal must not reach the user as news (GOO-524). A settled claim
 * is cleared only by settleAndClear, which records the settlement first. See mergeClaimTokenLedger.
 */
const claimTokens = createMergeClaimTokenLedger();

/**
 * The pending merge claims, one list in one SecureStore value (GOO-579, GOO-582). Every load and
 * save happens under mergeClaimGate.
 */
const pendingClaims = createPendingClaimStore({
  secure: createClaimSecureStore(undefined, undefined, (op, failure) =>
    Sentry.captureMessage('merge claim storage failed', {
      level: 'warning',
      tags: { flow: 'mergeClaimStorage', op, failure },
    }),
  ),
});

/**
 * Best-effort removal of one claim. The caller has already decided; a claim left behind is spent
 * anyway, and the redeem path treats it as such. The store reports a failure itself.
 */
async function removeClaim(token: string): Promise<void> {
  const loaded = await pendingClaims.load();
  if (!loaded.ok) return;
  await pendingClaims.save(removePendingClaim(loaded.claims, token));
}

/** Records the account a claim may be redeemed into. Only a durable result counts. */
async function bindClaim(token: string, uid: string): Promise<DurableWrite> {
  const loaded = await pendingClaims.load();
  if (!loaded.ok) return 'not-durable';
  return pendingClaims.save(bindPendingClaim(loaded.claims, token, uid));
}

/** Rejects a call whose deadline passed; see withAbortDeadline. */
class DeadlineExceededError extends Error {
  constructor() {
    super('deadline exceeded');
    this.name = 'DeadlineExceededError';
  }
}

/**
 * Runs `request` with an abort signal that fires after `ms`, and settles by then either way.
 *
 * An abort alone is not a deadline. The signal reaches only fetch, and every Supabase call first
 * awaits a session read the signal cannot interrupt, so a hang there would leave the caller, and
 * the claim gate it holds, waiting forever. So the wait is also raced. A request not yet sent when
 * the deadline passes is kept from being sent later: the request functions check the signal after
 * their session read (journal.ts). A request already on the wire cannot be recalled; its outcome
 * is unknown, which is how every caller already reads an abort.
 */
async function withAbortDeadline<T>(
  ms: number,
  request: (signal: AbortSignal) => PromiseLike<T>,
  controller: AbortController = new AbortController(),
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new DeadlineExceededError());
    }, ms);
  });
  try {
    return await Promise.race([Promise.resolve(request(controller.signal)), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether a merge claim is still waiting. For the sign-in screen, deciding whether a deferred
 * merge is still deferred: its own re-bootstrap runs first and often finishes the merge (a lost
 * response, or an abort after the server committed), and telling the user their entries have not
 * moved while they are on screen is false (GOO-523). Read under the gate like every claim read;
 * while another actor holds it the claim is still in play, so that answers true.
 */
export async function hasPendingMergeClaim(uid: string | null): Promise<boolean> {
  const release = mergeClaimGate.tryAcquire();
  if (!release) return true;
  try {
    // The list's own store call is bounded by claimSecureStore's deadline. An unreadable store
    // still has a claim in play as far as the caller can know.
    const loaded = await pendingClaims.load();
    return !loaded.ok || loaded.claims.some(
      (claim) => claim.destination === UNBOUND_CLAIM_DESTINATION || claim.destination === uid,
    );
  } catch {
    return true;
  } finally {
    release();
  }
}

type RedeemAttempt = { ok: true } | { ok: false; error: unknown; aborted: boolean };

/**
 * One claim_anonymous_data request, bounded by withAbortDeadline (GOO-523), so the gate its caller
 * holds is released by the deadline even if the session read before the request hangs. A request
 * abandoned this way may still have committed server-side, which is why the result carries
 * `aborted`: the claim is kept, and the next attempt finds out, as `claim_not_found`.
 */
async function redeemWithDeadline(claimToken: string, expectedUid: string): Promise<RedeemAttempt> {
  // Before the request, which may commit even if its answer never arrives: a later claim_not_found
  // proves this token consumed, and it re-owns queued takes only if every request sent for it named
  // the same account (GOO-526).
  claimTokens.recordSentDestination(claimToken, expectedUid);
  const controller = new AbortController();
  try {
    // Named explicitly: the server refuses the redemption if the request arrives under any other
    // account (GOO-557).
    await withAbortDeadline(
      MERGE_CLAIM_RPC_TIMEOUT_MS,
      (signal) => claimAnonymousData(claimToken, expectedUid, signal),
      controller,
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, error, aborted: controller.signal.aborted };
  }
}

/**
 * Hands the pair a redemption proved to the transcription queue, so the takes still queued under the
 * anonymous account drain as the account the journal moved into (GOO-526). Called under the claim
 * gate with every outcome a redemption settles on, before the claim is cleared;
 * `mergedTakeOwnerFor` decides whether the outcome proves anything, and only a proven pair moves a
 * take. Never throws.
 *
 * The queue's re-stamp and resume run in the background. The durable write of the pair is awaited,
 * under the step deadline, so a sign-in that returns has it on disk, and a kill before the re-stamp
 * reaches the queue is healed from it on the next launch. A failure is reported and the claim is
 * cleared anyway: the merge happened, and keeping the claim cannot prove it a second time.
 */
async function settleMergedTakes(
  outcome: PendingClaimOutcome,
  claimToken: string,
  destinationUid: string,
  sourceUid: string | null,
): Promise<void> {
  const decision = mergedTakeOwnerFor({
    outcome,
    destinationUid,
    mintedHere: claimTokens.mintFor(claimToken),
    originSourceUid: sourceUid,
  });
  if (decision.kind === 'skip') {
    // An outcome that proves no merge is the common case, not news.
    if (decision.reason !== 'not-proven') {
      // No uid on the report (GOO-1016): Sentry never receives a Supabase uid.
      Sentry.captureMessage('merged takes not re-owned', {
        level: 'warning',
        tags: { flow: 'mergedTakeOwner', reason: decision.reason },
      });
    }
    return;
  }
  const durable = await withAbortDeadline(SIGN_IN_STEP_TIMEOUT_MS, () =>
    adoptMergedTakes(decision.owner),
  ).catch((e) => (e instanceof DeadlineExceededError ? 'timed-out' : false));
  if (durable !== true) {
    // The deadline is reported apart from a refused write. It frees this caller, and the gate it
    // holds, but it cannot reach the AsyncStorage write underneath, which carries on and usually
    // lands a moment later. Reading a slow device as "these takes are stranded" would blunt the one
    // signal that means exactly that.
    Sentry.captureMessage('merged take owner not persisted', {
      level: 'warning',
      tags: {
        flow: 'mergedTakeOwner',
        outcome: durable === 'timed-out' ? 'timed-out' : 'write-failed',
      },
    });
  }
}

/**
 * The live auth session's user, read only for a claim with no recorded destination; see
 * pendingClaimVerdict. An error reads as no user, which proves nothing, and a throw is handled
 * there the same way.
 */
async function readLiveSessionUser(): Promise<User | null> {
  // Under a deadline: this runs while holding the claim gate, and a read that never answers must
  // not hold it. A timeout throws, which the verdict reads as unproven.
  const { data, error } = await withAbortDeadline(SESSION_READ_TIMEOUT_MS, () =>
    supabase.auth.getSession(),
  );
  return error ? null : (data.session?.user ?? null);
}

/**
 * Reports a gate that has been held far longer than any claim attempt should take. The RPC's
 * abort cannot reach a hang before the request is sent (a stuck token refresh or SecureStore
 * call), and that would otherwise disable every retry in silence.
 */
function reportWedgedGate(caller: MergeClaimCaller): void {
  const snapshot = mergeClaimGate.snapshot();
  if (!isGateWedged(snapshot, Date.now(), MERGE_CLAIM_WEDGE_REPORT_MS)) return;
  if (snapshot.holderId === wedgeReportedForHolder) return;
  wedgeReportedForHolder = snapshot.holderId;
  Sentry.captureMessage('merge claim gate wedged', {
    level: 'warning',
    tags: { flow: 'mergeClaimGate', caller },
  });
}

/**
 * Finish a merge that did not complete at sign-in time, and say what happened.
 *
 * Called by bootstrap once a session exists, and on every return to the foreground and network
 * reconnect (GOO-523). A claim survives a crash, a killed app or a dropped connection between
 * switching sessions and redeeming, and this is what closes that window before the claim's
 * 24-hour server TTL runs out.
 *
 * Skips with `busy`, without waiting, while another claim actor holds the gate: that actor owns
 * the outcome. Holds, untouched, a claim this session may not redeem: one bound to another
 * account, or an unbound one while the live session is not proven permanent. Clears a claim the
 * server says is spent. Keeps one whose attempt failed for any other reason, for the next attempt.
 *
 * Never throws.
 */
export async function redeemPendingMergeClaim(
  /**
   * Whether the caller's session is still the one that asked. A predicate rather than a value
   * because this module cannot import the store (the store imports it).
   */
  isStillCurrent: () => boolean,
  /** The account the caller is on, and so the destination the journal should move into. */
  expectedUid: string,
  caller: MergeClaimCaller,
): Promise<PendingClaimOutcome> {
  const release = mergeClaimGate.tryAcquire();
  if (!release) {
    reportWedgedGate(caller);
    return { kind: 'busy' };
  }
  try {
    return await redeemStoredClaim(isStillCurrent, expectedUid, caller);
  } catch (e) {
    // A backstop: every step below reports failure by value. A throw here would otherwise escape
    // into a bootstrap or an event listener.
    Sentry.captureException(toError(e), { tags: { flow: 'redeemPendingMergeClaim', caller } });
    return { kind: 'kept', reason: 'error' };
  } finally {
    release();
  }
}

async function redeemStoredClaim(
  isStillCurrent: () => boolean,
  expectedUid: string,
  caller: MergeClaimCaller,
): Promise<PendingClaimOutcome> {
  let loaded = await pendingClaims.load();
  // Unreadable is not empty: a claim may be there, and guessing would risk the wrong account.
  if (!loaded.ok) return { kind: 'held', reason: 'destination-unknown' };
  if (loaded.claims.length === 0) return { kind: 'none' };
  const liveClaims = loaded.claims.filter(
    (claim) =>
      Date.now() - claim.mintedAt <= CLAIM_CLIENT_TTL_MS ||
      claim.destination === expectedUid ||
      claim.destination === UNBOUND_CLAIM_DESTINATION,
  );
  if (liveClaims.length !== loaded.claims.length && (await pendingClaims.save(liveClaims)) === 'durable') {
    loaded = { ok: true, claims: liveClaims };
  }
  const outcomes: PendingClaimOutcome[] = [];
  // Oldest first, one at a time, all under the gate this caller holds (GOO-579).
  for (const claim of oldestFirst(loaded.claims)) {
    const outcome = await redeemOneClaim(claim, isStillCurrent, expectedUid, caller);
    outcomes.push(outcome);
    // The account changed under us: nothing more may be attempted for the old one.
    if (outcome.kind === 'held' && outcome.reason === 'session-moved') break;
  }
  const combined = combineClaimOutcomes(outcomes);
  return outcomes.length > 1 ? { ...combined, outcomes } : combined;
}

async function redeemOneClaim(
  claim: PendingMergeClaim,
  isStillCurrent: () => boolean,
  expectedUid: string,
  caller: MergeClaimCaller,
): Promise<PendingClaimOutcome> {
  const claimToken = claim.token;
  // The source travels with its token in one record, so it proves which account's queued takes a
  // redemption re-owns (GOO-526). Null means no source is proven, so
  // mergedTakeOwnerFor skips re-owning (`no-source`).
  const sourceUid = claim.sourceUid;
  // Only the account this claim was minted to move into may redeem it. Any other session holds
  // it untouched: the claim is left in the list for its own account, whose next attempt redeems it
  // (GOO-557). A claim with no recorded destination goes only to a session proven to be that
  // permanent account (GOO-523).
  const verdict = await pendingClaimVerdict(claim.destination, expectedUid, readLiveSessionUser);
  if (verdict === 'hold-destination') return { kind: 'held', reason: 'destination' };
  // Unreachable from here: the claim store never yields a claim without a destination
  // (pendingMergeClaims.toClaim). pendingClaimVerdict answers null that way on purpose, and it
  // is tested there; without this line that answer would fall through to a redeem.
  /* istanbul ignore next */
  if (verdict === 'hold-unknown') return { kind: 'held', reason: 'destination-unknown' };
  if (verdict === 'hold-not-permanent') return { kind: 'held', reason: 'not-permanent' };
  // Checked after the storage reads and before the RPC. If the account changed while they were
  // awaited, redeeming now would move the anonymous journal into whichever account signed in
  // meanwhile (GOO-556). The token is kept, not cleared: an attempt for the account that is live
  // now gets its own chance at it.
  //
  // The server closes the rest: the request names expectedUid, and claim_anonymous_data refuses
  // with session_mismatch if it arrives under a different account, even if the switch lands
  // inside the call itself (GOO-557).
  if (!isStillCurrent()) return { kind: 'held', reason: 'session-moved' };
  if (verdict === 'redeem-and-bind') {
    // Bound to the account just proven to hold it, before the attempt, so a failed attempt leaves
    // it bound, before the attempt. A bind that is not durable attempts nothing, and the claim holds
    // for a retry.
    if ((await bindClaim(claimToken, expectedUid)) !== 'durable') {
      return { kind: 'held', reason: 'destination-unknown' };
    }
  }

  const redeemed = await redeemWithDeadline(claimToken, expectedUid);
  if (redeemed.ok) {
    await settleMergedTakes({ kind: 'merged' }, claimToken, expectedUid, sourceUid);
    // Settled before the clear, which may not persist: a later attempt that finds this token and
    // gets claim_not_found is then a repeat over rows that moved, not a claim that expired.
    await claimTokens.settleAndClear(claimToken, () => removeClaim(claimToken));
    return { kind: 'merged' };
  }
  // Three ways a claim is spent rather than merely failing, and all of them mean stop carrying
  // it: it expired or was already consumed (claim_not_found), its account is no longer anonymous
  // (not_anonymous), or the session never switched so we are still the account that minted it
  // (cannot_claim_self — the sign-in that stored this token failed). Retrying any of those would
  // report the same error on every attempt until the TTL ran out.
  //
  // A session_mismatch spends nothing: the server refused before looking the claim up, because
  // the session moved during the call. Neither does an abort, whose server outcome is unknown.
  // Both keep the token, and the guard doing its job is not reported (GOO-557).
  const failure = classifyClaimFailure(redeemed.error, {
    aborted: redeemed.aborted,
    sessionMoved: !isStillCurrent(),
  });
  const outcome = outcomeForFailure(failure, claimTokens.evidenceFor(claimToken, Date.now()));
  if (outcome.kind === 'spent') {
    // A claim_not_found proven consumed means an earlier request committed, so its takes move too;
    // every other spent outcome proves no merge and moves nothing.
    await settleMergedTakes(outcome, claimToken, expectedUid, sourceUid);
    await claimTokens.settleAndClear(claimToken, () => removeClaim(claimToken));
  }
  if (shouldReportClaimFailure(failure, caller, foregroundFailureReportedFor.has(claimToken))) {
    foregroundFailureReportedFor.add(claimToken);
    const tags: Record<string, string> = { flow: 'redeemPendingMergeClaim', caller, failure };
    // Whether the claim named an anonymous source, never the uid itself (GOO-1016).
    const hasAnonymousSource = typeof sourceUid === 'string';
    // Still reported, so how often a committed merge loses its response stays countable.
    if (outcome.kind === 'spent' && outcome.consumed) tags.consumed = 'proven';
    Sentry.captureException(toError(redeemed.error), {
      tags,
      extra: isObservableClaimFailure(failure) ? { hasAnonymousSource } : undefined,
    });
  }
  return outcome;
}

function isIdentityAlreadyLinked(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, message } = error as { code?: string; message?: string };
  return (
    code === 'identity_already_exists' ||
    (typeof message === 'string' && /already.*(linked|registered|exist)/i.test(message))
  );
}

/**
 * Count the entries the CURRENT session owns. Returns null when the count cannot
 * be read, which the guard treats as "assume there is something to lose".
 *
 * `head: true` fetches no rows — this asks how much is at stake, and has no
 * business reading the user's journal to find out.
 *
 * Bounded, because it runs under the claim gate (GOO-523). A count that times out reads as
 * unknown, and unknown blocks, which is the safe answer.
 */
/** Whether a session is stored on the device. Unreadable or slow reads as none. */
async function hasLocalSession(): Promise<boolean> {
  try {
    const { data } = await withAbortDeadline(SESSION_READ_TIMEOUT_MS, () => supabase.auth.getSession());
    return Boolean(data.session);
  } catch {
    return false;
  }
}

async function currentSessionEntryCount(): Promise<number | null> {
  try {
    // No session, nothing owned: the count is zero, and there is no reason to send the one
    // PostgREST table read in the app without a JWT. That request is the only thing keeping
    // anon SELECT on the journal tables (GOO-660); an unreadable session is still unknown.
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) return null;
    if (!sessionData?.session) return 0;
    const { count, error } = await withAbortDeadline(SIGN_IN_STEP_TIMEOUT_MS, (signal) =>
      supabase.from('entries').select('id', { count: 'exact', head: true }).abortSignal(signal),
    );
    if (error) return null;
    return typeof count === 'number' ? count : null;
  } catch {
    return null;
  }
}

/**
 * Everything the current anonymous session would strand by switching to an existing account.
 *
 * Each read stays bounded while the claim gate is held. An unreadable entry or pending-take count
 * remains `null`, which the admission guard deliberately treats as data to protect; the
 * consent-waiting count only selects refusal copy, so its unreadable fallback is zero.
 */
async function strandedSignInState(): Promise<AnonymousDataAtRisk> {
  const entryCount = await currentSessionEntryCount();
  // Queued takes have no entry row yet, so the server count cannot see them. A timeout reads as
  // unknown and blocks the switch; a WAV that loses its owner cannot be recovered by the drain.
  const pendingTakes = await withAbortDeadline(SIGN_IN_STEP_TIMEOUT_MS, () => pendingTakeCount()).catch(
    () => null,
  );
  // This count only shapes the refusal copy. An under-count cannot permit a switch, because the
  // pending-take count above is the admission guard's source of truth.
  const consentWaitingTakes = await withAbortDeadline(SIGN_IN_STEP_TIMEOUT_MS, () =>
    consentWaitingTakeCount(),
  ).catch(() => 0);
  return {
    entryCount,
    pendingTakeCount: pendingTakes,
    consentWaitingTakeCount: consentWaitingTakes,
  };
}

/**
 * Convert the current anonymous user to a permanent one via a native id token.
 * linkIdentity keeps the same uid, so data is preserved in place.
 *
 * If the identity is already attached to an account, linking fails and the only
 * way to honour the sign-in is to authenticate as that OTHER uid — which strands
 * everything the anonymous uid owns, because no future session carries that uid
 * again. This used to proceed on the assumption that "the local anon user on this
 * fresh install is empty"; it is not, whenever the user journaled before signing
 * in, and doing it anyway silently destroyed their entries (GOO-354).
 *
 * So that branch now refuses when there is anything to strand. Merging the two
 * accounts is the real fix and is a feature of its own; until it lands, stopping
 * is the only behaviour that cannot lose a journal.
 *
 * One sign-in runs at a time in this process (GOO-523). The sign-in screen's Close button stays
 * live during a flow, so a user can close it, open it again and start a second flow while the
 * first is still minting or switching. A second flow is refused with SignInBusyError before it
 * does anything, unless the first has made no progress for NATIVE_SIGN_IN_STALE_MS. Only the
 * claim steps inside a sign-in can be aborted (auth-js takes no signal, and the native sheets
 * none), so a request that never answers would otherwise refuse every later sign-in until the app
 * is killed.
 *
 * A superseded flow can still wake up later, when its stalled request finally answers. So every
 * step that changes something first calls `step()`, which throws SignInSupersededError once a
 * newer flow has replaced this one: a superseded flow never switches the device to its account,
 * mints, or renames whatever account is live. The one thing it still does is bind a session its
 * late, successful link already saved, before it stops (GOO-855).
 *
 * A session bound 'done' during the flow is owed its one refresh here, after the flow has settled
 * either way (GOO-855). Owed, not started: the store's next bootstrap starts it once its own reads
 * have settled, so a hung refresh holds up neither this flow nor that bootstrap; see sessionBind.ts.
 * Not while a newer flow is running: that one binds its own session and owes its refresh, and the
 * next auto-refresh stamps this one's claim.
 */
export async function nativeSignIn(
  provider: NativeProvider,
  callbacks: { onAnonymousClaimed?: (uid: string) => void | Promise<void> } = {},
): Promise<User | null> {
  // Decided and recorded before the first await, so a second call in the same tick is refused too.
  const now = Date.now();
  const admission = signInAdmission(
    activeSignIn?.lastProgressAt ?? null,
    now,
    activeSignIn?.staleAfterMs ?? NATIVE_SIGN_IN_STALE_MS,
  );
  if (admission === 'busy') throw new SignInBusyError('sign-in');
  const releaseRecording = holdRecordingForSignIn();
  if (!releaseRecording) throw new SignInBusyError('recording');
  // Starts in the native sheet, which gets the longer window; the first step after it moves the
  // flow onto the ordinary one.
  const mine = { lastProgressAt: now, staleAfterMs: NATIVE_SIGN_IN_SHEET_STALE_MS };
  activeSignIn = mine;
  const step = (): void => {
    if (activeSignIn !== mine) throw new SignInSupersededError();
    mine.lastProgressAt = Date.now();
    mine.staleAfterMs = NATIVE_SIGN_IN_STALE_MS;
  };
  const owed: { refresh: { session: Session; site: BindSite } | null } = { refresh: null };
  const bindFlow: FlowBind = async (session, evidence, site) => {
    if ((await bindMintedSession(session, evidence, site, SIGN_IN_STEP_TIMEOUT_MS)) === 'done') {
      // 'done' implies a session: with none, bindMintedSession answers 'skipped'.
      owed.refresh = { session: session as Session, site };
    }
  };
  try {
    if (admission === 'supersede') {
      Sentry.captureMessage('native sign-in superseded after a stall', {
        level: 'warning',
        tags: { flow: 'nativeSignIn' },
      });
    }
    return await signInWithNativeToken(provider, step, bindFlow, callbacks);
  } finally {
    const newerFlowRunning = activeSignIn !== null && activeSignIn !== mine;
    // Only its own record: a superseded flow that finishes late must not clear the one that
    // replaced it.
    if (activeSignIn === mine) activeSignIn = null;
    releaseRecording();
    if (owed.refresh && !newerFlowRunning) oweBoundSessionRefresh(owed.refresh.session, owed.refresh.site);
  }
}

async function signInWithNativeToken(
  provider: NativeProvider,
  /** Marks progress, and throws if a newer sign-in has superseded this one; see nativeSignIn. */
  step: () => void,
  bindFlow: FlowBind,
  callbacks: { onAnonymousClaimed?: (uid: string) => void | Promise<void> },
): Promise<User | null> {
  let anonymousClaimed = false;
  const { token, accessToken, fullName } =
    provider === 'apple' ? await appleToken() : await googleToken();
  // The bind sends the id_token alone; the Google access token stays with the sign-in.
  const bindSession: BindSession = (session, site) => bindFlow(session, { provider, idToken: token }, site);
  // The sheet can take as long as the user needs; that is progress, not a stall.
  step();

  // The published TS types only describe linkIdentity's OAuth-web shape, but the
  // runtime also accepts a native id token (`token`/`access_token`) to link in
  // place. Cast to reach that overload without loosening the rest of the client.
  const linkCredentials = {
    provider,
    token,
    ...(accessToken ? { access_token: accessToken } : {}),
  } as unknown as Parameters<typeof supabase.auth.linkIdentity>[0];

  let user: User | null = null;
  const { data: linkData, error: linkError } = await supabase.auth.linkIdentity(linkCredentials);
  try {
    step();
  } catch (e) {
    // A link that succeeded after a newer flow superseded this one has already saved its session:
    // bind that session (bounded, never throws), so it is not left unbound, then stop. Nothing
    // else of this flow runs: no claim, no account read or rename, no re-own.
    if (!linkError) await bindSession(extractSession(linkData), 'linkIdentity');
    throw e;
  }
  if (linkError) {
    if (!isIdentityAlreadyLinked(linkError)) throw linkError;
    const result = await signInToExistingAccount(provider, token, accessToken, step, bindSession);
    user = result.user;
    if (result.claimedUid) {
      anonymousClaimed = true;
      try {
        await callbacks.onAnonymousClaimed?.(result.claimedUid);
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'postClaimPurchaseSync' } });
      }
    }
  } else {
    // Runtime returns { user, session } for the id-token path (the declared
    // OAuth-web return type doesn't cover it), so read defensively.
    user = extractUser(linkData);
    // The link minted a new, permanent session; bind it with this sign-in's id_token.
    await bindSession(extractSession(linkData), 'linkIdentity');
  }

  // The link succeeded but its (loosely-typed) response didn't carry the
  // now-permanent user — either no user at all, or a stale one still flagged
  // is_anonymous. Re-read authoritatively so callers don't render signed-out
  // after a successful upgrade.
  //
  // Checked first: a superseded flow must not re-read, and then rename, whatever account the newer
  // flow left live.
  try {
    step();
  } catch (e) {
    if (anonymousClaimed) return user;
    throw e;
  }
  if (!user || user.is_anonymous) {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  }

  // Persist the display name Apple/Google only surface on first authorization.
  if (fullName && user && !hasName(user)) {
    // Again after the user read above, which can outlast the stale window.
    try {
      step();
    } catch (e) {
      if (anonymousClaimed) return user;
      throw e;
    }
    const { data } = await supabase.auth.updateUser({ data: { full_name: fullName } });
    user = data.user ?? user;
  }
  return user;
}

/**
 * Authenticate as the account an id token already belongs to, carrying the anonymous journal
 * across when there is one.
 *
 * Holds the claim gate from before it counts what would be stranded until its own redemption
 * has settled, whether or not it mints a claim (GOO-523). A foreground retry that got in between
 * would otherwise find the fresh token mid-sign-in and clear it, or redeem the same single-use
 * token as this sign-in and turn its success into a false "deferred" warning. The other claim
 * actors only try the gate and skip while this holds it; this is the one caller that waits,
 * briefly, and it refuses before touching anything if it cannot get in.
 */
async function signInToExistingAccount(
  provider: NativeProvider,
  token: string,
  accessToken: string | undefined,
  step: () => void,
  bindSession: BindSession,
): Promise<{ user: User | null; claimedUid?: string }> {
  const release = await mergeClaimGate.acquire(MERGE_CLAIM_GATE_WAIT_MS);
  if (!release) {
    // Held by a superseded sign-in that is still stalled, or by a merge retry. The copy says which.
    const heldBy = gateHeldBySignIn ? 'sign-in' : 'claim';
    Sentry.captureException(new Error('merge claim gate busy at sign-in'), {
      tags: { flow: 'mergeClaimGate', heldBy },
    });
    throw new SignInBusyError(heldBy);
  }
  gateHeldBySignIn = true;
  try {
    // The wait for the gate is progress, and a flow superseded while waiting stops here.
    step();
    // Already a real account. Authenticating as it abandons this uid, so check
    // what that would cost BEFORE switching sessions — afterwards the anonymous
    // rows are already unreachable and the count would read as the other
    // account's.
    const stranded = await strandedSignInState();
    const credentials = { provider, token, access_token: accessToken };
    // Before either switch below: a superseded flow must not move the device to its account after
    // the newer flow has signed in.
    step();

    // Always mint for an anonymous session: this RPC also deletes its account, profile and prompts
    // when there is no journal to carry. For an empty account, claim failures are housekeeping.
    const carrying = shouldBlockExistingAccountSignIn(stranded.entryCount, stranded.pendingTakeCount);
    // No session means no anonymous account to delete, so there is nothing to mint for.
    if (!carrying && !(await hasLocalSession())) return signInWithoutClaim(credentials, bindSession);

    const claim = await prepareMergeClaim(stranded, carrying, step);
    if (!claim) return signInWithoutClaim(credentials, bindSession);
    return await switchAndRedeemClaim(claim, credentials, bindSession, carrying, step);
  } finally {
    // Released before the display-name update, which does not touch the claim.
    gateHeldBySignIn = false;
    release();
  }
}

type PreparedMergeClaim = { sourceUid: string; token: string };

async function signInWithoutClaim(
  credentials: Parameters<typeof supabase.auth.signInWithIdToken>[0],
  bindSession: BindSession,
): Promise<{ user: User | null }> {
  // A failed switch can follow a saved session: a listener threw, which auth-js either rethrows or,
  // for an AuthError, returns as { error }. There is no claim here to settle, but a permanent session
  // the switch saved is unbound without one bounded attempt; keep the original error either way.
  const failed = async (original: unknown): Promise<never> => {
    await bindSessionFailedSwitchSaved(bindSession);
    throw original;
  };
  let signedIn: Awaited<ReturnType<typeof supabase.auth.signInWithIdToken>>;
  try {
    signedIn = await supabase.auth.signInWithIdToken(credentials);
  } catch (e) {
    return failed(e);
  }
  const { data, error } = signedIn;
  if (error) return failed(error);
  // Under the claim gate, so bounded like every other step here.
  await bindSession(data.session, 'signInWithoutClaim');
  return { user: data.user };
}

/** Mint and durably store a claim before the account switch can make its source unreachable. */
async function prepareMergeClaim(
  stranded: AnonymousDataAtRisk,
  carrying: boolean,
  step: () => void,
): Promise<PreparedMergeClaim | null> {
  // A claim must be minted while the session is still anonymous and persisted before the switch;
  // that is the only moment the source account can be proven and recovered after a crash.
  // Taken before the request, so the time since it can only overcount the claim's server-side age.
  const mintedAt = Date.now();
  let sourceUid: string;
  let token: string;
  try {
    // The bounded mint includes its session read. A timed-out request may still commit, but its
    // token never reaches storage and the server expires the unredeemable row with the TTL.
    // The source uid comes from the mint's session read, not a separate read before it.
    ({ sourceUid, token } = await withAbortDeadline(SIGN_IN_STEP_TIMEOUT_MS, (signal) =>
      createMergeClaim(signal),
    ));
  } catch (e) {
    Sentry.captureException(toError(e), { tags: { flow: 'createMergeClaim' } });
    // With no data at stake, claim creation is housekeeping and must not refuse sign-in.
    if (!carrying) return null;
    throw anonymousDataWouldBeLostError(stranded);
  }
  claimTokens.recordMint(token, mintedAt, sourceUid);

  // A superseded flow must not overwrite the pending token or unbind the previous one. This is
  // outside the mint catch: the token just minted is inert if this flow has been superseded.
  step();
  // The claim stays unbound until the switch succeeds. Require the whole pending list to be durable
  // before switching; otherwise the source journal could become unreachable after a crash.
  let saveAttempted = false;
  try {
    const loaded = await pendingClaims.load();
    if (!loaded.ok) throw new Error('pending merge claims unreadable');
    const added = addPendingClaim(
      loaded.claims,
      {
        token,
        sourceUid,
        destination: UNBOUND_CLAIM_DESTINATION,
        mintedAt,
      },
      Date.now(),
    );
    if (added.full) throw new Error('pending merge claims full');
    saveAttempted = true;
    if ((await pendingClaims.save(added.list)) !== 'durable') {
      throw new Error('merge claim was not persisted');
    }
  } catch (e) {
    Sentry.captureException(toError(e), { tags: { flow: 'createMergeClaim' } });
    // A save may have landed without confirmation. Retire only this unbound token; preserve earlier
    // claims. When there is no data at stake, continue the sign-in without a claim.
    if (saveAttempted) await removeClaim(token);
    if (!carrying) return null;
    throw anonymousDataWouldBeLostError(stranded);
  }
  return { sourceUid, token };
}

/** Switch accounts only after persisting the claim, then redeem it under the destination session. */
async function switchAndRedeemClaim(
  claim: PreparedMergeClaim,
  credentials: Parameters<typeof supabase.auth.signInWithIdToken>[0],
  bindSession: BindSession,
  carrying: boolean,
  step: () => void,
): Promise<{ user: User | null; claimedUid?: string }> {
  const { sourceUid, token } = claim;
  // Ownerless takes belong to the anonymous account being left. Stamp them before the switch so
  // they move only after a proven merge, rather than being adopted by whichever account signs in.
  await withAbortDeadline(SIGN_IN_STEP_TIMEOUT_MS, () => adoptOwnerlessTakesFor(sourceUid)).catch(
    (e) => Sentry.captureException(toError(e), { tags: { flow: 'adoptOwnerlessTakesFor' } }),
  );
  try {
    step();
  } catch (e) {
    await removeClaim(token);
    throw e;
  }

  // A failed switch may have changed the live session before a listener threw. Re-read it for a
  // carrying account; for an empty account, drop the claim, bind a permanent session the switch
  // may have saved, and keep the switch's original error.
  const switchFailed = async (original: unknown): Promise<unknown> => {
    if (carrying) return failedSwitchError(sourceUid, token, original, bindSession);
    await removeClaim(token);
    await bindSessionFailedSwitchSaved(bindSession);
    return original;
  };
  let switched: Awaited<ReturnType<typeof supabase.auth.signInWithIdToken>>;
  try {
    switched = await supabase.auth.signInWithIdToken(credentials);
  } catch (e) {
    throw await switchFailed(e);
  }
  if (switched.error) throw await switchFailed(switched.error);
  const user = switched.data.user;
  if (!user?.id) throw await switchFailed(new Error('signInWithIdToken returned no user'));

  // Bind the session the switch just minted, while its id_token is fresh, before the claim work.
  // Bounded, and never throws: a slow or refused bind must not cost the merge.
  await bindSession(switched.data.session, 'switchAndRedeemClaim');

  // Bind before redemption so an interrupted attempt remains tied to this destination account. If
  // this write is not durable, the unbound-claim verdict still requires proof of the live account.
  await bindClaim(token, user.id);
  const redeemed = await redeemWithDeadline(token, user.id);
  if (redeemed.ok) {
    // Settle the takes before clearing. If the clear fails, a later claim_not_found is recognized
    // as a repeat of this proven merge and does not warn the user about data that already moved.
    await settleMergedTakes({ kind: 'merged' }, token, user.id, null);
    await claimTokens.settleAndClear(token, () => removeClaim(token));
    return { user, claimedUid: user.id };
  }
  // A session mismatch means the server refused before consuming the claim; leave it for the live
  // account and avoid reporting the expected guard response as an error.
  if (!isSessionMismatch(redeemed.error)) {
    Sentry.captureException(toError(redeemed.error), {
      tags: { flow: 'claimAnonymousData', aborted: String(redeemed.aborted), empty: String(!carrying) },
    });
  }
  if (!carrying) {
    // An empty account's claim is not useful to retry; reporting a later claim_not_found would
    // claim that a nonexistent journal failed to move.
    await removeClaim(token);
    return { user };
  }
  throw new AnonymousDataMergeDeferredError();
}

/**
 * Settles what a failed switch leaves behind, and returns the error the sign-in should throw.
 * Called under the claim gate.
 *
 * A failure does not prove the session never switched. auth-js saves the new session before it
 * notifies subscribers and rethrows a subscriber's error, and it returns AuthErrors as `{ error }`
 * rather than throwing, so the live session is the only authority on where the device is now.
 *
 *   - Still the minting account: the switch did not happen, and this sign-in's claim names the
 *     account this device is still signed in as. Left behind, every attempt would get
 *     cannot_claim_self, so it is removed, and the original error stands.
 *   - A permanent account: the switch did happen. This sign-in's claim is bound to that account
 *     like any other, and the user is signed in with a merge pending, which is the deferred
 *     outcome rather than a failure. "Sign-in failed" would invite a second attempt that can only
 *     be refused, because a permanent session cannot mint a claim.
 *   - Anything else, or unreadable: this sign-in's claim is left unbound, which keeps any
 *     anonymous session from redeeming it, and the original error stands.
 */
async function failedSwitchError(
  sourceUid: string,
  claimToken: string,
  original: unknown,
  bindSession: BindSession,
): Promise<unknown> {
  // A timeout or failed read leaves the claim unbound.
  const liveSession = await readLiveSessionAfterSwitch();
  const live: User | null = liveSession?.user ?? null;
  if (live?.id === sourceUid) {
    await removeClaim(claimToken);
    return original;
  }
  if (live && isPermanentSessionUserFor(live, live.id)) {
    await bindClaim(claimToken, live.id);
    // The failed switch returned no session; the live one is the only copy of what it minted. If
    // it is not this token's session after all, the server refuses the bind, harmlessly.
    await bindSession(liveSession, 'failedSwitch');
    Sentry.captureException(toError(original), {
      tags: { flow: 'signInWithIdToken', settled: 'switched' },
    });
    return new AnonymousDataMergeDeferredError();
  }
  return original;
}

/**
 * The live session after a failed switch, read under a deadline like every read made under the
 * claim gate. Null when there is none, or when the read fails or times out.
 */
async function readLiveSessionAfterSwitch(): Promise<Session | null> {
  try {
    const { data } = await withAbortDeadline(SESSION_READ_TIMEOUT_MS, () => supabase.auth.getSession());
    return data.session ?? null;
  } catch {
    return null;
  }
}

/**
 * An empty account's failed switch (carrying=false, with or without a claim): if signInWithIdToken
 * saved a permanent session before a listener threw, that session is the device's now and only
 * this sign-in's id_token can bind it, so make one bounded bind attempt on it. Never throws;
 * anything else binds nothing. If it is not this token's session after all, the server refuses
 * the bind, harmlessly.
 */
async function bindSessionFailedSwitchSaved(bindSession: BindSession): Promise<void> {
  const liveSession = await readLiveSessionAfterSwitch();
  const live = liveSession?.user ?? null;
  if (live && isPermanentSessionUserFor(live, live.id)) await bindSession(liveSession, 'failedSwitch');
}

function extractUser(data: unknown): User | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as { user?: User | null; session?: Session | null };
  return d.user ?? d.session?.user ?? null;
}

function extractSession(data: unknown): Session | null {
  if (typeof data !== 'object' || data === null) return null;
  return (data as { session?: Session | null }).session ?? null;
}

function hasName(user: User): boolean {
  const meta = user.user_metadata ?? {};
  return typeof meta.full_name === 'string' && meta.full_name.trim().length > 0;
}

/** Read the live Supabase user (identities drive signed-in state). */
export async function currentUser(): Promise<User | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  return data.user;
}

/** Read the locally persisted session user without a network round-trip. */
export async function sessionUser(): Promise<User | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user ?? null;
}

/** Sign out of the linked account. A fresh anonymous session is created by the next
 *  bootstrap — the caller re-runs `initialize()` — so the app keeps working offline. Data calls
 *  never create one on their own (GOO-559). */
export async function nativeSignOut(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } catch {
    // Not signed into Google natively — nothing to revoke.
  }
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/**
 * Present every pending claim that names data owed to this account, so the anonymous source
 * accounts are erased alongside it. Returns quietly on any failure — see the call site.
 *
 * Resolves to the artifacts the server registered for those sources, which the caller adds to
 * delete_account's own count: that one sees only its own uid's register rows, so on its own it
 * under-reports the residue and would claim a cleaner deletion than happened.
 *
 * `known: false` means this flow could not find out — a busy gate, an unreadable store, or a
 * request whose response never arrived. That is NOT the same as zero, and reporting it as zero
 * is what let a deletion announce itself fully confirmed while anonymous artifacts sat
 * registered and unerased. In particular, if the RPC commits and its response is lost, the
 * claim row has already gone with the cascade, so no later call can recover the count — the
 * only honest answer at that point is that it is unknown.
 */
async function eraseClaimedAnonymousAccounts(
  uid: string | null,
): Promise<{ artifacts: number; known: boolean }> {
  // Under the gate, like every other reader-then-writer of the claim store. Without it a
  // concurrent claim actor can write between this load and the removeClaim calls below, and
  // the removals then clobber a claim this flow never saw.
  const release = await mergeClaimGate.acquire(MERGE_CLAIM_GATE_WAIT_MS);
  // Busy means another claim actor owns the store. Deletion still proceeds — see the call
  // site — rather than blocking on a lane we cannot get, but we never looked, so we cannot
  // claim there was nothing to find.
  if (!release) return { artifacts: 0, known: false };
  try {
    const loaded = await pendingClaims.load();
    // An unreadable store means we cannot say which claims exist. Guessing here would either
    // present another account's token or silently skip our own; presenting nothing is the only
    // honest option, and the deletion the user asked for still proceeds.
    if (!loaded.ok) return { artifacts: 0, known: false };
    const tokens = claimTokensToErase(loaded.claims, uid);
    // A readable store with nothing to present IS an answer: there are no anonymous sources
    // owed to this account, so there is no residue from them.
    if (tokens.length === 0) return { artifacts: 0, known: true };
    // Pinned to the uid the tokens were selected for. Without the header the server cannot
    // tell that the session changed between that read and this request, and the new account
    // would present the old account's tokens to erase journals that were never its own.
    const { data, error } = await withExpectedCaller(
      supabase.rpc('delete_claimed_anonymous_accounts', { p_tokens: tokens }),
      uid,
    );
    if (error) return { artifacts: 0, known: false };
    // Clear ONLY the tokens the server says it acted on, not every token we sent. The RPC
    // treats unknown, consumed, expired and permanent-account tokens as no-ops, so a blanket
    // removal would discard the device's only handle on an anonymous journal that is still on
    // the server — unredeemable by then, because nothing else records its destination.
    const erased = erasedClaims(data);
    // A reply we could not parse is not "nothing happened". The server may well have erased
    // the sources; we simply cannot say which tokens or how many artifacts, so nothing is
    // cleared locally and the residue is reported as unknown.
    if (!erased) return { artifacts: 0, known: false };
    // Only tokens with nothing left to point at are dropped. A `retained` token still names a
    // journal on the server, and it is the device's ONLY handle on it: dropping it during a
    // deletion left pendingClaimDecision looking at a destination uid that no longer existed,
    // holding forever with nothing to redeem.
    for (const claim of erased) {
      if (claim.status !== 'retained') await removeClaim(claim.token);
    }
    const retained = erased.filter((claim) => claim.status === 'retained').length;
    return {
      artifacts: erased.reduce((total, claim) => total + claim.artifacts, 0),
      // A retained token means a journal the server still holds and this flow could not
      // reach, so the residue is emphatically not known to be clean.
      known: retained === 0,
    };
  } finally {
    release();
  }
}

/** Account deletion keeps the claim-store cleanup beside the auth state that owns it. */
export async function deleteAccount(expected?: { uid: string; anonymous: boolean }): Promise<DeletionOutcome> {
  return runAccountDeletion(expected, eraseClaimedAnonymousAccounts, nativeSignOut);
}
