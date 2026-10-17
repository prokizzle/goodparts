/** The request's abort deadline elapsed before it settled. */
export class DeadlineExceededError extends Error {
  constructor() {
    super('deadline exceeded');
    this.name = 'DeadlineExceededError';
  }
}

/**
 * Run a request with an abort signal and a deadline that also settles the caller.
 *
 * Aborting alone is insufficient when a request awaits work that does not accept a signal. Racing
 * the request ensures its caller can release resources such as a gate even if that work hangs. A
 * request not yet sent when the deadline passes must still check the signal before sending it.
 */
export async function withAbortDeadline<T>(
  ms: number,
  request: (signal: AbortSignal) => PromiseLike<T>,
  controller: AbortController = new AbortController(),
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new DeadlineExceededError());
    }, ms);
  });
  try {
    return await Promise.race([Promise.resolve(request(controller.signal)), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
