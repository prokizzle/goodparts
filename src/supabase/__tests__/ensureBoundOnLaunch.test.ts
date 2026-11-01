/** The launch bind's production wiring: the live session, AsyncStorage markers, auth's sign-in flag. */
import { fakeAccessToken } from './testJwt';

const SID = '6f1c1d52-6d1e-4c8a-9f0e-1a2b3c4d5e6f';
const ANON = { access_token: fakeAccessToken({ sub: 'anon-1', session_id: SID, is_anonymous: true }) };

const mockGetItem = jest.fn();
const mockSetItem = jest.fn();
const mockGetSession = jest.fn();
const mockIsNativeSignInActive = jest.fn();
const mockBindMintedSession = jest.fn();
const mockOweRefresh = jest.fn();
const mockBreadcrumb = jest.fn();
const mockStartOwedRefresh = jest.fn();
const mockCaptureMessage = jest.fn();
const mockAppState = { currentState: 'active', listeners: [] as Array<(state: string) => void> };

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: (...a: unknown[]) => mockGetItem(...a),
  setItem: (...a: unknown[]) => mockSetItem(...a),
}));
jest.mock('../config', () => ({ supabase: { auth: { getSession: () => mockGetSession() } } }));
jest.mock('../auth', () => ({ isNativeSignInActive: () => mockIsNativeSignInActive() }));
jest.mock('../sessionBind', () => ({
  bindMintedSession: (...a: unknown[]) => mockBindMintedSession(...a),
  oweBoundSessionRefresh: (...a: unknown[]) => mockOweRefresh(...a),
  startOwedBoundSessionRefresh: (...a: unknown[]) => mockStartOwedRefresh(...a),
}));
jest.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return mockAppState.currentState;
    },
    addEventListener: (_event: string, listener: (state: string) => void) => {
      mockAppState.listeners.push(listener);
      return { remove: jest.fn() };
    },
  },
}));
jest.mock('@sentry/react-native', () => ({ captureMessage: (...a: unknown[]) => mockCaptureMessage(...a) }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: (...a: unknown[]) => mockBreadcrumb(...a) }));

type Module = typeof import('../ensureBoundOnLaunch');

/** A fresh module: the once-per-launch set lives in it. */
function load(): Module {
  let mod!: Module;
  jest.isolateModules(() => {
    mod = require('../ensureBoundOnLaunch');
  });
  return mod;
}

beforeEach(() => {
  // A failed bind schedules a retry; fake timers keep a real one from holding the run open.
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockGetItem.mockResolvedValue(null);
  mockSetItem.mockResolvedValue(undefined);
  mockGetSession.mockResolvedValue({ data: { session: ANON }, error: null });
  mockIsNativeSignInActive.mockReturnValue(false);
  mockBindMintedSession.mockResolvedValue('done');
  mockAppState.currentState = 'active';
  mockAppState.listeners = [];
});

afterEach(() => {
  jest.useRealTimers();
});

it('asserts the anonymous session and stores the marker', async () => {
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('done');
  expect(mockBindMintedSession).toHaveBeenCalledWith(ANON, null, 'launch');
  expect(mockGetItem).toHaveBeenCalledWith(`goodparts:bound:${SID}`);
  expect(mockSetItem).toHaveBeenCalledWith(`goodparts:bound:${SID}`, '1');
});

it('owes one refresh after done, for the bootstrap to start, and none after any other outcome', async () => {
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('done');
  expect(mockOweRefresh).toHaveBeenCalledTimes(1);
  expect(mockOweRefresh).toHaveBeenCalledWith(ANON, 'launch');
  for (const outcome of ['absent', 'skipped', 'refused', 'failed']) {
    mockBindMintedSession.mockResolvedValueOnce(outcome);
    await expect(load().ensureBoundOnLaunch()).resolves.toBe(outcome);
  }
  expect(mockOweRefresh).toHaveBeenCalledTimes(1);
});

it('skips a marked session', async () => {
  mockGetItem.mockResolvedValue('1');
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('marked');
  expect(mockBindMintedSession).not.toHaveBeenCalled();
});

it('reads an unreadable marker as unmarked, still once per launch', async () => {
  mockGetItem.mockRejectedValue(new Error('storage'));
  const mod = load();
  await expect(mod.ensureBoundOnLaunch()).resolves.toBe('done');
  await expect(mod.ensureBoundOnLaunch()).resolves.toBe('attempted');
});

