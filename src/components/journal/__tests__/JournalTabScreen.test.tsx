import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { HitTarget } from '../../../design-tokens/spacing';
import { confirmDestructive } from '../../primitives/confirmDestructive';
import JournalTab from '../../../../app/(tabs)/journal';
import { useJournalStore } from '../../../store/journalStore';

let mockMicGranted: boolean | null = true;
const mockRefreshPermission = jest.fn();
const mockBeginRecord = jest.fn(() => false);
// What useRecording() returns; each test starts from the idle state below.
const IDLE_RECORDING = { recording: false, takeInFlight: false, error: null as string | null, hint: null as string | null };
let mockRecordingState = { ...IDLE_RECORDING };
// Props of the last render of each stub, or null when it did not render since the last reset.
const mockMicAccessProps: { current: Record<string, unknown> | null } = { current: null };
const mockFooterProps: { current: Record<string, unknown> | null } = { current: null };
let mockInsight: { id: string; title: string } | null = null;
let mockIsFocused = true;
const mockPush = jest.fn();

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, navigate: jest.fn(), replace: jest.fn() }),
  useIsFocused: () => mockIsFocused,
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const colors = {
    accent: '#c4956a', accentDeep: '#a67a4f', accentText: '#7a5534', background: '#f4f1ec', surface: '#eee',
    surfaceCard: '#fff', surfacePressed: '#ddd', hairline: '#eee', hairlineStrong: '#ccc', textPrimary: '#222',
    textSecondary: '#555', textMuted: '#888', textOnPrimary: '#fff', error: '#b00', errorText: '#900',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});
jest.mock('../../primitives/confirmDestructive', () => ({ confirmDestructive: jest.fn() }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
// The real menu opens a sheet; the stand-in exposes each action as a button.
jest.mock('../../ContentMenu', () => {
  const { TouchableOpacity: Touchable, Text: Label } = jest.requireActual('react-native');
  return {
    ContentMenu: ({ actions = [] }: { actions?: { id: string; label: string; onPress: () => void }[] }) =>
      actions.map((a) => (
        <Touchable key={a.id} accessibilityRole="button" accessibilityLabel={a.label} onPress={a.onPress}>
          <Label>{a.label}</Label>
        </Touchable>
      )),
  };
});
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../firstCompletionHandoff', () => ({ firstCompletionHandoff: () => null }));
jest.mock('../../../services/firstCompletionSeen', () => ({
  hasSeenFirstCompletion: jest.fn().mockResolvedValue(true),
  markFirstCompletionSeen: jest.fn(),
}));
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({ ...mockRecordingState, beginRecord: mockBeginRecord }),
}));
jest.mock('../../navigation/PipelineJobsProvider', () => ({ usePipelineJobsContext: () => [] }));
jest.mock('../../navigation/AppTopBarInsetContext', () => ({ useAppTopBarContentOffset: () => 0 }));
jest.mock('../../navigation/peekSurfaceState', () => ({ pendingCounts: () => ({ activeCount: 0, failedCount: 0 }) }));
jest.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ allGranted: mockMicGranted, refresh: mockRefreshPermission }) }));
// The real component asks the OS; the stub only records what home handed it.
jest.mock('../../permissions/MicrophoneAccess', () => ({
  MicrophoneAccess: (props: Record<string, unknown>) => {
    mockMicAccessProps.current = props;
    return null;
  },
}));
jest.mock('../index', () => {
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
    // The real list and row: their Record buttons are what this screen enables and disables.
    PromptCardList: jest.requireActual('../promptCards/PromptCardList').PromptCardList,
    SpeakFreelyRow: jest.requireActual('../SpeakFreelyRow').SpeakFreelyRow,
    // Renders a marker, so where the status sits on the screen is checkable.
    RecordHeroFooter: (props: { error: string | null; hint: string | null }) => {
      mockFooterProps.current = props;
      return <Text testID="record-status">{`Status: ${props.hint ?? props.error ?? 'none'}`}</Text>;
    },
  };
});
jest.mock('../FeedStatus', () => ({ OfflineBanner: () => null }));
jest.mock('../journalSelectors', () => ({
  formatTodayLabel: () => 'Sunday',
  journalEmptyPrompt: (
    count: number,
    a: number,
    f: number,
    loading: boolean,
    error: string | null,
    unreadable?: { offerFreshStart: boolean } | null,
  ) => {
    // A failed load, including the unreadable-session case (GOO-535), runs the real selector:
    // the screen's job is to render what it says, including the retry and the secondary action.
    if (error !== null || unreadable) {
      return jest.requireActual('../selectors/entries').journalEmptyPrompt(count, a, f, loading, error, unreadable);
    }
    return loading ? { text: 'Gathering your journal…', action: 'none' } : { text: 'Nothing here yet.', action: 'record' };
  },
}));
jest.mock('../../../hooks/useNetworkStatus', () => ({ useNetworkStatus: () => true }));
jest.mock('../../../store/journalStoreSelectors', () => ({
  selectDisplayEntries: (s: { entries: unknown[] }) => s.entries,
  selectTopInsight: () => mockInsight,
  selectLastEntryLabel: () => null,
  selectPartitionedJobs: () => ({ inFlight: [] }),
  selectGeneratedPrompts: () => [],
}));
// The day's generated prompt. Null (the default) sends the screen to its generic open question.
let mockDayPrompt: Record<string, unknown> | null = null;
jest.mock('../promptGenerator', () => ({
  pickPrompt: () => mockDayPrompt,
  filterRecordAnswerablePrompts: (p: unknown[]) => p,
  // Mirrors the real contract: the fallback arrives whole (text and subject) and is appended last.
  buildPromptOptions: (server: { id: string; text: string }[], fallback: Record<string, unknown>) => [
    ...server,
    { id: null, ...fallback },
  ],
}));
jest.mock('../firstSessionPrompt', () => ({ firstSessionPrompt: () => null }));
// The app reads one options instance from HomePromptOptionsProvider (app/_layout.tsx). Here
// home builds it itself, from the mocked store, as the provider would.
jest.mock('../../../hooks/useHomePromptOptions', () => {
  const actual = jest.requireActual('../../../hooks/useHomePromptOptions');
  return { ...actual, useHomePromptOptions: actual.useHomePromptOptionsSource };
});
jest.mock('../../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn().mockResolvedValue(null),
  subscribeOnboardingProfile: () => () => {},
}));
jest.mock('../../../store/onboardingSeedGate', () => ({ onboardingSeedFor: () => null }));

