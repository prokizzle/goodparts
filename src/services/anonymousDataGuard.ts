import type { ObservableClaimFailure } from './mergeClaimOutcome';

/**
 * Refuses a sign-in that would strand the journal written before signing in.
 *
 * Anonymous sessions are not throwaway here: the anonymous uid OWNS the user's
 * entries, parts and people, and RLS scopes every row to it. Signing in has two
 * very different outcomes:
 *
 *   - a NEW account: `linkIdentity` upgrades the SAME uid in place, so the data
 *     is still the caller's and nothing moves;
 *   - an EXISTING account: linking fails ("identity already linked"), the client
 *     authenticates as the other uid instead, and every anonymous row is left
 *     behind — reachable by nobody, because no session will ever carry that uid
 *     again.
 *
 * The second case is GOO-354, and `supabase/auth.ts` used to take it on the
 * stated assumption that the "throwaway anon is empty". It frequently is not.
 *
 * Merging the two accounts is the real fix and is a feature of its own (sixteen
 * user-owned tables, `unique (user_id, canonical_name)` on parts and persons,
 * and three tables keyed one row per user). Until that exists, this module
 * stops the silent loss: if the anonymous session holds anything, the sign-in is
 * refused and explained rather than quietly discarding it.
 */

/** Thrown instead of switching sessions when anonymous data would be stranded. */
export class AnonymousDataWouldBeLostError extends Error {
  /** Entries counted on the anonymous session, or null when it could not be read. */
  readonly entryCount: number | null;
  /**
   * Recordings queued or failed on this device with no entry row yet, or null when
   * the durable queue could not be read at all.
   */
  readonly pendingTakeCount: number | null;
  /**
   * Of `pendingTakeCount`, how many are parked waiting for a cloud-consent grant (GOO-676) —
   * always a number, since the in-memory consent-waiting set has no unreadable-storage case.
   */
  readonly consentWaitingTakeCount: number;

  constructor(
    entryCount: number | null,
    pendingTakeCount: number | null,
    consentWaitingTakeCount = 0,
  ) {
    super('Signing in would leave this device’s entries behind');
    this.name = 'AnonymousDataWouldBeLostError';
    this.entryCount = entryCount;
    this.pendingTakeCount = pendingTakeCount;
    this.consentWaitingTakeCount = consentWaitingTakeCount;
  }
}

/**
 * Whether signing in to an ALREADY-EXISTING account must be refused.
 *
 * An unknown count (`null` — the query failed) blocks too, and that asymmetry is
 * deliberate: refusing a sign-in that would have been safe costs the user one
 * confusing dialog, while allowing one that was not costs them their journal,
 * permanently and silently. The only safe default is to stop when we cannot
 * prove there is nothing to lose.
 */
export function shouldBlockExistingAccountSignIn(
  entryCount: number | null,
  pendingTakeCount: number | null,
): boolean {
  // A queued take is not yet an entry row, so the server count cannot see it — and
  // it is MORE fragile than one, not less. Its WAV is on disk and its job carries
  // the uid that recorded it, so after a session switch `isDrainableBy` rejects it
  // and the drain parks it forever: a recording that exists, cannot transcribe, and
  // belongs to nobody. Counting only `entries` would have waved exactly that case
  // through.
  // null on either side means "could not be read", which is not the same as zero.
  // The durable queue degrades to an empty list on a storage or parse failure, so a
  // length alone cannot tell an empty device from an unreadable one.
  if (pendingTakeCount === null) return true;
  if (pendingTakeCount > 0) return true;
  if (entryCount === null) return true;
  return entryCount > 0;
}

/** What the sign-in screen shows when the guard fires. */
export interface AnonymousDataWarning {
  title: string;
  message: string;
}

