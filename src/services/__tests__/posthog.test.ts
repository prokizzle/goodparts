const mockCapture = jest.fn();
const mockIdentify = jest.fn();
const mockAlias = jest.fn();
const mockReset = jest.fn();
const mockGetDistinctId = jest.fn(() => 'anon-1');
const mockPostHog = jest.fn(() => ({
  capture: mockCapture,
  identify: mockIdentify,
  alias: mockAlias,
  reset: mockReset,
  getDistinctId: mockGetDistinctId,
}));
const testApiKey = 'test';

jest.mock('posthog-react-native', () => ({
  __esModule: true,
  default: mockPostHog,
}));

function loadModule(): typeof import('../posthog') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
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
  it('stays a no-op when PostHog never configured', async () => {
    const { syncGoodPartsPostHogUser } = loadModule();

    expect(syncGoodPartsPostHogUser('user-1')).toBe(false);
    expect(mockAlias).not.toHaveBeenCalled();
    expect(mockIdentify).not.toHaveBeenCalled();
    expect(mockReset).not.toHaveBeenCalled();
  });

  it('identifies without aliasing when the app user id changes without claim provenance', async () => {
    const { configurePostHog, syncGoodPartsPostHogUser } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });

    expect(syncGoodPartsPostHogUser('user-1')).toBe(true);
    expect(mockAlias).not.toHaveBeenCalled();
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockIdentify).toHaveBeenCalledWith('user-1');
  });

  it('aliases only when the caller confirms an anonymous claim', async () => {
    const { configurePostHog, syncGoodPartsPostHogUser } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });

    expect(syncGoodPartsPostHogUser('user-1', true)).toBe(true);
    expect(mockAlias).toHaveBeenCalledWith('user-1');
    expect(mockIdentify).toHaveBeenCalledWith('user-1');
    expect(mockReset).not.toHaveBeenCalled();
    expect(mockAlias.mock.invocationCallOrder[0]).toBeLessThan(mockIdentify.mock.invocationCallOrder[0]);
  });

  it('resets the SDK identity on logout', async () => {
    const { configurePostHog, syncGoodPartsPostHogUser } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });

    expect(syncGoodPartsPostHogUser(null)).toBe(true);
    expect(mockReset).toHaveBeenCalledTimes(1);
    expect(mockAlias).not.toHaveBeenCalled();
    expect(mockIdentify).not.toHaveBeenCalled();
  });

  it('fails closed if the identity sync throws inside the SDK wrapper', async () => {
    const { configurePostHog, syncGoodPartsPostHogUser } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });
    mockReset.mockImplementationOnce(() => {
      throw new Error('reset blew up');
    });

    expect(syncGoodPartsPostHogUser(null)).toBe(false);
  });
});
