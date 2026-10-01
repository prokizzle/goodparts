const mockCapture = jest.fn();
const mockIdentify = jest.fn();
const mockAlias = jest.fn();
const mockReset = jest.fn();
const mockGetDistinctId = jest.fn(() => 'anon-1');
const mockFlush = jest.fn(async () => {});
const mockSetPersistedProperty = jest.fn();
const mockPostHog = jest.fn(() => ({
  capture: mockCapture,
  identify: mockIdentify,
  alias: mockAlias,
  reset: mockReset,
  getDistinctId: mockGetDistinctId,
  flush: mockFlush,
  setPersistedProperty: mockSetPersistedProperty,
}));
// uid -> analytics id. PostHog must only ever see the right-hand side (GOO-867).
const mockResolveAnalyticsId = jest.fn(async (uid: string): Promise<string | null> => `analytics-of-${uid}`);
const mockClearAnalyticsIdentityCache = jest.fn();
jest.mock('../analyticsIdentity', () => ({
  resolveAnalyticsId: (uid: string) => mockResolveAnalyticsId(uid),
  clearAnalyticsIdentityCache: () => mockClearAnalyticsIdentityCache(),
}));
const testApiKey = 'test';

jest.mock('posthog-react-native', () => ({
  __esModule: true,
  default: mockPostHog,
}));

function loadModule(): typeof import('../posthog') {
  return require('../posthog');
}

beforeEach(() => {
  jest.resetModules();
  mockCapture.mockReset();
  mockIdentify.mockReset();
  mockAlias.mockReset();
  mockReset.mockReset();
  mockGetDistinctId.mockReset();
  mockGetDistinctId.mockReturnValue('anon-1');
  mockPostHog.mockClear();
  mockFlush.mockReset();
  mockFlush.mockResolvedValue(undefined);
  mockSetPersistedProperty.mockReset();
  mockResolveAnalyticsId.mockReset();
  mockResolveAnalyticsId.mockImplementation(async (uid: string) => `analytics-of-${uid}`);
  mockClearAnalyticsIdentityCache.mockReset();
  delete process.env.EXPO_PUBLIC_POSTHOG_API_KEY;
  delete process.env.EXPO_PUBLIC_POSTHOG_HOST;
  delete process.env.EXPO_PUBLIC_POSTHOG_PROJECT_ID;
});

