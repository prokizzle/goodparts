import React from 'react';
import { Linking, StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import EntryDetail from '../../../../app/entry/[id]';
import { useJournalStore } from '../../../store/journalStore';
import { CRISIS_RESOURCES } from '../../../data/crisisResources';
import { markFirstCompletionSeen } from '../../../services/firstCompletionSeen';

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockId = 'entry-1';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: mockId }),
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
jest.mock('../../ContentMenu', () => ({ ContentMenu: () => null }));
jest.mock('../../ReflectButton', () => ({ ReflectButton: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../services/firstCompletionSeen', () => ({ markFirstCompletionSeen: jest.fn() }));

const mockStore = useJournalStore as unknown as jest.Mock;

const LONG_TRANSCRIPT = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ').repeat(6);

function entry(id: string, status: string) {
  return {
    id,
    title: 'Sunday',
    status,
    transcript: LONG_TRANSCRIPT,
    createdAt: new Date('2026-08-09T10:00:00Z'),
    analysis: { summary: 'A pause.', themes: ['rest'], mood: { primary: 'calm' } },
  };
}

function mountStore(overrides: Record<string, unknown> = {}) {
  const state = {
    entries: [entry('entry-1', 'enriched'), entry('entry-2', 'enriched')],
    pipelineStatuses: {},
    watchPipeline: jest.fn(() => () => {}),
    loadEntryParts: jest.fn().mockResolvedValue([]),
    loadEntryPersons: jest.fn().mockResolvedValue([]),
    retryEntry: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  return state;
}

const mockMarkSeen = markFirstCompletionSeen as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockId = 'entry-1';
  mockMarkSeen.mockResolvedValue(undefined);
});

// GOO-726: someone who has read an enriched entry has seen what enrichment produces, so home's
// one-time handoff must not push that entry (or any other) at them when they come back.
describe('EntryDetail, the first-completion handoff', () => {
  it('marks the handoff seen once an enriched entry is open', async () => {
    mountStore();
    await render(<EntryDetail />);
    await waitFor(() => expect(mockMarkSeen).toHaveBeenCalledTimes(1));
  });

  it('leaves it unmarked while the entry is still in the pipeline, and marks it when it lands', async () => {
    const state = mountStore({ entries: [entry('entry-1', 'analyzing')] });
    const view = await render(<EntryDetail />);
    expect(mockMarkSeen).not.toHaveBeenCalled();

    mountStore({ ...state, pipelineStatuses: { 'entry-1': { status: 'enriched' } } });
    await view.rerender(<EntryDetail />);
    await waitFor(() => expect(mockMarkSeen).toHaveBeenCalledTimes(1));
  });

  it('leaves it unmarked for a failed entry, which shows nothing enrichment produces', async () => {
    mountStore({ entries: [entry('entry-1', 'failed')] });
    await render(<EntryDetail />);
    expect(mockMarkSeen).not.toHaveBeenCalled();
  });

  it('reports a failed write and keeps the entry on screen', async () => {
    const failure = new Error('storage full');
    mockMarkSeen.mockRejectedValue(failure);
    mountStore();
    await render(<EntryDetail />);

    await waitFor(() =>
      expect(Sentry.captureException).toHaveBeenCalledWith(failure, { tags: { flow: 'firstCompletionSeen' } }),
    );
    expect(screen.getAllByText('Sunday').length).toBeGreaterThan(0);
  });
});

describe('EntryDetail', () => {
  it('shows a failed parts load as an error with Retry, not as "No parts"', async () => {
    const loadEntryParts = jest.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ partId: 'p1', name: 'The Planner', roleCategory: 'manager', quote: 'Keep going', sentiment: null }]);
    mountStore({ loadEntryParts });

    await render(<EntryDetail />);

    await waitFor(() => expect(screen.getByText('Couldn’t load the parts and people for this entry.')).toBeTruthy());
    expect(screen.queryByText('No parts surfaced in this entry.')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByLabelText('Open the The Planner part')).toBeTruthy());
    expect(loadEntryParts).toHaveBeenCalledTimes(2);
  });

  it('shows skeleton rows while parts load', async () => {
    mountStore({ loadEntryParts: jest.fn(() => new Promise(() => {})) });
    await render(<EntryDetail />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
  });

  it('gives the empty parts section one action', async () => {
    mountStore();
    await render(<EntryDetail />);
    await waitFor(() => expect(screen.getByText('No parts surfaced in this entry.')).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'See all your parts' }));
    expect(mockPush).toHaveBeenCalledWith('/parts');
  });

  it('renders the date line with tabular numerals', async () => {
    mountStore();
    await render(<EntryDetail />);
    const dateLine = screen.getByText(/·/);
    expect(StyleSheet.flatten(dateLine.props.style).fontVariant).toEqual(['tabular-nums']);
  });

  it('shows a failed retry inline under the button, and clears it on the next try', async () => {
    const retryEntry = jest.fn().mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(new Promise(() => {}));
    mountStore({ entries: [entry('entry-1', 'failed')], retryEntry });

    await render(<EntryDetail />);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry analysis' }));

    await waitFor(() => expect(screen.getByText(/Couldn’t restart the analysis/)).toBeTruthy());
    expect(Sentry.captureException).toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Retry analysis' }));
    expect(screen.queryByText(/Couldn’t restart the analysis/)).toBeNull();
  });

  it('ignores a second tap while a retry is still in flight', async () => {
    // The button stayed enabled until the RPC and its loadAll both settled, which is long
    // enough to double-tap through. The server bills the first call as the free failed-entry
    // retry and every concurrent one as a metered re-run, so a double tap spent the user's
    // daily allowance and enqueued duplicate pipelines (GOO-659).
    const retryEntry = jest.fn().mockReturnValue(new Promise(() => {}));
    mountStore({ entries: [entry('entry-1', 'failed')], retryEntry });

    await render(<EntryDetail />);
    const button = screen.getByRole('button', { name: 'Retry analysis' });
    await fireEvent.press(button);
    await fireEvent.press(button);

    expect(retryEntry).toHaveBeenCalledTimes(1);
  });

  it('shows the daily-allowance copy for a quota refusal and keeps it out of Sentry', async () => {
    // The cap is the server refusing on purpose. Reported as a fault it would both bury real
    // pipeline failures in Sentry and tell a user who simply used their five re-runs that
    // their connection is broken (GOO-659).
    (Sentry.captureException as jest.Mock).mockClear();
    const retryEntry = jest
      .fn()
      .mockRejectedValueOnce(new Error('reanalyze_daily_quota_exceeded [code=P0001]'));
    mountStore({ entries: [entry('entry-1', 'failed')], retryEntry });

    await render(<EntryDetail />);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry analysis' }));

    await waitFor(() =>
      expect(screen.getByText(/re-run the analysis five times today/)).toBeTruthy(),
    );
    expect(screen.queryByText(/Couldn’t restart the analysis/)).toBeNull();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('does not carry an expanded transcript over to the next entry', async () => {
    mountStore();
    const view = await render(<EntryDetail />);
    await fireEvent.press(screen.getByRole('button', { expanded: false }));
    expect(screen.getByRole('button', { expanded: true })).toBeTruthy();

    mockId = 'entry-2';
    await view.rerender(<EntryDetail />);
    expect(screen.queryByRole('button', { expanded: true })).toBeNull();
    expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
  });

  describe('crisis resources', () => {
    function withEntry(overrides: Record<string, unknown>) {
      mountStore({ entries: [{ ...entry('entry-1', 'enriched'), ...overrides }] });
    }

    it('is absent for an ordinary entry', async () => {
      mountStore();
      await render(<EntryDetail />);
      expect(screen.queryByText(CRISIS_RESOURCES.heading)).toBeNull();
    });

    it('shows when the transcript matches', async () => {
      withEntry({ transcript: 'i dont want to be here anymore' });
      await render(<EntryDetail />);
      expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    });

    it('shows when only the reflection matches', async () => {
      withEntry({ analysis: { summary: 'Thoughts of suicide surfaced.', themes: [], mood: { primary: 'low' } } });
      await render(<EntryDetail />);
      expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    });

    it('shows when analysis failed', async () => {
      withEntry({ status: 'failed', analysis: undefined, transcript: 'i want to hurt myself' });
      await render(<EntryDetail />);
      expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    });

    it('shows while analysis is still running', async () => {
      withEntry({ status: 'analyzing', analysis: undefined, transcript: 'i want to hurt myself' });
      await render(<EntryDetail />);
      expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    });

    // [id] is a dynamic route: moving to the next entry re-renders this screen rather than
    // mounting a new one, so a failure message from one entry must not carry to the next.
    it('does not carry a failed-open message over to the next entry', async () => {
      const crisis = { transcript: 'i want to hurt myself' };
      mountStore({
        entries: [{ ...entry('entry-1', 'enriched'), ...crisis }, { ...entry('entry-2', 'enriched'), ...crisis }],
      });
      jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no dialer'));

      const view = await render(<EntryDetail />);
      await fireEvent.press(screen.getByRole('button', { name: CRISIS_RESOURCES.actions[0].accessibilityLabel }));
      await waitFor(() => expect(screen.getByText(CRISIS_RESOURCES.fallback)).toBeTruthy());

      mockId = 'entry-2';
      await view.rerender(<EntryDetail />);
      expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
      expect(screen.queryByText(CRISIS_RESOURCES.fallback)).toBeNull();
    });
  });
});