/**
 * Copy for the refusal.
 *
 * Leads with the reassurance, because the user just tapped Sign in and got
 * stopped: the first thing they need to know is that their writing is still
 * there. The unknown-count wording avoids naming a number we could not read
 * rather than guessing at one.
 *
 * `consentWaitingTakeCount` — not the bare `pendingTakeCount` — decides whether the copy points
 * the user at the consent-waiting card. `pendingTakeCount` is the WHOLE durable queue: ordinary
 * transcribing takes, offline ones, failed ones, and jobs owned by another account are all
 * counted there, and none of those is fixed by "tap Review cloud transcription" — a failed take
 * needs Retry, and a foreign job may not even be rendered in this session (GOO-676). Naming
 * consent only when a consent-waiting take is actually the reason keeps the guard's other
 * pending-take states on the previous, generic wording instead of sending the user looking for a
 * card that isn't there.
 */
export function anonymousDataWarning(
  entryCount: number | null,
  pendingTakeCount: number | null,
  consentWaitingTakeCount = 0,
): AnonymousDataWarning {
  // A take still being transcribed is described as an entry on purpose. To the user
  // it is the thing they just recorded; "queued transcription job" is our word for
  // it, not theirs.
  const known =
    entryCount === null || pendingTakeCount === null ? null : entryCount + pendingTakeCount;
  const subject =
    known === null
      ? 'Entries saved on this device are'
      : known === 1
        ? '1 entry saved on this device is'
        : `${known} entries saved on this device are`;
  return {
    title: 'Your entries are still here',
    message:
      `${subject} not part of an account yet, and signing in to an existing account ` +
      'would leave them behind. Nothing has been lost. Keep journaling on this device, ' +
      'and sign in on the account these entries already belong to.' +
      (consentWaitingTakeCount > 0
        ? ` ${consentWaitingTakeCount === 1 ? '1 recording is' : `${consentWaitingTakeCount} recordings are`} waiting to finish. ` +
          'Open Journal and find the waiting recording. If it says “Waiting for your OK to transcribe”, ' +
          'tap Review cloud transcription. Let it finish, then try signing in again.'
        : ''),
  };
}

/**
 * Thrown when the sign-in succeeded but the journal has not moved yet.
 *
 * This is a genuinely different outcome from both success and failure, and it is
 * the one worth being careful about. The session has already switched, so the
 * user IS signed in to the right account — but their earlier entries are still
 * owned by the anonymous account and therefore invisible. Nothing is lost: the
 * claim is unconsumed, the anonymous account is intact, and the token is kept so
 * the merge can be retried. Saying "sign-in failed" here would be false, and
 * saying nothing would leave the user staring at a journal that looks emptied.
 */
export class AnonymousDataMergeDeferredError extends Error {
  constructor() {
    super('Signed in, but this device’s entries have not moved yet');
    this.name = 'AnonymousDataMergeDeferredError';
  }
}

/** What the sign-in screen shows when the merge could not finish. */
export function mergeDeferredWarning(): AnonymousDataWarning {
  return {
    title: 'You are signed in',
    message:
      'Your earlier entries from this device have not moved across yet, so they are ' +
      'not in your journal right now. Nothing has been lost. We will keep trying, and ' +
      'they will appear once it succeeds.',
  };
}

/**
 * What the app shows once a spent deferred merge claim has nothing left to do for this account.
 *
 * Neutral on purpose. `claim_not_found` is the server's answer both for a claim that expired and for
 * one an earlier attempt already consumed, and the app cannot tell which (GOO-545), so the copy says
 * only that the move could not be confirmed. `not_anonymous` is certain: the source account linked a
 * sign-in of its own before the claim was redeemed, and the server refused before moving or deleting
 * anything. Neither mentions retries, which may still be reloading when it appears. Support is
 * reached from Settings.
 */
export function mergeClaimFailureWarning(reason: ObservableClaimFailure): AnonymousDataWarning {
  return {
    title: 'Check your earlier entries',
    message:
      reason === 'claim_not_found'
        ? 'We could not confirm that your earlier entries from this device moved into this account. ' +
          'If they are not in your journal, contact support from Settings and we will help find them.'
        : 'Your earlier entries from this device were not moved into this account, because they now ' +
          'belong to another account with its own sign-in. Nothing was deleted. If you are not sure ' +
          'which account that is, contact support from Settings and we will help.',
  };
}

