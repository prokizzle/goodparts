import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { useJournalStore } from '../../store/journalStore';
import { acknowledgeSecurityNotice, fetchCurrentSecurityNotice } from '../../supabase/securityNotices';
import type { SecurityNotice } from '../../supabase/securityNoticeRpc';
import {
  clearStoredSecurityNotice,
  readStoredSecurityNotice,
  saveStoredSecurityNotice,
} from '../../services/securityNoticeCache';
import { useSecurityNotice } from '../useSecurityNotice';

const mockEnv = { online: true };

jest.mock('../../store/journalStore', () => {
  const { create } = jest.requireActual('zustand');
  return { useJournalStore: create(() => ({ uid: 'u1' as string | null })) };
});
jest.mock('../useNetworkStatus', () => ({ useNetworkStatus: () => mockEnv.online }));
jest.mock('../../supabase/securityNotices', () => ({
  fetchCurrentSecurityNotice: jest.fn(),
  acknowledgeSecurityNotice: jest.fn(),
}));

// The notice push's listeners (GOO-920): captured so a test can deliver a push or a tap.
const mockPushListeners: { received: ((n: unknown) => void)[]; response: ((r: unknown) => void)[] } = { received: [], response: [] };
const mockRemovePush = jest.fn();
jest.mock('expo-notifications', () => ({
  addNotificationReceivedListener: (fn: (n: unknown) => void) => {
    mockPushListeners.received.push(fn);
    return { remove: mockRemovePush };
  },
  addNotificationResponseReceivedListener: (fn: (r: unknown) => void) => {
    mockPushListeners.response.push(fn);
    return { remove: mockRemovePush };
  },
}));

jest.mock('../../services/securityNoticeCache', () => ({
  readStoredSecurityNotice: jest.fn(),
  saveStoredSecurityNotice: jest.fn(),
  clearStoredSecurityNotice: jest.fn(),
}));

const readStored = readStoredSecurityNotice as jest.Mock;
const saveStored = saveStoredSecurityNotice as jest.Mock;
const clearStored = clearStoredSecurityNotice as jest.Mock;
const fetchNotice = fetchCurrentSecurityNotice as jest.Mock;
const ack = acknowledgeSecurityNotice as jest.Mock;

const NOTICE: SecurityNotice = { id: 7, title: 'Important', body: 'Body.', severity: 'important', url: null, ackedAt: null };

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
  const hook = await renderHook(() => useSecurityNotice());
  await flush();
  return hook;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockEnv.online = true;
  useJournalStore.setState({ uid: 'u1' });
  fetchNotice.mockResolvedValue({ ok: true, value: NOTICE });
  ack.mockResolvedValue({ ok: true, value: '2026-10-02T13:00:00Z' });
  readStored.mockResolvedValue(null);
  saveStored.mockResolvedValue(undefined);
  clearStored.mockResolvedValue(undefined);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener as (state: AppStateStatus) => void;
    return { remove: removeAppState } as ReturnType<typeof AppState.addEventListener>;
  });
});

it('reads the notice on mount, for the account it was started for', async () => {
  const { result } = await mount();
  expect(fetchNotice).toHaveBeenCalledWith('u1');
  expect(result.current.notice).toEqual(NOTICE);
  expect(result.current.ack).toBe('idle');
});

it('reads again on every return to the foreground, and only then', async () => {
  await mount();
  expect(fetchNotice).toHaveBeenCalledTimes(1);
  await act(async () => appStateListener?.('background'));
  expect(fetchNotice).toHaveBeenCalledTimes(1);
  await act(async () => appStateListener?.('active'));
  await flush();
  expect(fetchNotice).toHaveBeenCalledTimes(2);
});

it('reads again for a new account, and drops what the old one had', async () => {
  const { result } = await mount();
  fetchNotice.mockResolvedValueOnce({ ok: true, value: null });
  await act(async () => useJournalStore.setState({ uid: 'u2' }));
  await flush();
  expect(fetchNotice).toHaveBeenLastCalledWith('u2');
  expect(result.current.notice).toBeNull();
});

it('drops a read that a newer read superseded', async () => {
  const first = deferred<unknown>();
  fetchNotice.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ ok: true, value: null });
  const { result } = await mount();
  await act(async () => appStateListener?.('active'));
  await flush();
  await act(async () => first.resolve({ ok: true, value: NOTICE }));
  await flush();
  expect(result.current.notice).toBeNull();
});