const mockStore = useJournalStore as unknown as jest.Mock & { getState: jest.Mock };

let state: Record<string, unknown>;
function setState(patch: Record<string, unknown>) {
  state = { ...state, ...patch };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  mockStore.getState = jest.fn(() => state);
}

const prompt = (id: string) => ({ id, text: `Prompt ${id}` });
const DEFAULT_DAILY = "What's asking for your attention right now?";
const SPEAK_FREELY = 'Or just speak freely';

/** Every prompt card's Record button, in list order. */
const recordButtons = () => screen.getAllByRole('button', { name: /^Record: / });
const speakFreely = () => screen.getByRole('button', { name: SPEAK_FREELY });
/** Every rendered text, top to bottom, for asserting what comes before what on the screen. */
const textsInOrder = () => screen.queryAllByText(/\S/).map((node) => String(node.props.children));
/** The prompt card holding `text`: the nearest ancestor of its Record button that also shows it. */
function cardFor(text: string) {
  let node = screen.getByRole('button', { name: `Record: ${text}` });
  while (within(node).queryByText(text) === null) {
    if (!node.parent) throw new Error(`No card holds "${text}"`);
    node = node.parent;
  }
  return node;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMicGranted = true;
  mockRecordingState = { ...IDLE_RECORDING };
  mockMicAccessProps.current = null;
  mockFooterProps.current = null;
  mockInsight = null;
  mockIsFocused = true;
  mockDayPrompt = null;
  state = {};
  setState({
    entries: [{ id: 'e1' }],
    isLoading: false,
    error: null,
    pendingTranscriptions: [],
    pipelineStatuses: {},
    serverPrompts: [prompt('a')],
    parts: [],
    mentions: [],
    uid: 'u1',
    hasMoreEntries: false,
    isLoadingMore: false,
    entriesPageError: null,
    loadMoreEntries: jest.fn(),
    retireServerPrompt: jest.fn(),
    resolvePrompt: jest.fn().mockResolvedValue(undefined),
    initialize: jest.fn(),
  });
});

