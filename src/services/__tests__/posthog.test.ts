const mockCapture = jest.fn();
const mockIdentify = jest.fn();
const mockAlias = jest.fn();
const mockReset = jest.fn();
const mockGetDistinctId = jest.fn(() => 'anon-1');
const mockFlush = jest.fn(async () => {});
const mockOptIn = jest.fn(async () => {});
const mockOptOut = jest.fn(async () => {});
const mockSetPersistedProperty = jest.fn();
const mockReady = jest.fn(async () => {});
const mockPostHog = jest.fn(() => ({
  capture: mockCapture,
  identify: mockIdentify,
  alias: mockAlias,
  reset: mockReset,
  getDistinctId: mockGetDistinctId,
  flush: mockFlush,
  optIn: mockOptIn,
  optOut: mockOptOut,
  setPersistedProperty: mockSetPersistedProperty,
  ready: mockReady,
}));
// uid -> analytics id. PostHog must only ever see the right-hand side (GOO-867).
const mockResolveAnalyticsId = jest.fn(async (uid: string): Promise<string | null> => `analytics-of-${uid}`);
const mockClearAnalyticsIdentityCache = jest.fn();
jest.mock('../analyticsIdentity', () => ({
  resolveAnalyticsId: (uid: string) => mockResolveAnalyticsId(uid),
  clearAnalyticsIdentityCache: () => mockClearAnalyticsIdentityCache(),
}));
const mockTestLab = jest.fn(() => false);
jest.mock('../testLab', () => ({ runsOnTestLab: () => mockTestLab() }));
const testApiKey = 'test';
const HOST = 'https://us.i.posthog.com';

jest.mock('posthog-react-native', () => ({
  __esModule: true,
  default: mockPostHog,
}));

function loadModule(): typeof import('../posthog') {
  return require('../posthog');
}

/** Configured, consent granted, and the identify for `uid` landed: captures are open. */
async function open(uid = 'user-1'): Promise<typeof import('../posthog')> {
  const mod = loadModule();
  mod.configurePostHog({ apiKey: testApiKey, host: HOST });
  mod.syncGoodPartsPostHogUser(uid);
  mod.applyAnalyticsConsent('granted');
  await mod.postHogIdentitySettled();
  return mod;
}

const ALL_MOCKS = [
  mockCapture, mockIdentify, mockAlias, mockReset, mockFlush, mockOptIn, mockOptOut, mockSetPersistedProperty,
  mockClearAnalyticsIdentityCache, mockReady,
];

beforeEach(() => {
  jest.resetModules();
  for (const mock of ALL_MOCKS) mock.mockReset();
  mockFlush.mockResolvedValue(undefined);
  mockOptIn.mockResolvedValue(undefined);
  mockOptOut.mockResolvedValue(undefined);
  mockReady.mockResolvedValue(undefined);
  mockGetDistinctId.mockReset();
  mockGetDistinctId.mockReturnValue('anon-1');
  mockPostHog.mockClear();
  mockResolveAnalyticsId.mockReset();
  mockResolveAnalyticsId.mockImplementation(async (uid: string) => `analytics-of-${uid}`);
  delete process.env.EXPO_PUBLIC_POSTHOG_API_KEY;
  delete process.env.EXPO_PUBLIC_POSTHOG_HOST;
  delete process.env.EXPO_PUBLIC_POSTHOG_PROJECT_ID;
});