/**
 * Whether a merge claim left pending by an earlier sign-in may be redeemed by THIS session.
 *
 * The claim token itself names only the anonymous SOURCE account; nothing in it says where the
 * journal should go. So once a sign-in to B has minted it, a later session could redeem it into
 * a different account entirely: B's own redemption is refused with session_mismatch because the
 * session has already moved on to C, the token stays pending, and C's next bootstrap redeems it
 * — naming C, which matches C's session, so the server allows it and A's journal lands in C
 * (GOO-557).
 *
 * The sign-in records where a claim goes next to the token. When it mints, it writes
 * {@link UNBOUND_CLAIM_DESTINATION} beside the token, and replaces that with the destination uid
 * once the switch succeeds, so a recorded uid is always a permanent account. A pending claim is
 * redeemed only by that account; any other session holds it untouched, for the account it belongs
 * to.
 *
 * An explicitly unbound claim is `redeem-if-permanent`. The sign-in never got as far as recording
 * a destination: a crash between minting and the switch, a switch that failed without showing
 * where it left the device, or a destination write that did not land. The caller may redeem it
 * only after proving the live session is a permanent account with this uid. An anonymous
 * destination is not safe: `claim_anonymous_data` does not refuse one, the next sign-in abandons
 * it and the journal with it, and mid-sign-in the anonymous session is the very account that
 * minted the claim (GOO-523). So a token like this held on an anonymous session is inert, and the
 * next claim that session mints replaces it.
 *
 * No readable destination at all is `hold-unknown`. Storage reports a failed read exactly like a
 * missing key, so a keychain hiccup must not turn a claim bound to one account into one that any
 * permanent session may take. The next attempt reads it again (GOO-523).
 */
export type PendingClaimDecision = 'redeem' | 'hold' | 'hold-unknown' | 'redeem-if-permanent';

/**
 * The destination value that marks a claim as minted but not yet bound. Not a uuid, so it can
 * never match an account.
 */
export const UNBOUND_CLAIM_DESTINATION = 'unbound';

export function pendingClaimDecision(
  storedDestinationUid: string | null,
  currentUid: string,
): PendingClaimDecision {
  if (storedDestinationUid === null) return 'hold-unknown';
  if (storedDestinationUid === UNBOUND_CLAIM_DESTINATION) return 'redeem-if-permanent';
  return storedDestinationUid === currentUid ? 'redeem' : 'hold';
}

/** The fields of an auth user the permanence check reads. */
export interface SessionUserLike {
  readonly id: string;
  readonly is_anonymous?: boolean;
}

/**
 * Whether the live session is a permanent account with the expected uid. `is_anonymous` has to
 * say false: a user object that does not say is not proof.
 */
export function isPermanentSessionUserFor(
  user: SessionUserLike | null,
  expectedUid: string,
): boolean {
  return user !== null && user.id === expectedUid && user.is_anonymous === false;
}

export type PendingClaimVerdict =
  | 'redeem'
  /** Redeem, and first record the proven account as the claim's destination. */
  | 'redeem-and-bind'
  | 'hold-destination'
  | 'hold-unknown'
  | 'hold-not-permanent';

/**
 * The whole redeem-or-hold decision for a pending claim, including the permanence proof that
 * {@link pendingClaimDecision} asks for. Kept here, with the live session read injected, so the
 * rule that an unbound claim never goes to an anonymous or unproven session is tested where it is
 * decided rather than trusted to the caller (GOO-523).
 *
 * The live user is read only for an explicitly unbound claim, and a read that fails is not proof.
 *
 * Permanence alone does not say an account is the one the claim was meant for, so an unbound claim
 * is bound to the first permanent account proven to hold it (`redeem-and-bind`), before any
 * attempt to redeem. An unbound claim exists only when a sign-in switched, or may have, without
 * recording where to, and the session auth-js persisted from that switch is the one a relaunch or
 * a retry finds first. Binding there means that if the redemption then fails and the user signs
 * out and into another account, that account holds the claim instead of taking it.
 */
