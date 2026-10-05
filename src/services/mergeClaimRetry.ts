/**
 * Finishing a deferred merge outside of bootstrap (GOO-523).
 *
 * A merge defers when sign-in switched to the existing account but `claim_anonymous_data` failed,
 * usually on the same bad network that interrupted it. The claim then waits in SecureStore, and
 * the server lets it live for `merge_claim_ttl()`: one hour then, 24 hours since GOO-545. Its only retry used to be
 * `initialize()`, which the root layout mounts once, so an app that was backgrounded rather than
 * killed retried nothing inside that hour. The claim expired and the anonymous account's journal
 * became unreachable by any future session.
 *
 * This runs the same redemption on every return to the foreground and when the network comes
 * back. What makes it safe to run that often lives elsewhere, on purpose:
 *
 *   - Serialising it against the sign-in and the bootstrap is `auth.ts`'s claim gate. A
 *     single-flight here would only serialise this module's own calls, which is how the first
 *     attempt at this (#360) went wrong.
 *   - Refusing to redeem into the wrong account is the destination rule in
 *     `pendingClaimRedemption.pendingClaimVerdict`, backed by the server's expected-caller check.
 *
 * What this module decides is the reload, and the follow-up.
 *
 * The reload. Bootstrap reloads whatever happens; a retry must reload itself when rows moved, or
 * the reclaimed journal stays invisible until something unrelated refreshes the store.
 *
 *   - The target account is read when the retry runs, not when the listener was registered.
 *   - The reload is gated on the store still being on that account by UID, not by epoch. The
 *     server moved the rows into that uid, so a store on that uid should show them, even if it
 *     left and came back in between (B -> C -> B), when an epoch comparison would skip it.
 *   - `loadAll` records a failure rather than rejecting, so the reload reports whether it landed.
 *     One that did not is owed to that account: the claim is already spent, so a later redeem finds
 *     nothing, and without this the follow-ups would stop while the reclaimed rows stay hidden. An
 *     owed reload is dropped once the store is on another account, whose own bootstrap loads it.
 *     The load sequencer stops an older load from overwriting a newer one.
 *
 * The follow-up. The triggers alone are not enough. A user who stays in the app produces no
 * 'active' event, a connected but failing network produces no reconnect, and a trigger that
 * lands while an earlier attempt still holds the gate is skipped as busy. Each of those would
 * leave the claim to expire in the foreground while the deferred-merge alert says "we will keep
 * trying". So an attempt that was skipped as busy, failed without spending the claim, or left a
 * reload owed schedules another, backing off, for as long as the app stays in the foreground and
 * up to a cap of about an hour. A new trigger restarts the backoff.
 *
 * The bootstrap's own redeem starts a chain too, through `scheduleAfter`. It runs outside this
 * module, at cold launch and straight after a deferred sign-in, and that second case is the
 * commonest deferral of all: without it the claim would wait for an 'active' event or a reconnect
 * that a user who stays in the app never produces.
 *
 * The notice. A claim that comes back spent is shown to the user once, through `onClaimNotice`, when
 * nothing this module is still going to do could contradict it (GOO-524). `not_anonymous` moved
 * nothing and owes no reload, so it is shown at once. `claim_not_found` may be a claim that expired or
 * one an earlier attempt already consumed, and its owed reload may yet put the moved rows on screen,
 * so it waits for that reload to land for the same account: in the same attempt, a follow-up, a later
 * trigger, or the bootstrap's hand-over after its load. A `claim_not_found` auth.ts can prove consumed
 * (a token this process minted too recently to have expired) is not shown at all: its rows moved. The
 * cap and a follow-up due in the background leave it owed with the reload; a step that finds the store
 * on another account drops it, even where the reload debt itself waits for the next attempt. The rule is
 * `decideClaimNotice`; what this module adds is which steps reach it, and once per outcome object,
 * because the bootstrap hands the same outcome over before and after its load.
 */

import type { SessionScope } from '../store/sessionScope';
import {
  decideClaimNotice,
  provesMergeCommitted,
  reloadOwedAfter,
  type ObservableClaimFailure,
  type PendingClaimOutcome,
} from './mergeClaimOutcome';

