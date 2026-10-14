import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { useOnboardingFlow } from '../useOnboardingFlow';
import { saveOnboardingProfile } from '../../services/onboardingProfile';
import { markOnboardingComplete } from '../../services/onboardingState';
import { TOTAL_ONBOARDING_STEPS } from '../../components/onboarding/onboardingCopy';

const mockSeed = jest.fn(), mockReplace = jest.fn();
// The store's load state gates the seed: finishOnboarding must never seed off a load that is
// still in flight or has failed (it would read an empty entries array for a returning user).
let mockStoreLoad: { loadsApplied: number; error: string | null } = { loadsApplied: 1, error: null };
const mockSubscribe = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock('../../services/onboardingProfile', () => ({ saveOnboardingProfile: jest.fn() }));
jest.mock('../../services/onboardingState', () => ({ markOnboardingComplete: jest.fn() }));
jest.mock('../../services/recording', () => ({ prefetchWhisperModel: jest.fn() }));
jest.mock('../../services/transcription/registry', () => ({ activeTranscriberId: () => 'cloudAssemblyAI', cloudTranscriptionEnabled: () => true }));
jest.mock('../../store/journalStore', () => ({ useJournalStore: { getState: () => ({ uid: 'first-user', ...mockStoreLoad, maybeSeedOnboardingPrompts: mockSeed }), subscribe: (listener: (state: unknown) => void) => mockSubscribe(listener) } }));
// resetAllMocks clears the preset's AppState mock; the hook listens for the background (GOO-1102).
const mockAppStateListener = () =>
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>);
const save = saveOnboardingProfile as jest.Mock;
const complete = markOnboardingComplete as jest.Mock;
const flush = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };
beforeEach(() => { jest.resetAllMocks(); mockAppStateListener(); mockStoreLoad = { loadsApplied: 1, error: null }; mockSubscribe.mockReturnValue(jest.fn()); save.mockResolvedValue(undefined); complete.mockResolvedValue(undefined); mockSeed.mockResolvedValue(undefined); });

it('seeds after the answers are persisted, without waiting for the network to finish onboarding', async () => {
  let saved!: () => void;
  save.mockReturnValue(new Promise<void>(resolve => { saved = resolve; }));
  mockSeed.mockReturnValue(new Promise(() => {}));
  const onComplete = jest.fn();
  const { result } = await renderHook(() => useOnboardingFlow(onComplete));
  await act(async () => result.current.actions.selectFirstPart('inner critic'));
  await act(async () => result.current.actions.selectFocus('stress'));
  expect(result.current.state.step).toBe(2);
  expect(save).not.toHaveBeenCalled();
  await act(async () => result.current.actions.startFirstPrompt());
  expect(save).toHaveBeenCalledWith({ firstPart: 'inner critic', focus: 'stress', seededAt: null, capturedForUid: 'first-user' });
  expect(mockSeed).not.toHaveBeenCalled(); expect(complete).not.toHaveBeenCalled();
  saved(); await flush();
  expect(mockSeed).toHaveBeenCalledTimes(1); expect(complete).toHaveBeenCalledTimes(1); expect(onComplete).toHaveBeenCalledTimes(1);
});
it.each(['skip', 'advance'] as const)('routes %s completion through the same seed gate', async action => {
  const { result } = await renderHook(() => useOnboardingFlow());
  if (action === 'advance') {
    for (let i = 0; i < TOTAL_ONBOARDING_STEPS - 1; i++) await act(async () => result.current.actions.advance());
  }
  await act(async () => result.current.actions[action]()); await flush();
  expect(mockSeed).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith('/journal');
});
it('does not seed stale answers after a failed profile write, but still completes', async () => {
  save.mockRejectedValue(new Error('disk full'));
  const { result } = await renderHook(() => useOnboardingFlow());
  await act(async () => result.current.actions.selectFocus('self'));
  await act(async () => result.current.actions.exploreJournal()); await flush();
  expect(mockSeed).not.toHaveBeenCalled(); expect(complete).toHaveBeenCalledTimes(1); expect(mockReplace).toHaveBeenCalledWith('/journal');
});
it('contains a seed failure without blocking completion', async () => {
  mockSeed.mockRejectedValue(new Error('offline'));
  const { result } = await renderHook(() => useOnboardingFlow());
  await act(async () => result.current.actions.selectFocus('habits'));
  await act(async () => result.current.actions.exploreJournal()); await flush();
  expect(mockSeed).toHaveBeenCalledTimes(1); expect(mockReplace).toHaveBeenCalledWith('/journal');
});
it('waits for a load to apply data instead of seeding off an empty store', async () => {
  mockStoreLoad = { loadsApplied: 0, error: null };
  let listener!: (state: { loadsApplied: number; error: string | null }) => void;
  mockSubscribe.mockImplementation((cb: (state: { loadsApplied: number; error: string | null }) => void) => { listener = cb; return jest.fn(); });
  const { result } = await renderHook(() => useOnboardingFlow());
  await act(async () => result.current.actions.selectFocus('self'));
  await act(async () => result.current.actions.exploreJournal()); await flush();
  expect(mockSeed).not.toHaveBeenCalled();
  await act(async () => { listener({ loadsApplied: 1, error: null }); });
  expect(mockSeed).toHaveBeenCalledTimes(1);
});
it('never seeds on a launch whose loads never applied data', async () => {
  mockStoreLoad = { loadsApplied: 0, error: null };
  mockSubscribe.mockImplementation(() => jest.fn());
  const { result } = await renderHook(() => useOnboardingFlow());
  await act(async () => result.current.actions.selectFocus('self'));
  await act(async () => result.current.actions.exploreJournal()); await flush();
  expect(mockSeed).not.toHaveBeenCalled(); expect(complete).toHaveBeenCalledTimes(1);
});

it('opens the daily prompt after persisting onboarding answers', async () => {
  const { result } = await renderHook(() => useOnboardingFlow());
  await act(async () => {
    result.current.actions.selectFirstPart('The Perfectionist');
    result.current.actions.selectFocus('stress');
  });
  await act(async () => result.current.actions.startFirstPrompt());
  await flush();

  expect(mockReplace).toHaveBeenCalledWith('/prompt/daily');
});
it('can finish into Bring in past writing, the no-microphone seed (GOO-621)', async () => {
  const { result } = await renderHook(() => useOnboardingFlow());
  await act(async () => result.current.actions.importPastWriting()); await flush();
  expect(complete).toHaveBeenCalledTimes(1); expect(mockReplace).toHaveBeenCalledWith('/import');
});

// GOO-1102 review: two taps before the re-render (Begin, or a card's Continue) must not skip a
// step, which from Welcome would pass the cloud card by.
it('moves one step for two advances in one batch, and one step back for two Backs', async () => {
  const { result } = await renderHook(() => useOnboardingFlow());
  await act(async () => {
    result.current.actions.advance();
    result.current.actions.advance();
  });
  expect(result.current.state.step).toBe(1);
  await act(async () => result.current.actions.advance());
  expect(result.current.state.step).toBe(2);
  await act(async () => {
    result.current.actions.goBack();
    result.current.actions.goBack();
  });
  expect(result.current.state.step).toBe(1);
  await act(async () => result.current.actions.goBack());
  await act(async () => result.current.actions.goBack());
  expect(result.current.state.step).toBe(0);
});