describe('configurePostHog', () => {
  it('stays a no-op when analytics env vars are absent', async () => {
    const { configurePostHog, captureGoodPartsMetric } = loadModule();

    expect(configurePostHog({})).toBeNull();
    expect(captureGoodPartsMetric('app opened', { screen: 'home' })).toBe(false);
    expect(mockPostHog).not.toHaveBeenCalled();
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('constructs one PostHog client with replay disabled', async () => {
    const { configurePostHog } = loadModule();

    const first = configurePostHog({
      apiKey: 'phc_test_key',
      host: 'https://us.i.posthog.com',
    });
    const second = configurePostHog({
      apiKey: 'phc_test_key',
      host: 'https://us.i.posthog.com',
    });

    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(mockPostHog).toHaveBeenCalledTimes(1);
    expect(mockPostHog).toHaveBeenCalledWith('phc_test_key', {
      host: 'https://us.i.posthog.com',
      enableSessionReplay: false,
      captureAppLifecycleEvents: false,
      disableGeoip: true,
    });
  });

  it('can read its env contract from process.env when no argument is supplied', async () => {
    process.env.EXPO_PUBLIC_POSTHOG_API_KEY = 'phc_env_key';
    process.env.EXPO_PUBLIC_POSTHOG_HOST = 'https://eu.i.posthog.com';
    process.env.EXPO_PUBLIC_POSTHOG_PROJECT_ID = 'goodparts-project';

    const { configurePostHog } = loadModule();

    expect(configurePostHog()).not.toBeNull();
    expect(mockPostHog).toHaveBeenCalledWith('phc_env_key', {
      host: 'https://eu.i.posthog.com',
      enableSessionReplay: false,
      captureAppLifecycleEvents: false,
      disableGeoip: true,
    });
  });
});

describe('captureGoodPartsMetric', () => {
  it('captures only fixed event names and only the allowed properties for that event', async () => {
    const { configurePostHog, captureGoodPartsMetric } = loadModule();
    configurePostHog({
      apiKey: 'phc_test_key',
      host: 'https://us.i.posthog.com',
    });

    expect(
      captureGoodPartsMetric('app_opened', {
        source: 'cold_start',
        isSignedIn: false,
      }),
    ).toBe(true);

    expect(mockCapture).toHaveBeenCalledWith('app_opened', {
      source: 'cold_start',
      isSignedIn: false,
    });
  });

  it('refuses forbidden content-bearing properties instead of sending them', async () => {
    const { configurePostHog, captureGoodPartsMetric } = loadModule();
    configurePostHog({
      apiKey: 'phc_test_key',
      host: 'https://us.i.posthog.com',
    });

    expect(
      captureGoodPartsMetric('paywall_viewed', {
        source: 'settings',
        transcript: 'private words',
      } as never),
    ).toBe(false);

    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('passes undefined when a metric has no safe properties', async () => {
    const { configurePostHog, captureGoodPartsMetric } = loadModule();
    configurePostHog({
      apiKey: 'phc_test_key',
      host: 'https://us.i.posthog.com',
    });

    expect(captureGoodPartsMetric('app_opened')).toBe(true);
    expect(mockCapture).toHaveBeenCalledWith('app_opened', undefined);
  });

  it('rejects caller-controlled event names', async () => {
    const { configurePostHog, captureGoodPartsMetric } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });

    expect(captureGoodPartsMetric('private journal text')).toBe(false);
    expect(mockCapture).not.toHaveBeenCalled();
  });
});

describe('syncGoodPartsPostHogUser', () => {
  function configured(): typeof import('../posthog') {
    const mod = loadModule();
    mod.configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });
    return mod;
  }

  it('stays a no-op when PostHog never configured', async () => {
    const { syncGoodPartsPostHogUser } = loadModule();

    expect(syncGoodPartsPostHogUser('user-1')).toBe(false);
    expect(mockResolveAnalyticsId).not.toHaveBeenCalled();
    expect(mockAlias).not.toHaveBeenCalled();
    expect(mockIdentify).not.toHaveBeenCalled();
    expect(mockReset).not.toHaveBeenCalled();
  });

  it('identifies with the analytics id, never the uid, when the user changes without claim provenance', async () => {
    const { syncGoodPartsPostHogUser, postHogIdentitySettled } = configured();

    expect(syncGoodPartsPostHogUser('user-1')).toBe(true);
    await postHogIdentitySettled();

    expect(mockResolveAnalyticsId).toHaveBeenCalledWith('user-1');
    expect(mockAlias).not.toHaveBeenCalled();
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockIdentify).toHaveBeenCalledWith('analytics-of-user-1');
    expect(JSON.stringify([mockIdentify.mock.calls, mockAlias.mock.calls])).not.toContain('"user-1"');
  });

  it('aliases the analytics id only when the caller confirms an anonymous claim', async () => {
    const { syncGoodPartsPostHogUser, postHogIdentitySettled } = configured();

    expect(syncGoodPartsPostHogUser('user-1', true)).toBe(true);
    await postHogIdentitySettled();

    expect(mockAlias).toHaveBeenCalledWith('analytics-of-user-1');
    expect(mockIdentify).toHaveBeenCalledWith('analytics-of-user-1');
    expect(mockReset).not.toHaveBeenCalled();
    expect(mockAlias.mock.invocationCallOrder[0]).toBeLessThan(mockIdentify.mock.invocationCallOrder[0]);
  });

  it('stays on the anonymous id when the analytics id cannot be resolved', async () => {
    mockResolveAnalyticsId.mockResolvedValue(null);
    const { syncGoodPartsPostHogUser, postHogIdentitySettled } = configured();

    expect(syncGoodPartsPostHogUser('user-1', true)).toBe(true);
    await postHogIdentitySettled();

    expect(mockIdentify).not.toHaveBeenCalled();
    expect(mockAlias).not.toHaveBeenCalled();
    expect(mockReset).not.toHaveBeenCalled();
  });

  it('applies queued identity changes in the order they were asked for', async () => {
    let releaseFirst: (id: string) => void = () => {};
    mockResolveAnalyticsId
      .mockImplementationOnce(() => new Promise<string>((resolve) => { releaseFirst = resolve; }))
      .mockImplementationOnce(async () => 'analytics-of-user-2');
    const { syncGoodPartsPostHogUser, postHogIdentitySettled } = configured();

    syncGoodPartsPostHogUser('user-1', true);
    syncGoodPartsPostHogUser('user-2', true);
    await Promise.resolve();
    releaseFirst('analytics-of-user-1');
    await postHogIdentitySettled();

    expect(mockAlias.mock.calls).toEqual([['analytics-of-user-1'], ['analytics-of-user-2']]);
  });

  it('drops a lookup that resolves after a reset, so a departed account is not re-identified', async () => {
    let release: (id: string) => void = () => {};
    mockResolveAnalyticsId.mockImplementationOnce(
      () => new Promise<string>((resolve) => { release = resolve; }),
    );
    const { syncGoodPartsPostHogUser, postHogIdentitySettled } = configured();

    syncGoodPartsPostHogUser('user-1');
    await Promise.resolve();
    expect(syncGoodPartsPostHogUser(null)).toBe(true);
    release('analytics-of-user-1');
    await postHogIdentitySettled();

    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockIdentify).not.toHaveBeenCalled();
  });

  it('resets the SDK identity on logout', async () => {
    const { syncGoodPartsPostHogUser } = configured();

    expect(syncGoodPartsPostHogUser(null)).toBe(true);
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockAlias).not.toHaveBeenCalled();
    expect(mockIdentify).not.toHaveBeenCalled();
  });

  it('fails closed if the identity sync throws inside the SDK wrapper', async () => {
    const { syncGoodPartsPostHogUser } = configured();
    mockReset.mockImplementationOnce(() => {
      throw new Error('reset blew up');
    });

    expect(syncGoodPartsPostHogUser(null)).toBe(false);
  });

  it('swallows an SDK throw during a queued identify', async () => {
    mockIdentify.mockImplementationOnce(() => {
      throw new Error('identify blew up');
    });
    const { syncGoodPartsPostHogUser, postHogIdentitySettled } = configured();

    expect(syncGoodPartsPostHogUser('user-1')).toBe(true);
    await expect(postHogIdentitySettled()).resolves.toBeUndefined();
  });
});

