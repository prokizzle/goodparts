import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { HitTarget } from '../../../design-tokens/spacing';
import { confirmDestructive } from '../../primitives/confirmDestructive';
import HistoryScreen from '../../../../app/history';
import { useJournalStore } from '../../../store/journalStore';
import type { PipelineJob } from '../../../data/pipeline';

const mockBack = jest.fn();
const mockPush = jest.fn();
let mockOnline = true;
// What usePipelineJobs() returns: the live pipeline jobs, joined to their entries by id.
let mockJobs: Pick<PipelineJob, 'id' | 'state'>[] = [];

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, navigate: jest.fn(), replace: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
jest.mock('../../primitives/confirmDestructive', () => ({ confirmDestructive: jest.fn() }));
// A marker per glyph, with no text, so which glyph the empty prompt wears is checkable.
jest.mock('../../GoodPartsIcon', () => {
  const { View } = jest.requireActual('react-native');
  return { GoodPartsIcon: ({ name }: { name: string }) => <View testID={`icon-${name}`} /> };
});
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../../hooks/usePipelineJobs', () => ({ usePipelineJobs: () => mockJobs }));
jest.mock('../../../hooks/useNetworkStatus', () => ({ useNetworkStatus: () => mockOnline }));
jest.mock('../../../store/journalStoreSelectors', () => ({
  selectDisplayEntries: (s: { entries: unknown[] }) => s.entries,
  selectPartitionedJobs: jest.requireActual('../../../store/journalStoreSelectors').selectPartitionedJobs,
}));
// A marker per row, so which entries the feed shows, and which of them are still in the
// pipeline, is checkable.
jest.mock('../JournalFeedRow', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    JournalFeedRow: ({ item }: { item: { value: { id: string }; job?: unknown } }) => (
      <Text testID="feed-row">{`${item.value.id}${item.job ? ' (processing)' : ''}`}</Text>
    ),
  };
});

const mockStore = useJournalStore as unknown as jest.Mock & { getState: jest.Mock };

let state: Record<string, unknown>;
function setState(patch: Record<string, unknown>) {
  state = { ...state, ...patch };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  mockStore.getState = jest.fn(() => state);
}

const managerEntry = (id: string) => ({ id, parts: [{ name: 'The Critic', roleCategory: 'manager' }] });
/** The glyph inside the empty prompt that shows `text`. The mic is the record control's glyph, and
 *  History cannot record (GOO-726). */
const expectPromptGlyph = (text: string, glyph: string) => {
  const frame = screen.getByText(text).parent;
  if (!frame) throw new Error(`No frame holds "${text}"`);
  expect(within(frame).getByTestId(`icon-${glyph}`)).toBeTruthy();
  expect(within(frame).queryByTestId('icon-mic')).toBeNull();
};
const rowIds = () => screen.queryAllByTestId('feed-row').map((row) => String(row.props.children));
const feedList = () => screen.getByTestId('history-feed');

beforeEach(() => {
  jest.clearAllMocks();
  mockOnline = true;
  mockJobs = [];
  state = {};
  setState({
    entries: [managerEntry('e1'), managerEntry('e2')],
    isLoading: false,
    error: null,
    sessionUnreadable: null,
    pendingTranscriptions: [],
    hasMoreEntries: true,
    isLoadingMore: false,
    entriesPageError: null,
    loadMoreEntries: jest.fn(),
    initialize: jest.fn(),
  });
});

describe('HistoryScreen', () => {
  it('shows every loaded entry under a "Your journal" title, with a way back', async () => {
    await render(<HistoryScreen />);

    expect(screen.getByRole('header', { name: 'Your journal' })).toBeTruthy();
    expect(rowIds()).toEqual(['e1', 'e2']);

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('shows the empty prompt as text only, promising no record action it does not have', async () => {
    setState({ entries: [] });
    await render(<HistoryScreen />);

    const text = 'Nothing here yet. Your entries will show up here.';
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: text })).toBeNull();
    expect(screen.queryByText(/Speak when you/)).toBeNull();
    // Nor a mic in the prompt's frame, which is how home draws its record prompt.
    expectPromptGlyph(text, 'book');
  });

  // The pending take's panel lives in the tab tree's top bar, which History does not have.
  it.each([
    ['running', { status: 'transcribing' }, 'Your first entry is on its way.'],
    ['failed', { status: 'failed' }, 'Your first entry needs you. Go back to the home tab to see it.'],
  ])('does not point a %s first take at a panel up top', async (_state, take, text) => {
    setState({ entries: [], pendingTranscriptions: [{ jobId: 'j1', durationSec: 3, createdAt: 1, ...take }] });
    await render(<HistoryScreen />);

    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText(/panel up top/)).toBeNull();
    expectPromptGlyph(text, 'book');
  });

  // History is pushed on the root stack beside (tabs), so the jobs PipelineJobsProvider shares
  // with the tab tree never reach it. Read from that context, they would be empty here, and an
  // entry still in the pipeline would show as finished.
  it('reads the pipeline jobs itself, so an entry still being analysed shows as one', async () => {
    mockJobs = [
      { id: 'e1', state: 'running' },
      { id: 'e2', state: 'done' },
    ];

    await render(<HistoryScreen />);

    expect(rowIds()).toEqual(['e1 (processing)', 'e2']);
  });

  it('heads the unfiltered feed "All", not "Recent", which is home\'s strip of the newest', async () => {
    await render(<HistoryScreen />);

    expect(screen.getByText('All')).toBeTruthy();
    expect(screen.queryByText('Recent')).toBeNull();
  });

  it('shows skeleton rows while the first load is in flight', async () => {
    setState({ entries: [], isLoading: true });
    await render(<HistoryScreen />);

    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('Gathering your journal…')).toBeNull();
  });

  it('keeps retry on the empty prompt after a failed load', async () => {
    setState({ entries: [], error: 'TypeError: Network request failed' });
    await render(<HistoryScreen />);

    expectPromptGlyph("Couldn't reach your journal. Tap to try again.", 'refresh');
    await fireEvent.press(screen.getByRole('button', { name: "Couldn't reach your journal. Tap to try again." }));

    expect(state.initialize).toHaveBeenCalledTimes(1);
  });
});

