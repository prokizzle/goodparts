import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import JournalTab from '../../../../app/(tabs)/journal';
import { useJournalStore } from '../../../store/journalStore';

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
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../firstCompletionHandoff', () => ({ firstCompletionHandoff: () => null }));
jest.mock('../../../services/firstCompletionSeen', () => ({
  hasSeenFirstCompletion: jest.fn().mockResolvedValue(true),
  markFirstCompletionSeen: jest.fn(),
}));
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({
    recording: false, duration: 0, partialTranscript: '', error: null, hint: null, beginRecord: jest.fn(() => false),
  }),
}));
jest.mock('../../../services/recordingFlowMessages', () => ({ formatRecordingDuration: () => '0:00' }));
jest.mock('../../navigation/PipelineJobsProvider', () => ({ usePipelineJobsContext: () => [] }));
jest.mock('../../navigation/AppTopBarInsetContext', () => ({ useAppTopBarContentOffset: () => 0 }));
jest.mock('../../navigation/peekSurfaceState', () => ({ pendingCounts: () => ({ activeCount: 0, failedCount: 0 }) }));
jest.mock('../../PermissionsGate', () => ({ PermissionsGate: () => null, usePermissions: () => ({ allGranted: true }) }));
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
  journalEmptyPrompt: (count: number, _a: number, _f: number, loading: boolean) =>
    loading ? { text: 'Gathering your journal…', action: 'none' } : { text: 'Nothing here yet.', action: 'record' },
}));
jest.mock('../../../hooks/useNetworkStatus', () => ({ useNetworkStatus: () => true }));
jest.mock('../../../store/journalStoreSelectors', () => ({
  selectDisplayEntries: (s: { entries: unknown[] }) => s.entries,
  selectTopInsight: () => null,
  selectLastEntryLabel: () => null,
  selectPartitionedJobs: () => ({ inFlight: [] }),
  selectGeneratedPrompts: () => [],
}));
jest.mock('../promptGenerator', () => ({
  pickPrompt: () => null,
  filterRecordAnswerablePrompts: (p: unknown[]) => p,
  buildPromptOptions: (server: { id: string; text: string }[]) => [...server, { id: null, text: 'Fallback' }],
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
  mockHeroProps.current = {};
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
});