describe('flushAndResetPostHog', () => {
  it('flushes, then resets and forgets every analytics mapping', async () => {
    const { configurePostHog, flushAndResetPostHog } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });

    await flushAndResetPostHog();

    expect(mockFlush).toHaveBeenCalledTimes(1);
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockFlush.mock.invocationCallOrder[0]).toBeLessThan(mockReset.mock.invocationCallOrder[0]);
    expect(mockClearAnalyticsIdentityCache).toHaveBeenCalledTimes(1);
  });

  it('drops the persisted send queues that reset() keeps, after the flush', async () => {
    const { configurePostHog, flushAndResetPostHog } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });

    await flushAndResetPostHog();

    const cleared = mockSetPersistedProperty.mock.calls.map(([key, value]) => [key, value]);
    expect(cleared).toEqual([
      ['queue', null],
      ['ai_queue', null],
      ['ai_capture_queue', null],
      ['logs_queue', null],
    ]);
    expect(mockFlush.mock.invocationCallOrder[0]).toBeLessThan(
      mockSetPersistedProperty.mock.invocationCallOrder[0],
    );
  });

  it('still resets when the flush fails', async () => {
    mockFlush.mockRejectedValueOnce(new Error('offline'));
    const { configurePostHog, flushAndResetPostHog } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });

    await expect(flushAndResetPostHog()).resolves.toBeUndefined();
    expect(mockReset).toHaveBeenCalledTimes(1);
  });

  it('does not wait on a flush that hangs', async () => {
    jest.useFakeTimers();
    try {
      mockFlush.mockImplementationOnce(() => new Promise<void>(() => {}));
      const { configurePostHog, flushAndResetPostHog, POSTHOG_FLUSH_TIMEOUT_MS } = loadModule();
      configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });

      const done = flushAndResetPostHog();
      await jest.advanceTimersByTimeAsync(POSTHOG_FLUSH_TIMEOUT_MS);
      await done;
      expect(mockReset).toHaveBeenCalledTimes(1);
      // The batch the hung flush never sent must not survive to the next flush.
      expect(mockSetPersistedProperty).toHaveBeenCalledWith('queue', null);
    } finally {
      jest.useRealTimers();
    }
  });

  it('drops an identify whose lookup lands while the pre-deletion flush is in flight', async () => {
    let release: (id: string) => void = () => {};
    mockResolveAnalyticsId.mockImplementationOnce(
      () => new Promise<string>((resolve) => { release = resolve; }),
    );
    let finishFlush: () => void = () => {};
    mockFlush.mockImplementationOnce(() => new Promise<void>((resolve) => { finishFlush = resolve; }));
    const { configurePostHog, syncGoodPartsPostHogUser, flushAndResetPostHog, postHogIdentitySettled } =
      loadModule();
    configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });

    syncGoodPartsPostHogUser('user-1');
    await Promise.resolve();
    const done = flushAndResetPostHog();
    release('analytics-of-user-1');
    await postHogIdentitySettled();
    finishFlush();
    await done;

    // An identify enqueued after the flush snapshotted its batch would miss it and outlive reset().
    expect(mockIdentify).not.toHaveBeenCalled();
  });

  it('is a no-op beyond clearing the cache when PostHog never configured', async () => {
    const { flushAndResetPostHog } = loadModule();

    await flushAndResetPostHog();

    expect(mockFlush).not.toHaveBeenCalled();
    expect(mockReset).not.toHaveBeenCalled();
    expect(mockClearAnalyticsIdentityCache).toHaveBeenCalledTimes(1);
  });
});
