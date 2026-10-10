// Module state: each test starts from a fresh copy.
let api: typeof import('../entryDeleteInFlight');
beforeEach(() => {
  jest.isolateModules(() => {
    api = require('../entryDeleteInFlight');
  });
});

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('single-entry deletes in flight (GOO-1040)', () => {
  it('joins a second request for the same entry to the running delete', async () => {
    const first = deferred<string>();
    const start = jest.fn(() => first.promise);
    const one = api.joinEntryDelete('u1', 'entry-1', start);
    const two = api.joinEntryDelete('u1', 'entry-1', jest.fn(async () => 'second'));
    expect(start).toHaveBeenCalledTimes(1);
    expect(api.isEntryDeleteInFlight('u1', 'entry-1')).toBe(true);
    first.resolve('first');
    await expect(one).resolves.toBe('first');
    await expect(two).resolves.toBe('first');
    expect(api.isEntryDeleteInFlight('u1', 'entry-1')).toBe(false);
  });

  it('keeps entries and accounts apart', async () => {
    const held = deferred<string>();
    void api.joinEntryDelete('u1', 'entry-1', () => held.promise);
    await expect(api.joinEntryDelete('u1', 'entry-2', async () => 'other entry')).resolves.toBe('other entry');
    await expect(api.joinEntryDelete('u2', 'entry-1', async () => 'other account')).resolves.toBe('other account');
    expect(api.isEntryDeleteInFlight('u1', 'entry-1')).toBe(true);
    expect(api.isEntryDeleteInFlight('u2', 'entry-1')).toBe(false);
    held.resolve('done');
  });

  it('stops counting a delete that failed, so the next request starts afresh', async () => {
    const failure = new Error('offline');
    await expect(api.joinEntryDelete('u1', 'entry-1', () => Promise.reject(failure))).rejects.toBe(failure);
    expect(api.isEntryDeleteInFlight('u1', 'entry-1')).toBe(false);
    await expect(api.joinEntryDelete('u1', 'entry-1', async () => 'again')).resolves.toBe('again');
  });

  // GOO-1040 launch sweep: it waits while any delete of the account runs on this phone.
  it('says whether any delete of an account is running, and only that account’s', async () => {
    const running = deferred<string>();
    expect(api.anyEntryDeleteInFlight('u1')).toBe(false);
    const one = api.joinEntryDelete('u1', 'entry-1', () => running.promise);
    expect(api.anyEntryDeleteInFlight('u1')).toBe(true);
    expect(api.anyEntryDeleteInFlight('u2')).toBe(false);
    expect(api.anyEntryDeleteInFlight('u')).toBe(false);
    running.resolve('done');
    await one;
    expect(api.anyEntryDeleteInFlight('u1')).toBe(false);
  });
});
