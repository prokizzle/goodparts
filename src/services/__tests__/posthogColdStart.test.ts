/**
 * The cold start against the real gate: posthog.ts, analyticsConsent.ts and funnelMetrics.ts
 * together, only the SDK and the analytics-id lookup mocked. The ledger's grant and the
 * provider's identify race at cold start; whichever lands first, app_opened(cold_start) goes out
 * exactly once, under the account's analytics id.
 */
const mockCapture = jest.fn();
const mockIdentify = jest.fn();
const mockPostHog = jest.fn(() => ({
  capture: mockCapture,
  identify: mockIdentify,
  alias: jest.fn(),
  reset: jest.fn(),
  getDistinctId: () => 'anon-1',
  flush: async () => {},
  optIn: async () => {},
  optOut: async () => {},
  ready: async () => {},
  setPersistedProperty: jest.fn(),
}));
jest.mock('posthog-react-native', () => ({ __esModule: true, default: mockPostHog }));
jest.mock('../analyticsIdentity', () => ({
  resolveAnalyticsId: async (uid: string) => `analytics-of-${uid}`,
  clearAnalyticsIdentityCache: () => {},
}));
jest.mock('../consent-disclosures.json', () => ({
  disclosures: [{ kind: 'analytics', app: 'goodparts', version: 'v1' }],
}));
// The text this build shows is the registered one: the gate counts only its grants (decision 039).
jest.mock('../analyticsDisclosure', () => ({
  ...jest.requireActual('../analyticsDisclosure'),
  ANALYTICS_CONSENT_VERSION: 'v1',
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => {} },
}));

type Modules = {
  posthog: typeof import('../posthog');
  consent: typeof import('../analyticsConsent');
  metrics: typeof import('../funnelMetrics');
};

function load(): Modules {
  const posthog = require('../posthog') as Modules['posthog'];
  posthog.configurePostHog({ apiKey: 'phc_test', host: 'https://us.i.posthog.com' });
  return { posthog, consent: require('../analyticsConsent'), metrics: require('../funnelMetrics') };
}

function grant(consent: Modules['consent'], uid: string): void {
  consent.setAnalyticsConsentAccount(uid);
  consent.applyLedgerAnalyticsConsent(uid, {
    rows: [{ id: 1, kind: 'analytics', app: 'goodparts', version: 'v1', grantedAt: '2026-11-02T00:00:00Z', revokedAt: null, carried: false }],
    processingWithdrawn: false,
  });
}

function coldStarts(): unknown[] {
  return mockCapture.mock.calls.filter(([event, props]) => event === 'app_opened' && (props as { source?: string })?.source === 'cold_start');
}

beforeEach(() => {
  jest.resetModules();
  mockCapture.mockClear();
  mockIdentify.mockClear();
  mockPostHog.mockClear();
});

describe('app_opened(cold_start) against the real consent gate', () => {
  it('goes out once when the ledger grants before the provider identifies', async () => {
    const { posthog, consent, metrics } = load();
    metrics.armColdStartAppOpened();

    grant(consent, 'user-1');
    await posthog.postHogIdentitySettled();
    expect(coldStarts()).toHaveLength(0);

    posthog.syncGoodPartsPostHogUser('user-1');
    await posthog.postHogIdentitySettled();
    posthog.syncGoodPartsPostHogUser('user-1');
    await posthog.postHogIdentitySettled();

    expect(mockIdentify).toHaveBeenCalledWith('analytics-of-user-1');
    expect(coldStarts()).toHaveLength(1);
    expect(mockIdentify.mock.invocationCallOrder[0]).toBeLessThan(mockCapture.mock.invocationCallOrder[0]);
  });

  it('goes out once when the provider identifies before the ledger grants', async () => {
    const { posthog, consent, metrics } = load();
    metrics.armColdStartAppOpened();

    posthog.syncGoodPartsPostHogUser('user-1');
    await posthog.postHogIdentitySettled();
    grant(consent, 'user-1');
    await posthog.postHogIdentitySettled();

    expect(coldStarts()).toHaveLength(1);
  });
});
