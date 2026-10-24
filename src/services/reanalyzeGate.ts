/**
 * Telling an expected reanalysis refusal apart from an actual failure.
 *
 * `reanalyze_entry` enforces a daily allowance (GOO-659) and refuses over it by
 * raising `reanalyze_daily_quota_exceeded`. That refusal reaches the client as a
 * thrown Error like any transport fault, and both retry surfaces used to treat
 * every throw the same way: capture it in Sentry and tell the user the
 * connection failed. A user who simply used their five re-runs would generate
 * error telemetry and be advised to retry as though the network were broken.
 *
 * A product limit working correctly is not an error. This module answers "is
 * this a refusal or a fault?" once, and says what to show and whether to report
 * it, so the two views cannot drift apart. Both of them are `.tsx`, which
 * `collectCoverageFrom` excludes — a rule written inline there is untested by
 * construction.
 *
 * Pure: no I/O, no clock, no mutation.
 */

import { asServerGrantRefusal } from './collectionGrant';
import { CONSENT_WITHDRAWN_MESSAGE, isProcessingWithdrawnRefusal } from './consentGate';
import { isEntryDeletingRefusal } from './entryDeletingRefusal';
import { DELETE_ENTRY_COPY_REVIEWED, entryDeletingRetryMessage } from '../components/journal/deleteEntryCopy';

/**
 * The server's marker for the daily allowance.
 *
 * Matched as a substring, not for equality: `fromPostgrestError` appends
 * `[code=P0001]` and any details/hint the server attached, so the thrown message
 * carries this token rather than equalling it.
 */
export const REANALYZE_QUOTA_MARKER = 'reanalyze_daily_quota_exceeded';

/** What the user is told when they have spent the day's allowance. */
export const REANALYZE_QUOTA_MESSAGE =
  "You've re-run the analysis five times today. You can run more tomorrow.";

/** How a surface should present one failed retry. */
export interface RetryOutcome {
  /** Copy to show under the button that failed. */
  message: string;
  /**
   * Whether this deserves Sentry.
   *
   * False for an expected refusal. Reporting those buries real pipeline faults
   * under noise from a limit doing its job.
   */
  report: boolean;
}

/** True when the thrown value is the daily-allowance refusal rather than a fault. */
export function isReanalyzeQuotaRefusal(value: unknown): boolean {
  return value instanceof Error && value.message.includes(REANALYZE_QUOTA_MARKER);
}

/**
 * Resolve a thrown retry error into what to show and whether to report it.
 *
 * `fallback` is the surface's own generic copy, because the two differ: the
 * entry screen owns a banner and the activity card writes under its button.
 */
export function retryOutcome(value: unknown, fallback: string): RetryOutcome {
  if (isReanalyzeQuotaRefusal(value)) {
    return { message: REANALYZE_QUOTA_MESSAGE, report: false };
  }
  // reanalyze_entry is one of the four RPCs that refuse a withdrawn account (GOO-684), so this
  // surface can receive that refusal too. Same reasoning as the quota above: a consent gate
  // doing its job is not a fault, so it gets words rather than the bare code, and no Sentry
  // event — reporting it would bury real pipeline faults under a setting working correctly.
  if (isProcessingWithdrawnRefusal(value)) {
    return { message: CONSENT_WITHDRAWN_MESSAGE, report: false };
  }
  // reanalyze_entry refuses an entry that carries a delete stamp (GOO-1040): the server doing its
  // job, so no Sentry. Its line (GRK-17) says deleting it again finishes it; unreviewed, the
  // surface's own line stands.
  if (isEntryDeletingRefusal(value)) {
    return { message: entryDeletingRetryMessage(DELETE_ENTRY_COPY_REVIEWED) ?? fallback, report: false };
  }
  // reanalyze_entry refuses an account whose grant the server has not recorded while the
  // collection_grant_gate switch is on (GOO-1020). The gate working, so no Sentry: the collection
  // gate's own `unknown` words, and the button stays to try again.
  const grantRefusal = asServerGrantRefusal(value);
  if (grantRefusal) return { message: grantRefusal.message, report: false };
  return { message: fallback, report: true };
}
