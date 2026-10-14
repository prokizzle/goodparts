/**
 * What the analytics consent UI calls (GOO-969): the onboarding consent card (GOO-918), the
 * Privacy & data toggle and the one ask after a claim.
 *
 * A grant is stored as the account's unsent answer, then `syncConsentLedger` sends it, and its
 * receipt opens the gate (analyticsLedgerOutbox.ts). The caller waits for that, so the grant is in
 * the ledger before onboarding completes, but never longer than ANALYTICS_LEDGER_WAIT_MS: a slow
 * or failed send stays queued and goes on the next sync, and nothing the person does is blocked.
 *
 * A revoke stops capture at once (setAnalyticsRevokePending), before anything is stored or sent.
 *
 * An unsent grant of an earlier analytics text is no answer here (analyticsIntentOfText): the
 * outbox never sends it (GOO-1102).
 */
import * as Sentry from '@sentry/react-native';
import { ANALYTICS_CONSENT_VERSION } from './analyticsDisclosure';
import {
  analyticsClaimAskDue,
  analyticsGrantMayExist,
  analyticsRegrantAskDue,
  analyticsRevokeSeenAt,
  analyticsRevokesSeen,
  setAnalyticsRevokePending,
} from './analyticsConsent';
import {
  UNBOUND,
  analyticsIntentOfText,
  claimAskedFor,
  newAnalyticsGrant,
  newAnalyticsRevoke,
  withAnalyticsIntent,
  withClaimAsked,
  withoutAnalyticsIntent,
  type AnalyticsConsentChannel,
  type AnalyticsIntent,
} from './analyticsIntentState';
import { loadAnalyticsIntents, readAnalyticsIntents, updateAnalyticsIntents } from './analyticsIntentStore';
import { syncConsentLedger } from './consentLedger';

/** The longest a consent screen waits on the ledger before moving on; the send carries on. */
export const ANALYTICS_LEDGER_WAIT_MS = 8000;

function report(step: 'grant' | 'revoke' | 'decline' | 'claimAsked', error: unknown): void {
  Sentry.captureException(error, { tags: { flow: 'analyticsConsent', step } });
}

