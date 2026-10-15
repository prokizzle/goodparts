/**
 * onboarding_completed (GOO-776) and the onboarding step events (GOO-1102) at their call sites: the
 * real once-flag and consent gate, with PostHog and storage mocked.
 */
import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { useOnboardingFlow } from '../useOnboardingFlow';
import { markOnboardingComplete } from '../../services/onboardingState';
import { applyLedgerAnalyticsConsent, setAnalyticsConsentAccount } from '../../services/analyticsConsent';
import { duringPermissionPrompt } from '../../services/onboardingMetrics';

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
// The text this build shows is the registered one: the gate counts only its grants (decision 039).
jest.mock('../../services/analyticsDisclosure', () => ({
  ...jest.requireActual('../../services/analyticsDisclosure'),
  ANALYTICS_CONSENT_VERSION: 'v1',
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
    result.current.actions.startFirstPrompt('general:0');
    result.current.actions.exploreJournal();
  });
  await flush();

  expect(complete).toHaveBeenCalledTimes(2);
  expect(mockCapture.mock.calls.filter(([event]) => event === 'onboarding_completed')).toEqual([['onboarding_completed', {}]]);
});

it('counts nothing when onboarding could not be marked complete', async () => {
  complete.mockRejectedValue(new Error('disk full'));
  const { result } = await renderHook(() => useOnboardingFlow(jest.fn()));
  await act(async () => result.current.actions.selectFocus('self'));
  await act(async () => result.current.actions.startFirstPrompt('general:0'));
  await flush();

  expect(mockCapture.mock.calls.filter(([event]) => event === 'onboarding_completed')).toEqual([]);
});

const stepEvents = () => mockCapture.mock.calls.filter(([event]) => event !== 'onboarding_completed');

it('reports each step viewed and completed, by its place in the flow only', async () => {
  const { result } = await renderHook(() => useOnboardingFlow(jest.fn()));
  await act(async () => result.current.actions.advance());
  await act(async () => result.current.actions.goBack());
  await flush();

  expect(stepEvents()).toEqual([
    ['onboarding_step_viewed', { step: 'welcome' }],
    ['onboarding_step_completed', { step: 'welcome' }],
    ['onboarding_step_viewed', { step: 'collection_consent' }],
    ['onboarding_step_viewed', { step: 'welcome' }],
  ]);
});

it('never sends what was picked on a step: a first part or a focus is only its step', async () => {
  const { result } = await renderHook(() => useOnboardingFlow(jest.fn()));
  await act(async () => result.current.actions.selectFirstPart('Inner Critic'));
  await act(async () => result.current.actions.selectFocus('stress'));
  await flush();

  for (const [, props] of mockCapture.mock.calls) {
    expect(JSON.stringify(props)).not.toMatch(/Inner Critic|stress/);
  }
});

it('reports Skip with the step it ended onboarding at', async () => {
  const { result } = await renderHook(() => useOnboardingFlow(jest.fn()));
  for (let i = 0; i < 3; i += 1) await act(async () => result.current.actions.advance());
  mockCapture.mockClear();
  await act(async () => result.current.actions.skip());
  await flush();

  expect(mockCapture.mock.calls).toEqual([
    ['onboarding_skipped', { at_step: 'ifs_intro' }],
    ['onboarding_completed', {}],
  ]);
});

it('treats Done on the last step as completing it, not as a skip', async () => {
  const { result } = await renderHook(() => useOnboardingFlow(jest.fn()));
  for (let i = 0; i < 8; i += 1) await act(async () => result.current.actions.advance());
  mockCapture.mockClear();
  await act(async () => result.current.actions.skip());
  await flush();

  expect(mockCapture.mock.calls).toEqual([
    ['onboarding_step_completed', { step: 'first_recording' }],
    ['onboarding_completed', {}],
  ]);
});

it('reports leaving the app on a step, each time it goes to the background, until unmounted', async () => {
  let listener: (state: AppStateStatus) => void = () => {};
  const remove = jest.fn();
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    listener = handler as (state: AppStateStatus) => void;
    return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  const { result, unmount } = await renderHook(() => useOnboardingFlow(jest.fn()));
  await act(async () => result.current.actions.advance());
  mockCapture.mockClear();

  await act(async () => listener('inactive'));
  await act(async () => listener('background'));
  await flush();
  expect(mockCapture.mock.calls).toEqual([['onboarding_exited', { at_step: 'collection_consent' }]]);

  await unmount();
  expect(remove).toHaveBeenCalled();
  spy.mockRestore();
});

// Android reports a system permission dialog as AppState 'background' (iOS as 'inactive', never
// counted): a background while the step's own prompt is open is not the person leaving.
it('counts no exit for a background during a permission prompt, and one after it settles', async () => {
  let listener: (state: AppStateStatus) => void = () => {};
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    listener = handler as (state: AppStateStatus) => void;
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  const { result } = await renderHook(() => useOnboardingFlow(jest.fn()));
  for (let i = 0; i < 5; i += 1) await act(async () => result.current.actions.advance());
  mockCapture.mockClear();

  let settle: () => void = () => {};
  const prompt = duringPermissionPrompt(() => new Promise<void>((r) => { settle = r; }));
  await act(async () => listener('inactive'));
  await act(async () => listener('background'));
  await act(async () => listener('active'));
  await flush();
  expect(mockCapture.mock.calls).toEqual([]);

  await act(async () => {
    settle();
    await prompt;
  });
  await act(async () => listener('background'));
  await flush();
  expect(mockCapture.mock.calls).toEqual([['onboarding_exited', { at_step: 'permissions' }]]);
  spy.mockRestore();
});
