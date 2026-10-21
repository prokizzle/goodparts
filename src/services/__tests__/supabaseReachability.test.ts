/**
 * The tracker behind the client's fetch (GOO-1160): "requests sent, no response" is true only when
 * a request sent after the last response has waited NO_RESPONSE_MIN_WAIT_MS with nothing answering.
 */
import {
  NO_RESPONSE_MIN_WAIT_MS,
  UNREACHABLE_COPY_STREAK,
  createSupabaseReachability,
  supabaseReachability,
} from '../supabaseReachability';

function deferred() {
  let resolve: (r: Response) => void = () => {};
  const promise = new Promise<Response>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const RESPONSE = { status: 200 } as Response;

describe('requestsSentNoResponse', () => {
  let clock: number;
  const now = () => clock;
  beforeEach(() => {
    clock = 1_000;
  });

  /** A fetch whose every call waits until its own deferred is resolved. */
  function hanging(tracker: ReturnType<typeof createSupabaseReachability>) {
    const calls: ReturnType<typeof deferred>[] = [];
    const fetchFn = tracker.wrapFetch(() => () => {
      const call = deferred();
      calls.push(call);
      return call.promise;
    });
    return { fetchFn, calls };
  }

  it('is false with nothing in flight, before and after a response', async () => {
    const tracker = createSupabaseReachability(now);
    expect(tracker.requestsSentNoResponse()).toBe(false);
    const fetchFn = tracker.wrapFetch(() => async () => RESPONSE);
    await expect(fetchFn('https://x.test/rest/v1/entries')).resolves.toBe(RESPONSE);
    expect(tracker.requestsSentNoResponse()).toBe(false);
  });

  it('is true once requests sent after the last answer have waited long enough: the frozen connection', async () => {
    const tracker = createSupabaseReachability(now);
    // The sign-up got through.
    await tracker.wrapFetch(() => async () => RESPONSE)('https://x.test/auth/v1/signup');
    clock = 1_100;
    const { fetchFn, calls } = hanging(tracker);
    const reads = [fetchFn('https://x.test/rest/v1/entries'), fetchFn('https://x.test/rest/v1/parts')];
    clock = 1_100 + NO_RESPONSE_MIN_WAIT_MS - 1;
    expect(tracker.requestsSentNoResponse()).toBe(false);
    clock = 1_100 + NO_RESPONSE_MIN_WAIT_MS;
    expect(tracker.requestsSentNoResponse()).toBe(true);

    // One answer, of any status, proves bytes come back: what was sent before it no longer counts.
    calls[0]?.resolve({ status: 503 } as Response);
    await reads[0];
    expect(tracker.requestsSentNoResponse()).toBe(false);
    calls[1]?.resolve(RESPONSE);
    await reads[1];
  });

  it('counts a request sent straight after a response in the same millisecond', async () => {
    const tracker = createSupabaseReachability(now);
    // The clock does not move between the answer and the next request.
    await tracker.wrapFetch(() => async () => RESPONSE)('https://x.test/auth/v1/signup');
    const { fetchFn } = hanging(tracker);
    void fetchFn('https://x.test/rest/v1/entries');
    clock += NO_RESPONSE_MIN_WAIT_MS;
    expect(tracker.requestsSentNoResponse()).toBe(true);
  });

  it('does not count requests sent a moment before the deadline on their own', () => {
    const tracker = createSupabaseReachability(now);
    const { fetchFn } = hanging(tracker);
    void fetchFn('https://x.test/rest/v1/entries');
    clock += 100;
    expect(tracker.requestsSentNoResponse()).toBe(false);
  });

  it('is not masked by a request that hung before a later answer, and still sees a later blackout', async () => {
    const tracker = createSupabaseReachability(now);
    const { fetchFn, calls } = hanging(tracker);
    // A dropped socket the platform never times out.
    void fetchFn('https://x.test/rest/v1/entries');
    clock = 2_000;
    await tracker.wrapFetch(() => async () => RESPONSE)('https://x.test/rest/v1/prompts');
    clock = 60_000;
    expect(tracker.requestsSentNoResponse()).toBe(false);
    // Later, the connection stops answering.
    void fetchFn('https://x.test/rest/v1/parts');
    clock = 60_000 + NO_RESPONSE_MIN_WAIT_MS;
    expect(tracker.requestsSentNoResponse()).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('is false on a slow network that keeps answering something, however long one request takes', async () => {
    const tracker = createSupabaseReachability(now);
    const { fetchFn, calls } = hanging(tracker);
    const uploading = fetchFn('https://x.test/storage/v1/object');
    clock = 9_000;
    await tracker.wrapFetch(() => async () => RESPONSE)('https://x.test/rest/v1/prompts');
    clock = 30_000;
    expect(tracker.requestsSentNoResponse()).toBe(false);
    calls[0]?.resolve(RESPONSE);
    await uploading;
  });

  it('does not count a request that failed fast as waiting: offline is a different failure', async () => {
    const tracker = createSupabaseReachability(now);
    const offline = tracker.wrapFetch(() => async () => {
      throw new TypeError('Network request failed');
    });
    await expect(offline('https://x.test/rest/v1/entries')).rejects.toThrow('Network request failed');
    clock += NO_RESPONSE_MIN_WAIT_MS;
    expect(tracker.requestsSentNoResponse()).toBe(false);
  });

  it('reads the inner fetch at call time and passes the request through unchanged', async () => {
    const tracker = createSupabaseReachability(now);
    let inner = jest.fn(async () => RESPONSE);
    const fetchFn = tracker.wrapFetch(() => inner);
    const init = { method: 'POST' };
    await fetchFn('https://x.test/a', init);
    expect(inner).toHaveBeenCalledWith('https://x.test/a', init);
    inner = jest.fn(async () => RESPONSE);
    await fetchFn('https://x.test/b');
    expect(inner).toHaveBeenCalledWith('https://x.test/b', undefined);
  });

  it('defaults to the wall clock', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    try {
      const pending = deferred();
      const request = supabaseReachability.wrapFetch(() => () => pending.promise)('https://x.test/rest/v1/entries');
      jest.setSystemTime(1_000_000 + NO_RESPONSE_MIN_WAIT_MS);
      expect(supabaseReachability.requestsSentNoResponse()).toBe(true);
      pending.resolve(RESPONSE);
      await request;
      expect(supabaseReachability.requestsSentNoResponse()).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('the bootstrap streak', () => {
  it('counts no-response bootstraps in a row, and any other ending or a landed load starts it over', () => {
    const tracker = createSupabaseReachability();
    expect(tracker.lastBootstrapUnreachable()).toBe(false);
    expect(tracker.recordBootstrap('unreachable')).toBe(1);
    expect(tracker.lastBootstrapUnreachable()).toBe(true);
    expect(tracker.recordBootstrap('unreachable')).toBe(UNREACHABLE_COPY_STREAK);
    expect(tracker.recordBootstrap('failed')).toBe(0);
    expect(tracker.lastBootstrapUnreachable()).toBe(false);
    tracker.recordBootstrap('unreachable');
    expect(tracker.recordBootstrap('loaded')).toBe(0);
  });
});
