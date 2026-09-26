/**
 * Admitting a take while a purchase the device already holds has not reached the server (GOO-764).
 *
 * A first-time buyer is unlocked by the RevenueCat SDK the moment the store confirms the purchase.
 * The server learns of it only when RevenueCat's webhook reaches the worker, which writes
 * `profiles.subscription_status`: seconds normally, minutes when a delivery is retried. Until then
 * `submit_entry` and `submit_audio_entry` still see a spent free trial and refuse the take with
 * `trial_exhausted`. Decision 007 says either source unblocks a user, so that refusal is the
 * server lagging, not the user being out of takes. Opening the paywall on it would ask someone who
 * has just paid to pay again, and failing the take would discard its upload.
 *
 * So a take refused that way while the device holds the entitlement stays in the drain: the admit
 * is tried again on a short schedule, with the same arguments, which both RPCs make idempotent
 * (the client key, and the object path). If the server still refuses once the schedule is spent,
 * the take fails with its own copy and Retry tries again from the WAV, which stays on the device.
 * A take with no entitlement gets the paywall and the refusal, exactly as before.
 *
 * "Holds the entitlement" is asked of RevenueCat afresh at the first refusal, not read from the
 * device's cached answer alone; see `entitledAtRefusal`.
 *
 * A take in the wait can be discarded: a Retry puts a failed take back in it. The discard aborts the
 * worker's signal for the take and then waits for the worker to let go before it deletes anything,
 * so the wait ends on that signal rather than sitting out the schedule or RevenueCat's answer, and
 * the take is never admitted again or sold to; see `PurchaseSyncCancelledError`.
 *
 * The decision is `trialRefusalStep`, pure. `admitWhilePurchaseSyncs` only runs it.
 */
import { isTrialExhaustedError } from '../data/trial';
import { PURCHASE_UNCONFIRMED_MESSAGE } from './recordingFlowMessages';

/**
 * The waits between admits, in order: 37 seconds in all, five admits.
 *
 * Short first, because the usual webhook lands within a few seconds of the purchase. Under a
 * minute in total, because the drain holds its one worker for the whole wait and every later take
 * waits behind it. A webhook later than that is a retried delivery, minutes away, and is better
 * met by the Retry on the failed card than by holding the queue. A Discard does not wait on it:
 * the take's discard signal cuts the current wait short.
 *
 * The admit itself is the server read between tries. It costs one round trip, the same as reading
 * the profile, and answers the only question that matters here, so nothing else is fetched.
 */
export const PURCHASE_SYNC_RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000, 10_000, 20_000];

/** What to do with one failed admit. */
export type TrialRefusalStep =
  /** Not a trial refusal. The drain handles it as it always has. */
  | { readonly kind: 'rethrow' }
  /** Refused, and the device holds no entitlement: the user is out of free takes. */
  | { readonly kind: 'paywall' }
  /** Refused while the device holds the entitlement: wait, then admit again. */
  | { readonly kind: 'wait'; readonly delayMs: number }
  /** Refused after every wait: fail the take, retryable, with PURCHASE_UNCONFIRMED_MESSAGE. */
  | { readonly kind: 'unconfirmed' };

/**
 * Decide what one failed admit means.
 *
 * `entitled` is read at the refusal, not when the take started: a purchase can land on the device
 * while an older take is still in the drain, and one that lapses mid-wait gets the paywall.
 * `admitWhilePurchaseSyncs` supplies it from `entitledAtRefusal`. `retriesSpent` counts the waits
 * this take has already had in this attempt.
 */
export function trialRefusalStep(error: unknown, entitled: boolean, retriesSpent: number): TrialRefusalStep {
  if (!isTrialExhaustedError(error)) return { kind: 'rethrow' };
  if (!entitled) return { kind: 'paywall' };
  if (retriesSpent >= PURCHASE_SYNC_RETRY_DELAYS_MS.length) return { kind: 'unconfirmed' };
  return { kind: 'wait', delayMs: PURCHASE_SYNC_RETRY_DELAYS_MS[retriesSpent] };
}

/**
 * The failure an entitled take ends on when the server never had the purchase in time.
 *
 * Its message is the card's copy, since the drain shows a failure's message. It is not a gate
 * rejection, so the drain does not say "out of free entries", and it reads as terminal rather than
 * a network blip, so the take waits for Retry instead of re-running on its own. The drain reports
 * it to Sentry like any other terminal failure: a paying user who cannot save is a webhook problem
 * someone should see.
 *
 * Its `cause` is the refusal the last admit ended on. `shouldDiscardUploadedAudio` deletes a long
 * take's object on the strength of it: the gate raises `trial_exhausted` only where no entry
 * references the object, and Retry uploads the WAV afresh, so a kept object would be orphaned.
 */
export class PurchaseUnconfirmedError extends Error {
  constructor(refusal: unknown) {
    super(PURCHASE_UNCONFIRMED_MESSAGE, { cause: refusal });
    this.name = 'PurchaseUnconfirmedError';
  }
}

/**
 * The take was discarded while it waited, so it is not admitted again.
 *
 * `discardTranscription` marks the take in `queueRuntime.discardsInFlight`, aborts the worker's
 * signal for it, then waits for the worker to let go before deleting the WAV and the record. The
 * abort ends the wait at once instead of after the rest of the schedule or RevenueCat's answer, and
 * this is thrown in place of whatever came next: the RevenueCat read, the paywall, the purchase
 * copy, another wait or the next admit. It is the transcriber's `TranscribeCancelledError` for this
 * step, and the drain takes it the same way: `handleTranscriptionFailure` finds the discard in
 * flight first, and lets the take go without a card, a report or a paywall.
 *
 * Its `cause` is the refusal the last admit ended on, for `shouldDiscardUploadedAudio`. The discard
 * deletes the WAV and the record, never a long take's Storage object, so the drain deletes it here
 * or it is orphaned. The refusal proves no entry references it, as for PurchaseUnconfirmedError.
 */