it('drops a read that finishes after the account changed', async () => {
  const first = deferred<unknown>();
  fetchNotice.mockReturnValueOnce(first.promise);
  const { result } = await mount();
  // The account goes with nothing to read for: no new read supersedes the old one.
  await act(async () => useJournalStore.setState({ uid: null }));
  await act(async () => first.resolve({ ok: true, value: NOTICE }));
  await flush();
  expect(result.current.notice).toBeNull();
  expect(fetchNotice).toHaveBeenCalledTimes(1);
});

it('acknowledges, hides the banner, and ignores a second tap while sending', async () => {
  const sent = deferred<unknown>();
  ack.mockReturnValueOnce(sent.promise);
  const { result } = await mount();
  await act(async () => result.current.acknowledge());
  expect(result.current.ack).toBe('sending');
  await act(async () => result.current.acknowledge());
  expect(ack).toHaveBeenCalledTimes(1);
  expect(ack).toHaveBeenCalledWith(7, 'u1');
  await act(async () => sent.resolve({ ok: true, value: '2026-10-02T13:00:00Z' }));
  await flush();
  expect(result.current.notice).toBeNull();
});

it('keeps the banner when acknowledging offline, and retries when the network comes back', async () => {
  const hook = await mount();
  mockEnv.online = false;
  await hook.rerender({});
  await act(async () => hook.result.current.acknowledge());
  expect(ack).not.toHaveBeenCalled();
  expect(hook.result.current.ack).toBe('failed');
  expect(hook.result.current.notice).toEqual(NOTICE);

  mockEnv.online = true;
  await hook.rerender({});
  await flush();
  expect(ack).toHaveBeenCalledWith(7, 'u1');
  expect(hook.result.current.notice).toBeNull();
});

it('retries a failed ack on the next foreground', async () => {
  ack.mockResolvedValueOnce({ ok: false, failure: 'failed' });
  const { result } = await mount();
  await act(async () => result.current.acknowledge());
  await flush();
  expect(result.current.ack).toBe('failed');
  await act(async () => appStateListener?.('active'));
  await flush();
  expect(ack).toHaveBeenCalledTimes(2);
  expect(result.current.notice).toBeNull();
});

it('reads again when the ack finds the notice gone', async () => {
  ack.mockResolvedValueOnce({ ok: false, failure: 'not_found' });
  const { result } = await mount();
  fetchNotice.mockResolvedValueOnce({ ok: true, value: null });
  await act(async () => result.current.acknowledge());
  await flush();
  expect(fetchNotice).toHaveBeenCalledTimes(2);
  expect(result.current.notice).toBeNull();
});

it('drops an ack answer that lands after the account changed', async () => {
  const sent = deferred<unknown>();
  ack.mockReturnValueOnce(sent.promise);
  const { result } = await mount();
  await act(async () => result.current.acknowledge());
  fetchNotice.mockResolvedValueOnce({ ok: true, value: NOTICE });
  await act(async () => useJournalStore.setState({ uid: 'u2' }));
  await flush();
  await act(async () => sent.resolve({ ok: true, value: '2026-10-02T13:00:00Z' }));
  await flush();
  // u2 has not acknowledged anything: its banner stays.
  expect(result.current.notice).toEqual(NOTICE);
  expect(result.current.ack).toBe('idle');
});

it('does nothing to acknowledge when there is no notice or no account', async () => {
  fetchNotice.mockResolvedValue({ ok: true, value: null });
  const { result } = await mount();
  await act(async () => result.current.acknowledge());
  await act(async () => useJournalStore.setState({ uid: null }));
  await act(async () => result.current.acknowledge());
  expect(ack).not.toHaveBeenCalled();
});

it('stops listening for the foreground when unmounted', async () => {
  const { unmount } = await mount();
  await unmount();
  expect(removeAppState).toHaveBeenCalled();
});

describe('offline', () => {
  it('does not read while offline, and reads when the network comes back', async () => {
    mockEnv.online = false;
    const hook = await mount();
    await act(async () => appStateListener?.('active'));
    expect(fetchNotice).not.toHaveBeenCalled();

    mockEnv.online = true;
    await hook.rerender({});
    await flush();
    expect(fetchNotice).toHaveBeenCalledTimes(1);
    expect(hook.result.current.notice).toEqual(NOTICE);
  });
});

