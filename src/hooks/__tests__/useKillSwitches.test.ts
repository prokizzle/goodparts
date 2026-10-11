import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { useJournalStore } from '../../store/journalStore';
import { fetchKillSwitches } from '../../supabase/killSwitches';
import type { KillSwitchRead } from '../../supabase/killSwitchRpc';
import { hydrateKillSwitches } from '../../services/killSwitches';
import { useKillSwitches } from '../useKillSwitches';

const mockEnv = { supabase: true, online: true };
const mockApply = jest.fn();
// The service's shared fence, in miniature (its own suite tests the real one): each read claims
// the newest attempt when it starts, and its answer applies only while still the newest.
const mockFence = { newest: 0 };

jest.mock('../../store/journalStore', () => {
  const { create } = jest.requireActual('zustand');
  return { useJournalStore: create(() => ({ uid: 'u1' as string | null })) };
});
jest.mock('../useNetworkStatus', () => ({ useNetworkStatus: () => mockEnv.online }));
jest.mock('../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockEnv.supabase;
  },
}));
jest.mock('../../supabase/killSwitches', () => ({ fetchKillSwitches: jest.fn() }));
jest.mock('../../services/killSwitches', () => ({
  beginKillSwitchRead: jest.fn(() => {
    const attempt = ++mockFence.newest;
    return (read: unknown) => {
      if (attempt === mockFence.newest) mockApply(read);
    };
  }),
  hydrateKillSwitches: jest.fn(),
}));

const fetchSwitches = fetchKillSwitches as jest.Mock;
const apply = mockApply;
const hydrate = hydrateKillSwitches as jest.Mock;

const READ: KillSwitchRead = { kind: 'read', rows: { recording: false } };

let appStateListener: ((state: AppStateStatus) => void) | null = null;
const removeAppState = jest.fn();

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function mount() {
  const hook = await renderHook(() => useKillSwitches());
  await flush();
  return hook;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockEnv.supabase = true;
  mockEnv.online = true;
  useJournalStore.setState({ uid: 'u1' });
  fetchSwitches.mockResolvedValue(READ);
  hydrate.mockResolvedValue(undefined);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener as (state: AppStateStatus) => void;
    return { remove: removeAppState } as ReturnType<typeof AppState.addEventListener>;
  });
});

it('loads the stored switches at launch and reads the server once a session exists', async () => {
  await mount();

  expect(hydrate).toHaveBeenCalledTimes(1);
  expect(fetchSwitches).toHaveBeenCalledWith('u1');
  expect(apply).toHaveBeenCalledWith(READ);
});

it('waits for a session before reading, then reads', async () => {
  useJournalStore.setState({ uid: null });
  await mount();
  expect(hydrate).toHaveBeenCalledTimes(1);
  expect(fetchSwitches).not.toHaveBeenCalled();

  await act(async () => {
    useJournalStore.setState({ uid: 'u2' });
  });
  await flush();

  expect(fetchSwitches).toHaveBeenCalledWith('u2');
});

it('reads again on every return to the foreground, and only then', async () => {
  await mount();
  fetchSwitches.mockClear();

  await act(async () => appStateListener?.('background'));
  expect(fetchSwitches).not.toHaveBeenCalled();

  await act(async () => appStateListener?.('active'));
  await flush();
  expect(fetchSwitches).toHaveBeenCalledTimes(1);
});

it('reads nothing while offline, and reads when the network comes back', async () => {
  mockEnv.online = false;
  const { rerender } = await mount();
  expect(fetchSwitches).not.toHaveBeenCalled();

  mockEnv.online = true;
  await rerender({});
  await flush();

  expect(fetchSwitches).toHaveBeenCalledTimes(1);
});

it('never reads on the Firebase fallback, though it still loads the stored copy', async () => {
  mockEnv.supabase = false;
  await mount();
  await act(async () => appStateListener?.('active'));

  expect(hydrate).toHaveBeenCalledTimes(1);
  expect(fetchSwitches).not.toHaveBeenCalled();
});

it('drops an older read that answers after a newer one', async () => {
  const slow = deferred<KillSwitchRead>();
  fetchSwitches.mockReturnValueOnce(slow.promise);
  await mount();

  const newer: KillSwitchRead = { kind: 'read', rows: {} };
  fetchSwitches.mockResolvedValueOnce(newer);
  await act(async () => appStateListener?.('active'));
  await flush();
  slow.resolve(READ);
  await flush();

  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply).toHaveBeenCalledWith(newer);
});

it('stops listening for the foreground when unmounted', async () => {
  const { unmount } = await mount();
  await unmount();
  expect(removeAppState).toHaveBeenCalled();
});
