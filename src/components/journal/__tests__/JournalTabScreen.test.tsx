import React from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { HitTarget } from '../../../design-tokens/spacing';
import { confirmDestructive } from '../../primitives/confirmDestructive';
import JournalTab from '../../../../app/(tabs)/journal';
import { useJournalStore } from '../../../store/journalStore';
import { hasSeenFirstCompletion, markFirstCompletionSeen } from '../../../services/firstCompletionSeen';
import type { GeneratedPrompt } from '../promptGenerator';

let mockMicGranted: boolean | null = true;
const mockRefreshPermission = jest.fn();
type BeginRecordOpts = { onStart?: () => void; onRefused?: (reason: string) => void; promptText?: string; subject?: unknown };
const mockBeginRecord = jest.fn((_id: string | null, _opts?: BeginRecordOpts) => false);
/** A start the provider dispatches: like the provider, the take is in flight from this render,
 *  and it runs opts.onStart. */
const dispatchStart = (_id: string | null, opts?: BeginRecordOpts) => {
  mockRecordingState = { ...mockRecordingState, takeInFlight: true };
  opts?.onStart?.();
  return true;
};
/** A start a gate refuses: like the provider, it says which gate through opts.onRefused. */
const refuseStart = (reason: string, opts?: BeginRecordOpts) => {
  opts?.onRefused?.(reason);
  return false;
};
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
// A marker per glyph, with no text, so which glyph the empty prompt wears is checkable.
jest.mock('../../GoodPartsIcon', () => {
  const { View } = jest.requireActual('react-native');
  return { GoodPartsIcon: ({ name }: { name: string }) => <View testID={`icon-${name}`} /> };
});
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
// The entry the one-time handoff would open, or null for none (its rules have their own tests).
let mockHandoffTarget: string | null = null;
jest.mock('../firstCompletionHandoff', () => ({ firstCompletionHandoff: () => mockHandoffTarget }));
jest.mock('../../../services/firstCompletionSeen', () => ({
  hasSeenFirstCompletion: jest.fn(),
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

jest.mock('../journalSelectors', () => ({
  formatTodayLabel: () => 'Sunday',
  emptyPromptIcon: jest.requireActual('../selectors/entries').emptyPromptIcon,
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
let mockOnline = true;
jest.mock('../../../hooks/useNetworkStatus', () => ({ useNetworkStatus: () => mockOnline }));
jest.mock('../../../store/journalStoreSelectors', () => ({
  selectDisplayEntries: (s: { entries: unknown[] }) => s.entries,
  selectTopInsight: () => mockInsight,
  selectLastEntryLabel: () => null,
  selectPartitionedJobs: () => ({ inFlight: [] }),
  selectGeneratedPrompts: () => [],
}));
// The day's generated prompt. Null (the default) sends the screen to its generic open question.
let mockDayPrompt: GeneratedPrompt | null = null;
jest.mock('../promptGenerator', () => ({
  pickPrompt: () => mockDayPrompt,
  filterRecordAnswerablePrompts: (p: unknown[]) => p,
  withoutPendingTakePrompts: jest.requireActual('../promptGenerator').withoutPendingTakePrompts,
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
/** What a record control hands beginRecord: the option's text and subject, and the hooks that
 *  hear how the tap went (a dispatch, on the tap or later from the consent sheet's Accept, or the
 *  gate that refused it). */
const recordOpts = (promptText: string | undefined, subject: unknown) => ({
  promptText,
  subject,
  onStart: expect.any(Function),
  onRefused: expect.any(Function),
});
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
  mockOnline = true;
  mockHandoffTarget = null;
  (hasSeenFirstCompletion as jest.Mock).mockResolvedValue(true);
  (markFirstCompletionSeen as jest.Mock).mockResolvedValue(undefined);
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

  // Two "See all" links on one screen: each is announced by where it goes, and they look alike.
  it("draws the insight's See all like Recent's, and names each by its target", async () => {
    mockInsight = { id: 'i1', title: 'The Critic softened this week' };
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'See all insights' }));
    expect(mockPush).toHaveBeenLastCalledWith('/insights');
    await fireEvent.press(screen.getByRole('button', { name: 'See all entries' }));
    expect(mockPush).toHaveBeenLastCalledWith('/history');

    const [insightLink, recentLink] = screen.getAllByText('See all');
    expect(StyleSheet.flatten(insightLink.props.style)).toEqual(StyleSheet.flatten(recentLink.props.style));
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

    expect(mockBeginRecord).toHaveBeenCalledWith('a', { ...recordOpts('Prompt a', null), promptKey: 'a' });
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
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(undefined, null));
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

  // Ruling 4: the card body opens /prompt/[key] now that the route exists (GOO-722). The body is
  // the headline with its provenance line (GOO-726).
  it("opens a card's prompt detail by its key when its body is pressed", async () => {
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Prompt a, Something new to explore' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/prompt/[key]', params: { key: 'a' } });

    await fireEvent.press(screen.getByRole('button', { name: `${DEFAULT_DAILY}, Today's question` }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/prompt/[key]', params: { key: 'daily' } });
    expect(mockBeginRecord).not.toHaveBeenCalled();
  });
});

describe('JournalTab, the first-completion handoff', () => {
  const entryPush = { pathname: '/entry/[id]', params: { id: 'e1' } };

  it('opens the first finished entry once, and marks the moment seen first', async () => {
    mockHandoffTarget = 'e1';
    (hasSeenFirstCompletion as jest.Mock).mockResolvedValue(false);
    await render(<JournalTab />);

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(entryPush));
    expect(markFirstCompletionSeen).toHaveBeenCalledTimes(1);
  });

  // GOO-726: home read the flag once, on mount, and kept it. The user opened the entry
  // themselves (the entry screen burns the flag), came back, and home pushed it again.
  it('does not reopen an entry once the flag was burned elsewhere since home read it', async () => {
    mockHandoffTarget = 'e1';
    (hasSeenFirstCompletion as jest.Mock).mockResolvedValueOnce(false).mockResolvedValue(true);
    await render(<JournalTab />);

    await waitFor(() => expect(hasSeenFirstCompletion).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(mockPush).not.toHaveBeenCalledWith(entryPush);
    expect(markFirstCompletionSeen).not.toHaveBeenCalled();
  });

  it('skips the moment when the flag cannot be read back at the handoff', async () => {
    mockHandoffTarget = 'e1';
    (hasSeenFirstCompletion as jest.Mock).mockResolvedValueOnce(false).mockRejectedValue(new Error('storage'));
    await render(<JournalTab />);

    await waitFor(() => expect(hasSeenFirstCompletion).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(mockPush).not.toHaveBeenCalledWith(entryPush);
  });
});

// Home shows three entries and never pages, so offline there is not about loading more.
it("tells home it is offline without promising more entries to load", async () => {
  mockOnline = false;
  await render(<JournalTab />);

  expect(screen.getByText("You're offline. Your journal will catch up when you reconnect.")).toBeTruthy();
  expect(screen.queryByText(/load more/)).toBeNull();
});

describe('JournalTab, the Recent strip', () => {
  const rowIds = () => screen.queryAllByTestId('feed-row').map((row) => String(row.props.children));

  it('shows the 3 newest entries under Recent, and See all opens History', async () => {
    setState({ entries: ['e1', 'e2', 'e3', 'e4', 'e5'].map((id) => ({ id })) });
    await render(<JournalTab />);

    const texts = textsInOrder();
    expect(texts.indexOf('Recent')).toBeGreaterThan(texts.indexOf(SPEAK_FREELY));
    expect(rowIds()).toEqual(['e1', 'e2', 'e3']);

    await fireEvent.press(screen.getByRole('button', { name: 'See all entries' }));

    expect(mockPush).toHaveBeenCalledWith('/history');
  });

  it('offers See all with a single entry, since History also holds filters and older pages', async () => {
    await render(<JournalTab />);

    expect(rowIds()).toEqual(['e1']);
    expect(screen.getByRole('button', { name: 'See all entries' })).toBeTruthy();
  });

  // Review Focus #5's empty Recent section (Ruling 5): a new user, with no entries, no insight
  // and no server prompts, sees the section and its empty prompt but nothing leading to History.
  it('shows a new user an empty Recent section with no See all', async () => {
    setState({ entries: [], serverPrompts: [] });
    await render(<JournalTab />);

    expect(screen.getByText('Recent')).toBeTruthy();
    expect(rowIds()).toEqual([]);
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all entries' })).toBeNull();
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
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(undefined, null));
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
    mockBeginRecord.mockImplementation((_id, opts) => {
      mockRecordingState = { ...IDLE_RECORDING, hint: HINT };
      return refuseStart('model', opts);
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
    // The card's Record pill sits at its leading edge, so the status under it starts there too.
    expect(mockFooterProps.current).toEqual({ error: null, hint: HINT, align: 'start' });
  });

  it('shows the hint directly under Speak freely after a free take', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);

    await fireEvent.press(speakFreely());

    expect(screen.getAllByTestId('record-status')).toHaveLength(1);
    const texts = textsInOrder();
    expect(texts.indexOf(STATUS)).toBe(texts.indexOf(SPEAK_FREELY) + 1);
    // Speak freely's row is centred, and so is the status under it.
    expect(mockFooterProps.current).toEqual({ error: null, hint: HINT });
  });

  it('shows the status above the list when nothing on home was tapped', async () => {
    mockRecordingState = { ...IDLE_RECORDING, hint: HINT };
    await render(<JournalTab />);

    expectAboveTheList();
    expect(mockFooterProps.current).toEqual({ error: null, hint: HINT });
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

// GOO-726: the status under a Record is drawn text, which reaches no one who cannot see it.
describe('JournalTab, a blocked start is announced', () => {
  const HINT = 'Voice model is preparing';
  let announce: jest.SpyInstance;
  beforeEach(() => {
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  });
  afterEach(() => announce.mockRestore());

  it('announces the hint a refused Record raises, on every refused tap', async () => {
    mockBeginRecord.mockImplementation((_id, opts) => {
      mockRecordingState = { ...IDLE_RECORDING, hint: HINT };
      return refuseStart('model', opts);
    });
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt a' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt a' }));

    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith(HINT);
  });

  it('announces the error a dispatched free take fails with, once it arrives', async () => {
    mockBeginRecord.mockImplementation(dispatchStart);
    await render(<JournalTab />);

    await fireEvent.press(speakFreely());
    expect(announce).not.toHaveBeenCalled();
    mockRecordingState = { ...IDLE_RECORDING, error: 'Could not start recording' };
    await screen.rerender(<JournalTab />);

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Could not start recording');
  });

  // The consent sheet holds the take, so the tap itself is refused with nothing to say. The
  // sheet's Accept dispatches it later through opts.onStart, and a start that then fails must
  // still be spoken.
  it('announces the error a take the consent sheet held fails with, after Accept', async () => {
    let held: BeginRecordOpts | undefined;
    mockBeginRecord.mockImplementation((_id, opts) => {
      held = opts;
      return refuseStart('consent', opts);
    });
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt a' }));
    // Accept dispatches the held take: in flight from this render, as on a tap.
    await act(async () => {
      mockRecordingState = { ...IDLE_RECORDING, takeInFlight: true };
      held?.onStart?.();
    });
    expect(announce).not.toHaveBeenCalled();
    mockRecordingState = { ...IDLE_RECORDING, error: 'Could not start recording' };
    await screen.rerender(<JournalTab />);

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Could not start recording');
  });

  it('announces nothing for a status no tap on home raised', async () => {
    mockRecordingState = { ...IDLE_RECORDING, hint: HINT };
    await render(<JournalTab />);

    expect(screen.getByTestId('record-status')).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
  });

  // PR #554 (Copilot): the paywall and the consent sheet raise no status, so the status in the
  // render after the tap is whatever an earlier take left. Spoken, it answers a tap it is not
  // about and talks over the sheet. (The provider now also clears it as the attempt begins; this
  // mock keeps it, so the screen's own rule is what is tested.)
  it.each([
    ['the paywall', 'paywall', { hint: 'Recording stopped because GoodParts was interrupted. Saving your entry…' }],
    ['the consent sheet', 'consent', { error: 'Could not save your recording. Try again.' }],
  ])('announces nothing when %s refuses the tap, whatever an earlier take left', async (_by, reason, leftover) => {
    mockRecordingState = { ...IDLE_RECORDING, ...leftover };
    mockBeginRecord.mockImplementation((_id, opts) => refuseStart(reason, opts));
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt a' }));

    expect(mockBeginRecord).toHaveBeenCalledTimes(1);
    expect(announce).not.toHaveBeenCalled();
  });

  // A start cancelled while the mic opens settles with no status; a later one is not its answer.
  it('announces nothing raised after a dispatched start settled with nothing to say', async () => {
    mockBeginRecord.mockImplementation(dispatchStart);
    await render(<JournalTab />);

    await fireEvent.press(speakFreely());
    mockRecordingState = { ...IDLE_RECORDING };
    await screen.rerender(<JournalTab />);
    mockRecordingState = { ...IDLE_RECORDING, hint: HINT };
    await screen.rerender(<JournalTab />);

    expect(announce).not.toHaveBeenCalled();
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

  // Home's empty prompt is a record control, so it wears the mic (History's never does).
  expect(within(screen.getByRole('button', { name: 'Nothing here yet.' })).getByTestId('icon-mic')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Nothing here yet.' }));

  expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(undefined, null));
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