it('leaves a failed marker write as a breadcrumb', async () => {
  mockSetItem.mockRejectedValue(new Error('storage'));
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('done');
  expect(mockBreadcrumb).toHaveBeenCalledWith('auth', 'bind marker not saved', undefined, 'warning');
});

it('skips while auth says a sign-in is in flight', async () => {
  mockIsNativeSignInActive.mockReturnValue(true);
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('sign-in-active');
});

it('reports a failed session read as a breadcrumb and never throws', async () => {
  mockGetSession.mockRejectedValue(new Error('lock'));
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('error');
  expect(mockBreadcrumb).toHaveBeenCalledWith('auth', 'launch bind failed', undefined, 'warning');
});

it('reads a session read error as no session', async () => {
  mockGetSession.mockResolvedValue({ data: { session: null }, error: new Error('read') });
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('no-session');
});

describe('retries (goodparts-a7x)', () => {
  /** Runs the timers due in `ms` and lets the retry's awaits settle. */
  async function advance(ms: number): Promise<void> {
    await jest.advanceTimersByTimeAsync(ms);
  }

  it('retries a failed bind after 30 s as launch-retry, and starts the refresh it owes at once', async () => {
    mockBindMintedSession.mockResolvedValueOnce('failed').mockResolvedValue('done');
    const mod = load();
    await expect(mod.ensureBoundOnLaunch()).resolves.toBe('failed');
    await advance(29_999);
    expect(mockBindMintedSession).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(mockBindMintedSession).toHaveBeenLastCalledWith(ANON, null, 'launch-retry');
    expect(mockOweRefresh).toHaveBeenCalledWith(ANON, 'launch-retry');
    // No bootstrap is waiting to start it, so the retry does, with auth's sign-in flag.
    expect(mockStartOwedRefresh).toHaveBeenCalledTimes(1);
    mockStartOwedRefresh.mock.calls[0][0]();
    expect(mockIsNativeSignInActive).toHaveBeenCalled();
    expect(mockSetItem).toHaveBeenCalledWith(`goodparts:bound:${SID}`, '1');
    expect(mockBreadcrumb).toHaveBeenCalledWith('auth', 'launch bind retry', { attempt: 1, after: 'failed' }, 'warning');
  });

  it('leaves the launch attempt’s refresh to the bootstrap', async () => {
    await expect(load().ensureBoundOnLaunch()).resolves.toBe('done');
    expect(mockStartOwedRefresh).not.toHaveBeenCalled();
  });

  it('a retry that fails again owes no refresh', async () => {
    mockBindMintedSession.mockResolvedValue('failed');
    await load().ensureBoundOnLaunch();
    await advance(30_000);
    expect(mockBindMintedSession).toHaveBeenCalledTimes(2);
    expect(mockOweRefresh).not.toHaveBeenCalled();
    expect(mockStartOwedRefresh).not.toHaveBeenCalled();
  });

  it('waits for AppState active when the delay ends in the background', async () => {
    mockBindMintedSession.mockResolvedValueOnce('failed').mockResolvedValue('done');
    await load().ensureBoundOnLaunch();
    mockAppState.currentState = 'background';
    await advance(30_000);
    expect(mockBindMintedSession).toHaveBeenCalledTimes(1);
    for (const listener of mockAppState.listeners) listener('inactive');
    await advance(0);
    expect(mockBindMintedSession).toHaveBeenCalledTimes(1);
    mockAppState.currentState = 'active';
    for (const listener of mockAppState.listeners) listener('active');
    await advance(0);
    expect(mockBindMintedSession).toHaveBeenCalledTimes(2);
  });

  it('a new session clears the old retry timer', async () => {
    mockBindMintedSession.mockResolvedValueOnce('failed').mockResolvedValue('done');
    const mod = load();
    await mod.ensureBoundOnLaunch();
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    await mod.ensureBoundOnLaunch();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('gives up after the last retry with one warning event, no ids', async () => {
    mockBindMintedSession.mockResolvedValue('failed');
    await load().ensureBoundOnLaunch();
    for (const ms of [30_000, 120_000, 600_000, 1_800_000, 1_800_000, 1_800_000]) await advance(ms);
    expect(mockBindMintedSession).toHaveBeenCalledTimes(7);
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).toHaveBeenCalledWith('launch bind gave up', {
      level: 'warning',
      tags: { flow: 'bindSession', site: 'launch-retry', attempts: '7', after: 'failed' },
    });
  });
});
