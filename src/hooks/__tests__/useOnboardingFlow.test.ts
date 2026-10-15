import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { useOnboardingFlow } from '../useOnboardingFlow';
import { saveOnboardingProfile } from '../../services/onboardingProfile';
import { markOnboardingComplete } from '../../services/onboardingState';
import { clearOnboardingProgress, loadOnboardingProgress, saveOnboardingProgress } from '../../services/onboardingProgress';
import { TOTAL_ONBOARDING_STEPS } from '../../components/onboarding/onboardingCopy';

const mockSeed = jest.fn(), mockReplace = jest.fn();
// The store's load state gates the seed: finishOnboarding must never seed off a load that is
// still in flight or has failed (it would read an empty entries array for a returning user).
let mockStoreLoad: { loadsApplied: number; error: string | null } = { loadsApplied: 1, error: null };
const mockSubscribe = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock('../../services/onboardingProfile', () => ({ saveOnboardingProfile: jest.fn() }));
jest.mock('../../services/onboardingState', () => ({ markOnboardingComplete: jest.fn() }));
jest.mock('../../services/onboardingProgress', () => ({ loadOnboardingProgress: jest.fn(), saveOnboardingProgress: jest.fn(), clearOnboardingProgress: jest.fn() }));
jest.mock('../../services/recording', () => ({ prefetchWhisperModel: jest.fn() }));
jest.mock('../../services/transcription/registry', () => ({ activeTranscriberId: () => 'cloudAssemblyAI', cloudTranscriptionEnabled: () => true }));
jest.mock('../../store/journalStore', () => ({ useJournalStore: { getState: () => ({ uid: 'first-user', ...mockStoreLoad, maybeSeedOnboardingPrompts: mockSeed }), subscribe: (listener: (state: unknown) => void) => mockSubscribe(listener) } }));
// resetAllMocks clears the preset's AppState mock; the hook listens for the background (GOO-1102).
const mockAppStateListener = () =>
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>);
const save = saveOnboardingProfile as jest.Mock;
const complete = markOnboardingComplete as jest.Mock;
const flush = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };
const loadProgress = loadOnboardingProgress as jest.Mock, saveProgress = saveOnboardingProgress as jest.Mock, clearProgress = clearOnboardingProgress as jest.Mock;
beforeEach(() => { jest.resetAllMocks(); loadProgress.mockResolvedValue(null); saveProgress.mockResolvedValue(undefined); clearProgress.mockResolvedValue(undefined); mockAppStateListener(); mockStoreLoad = { loadsApplied: 1, error: null }; mockSubscribe.mockReturnValue(jest.fn()); save.mockResolvedValue(undefined); complete.mockResolvedValue(undefined); mockSeed.mockResolvedValue(undefined); });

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
  await act(async () => result.current.actions.startFirstPrompt('seed:focus:1'));
  expect(save).toHaveBeenCalledWith({ firstPart: 'inner critic', focus: 'stress', seededAt: null, capturedForUid: 'first-user', firstQuestionId: 'seed:focus:1' });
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
  await act(async () => result.current.actions.startFirstPrompt('general:0'));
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

// GOO-1108: App lock unmounts the screens while locked; unlocking used to start onboarding over.
describe('resuming onboarding after a remount', () => {
  it('shows no step until the saved progress is read, then resumes there with its answers', async () => {
    let read!: (value: unknown) => void;
    loadProgress.mockReturnValue(new Promise((resolve) => { read = resolve; }));
    const onComplete = jest.fn();
    const { result } = await renderHook(() => useOnboardingFlow(onComplete));
    expect(loadProgress).toHaveBeenCalledTimes(1);
    expect(result.current.state.ready).toBe(false);
    await act(async () => read({ step: 7, firstPart: 'The Planner', focus: null }));
    expect(result.current.state).toEqual({ ready: true, step: 7, firstPart: 'The Planner', focus: null });

    await act(async () => result.current.actions.selectFocus('habits'));
    await act(async () => result.current.actions.exploreJournal()); await flush();
    // The answers given before the remount still reach the profile.
    expect(save).toHaveBeenCalledWith({ firstPart: 'The Planner', focus: 'habits', seededAt: null, capturedForUid: 'first-user' });
  });

  it('starts at Welcome when nothing is saved, and saves each move once it has read', async () => {
    const { result } = await renderHook(() => useOnboardingFlow());
    await flush();
    expect(result.current.state).toEqual({ ready: true, step: 0, firstPart: null, focus: null });
    expect(saveProgress).toHaveBeenLastCalledWith({ step: 0, firstPart: null, focus: null });
    await act(async () => result.current.actions.advance());
    expect(saveProgress).toHaveBeenLastCalledWith({ step: 1, firstPart: null, focus: null });
  });

  it('keeps a save failure to itself', async () => {
    saveProgress.mockRejectedValue(new Error('disk full'));
    const { result } = await renderHook(() => useOnboardingFlow());
    await flush();
    await act(async () => result.current.actions.advance());
    await flush();
    expect(result.current.state.step).toBe(1);
  });

  it('ignores a read that lands after the screen is gone', async () => {
    let read!: (value: unknown) => void;
    loadProgress.mockReturnValue(new Promise((resolve) => { read = resolve; }));
    const { unmount } = await renderHook(() => useOnboardingFlow());
    await unmount();
    await act(async () => read({ step: 4, firstPart: null, focus: null }));
    expect(saveProgress).not.toHaveBeenCalled();
  });

  it('clears the progress once completion is recorded, and keeps it when it is not', async () => {
    const { result } = await renderHook(() => useOnboardingFlow());
    await flush();
    await act(async () => result.current.actions.skip()); await flush();
    expect(clearProgress).toHaveBeenCalledTimes(1);

    clearProgress.mockClear();
    complete.mockRejectedValue(new Error('disk full'));
    const second = await renderHook(() => useOnboardingFlow());
    await flush();
    await act(async () => second.result.current.actions.skip()); await flush();
    expect(clearProgress).not.toHaveBeenCalled();
  });

  it('keeps a clear failure to itself', async () => {
    clearProgress.mockRejectedValue(new Error('disk full'));
    const { result } = await renderHook(() => useOnboardingFlow());
    await flush();
    await act(async () => result.current.actions.skip()); await flush();
    expect(mockReplace).toHaveBeenCalledWith('/journal');
  });
});
