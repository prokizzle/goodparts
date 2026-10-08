import AsyncStorage from '@react-native-async-storage/async-storage';
import type { User } from '@sentry/core';
import { SENTRY_USER_ID_KEY } from '../sentryUser';
import { bindAppSentryUser } from '../sentryUserBinding';

jest.mock('@react-native-async-storage/async-storage', () => {
  const values = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (key: string) => values.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        values.set(key, value);
      }),
    },
  };
});

// A synthetic Supabase uid (GOO-943).
const UID = '0d0d0d0d-4444-4444-8444-dddddddddddd';

describe('bindAppSentryUser (GOO-1016)', () => {
  it('sets an app-scoped id kept in AsyncStorage, never the uid', async () => {
    const state = { uid: UID };
    const setUser = jest.fn<void, [User | null]>();
    const unbind = bindAppSentryUser({ getState: () => state, subscribe: () => () => undefined }, setUser);
    await new Promise((resolve) => setImmediate(resolve));

    const last = setUser.mock.calls.at(-1)?.[0];
    expect(last).toEqual({ id: expect.stringMatching(/^gp-[0-9a-f]{32}$/) });
    expect(JSON.stringify(setUser.mock.calls)).not.toContain(UID);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(SENTRY_USER_ID_KEY, JSON.stringify({ id: last?.id, owner: UID }));
    unbind();
  });
});
