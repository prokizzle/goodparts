import { discardPendingTake, retryPendingTake } from '../pendingTakeActions';

describe('pending take actions', () => {
  it.each([true, false])('resolves only when retry cannot requeue: %s', async (requeued) => {
    const retry = jest.fn().mockResolvedValue(requeued);
    const resolve = jest.fn();

    await retryPendingTake('take-1', retry, resolve);

    expect(retry).toHaveBeenCalledWith('take-1');
    expect(resolve).toHaveBeenCalledTimes(requeued ? 0 : 1);
  });

  it('resolves before discarding the durable recording', () => {
    const calls: string[] = [];

    discardPendingTake(
      'take-1',
      () => calls.push('resolve'),
      async () => calls.push('discard'),
    );

    expect(calls).toEqual(['resolve', 'discard']);
  });
});
