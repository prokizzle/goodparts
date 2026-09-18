import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import {
  GoogleSignin,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import type { Session, User } from '@supabase/supabase-js';

import { secureSessionStorage } from './secureStorage';
import * as Sentry from '@sentry/react-native';

import { supabase } from './config';
import { toError } from '../utils/errors';
import {
  GoogleSignInError,
  classifyGoogleSignInError,
  googleSignInSentryTags,
} from '../services/googleSignInErrors';
import {
  AnonymousDataMergeDeferredError,
  AnonymousDataWouldBeLostError,
  SignInBusyError,
  SignInSupersededError,
  UNBOUND_CLAIM_DESTINATION,
  isPermanentSessionUserFor,
  pendingClaimVerdict,
  shouldBlockExistingAccountSignIn,
  signInAdmission,
} from '../services/anonymousDataGuard';
import { createClaimGate } from '../services/mergeClaimGate';
import {
  classifyClaimFailure,
  isObservableClaimFailure,
  isGateWedged,
  outcomeForFailure,
  shouldReportClaimFailure,
  type MergeClaimCaller,
  type PendingClaimOutcome,
} from '../services/mergeClaimOutcome';
import { createMergeClaimTokenLedger } from '../services/mergeClaimTokenLedger';
import {
  MERGE_CLAIM_ORIGIN_KEY,
  claimOriginSource,
  encodeClaimOrigin,
  mergedTakeOwnerFor,
} from '../services/mergedTakeOwners';
import {
  adoptMergedTakes,
  adoptOwnerlessTakesFor,
  pendingTakeCount,
} from '../services/recording';
import { claimAnonymousData, createMergeClaim } from './journal';
import { isSessionMismatch } from './expectedCaller';

// Native (id-token) auth integration. This is device-only, side-effecting glue —
// it acquires an Apple/Google id token, then converts the CURRENT anonymous
// Supabase user *in place* via linkIdentity (same uid → journal data preserved),
// falling back to signInWithIdToken when the identity already belongs to an
// account (returning user / fresh install) AND the anonymous session has nothing
// to strand. Excluded from unit coverage; the testable decisions live in
// `services/accountAuth.ts` and `services/anonymousDataGuard.ts`.

export type NativeProvider = 'apple' | 'google';

/** The user dismissed the native sheet. Callers treat this as a silent no-op. */
export class AuthCancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'AuthCancelledError';
  }
}

// webClientId is the OAuth *audience* Supabase validates the Google id_token
// against; iosClientId scopes the native flow. Both come from the Google console.
const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

let googleConfigured = false;
function configureGoogle(): void {
  if (googleConfigured) return;
  // Fail fast with a clear message rather than letting GoogleSignin.configure run
  // with an undefined value and surface as an opaque native sign-in error.
  // webClientId is the id_token audience (both platforms); iosClientId is only
  // required for the native iOS flow.
  if (!GOOGLE_WEB_CLIENT_ID) {
    throw new Error('Google sign-in is not configured: set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.');
  }
  if (Platform.OS === 'ios' && !GOOGLE_IOS_CLIENT_ID) {
    throw new Error('Google sign-in on iOS requires EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID.');
  }
  GoogleSignin.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    iosClientId: GOOGLE_IOS_CLIENT_ID,
  });
  googleConfigured = true;
}

interface NativeToken {
  token: string;
  accessToken?: string;
  fullName: string | null;
}

function isAppleCancel(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { code?: string }).code === 'ERR_REQUEST_CANCELED'
  );
}

async function appleToken(): Promise<NativeToken> {
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
  } catch (e) {
    if (isAppleCancel(e)) throw new AuthCancelledError();
    throw e;
  }
  if (!credential.identityToken) throw new Error('Apple sign-in returned no identity token');
  // Apple only sends the name on the very first authorization.
  const parts = [credential.fullName?.givenName, credential.fullName?.familyName]
    .filter(Boolean)
    .join(' ')
    .trim();
  return { token: credential.identityToken, fullName: parts || null };
}

