import { Alert } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { confirmDestructive } from '../primitives/confirmDestructive';
import {
  DISCARD_UNFINISHED_MESSAGE,
  type DiscardOutcome,
  type RetryOutcome,
} from '../../services/transcriptionDiscard';

export const DISCARD_FAILED_TITLE = 'Couldn’t discard this recording';
export const DISCARD_FAILED_MESSAGE = 'The recording is still here. Please try again.';
// Shared with the card a failed discard restores (discardRestoredCardMessage), so the Alert and
// the card say the same thing about a take whose audio is already gone.
export { DISCARD_UNFINISHED_MESSAGE };

type RetryTranscription = (jobId: string) => Promise<RetryOutcome>;
type ResolvePending = (jobId: string) => void;
/** Resolves 'discarded' only when the WAV and its queue record are both gone. */
type DiscardTranscription = (jobId: string) => Promise<DiscardOutcome>;

/**
 * Takes whose confirmed discard has not settled. Their card keeps Retry and Discard until it
 * does, and the discard deletes the WAV before it drops the queue record, so a Retry in that
 * window would find the record and start transcribing a take the user has just discarded.
 * Replaced rather than mutated.
 *
 * This is only the UI half. A Retry already past this check when the discard is confirmed is
 * stopped by recording.ts, which holds the same gate across the Retry's await and the worker.
 */
let discarding: ReadonlySet<string> = new Set();

function setDiscarding(jobId: string, active: boolean): void {
  const next = new Set(discarding);
  if (active) next.add(jobId);
  else next.delete(jobId);
  discarding = next;
}

function reportDiscardFailure(error: unknown, message: string = DISCARD_FAILED_MESSAGE): void {
  Sentry.captureException(error, { tags: { flow: 'discardPendingTake' } });
  Alert.alert(DISCARD_FAILED_TITLE, message);
}

export async function retryPendingTake(
  jobId: string,
  retry: RetryTranscription,
  resolve: ResolvePending,
): Promise<void> {
  // The running discard settles the card either way: removed once it lands, kept with an Alert
  // when it does not.
  if (discarding.has(jobId)) return;
  // Only a take with no record left is cleared here. 'discarding' is the same case as the check
  // above, reached after this Retry had already started, so the discard settles the card.
  if ((await retry(jobId)) === 'missing') resolve(jobId);
}

// Discard deletes the WAV and its durable queue record, so it asks first: one
// stray tap on the peek or the activity queue must not lose a recording.
export function discardPendingTake(
  jobId: string,
  resolve: ResolvePending,
  discard: DiscardTranscription,
): void {
  confirmDestructive({
    title: 'Discard this recording?',
    message: 'The audio will be deleted and can’t be recovered.',
    confirmLabel: 'Discard',
    // The card is the only Retry/Discard surface for this take, so it is removed only once
    // the WAV and queue record are actually gone. A failed discard leaves the durable take
    // in place: keep the card and say so, rather than orphaning a recording with no controls.
    // The discard reports an incomplete cleanup by value rather than rejecting, so every
    // outcome but 'discarded' keeps the card.
    onConfirm: () => {
      // The peek and the activity list can both confirm; one discard per take at a time.
      if (discarding.has(jobId)) return;
      setDiscarding(jobId, true);
      discard(jobId)
        .then(
          (outcome) => {
            if (outcome === 'discarded') {
              resolve(jobId);
              return;
            }
            reportDiscardFailure(
              new Error(`discard ended ${outcome}`),
              outcome === 'record-kept' ? DISCARD_UNFINISHED_MESSAGE : DISCARD_FAILED_MESSAGE,
            );
          },
          (error: unknown) => reportDiscardFailure(error),
        )
        .finally(() => setDiscarding(jobId, false));
    },
  });
}
