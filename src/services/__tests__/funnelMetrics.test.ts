const mockCapture = jest.fn((_event: string, _props?: unknown) => true);
let mockSettled: Promise<void> = Promise.resolve();
/** Stands in for posthog.ts's capture gate: consent granted and the identify landed. */
let mockOpen = false;
let mockOpenListeners: (() => void)[] = [];
jest.mock('../posthog', () => ({
  captureGoodPartsMetric: (event: string, props?: unknown) => mockCapture(event, props),
  postHogIdentitySettled: () => mockSettled,
  isPostHogCaptureOpen: () => mockOpen,
  onPostHogCaptureOpen: (listener: () => void) => {
    mockOpenListeners.push(listener);
    return () => {
      mockOpenListeners = mockOpenListeners.filter((candidate) => candidate !== listener);
    };
  },
}));

/** Captures open (an identify landed under consent), and every listener hears it. */
function openCaptures(): void {
  mockOpen = true;
  for (const listener of [...mockOpenListeners]) listener();
}

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockStore.set(key, value);
    },
  },
}));
jest.mock('../consent-disclosures.json', () => ({
  disclosures: [{ kind: 'analytics', app: 'goodparts', version: 'v1' }],
}));
// The text this build shows is the registered one: the gate counts only its grants (decision 039).
jest.mock('../analyticsDisclosure', () => ({
  ...jest.requireActual('../analyticsDisclosure'),
  ANALYTICS_CONSENT_VERSION: 'v1',
}));

type Modules = {
  metrics: typeof import('../funnelMetrics');
  consent: typeof import('../analyticsConsent');
};

function load(): Modules {
  return { metrics: require('../funnelMetrics'), consent: require('../analyticsConsent') };
}

function grantConsent(consent: Modules['consent']): void {
  consent.setAnalyticsConsentAccount('user-1');
  consent.applyLedgerAnalyticsConsent('user-1', {
    rows: [{ id: 1, kind: 'analytics', app: 'goodparts', version: 'v1', grantedAt: '2026-11-02T00:00:00Z', revokedAt: null, carried: false }],
    processingWithdrawn: false,
  });
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  jest.resetModules();
  mockCapture.mockClear();
  mockCapture.mockReturnValue(true);
  mockSettled = Promise.resolve();
  mockOpen = false;
  mockOpenListeners = [];
  mockStore.clear();
});