export class PurchaseSyncCancelledError extends Error {
  constructor(refusal: unknown) {
    super('The take was discarded while its purchase was being confirmed.', { cause: refusal });
    this.name = 'PurchaseSyncCancelledError';
  }
}

export interface PurchaseSyncDeps {
  /** The entitlement as the device last rendered it: RevenueCat's cached customer info. */
  isEntitled: () => boolean;
  /**
   * Ask RevenueCat afresh, its cache dropped, and resolve whether the entitlement is active. The
   * provider's refresh also updates `isEntitled`'s answer. Rejects when RevenueCat cannot be asked.
   */
  refreshEntitlement: () => Promise<boolean>;
  /** Open the paywall, for a refusal with no entitlement behind it. */
  openPaywall: () => void;
  /**
   * Injected by tests; real timers otherwise. Handed the take's discard signal, and expected to
   * resolve early when it aborts.
   */
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/**
 * Resolve after `ms`, or as soon as `signal` aborts. The caller checks the signal before it waits,
 * so an already-aborted signal never gets here.
 */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });
}

/**
 * `work`'s answer, or `onAbort` as soon as `signal` aborts, whichever comes first. The work itself
 * goes on unheard (a RevenueCat read cannot be called back); only the wait for it ends. The caller
 * checks the signal just before, with no await in between, so it is never already aborted here.
 */
function unlessDiscarded<T>(work: Promise<T>, signal: AbortSignal | undefined, onAbort: T): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const abandon = () => resolve(onAbort);
    signal.addEventListener('abort', abandon);
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abandon));
  });
}

/** Stop, at a refusal or after a wait, when the take has been discarded. */
function throwIfDiscarded(signal: AbortSignal | undefined, refusal: unknown): void {
  if (signal?.aborted) throw new PurchaseSyncCancelledError(refusal);
}

/**
 * Whether the device holds the entitlement, at a trial refusal.
 *
 * At the first refusal of an attempt, RevenueCat is asked afresh. The cached answer is refreshed
 * only at launch, sign-in, purchase, restore and on the Settings tab, so a subscription that lapsed
 * or was transferred to another account since can still read as held. Trusting it would put
 * someone with nothing to wait for through the whole schedule and then "still being confirmed",
 * instead of the paywall. The refresh updates the provider's `isPro` too, so the later refusals
 * read the cached answer, which by then carries it, rather than asking again at every wait.
 *
 * Only when the fresh read fails (offline, RevenueCat down) does the cached answer decide. The
 * provider reports that failure; this falls back rather than failing a take over it.
 *
 * Nothing in the app bounds that read, so a discard stops waiting for it. The answer it resolves
 * with then is never used: the caller checks the signal again at once.
 */
async function entitledAtRefusal(
  deps: PurchaseSyncDeps,
  retriesSpent: number,
  signal: AbortSignal | undefined,
): Promise<boolean> {
  if (retriesSpent > 0) return deps.isEntitled();
  try {
    return await unlessDiscarded(deps.refreshEntitlement(), signal, false);
  } catch {
    return deps.isEntitled();
  }
}

/**
 * The step for one failed admit, the entitlement read only for a trial refusal (asking RevenueCat
 * costs a round trip). A trial refusal for a discarded take goes no further, checked before the
 * read and again after it: no RevenueCat read, no paywall, no purchase copy, no wait.
 */
async function stepAtRefusal(
  e: unknown,
  deps: PurchaseSyncDeps,
  retriesSpent: number,
  signal: AbortSignal | undefined,
): Promise<TrialRefusalStep> {
  if (!isTrialExhaustedError(e)) return { kind: 'rethrow' };
  throwIfDiscarded(signal, e);
  const entitled = await entitledAtRefusal(deps, retriesSpent, signal);
  throwIfDiscarded(signal, e);
  return trialRefusalStep(e, entitled, retriesSpent);
}

/**
 * Run `admit`, riding out a trial refusal the device's entitlement says is the server lagging.
 *
 * Resolves with the admit's result. Rejects with the admit's own error for anything that is not
 * that refusal, with the refusal itself (after opening the paywall) when there is no entitlement,
 * and with PurchaseUnconfirmedError when the schedule runs out.
 *
 * `signal` is the take's discard signal: the worker's, for the job it holds (`workerJobSignal`).
 * It is read at each trial refusal, before and after the RevenueCat read, and before each
 * re-admit, and it ends that read's wait and each wait on the schedule early. So a take discarded
 * at any point after its first admit rejects with PurchaseSyncCancelledError at once: it is never
 * admitted again and never opens the paywall. It does not touch an admit already in flight: one
 * that succeeds is the drain's to handle, and one refused for the trial ends the take there.
 */
export async function admitWhilePurchaseSyncs<T>(
  admit: () => Promise<T>,
  deps: PurchaseSyncDeps,
  signal?: AbortSignal,
): Promise<T> {
  const wait = deps.wait ?? sleep;
  for (let retriesSpent = 0; ; retriesSpent += 1) {
    try {
      return await admit();
    } catch (e) {
      const step = await stepAtRefusal(e, deps, retriesSpent, signal);
      if (step.kind === 'rethrow') throw e;
      if (step.kind === 'paywall') {
        deps.openPaywall();
        throw e;
      }
      if (step.kind === 'unconfirmed') throw new PurchaseUnconfirmedError(e);
      await wait(step.delayMs, signal);
      // The last await before the next admit, which the loop makes synchronously from here.
      throwIfDiscarded(signal, e);
    }
  }
}
