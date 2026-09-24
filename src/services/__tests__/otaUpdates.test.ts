import {
  UPDATE_CHECK_INTERVAL_MS,
  checkAndFetchUpdate,
  createUpdateCheckRunner,
  isOTAEnabled,
  shouldThrottleCheck,
} from '../otaUpdates';

// `isEnabled` must be a getter: babel's `import * as` interop copies property
// descriptors into a cloned namespace object, so a plain boolean would be
// frozen at import time and mutations from tests would never be seen.
const mockState: { isEnabled: boolean; latestContext: Record<string, unknown> } = {
  isEnabled: false,
  latestContext: {},
};
const mockCheckForUpdateAsync = jest.fn();
const mockFetchUpdateAsync = jest.fn();
let mockStateListener: ((event: { context: Record<string, unknown> }) => void) | null = null;
const mockStateRemove = jest.fn();

jest.mock('expo-updates', () => ({
  get isEnabled() {
    return mockState.isEnabled;
  },
  get latestContext() {
    return mockState.latestContext;
  },
  channel: 'production',
  runtimeVersion: '349e1630',
  updateId: 'update-1',
  checkForUpdateAsync: (...args: unknown[]) => mockCheckForUpdateAsync(...args),
  fetchUpdateAsync: (...args: unknown[]) => mockFetchUpdateAsync(...args),
  addUpdatesStateChangeListener: (listener: (event: { context: Record<string, unknown> }) => void) => {
    mockStateListener = listener;
    return { remove: mockStateRemove };
  },
}));

let mockAppStateListener: ((state: string) => void) | null = null;
const mockAppStateRemove = jest.fn();
jest.mock('react-native', () => {
  const native = jest.requireActual('react-native');
  return Object.create(native, {
    AppState: {
      value: {
        addEventListener: (_event: string, listener: (state: string) => void) => {
          mockAppStateListener = listener;
          return { remove: mockAppStateRemove };
        },
      },
    },
  });
});
// Delegating to outer mocks, so the modules loaded by jest.isolateModules below share them.
const mockCaptureMessage = jest.fn();
const mockBreadcrumb = jest.fn();
const mockGetNetworkStateAsync = jest.fn();
let mockNetworkAvailable = true;
jest.mock('@sentry/react-native', () => ({ captureMessage: (...a: unknown[]) => mockCaptureMessage(...a) }));
jest.mock('../sentry', () => ({ addAppBreadcrumb: (...a: unknown[]) => mockBreadcrumb(...a) }));
jest.mock('../expoNetwork', () => ({
  loadExpoNetwork: () => (mockNetworkAvailable ? { getNetworkStateAsync: () => mockGetNetworkStateAsync() } : null),
}));

const Updates = {
  set isEnabled(value: boolean) {
    mockState.isEnabled = value;
  },
  checkForUpdateAsync: mockCheckForUpdateAsync,
  fetchUpdateAsync: mockFetchUpdateAsync,
};

afterEach(() => {
  mockState.isEnabled = false;
  mockState.latestContext = {};
  mockStateListener = null;
  mockAppStateListener = null;
  mockNetworkAvailable = true;
  jest.clearAllMocks();
});

describe('shouldThrottleCheck', () => {
  test('does not throttle when no check has happened yet', () => {
    expect(shouldThrottleCheck(null, 1_000_000)).toBe(false);
  });

  test('throttles within the interval', () => {
    expect(shouldThrottleCheck(0, UPDATE_CHECK_INTERVAL_MS - 1)).toBe(true);
  });

  test('allows a check once the interval has elapsed', () => {
    expect(shouldThrottleCheck(0, UPDATE_CHECK_INTERVAL_MS)).toBe(false);
  });

  test('respects a custom interval', () => {
    expect(shouldThrottleCheck(0, 5, 10)).toBe(true);
    expect(shouldThrottleCheck(0, 10, 10)).toBe(false);
  });

  test('does not throttle when the clock moves backwards', () => {
    expect(shouldThrottleCheck(1000, 999, 10)).toBe(false);
  });
});

describe('isOTAEnabled', () => {
  test('returns false in dev builds', () => {
    Updates.isEnabled = true;
    expect(isOTAEnabled(true)).toBe(false);
  });

  test('defaults to the compile-time __DEV__ flag', () => {
    Updates.isEnabled = true;
    // Jest always runs with __DEV__ = true, so the default must disable OTA.
    expect(isOTAEnabled()).toBe(false);
  });

  test('returns false when expo-updates is disabled', () => {
    Updates.isEnabled = false;
    expect(isOTAEnabled(false)).toBe(false);
  });

  test('returns true in production builds with updates enabled', () => {
    Updates.isEnabled = true;
    expect(isOTAEnabled(false)).toBe(true);
  });
});

