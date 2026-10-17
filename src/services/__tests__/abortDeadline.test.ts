import { DeadlineExceededError, withAbortDeadline } from '../abortDeadline';

describe('withAbortDeadline', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('passes an abort signal through and returns the request result', async () => {
    jest.useFakeTimers();
    const request = jest.fn(async (signal: AbortSignal) => {
      expect(signal).toBeInstanceOf(AbortSignal);
      return 'complete';
    });

    await expect(withAbortDeadline(100, request)).resolves.toBe('complete');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0].aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(100);
    expect(request.mock.calls[0]?.[0].aborted).toBe(false);
  });

  it('aborts the supplied controller and rejects when the request exceeds its deadline', async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    const request = jest.fn(() => new Promise<never>(() => {}));
    const result = withAbortDeadline(50, request, controller);
    const rejected = expect(result).rejects.toBeInstanceOf(DeadlineExceededError);

    await jest.advanceTimersByTimeAsync(50);
    await rejected;

    expect(request).toHaveBeenCalledWith(controller.signal);
    expect(controller.signal.aborted).toBe(true);
  });

  it('preserves a request rejection that occurs before the deadline', async () => {
    const failure = new Error('request failed');

    await expect(withAbortDeadline(100, () => Promise.reject(failure))).rejects.toBe(failure);
  });
});
