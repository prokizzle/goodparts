/**
 * The self-finding practice's save footer (GOO-706). The states are a part Visit's (visitPhase.ts)
 * and so is the refusal mapping (visitErrors.ts); only the words are the practice's own.
 *
 * Pure.
 */

import { visitFooter, type VisitFooter, type VisitFooterCopy, type VisitPhase } from '../visit/visitPhase';
import { SELF_FINDING_COPY } from './selfFindingCopy';

export const SELF_FINDING_FOOTER_COPY: VisitFooterCopy = {
  save: SELF_FINDING_COPY.save,
  saving: SELF_FINDING_COPY.saving,
  tryAgain: SELF_FINDING_COPY.tryAgain,
  failed: {
    withdrawn: SELF_FINDING_COPY.failedWithdrawn,
    account_changed: SELF_FINDING_COPY.failedAccount,
    // A practice names no part, so part_not_found would be a payload the app should never send.
    part_gone: SELF_FINDING_COPY.failedRejected,
    clock: SELF_FINDING_COPY.failedClock,
    rejected: SELF_FINDING_COPY.failedRejected,
    retry: SELF_FINDING_COPY.failedRetry,
  },
};

/** The prompt is always ready: it is chosen on the device, with no read to wait on. */
export function selfFindingFooter(phase: VisitPhase, sent: boolean): VisitFooter {
  return visitFooter(phase, true, sent, SELF_FINDING_FOOTER_COPY);
}
