import { Alert, type AlertButton } from 'react-native';

import * as Sentry from '@sentry/react-native';

import type { DiscardOutcome } from '../../../services/transcriptionQueue';
import {
  DISCARD_FAILED_MESSAGE,
  DISCARD_FAILED_TITLE,
  DISCARD_UNFINISHED_MESSAGE,
  discardPendingTake,
  retryPendingTake,
} from '../pendingTakeActions';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const flushPromises = () => new Promise((r) => setImmediate(r));

/** A discard that stays in flight until the test settles it. */
function heldDiscard() {
  let finish: (outcome: DiscardOutcome) => void = () => {};
  const discard = jest.fn(() => new Promise<DiscardOutcome>((r) => { finish = r; }));
  return { discard, finish: (outcome: DiscardOutcome) => finish(outcome) };
}

describe('pending take actions', () => {
  it.each([true, false])('resolves only when retry cannot requeue: %s', async (requeued) => {
    const retry = jest.fn().mockResolvedValue(requeued);
    const resolve = jest.fn();

    await retryPendingTake('take-1', retry, resolve);

    expect(retry).toHaveBeenCalledWith('take-1');
    expect(resolve).toHaveBeenCalledTimes(requeued ? 0 : 1);
  });

  describe('discardPendingTake', () => {
    let alertSpy: jest.SpyInstance;

    beforeEach(() => {
      alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    });

    afterEach(() => alertSpy.mockRestore());

    function buttons(call = 0): AlertButton[] {
      return alertSpy.mock.calls[call][2] as AlertButton[];
    }

    it('asks before touching the recording', () => {
      const resolve = jest.fn();
      const discard = jest.fn().mockResolvedValue('discarded');

      discardPendingTake('take-1', resolve, discard);

      expect(alertSpy).toHaveBeenCalledWith(
        'Discard this recording?',
        'The audio will be deleted and can’t be recovered.',
        expect.any(Array),
        { cancelable: true },
      );
      expect(buttons().map((b) => b.text)).toEqual(['Cancel', 'Discard']);
      expect(resolve).not.toHaveBeenCalled();
      expect(discard).not.toHaveBeenCalled();
    });

    it('on confirm, removes the card only after the durable recording is discarded', async () => {
      const calls: string[] = [];
      let finish: (outcome: DiscardOutcome) => void = () => {};

      discardPendingTake(
        'take-1',
        (id) => calls.push(`resolve:${id}`),
        (id) => {
          calls.push(`discard:${id}`);
          return new Promise<DiscardOutcome>((r) => { finish = r; });
        },
      );
      buttons()[1].onPress?.();
      expect(calls).toEqual(['discard:take-1']);

      finish('discarded');
      await flushPromises();
      expect(calls).toEqual(['discard:take-1', 'resolve:take-1']);
    });

    it('keeps the card, reports, and tells the user when the discard fails', async () => {
      const resolve = jest.fn();
      const error = new Error('delete failed');
      const discard = jest.fn().mockRejectedValue(error);

      discardPendingTake('take-1', resolve, discard);
      buttons()[1].onPress?.();
      await flushPromises();

      expect(resolve).not.toHaveBeenCalled();
      expect(Sentry.captureException).toHaveBeenCalledWith(error, { tags: { flow: 'discardPendingTake' } });
      expect(alertSpy).toHaveBeenLastCalledWith(DISCARD_FAILED_TITLE, DISCARD_FAILED_MESSAGE);
    });

    it('keeps the card and says the recording is still here when its WAV could not be deleted', async () => {
      const resolve = jest.fn();
      const discard = jest.fn().mockResolvedValue('audio-kept');

      discardPendingTake('take-1', resolve, discard);
      buttons()[1].onPress?.();
      await flushPromises();

      expect(discard).toHaveBeenCalledWith('take-1');
      expect(resolve).not.toHaveBeenCalled();
      expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
        tags: { flow: 'discardPendingTake' },
      });
      expect(alertSpy).toHaveBeenLastCalledWith(DISCARD_FAILED_TITLE, DISCARD_FAILED_MESSAGE);
    });

    it('keeps the card without claiming the recording survived when only its queue record did', async () => {
      const resolve = jest.fn();
      const discard = jest.fn().mockResolvedValue('record-kept');

      discardPendingTake('take-1', resolve, discard);
      buttons()[1].onPress?.();
      await flushPromises();

      expect(resolve).not.toHaveBeenCalled();
      expect(alertSpy).toHaveBeenLastCalledWith(DISCARD_FAILED_TITLE, DISCARD_UNFINISHED_MESSAGE);
    });

    // The discard deletes the WAV before the queue record, so a Retry tapped on the still-visible
    // card in between would find the record and transcribe a take the user just discarded.
    it('ignores Retry while a confirmed discard runs, and allows it once the discard settles', async () => {
      const { discard, finish } = heldDiscard();
      const resolve = jest.fn();
      const retry = jest.fn().mockResolvedValue(true);

      discardPendingTake('take-1', resolve, discard);
      buttons()[1].onPress?.();
      await retryPendingTake('take-1', retry, resolve);
      expect(retry).not.toHaveBeenCalled();
      expect(resolve).not.toHaveBeenCalled();

      await retryPendingTake('take-2', retry, resolve);
      expect(retry).toHaveBeenCalledWith('take-2');

      finish('audio-kept');
      await flushPromises();
      await retryPendingTake('take-1', retry, resolve);
      expect(retry).toHaveBeenCalledWith('take-1');
    });

    it('starts one discard when the same take is confirmed twice before the first settles', async () => {
      const { discard, finish } = heldDiscard();
      const resolve = jest.fn();

      discardPendingTake('take-1', resolve, discard);
      discardPendingTake('take-1', resolve, discard);
      buttons(0)[1].onPress?.();
      buttons(1)[1].onPress?.();
      expect(discard).toHaveBeenCalledTimes(1);

      finish('discarded');
      await flushPromises();
      expect(resolve).toHaveBeenCalledTimes(1);
    });
  });
});