describe('checkAndFetchUpdate', () => {
  test('returns disabled without touching the network when OTA is off', async () => {
    await expect(checkAndFetchUpdate(true)).resolves.toBe('disabled');
    expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  test('defaults to the compile-time __DEV__ flag', async () => {
    Updates.isEnabled = true;
    await expect(checkAndFetchUpdate()).resolves.toBe('disabled');
  });

  test('returns no-update when nothing is available', async () => {
    Updates.isEnabled = true;
    Updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false });
    await expect(checkAndFetchUpdate(false)).resolves.toBe('no-update');
    expect(Updates.fetchUpdateAsync).not.toHaveBeenCalled();
  });

  test('fetches when an update is available', async () => {
    Updates.isEnabled = true;
    Updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: true });
    Updates.fetchUpdateAsync.mockResolvedValue({});
    await expect(checkAndFetchUpdate(false)).resolves.toBe('fetched');
    expect(Updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
  });

  test('swallows check errors and reports error status', async () => {
    Updates.isEnabled = true;
    Updates.checkForUpdateAsync.mockRejectedValue(new Error('offline'));
    await expect(checkAndFetchUpdate(false)).resolves.toBe('error');
  });

  test('leaves a breadcrumb for a failed check, with the error message', async () => {
    Updates.isEnabled = true;
    Updates.checkForUpdateAsync.mockRejectedValue(new Error('offline'));
    await checkAndFetchUpdate(false);
    expect(mockBreadcrumb).toHaveBeenCalledWith('ota', 'OTA check or fetch failed', { error: 'offline' }, 'warning');
  });

  test('leaves a breadcrumb for a non-Error rejection too', async () => {
    Updates.isEnabled = true;
    Updates.checkForUpdateAsync.mockRejectedValue('ERR_UPDATES_CHECK');
    await checkAndFetchUpdate(false);
    expect(mockBreadcrumb).toHaveBeenCalledWith('ota', 'OTA check or fetch failed', { error: 'ERR_UPDATES_CHECK' }, 'warning');
  });

  test('swallows fetch errors and reports error status', async () => {
    Updates.isEnabled = true;
    Updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: true });
    Updates.fetchUpdateAsync.mockRejectedValue(new Error('download failed'));
    await expect(checkAndFetchUpdate(false)).resolves.toBe('error');
  });
});

describe('createUpdateCheckRunner', () => {
  test('throttles a second run inside the interval', async () => {
    const runner = createUpdateCheckRunner(1000);
    await expect(runner.run(0)).resolves.toBe('disabled'); // __DEV__ in jest
    await expect(runner.run(999)).resolves.toBe('throttled');
  });

  test('runs again once the interval has elapsed', async () => {
    const runner = createUpdateCheckRunner(1000);
    await runner.run(0);
    await expect(runner.run(1000)).resolves.toBe('disabled');
  });

  test('uses a single timestamp per run for throttle bookkeeping', async () => {
    const runner = createUpdateCheckRunner(1000);
    await runner.run(500);
    // 1499 is within 1000ms of the run timestamp (500), so it must throttle.
    await expect(runner.run(1499)).resolves.toBe('throttled');
    await expect(runner.run(1500)).resolves.toBe('disabled');
  });

  test('defaults the timestamp to the current time', async () => {
    const runner = createUpdateCheckRunner();
    await expect(runner.run()).resolves.toBe('disabled');
    await expect(runner.run()).resolves.toBe('throttled');
  });

  test('defaults the interval to UPDATE_CHECK_INTERVAL_MS', async () => {
    const runner = createUpdateCheckRunner();
    await runner.run(0);
    await expect(runner.run(UPDATE_CHECK_INTERVAL_MS - 1)).resolves.toBe('throttled');
    await expect(runner.run(UPDATE_CHECK_INTERVAL_MS)).resolves.toBe('disabled');
  });

  test('forwards isDev so the production path works through the runner', async () => {
    Updates.isEnabled = true;
    Updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: true });
    Updates.fetchUpdateAsync.mockResolvedValue({});
    const runner = createUpdateCheckRunner(1000, false);
    await expect(runner.run(0)).resolves.toBe('fetched');
    await expect(runner.run(500)).resolves.toBe('throttled');
    await expect(runner.run(1000)).resolves.toBe('fetched');
  });
});