describe('JournalTab', () => {
  it('shows skeleton rows, not a spinner prompt, on the first load', async () => {
    setState({ entries: [], isLoading: true });
    await render(<JournalTab />);

    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('Gathering your journal…')).toBeNull();
  });

  it('shows a failed prompt dismissal next to the card, with a retry that clears it', async () => {
    const resolvePrompt = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined);
    const retireServerPrompt = jest.fn();
    setState({ resolvePrompt, retireServerPrompt });
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Stop asking this' }));
    const { onConfirm } = (confirmDestructive as jest.Mock).mock.calls[0][0];
    await act(async () => onConfirm());

    expect(retireServerPrompt).toHaveBeenCalledWith('a');
    await waitFor(() => expect(screen.getByText('Couldn’t save that. The prompt may come back.')).toBeTruthy());

    await fireEvent.press(screen.getByLabelText('Retry'));

    expect(resolvePrompt).toHaveBeenLastCalledWith('a', 'dismissed');
    await waitFor(() => expect(screen.queryByText('Couldn’t save that. The prompt may come back.')).toBeNull());
  });

  it('leads with the insight, above the first prompt card', async () => {
    mockInsight = { id: 'i1', title: 'The Critic softened this week' };
    await render(<JournalTab />);

    const texts = textsInOrder();
    expect(screen.getByLabelText(/Open insight/)).toBeTruthy();
    expect(texts.indexOf('The Critic softened this week')).toBeGreaterThanOrEqual(0);
    expect(texts.indexOf('The Critic softened this week')).toBeLessThan(texts.indexOf('Prompt a'));
    // The section head is gone; "See all" survives as a link under the card.
    expect(screen.queryByText("Today's brief")).toBeNull();
    expect(screen.getByRole('button', { name: 'See all insights' })).toBeTruthy();
  });

  it('renders a card for each record-answerable prompt, in order, then Speak freely', async () => {
    setState({ serverPrompts: [prompt('a'), prompt('b')] });
    await render(<JournalTab />);

    expect(recordButtons().map((b) => b.props.accessibilityLabel)).toEqual([
      'Record: Prompt a',
      'Record: Prompt b',
      `Record: ${DEFAULT_DAILY}`,
    ]);
    const texts = textsInOrder();
    expect(texts.indexOf(DEFAULT_DAILY)).toBeGreaterThanOrEqual(0);
    expect(texts.indexOf(DEFAULT_DAILY)).toBeLessThan(texts.indexOf(SPEAK_FREELY));
  });

  it('records a server prompt against its id, naming its card', async () => {
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt a' }));

    expect(mockBeginRecord).toHaveBeenCalledWith('a', { promptText: 'Prompt a', subject: null, promptKey: 'a' });
  });

  // GOO-716: the screen used to hand the fallback over as bare text, so a take answering
  // the daily prompt that names a part was saved with no subject.
  it('records the daily prompt against the part it names', async () => {
    const text = 'What is the Critic trying to protect you from?';
    mockDayPrompt = { id: 'part:p1', text, source: 'part', subject: { kind: 'part', id: 'p1' } };
    setState({ serverPrompts: [] });
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: `Record: ${text}` }));

    expect(mockBeginRecord).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ promptText: text, subject: { kind: 'part', id: 'p1' }, promptKey: 'part:p1' }),
    );
  });

  it('records the generic open question with no subject when there is no daily prompt', async () => {
    setState({ serverPrompts: [] });
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: `Record: ${DEFAULT_DAILY}` }));

    expect(mockBeginRecord).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ promptText: DEFAULT_DAILY, subject: null, promptKey: 'daily' }),
    );
  });

  it('starts a free take from Speak freely, with no prompt and no subject', async () => {
    await render(<JournalTab />);

    await fireEvent.press(speakFreely());

    expect(mockBeginRecord).toHaveBeenCalledTimes(1);
    expect(mockBeginRecord).toHaveBeenCalledWith(null, { promptText: undefined, subject: null });
  });

  // Review Focus #5. Its empty Recent section is the Recent strip's own case (Ruling 5).
  it('shows a new user the daily prompt card and Speak freely, with no insight container', async () => {
    setState({ serverPrompts: [] });
    await render(<JournalTab />);

    expect(screen.getByText(DEFAULT_DAILY)).toBeTruthy();
    expect(recordButtons()).toHaveLength(1);
    expect(speakFreely()).toBeTruthy();
    expect(screen.queryByLabelText(/Open insight/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'See all insights' })).toBeNull();
  });

  // Ruling 4: the headline opens /prompt/[key] now that the route exists (GOO-722).
  it("opens a card's prompt detail by its key when its text is pressed", async () => {
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Prompt a' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/prompt/[key]', params: { key: 'a' } });

    await fireEvent.press(screen.getByRole('button', { name: DEFAULT_DAILY }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/prompt/[key]', params: { key: 'daily' } });
    expect(mockBeginRecord).not.toHaveBeenCalled();
  });
});