describe('configurePostHog', () => {
  it('stays a no-op when analytics env vars are absent, even with consent', async () => {
    const { configurePostHog, applyAnalyticsConsent, captureGoodPartsMetric } = loadModule();

    expect(configurePostHog({})).toBe(false);
    applyAnalyticsConsent('granted');
    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(false);
    expect(mockPostHog).not.toHaveBeenCalled();
  });

  it('builds no client at cold start: there is no consent yet', () => {
    const { configurePostHog } = loadModule();

    expect(configurePostHog({ apiKey: 'phc_test_key', host: HOST })).toBe(true);
    expect(configurePostHog({ apiKey: 'other', host: HOST })).toBe(true);
    expect(mockPostHog).not.toHaveBeenCalled();
  });

  it('builds one client, with the gated options, once consent is granted', () => {
    const { configurePostHog, applyAnalyticsConsent } = loadModule();
    configurePostHog({ apiKey: 'phc_test_key', host: HOST });

    applyAnalyticsConsent('granted');
    applyAnalyticsConsent('withdrawn');
    applyAnalyticsConsent('granted');

    expect(mockPostHog).toHaveBeenCalledTimes(1);
    expect(mockPostHog).toHaveBeenCalledWith(
      'phc_test_key',
      expect.objectContaining({
        host: HOST,
        enableSessionReplay: false,
        captureAppLifecycleEvents: false,
        disableGeoip: true,
        defaultOptIn: false,
        personProfiles: 'identified_only',
      }),
    );
  });

  it('can read its env contract from process.env when no argument is supplied', () => {
    process.env.EXPO_PUBLIC_POSTHOG_API_KEY = 'phc_env_key';
    process.env.EXPO_PUBLIC_POSTHOG_HOST = 'https://eu.i.posthog.com';
    process.env.EXPO_PUBLIC_POSTHOG_PROJECT_ID = 'goodparts-project';
    const { configurePostHog, applyAnalyticsConsent } = loadModule();

    expect(configurePostHog()).toBe(true);
    applyAnalyticsConsent('granted');
    expect(mockPostHog).toHaveBeenCalledWith('phc_env_key', expect.objectContaining({ host: 'https://eu.i.posthog.com' }));
  });
});

// goodparts-p71g: Play's pre-launch robots on Firebase Test Lab are not people.
describe('on a Test Lab device', () => {
  afterEach(() => mockTestLab.mockReturnValue(false));

  it('builds no client and captures nothing, even with consent', async () => {
    mockTestLab.mockReturnValue(true);
    const { configurePostHog, applyAnalyticsConsent, syncGoodPartsPostHogUser, captureGoodPartsMetric, postHogIdentitySettled } =
      loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });

    syncGoodPartsPostHogUser('user-1');
    applyAnalyticsConsent('granted');
    await postHogIdentitySettled();

    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(false);
    expect(mockPostHog).not.toHaveBeenCalled();
  });
});

