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
const mockState = { isEnabled: false };
const mockCheckForUpdateAsync = jest.fn();
const mockFetchUpdateAsync = jest.fn();

jest.mock('expo-updates', () => ({
  get isEnabled() {
    return mockState.isEnabled;
  },
  checkForUpdateAsync: (...args: unknown[]) => mockCheckForUpdateAsync(...args),
  fetchUpdateAsync: (...args: unknown[]) => mockFetchUpdateAsync(...args),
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
