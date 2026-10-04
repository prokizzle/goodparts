/**
 * onboarding_completed at its call site (GOO-776): the real once-flag and consent gate, with
 * PostHog and storage mocked.
 */
import { act, renderHook } from '@testing-library/react-native';
import { useOnboardingFlow } from '../useOnboardingFlow';
import { markOnboardingComplete } from '../../services/onboardingState';
import { applyLedgerAnalyticsConsent, setAnalyticsConsentAccount } from '../../services/analyticsConsent';

const mockCapture = jest.fn((_event: string, _props?: unknown) => true);
jest.mock('../../services/posthog', () => ({
  captureGoodPartsMetric: (event: string, props?: unknown) => mockCapture(event, props),
  postHogIdentitySettled: () => Promise.resolve(),
}));
const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockStorage.set(key, value);
    },
  },
}));
jest.mock('../../services/consent-disclosures.json', () => ({
  disclosures: [{ kind: 'analytics', app: 'goodparts', version: 'v1' }],
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock('../../services/onboardingProfile', () => ({ saveOnboardingProfile: jest.fn(async () => {}) }));
jest.mock('../../services/onboardingState', () => ({ markOnboardingComplete: jest.fn() }));
jest.mock('../../services/recording', () => ({ prefetchWhisperModel: jest.fn() }));
jest.mock('../../services/transcription/registry', () => ({
  activeTranscriberId: () => 'cloudAssemblyAI',
  cloudTranscriptionEnabled: () => true,
}));
jest.mock('../../store/onboardingSeedTrigger', () => ({ seedWhenLoaded: jest.fn() }));
jest.mock('../../store/journalStore', () => ({ useJournalStore: { getState: () => ({ uid: 'user-1' }), subscribe: jest.fn() } }));

const complete = markOnboardingComplete as jest.Mock;
const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setImmediate(resolve));
  });
};

beforeAll(() => {
  setAnalyticsConsentAccount('user-1');
  applyLedgerAnalyticsConsent('user-1', {
    rows: [{ id: 1, kind: 'analytics', app: 'goodparts', version: 'v1', grantedAt: '2026-11-02T00:00:00Z', revokedAt: null, carried: false }],
    processingWithdrawn: false,
  });
});

beforeEach(() => {
  mockCapture.mockClear();
  mockStorage.clear();
  complete.mockReset();
  complete.mockResolvedValue(undefined);
});

it('counts onboarding_completed once for a double tap on the last step', async () => {
  const { result } = await renderHook(() => useOnboardingFlow(jest.fn()));
  await act(async () => {
    result.current.actions.selectFocus('stress');
  });
  await act(async () => {
    result.current.actions.startFirstPrompt();
    result.current.actions.exploreJournal();
  });
  await flush();

  expect(complete).toHaveBeenCalledTimes(2);
  expect(mockCapture.mock.calls).toEqual([['onboarding_completed', {}]]);
});

it('counts nothing when onboarding could not be marked complete', async () => {
  complete.mockRejectedValue(new Error('disk full'));
  const { result } = await renderHook(() => useOnboardingFlow(jest.fn()));
  await act(async () => result.current.actions.selectFocus('self'));
  await act(async () => result.current.actions.startFirstPrompt());
  await flush();

  expect(mockCapture).not.toHaveBeenCalled();
});