describe('across restarts', () => {
  it('shows the stored notice on a launch with no network', async () => {
    mockEnv.online = false;
    readStored.mockResolvedValue({ notice: NOTICE, pendingAck: false });
    const { result } = await mount();
    expect(readStored).toHaveBeenCalledWith('u1');
    expect(result.current.notice).toEqual(NOTICE);
    expect(result.current.ack).toBe('idle');
    expect(fetchNotice).not.toHaveBeenCalled();
  });

  it('keeps an acknowledgement owed from before the restart, and sends it once online', async () => {
    mockEnv.online = false;
    readStored.mockResolvedValue({ notice: NOTICE, pendingAck: true });
    const hook = await mount();
    expect(hook.result.current.ack).toBe('failed');
    expect(ack).not.toHaveBeenCalled();

    mockEnv.online = true;
    fetchNotice.mockResolvedValue({ ok: true, value: null });
    await hook.rerender({});
    await flush();
    expect(ack).toHaveBeenCalledWith(7, 'u1');
    expect(hook.result.current.notice).toBeNull();
    expect(clearStored).toHaveBeenCalled();
  });

  it('sends an owed acknowledgement at once on a launch with the network', async () => {
    const pending = deferred<unknown>();
    readStored.mockReturnValue(pending.promise);
    const { result } = await mount();
    await act(async () => pending.resolve({ notice: NOTICE, pendingAck: true }));
    await flush();
    // The server's read came first and showed the notice; the owed ack still goes.
    expect(ack).toHaveBeenCalledWith(7, 'u1');
    expect(result.current.notice).toBeNull();
  });

  it('saves the notice on screen, then a failed ack as owed, then clears once it is recorded', async () => {
    ack.mockResolvedValueOnce({ ok: false, failure: 'failed' });
    const { result } = await mount();
    expect(saveStored).toHaveBeenLastCalledWith('u1', { notice: NOTICE, pendingAck: false });
    await act(async () => result.current.acknowledge());
    await flush();
    expect(saveStored).toHaveBeenLastCalledWith('u1', { notice: NOTICE, pendingAck: true });
    expect(clearStored).not.toHaveBeenCalled();
    await act(async () => appStateListener?.('active'));
    await flush();
    expect(clearStored).toHaveBeenCalledTimes(1);
  });

  it('ignores a stored copy that arrives after the account changed', async () => {
    const pending = deferred<unknown>();
    readStored.mockReturnValueOnce(pending.promise);
    mockEnv.online = false;
    const { result } = await mount();
    await act(async () => useJournalStore.setState({ uid: 'u2' }));
    await act(async () => pending.resolve({ notice: NOTICE, pendingAck: false }));
    await flush();
    expect(result.current.notice).toBeNull();
    expect(readStored).toHaveBeenLastCalledWith('u2');
  });

  it('neither reads nor writes the stored copy without an account', async () => {
    useJournalStore.setState({ uid: null });
    await mount();
    expect(readStored).not.toHaveBeenCalled();
    expect(saveStored).not.toHaveBeenCalled();
    expect(clearStored).not.toHaveBeenCalled();
  });
});

describe('the security notice push (GOO-920)', () => {
  const notification = (data: unknown) => ({ request: { content: { data } } });

  beforeEach(() => {
    mockPushListeners.received.length = 0;
    mockPushListeners.response.length = 0;
  });

  it('reads the notice again when its push arrives while the app is already open', async () => {
    fetchNotice.mockResolvedValue({ ok: true, value: null });
    const hook = await mount();
    fetchNotice.mockClear();
    fetchNotice.mockResolvedValue({ ok: true, value: NOTICE });
    await act(async () => mockPushListeners.received.forEach((fn) => fn(notification({ kind: 'security_notice' }))));
    await flush();
    expect(fetchNotice).toHaveBeenCalledTimes(1);
    expect(hook.result.current.notice).toEqual(NOTICE);
  });

  it('reads it again on a tap of the push, with the app already active', async () => {
    fetchNotice.mockResolvedValue({ ok: true, value: null });
    await mount();
    fetchNotice.mockClear();
    await act(async () => mockPushListeners.response.forEach((fn) => fn({ notification: notification({ kind: 'security_notice' }) })));
    await flush();
    expect(fetchNotice).toHaveBeenCalledTimes(1);
  });

  it('ignores every other push, and lets go of the listeners on unmount', async () => {
    fetchNotice.mockResolvedValue({ ok: true, value: null });
    const hook = await mount();
    fetchNotice.mockClear();
    await act(async () => {
      mockPushListeners.received.forEach((fn) => fn(notification({ outcome: 'completed' })));
      mockPushListeners.response.forEach((fn) => fn({ notification: notification({ kind: 'goodparts-reminder' }) }));
    });
    await flush();
    expect(fetchNotice).not.toHaveBeenCalled();
    mockRemovePush.mockClear();
    await hook.unmount();
    expect(mockRemovePush).toHaveBeenCalledTimes(2);
  });
});
