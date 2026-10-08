import type { Event, User } from '@sentry/core';
import {
  SENTRY_USER_ID_KEY,
  bindSentryUser,
  currentSentryUserId,
  generateSentryUserId,
  isSentryUserId,
  scrubEventUser,
  sentryUserIdFor,
  type SentryUserIdStorage,
} from '../sentryUser';

// Synthetic Supabase uids. Never real ones (GOO-943).
const UID_A = '0a0a0a0a-1111-4111-8111-aaaaaaaaaaaa';
const UID_B = '0b0b0b0b-2222-4222-8222-bbbbbbbbbbbb';
const ID_PATTERN = /^gp-[0-9a-f]{32}$/;

function memoryStorage(initial: Record<string, string> = {}): SentryUserIdStorage & { values: Map<string, string> } {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: jest.fn(async (key: string) => values.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      values.set(key, value);
    }),
  };
}

function sequence(...ids: string[]): () => string {
  let i = 0;
  return () => ids[i++];
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('generateSentryUserId (GOO-1016)', () => {
  it('uses randomUUID when the runtime has it, dashes removed and prefixed', () => {
    const id = generateSentryUserId({ randomUUID: () => '12345678-9abc-4def-8123-456789abcdef' });
    expect(id).toBe('gp-123456789abc4def8123456789abcdef');
  });

  it('falls back to getRandomValues', () => {
    const id = generateSentryUserId({
      getRandomValues: <T extends Uint8Array>(bytes: T) => {
        bytes.fill(0xab);
        return bytes;
      },
    });
    expect(id).toBe(`gp-${'ab'.repeat(16)}`);
  });

  it('falls back to Math.random-style input when the runtime has no crypto', () => {
    expect(generateSentryUserId({}, () => 0.999)).toBe(`gp-${'ff'.repeat(16)}`);
    expect(generateSentryUserId({}, () => 0)).toBe(`gp-${'00'.repeat(16)}`);
  });

  it('produces a well-formed id from the default sources', () => {
    expect(generateSentryUserId()).toMatch(ID_PATTERN);
  });

  it('never looks like a Supabase uid', () => {
    expect(isSentryUserId(UID_A)).toBe(false);
    expect(isSentryUserId(generateSentryUserId())).toBe(true);
    expect(isSentryUserId(undefined)).toBe(false);
  });
});

describe('sentryUserIdFor (GOO-1016)', () => {
  it('mints and stores an id the first time an account is seen', async () => {
    const storage = memoryStorage();
    const id = await sentryUserIdFor(UID_A, storage, sequence('gp-' + 'a'.repeat(32)));
    expect(id).toBe('gp-' + 'a'.repeat(32));
    expect(JSON.parse(storage.values.get(SENTRY_USER_ID_KEY)!)).toEqual({ id, owner: UID_A });
  });

  it('keeps the id stable for the same account across launches', async () => {
    const storage = memoryStorage();
    const first = await sentryUserIdFor(UID_A, storage, sequence('gp-' + 'a'.repeat(32), 'gp-' + 'b'.repeat(32)));
    const second = await sentryUserIdFor(UID_A, storage, sequence('gp-' + 'c'.repeat(32)));
    expect(second).toBe(first);
  });

  it('rotates the id when a different account signs in', async () => {
    const storage = memoryStorage();
    const a = await sentryUserIdFor(UID_A, storage, sequence('gp-' + 'a'.repeat(32)));
    const b = await sentryUserIdFor(UID_B, storage, sequence('gp-' + 'b'.repeat(32)));
    expect(b).not.toBe(a);
    expect(JSON.parse(storage.values.get(SENTRY_USER_ID_KEY)!)).toEqual({ id: b, owner: UID_B });
  });

  it.each([
    ['unparseable JSON', '{'],
    ['a non-object', '"x"'],
    ['null', 'null'],
    ['a malformed id', JSON.stringify({ id: UID_A, owner: UID_A })],
    ['a missing owner', JSON.stringify({ id: 'gp-' + 'a'.repeat(32) })],
  ])('replaces a stored record holding %s', async (_label, raw) => {
    const storage = memoryStorage({ [SENTRY_USER_ID_KEY]: raw });
    await expect(sentryUserIdFor(UID_A, storage, sequence('gp-' + 'd'.repeat(32)))).resolves.toBe('gp-' + 'd'.repeat(32));
  });

  it('still returns a fresh id when storage cannot be read or written', async () => {
    const storage: SentryUserIdStorage = {
      getItem: jest.fn().mockRejectedValue(new Error('read')),
      setItem: jest.fn().mockRejectedValue(new Error('write')),
    };
    await expect(sentryUserIdFor(UID_A, storage, sequence('gp-' + 'e'.repeat(32)))).resolves.toBe('gp-' + 'e'.repeat(32));
  });
});

type FakeState = { uid: string | null };

function fakeStore(initial: string | null) {
  let state: FakeState = { uid: initial };
  const listeners = new Set<(s: FakeState) => void>();
  return {
    getState: () => state,
    subscribe: (listener: (s: FakeState) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(uid: string | null) {
      state = { uid };
      listeners.forEach((l) => l(state));
    },
  };
}

describe('bindSentryUser (GOO-1016)', () => {
  function bind(initial: string | null, ids: Record<string, string>) {
    const store = fakeStore(initial);
    const setUser = jest.fn<void, [User | null]>();
    const resolveId = jest.fn(async (uid: string) => ids[uid]);
    const unbind = bindSentryUser({ store, setUser, resolveId });
    return { store, setUser, resolveId, unbind };
  }
  const ID_A = 'gp-' + 'a'.repeat(32);
  const ID_B = 'gp-' + 'b'.repeat(32);

  function everyPayload(setUser: jest.Mock): string {
    return JSON.stringify(setUser.mock.calls);
  }

  it('sets the app-scoped id, never the uid, for an account already signed in', async () => {
    const { setUser, unbind } = bind(UID_A, { [UID_A]: ID_A });
    await flush();
    expect(setUser.mock.calls).toEqual([[null], [{ id: ID_A }]]);
    expect(currentSentryUserId()).toBe(ID_A);
    expect(everyPayload(setUser)).not.toContain(UID_A);
    unbind();
  });

  it('sets the id once a signed-out launch signs in', async () => {
    const { store, setUser, unbind } = bind(null, { [UID_A]: ID_A });
    expect(setUser.mock.calls).toEqual([[null]]);
    store.set(UID_A);
    await flush();
    expect(setUser.mock.calls).toEqual([[null], [null], [{ id: ID_A }]]);
    unbind();
  });

  it('clears the user on sign-out, so later events carry no id', async () => {
    const { store, setUser, unbind } = bind(UID_A, { [UID_A]: ID_A });
    await flush();
    store.set(null);
    expect(setUser).toHaveBeenLastCalledWith(null);
    expect(currentSentryUserId()).toBeNull();
    unbind();
  });

  it('clears the old id at once on an account change, then sets the new account’s id', async () => {
    const { store, setUser, unbind } = bind(UID_A, { [UID_A]: ID_A, [UID_B]: ID_B });
    await flush();
    store.set(UID_B);
    expect(setUser).toHaveBeenLastCalledWith(null);
    expect(currentSentryUserId()).toBeNull();
    await flush();
    expect(setUser).toHaveBeenLastCalledWith({ id: ID_B });
    expect(currentSentryUserId()).toBe(ID_B);
    const payload = everyPayload(setUser);
    expect(payload).not.toContain(UID_A);
    expect(payload).not.toContain(UID_B);
    unbind();
  });

  it('ignores store updates that do not change the uid', async () => {
    const { store, setUser, resolveId, unbind } = bind(UID_A, { [UID_A]: ID_A });
    await flush();
    store.set(UID_A);
    await flush();
    expect(resolveId).toHaveBeenCalledTimes(1);
    expect(setUser).toHaveBeenCalledTimes(2);
    unbind();
  });

  it('drops an id that resolves after the account already changed', async () => {
    const { store, setUser, unbind } = bind(UID_A, { [UID_A]: ID_A });
    store.set(null);
    await flush();
    expect(setUser.mock.calls).toEqual([[null], [null]]);
    expect(currentSentryUserId()).toBeNull();
    unbind();
  });

  it('stops following the store, and ignores a late id, once unbound', async () => {
    const { store, setUser, unbind } = bind(UID_A, { [UID_A]: ID_A, [UID_B]: ID_B });
    unbind();
    await flush();
    store.set(UID_B);
    await flush();
    expect(setUser.mock.calls).toEqual([[null]]);
  });
});

describe('scrubEventUser (GOO-1016)', () => {
  const ID_A = 'gp-' + 'a'.repeat(32);

  it('returns an event with no user unchanged', () => {
    const event: Event = { event_id: 'e' };
    expect(scrubEventUser(event, ID_A)).toBe(event);
  });

  it('keeps a user that is exactly the app-scoped id', () => {
    const event: Event = { user: { id: ID_A } };
    expect(scrubEventUser(event, ID_A)).toBe(event);
  });

  it('keeps only the app-scoped id when other user fields ride along', () => {
    const event: Event = { user: { id: ID_A, email: 'synthetic@example.com', ip_address: '192.0.2.1', username: 'x' } };
    expect(scrubEventUser(event, ID_A)).toEqual({ user: { id: ID_A } });
  });

  it.each([
    ['a raw uid in user.id', { id: UID_A }, ID_A],
    ['a raw uid when no id is current', { id: UID_A }, null],
    ['an email and IP with no id', { email: 'synthetic@example.com', ip_address: '192.0.2.1' }, ID_A],
    ['a stale app-scoped id', { id: 'gp-' + 'b'.repeat(32) }, ID_A],
  ])('drops the user holding %s', (_label, user, allowed) => {
    const event: Event = { event_id: 'e', user };
    const scrubbed = scrubEventUser(event, allowed);
    expect(scrubbed).toEqual({ event_id: 'e' });
    expect(JSON.stringify(scrubbed)).not.toContain(UID_A);
  });
});