describe('JournalTab, the Recent strip', () => {
  const rowIds = () => screen.queryAllByTestId('feed-row').map((row) => String(row.props.children));

  it('shows the 3 newest entries under Recent, and See all opens History', async () => {
    setState({ entries: ['e1', 'e2', 'e3', 'e4', 'e5'].map((id) => ({ id })) });
    await render(<JournalTab />);

    const texts = textsInOrder();
    expect(texts.indexOf('Recent')).toBeGreaterThan(texts.indexOf(SPEAK_FREELY));
    expect(rowIds()).toEqual(['e1', 'e2', 'e3']);

    await fireEvent.press(screen.getByRole('button', { name: 'See all' }));

    expect(mockPush).toHaveBeenCalledWith('/history');
  });

  it('offers See all with a single entry, since History also holds filters and older pages', async () => {
    await render(<JournalTab />);

    expect(rowIds()).toEqual(['e1']);
    expect(screen.getByRole('button', { name: 'See all' })).toBeTruthy();
  });

  // Review Focus #5's empty Recent section (Ruling 5): a new user, with no entries, no insight
  // and no server prompts, sees the section and its empty prompt but nothing leading to History.
  it('shows a new user an empty Recent section with no See all', async () => {
    setState({ entries: [], serverPrompts: [] });
    await render(<JournalTab />);

    expect(screen.getByText('Recent')).toBeTruthy();
    expect(rowIds()).toEqual([]);
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all' })).toBeNull();
    expect(screen.queryByText('See all')).toBeNull();
    expect(screen.queryByLabelText(/Open insight/)).toBeNull();
    expect(recordButtons()).toHaveLength(1);
    expect(speakFreely()).toBeTruthy();
  });
});

describe('JournalTab, microphone access and a live take', () => {
  const expectCaptureDisabled = async () => {
    const buttons = [...recordButtons(), speakFreely()];
    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      await fireEvent.press(button);
    }
    expect(mockBeginRecord).not.toHaveBeenCalled();
  };

  it('asks for the mic above the cards and disables capture until it is granted', async () => {
    mockMicGranted = false;
    await render(<JournalTab />);

    expect(mockMicAccessProps.current).toEqual({ onGranted: mockRefreshPermission });
    expect(mockFooterProps.current).toBeNull();
    await expectCaptureDisabled();
  });

  it('keeps capture disabled while mic access is still being checked', async () => {
    mockMicGranted = null;
    await render(<JournalTab />);

    // MicrophoneAccess renders nothing while the status is unknown; home only hands it the callback.
    expect(mockMicAccessProps.current).toEqual({ onGranted: mockRefreshPermission });
    await expectCaptureDisabled();
  });

  it('swaps the grant row for the recording status once access arrives, and records', async () => {
    mockMicGranted = false;
    mockRecordingState = { ...IDLE_RECORDING, error: 'Could not start recording', hint: 'Voice model is preparing' };
    await render(<JournalTab />);

    mockMicGranted = true;
    mockMicAccessProps.current = null;
    await screen.rerender(<JournalTab />);

    expect(mockMicAccessProps.current).toBeNull();
    expect(mockFooterProps.current).toEqual({ error: 'Could not start recording', hint: 'Voice model is preparing' });
    expect(speakFreely()).not.toBeDisabled();
    await fireEvent.press(speakFreely());
    expect(mockBeginRecord).toHaveBeenCalledWith(null, { promptText: undefined, subject: null });
  });

  // beginRecord is a stop toggle during a take, so an enabled control here would end it.
  // RecordingSheet owns stop.
  it('cannot stop a live take from home', async () => {
    mockRecordingState = { ...IDLE_RECORDING, recording: true, takeInFlight: true };
    await render(<JournalTab />);

    expect(mockMicAccessProps.current).toBeNull();
    expect(mockFooterProps.current).toEqual({ error: null, hint: null });
    await expectCaptureDisabled();
  });
});