describe('trackFunnel', () => {
  it('drops the event without consent, and never waits on identity for it', async () => {
    const { metrics } = load();
    mockSettled = new Promise(() => {});
    expect(await metrics.trackFunnel('paywall_viewed', { source: 'settings' })).toBe(false);
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('sends with consent, after identity settles', async () => {
    const { metrics, consent } = load();
    grantConsent(consent);
    let release: () => void = () => {};
    mockSettled = new Promise((resolve) => { release = resolve; });

    const sent = metrics.trackFunnel('paywall_viewed', { source: 'settings' });
    await flush();
    expect(mockCapture).not.toHaveBeenCalled();
    release();
    expect(await sent).toBe(true);
    expect(mockCapture).toHaveBeenCalledWith('paywall_viewed', { source: 'settings' });
  });
});

describe('app_opened', () => {
  it('counts the cold start once per process, at once when captures are already open', () => {
    const { metrics } = load();
    mockOpen = true;

    metrics.armColdStartAppOpened()();
    metrics.armColdStartAppOpened()();
    openCaptures();

    expect(mockCapture.mock.calls).toEqual([['app_opened', { source: 'cold_start' }]]);
  });

  it('waits for captures to open, not for the consent change, and then counts it once', () => {
    const { metrics, consent } = load();
    metrics.armColdStartAppOpened();
    grantConsent(consent);
    expect(mockCapture).not.toHaveBeenCalled();

    openCaptures();
    openCaptures();

    expect(mockCapture.mock.calls).toEqual([['app_opened', { source: 'cold_start' }]]);
  });

  it('keeps waiting when the capture is refused, and counts it at the next opening', () => {
    const { metrics } = load();
    mockCapture.mockReturnValueOnce(false);
    metrics.armColdStartAppOpened();

    openCaptures();
    openCaptures();
    openCaptures();

    expect(mockCapture.mock.calls).toEqual([
      ['app_opened', { source: 'cold_start' }],
      ['app_opened', { source: 'cold_start' }],
    ]);
  });

  it('counts it once when two arms are waiting', () => {
    const { metrics } = load();
    metrics.armColdStartAppOpened();
    metrics.armColdStartAppOpened();

    openCaptures();

    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it('sends nothing from a process that never gets there, once the wait is stopped', () => {
    const { metrics } = load();
    const stop = metrics.armColdStartAppOpened();
    stop();
    openCaptures();
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('counts a resume each time', async () => {
    const { metrics, consent } = load();
    grantConsent(consent);
    metrics.trackAppResumed();
    metrics.trackAppResumed();
    await flush();
    expect(mockCapture.mock.calls).toEqual([
      ['app_opened', { source: 'resume' }],
      ['app_opened', { source: 'resume' }],
    ]);
  });

  it('forgets the cold start on the test reset', () => {
    const { metrics } = load();
    mockOpen = true;
    metrics.armColdStartAppOpened();
    metrics.resetFunnelMetricsForTests();
    metrics.armColdStartAppOpened();
    expect(mockCapture).toHaveBeenCalledTimes(2);
  });
});

describe('onboarding_completed', () => {
  // The mutation test for the once-guard: with claimAnalyticsOnce removed from
  // trackOnboardingCompleted, this sees two captures and fails (decision 034, PR body).
  it('fires once for a double finish', async () => {
    const { metrics, consent } = load();
    grantConsent(consent);

    await Promise.all([metrics.trackOnboardingCompleted(), metrics.trackOnboardingCompleted()]);
    await metrics.trackOnboardingCompleted();

    expect(mockCapture.mock.calls).toEqual([['onboarding_completed', {}]]);
  });

  it('records the moment without consent, so a later consent does not count it', async () => {
    const { metrics, consent } = load();
    await metrics.trackOnboardingCompleted();
    grantConsent(consent);
    await metrics.trackOnboardingCompleted();
    expect(mockCapture).not.toHaveBeenCalled();
  });
});

describe('first session', () => {
  it('starts and completes once, with the start’s source', async () => {
    const { metrics, consent } = load();
    grantConsent(consent);

    await metrics.trackFirstSessionStarted('prompt', 'none');
    await metrics.trackFirstSessionCompleted();
    await metrics.trackFirstSessionStarted('journal', 'none');
    await metrics.trackFirstSessionCompleted();

    expect(mockCapture.mock.calls).toEqual([
      ['first_session_started', { source: 'prompt' }],
      ['first_session_completed', { source: 'prompt' }],
    ]);
  });

  it('classifies nothing while the journal has not loaded: the next take decides', async () => {
    const { metrics, consent } = load();
    grantConsent(consent);

    await metrics.trackFirstSessionStarted('prompt', 'unknown');
    await metrics.trackFirstSessionCompleted();
    expect(mockCapture).not.toHaveBeenCalled();

    await metrics.trackFirstSessionStarted('journal', 'some');
    await metrics.trackFirstSessionStarted('journal', 'none');
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('completes nothing without a counted start', async () => {
    const { metrics, consent } = load();
    grantConsent(consent);
    await metrics.trackFirstSessionCompleted();
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('sets both flags silently for a returning user, so their next take is not a first', async () => {
    const { metrics, consent } = load();
    grantConsent(consent);

    await metrics.trackFirstSessionStarted('journal', 'some');
    await metrics.trackFirstSessionCompleted();
    await metrics.trackFirstSessionStarted('journal', 'none');
    await metrics.trackFirstSessionCompleted();

    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('keeps a returning user’s flags when the first session had already been counted', async () => {
    const { metrics, consent } = load();
    grantConsent(consent);
    await metrics.trackFirstSessionStarted('insight', 'none');
    await metrics.trackFirstSessionStarted('journal', 'some');
    await metrics.trackFirstSessionCompleted();
    expect(mockCapture.mock.calls).toEqual([['first_session_started', { source: 'insight' }]]);
  });
});

describe('paywall and purchases', () => {
  it('sends the paywall source and the purchase plan, nothing else', async () => {
    const { metrics, consent } = load();
    grantConsent(consent);

    metrics.trackPaywallViewed('upgrade_button');
    metrics.trackPurchaseStarted('com.feelingmindful.goodparts.annual');
    metrics.trackPurchaseCompleted('com.feelingmindful.goodparts.annual');
    metrics.trackPurchaseRestored('com.feelingmindful.goodparts.monthly:monthly');
    await flush();

    expect(mockCapture.mock.calls).toEqual([
      ['paywall_viewed', { source: 'upgrade_button' }],
      ['purchase_started', { product_id: 'com.feelingmindful.goodparts.annual', period: 'annual' }],
      ['purchase_completed', { product_id: 'com.feelingmindful.goodparts.annual', period: 'annual' }],
      ['purchase_restored', { product_id: 'com.feelingmindful.goodparts.monthly', period: 'monthly' }],
    ]);
  });
});