/** Resolves when `work` does, or after `ms`, whichever is first. `work` never rejects. */
function withinDeadline(work: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/**
 * The person allowed analytics, for `uid` (or, with no account yet, for the first one synced).
 * Resolves whether the answer was stored; never rejects.
 *
 * The grant is stamped after every revoke the person had seen, even when the device clock is
 * behind the server's: grant_consent compares the two, and a re-enable must not look older than
 * the off it follows. That includes this device's last recorded revoke that stamped no row, known
 * only from revoke_analytics_consent's answer. It also carries which revokes those were, so one
 * made elsewhere that this device had not seen wins over it however late its clock runs
 * (analyticsLedgerOutbox.ts). This device's own revoke still on its way is sent first, and the
 * grant is ordered after it by what the server says that revoke did (newAnalyticsGrant).
 */
export async function grantAnalyticsConsent(
  uid: string | null,
  channel: AnalyticsConsentChannel,
  now: number = Date.now(),
): Promise<boolean> {
  const key = uid ?? UNBOUND;
  const input = {
    now,
    version: ANALYTICS_CONSENT_VERSION,
    channel,
    seen: analyticsRevokesSeen(uid),
    seenAt: analyticsRevokeSeenAt(uid),
  };
  try {
    await updateAnalyticsIntents((state) => withAnalyticsIntent(state, key, newAnalyticsGrant(state, key, input)));
  } catch (error) {
    report('grant', error);
    return false;
  }
  if (uid) setAnalyticsRevokePending(uid, false);
  await withinDeadline(syncConsentLedger(uid), ANALYTICS_LEDGER_WAIT_MS);
  return true;
}

/**
 * The person turned analytics off for `uid`. Capture stops before this resolves, whatever
 * happens next. Resolves whether the answer was stored for the ledger; never rejects.
 */
export async function revokeAnalyticsConsent(uid: string, now: number = Date.now()): Promise<boolean> {
  if (!(await storeAnalyticsRevoke(uid, now))) return false;
  await withinDeadline(syncConsentLedger(uid), ANALYTICS_LEDGER_WAIT_MS);
  return true;
}

/** Stops capture for `uid`, then stores its revoke. Resolves whether it was stored; never rejects. */
async function storeAnalyticsRevoke(uid: string, now: number): Promise<boolean> {
  setAnalyticsRevokePending(uid, true);
  try {
    await updateAnalyticsIntents((state) => withAnalyticsIntent(state, uid, newAnalyticsRevoke(state, uid, now)));
  } catch (error) {
    report('revoke', error);
    return false;
  }
  return true;
}

/**
 * Not now on the onboarding analytics card (GOO-1102). Nothing is recorded when nothing can be in
 * force. Otherwise the answer is made explicit: a grant in force, of an earlier text, carried in by
 * a claim, still on its way, or one the ledger has not yet said is absent, is revoked, as Not now on
 * the ask after a new text does. So an answer the card could not see yet never outlives Not now,
 * and no ask follows onboarding to put the question again.
 *
 * Resolves once the decline is stored (capture stops before that) or nothing needed it, with true;
 * the revoke itself goes on through the outbox, unwaited. Resolves false when storage could not
 * keep it: a grant still stored could later be bound or sent, turning analytics on after a
 * refusal, so the card stays to be answered again. Never rejects.
 */
export async function declineAnalyticsConsent(uid: string | null): Promise<boolean> {
  if (uid === null) {
    // No account yet: the only grant there can be is this device's unbound one, never sent.
    try {
      await updateAnalyticsIntents((state) => {
        const unbound = analyticsIntentOfText(state, UNBOUND, ANALYTICS_CONSENT_VERSION);
        return unbound ? withoutAnalyticsIntent(state, UNBOUND, unbound.at) : state;
      });
      return true;
    } catch (error) {
      report('decline', error);
      return false;
    }
  }
  // undefined: storage could not be read, and may hold a grant on its way. Revoke it to be sure.
  const pending = await readAnalyticsIntents().then(
    (state) => analyticsIntentOfText(state, uid, ANALYTICS_CONSENT_VERSION),
    () => undefined,
  );
  if (pending !== undefined && pending?.kind !== 'grant' && !analyticsGrantMayExist(uid)) return true;
  if (!(await storeAnalyticsRevoke(uid, Date.now()))) return false;
  void syncConsentLedger(uid);
  return true;
}

/** `uid`'s answer not yet in the ledger, if any. */
export async function pendingAnalyticsIntent(uid: string): Promise<AnalyticsIntent | null> {
  return analyticsIntentOfText(await loadAnalyticsIntents(), uid, ANALYTICS_CONSENT_VERSION);
}

/**
 * The account to ask after a claim carried a grant in, unless it was asked already or has an
 * answer of its own on the way to the ledger.
 */
export async function analyticsClaimAskFor(): Promise<string | null> {
  const uid = analyticsClaimAskDue();
  if (!uid) return null;
  const state = await loadAnalyticsIntents();
  return claimAskedFor(state, uid) || analyticsIntentOfText(state, uid, ANALYTICS_CONSENT_VERSION) ? null : uid;
}

/**
 * The account to ask again for a new analytics text (GOO-1102), unless it has an answer of its own
 * on the way to the ledger. Either answer settles it everywhere: Allow records a grant of the new
 * text, and Not now revokes the earlier grant, so no other device or reinstall asks again.
 */
export async function analyticsRegrantAskFor(): Promise<string | null> {
  const uid = analyticsRegrantAskDue();
  if (!uid) return null;
  return (await pendingAnalyticsIntent(uid)) ? null : uid;
}

/** The ask after a claim was shown to `uid`, whatever the answer: it is not shown again. */
export async function markAnalyticsClaimAsked(uid: string): Promise<void> {
  try {
    await updateAnalyticsIntents((state) => withClaimAsked(state, uid));
  } catch (error) {
    report('claimAsked', error);
  }
}