// A start can fail without opening the RecordingSheet (the voice model still preparing, a
// consent save error, a start failure), and the flow's hint or error is then the only
// feedback. It shows under the control that raised it, never above a list that can push it
// off screen (task-T5-1).
describe('JournalTab, where a blocked start is reported', () => {
  const HINT = 'Voice model is preparing';
  const STATUS = `Status: ${HINT}`;
  /** beginRecord blocks the start and surfaces the hint, as the provider does for a model
   *  that is not ready. */
  const blockStartsWithHint = () =>
    mockBeginRecord.mockImplementation(() => {
      mockRecordingState = { ...IDLE_RECORDING, hint: HINT };
      return false;
    });
  const expectAboveTheList = () => {
    expect(screen.getAllByTestId('record-status')).toHaveLength(1);
    for (const text of ['Prompt a', 'Prompt b']) {
      expect(within(cardFor(text)).queryByTestId('record-status')).toBeNull();
    }
    const texts = textsInOrder();
    expect(texts.indexOf(STATUS)).toBeGreaterThan(texts.indexOf('The Critic softened this week'));
    expect(texts.indexOf(STATUS)).toBeLessThan(texts.indexOf('Prompt a'));
  };

  beforeEach(() => {
    mockInsight = { id: 'i1', title: 'The Critic softened this week' };
    setState({ serverPrompts: [prompt('a'), prompt('b')] });
  });

  it('shows the hint inside the pressed card when it is not the first, and nowhere else', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt b' }));

    expect(screen.getAllByTestId('record-status')).toHaveLength(1);
    expect(within(cardFor('Prompt b')).getByTestId('record-status')).toHaveTextContent(STATUS);
    expect(within(cardFor('Prompt a')).queryByTestId('record-status')).toBeNull();
    const texts = textsInOrder();
    expect(texts.indexOf(STATUS)).toBeGreaterThan(texts.indexOf('Prompt b'));
    expect(texts.indexOf(STATUS)).toBeLessThan(texts.indexOf(DEFAULT_DAILY));
  });

  it('shows the hint directly under Speak freely after a free take', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);

    await fireEvent.press(speakFreely());

    expect(screen.getAllByTestId('record-status')).toHaveLength(1);
    const texts = textsInOrder();
    expect(texts.indexOf(STATUS)).toBe(texts.indexOf(SPEAK_FREELY) + 1);
  });

  it('shows the status above the list when nothing on home was tapped', async () => {
    mockRecordingState = { ...IDLE_RECORDING, hint: HINT };
    await render(<JournalTab />);

    expectAboveTheList();
  });

  it('moves the status above the list once the pressed card has left it', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);
    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt b' }));

    // Prompt b retires (dismissed, or answered from another screen).
    setState({ serverPrompts: [prompt('a')] });
    await screen.rerender(<JournalTab />);

    expect(screen.getAllByTestId('record-status')).toHaveLength(1);
    const texts = textsInOrder();
    expect(texts.indexOf(STATUS)).toBeLessThan(texts.indexOf('Prompt a'));
    expect(within(cardFor('Prompt a')).queryByTestId('record-status')).toBeNull();
  });

  it('moves the status above the list after home loses focus, since a take may start elsewhere', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);
    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt b' }));

    mockIsFocused = false;
    await screen.rerender(<JournalTab />);
    mockIsFocused = true;
    await screen.rerender(<JournalTab />);

    expectAboveTheList();
  });

  it('shows the grant row alone, with no status anywhere, while the mic is not granted', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);
    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt b' }));

    mockMicGranted = false;
    await screen.rerender(<JournalTab />);

    expect(mockMicAccessProps.current).toEqual({ onGranted: mockRefreshPermission });
    expect(screen.queryAllByTestId('record-status')).toHaveLength(0);
  });
});

