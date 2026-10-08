/**
 * What the Privacy & data analytics toggle shows (GOO-969), pure.
 *
 * The toggle follows the person's latest answer: an answer not yet in the ledger counts at once
 * (a grant that has not reached the server is shown on, and says so; a revoke is off the moment
 * it is made). Otherwise it follows the gate: on only when analytics is `granted`.
 *
 * Turning it off never waits on the network: it is offered even while Privacy & data has not read
 * the account's withdrawals (still loading, or offline). Turning it on waits for that read, since a
 * withdrawal in force holds analytics off.
 */
import type { AnalyticsConsentState } from '../../services/analyticsConsentState';
import type { AnalyticsIntent } from '../../services/analyticsIntentState';

export const ANALYTICS_ROW_TITLE = 'Usage analytics';

export interface AnalyticsRowInputs {
  readonly state: AnalyticsConsentState;
  readonly pending: AnalyticsIntent | null;
  /**
   * A processing withdrawal is in force: analytics is off and cannot be turned on. `null`: not
   * known, because the account's withdrawals are loading or could not be read.
   */
  readonly paused: boolean | null;
  /** The last change could not be saved on this device. */
  readonly failed: boolean;
}

export function analyticsToggleOn({ state, pending, paused }: AnalyticsRowInputs): boolean {
  if (paused === true) return false;
  if (pending) return pending.kind === 'grant';
  return state === 'granted';
}

/** The switch is held while a change is saved, under a withdrawal, and, off, until it is known. */
export function analyticsSwitchDisabled(inputs: AnalyticsRowInputs, busy: boolean): boolean {
  if (busy || inputs.paused === true) return true;
  return inputs.paused === null && !analyticsToggleOn(inputs);
}

export function analyticsRowCaption(inputs: AnalyticsRowInputs): string {
  if (inputs.failed) return 'Couldn’t save that change on this phone. Try again.';
  if (inputs.paused) return 'Off while a withdrawal is in force. Restoring it does not turn analytics back on.';
  if (!analyticsToggleOn(inputs)) {
    return inputs.paused === null
      ? 'Off. Nothing is sent to PostHog. You can turn it on once your account controls load.'
      : 'Off. Nothing is sent to PostHog.';
  }
  if (inputs.pending) return 'On. Sending starts once GoodParts reaches our server.';
  return 'On. GoodParts sends a fixed list of usage events to PostHog.';
}
