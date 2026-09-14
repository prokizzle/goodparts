import { Alert } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { confirmDestructive } from '../primitives/confirmDestructive';
import type { DiscardOutcome } from '../../services/transcriptionQueue';

export const DISCARD_FAILED_TITLE = 'Couldn’t discard this recording';
export const DISCARD_FAILED_MESSAGE = 'The recording is still here. Please try again.';
/** The WAV is gone but the take's queue record is not, so "still here" would be false. */
export const DISCARD_UNFINISHED_MESSAGE =
  'The audio was deleted, but this take couldn’t be cleared. Tap Discard again.';

type RetryTranscription = (jobId: string) => Promise<boolean>;
type ResolvePending = (jobId: string) => void;
/** Resolves 'discarded' only when the WAV and its queue record are both gone. */
type DiscardTranscription = (jobId: string) => Promise<DiscardOutcome>;

/**
 * Takes whose confirmed discard has not settled. Their card keeps Retry and Discard until it
 * does, and the discard deletes the WAV before it drops the queue record, so a Retry in that
 * window would find the record and start transcribing a take the user has just discarded.
 * Replaced rather than mutated.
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
  if (!(await retry(jobId))) resolve(jobId);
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
