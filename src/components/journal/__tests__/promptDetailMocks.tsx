import { create } from 'zustand';

// The module mocks the PromptDetail suites share, and the state a test changes under them. A
// suite registers each mock with a factory that requires this file:
//   jest.mock('expo-router', () => require('./promptDetailMocks').promptDetailModuleMocks.expoRouter());
// so this file must import nothing those factories mock. Jest does not guard a factory against
// re-entry, so a factory that loads a module which loads a mocked one recurses without end.
// Fixtures and helpers that need the mocked modules are in promptDetailHarness.tsx.

export type BeginRecordOpts = {
  onStart?: () => void;
  onRefused?: (reason: string) => void;
  promptText?: string;
  subject?: unknown;
  promptKey?: string;
};
// A dispatched start. Like the provider, it runs opts.onStart, which is how the screen learns
// that its tap dispatched. The take's own state (the key it answers, `recording`) is the
// provider's, and each test plays it on mockRecordingStore.
export const dispatchStart = (_id: string | null, opts?: BeginRecordOpts) => {
  opts?.onStart?.();
  return true;
};
/** A start a gate refuses. Like the provider, it says which gate through opts.onRefused. */
export const refuseStart = (reason: string, opts?: BeginRecordOpts) => {
  opts?.onRefused?.(reason);
  return false;
};
export const mockBeginRecord = jest.fn(dispatchStart);
// The provider's hand-off, which takes a tap the screen leaves unanswered as it unmounts.
export const mockHandOffRecordTap = jest.fn();

// Objects rather than `let`s, since a suite cannot assign to an imported binding.
export const mockRoute = {
  // Mutable, so a test can hand the same screen instance a new key, as a parameter update in
  // place does.
  key: 'daily',
  record: undefined as string | undefined,
  from: undefined as string | undefined,
  push: jest.fn(),
  back: jest.fn(),
  replace: jest.fn(),
  // False when the screen is the only one in the stack, as after onboarding's replace (GOO-1113).
  canGoBack: true,
  setParams: jest.fn(),
};
export const mockMic = {
  granted: true as boolean | null,
  refresh: jest.fn(),
  // Props of the last MicrophoneAccess render, or null when it has not rendered since the reset.
  accessProps: null as Record<string, unknown> | null,
};

export const IDLE_RECORDING = {
  recording: false,
  takeInFlight: false,
  activePromptKey: null as string | null,
  error: null as string | null,
  hint: null as string | null,
  takeOutcomes: {} as Record<string, 'saved' | 'failed'>,
};
// useRecording() reads this store, so a hint the flow raises re-renders the screen as the
// provider's context does.
export const mockRecordingStore = create(() => ({ ...IDLE_RECORDING }));

export const promptDetailModuleMocks = {
  expoRouter: () => ({
    useLocalSearchParams: () => ({ key: mockRoute.key, record: mockRoute.record, from: mockRoute.from }),
    useRouter: () => ({
      push: mockRoute.push,
      back: mockRoute.back,
      replace: mockRoute.replace,
      canGoBack: () => mockRoute.canGoBack,
      setParams: mockRoute.setParams,
    }),
  }),
  safeAreaContext: () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }),
  themeContext: () => {
    const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
    const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
    return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
  },
  goodPartsIcon: () => ({ GoodPartsIcon: () => null }),
  // A real zustand store in the journal store's place, so a state change inside act re-renders
  // the screen the way the app's store does. The real module pulls in supabase-js and Firebase.
  journalStore: () => ({ useJournalStore: create(() => ({})) }),
  // The seed question history (GOO-1115) reads native storage: an empty one, saved nowhere.
  seedQuestionHistory: () => ({
    getSeedHistory: async () => ({ shown: { archetype: [], focus: [], general: [] }, today: null }),
    saveSeedHistory: async () => {},
  }),
  onboardingProfile: () => ({
    getOnboardingProfile: jest.fn(),
    subscribeOnboardingProfile: () => () => {},
  }),
  recordingProvider: () => ({
    useRecording: () => ({ ...mockRecordingStore(), beginRecord: mockBeginRecord, handOffRecordTap: mockHandOffRecordTap }),
  }),
  // The opt-in Listen control (GOO-739) checks for a live take; the real service pulls in native storage.
  recordingService: () => ({ isRecordingActive: () => false }),
  permissions: () => ({
    usePermissions: () => ({ allGranted: mockMic.granted, refresh: mockMic.refresh }),
  }),
  // The real component asks the OS; the stub only records what the screen handed it.
  microphoneAccess: () => ({
    MicrophoneAccess: (props: Record<string, unknown>) => {
      mockMic.accessProps = props;
      return null;
    },
  }),
};

/** Every mock back to its start: the daily key, a granted mic, no take, and beginRecord
 *  dispatching again, whatever a test replaced it with. */
export function resetPromptDetailMocks() {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  mockRoute.key = 'daily';
  mockRoute.record = undefined;
  mockRoute.from = undefined;
  mockRoute.canGoBack = true;
  mockMic.granted = true;
  mockMic.accessProps = null;
  mockRecordingStore.setState({ ...IDLE_RECORDING }, true);
  mockBeginRecord.mockImplementation(dispatchStart);
}