describe('HistoryScreen, filtering', () => {
  it('offers to clear a filter that matches nothing, and clearing it shows every entry again', async () => {
    await render(<HistoryScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Exile' }));

    expect(rowIds()).toEqual([]);
    expectPromptGlyph('No entries match this filter.', 'book');
    await fireEvent.press(screen.getByRole('button', { name: 'No entries match this filter.' }));

    expect(rowIds()).toEqual(['e1', 'e2']);
    expect(screen.queryByText('No entries match this filter.')).toBeNull();
  });

  it('shows only the entries a filter matches', async () => {
    setState({ entries: [managerEntry('e1'), { id: 'e2', parts: [{ name: 'Little one', roleCategory: 'exile' }] }] });
    await render(<HistoryScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Exile' }));

    expect(rowIds()).toEqual(['e2']);
  });
});

describe('HistoryScreen, pagination', () => {
  it('loads the next page at the end of an unfiltered feed, online, with more to load', async () => {
    await render(<HistoryScreen />);

    await fireEvent(feedList(), 'endReached');

    expect(state.loadMoreEntries).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['offline', () => { mockOnline = false; }],
    ['with nothing more to load', () => setState({ hasMoreEntries: false })],
    ['while a page is already loading', () => setState({ isLoadingMore: true })],
    ['after a page failed', () => setState({ entriesPageError: "Couldn't load more entries." })],
  ])('does not load another page %s', async (_when, arrange) => {
    arrange();
    await render(<HistoryScreen />);

    await fireEvent(feedList(), 'endReached');

    expect(state.loadMoreEntries).not.toHaveBeenCalled();
  });

  it('does not load another page under a filter', async () => {
    await render(<HistoryScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Manager' }));

    await fireEvent(feedList(), 'endReached');

    expect(state.loadMoreEntries).not.toHaveBeenCalled();
  });

  it('retries a failed page from the footer when online', async () => {
    setState({ entriesPageError: "Couldn't load more entries." });
    await render(<HistoryScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

    expect(state.loadMoreEntries).toHaveBeenCalledTimes(1);
  });

  it('does nothing from the footer retry while offline, and says why', async () => {
    mockOnline = false;
    setState({ entriesPageError: "Couldn't load more entries." });
    await render(<HistoryScreen />);

    expect(screen.getByText("You're offline. Reconnect to load more entries.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

    expect(state.loadMoreEntries).not.toHaveBeenCalled();
  });
});

// A copy of the home tab's cases: both screens keep this control (GOO-535).
describe('HistoryScreen, unreadable session (GOO-535)', () => {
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
    await render(<HistoryScreen />);

    expect(screen.getByText(unreadableText)).toBeTruthy();
    expect(screen.queryByText('Start fresh on this device')).toBeNull();
    expect(screen.queryByLabelText('Start fresh on this device')).toBeNull();
  });

  it('keeps retry on the prompt itself', async () => {
    unreadable(true);
    await render(<HistoryScreen />);

    await fireEvent.press(screen.getByText(unreadableText));

    expect(state.initialize).toHaveBeenCalledTimes(1);
    expect(state.startFresh).not.toHaveBeenCalled();
  });

  it('shows the fresh-start control once offered, as a button with a full hit target', async () => {
    unreadable(true);
    await render(<HistoryScreen />);

    const control = screen.getByRole('button', { name: 'Start fresh on this device' });
    expect(screen.getByText('Start fresh on this device')).toBeTruthy();
    expect(StyleSheet.flatten(control.props.style).minHeight).toBeGreaterThanOrEqual(HitTarget);
  });

  it('asks for confirmation with the approved copy, and starts fresh only on confirm', async () => {
    unreadable(true);
    await render(<HistoryScreen />);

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
    await render(<HistoryScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Start fresh on this device' }));

    // Cancel is the alert's own button: onConfirm is simply never called.
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(state.startFresh).not.toHaveBeenCalled();
    expect(state.initialize).not.toHaveBeenCalled();
  });
});
