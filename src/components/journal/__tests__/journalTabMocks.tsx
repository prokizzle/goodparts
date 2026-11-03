import type { GeneratedPrompt } from '../promptGenerator';
import type { JournalEmptyPromptInput } from '../selectors/entries';

// The module mocks the JournalTab suites share, and the state a test changes under them. A suite
// registers each mock with a factory that requires this file:
//   jest.mock('expo-router', () => require('./journalTabMocks').journalTabModuleMocks.expoRouter());
// so this file must import nothing those factories mock (the type imports above are erased). Jest
// does not guard a factory against re-entry, so a factory that loads a module which loads a
// mocked one recurses without end. Fixtures and helpers that need the mocked modules are in
// journalTabHarness.tsx.

export const mockRefreshPermission = jest.fn();
export const mockPush = jest.fn();
export type BeginRecordOpts = { onStart?: () => void; onRefused?: (reason: string) => void; promptText?: string; subject?: unknown };
export const mockBeginRecord = jest.fn((_id: string | null, _opts?: BeginRecordOpts) => false);
// The provider's hand-off, which takes a tap the screen leaves unanswered as it unmounts.
export const mockHandOffRecordTap = jest.fn();
// What useRecording() returns; each test starts from the idle state below.
export const IDLE_RECORDING = {
  recording: false,
  takeInFlight: false,
  error: null as string | null,
  hint: null as string | null,
  // Mid-trial, a subscriber or the paywall switch off: no trial notice (GOO-1151).
  trialMoment: 'none' as 'one_left' | 'exhausted' | 'none',
};

const homeDefaults = () => ({
  micGranted: true as boolean | null,
  recording: { ...IDLE_RECORDING },
  // Props of the last render of each stub, or null when it did not render since the last reset.
  micAccessProps: null as Record<string, unknown> | null,
  footerProps: null as Record<string, unknown> | null,
  insight: null as { id: string; title: string } | null,
  isFocused: true,
  // The day's generated prompt. Null (the default) sends the screen to its generic open question.
  dayPrompt: null as GeneratedPrompt | null,
  online: true,
  // The entry the one-time handoff would open, or null for none (its rules have their own tests).
  handoffTarget: null as string | null,
  // The ask-your-journal release flag (GOO-788), off like the shipped constant.
  askJournal: false,
});
/** What a test changes between renders. An object rather than `let`s, since a suite cannot
 *  assign to an imported binding. */
export const mockHome = homeDefaults();

/** A start the provider dispatches: like the provider, the take is in flight from this render,
 *  and it runs opts.onStart. */
export const dispatchStart = (_id: string | null, opts?: BeginRecordOpts) => {
  mockHome.recording = { ...mockHome.recording, takeInFlight: true };
  opts?.onStart?.();
  return true;
};
/** A start a gate refuses: like the provider, it says which gate through opts.onRefused. */
export const refuseStart = (reason: string, opts?: BeginRecordOpts) => {
  opts?.onRefused?.(reason);
  return false;
};

/** Clears every mock's calls and puts mockHome back to its defaults. */
export function resetHomeMocks() {
  jest.clearAllMocks();
  Object.assign(mockHome, homeDefaults());
}