export interface MergeClaimRetryDeps {
  /** Captures the store's current session. */
  captureScope: () => Pick<SessionScope, 'uid' | 'isCurrent'>;
  /** The store's uid now. */
  currentUid: () => string | null;
  redeem: (isStillCurrent: () => boolean, expectedUid: string) => Promise<PendingClaimOutcome>;
  /**
   * Reloads the journal and resolves whether it landed. `loadAll` records a failure as
   * `store.error` rather than rejecting, so this cannot be read from the promise settling.
   */
  reload: () => Promise<boolean>;
  /**
   * Whether the app is in the foreground now. A follow-up that comes due in the background does
   * nothing and ends the chain; the next return to the foreground is a trigger of its own.
   */
  isForeground: () => boolean;
  /**
   * Called once per spent claim when its notice is due (see "The notice" above), and only while the
   * store is on the account the claim was redeemed for.
   */
  onClaimNotice?: (reason: ObservableClaimFailure) => void;
  /** Schedules `run` after `ms` and returns a cancel. Injectable; defaults to setTimeout. */
  schedule?: (run: () => void, ms: number) => () => void;
}

export type MergeRetryResult =
  | 'no-session'
  | 'failed'
  | 'nothing-owed'
  | 'destination-not-current'
  | 'reloaded'
  | 'reload-failed';

export interface MergeClaimRetry {
  /** Runs a retry now, for a trigger such as a return to the foreground. Never rejects. */
  run: () => Promise<MergeRetryResult>;
  /**
   * Starts a follow-up chain from a redeem made outside this module (the bootstrap's), without
   * attempting now. `uid` is the account it redeemed for, and `loadLanded` whether the load that
   * followed put the journal on screen: rows that moved but did not load are owed a reload, as
   * after this module's own attempts. Counts as a trigger: the backoff restarts.
   */
  scheduleAfter: (
    outcome: PendingClaimOutcome,
    uid: string,
    loadLanded: boolean,
    onAnonymousClaimed?: (uid: string) => void | Promise<void>,
  ) => void;
  /** Cancels a scheduled follow-up, if there is one. */
  cancel: () => void;
}

/** The wait before each follow-up in turn; the last repeats. */
export const MERGE_RETRY_FOLLOW_UP_DELAYS_MS = [15_000, 30_000, 60_000, 120_000, 300_000] as const;

/**
 * Follow-ups per trigger. With the delays above this spans about 64 minutes. It was sized to
 * outlast the claim's old one-hour server TTL. Since that TTL became 24 hours (GOO-545) the cap
 * no longer has to reach the claim's end: a day holds any number of foreground returns,
 * reconnects and cold launches, each of which restarts the chain, and stretching the timed
 * follow-ups across the whole day would only add requests (GOO-750).
 */
export const MERGE_RETRY_MAX_FOLLOW_UPS = 16;

/**
 * Whether a redeem outcome leaves work that nothing else will pick up in the foreground: it was
 * skipped because another attempt held the gate, it failed without spending the claim, or the
 * claim's destination could not be read or bound durably. That last one is a storage failure, not
 * an answer, so it is retried; a destination known to belong to another account is not. A session
 * change is not included either; the sign-in or sign-out that caused it bootstraps the new session
 * itself.
 */
export function needsFollowUp(outcome: PendingClaimOutcome): boolean {
  if (outcome.outcomes) return outcome.outcomes.some(needsFollowUp);
  if (outcome.kind === 'busy') return true;
  if (outcome.kind === 'held') return outcome.reason === 'destination-unknown';
  return outcome.kind === 'kept' && (outcome.reason === 'error' || outcome.reason === 'aborted');
}

export function followUpDelayMs(followUpsSoFar: number): number {
  const delays = MERGE_RETRY_FOLLOW_UP_DELAYS_MS;
  return delays[Math.min(followUpsSoFar, delays.length - 1)];
}

