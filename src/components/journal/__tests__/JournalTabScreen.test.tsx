import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { HitTarget } from '../../../design-tokens/spacing';
import { confirmDestructive } from '../../primitives/confirmDestructive';
import JournalTab from '../../../../app/(tabs)/journal';
import { useJournalStore } from '../../../store/journalStore';

let mockMicGranted: boolean | null = true;
const mockRefreshPermission = jest.fn();
const mockBeginRecord = jest.fn(() => false);
const mockHeroProps: { current: Record<string, any> } = { current: {} };

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), replace: jest.fn() }),
  useIsFocused: () => true,
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const colors = {
    accent: '#c4956a', accentText: '#7a5534', background: '#f4f1ec', surface: '#eee', surfaceCard: '#fff',
    hairline: '#eee', textPrimary: '#222', textSecondary: '#555', textMuted: '#888', error: '#b00', errorText: '#900',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});
jest.mock('../../primitives/confirmDestructive', () => ({ confirmDestructive: jest.fn() }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../firstCompletionHandoff', () => ({ firstCompletionHandoff: () => null }));
jest.mock('../../../services/firstCompletionSeen', () => ({
  hasSeenFirstCompletion: jest.fn().mockResolvedValue(true),
  markFirstCompletionSeen: jest.fn(),
}));
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({
    recording: false, duration: 0, partialTranscript: '', error: null, hint: null, beginRecord: mockBeginRecord,
  }),
}));
jest.mock('../../../services/recordingFlowMessages', () => ({ formatRecordingDuration: () => '0:00' }));
jest.mock('../../navigation/PipelineJobsProvider', () => ({ usePipelineJobsContext: () => [] }));
jest.mock('../../navigation/AppTopBarInsetContext', () => ({ useAppTopBarContentOffset: () => 0 }));
jest.mock('../../navigation/peekSurfaceState', () => ({ pendingCounts: () => ({ activeCount: 0, failedCount: 0 }) }));
jest.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ allGranted: mockMicGranted, refresh: mockRefreshPermission }) }));
jest.mock('../index', () => ({
  InsightBriefCard: () => null,
  JournalDayHeader: () => null,
  JournalFeedRow: () => null,
  JournalFilterRail: () => null,
  JournalGreeting: () => null,
  MergeCandidateBanner: () => null,
  RecordHeroCard: (props: Record<string, unknown>) => {
    mockHeroProps.current = props;
    return null;
  },
}));
jest.mock('../journalFeedItems', () => ({ buildJournalFeed: () => [] }));
jest.mock('../FeedStatus', () => ({ FeedFooter: () => null, OfflineBanner: () => null }));
jest.mock('../journalSelectors', () => ({
  filterEntries: (entries: unknown[]) => entries,
  formatDayHeaderTitle: () => 'Today',
  formatTodayLabel: () => 'Sunday',
  journalEmptyPrompt: (
    count: number,
    a: number,
    f: number,
    loading: boolean,
    error: string | null,
    unreadable?: { offerFreshStart: boolean } | null,
  ) => {
    // The unreadable-session case (GOO-535) runs the real selector: the screen's job is to
    // render what it says, including the secondary action.
    if (unreadable) {
      return jest.requireActual('../selectors/entries').journalEmptyPrompt(count, a, f, loading, error, unreadable);
    }
    return loading ? { text: 'Gathering your journal…', action: 'none' } : { text: 'Nothing here yet.', action: 'record' };
  },
}));
jest.mock('../../../hooks/useNetworkStatus', () => ({ useNetworkStatus: () => true }));
jest.mock('../../../store/journalStoreSelectors', () => ({
  selectDisplayEntries: (s: { entries: unknown[] }) => s.entries,
  selectTopInsight: () => null,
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
jest.mock('../../../services/onboardingProfile', () => ({ getOnboardingProfile: jest.fn().mockResolvedValue(null) }));
jest.mock('../../../store/onboardingSeedGate', () => ({ onboardingSeedFor: () => null }));

const mockStore = useJournalStore as unknown as jest.Mock & { getState: jest.Mock };

let state: Record<string, unknown>;
function setState(patch: Record<string, unknown>) {
  state = { ...state, ...patch };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  mockStore.getState = jest.fn(() => state);
}

const prompt = (id: string) => ({ id, text: `Prompt ${id}` });

beforeEach(() => {
  jest.clearAllMocks();
  mockMicGranted = true;
  mockHeroProps.current = {};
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

    await act(async () => {
      mockHeroProps.current.onDismissPrompt('a');
    });

    expect(retireServerPrompt).toHaveBeenCalledWith('a');
    await waitFor(() => expect(screen.getByText('Couldn’t save that. The prompt may come back.')).toBeTruthy());

    await fireEvent.press(screen.getByLabelText('Retry'));

    expect(resolvePrompt).toHaveBeenLastCalledWith('a', 'dismissed');
    await waitFor(() => expect(screen.queryByText('Couldn’t save that. The prompt may come back.')).toBeNull());
  });

  it('clamps the selected prompt when the pool shrinks, without springing back when it regrows', async () => {
    setState({ serverPrompts: [prompt('a'), prompt('b'), prompt('c')] });
    await render(<JournalTab />);
    await act(async () => {
      mockHeroProps.current.onPromptIndexChange(3);
    });
    expect(mockHeroProps.current.promptIndex).toBe(3);

    setState({ serverPrompts: [prompt('a')] });
    await screen.rerender(<JournalTab />);
    expect(mockHeroProps.current.promptIndex).toBe(1);

    setState({ serverPrompts: [prompt('a'), prompt('b'), prompt('c')] });
    await screen.rerender(<JournalTab />);
    expect(mockHeroProps.current.promptIndex).toBe(1);
  });

  // GOO-716: the screen used to hand the fallback over as bare text, so a take answering
  // the daily prompt that names a part was saved with no subject.
  it('records the daily prompt against the part it names', async () => {
    const text = 'What is the Critic trying to protect you from?';
    mockDayPrompt = { id: 'part:p1', text, source: 'part', subject: { kind: 'part', id: 'p1' } };
    setState({ serverPrompts: [] });
    await render(<JournalTab />);

    await act(async () => mockHeroProps.current.onPress());

    expect(mockBeginRecord).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ promptText: text, subject: { kind: 'part', id: 'p1' } }),
    );
  });

  it('records the generic open question with no subject when there is no daily prompt', async () => {
    setState({ serverPrompts: [] });
    await render(<JournalTab />);

    await act(async () => mockHeroProps.current.onPress());

    expect(mockBeginRecord).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ promptText: "What's asking for your attention right now?", subject: null }),
    );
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

it.each([false, null])('keeps the journal mounted with capture disabled when mic access is %s', async granted => {
  mockMicGranted = granted;
  await render(<JournalTab />);
  expect(screen.getByText('Your journal')).toBeTruthy();
  expect(mockHeroProps.current.recordDisabled).toBe(true);
  await act(async () => mockHeroProps.current.onPress());
  await act(async () => mockHeroProps.current.onRecordFree());
  expect(mockBeginRecord).not.toHaveBeenCalled();
  mockMicGranted = true;
  await screen.rerender(<JournalTab />);
  expect(mockHeroProps.current.recordDisabled).toBe(false);
  await act(async () => mockHeroProps.current.onPress());
  expect(mockBeginRecord).toHaveBeenCalled();
});

it('does not offer an inert record button in the empty journal without mic access', async () => {
  mockMicGranted = false;
  setState({ entries: [] });
  await render(<JournalTab />);
  expect(screen.getByText('Your entries will appear here. Microphone access is only needed to record.')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});
