const mockCapture = jest.fn();
const mockPostHog = jest.fn(() => ({ capture: mockCapture }));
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
  it('captures only fixed event names and non-string allowlisted properties', async () => {
    const { configurePostHog, captureGoodPartsMetric } = loadModule();
    configurePostHog({
      apiKey: 'phc_test_key',
      host: 'https://us.i.posthog.com',
    });

    expect(
      captureGoodPartsMetric('app opened', {
        screen: 1,
        flow: 'bootstrap',
        isSignedIn: false,
      }),
    ).toBe(true);

    expect(mockCapture).toHaveBeenCalledWith('app opened', {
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
      captureGoodPartsMetric('entry screen viewed', {
        screen: 'entry',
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

    expect(captureGoodPartsMetric('app opened')).toBe(true);
    expect(mockCapture).toHaveBeenCalledWith('app opened', undefined);
  });

  it('rejects caller-controlled event names', async () => {
    const { configurePostHog, captureGoodPartsMetric } = loadModule();
    configurePostHog({ apiKey: testApiKey, host: 'https://us.i.posthog.com' });

    expect(captureGoodPartsMetric('private journal text')).toBe(false);
    expect(mockCapture).not.toHaveBeenCalled();
  });
});