describe('startOtaMonitoring', () => {
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const ONLINE = { isConnected: true, isInternetReachable: true };

  /** A fresh copy of the module, so each test starts as a new process with no prior start. */
  function freshStart(): (isDev?: boolean) => () => void {
    let start!: (isDev?: boolean) => () => void;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      start = require('../otaUpdates').startOtaMonitoring;
    });
    return start;
  }

  beforeEach(() => {
    mockGetNetworkStateAsync.mockResolvedValue(ONLINE);
  });

  test('does nothing when OTA is disabled', () => {
    const stop = freshStart()(false);
    expect(mockAppStateListener).toBeNull();
    expect(mockStateListener).toBeNull();
    stop();
  });

  test('defaults to the compile-time __DEV__ flag', () => {
    Updates.isEnabled = true;
    freshStart()(); // __DEV__ is true in jest
    expect(mockAppStateListener).toBeNull();
  });

  test('does not check on the first start in a process: the native launch check already has', async () => {
    Updates.isEnabled = true;
    freshStart()(false);
    await flush();
    expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  test('checks right away when the root layout remounts in a live process', async () => {
    Updates.isEnabled = true;
    Updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false });
    const start = freshStart();
    start(false)();
    start(false);
    await flush();
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  });

  test('checks when the app returns to the foreground, throttled', async () => {
    Updates.isEnabled = true;
    Updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false });
    freshStart()(false);
    mockAppStateListener?.('background');
    mockAppStateListener?.('active');
    mockAppStateListener?.('active');
    await flush();
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  });

  test('reports a launch-check failure that landed before it started, while online', async () => {
    Updates.isEnabled = true;
    mockState.latestContext = { checkError: { message: 'HTTP 503' } };
    freshStart()(false);
    await flush();
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).toHaveBeenCalledWith(
      'OTA update check failed',
      expect.objectContaining({
        level: 'warning',
        tags: expect.objectContaining({ phase: 'check', error_kind: 'http', channel: 'production', runtime_version: '349e1630' }),
        fingerprint: ['ota-update-failed', 'check', 'http'],
      }),
    );
  });

  test('leaves only a breadcrumb for a failure while the device is offline', async () => {
    Updates.isEnabled = true;
    mockGetNetworkStateAsync.mockResolvedValue({ isConnected: false, isInternetReachable: false });
    mockState.latestContext = { checkError: { message: 'The Internet connection appears to be offline.' } };
    freshStart()(false);
    await flush();
    expect(mockCaptureMessage).not.toHaveBeenCalled();
    expect(mockBreadcrumb).toHaveBeenCalledWith(
      'ota',
      'OTA update failed while offline',
      { phase: 'check', error: 'The Internet connection appears to be offline.' },
      'warning',
    );
  });

  test.each([
    ['expo-network is not in the build', () => { mockNetworkAvailable = false; }],
    ['the network read fails', () => { mockGetNetworkStateAsync.mockRejectedValue(new Error('no module')); }],
  ])('treats the device as online when %s', async (_label, arrange) => {
    Updates.isEnabled = true;
    arrange();
    mockState.latestContext = { downloadError: { message: 'Code signing verification failed' } };
    freshStart()(false);
    await flush();
    expect(mockCaptureMessage).toHaveBeenCalledWith(
      'OTA update download failed',
      expect.objectContaining({ fingerprint: ['ota-update-failed', 'download', 'other'] }),
    );
  });

  test('reports a failure once, and only breadcrumbs its rewording', async () => {
    Updates.isEnabled = true;
    freshStart()(false);
    mockStateListener?.({ context: { checkError: { message: 'Failed to download new update: Unable to resolve host' } } });
    mockStateListener?.({ context: { checkError: { message: 'Unable to resolve host' } } });
    mockStateListener?.({ context: { checkError: { message: 'Unable to resolve host' } } });
    await flush();
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
    expect(mockBreadcrumb).toHaveBeenCalledWith(
      'ota',
      'OTA update failure reworded',
      { phase: 'check', error: 'Unable to resolve host' },
      'warning',
    );
  });

  test('stops both listeners', () => {
    Updates.isEnabled = true;
    const stop = freshStart()(false);
    stop();
    expect(mockAppStateRemove).toHaveBeenCalledTimes(1);
    expect(mockStateRemove).toHaveBeenCalledTimes(1);
  });
});