async function googleToken(): Promise<NativeToken> {
  configureGoogle();
  let response: Awaited<ReturnType<typeof GoogleSignin.signIn>>;
  try {
    // hasPlayServices is inside the try on purpose: a device without (or with outdated)
    // Play services throws PLAY_SERVICES_NOT_AVAILABLE here, not from signIn().
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: false });
    response = await GoogleSignin.signIn();
  } catch (e) {
    // Classified rather than swallowed (GOO-491): on Android every failure used to reach
    // the screen as a generic "Sign-in failed" with no Sentry capture, so DEVELOPER_ERROR
    // (an unregistered signing-certificate SHA-1 — the Play App Signing key rather than
    // the upload key — or a wrong client id), a missing Play services, and a plain cancel
    // were indistinguishable in production. Only a cancel is not worth reporting.
    const kind = classifyGoogleSignInError(e, statusCodes);
    if (kind === 'cancelled') throw new AuthCancelledError();
    const failure = new GoogleSignInError(kind, e);
    Sentry.captureException(failure, {
      tags: googleSignInSentryTags(failure),
      extra: { platform: Platform.OS, message: toError(e).message },
    });
    throw failure;
  }
  if (!isSuccessResponse(response)) throw new AuthCancelledError();
  const idToken = response.data.idToken;
  if (!idToken) throw new Error('Google sign-in returned no id token');
  // access_token strengthens the link call; best-effort (not fatal if missing).
  let accessToken: string | undefined;
  try {
    accessToken = (await GoogleSignin.getTokens()).accessToken;
  } catch {
    accessToken = undefined;
  }
  return { token: idToken, accessToken, fullName: response.data.user.name ?? null };
}

/**
 * Where an unredeemed merge claim waits.
 *
 * Persisted BEFORE the session switch and cleared only once the merge has actually
 * happened, so the window where the user is signed in but their journal has not
 * moved is recoverable rather than silent. The claim is single-use and short-lived
 * server-side, so a stale token is inert rather than dangerous.
 *
 * Every read, write and redemption of this key and the destination key below happens while
 * holding `mergeClaimGate` (GOO-523).
 */
const MERGE_CLAIM_KEY = 'goodparts.pendingMergeClaim';
/**
 * The account a pending claim was minted to move the journal INTO. Set to UNBOUND_CLAIM_DESTINATION
 * when the claim is minted, then to the destination uid once the sign-in's session switch has
 * succeeded, or by failedSwitchError when a switch reported failure but the live session shows it
 * happened anyway, so a uid here always names a permanent account. A missing or unreadable value
 * holds the claim. The token alone
 * names only the source, so without this any later session could redeem it into itself; see
 * pendingClaimVerdict (GOO-557).
 */
const MERGE_CLAIM_DESTINATION_KEY = 'goodparts.pendingMergeClaimDestination';
/**
 * The anonymous account a pending claim was minted from. Advisory only, for Sentry: unlike the
 * destination it is not part of the safety proof, but carrying it lets a spent claim be reported
 * with the uid that is now stranded. It proves nothing about which queued takes a merge moved; that
 * proof is MERGE_CLAIM_ORIGIN_KEY, which pairs the source with its token and is read back at mint
 * (GOO-526).
 */
const MERGE_CLAIM_SOURCE_KEY = 'goodparts.pendingMergeClaimSource';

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
 * Best-effort removal of the stored claim. The caller has already decided; a claim left
 * behind is spent anyway and the redeem path treats it as such.
 *
 * No try/catch: `secureSessionStorage.removeItem` cannot reject — it guards its own
 * SecureStore and AsyncStorage calls and reports failures to Sentry itself. Wrapping it
 * here would be dead code claiming to handle something that never arrives.
 */
