import { GoogleSignin } from '@react-native-google-signin/google-signin';
import type { Session, User } from '@supabase/supabase-js';

import * as Sentry from '@sentry/react-native';

import { supabase } from './config';
import { toError } from '../utils/errors';
import { AuthCancelledError, appleToken, googleToken } from './nativeIdentityTokens';

export { AuthCancelledError };
import {
  AnonymousDataMergeDeferredError,
  AnonymousDataWouldBeLostError,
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
import {
  AUDIO_PURGE_CONFIRMED,
  audioPurgeUnconfirmed,
  summarizeDeletion,
  type AudioPurgeOutcome,
  type DeletionOutcome,
} from '../services/audioPurgeOutcome';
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
import { flushAndResetPostHog } from '../services/posthog';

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
 * single step: after the last `step()` that is the 75s claim RPC plus the 20s re-own of the merged
 * account's queued takes behind it (GOO-526), so a flow that is working is never superseded.
 * Anything else added to that run has to stay inside this budget.
 */
const NATIVE_SIGN_IN_STALE_MS = 120_000;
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
/** The bound on an auth session read made while holding the claim gate. */
const SESSION_READ_TIMEOUT_MS = 15_000;
/** The native sign-in running now, and when it last made progress; see nativeSignIn. */
let activeSignIn: { lastProgressAt: number; staleAfterMs: number } | null = null;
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
      Sentry.captureMessage('merged takes not re-owned', {
        level: 'warning',
        tags: { flow: 'mergedTakeOwner', reason: decision.reason },
        extra: { destinationUid },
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
      extra: { sourceUid: decision.owner.from, destinationUid: decision.owner.to },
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
    if (isObservableClaimFailure(failure) && sourceUid) tags.anonymousUid = sourceUid;
    // Still reported, so how often a committed merge loses its response stays countable.
    if (outcome.kind === 'spent' && outcome.consumed) tags.consumed = 'proven';
    Sentry.captureException(toError(redeemed.error), {
      tags,
      extra: isObservableClaimFailure(failure) ? { anonymousUid: sourceUid ?? null } : undefined,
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
async function strandedSignInState(): Promise<{
  entryCount: number | null;
  pendingTakeCount: number | null;
  consentWaitingTakeCount: number;
}> {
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
 * mints, or renames whatever account is live.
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
  try {
    if (admission === 'supersede') {
      Sentry.captureMessage('native sign-in superseded after a stall', {
        level: 'warning',
        tags: { flow: 'nativeSignIn' },
      });
    }
    return await signInWithNativeToken(provider, step, callbacks);
  } finally {
    // Only its own record: a superseded flow that finishes late must not clear the one that
    // replaced it.
    if (activeSignIn === mine) activeSignIn = null;
    releaseRecording();
  }
}

async function signInWithNativeToken(
  provider: NativeProvider,
  /** Marks progress, and throws if a newer sign-in has superseded this one; see nativeSignIn. */
  step: () => void,
  callbacks: { onAnonymousClaimed?: (uid: string) => void | Promise<void> },
): Promise<User | null> {
  let anonymousClaimed = false;
  const { token, accessToken, fullName } =
    provider === 'apple' ? await appleToken() : await googleToken();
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
  step();
  if (linkError) {
    if (!isIdentityAlreadyLinked(linkError)) throw linkError;
    const result = await signInToExistingAccount(provider, token, accessToken, step);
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

    // Whether the anonymous account holds anything the switch would strand. Either way a claim is
    // minted and redeemed below: claim_anonymous_data is the only thing that deletes an anonymous
    // account, so skipping it for an empty one left the account, its profile and its seeded prompts
    // behind for good (GOO-547). But when nothing is at stake the claim is housekeeping, and no
    // failure of it may refuse the sign-in or report a journal that did not move.
    const carrying = shouldBlockExistingAccountSignIn(stranded.entryCount, stranded.pendingTakeCount);
    const signInWithoutClaim = async (): Promise<{ user: User | null }> => {
      const { data, error } = await supabase.auth.signInWithIdToken(credentials);
      if (error) throw error;
      return { user: data.user };
    };

    // No session means no anonymous account to delete, so there is nothing to mint for.
    if (!carrying && !(await hasLocalSession())) return signInWithoutClaim();

    // A claim must be minted NOW, while the session is still anonymous: it is the
    // only moment we can prove we hold this account, and `create_merge_claim`
    // refuses any non-anonymous caller. It is also persisted before the switch, so
    // a crash between switching and redeeming leaves a token to finish with rather
    // than an orphaned account.
    let sourceUid: string;
    let claimToken: string;
    // Taken before the request, so the time since it can only overcount the claim's server-side age.
    const mintStartedAt = Date.now();
    try {
      // Bounded like the count, session read included: a mint that never answers would hold the
      // gate. A timeout refuses the sign-in below, before anything was switched. A mint abandoned
      // this way may still commit server-side, but its token never reaches storage, so nothing can
      // redeem it, and the row expires with the TTL.
      // The source uid comes from the mint's own session read, not a separate one before it.
      ({ sourceUid, token: claimToken } = await withAbortDeadline(SIGN_IN_STEP_TIMEOUT_MS, (signal) =>
        createMergeClaim(signal),
      ));
    } catch (e) {
      // Without a claim there is no way to carry the journal across, so fall back to the old
      // behaviour: refuse, rather than sign in and strand it. With nothing to carry, sign in anyway.
      Sentry.captureException(toError(e), { tags: { flow: 'createMergeClaim' } });
      if (!carrying) return signInWithoutClaim();
      throw new AnonymousDataWouldBeLostError(
        stranded.entryCount,
        stranded.pendingTakeCount,
        stranded.consentWaitingTakeCount,
      );
    }
    claimTokens.recordMint(claimToken, mintStartedAt, sourceUid);
    // Before touching the stored claim: a flow superseded while it minted must not overwrite the
    // pending token or unbind the previous one. Outside the try above, which would turn it into a
    // refusal; the token just minted is inert, as above.
    step();
    // The claim is stored before the switch, as one entry in the pending list (GOO-579), and the
    // sign-in goes ahead only once that list is confirmed on disk (GOO-582). A list that cannot be
    // read or written, or one already holding MAX_PENDING_CLAIMS live claims, refuses the sign-in:
    // switching without a stored claim would strand the journal. Earlier claims, including ones
    // deferred for other accounts, are kept as they are.
    let saveAttempted = false;
    try {
      const loaded = await pendingClaims.load();
      if (!loaded.ok) throw new Error('pending merge claims unreadable');
      const added = addPendingClaim(
        loaded.claims,
        {
          token: claimToken,
          sourceUid,
          // Explicitly unbound until the switch succeeds; see pendingClaimVerdict (GOO-523).
          destination: UNBOUND_CLAIM_DESTINATION,
          mintedAt: mintStartedAt,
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
      // A save that may have landed without confirming leaves this token unbound in the list. It
      // is retired, best-effort, so no later permanent session binds and redeems it; the claims
      // that were there before are untouched.
      if (saveAttempted) await removeClaim(claimToken);
      if (!carrying) return signInWithoutClaim();
      throw new AnonymousDataWouldBeLostError(
        stranded.entryCount,
        stranded.pendingTakeCount,
        stranded.consentWaitingTakeCount,
      );
    }
    // Takes with no owner at all (recorded with no session) belong to the anonymous account being
    // left. Stamped with it now, before the switch, so the resume for the account signed in next does
    // not adopt them: they move to it only with this account's other takes, after a proven merge
    // (GOO-526). Bounded, since it waits on the queue's persist chain under the claim gate, and
    // best-effort: a failure leaves them to be adopted as before.
    await withAbortDeadline(SIGN_IN_STEP_TIMEOUT_MS, () => adoptOwnerlessTakesFor(sourceUid)).catch(
      (e) => Sentry.captureException(toError(e), { tags: { flow: 'adoptOwnerlessTakesFor' } }),
    );
    // And before the switch: a flow superseded while it wrote the claim must not move the device.
    // Nor leave the claim it just wrote behind. That claim is unbound and this flow is not going to
    // switch, so a later permanent session could bind it and redeem; retire it instead.
    try {
      step();
    } catch (e) {
      await removeClaim(claimToken);
      throw e;
    }

    // An empty account's claim is dropped on a failed switch, and the switch's own error stands,
    // as it did before this path minted: a "merge deferred" would promise a journal there is not.
    const switchFailed = async (original: unknown): Promise<unknown> => {
      if (carrying) return failedSwitchError(sourceUid, claimToken, original);
      await removeClaim(claimToken);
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
    if (!user?.id) {
      throw await switchFailed(new Error('signInWithIdToken returned no user'));
    }

    // Record where this claim is meant to go BEFORE trying to redeem it, so a refused or
    // interrupted redemption leaves it bound to this account (GOO-557). Confirmed now (GOO-582).
    // If it did not persist, the claim stays unbound, and only a session proven to be this
    // permanent account may redeem it; see pendingClaimVerdict (GOO-523).
    // The result itself is deliberately ignored here: a bind that isn't durable is exactly the
    // "stays unbound" case above, which pendingClaimVerdict already handles by requiring proof
    // before an unbound claim redeems, and the store has already reported the failed write to
    // whatever this call's caller does with a non-durable DurableWrite.
    await bindClaim(claimToken, user.id);

    // Redeem AFTER the switch, because the RPC moves rows into `auth.uid()` and that
    // has to be the destination account by now.
    const redeemed = await redeemWithDeadline(claimToken, user.id);
    if (redeemed.ok) {
      // The merge HAS happened by here. Clearing the entry is housekeeping, so a storage
      // failure must not turn a successful merge into a reported one — the retry path
      // treats an already-consumed claim as spent anyway. Settled before the clear, so that
      // retry reads its claim_not_found as a repeat and shows no notice over the moved rows.
      // The takes queued under the anonymous account move first; this process minted the claim, so
      // the ledger holds its source.
      await settleMergedTakes({ kind: 'merged' }, claimToken, user.id, null);
      await claimTokens.settleAndClear(claimToken, () => removeClaim(claimToken));
      return { user, claimedUid: user.id };
    }
    // Not reported when the server refused because the session already moved on: the claim
    // is untouched and stays pending for the account that is live (GOO-557).
    if (!isSessionMismatch(redeemed.error)) {
      Sentry.captureException(toError(redeemed.error), {
        tags: { flow: 'claimAnonymousData', aborted: String(redeemed.aborted), empty: String(!carrying) },
      });
    }
    // An empty account's claim is not kept for a retry. A retry that ended in claim_not_found
    // would tell the user their journal could not be moved, when there was nothing to move. The
    // empty account is left behind, as it was before this path minted.
    if (!carrying) {
      await removeClaim(claimToken);
      return { user };
    }
    // Signed in, but the journal has not moved. Nothing is lost — the claim is
    // unconsumed and the anonymous account is intact — but the user's entries are
    // invisible until a retry succeeds, so say so rather than let them find an
    // empty journal. The token and its destination are kept whatever the failure; the
    // re-bootstrap that follows, and the foreground retries after it, settle it.
    throw new AnonymousDataMergeDeferredError();
  } finally {
    // Released before the display-name update, which does not touch the claim.
    gateHeldBySignIn = false;
    release();
  }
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
async function failedSwitchError(sourceUid: string, claimToken: string, original: unknown): Promise<unknown> {
  let live: User | null = null;
  try {
    // Under a deadline, like every read made under the claim gate. A timeout leaves the claim unbound.
    const { data } = await withAbortDeadline(SESSION_READ_TIMEOUT_MS, () =>
      supabase.auth.getSession(),
    );
    live = data.session?.user ?? null;
  } catch {
    live = null;
  }
  if (live?.id === sourceUid) {
    await removeClaim(claimToken);
    return original;
  }
  if (live && isPermanentSessionUserFor(live, live.id)) {
    await bindClaim(claimToken, live.id);
    Sentry.captureException(toError(original), {
      tags: { flow: 'signInWithIdToken', settled: 'switched' },
    });
    return new AnonymousDataMergeDeferredError();
  }
  return original;
}

function extractUser(data: unknown): User | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as { user?: User | null; session?: Session | null };
  return d.user ?? d.session?.user ?? null;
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
 * Remove any audio still sitting in the private `entry-audio` bucket for this user.
 *
 * Normally there is none: the worker deletes each object as soon as its transcription is
 * submitted. But that cleanup is deliberately non-throwing — failing a submission over a
 * cleanup error would be worse — so a take whose transcription failed can leave its object
 * behind, and nothing else ever removes it.
 *
 * This has to happen from the CLIENT, and via the Storage API rather than SQL, which is not
 * a stylistic preference. Supabase installs a `protect_delete()` trigger on `storage.objects`
 * that rejects direct deletes outright ("Direct deletion from storage tables is not allowed"),
 * and it is right to: the row is only metadata, so deleting it would strand the actual bytes
 * in the object store instead of removing them. The bucket's own RLS grants the user delete
 * on their `{uid}/` prefix, so the client is the one party that can do this properly.
 *
 * Best-effort by the same reasoning as the worker's cleanup, but pointed the other way: a
 * user who asked to be deleted must not be blocked from it because a storage call failed.
 * Returns rather than throws; the caller proceeds to the account delete either way.
 */
async function purgeOwnAudio(userId: string): Promise<AudioPurgeOutcome> {
  // `list` caps at 100 per call and silently returns only the first page, so a single call
  // would leave the 101st object behind while reporting success. That looks like a
  // theoretical limit — audio is transient, so a healthy account has zero — but this
  // function exists precisely for the accounts that are NOT healthy, where cleanup has been
  // failing and objects have accumulated. The unbounded case is the whole point of it.
  const PAGE = 100;
  // Bounded so a `remove` that fails silently cannot spin forever re-listing the same page.
  // 100 pages is 10k objects, far past anything an account should ever hold.
  const MAX_PAGES = 100;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      // Always offset 0, never `page * PAGE`. Each pass deletes what it just listed, so the
      // next unprocessed object shifts down into the first slot — advancing the offset would
      // step over exactly the objects the previous remove failed to take.
      const { data, error } = await supabase.storage
        .from('entry-audio')
        .list(userId, { limit: PAGE, offset: 0 });
      // A list failure is NOT an empty bucket. Treating the two alike is what let a deletion
      // report success while every object survived; the caller needs to be able to tell them
      // apart even though neither stops the deletion.
      if (error) return audioPurgeUnconfirmed('list-failed');
      if (!data || data.length === 0) return AUDIO_PURGE_CONFIRMED;
      const { error: removeError } = await supabase.storage
        .from('entry-audio')
        .remove(data.map((o) => `${userId}/${o.name}`));
      // Previously discarded. A rejected removal means those objects are still there, and
      // saying otherwise is the whole defect.
      if (removeError) return audioPurgeUnconfirmed('remove-failed');
      // A short page means that was the last of them.
      if (data.length < PAGE) return AUDIO_PURGE_CONFIRMED;
    }
    // Every page was full and the ceiling was reached: more objects remain than we walked.
    return audioPurgeUnconfirmed('page-limit');
  } catch {
    // Still swallowed — the account deletion is the thing the user asked for, and it must
    // not be held hostage to a bucket listing. But it is now reported rather than erased:
    // delete_account registers the residue server-side, and the caller says "not confirmed"
    // instead of "done".
    return audioPurgeUnconfirmed('threw');
  }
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

/** Permanently delete the user's account and their data. Audio is purged first, from the
 *  client, because Storage cannot be reached from the RPC (see purgeOwnAudio). The
 *  delete_account RPC then removes the caller's auth.users row; every user-owned table is
 *  ON DELETE CASCADE and the FK-less llm_calls is purged explicitly, so the rest goes with
 *  it. Then sign out locally — the caller's next bootstrap creates a fresh anonymous user, so
 *  the app keeps working as a new, empty account. */
/** Thrown by deleteAccount when the session no longer holds the account the caller confirmed. */
export class AccountSessionChangedError extends Error {
  constructor() {
    super('The session no longer holds the account confirmed for deletion');
    this.name = 'AccountSessionChangedError';
  }
}

/**
 * `expected` is the account the user confirmed deleting (GOO-525): its uid, and whether it was an
 * anonymous session. When given, a session that now holds another account, or the same uid after
 * linkIdentity upgraded it in place, is refused before anything is touched. The audio purge, the
 * claim erasure and the RPC all act on the session read here, and delete_account is pinned to it.
 */
export async function deleteAccount(expected?: { uid: string; anonymous: boolean }): Promise<DeletionOutcome> {
  // Before the RPC, not after: the JWT is invalid once the account is gone, so this is the
  // last moment the user has permission to touch their own bucket prefix.
  //
  // getSession, not getUser: getUser makes a network round-trip that can fail independently
  // of everything else here, and a failure there would silently skip the purge while the
  // delete below still succeeded — audio surviving an account deletion the UI just promised
  // would remove it. getSession reads the local session, so the only way to miss the uid is
  // to genuinely not have one.
  const { data: sessionData } = await supabase.auth.getSession();
  const sessionUser = sessionData?.session?.user;
  const uid = sessionUser?.id;
  // Refuse to go further without a captured uid, rather than deleting whatever account the
  // session happens to hold by the time the RPC lands. withExpectedCaller sends no header for
  // a null uid — by design, so installs on older bundles keep working — which means an
  // unpinned delete_account would act on a session established between this read and the
  // request. There is nothing to delete without a session anyway, so refusing costs nothing
  // and removes the one path where this destructive RPC runs unpinned.
  if (!uid) throw new Error('No account session to delete');
  if (expected && (uid !== expected.uid || (sessionUser?.is_anonymous === true) !== expected.anonymous)) {
    throw new AccountSessionChangedError();
  }
  const purge = await purgeOwnAudio(uid);

  // Erase the journals written before signing in that were owed to THIS account (GOO-580).
  // Before the RPC below, for the same reason as the audio purge: the tokens authorise it,
  // but the caller still needs a session to present them under. The server's claim row carries
  // only anon_user_id, so the device is the only party that knows which anonymous accounts
  // were destined here; leaving them behind strands that journal on the server forever, owned
  // by a uid no session will ever hold again.
  //
  // Best-effort, deliberately: a user who asked to be deleted must not be blocked because a
  // stale token or a dropped connection got in the way. The server treats unknown, consumed
  // and expired tokens as no-ops for the same reason.
  const claimed = await eraseClaimedAnonymousAccounts(uid).catch(() => ({
    artifacts: 0,
    known: false,
  }));

  // Send what PostHog still holds for this account, then drop the identity, before the account
  // goes (GOO-867). The deletion registers the PostHog person for the worker to erase; an event
  // flushed or captured under the old analytics id afterwards would recreate it. Bounded at two
  // seconds and never throws, so analytics cannot hold up a deletion. If the RPC below fails,
  // the provider re-identifies on the next session change; until then events stay anonymous.
  await flushAndResetPostHog();

  // Pinned to the uid everything above was done under. The audio purge and the claim erasure
  // are both awaited first, and a session change during that window would otherwise have this
  // call delete the NEW session's account while leaving the captured one's data behind.
  const { data: residue, error } = await withExpectedCaller(supabase.rpc('delete_account'), uid);
  if (error) throw error;
  // The RPC returns the count of artifacts it registered for the drain and could not erase
  // itself. Deploys are independent (see the root CLAUDE.md), so this bundle can be talking
  // to a server whose delete_account still returns void — that arrives as null.
  //
  // A null is UNKNOWN, not zero. That server has no deletion_register and no drain, so its
  // residue is not swept by anything; reporting a confirmed-complete deletion against it
  // would be the same false success this whole field exists to prevent. Those installs now
  // see the partial-deletion copy, which is what is actually true for them.

  // The account is gone server-side now; local sign-out is best-effort cleanup — a
  // failure here must NOT surface as "delete failed" and make the user retry a
  // deletion that already succeeded. The stale/invalid session is replaced by a
  // fresh anonymous one on the next bootstrap regardless.
  await nativeSignOut().catch(() => {});
  // The residue math lives in summarizeDeletion, which is covered (GOO-550).
  return summarizeDeletion({ audio: purge, residue, claimed });
}