describe('the consent gate', () => {
  it('none: no client, no capture, no network', async () => {
    const { configurePostHog, applyAnalyticsConsent, syncGoodPartsPostHogUser, captureGoodPartsMetric, postHogIdentitySettled } =
      loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });

    applyAnalyticsConsent('none');
    // Nothing to fail: the uid is remembered for a later grant.
    expect(syncGoodPartsPostHogUser('user-1')).toBe(true);
    await postHogIdentitySettled();

    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(false);
    expect(mockPostHog).not.toHaveBeenCalled();
    expect(mockResolveAnalyticsId).not.toHaveBeenCalled();
  });

  it('granted: opts in, then identifies the account the provider asked for', async () => {
    const { captureGoodPartsMetric } = await open('user-1');

    expect(mockOptIn).toHaveBeenCalled();
    expect(mockIdentify).toHaveBeenCalledWith('analytics-of-user-1');
    expect(mockOptIn.mock.invocationCallOrder[0]).toBeLessThan(mockIdentify.mock.invocationCallOrder[0]);
    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(true);
    expect(mockCapture).toHaveBeenCalledWith('app_opened', { source: 'cold_start' });
  });

  it('opts back in after the reset an identify does, which clears the SDK’s opt-in', async () => {
    await open('user-1');

    // reset(), then optIn() again, then identify(): the SDK would drop the identify if opted out.
    const resetAt = mockReset.mock.invocationCallOrder[0];
    const identifyAt = mockIdentify.mock.invocationCallOrder[0];
    expect(mockOptIn.mock.invocationCallOrder.some((at) => at > resetAt && at < identifyAt)).toBe(true);
  });

  it('withdrawn: opts out, resets, drops the persisted queues, and captures nothing after', async () => {
    const { applyAnalyticsConsent, captureGoodPartsMetric } = await open('user-1');
    mockReset.mockClear();
    mockCapture.mockClear();

    applyAnalyticsConsent('withdrawn');

    expect(mockOptOut).toHaveBeenCalled();
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockOptOut.mock.invocationCallOrder[0]).toBeLessThan(mockReset.mock.invocationCallOrder[0]);
    expect(mockSetPersistedProperty.mock.calls).toEqual([
      ['queue', null],
      ['ai_queue', null],
      ['ai_capture_queue', null],
      ['logs_queue', null],
    ]);
    expect(captureGoodPartsMetric('app_opened', { source: 'resume' })).toBe(false);
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it.each(['withdrawn', 'declined'] as const)(
    '%s with no client yet: builds one opted out only to empty what an earlier process left',
    async (state) => {
      let loaded: () => void = () => {};
      mockReady.mockImplementationOnce(() => new Promise<void>((resolve) => { loaded = resolve; }));
      const { configurePostHog, applyAnalyticsConsent, syncGoodPartsPostHogUser, postHogIdentitySettled, captureGoodPartsMetric } =
        loadModule();
      configurePostHog({ apiKey: testApiKey, host: HOST });
      syncGoodPartsPostHogUser('user-1');

      applyAnalyticsConsent(state);
      expect(mockPostHog).toHaveBeenCalledTimes(1);
      expect(mockOptOut).toHaveBeenCalled();
      await Promise.resolve();
      // Not before the SDK has loaded its storage: the load would write the queue back.
      expect(mockSetPersistedProperty).not.toHaveBeenCalled();

      loaded();
      await postHogIdentitySettled();
      expect(mockSetPersistedProperty.mock.calls).toEqual([
        ['queue', null],
        ['ai_queue', null],
        ['ai_capture_queue', null],
        ['logs_queue', null],
      ]);
      expect(mockReset).toHaveBeenCalledTimes(1);
      expect(mockOptOut.mock.invocationCallOrder[0]).toBeLessThan(mockReset.mock.invocationCallOrder[0]);
      expect(mockResolveAnalyticsId).not.toHaveBeenCalled();
      expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(false);
    },
  );

  it('a grant after a client-less withdrawal identifies only once the persisted queue is empty', async () => {
    const { configurePostHog, applyAnalyticsConsent, syncGoodPartsPostHogUser, postHogIdentitySettled } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });
    syncGoodPartsPostHogUser('user-1');

    applyAnalyticsConsent('withdrawn');
    applyAnalyticsConsent('granted');
    await postHogIdentitySettled();

    expect(mockPostHog).toHaveBeenCalledTimes(1);
    expect(mockIdentify).toHaveBeenCalledWith('analytics-of-user-1');
    expect(mockSetPersistedProperty.mock.invocationCallOrder[0]).toBeLessThan(mockIdentify.mock.invocationCallOrder[0]);
  });

  it('a client-less withdrawal swallows a storage load that fails', async () => {
    mockReady.mockRejectedValueOnce(new Error('storage unreadable'));
    const { configurePostHog, applyAnalyticsConsent, postHogIdentitySettled } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });

    applyAnalyticsConsent('withdrawn');
    await expect(postHogIdentitySettled()).resolves.toBeUndefined();
    expect(mockSetPersistedProperty).not.toHaveBeenCalled();
  });

  it('a client-less withdrawal does nothing when PostHog is not configured', () => {
    const { configurePostHog, applyAnalyticsConsent } = loadModule();
    configurePostHog({});

    applyAnalyticsConsent('withdrawn');
    expect(mockPostHog).not.toHaveBeenCalled();
  });

  it('a transient none (unreadable ledger) pauses: opts out, keeps the identity and the queue', async () => {
    const { applyAnalyticsConsent, captureGoodPartsMetric, postHogIdentitySettled } = await open('user-1');
    mockReset.mockClear();
    mockIdentify.mockClear();

    applyAnalyticsConsent('none', { account: 'user-1', transient: true });

    expect(mockOptOut).toHaveBeenCalled();
    expect(mockReset).not.toHaveBeenCalled();
    expect(mockSetPersistedProperty).not.toHaveBeenCalled();
    expect(captureGoodPartsMetric('app_opened', { source: 'resume' })).toBe(false);

    mockGetDistinctId.mockReturnValue('analytics-of-user-1');
    applyAnalyticsConsent('granted', { account: 'user-1', transient: false });
    await postHogIdentitySettled();
    expect(mockReset).not.toHaveBeenCalled();
    expect(captureGoodPartsMetric('app_opened', { source: 'resume' })).toBe(true);
  });

  it('a transient none with no client does nothing', () => {
    const { configurePostHog, applyAnalyticsConsent } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });

    applyAnalyticsConsent('none', { account: 'user-1', transient: true });
    expect(mockPostHog).not.toHaveBeenCalled();
  });

  it('builds its client when a grant beats the configure call, from the process env', async () => {
    process.env.EXPO_PUBLIC_POSTHOG_API_KEY = 'phc_env_key';
    process.env.EXPO_PUBLIC_POSTHOG_HOST = HOST;
    const { applyAnalyticsConsent, syncGoodPartsPostHogUser, postHogIdentitySettled, captureGoodPartsMetric } = loadModule();
    syncGoodPartsPostHogUser('user-1');

    applyAnalyticsConsent('granted');
    await postHogIdentitySettled();

    expect(mockPostHog).toHaveBeenCalledWith('phc_env_key', expect.objectContaining({ host: HOST }));
    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(true);
  });

  it('never identifies one account under another account’s consent', async () => {
    const { configurePostHog, applyAnalyticsConsent, syncGoodPartsPostHogUser, postHogIdentitySettled, captureGoodPartsMetric } =
      loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });
    syncGoodPartsPostHogUser('user-a');

    // Account B's ledger granted before the provider moved PostHog to B.
    applyAnalyticsConsent('granted', { account: 'user-b', transient: false });
    await postHogIdentitySettled();
    expect(mockResolveAnalyticsId).not.toHaveBeenCalled();
    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(false);

    syncGoodPartsPostHogUser('user-b');
    await postHogIdentitySettled();
    expect(mockIdentify.mock.calls).toEqual([['analytics-of-user-b']]);
    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(true);
  });

  it('drops an identify whose lookup lands after consent moved to another account', async () => {
    let release: (id: string) => void = () => {};
    mockResolveAnalyticsId.mockImplementationOnce(() => new Promise<string>((resolve) => { release = resolve; }));
    const { configurePostHog, applyAnalyticsConsent, syncGoodPartsPostHogUser, postHogIdentitySettled } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });
    applyAnalyticsConsent('granted', { account: 'user-a', transient: false });
    syncGoodPartsPostHogUser('user-a');
    await Promise.resolve();
    applyAnalyticsConsent('granted', { account: 'user-b', transient: false });
    release('analytics-of-user-a');
    await postHogIdentitySettled();

    expect(mockIdentify).not.toHaveBeenCalled();
  });

  it('announces each time captures open, to every listener still subscribed', async () => {
    const { configurePostHog, applyAnalyticsConsent, syncGoodPartsPostHogUser, postHogIdentitySettled, onPostHogCaptureOpen, isPostHogCaptureOpen } =
      loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });
    const heard: boolean[] = [];
    onPostHogCaptureOpen(() => {
      throw new Error('a broken listener');
    });
    const stop = onPostHogCaptureOpen(() => heard.push(isPostHogCaptureOpen()));

    syncGoodPartsPostHogUser('user-1');
    applyAnalyticsConsent('granted');
    expect(isPostHogCaptureOpen()).toBe(false);
    await postHogIdentitySettled();
    expect(heard).toEqual([true]);

    stop();
    syncGoodPartsPostHogUser('user-2');
    await postHogIdentitySettled();
    expect(heard).toEqual([true]);
  });

  it('re-grant: opts in and identifies again', async () => {
    const { applyAnalyticsConsent, postHogIdentitySettled, captureGoodPartsMetric } = await open('user-1');
    applyAnalyticsConsent('withdrawn');
    mockIdentify.mockClear();
    mockOptIn.mockClear();

    applyAnalyticsConsent('granted');
    await postHogIdentitySettled();

    expect(mockOptIn).toHaveBeenCalled();
    expect(mockIdentify).toHaveBeenCalledWith('analytics-of-user-1');
    expect(captureGoodPartsMetric('onboarding_completed', {})).toBe(true);
  });

  it('captures nothing before the identify lands, so nothing goes out under the anonymous id', async () => {
    let release: (id: string) => void = () => {};
    mockResolveAnalyticsId.mockImplementationOnce(() => new Promise<string>((resolve) => { release = resolve; }));
    const { configurePostHog, syncGoodPartsPostHogUser, applyAnalyticsConsent, captureGoodPartsMetric, postHogIdentitySettled } =
      loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });
    syncGoodPartsPostHogUser('user-1');
    applyAnalyticsConsent('granted');

    await Promise.resolve();
    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(false);
    release('analytics-of-user-1');
    await postHogIdentitySettled();
    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(true);
  });

  it('stays closed when the analytics id cannot be resolved', async () => {
    mockResolveAnalyticsId.mockResolvedValue(null);
    const { captureGoodPartsMetric } = await open('user-1');

    expect(mockIdentify).not.toHaveBeenCalled();
    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(false);
  });

  it('stays closed with consent but no account to identify', () => {
    const { configurePostHog, applyAnalyticsConsent, captureGoodPartsMetric } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });
    applyAnalyticsConsent('granted');

    expect(mockResolveAnalyticsId).not.toHaveBeenCalled();
    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(false);
  });

  it('drops an identify whose lookup lands after consent was withdrawn', async () => {
    let release: (id: string) => void = () => {};
    mockResolveAnalyticsId.mockImplementationOnce(() => new Promise<string>((resolve) => { release = resolve; }));
    const { configurePostHog, syncGoodPartsPostHogUser, applyAnalyticsConsent, postHogIdentitySettled } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });
    syncGoodPartsPostHogUser('user-1');
    applyAnalyticsConsent('granted');
    await Promise.resolve();
    applyAnalyticsConsent('withdrawn');
    release('analytics-of-user-1');
    await postHogIdentitySettled();

    expect(mockIdentify).not.toHaveBeenCalled();
  });

  it('survives an SDK that throws on opt in or opt out', async () => {
    mockOptIn.mockImplementation(() => { throw new Error('opt in blew up'); });
    mockOptOut.mockRejectedValue(new Error('opt out rejected'));
    const { applyAnalyticsConsent } = await open('user-1');

    expect(() => applyAnalyticsConsent('withdrawn')).not.toThrow();
  });
});