describe('JournalTab, unreadable session (GOO-535)', () => {
  const unreadableText = "Couldn't open your journal on this device. Tap to try again.";
  const mockConfirm = confirmDestructive as jest.Mock;

  function unreadable(offerFreshStart: boolean) {
    setState({
      entries: [],
      error: 'SessionUnreadableError: Your session could not be read from secure storage. Please try again.',
      sessionUnreadable: { offerFreshStart },
      startFresh: jest.fn().mockResolvedValue(undefined),
    });
  }

  it('offers only the retry before the threshold', async () => {
    unreadable(false);
    await render(<JournalTab />);

    expect(screen.getByText(unreadableText)).toBeTruthy();
    expect(screen.queryByText('Start fresh on this device')).toBeNull();
    expect(screen.queryByLabelText('Start fresh on this device')).toBeNull();
  });

 it('keeps retry on the prompt itself', async () => {
    unreadable(true);
    await render(<JournalTab />);

    await fireEvent.press(screen.getByText(unreadableText));

    expect(state.initialize).toHaveBeenCalledTimes(1);
    expect(state.startFresh).not.toHaveBeenCalled();
  });

  it('shows the fresh-start control once offered, as a button with a full hit target', async () => {
    unreadable(true);
    await render(<JournalTab />);

    const control = screen.getByRole('button', { name: 'Start fresh on this device' });
    expect(screen.getByText('Start fresh on this device')).toBeTruthy();
    expect(StyleSheet.flatten(control.props.style).minHeight).toBeGreaterThanOrEqual(HitTarget);
  });

  it('asks for confirmation with the approved copy, and starts fresh only on confirm', async () => {
    unreadable(true);
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Start fresh on this device' }));

    expect(mockConfirm).toHaveBeenCalledTimes(1);
    const options = mockConfirm.mock.calls[0][0];
    expect(options).toMatchObject({
      title: 'Start a new journal here?',
      message:
        "This device can't unlock your previous journal. If you'd signed in before, sign in again afterwards to get it back. If you never signed in, the earlier entries can't be recovered.",
      confirmLabel: 'Start fresh',
    });
    expect(state.startFresh).not.toHaveBeenCalled();

    await act(async () => {
      options.onConfirm();
    });

    expect(state.startFresh).toHaveBeenCalledTimes(1);
    expect(state.initialize).not.toHaveBeenCalled();
  });

  it('does nothing when the confirmation is cancelled', async () => {
    unreadable(true);
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Start fresh on this device' }));

    // Cancel is the alert's own button: onConfirm is simply never called.
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(state.startFresh).not.toHaveBeenCalled();
    expect(state.initialize).not.toHaveBeenCalled();
  });
});

it('does not offer an inert record button in the empty journal without mic access', async () => {
  mockMicGranted = false;
  setState({ entries: [] });
  await render(<JournalTab />);
  const text = 'Your entries will appear here. Microphone access is only needed to record.';
  expect(screen.getByText(text)).toBeTruthy();
  // Narrowed to the feed's empty prompt: the prompt cards' Record buttons are on screen too,
  // disabled, and are covered above.
  expect(screen.queryByRole('button', { name: text })).toBeNull();
});

it('records a free take from the empty journal prompt once the mic is granted', async () => {
  setState({ entries: [] });
  await render(<JournalTab />);

  await fireEvent.press(screen.getByRole('button', { name: 'Nothing here yet.' }));

  expect(mockBeginRecord).toHaveBeenCalledWith(null, { promptText: undefined, subject: null });
});

// The empty prompt starts the same free take as Speak freely, so its status goes to the same
// place: under Speak freely, the nearest control above it.
it('reports a blocked start from the empty journal prompt under Speak freely', async () => {
  mockBeginRecord.mockImplementation(() => {
    mockRecordingState = { ...IDLE_RECORDING, error: 'Could not start recording' };
    return false;
  });
  setState({ entries: [] });
  await render(<JournalTab />);

  await fireEvent.press(screen.getByRole('button', { name: 'Nothing here yet.' }));

  expect(screen.getAllByTestId('record-status')).toHaveLength(1);
  const texts = textsInOrder();
  expect(texts.indexOf('Status: Could not start recording')).toBe(texts.indexOf(SPEAK_FREELY) + 1);
});

it('does not offer the empty journal prompt as a record button during a take', async () => {
  mockRecordingState = { ...IDLE_RECORDING, recording: true, takeInFlight: true };
  setState({ entries: [] });
  await render(<JournalTab />);

  expect(screen.getByText('Nothing here yet.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Nothing here yet.' })).toBeNull();
});

// Only the record action waits for the mic and for a live take to end. A retry reloads the
// journal, which neither records nor stops a take, so it stays a button in every mic and take
// state. The unreadable-session retry (GOO-535) takes the same branch.
it.each([
  ['without mic access', false, false],
  ['while mic access is still being checked', null, false],
  ['during a take', true, true],
] as const)('keeps the empty journal prompt a retry button after a failed load, %s', async (_when, granted, take) => {
  mockMicGranted = granted;
  mockRecordingState = { ...IDLE_RECORDING, recording: take, takeInFlight: take };
  setState({ entries: [], error: 'TypeError: Network request failed' });
  await render(<JournalTab />);

  await fireEvent.press(screen.getByRole('button', { name: "Couldn't reach your journal. Tap to try again." }));

  expect(state.initialize).toHaveBeenCalledTimes(1);
  expect(mockBeginRecord).not.toHaveBeenCalled();
});