export async function pendingClaimVerdict(
  storedDestinationUid: string | null,
  expectedUid: string,
  readLiveUser: () => Promise<SessionUserLike | null>,
): Promise<PendingClaimVerdict> {
  const decision = pendingClaimDecision(storedDestinationUid, expectedUid);
  if (decision === 'hold') return 'hold-destination';
  if (decision === 'hold-unknown') return 'hold-unknown';
  if (decision === 'redeem') return 'redeem';
  let live: SessionUserLike | null;
  try {
    live = await readLiveUser();
  } catch {
    return 'hold-not-permanent';
  }
  return isPermanentSessionUserFor(live, expectedUid) ? 'redeem-and-bind' : 'hold-not-permanent';
}

/**
 * Why a sign-in was refused as busy. `sign-in`: another native sign-in in this process is still
 * running. `claim`: a merge-claim retry held the claim longer than the sign-in would wait.
 * `recording`: a take is starting, live or saving and cannot safely change accounts.
 */
export type SignInBusyReason = 'sign-in' | 'claim' | 'recording';

/**
 * Thrown instead of going ahead with a sign-in that would overlap capture or claim work. Nothing was
 * counted, minted or switched.
 */
export class SignInBusyError extends Error {
  readonly reason: SignInBusyReason;

  constructor(reason: SignInBusyReason) {
    super(reason === 'recording' ? 'Finish your recording before signing in'
      : reason === 'claim' ? 'A merge is still being finished' : 'An earlier sign-in is still finishing');
    this.name = 'SignInBusyError';
    this.reason = reason;
  }
}

/** What the sign-in screen shows when a sign-in is refused as busy. */
export function signInBusyWarning(reason: SignInBusyReason): AnonymousDataWarning {
  if (reason === 'recording') {
    return {
      title: 'Finish your recording first',
      message: 'Finish your take and wait for it to save before signing in. Your account has not changed.',
    };
  }
  if (reason === 'claim') {
    return {
      title: 'Still finishing up',
      message:
        'Entries from this device are still being moved into your account. Nothing has ' +
        'changed. Please try again in a moment.',
    };
  }
  return {
    title: 'Still finishing up',
    message:
      'An earlier sign-in is still finishing on this device. Nothing has changed. ' +
      'Please try again in a moment.',
  };
}

export type SignInAdmission = 'start' | 'busy' | 'supersede';

/**
 * Whether a native sign-in may start while another is recorded as running.
 *
 * Refused while the other is making progress, because two flows would count, mint and switch on
 * top of each other. Allowed once it has made no progress for `staleAfterMs`: nothing inside a
 * sign-in except the claim steps can be aborted, so a request that never answers would otherwise
 * refuse every later sign-in until the app is killed (GOO-523).
 *
 * Measured from the running flow's LAST step, not from its start. Time in the native sheet (a
 * password, a 2FA prompt) and a step still inside its own deadline are progress, not a stall, so
 * `staleAfterMs` must exceed the longest bounded step.
 */
export function signInAdmission(
  lastProgressMs: number | null,
  nowMs: number,
  staleAfterMs: number,
): SignInAdmission {
  if (lastProgressMs === null) return 'start';
  return nowMs - lastProgressMs >= staleAfterMs ? 'supersede' : 'busy';
}

/**
 * Thrown by a sign-in that a newer one has superseded, at the first step it reaches afterwards.
 * It stops before changing anything more: it must not switch the device to its account, mint a
 * claim, write a display name onto whatever account is live, or alert over the newer sign-in's
 * result. The screen that started it ignores it; the newer flow's screen reports for itself.
 */
export class SignInSupersededError extends Error {
  constructor() {
    super('A newer sign-in replaced this one');
    this.name = 'SignInSupersededError';
  }
}