describe('captureGoodPartsMetric', () => {
  it('captures only the allowed properties for the event', async () => {
    const { captureGoodPartsMetric } = await open();

    expect(captureGoodPartsMetric('paywall_viewed', { source: 'settings', extra: 'dropped' })).toBe(true);
    expect(mockCapture).toHaveBeenCalledWith('paywall_viewed', { source: 'settings' });
  });

  it('refuses forbidden content-bearing properties instead of sending them', async () => {
    const { captureGoodPartsMetric } = await open();

    expect(captureGoodPartsMetric('paywall_viewed', { source: 'settings', transcript: 'private words' } as never)).toBe(false);
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('passes undefined when a metric has no safe properties', async () => {
    const { captureGoodPartsMetric } = await open();

    expect(captureGoodPartsMetric('app_opened')).toBe(true);
    expect(mockCapture).toHaveBeenCalledWith('app_opened', undefined);
  });

  it('rejects caller-controlled event names', async () => {
    const { captureGoodPartsMetric } = await open();

    expect(captureGoodPartsMetric('private journal text')).toBe(false);
    expect(mockCapture).not.toHaveBeenCalled();
  });
});

describe('syncGoodPartsPostHogUser', () => {
  // True, not false: with no client nothing was captured under any id, so a reset has nothing to
  // fail at. A false here would make the provider skip a later claim's alias for no reason.
  it('reports success with no client, touching nothing, when PostHog never configured', () => {
    const { syncGoodPartsPostHogUser } = loadModule();

    expect(syncGoodPartsPostHogUser('user-1')).toBe(true);
    expect(syncGoodPartsPostHogUser(null)).toBe(true);
    expect(mockResolveAnalyticsId).not.toHaveBeenCalled();
    expect(mockReset).not.toHaveBeenCalled();
  });

  it('identifies with the analytics id, never the uid', async () => {
    await open('user-1');

    expect(mockResolveAnalyticsId).toHaveBeenCalledWith('user-1');
    expect(mockAlias).not.toHaveBeenCalled();
    expect(mockIdentify).toHaveBeenCalledWith('analytics-of-user-1');
    expect(JSON.stringify([mockIdentify.mock.calls, mockAlias.mock.calls])).not.toContain('"user-1"');
  });

  it('aliases the analytics id only when the caller confirms an anonymous claim', async () => {
    const { syncGoodPartsPostHogUser, postHogIdentitySettled } = await open('user-1');
    mockReset.mockClear();
    mockGetDistinctId.mockReturnValue('analytics-of-user-1');

    expect(syncGoodPartsPostHogUser('user-2', true)).toBe(true);
    await postHogIdentitySettled();

    expect(mockAlias).toHaveBeenCalledWith('analytics-of-user-2');
    expect(mockReset).not.toHaveBeenCalled();
  });

  it('records a new account while consent is withdrawn, and identifies it on re-grant', async () => {
    const { applyAnalyticsConsent, syncGoodPartsPostHogUser, postHogIdentitySettled } = await open('user-1');
    applyAnalyticsConsent('withdrawn');
    mockResolveAnalyticsId.mockClear();

    expect(syncGoodPartsPostHogUser('user-2')).toBe(true);
    await postHogIdentitySettled();
    expect(mockResolveAnalyticsId).not.toHaveBeenCalled();

    applyAnalyticsConsent('granted');
    await postHogIdentitySettled();
    expect(mockIdentify).toHaveBeenLastCalledWith('analytics-of-user-2');
  });

  it('applies queued identity changes in the order they were asked for', async () => {
    const { syncGoodPartsPostHogUser, postHogIdentitySettled } = await open('user-0');
    let releaseFirst: (id: string) => void = () => {};
    mockResolveAnalyticsId
      .mockImplementationOnce(() => new Promise<string>((resolve) => { releaseFirst = resolve; }))
      .mockImplementationOnce(async () => 'analytics-of-user-2');
    mockGetDistinctId.mockReturnValue('anon-2');

    syncGoodPartsPostHogUser('user-1', true);
    syncGoodPartsPostHogUser('user-2', true);
    await Promise.resolve();
    releaseFirst('analytics-of-user-1');
    await postHogIdentitySettled();

    expect(mockAlias.mock.calls).toEqual([['analytics-of-user-1'], ['analytics-of-user-2']]);
  });

  it('closes captures and resets on logout, then opts back in for the next account', async () => {
    const { syncGoodPartsPostHogUser, captureGoodPartsMetric } = await open('user-1');
    mockReset.mockClear();
    mockOptIn.mockClear();

    expect(syncGoodPartsPostHogUser(null)).toBe(true);
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockOptIn).toHaveBeenCalled();
    expect(captureGoodPartsMetric('app_opened', { source: 'resume' })).toBe(false);
  });

  it('drops a lookup that resolves after a reset, so a departed account is not re-identified', async () => {
    const { syncGoodPartsPostHogUser, postHogIdentitySettled } = await open('user-0');
    mockIdentify.mockClear();
    let release: (id: string) => void = () => {};
    mockResolveAnalyticsId.mockImplementationOnce(() => new Promise<string>((resolve) => { release = resolve; }));

    syncGoodPartsPostHogUser('user-1');
    await Promise.resolve();
    expect(syncGoodPartsPostHogUser(null)).toBe(true);
    release('analytics-of-user-1');
    await postHogIdentitySettled();

    expect(mockIdentify).not.toHaveBeenCalled();
  });

  it('fails closed if the identity reset throws inside the SDK wrapper', async () => {
    const { syncGoodPartsPostHogUser } = await open();
    mockReset.mockImplementationOnce(() => {
      throw new Error('reset blew up');
    });

    expect(syncGoodPartsPostHogUser(null)).toBe(false);
  });

  it('swallows an SDK throw during a queued identify, and stays closed', async () => {
    mockIdentify.mockImplementationOnce(() => {
      throw new Error('identify blew up');
    });
    const { captureGoodPartsMetric } = await open();

    expect(captureGoodPartsMetric('app_opened', { source: 'cold_start' })).toBe(false);
  });
});

describe('flushAndResetPostHog', () => {
  it('flushes, then resets, drops the queues and forgets every analytics mapping', async () => {
    const { flushAndResetPostHog, captureGoodPartsMetric } = await open();
    mockReset.mockClear();

    await flushAndResetPostHog();

    expect(mockFlush).toHaveBeenCalledTimes(1);
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockFlush.mock.invocationCallOrder[0]).toBeLessThan(mockReset.mock.invocationCallOrder[0]);
    expect(mockSetPersistedProperty).toHaveBeenCalledWith('queue', null);
    expect(mockFlush.mock.invocationCallOrder[0]).toBeLessThan(mockSetPersistedProperty.mock.invocationCallOrder[0]);
    expect(mockClearAnalyticsIdentityCache).toHaveBeenCalledTimes(1);
    expect(captureGoodPartsMetric('app_opened', { source: 'resume' })).toBe(false);
  });

  it('still resets when the flush fails', async () => {
    mockFlush.mockRejectedValueOnce(new Error('offline'));
    const { flushAndResetPostHog } = await open();
    mockReset.mockClear();

    await expect(flushAndResetPostHog()).resolves.toBeUndefined();
    expect(mockReset).toHaveBeenCalledTimes(1);
  });

  it('does not wait on a flush that hangs', async () => {
    const { flushAndResetPostHog, POSTHOG_FLUSH_TIMEOUT_MS } = await open();
    jest.useFakeTimers();
    try {
      mockFlush.mockImplementationOnce(() => new Promise<void>(() => {}));
      mockReset.mockClear();

      const done = flushAndResetPostHog();
      await jest.advanceTimersByTimeAsync(POSTHOG_FLUSH_TIMEOUT_MS);
      await done;
      expect(mockReset).toHaveBeenCalledTimes(1);
      expect(mockSetPersistedProperty).toHaveBeenCalledWith('queue', null);
    } finally {
      jest.useRealTimers();
    }
  });

  it('drops an identify whose lookup lands while the pre-deletion flush is in flight', async () => {
    const { syncGoodPartsPostHogUser, flushAndResetPostHog, postHogIdentitySettled } = await open('user-0');
    mockIdentify.mockClear();
    let release: (id: string) => void = () => {};
    mockResolveAnalyticsId.mockImplementationOnce(() => new Promise<string>((resolve) => { release = resolve; }));
    let finishFlush: () => void = () => {};
    mockFlush.mockImplementationOnce(() => new Promise<void>((resolve) => { finishFlush = resolve; }));

    syncGoodPartsPostHogUser('user-1');
    await Promise.resolve();
    const done = flushAndResetPostHog();
    release('analytics-of-user-1');
    await postHogIdentitySettled();
    finishFlush();
    await done;

    expect(mockIdentify).not.toHaveBeenCalled();
  });

  it('is a no-op beyond clearing the cache when no client was ever built', async () => {
    const { configurePostHog, flushAndResetPostHog } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });

    await flushAndResetPostHog();

    expect(mockFlush).not.toHaveBeenCalled();
    expect(mockReset).not.toHaveBeenCalled();
    expect(mockClearAnalyticsIdentityCache).toHaveBeenCalledTimes(1);
  });
});

describe('the consent sink', () => {
  it('registers with analyticsConsent, so each consent change reaches the SDK', async () => {
    const consent = require('../analyticsConsent') as typeof import('../analyticsConsent');
    const { configurePostHog, postHogIdentitySettled } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: HOST });

    consent.setAnalyticsConsentAccount('user-1');
    expect(mockPostHog).not.toHaveBeenCalled();
    consent.setAnalyticsConsentDeclined(true);
    await postHogIdentitySettled();
    // A decline builds the client opted out, only to empty what an earlier process persisted.
    expect(mockPostHog).toHaveBeenCalledTimes(1);
    expect(mockOptOut).toHaveBeenCalled();
    expect(mockOptIn).not.toHaveBeenCalled();
    expect(mockSetPersistedProperty).toHaveBeenCalledWith('queue', null);
  });
});