async function clearMergeClaim(): Promise<void> {
  await secureSessionStorage.removeItem(MERGE_CLAIM_KEY);
  // The destination only means anything alongside its token, so it goes with it.
  await secureSessionStorage.removeItem(MERGE_CLAIM_DESTINATION_KEY);
  await secureSessionStorage.removeItem(MERGE_CLAIM_SOURCE_KEY);
  await secureSessionStorage.removeItem(MERGE_CLAIM_ORIGIN_KEY);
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
export async function hasPendingMergeClaim(): Promise<boolean> {
  const release = mergeClaimGate.tryAcquire();
  if (!release) return true;
  try {
    // Deliberately not raced against a deadline. secureSessionStorage.getItem is not read-only: it
    // can write the value it read back to SecureStore or migrate it. A read abandoned by a deadline
    // would release the gate while that write is still pending, and could land after a newer
    // sign-in replaced the claim, restoring the old token. A storage call that never settles is
    // tracked in GOO-582.
    return Boolean(await secureSessionStorage.getItem(MERGE_CLAIM_KEY));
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
  originSourceUid: string | null,
): Promise<void> {
  const decision = mergedTakeOwnerFor({
    outcome,
    destinationUid,
    mintedHere: claimTokens.mintFor(claimToken),
    originSourceUid,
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
 * one-hour server TTL runs out.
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
  const claimToken = await secureSessionStorage.getItem(MERGE_CLAIM_KEY);
  if (!claimToken) return { kind: 'none' };
  const claimSourceUid = await secureSessionStorage.getItem(MERGE_CLAIM_SOURCE_KEY);
  // The account whose queued takes a proven redemption re-owns, when this process did not mint the
  // claim. Null unless the record names this token (GOO-526).
  const originSourceUid = claimOriginSource(
    await secureSessionStorage.getItem(MERGE_CLAIM_ORIGIN_KEY),
    claimToken,
  );
  // Only the account this claim was minted to move into may redeem it. Any other session holds
  // it untouched: the token is left in place for its own account, whose next attempt redeems it
  // (GOO-557). A claim with no recorded destination goes only to a session proven to be that
  // permanent account (GOO-523).
  // A destination that cannot be read holds too: storage answers a failed read with null, the same
  // as a missing key, and guessing "unbound" would let a claim bound to another account be taken.
  const destinationUid = await secureSessionStorage.getItem(MERGE_CLAIM_DESTINATION_KEY);
  const verdict = await pendingClaimVerdict(destinationUid, expectedUid, readLiveSessionUser);
  if (verdict === 'hold-destination') return { kind: 'held', reason: 'destination' };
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
    // it bound; see pendingClaimVerdict. Read back, as the mint does, because the storage adapter
    // can swallow a failed write: an attempt on a binding that did not persist would leave the
    // claim unbound after a failure, for a later permanent account to take. If it did not persist,
    // nothing is attempted, and the claim holds for a retry.
    await secureSessionStorage.setItem(MERGE_CLAIM_DESTINATION_KEY, expectedUid);
    if ((await secureSessionStorage.getItem(MERGE_CLAIM_DESTINATION_KEY)) !== expectedUid) {
      return { kind: 'held', reason: 'destination-unknown' };
    }
  }

  const redeemed = await redeemWithDeadline(claimToken, expectedUid);
  if (redeemed.ok) {
    await settleMergedTakes({ kind: 'merged' }, claimToken, expectedUid, originSourceUid);
    // Settled before the clear, which may not persist: a later attempt that finds this token and
    // gets claim_not_found is then a repeat over rows that moved, not a claim that expired.
    await claimTokens.settleAndClear(claimToken, clearMergeClaim);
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
    await settleMergedTakes(outcome, claimToken, expectedUid, originSourceUid);
    await claimTokens.settleAndClear(claimToken, clearMergeClaim);
  }
  if (shouldReportClaimFailure(failure, caller, foregroundFailureReportedFor.has(claimToken))) {
    foregroundFailureReportedFor.add(claimToken);
    const tags: Record<string, string> = { flow: 'redeemPendingMergeClaim', caller, failure };
    if (isObservableClaimFailure(failure) && claimSourceUid) tags.anonymousUid = claimSourceUid;
    // Still reported, so how often a committed merge loses its response stays countable.
    if (outcome.kind === 'spent' && outcome.consumed) tags.consumed = 'proven';
    Sentry.captureException(toError(redeemed.error), {
      tags,
      extra: isObservableClaimFailure(failure) ? { anonymousUid: claimSourceUid ?? null } : undefined,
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
async function currentSessionEntryCount(): Promise<number | null> {
  try {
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
export async function nativeSignIn(provider: NativeProvider): Promise<User | null> {
  // Decided and recorded before the first await, so a second call in the same tick is refused too.
  const now = Date.now();
  const admission = signInAdmission(
    activeSignIn?.lastProgressAt ?? null,
    now,
    activeSignIn?.staleAfterMs ?? NATIVE_SIGN_IN_STALE_MS,
  );
  if (admission === 'busy') throw new SignInBusyError('sign-in');
  if (admission === 'supersede') {
    Sentry.captureMessage('native sign-in superseded after a stall', {
      level: 'warning',
      tags: { flow: 'nativeSignIn' },
    });
  }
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
    return await signInWithNativeToken(provider, step);
  } finally {
    // Only its own record: a superseded flow that finishes late must not clear the one that
    // replaced it.
    if (activeSignIn === mine) activeSignIn = null;
  }
}

async function signInWithNativeToken(
  provider: NativeProvider,
  /** Marks progress, and throws if a newer sign-in has superseded this one; see nativeSignIn. */
  step: () => void,
): Promise<User | null> {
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
    user = await signInToExistingAccount(provider, token, accessToken, step);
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
  step();
  if (!user || user.is_anonymous) {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  }

  // Persist the display name Apple/Google only surface on first authorization.
  if (fullName && user && !hasName(user)) {
    // Again after the user read above, which can outlast the stale window.
    step();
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
): Promise<User | null> {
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
    const strandedCount = await currentSessionEntryCount();
    // Queued takes are counted too: they have no entry row yet, so the query above
    // cannot see them, and they are the MORE fragile half — a WAV on disk whose job
    // stops being drainable the moment the uid changes.
    // Bounded like the count: it can wait on the transcription queue's startup sweep and local
    // storage, under the claim gate. A timeout reads as unknown, and unknown blocks.
    const strandedTakes = await withAbortDeadline(SIGN_IN_STEP_TIMEOUT_MS, () =>
      pendingTakeCount(),
    ).catch(() => null);
    const credentials = { provider, token, access_token: accessToken };
    // Before either switch below: a superseded flow must not move the device to its account after
    // the newer flow has signed in.
    step();

    if (!shouldBlockExistingAccountSignIn(strandedCount, strandedTakes)) {
      // Nothing to carry across, so nothing to mint.
      const { data, error } = await supabase.auth.signInWithIdToken(credentials);
      if (error) throw error;
      return data.user;
    }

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
      // behaviour: refuse, rather than sign in and strand it.
      Sentry.captureException(toError(e), { tags: { flow: 'createMergeClaim' } });
      throw new AnonymousDataWouldBeLostError(strandedCount, strandedTakes);
    }
    claimTokens.recordMint(claimToken, mintStartedAt, sourceUid);
    // Before touching the stored claim: a flow superseded while it minted must not overwrite the
    // pending token or unbind the previous one. Outside the try above, which would turn it into a
    // refusal; the token just minted is inert, as above.
    step();
    // Set only once the new token is confirmed in place. Until then a failed write may have left a
    // previous deferred claim untouched, and that claim must survive this refused sign-in.
    let tokenReplaced = false;
    try {
      await secureSessionStorage.setItem(MERGE_CLAIM_KEY, claimToken);
      // Read back rather than trust the write. secureSessionStorage never throws —
      // it degrades to AsyncStorage and reports, because it sits under sign-in and
      // an adapter that throws is an app that cannot authenticate. That guarantee
      // is right for the session and wrong here: this is the one caller whose
      // SAFETY decision depends on the write having happened, and a swallowed
      // failure would let sign-in proceed with no claim and strand the journal —
      // the exact loss GOO-354 exists to prevent. So confirm it directly.
      if ((await secureSessionStorage.getItem(MERGE_CLAIM_KEY)) !== claimToken) {
        throw new Error('merge claim was not persisted');
      }
      tokenReplaced = true;
      // Best-effort observability metadata for a later spent-claim report. The sign-in's safety
      // depends on the token and destination writes, not on remembering which anonymous uid the
      // token names. Cleared first so a swallowed write failure cannot leave the previous claim's
      // source paired with this token.
      await secureSessionStorage.removeItem(MERGE_CLAIM_SOURCE_KEY);
      await secureSessionStorage.setItem(MERGE_CLAIM_SOURCE_KEY, sourceUid);
      // The origin record, which unlike the source above proves something: which anonymous
      // account's queued takes a redemption made by a LATER launch may re-own (GOO-526). So it is
      // read back like the token, and paired with the token, so a record a failed clear left from
      // an earlier claim proves nothing. Cleared first for the same reason as the source.
      //
      // In its own try, because it is not part of the sign-in's safety proof. Every way this can
      // fail — a swallowed write, an unreadable read-back, a record left from another claim —
      // reads as "no source" at redemption, which re-owns nothing rather than the wrong thing, and
      // this process does not consult it at all: the token ledger holds the source for the redeem
      // that follows. Refusing the sign-in here would trade a merge that works for takes that would
      // have been re-ownable after a relaunch. So report it and carry on.
      try {
        await secureSessionStorage.removeItem(MERGE_CLAIM_ORIGIN_KEY);
        await secureSessionStorage.setItem(
          MERGE_CLAIM_ORIGIN_KEY,
          encodeClaimOrigin(claimToken, sourceUid),
        );
        if (
          claimOriginSource(
            await secureSessionStorage.getItem(MERGE_CLAIM_ORIGIN_KEY),
            claimToken,
          ) !== sourceUid
        ) {
          throw new Error('read back a record that does not name this claim');
        }
      } catch (e) {
        Sentry.captureMessage('merge claim origin was not persisted', {
          level: 'warning',
          tags: { flow: 'mergedTakeOwner', reason: 'origin-not-persisted' },
          extra: { sourceUid, error: toError(e).message },
        });
      }
      // The new token has no destination until the switch below, and says so with an explicit
      // marker rather than a missing key, which a failed read would look like. Written only now,
      // once the new token is confirmed: had the token write failed, the OLD token would still be
      // in place, and it must stay bound to the account it was minted for. Read back like the
      // token, because a lost marker would leave the new token beside the previous claim's
      // destination (GOO-523).
      await secureSessionStorage.setItem(MERGE_CLAIM_DESTINATION_KEY, UNBOUND_CLAIM_DESTINATION);
      if (
        (await secureSessionStorage.getItem(MERGE_CLAIM_DESTINATION_KEY)) !==
        UNBOUND_CLAIM_DESTINATION
      ) {
        throw new Error('merge claim destination was not persisted');
      }
    } catch (e) {
      // Without a stored claim there is no way to carry the journal across, so fall
      // back to the old behaviour: refuse, rather than sign in and strand it.
      Sentry.captureException(toError(e), { tags: { flow: 'createMergeClaim' } });
      // Once the new token has replaced the previous one, a failure to write its marker would leave
      // it beside the previous claim's destination, where it could be redeemed into the wrong
      // account. Clear both rather than leave that pairing. Before that point, nothing is cleared.
      if (tokenReplaced) await clearMergeClaim();
      throw new AnonymousDataWouldBeLostError(strandedCount, strandedTakes);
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
      await clearMergeClaim();
      throw e;
    }

    let switched: Awaited<ReturnType<typeof supabase.auth.signInWithIdToken>>;
    try {
      switched = await supabase.auth.signInWithIdToken(credentials);
    } catch (e) {
      throw await failedSwitchError(sourceUid, e);
    }
    if (switched.error) throw await failedSwitchError(sourceUid, switched.error);
    const user = switched.data.user;
    if (!user?.id) {
      throw await failedSwitchError(sourceUid, new Error('signInWithIdToken returned no user'));
    }

    // Record where this claim is meant to go BEFORE trying to redeem it. If the redemption below
    // is refused or interrupted, the token stays pending, and without a recorded destination it
    // could be redeemed into the wrong account (GOO-557). Written only now, because until the
    // switch succeeded there was no destination to name. Not read back: if this write is lost,
    // the claim is left unbound, and only a session proven to be this permanent account may then
    // redeem it; see pendingClaimVerdict (GOO-523).
    await secureSessionStorage.setItem(MERGE_CLAIM_DESTINATION_KEY, user.id);

    // Redeem AFTER the switch, because the RPC moves rows into `auth.uid()` and that
    // has to be the destination account by now.
    const redeemed = await redeemWithDeadline(claimToken, user.id);
    if (redeemed.ok) {
      // The merge HAS happened by here. Clearing the key is housekeeping, so a storage
      // failure must not turn a successful merge into a reported one — the retry path
      // treats an already-consumed claim as spent anyway. Settled before the clear, so that
      // retry reads its claim_not_found as a repeat and shows no notice over the moved rows.
      // The takes queued under the anonymous account move first; this process minted the claim, so
      // the ledger holds its source.
      await settleMergedTakes({ kind: 'merged' }, claimToken, user.id, null);
      await claimTokens.settleAndClear(claimToken, clearMergeClaim);
      return user;
    }
    // Not reported when the server refused because the session already moved on: the claim
    // is untouched and stays pending for the account that is live (GOO-557).
    if (!isSessionMismatch(redeemed.error)) {
      Sentry.captureException(toError(redeemed.error), {
        tags: { flow: 'claimAnonymousData', aborted: String(redeemed.aborted) },
      });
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
 *   - Still the minting account: the switch did not happen, and the claim names the account this
 *     device is still signed in as. Left behind, every attempt would get cannot_claim_self, so it
 *     is cleared, and the original error stands.
 *   - A permanent account: the switch did happen. The claim is bound to that account like any
 *     other, and the user is signed in with a merge pending, which is the deferred outcome rather
 *     than a failure. "Sign-in failed" would invite a second attempt that can only be refused,
 *     because a permanent session cannot mint a claim.
 *   - Anything else, or unreadable: the claim is left unbound, which keeps any anonymous session
 *     from redeeming it, and the original error stands.
 */
async function failedSwitchError(sourceUid: string, original: unknown): Promise<unknown> {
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
    await clearMergeClaim();
    return original;
  }
  if (live && isPermanentSessionUserFor(live, live.id)) {
    await secureSessionStorage.setItem(MERGE_CLAIM_DESTINATION_KEY, live.id);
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
async function purgeOwnAudio(userId: string): Promise<void> {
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
      if (error || !data || data.length === 0) return;
      await supabase.storage.from('entry-audio').remove(data.map((o) => `${userId}/${o.name}`));
      // A short page means that was the last of them.
      if (data.length < PAGE) return;
    }
  } catch {
    // Swallowed on purpose. See above: the account deletion is the thing the user asked
    // for, and it must not be held hostage to a bucket listing.
  }
}

/** Permanently delete the user's account and their data. Audio is purged first, from the
 *  client, because Storage cannot be reached from the RPC (see purgeOwnAudio). The
 *  delete_account RPC then removes the caller's auth.users row; every user-owned table is
 *  ON DELETE CASCADE and the FK-less llm_calls is purged explicitly, so the rest goes with
 *  it. Then sign out locally — the caller's next bootstrap creates a fresh anonymous user, so
 *  the app keeps working as a new, empty account. */
export async function deleteAccount(): Promise<void> {
  // Before the RPC, not after: the JWT is invalid once the account is gone, so this is the
  // last moment the user has permission to touch their own bucket prefix.
  //
  // getSession, not getUser: getUser makes a network round-trip that can fail independently
  // of everything else here, and a failure there would silently skip the purge while the
  // delete below still succeeded — audio surviving an account deletion the UI just promised
  // would remove it. getSession reads the local session, so the only way to miss the uid is
  // to genuinely not have one.
  const { data: sessionData } = await supabase.auth.getSession();
  const uid = sessionData?.session?.user?.id;
  if (uid) await purgeOwnAudio(uid);

  const { error } = await supabase.rpc('delete_account');
  if (error) throw error;
  // The account is gone server-side now; local sign-out is best-effort cleanup — a
  // failure here must NOT surface as "delete failed" and make the user retry a
  // deletion that already succeeded. The stale/invalid session is replaced by a
  // fresh anonymous one on the next bootstrap regardless.
  await nativeSignOut().catch(() => {});
}