export const journalTabModuleMocks = {
  sentry: () => ({ captureException: jest.fn() }),
  expoRouter: () => ({
    // back and canGoBack, the focused screen and Stack.Screen serve the More ways sheet route
    // (goodparts-i4h), which a test renders beside the tab.
    useRouter: () => ({ push: mockPush, navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
    useIsFocused: () => mockHome.isFocused,
    useScrollToTop: () => undefined,
    // useScreenEntered: a parent stack whose push of the tabs ends at once, so home's cards are
    // on screen from the first render, as after a real slide-in.
    useNavigation: () => ({
      isFocused: () => true,
      getParent: () => ({
        addListener: (_event: string, cb: (e: { data: { closing: boolean } }) => void) => {
          cb({ data: { closing: false } });
          return () => {};
        },
      }),
    }),
    Stack: { Screen: () => null },
  }),
  themeContext: () => {
    const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
    const colors = {
      primary: '#3f5038', primaryDeep: '#2e3b2a', surfaceOverlay: '#fff', scrim: 'rgba(0,0,0,0.45)',
      accent: '#c4956a', accentDeep: '#a67a4f', accentText: '#7a5534', background: '#f4f1ec', surface: '#eee',
      surfaceCard: '#fff', surfacePressed: '#ddd', hairline: '#eee', hairlineStrong: '#ccc', textPrimary: '#222',
      textSecondary: '#555', textMuted: '#888', textOnPrimary: '#fff', error: '#b00', errorText: '#900',
    };
    return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
  },
  confirmDestructive: () => ({ confirmDestructive: jest.fn() }),
  // A marker per glyph, with no text, so which glyph the empty prompt wears is checkable.
  goodPartsIcon: () => {
    const { View } = jest.requireActual('react-native');
    return { GoodPartsIcon: ({ name }: { name: string }) => <View testID={`icon-${name}`} /> };
  },
  // The real menu opens a sheet; the stand-in exposes each action as a button.
  contentMenu: () => {
    const { TouchableOpacity: Touchable, Text: Label } = jest.requireActual('react-native');
    return {
      ContentMenu: ({ actions = [] }: { actions?: { id: string; label: string; onPress: () => void }[] }) =>
        actions.map((a) => (
          <Touchable key={a.id} accessibilityRole="button" accessibilityLabel={a.label} onPress={a.onPress}>
            <Label>{a.label}</Label>
          </Touchable>
        )),
    };
  },
  journalStore: () => ({ useJournalStore: jest.fn() }),
  firstCompletionHandoff: () => ({ firstCompletionHandoff: () => mockHome.handoffTarget }),
  firstCompletionSeen: () => ({
    hasSeenFirstCompletion: jest.fn(),
    markFirstCompletionSeen: jest.fn(),
  }),
  // The Ago card's day dismissal (GOO-766): nothing stored, and saves go nowhere.
  agoDismissal: () => ({
    getAgoDismissal: jest.fn(async () => null),
    saveAgoDismissal: jest.fn(async () => {}),
  }),
  recordingProvider: () => ({
    useRecording: () => ({ ...mockHome.recording, beginRecord: mockBeginRecord, handOffRecordTap: mockHandOffRecordTap }),
  }),
  pipelineJobsProvider: () => ({ usePipelineJobsContext: () => [] }),
  appTopBarInset: () => ({ useAppTopBarContentOffset: () => 0 }),
  peekSurfaceState: () => ({ pendingCounts: () => ({ activeCount: 0, failedCount: 0 }) }),
  permissions: () => ({ usePermissions: () => ({ allGranted: mockHome.micGranted, refresh: mockRefreshPermission }) }),
  // The real component asks the OS; the stub only records what home handed it.
  microphoneAccess: () => ({
    MicrophoneAccess: (props: Record<string, unknown>) => {
      mockHome.micAccessProps = props;
      return null;
    },
  }),
  journalIndex: () => {
    const { Text } = jest.requireActual('react-native');
    return {
      // Carries the real card's accessible name, so "no insight container" is checkable.
      InsightBriefCard: ({ insight }: { insight: { title: string } }) => (
        <Text accessibilityLabel={`Open insight: ${insight.title}`}>{insight.title}</Text>
      ),
      // A marker per row, so which entries the Recent strip shows is checkable.
      JournalFeedRow: ({ item }: { item: { value: { id: string } } }) => <Text testID="feed-row">{item.value.id}</Text>,
      JournalGreeting: () => null,
      MergeCandidateBanner: () => null,
      // The real card (GOO-911): its button, its dismiss control and its lines are what the
      // completion suites check.
      EntryCompletionCard: jest.requireActual('../EntryCompletionCard').EntryCompletionCard,
      // The real list and pill: their Record buttons are what this screen enables and disables.
      PromptCardList: jest.requireActual('../promptCards/PromptCardList').PromptCardList,
      SpeakFreelyButton: jest.requireActual('../SpeakFreelyButton').SpeakFreelyButton,
      // Renders a marker, so where the status sits on the screen is checkable.
      RecordHeroFooter: (props: { error: string | null; hint: string | null }) => {
        mockHome.footerProps = props;
        return <Text testID="record-status">{`Status: ${props.hint ?? props.error ?? 'none'}`}</Text>;
      },
    };
  },
  journalSelectors: () => ({
    formatTodayLabel: () => 'Sunday',
    emptyPromptIcon: jest.requireActual('../selectors/entries').emptyPromptIcon,
    journalEmptyPrompt: (input: JournalEmptyPromptInput) => {
      // A failed load, including the unreadable-session case (GOO-535), runs the real selector:
      // the screen's job is to render what it says, including the retry and the secondary action.
      if (input.loadError !== null || input.sessionUnreadable) {
        return jest.requireActual('../selectors/entries').journalEmptyPrompt(input);
      }
      return input.isLoading
        ? { text: 'Gathering your journal…', action: 'none' }
        : { text: 'Nothing here yet.', action: 'record' };
    },
  }),
  networkStatus: () => ({ useNetworkStatus: () => mockHome.online }),
  journalStoreSelectors: () => ({
    selectDisplayEntries: (s: { entries: unknown[] }) => s.entries,
    selectTopInsight: () => mockHome.insight,
    selectLastEntryLabel: () => null,
    selectPartitionedJobs: () => ({ inFlight: [] }),
    selectGeneratedPrompts: () => [],
  }),
  promptGenerator: () => ({
    pickPrompt: () => mockHome.dayPrompt,
    filterRecordAnswerablePrompts: (p: unknown[]) => p,
    withoutPendingTakePrompts: jest.requireActual('../promptGenerator').withoutPendingTakePrompts,
    // Mirrors the real contract: the fallback arrives whole (text and subject) and is appended last.
    buildPromptOptions: (server: { id: string; text: string }[], fallback: Record<string, unknown>) => [
      ...server,
      { id: null, ...fallback },
    ],
  }),
  firstSessionPrompt: () => ({ firstSessionPrompt: () => null }),
  // The app reads one options instance from HomePromptOptionsProvider (app/_layout.tsx). With this
  // mock, home builds it itself, from the mocked store, as the provider would.
  // JournalTabHomeOptions.test.tsx mounts the real provider instead, and leaves this out.
  homeOptionsWithoutProvider: () => {
    const actual = jest.requireActual('../../../hooks/useHomePromptOptions');
    return { ...actual, useHomePromptOptions: actual.useHomePromptOptionsSource };
  },
  // The seed question history (GOO-1115) reads native storage: an empty one, saved nowhere.
  seedQuestionHistory: () => ({
    getSeedHistory: async () => ({ shown: { archetype: [], focus: [], general: [] }, today: null }),
    saveSeedHistory: async () => {},
  }),
  onboardingProfile: () => ({
    getOnboardingProfile: jest.fn().mockResolvedValue(null),
    subscribeOnboardingProfile: () => () => {},
  }),
  onboardingSeedGate: () => ({ onboardingSeedFor: () => null }),
  // The real config builds a Supabase client on AsyncStorage, which Jest has no native module for.
  askJournalFlag: () => ({
    get ASK_JOURNAL_ENABLED() {
      return mockHome.askJournal;
    },
  }),
  // The More ways sheet pads its last row clear of the home indicator.
  // SafeAreaView: the More ways sheet's content (goodparts-i4h).
  safeArea: () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: jest.requireActual('react-native').View,
  }),
  // Nothing on home reads the Supabase config any more; mocked empty so importing it builds no client.
  supabaseConfig: () => ({}),
};