const scheduleWithTimer = (run: () => void, ms: number): (() => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

interface Attempt {
  result: MergeRetryResult;
  followUp: boolean;
}

/**
 * One trigger's run of follow-ups. Each trigger gets its own, so two triggers whose attempts
 * overlap (a resume and a reconnect a moment apart) cannot share, and double-advance, one counter.
 */
interface Chain {
  followUps: number;
  uid?: string;
  onAnonymousClaimed?: (uid: string) => void | Promise<void>;
}

export function createMergeClaimRetry(deps: MergeClaimRetryDeps): MergeClaimRetry {
  const schedule = deps.schedule ?? scheduleWithTimer;
  let cancelFollowUp: (() => void) | null = null;
  /** The account a reload is owed to: rows moved into it, and the reload after did not land. */
  let reloadOwedFor: string | null = null;
  /**
   * `claim_not_found` notices waiting for the reload owed to each account.
   *
   * Several distinct claims can settle while one reload is failing, so the count is significant:
   * a later successful reload must publish one notice for each claim. A keyed count makes that
   * multiplicity explicit without repeatedly allocating and filtering identical `{ uid }` values.
   */
  const owedNoticeCounts = new Map<string, number>();
  let pendingPurchaseSync: { uid: string; callback: (uid: string) => void | Promise<void> } | null = null;
  /** Outcomes the notice has already been given. */
  const noticed = new WeakSet<PendingClaimOutcome>();

  const clearFollowUp = () => {
    if (!cancelFollowUp) return;
    cancelFollowUp();
    cancelFollowUp = null;
  };

  /** Feeds one step to the notice rule. Call after `reloadOwedFor` reflects the step. */
  const settleNotice = (uid: string, outcome: PendingClaimOutcome, loadLanded: boolean | null) => {
    const fresh = !noticed.has(outcome);
    noticed.add(outcome);
    const current = deps.currentUid() === uid;
    const owedCount = owedNoticeCounts.get(uid) ?? 0;
    const freshClaimNotFound =
      fresh && outcome.kind === 'spent' && outcome.reason === 'claim_not_found' && !outcome.repeat && !outcome.consumed;
    const decision = decideClaimNotice(owedCount > 0 ? { uid } : null, {
      uid,
      outcome,
      fresh,
      loadLanded: current ? loadLanded : null,
    });
    if (!current) {
      owedNoticeCounts.clear();
      return;
    }

    // Keep one queued notice per fresh claim, not one per reload. A failed reload can fan out
    // several claim_not_found outcomes, and the later successful reload must publish all of them.
    const noticesToPublish =
      decision.publish === 'claim_not_found' && loadLanded === true
        ? owedCount + (freshClaimNotFound ? 1 : 0)
        : decision.publish === null
          ? 0
          : 1;
    if (noticesToPublish > 0) {
      for (let i = 0; i < noticesToPublish; i++) deps.onClaimNotice?.(decision.publish!);
    }
    if (loadLanded === true) {
      owedNoticeCounts.delete(uid);
    } else if (freshClaimNotFound) {
      owedNoticeCounts.set(uid, owedCount + 1);
    }
  };

  const settleNotices = (uid: string, outcome: PendingClaimOutcome, loadLanded: boolean | null) => {
    for (const claimOutcome of outcome.outcomes ?? [outcome]) {
      settleNotice(uid, claimOutcome, loadLanded);
    }
  };

  const attempt = async (
    onAnonymousClaimed?: (uid: string) => void | Promise<void>,
    callbackUid?: string,
  ): Promise<Attempt> => {
    const scope = deps.captureScope();
    const uid = scope.uid;
    if (pendingPurchaseSync && pendingPurchaseSync.uid !== uid) pendingPurchaseSync = null;
    if (uid === null) return { result: 'no-session', followUp: false };
    const purchaseSync = callbackUid === uid ? onAnonymousClaimed : undefined;
    if (reloadOwedFor !== uid) {
      reloadOwedFor = null;
      owedNoticeCounts.clear();
    }
    const owed = reloadOwedFor !== null;

    let outcome: PendingClaimOutcome;
    try {
      outcome = await deps.redeem(scope.isCurrent, uid);
    } catch {
      // Not expected: the redeem reports failure by value. A backstop, because a rejection here
      // would be unhandled. An owed reload is still owed.
      return { result: 'failed', followUp: owed };
    }
    if (deps.currentUid() !== uid) {
      if (pendingPurchaseSync?.uid === uid) pendingPurchaseSync = null;
      reloadOwedFor = null;
      owedNoticeCounts.clear();
      return { result: 'destination-not-current', followUp: false };
    }
    if (provesMergeCommitted(outcome)) {
      try {
        await purchaseSync?.(uid);
      } catch {
        // Purchase reconciliation is best-effort after the journal merge has committed.
      } finally {
        if (pendingPurchaseSync?.uid === uid && pendingPurchaseSync.callback === purchaseSync) {
          pendingPurchaseSync = null;
        }
      }
    }
    if (!owed && !reloadOwedAfter(outcome)) {
      settleNotices(uid, outcome, null);
      return { result: 'nothing-owed', followUp: needsFollowUp(outcome) };
    }

    let landed: boolean;
    try {
      landed = await deps.reload();
    } catch {
      // loadAll records its own failures and resolves; this only keeps an unexpected rejection
      // from escaping the listener.
      landed = false;
    }
    reloadOwedFor = landed ? null : uid;
    settleNotices(uid, outcome, landed);
    return {
      result: landed ? 'reloaded' : 'reload-failed',
      followUp: !landed || needsFollowUp(outcome),
    };
  };

  const scheduleNext = (chain: Chain) => {
    if (chain.followUps >= MERGE_RETRY_MAX_FOLLOW_UPS) return;
    const delay = followUpDelayMs(chain.followUps);
    chain.followUps += 1;
    cancelFollowUp = schedule(() => {
      cancelFollowUp = null;
      if (!deps.isForeground()) return;
      void execute(chain);
    }, delay);
  };

  const execute = async (chain: Chain): Promise<MergeRetryResult> => {
    clearFollowUp();
    const { result, followUp } = await attempt(chain.onAnonymousClaimed, chain.uid);
    // Cleared again: an overlapping attempt may have scheduled a follow-up while this one ran, and
    // this attempt's answer is the newer one.
    clearFollowUp();
    if (!followUp && chain.uid && pendingPurchaseSync?.uid === chain.uid
      && pendingPurchaseSync.callback === chain.onAnonymousClaimed) pendingPurchaseSync = null;
    if (followUp) scheduleNext(chain);
    return result;
  };

  return {
    run: () => {
      const uid = deps.captureScope().uid ?? undefined;
      const pending = pendingPurchaseSync?.uid === uid ? pendingPurchaseSync : null;
      return execute({ followUps: 0, uid, onAnonymousClaimed: pending?.callback });
    },
    scheduleAfter: (outcome, uid, loadLanded, onAnonymousClaimed) => {
      // The newest answer replaces any chain in progress, as in execute.
      clearFollowUp();
      const followUpNeeded = (reloadOwedAfter(outcome) && !loadLanded) || needsFollowUp(outcome);
      if (pendingPurchaseSync && pendingPurchaseSync.uid !== uid) pendingPurchaseSync = null;
      if (followUpNeeded && onAnonymousClaimed) pendingPurchaseSync = { uid, callback: onAnonymousClaimed };
      else if (!followUpNeeded && pendingPurchaseSync?.uid === uid) {
        if (provesMergeCommitted(outcome)) {
          const callback = onAnonymousClaimed ?? pendingPurchaseSync.callback;
          const scope = deps.captureScope();
          void Promise.resolve().then(() => {
            if (scope.uid === uid && scope.isCurrent() && deps.currentUid() === uid) return callback(uid);
            return undefined;
          }).catch(() => {});
        }
        pendingPurchaseSync = null;
      }
      if (reloadOwedAfter(outcome) && !loadLanded) reloadOwedFor = uid;
      else if (loadLanded && reloadOwedFor === uid) reloadOwedFor = null;
      settleNotices(uid, outcome, loadLanded);
      if (reloadOwedFor === uid || needsFollowUp(outcome)) {
        const pending = pendingPurchaseSync?.uid === uid ? pendingPurchaseSync : null;
        scheduleNext({ followUps: 0, uid, onAnonymousClaimed: pending?.callback });
      }
    },
    cancel: () => {
      clearFollowUp();
      pendingPurchaseSync = null;
    },
  };
}
