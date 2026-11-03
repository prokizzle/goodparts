import React from 'react';
import { formatEntryDate } from '../journalEntrySelectors';
import { Linking, StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import EntryDetail from '../../../../app/entry/[id]';
import { useJournalStore } from '../../../store/journalStore';
import { CRISIS_RESOURCES } from '../../../data/crisisResources';
import { markFirstCompletionSeen } from '../../../services/firstCompletionSeen';
import { REFLECTION_WAIT_MS } from '../../../store/entryReflection';
import { recallCitations } from '../../recall/recallCitations';
import { systemRows } from '../../system/systemRows';
import type { SystemEdge } from '../../../supabase/systemEdgesMapper';

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockId = 'entry-1';

jest.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRoute: () => ({ key: 'route-1', name: '[id]' }),
  useLocalSearchParams: () => ({ id: mockId }),
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn() }),
  useIsFocused: () => true,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
// The upgrade link and the trial moment (GOO-1151): mid-trial, so no close-of-trial line.
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({ showPaywall: jest.fn(), trialMoment: 'none' }),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
// Records its props, so a letter can be held to copy-only (GOO-787).
const mockContentMenu = jest.fn((_props: unknown) => null);
jest.mock('../../ContentMenu', () => ({ ContentMenu: (props: unknown) => mockContentMenu(props) }));
jest.mock('../../ReflectButton', () => ({ ReflectButton: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../services/firstCompletionSeen', () => ({ markFirstCompletionSeen: jest.fn() }));
let mockLoadErrorReviewed = false;
jest.mock('../entryDetailCopy', () => {
  const actual = jest.requireActual('../entryDetailCopy');
  return Object.defineProperty({ ...actual }, 'ENTRY_LOAD_ERROR_REVIEWED', { get: () => mockLoadErrorReviewed });
});
jest.mock('../../../supabase/config', () => ({}));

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
    uid: 'u1',
    accountDataGeneration: 0,
    entries: [entry('entry-1', 'enriched'), entry('entry-2', 'enriched')],
    detachedEntries: {},
    loadEntry: jest.fn().mockResolvedValue(null),
    pipelineStatuses: {},
    watchPipeline: jest.fn(() => () => {}),
    watchReflection: jest.fn(() => () => {}),
    loadEntryParts: jest.fn().mockResolvedValue([]),
    loadEntryPersons: jest.fn().mockResolvedValue([]),
    retryEntry: jest.fn().mockResolvedValue(undefined),
    entryDeletesInFlight: [],
    ...overrides,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  return state;
}

const mockMarkSeen = markFirstCompletionSeen as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockId = 'entry-1';
  mockLoadErrorReviewed = false;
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

// GOO-763: the reflection is written after 'enriched', when the pipeline watcher has stopped.
describe('EntryDetail, a reflection that lands after the entry finished', () => {
  it('listens on a just-finished entry until its window closes, and shows the reflection once the store has it', async () => {
    const unsubscribe = jest.fn();
    const watchReflection = jest.fn(() => unsubscribe);
    const finishedAt = Date.now() - 2_000;
    const state = mountStore({
      watchReflection,
      pipelineStatuses: { 'entry-1': { status: 'enriched', fraction: 1, finishedAt } },
    });
    const view = await render(<EntryDetail />);
    expect(watchReflection).toHaveBeenCalledWith('entry-1', finishedAt + REFLECTION_WAIT_MS);
    expect(screen.getByText('Summary')).toBeTruthy();

    const base = entry('entry-1', 'enriched');
    const withReflection = { ...base, analysis: { ...base.analysis, reflection: 'A part of you kept watch.' } };
    mountStore({ ...state, entries: [withReflection] });
    await view.rerender(<EntryDetail />);

    expect(screen.getByText('A part of you kept watch.')).toBeTruthy();
    expect(screen.getByText('Reflection')).toBeTruthy();
    // Still listening, to the same deadline: a reanalysis can replace or clear the reflection it
    // just showed. The stored value changed, so the watcher restarted with a fresh read.
    expect(watchReflection).toHaveBeenCalledTimes(2);
    expect(watchReflection).toHaveBeenLastCalledWith('entry-1', finishedAt + REFLECTION_WAIT_MS);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    await view.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(2);
  });

  // Copilot on #627: the reload on 'enriched' can read the row before the reflection is written
  // and land after the watcher applied it. The watcher restarts on that overwrite, so its fresh
  // read restores the reflection instead of leaving the card on Summary.
  it('restarts the watcher when a reload puts the stored reflection back to none', async () => {
    const watchReflection = jest.fn(() => () => {});
    const base = entry('entry-1', 'enriched');
    const pipelineStatuses = { 'entry-1': { status: 'enriched' as const, fraction: 1, finishedAt: Date.now() - 2_000 } };
    const state = mountStore({
      watchReflection,
      entries: [{ ...base, analysis: { ...base.analysis, reflection: 'Applied by the watcher.' } }],
      pipelineStatuses,
    });
    const view = await render(<EntryDetail />);
    expect(watchReflection).toHaveBeenCalledTimes(1);

    mountStore({ ...state, entries: [base] });
    await view.rerender(<EntryDetail />);
    expect(watchReflection).toHaveBeenCalledTimes(2);
  });

  it('listens on a just-finished entry that already shows a reflection', async () => {
    const watchReflection = jest.fn(() => () => {});
    const base = entry('entry-1', 'enriched');
    mountStore({
      watchReflection,
      entries: [{ ...base, analysis: { ...base.analysis, reflection: 'From the first analysis.' } }],
      pipelineStatuses: { 'entry-1': { status: 'enriched', fraction: 1, finishedAt: Date.now() - 2_000 } },
    });
    await render(<EntryDetail />);
    expect(watchReflection).toHaveBeenCalledWith('entry-1', expect.any(Number));
  });

  it('does not listen on an entry that finished long ago', async () => {
    const watchReflection = jest.fn(() => () => {});
    mountStore({
      watchReflection,
      entries: [{ ...entry('entry-1', 'enriched'), updatedAt: new Date('2026-08-09T10:05:00Z') }],
    });
    await render(<EntryDetail />);
    expect(watchReflection).not.toHaveBeenCalled();
  });
});

describe('EntryDetail', () => {
  it('renders the populated analysis sections and opens a part', async () => {
    mountStore({
      entries: [
        {
          ...entry('entry-1', 'enriched'),
          analysis: {
            summary: 'A pause.',
            reflection: 'A part stayed watchful.',
            themes: ['rest'],
            mood: { primary: 'calm' },
          },
        },
      ],
      loadEntryParts: jest.fn().mockResolvedValue([
        { partId: 'p1', name: 'The Planner', roleCategory: 'manager', quote: 'Keep going', sentiment: null },
      ]),
      loadEntryPersons: jest.fn().mockResolvedValue([
        { personId: 'person-1', name: 'Mara', context: 'A trusted friend' },
      ]),
    });

    await render(<EntryDetail />);

    expect(screen.getByText('The feel')).toBeTruthy();
    expect(screen.getByText('calm')).toBeTruthy();
    expect(screen.getByText('rest')).toBeTruthy();
    expect(screen.getByText('A part stayed watchful.')).toBeTruthy();
    expect(screen.getByText('“Keep going”')).toBeTruthy();
    expect(screen.getByText('People & places')).toBeTruthy();
    expect(screen.getByText('A trusted friend')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Open the The Planner part' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/part/[id]', params: { id: 'p1' } });
  });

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

  // GRK-17: reanalyze_entry refuses an entry under a begun delete with entry_deleting.
  it('says the entry is being deleted when Retry meets a delete stamp, and keeps it out of Sentry', async () => {
    (Sentry.captureException as jest.Mock).mockClear();
    const retryEntry = jest.fn().mockRejectedValueOnce(new Error('entry_deleting [code=P0001]'));
    mountStore({ entries: [entry('entry-1', 'failed')], retryEntry });

    await render(<EntryDetail />);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry analysis' }));

    await waitFor(() => expect(screen.getByText('This entry is being deleted. Delete it again to finish.')).toBeTruthy());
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

    it('shows when only the summary matches', async () => {
      withEntry({ analysis: { summary: 'Thoughts of suicide surfaced.', themes: [], mood: { primary: 'low' } } });
      await render(<EntryDetail />);
      expect(screen.getByText(CRISIS_RESOURCES.heading)).toBeTruthy();
    });

    // Decision 019 scans every generated text the screen shows. The worker writes no reflection
    // for a crisis entry, so this is the backstop for one that slips through (GOO-763).
    it('shows when only the reflection matches', async () => {
      withEntry({
        analysis: {
          summary: 'A quiet evening.',
          reflection: 'It sounds like part of you has thoughts of suicide. What does it need?',
          themes: [],
          mood: { primary: 'low' },
        },
      });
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

// GOO-787: an unsent letter says who it is to, and never leaves through the share sheet.
describe('EntryDetail, an unsent letter', () => {
  const letterEntry = { ...entry('entry-1', 'enriched'), letter: { kind: 'to_part', partId: 'p1', name: 'The Critic' } };

  it('names who the letter is to, by the part’s current name', async () => {
    mountStore({ entries: [letterEntry], parts: [{ id: 'p1', name: 'The Inner Critic' }], mentions: [] });
    await render(<EntryDetail />);
    expect(screen.getByText('Unsent letter · To The Inner Critic')).toBeTruthy();
  });

  it('offers copy but never share', async () => {
    mountStore({ entries: [letterEntry], parts: [], mentions: [] });
    await render(<EntryDetail />);
    expect(mockContentMenu).toHaveBeenLastCalledWith(expect.objectContaining({ shareable: false }));
  });

  it('leaves a plain entry shareable, with no letter line', async () => {
    mountStore();
    await render(<EntryDetail />);
    expect(mockContentMenu).toHaveBeenLastCalledWith(expect.objectContaining({ shareable: true }));
    expect(screen.queryByText(/Unsent letter/)).toBeNull();
  });
});

// GOO-784: imported past writing is marked apart from lived entries, dated by when it was written,
// and never leaves through the share sheet.
describe('EntryDetail, an imported entry', () => {
  it('says it is from past writing, dates it by when it was written, and offers copy but never share', async () => {
    const imported = { ...entry('entry-1', 'enriched'), source: 'import', occurredAt: new Date('2023-04-05T12:00:00Z') };
    mountStore({ entries: [imported], parts: [], mentions: [] });
    await render(<EntryDetail />);
    expect(screen.getByText('From your past writing')).toBeTruthy();
    expect(screen.getByText(formatEntryDate(new Date('2023-04-05T12:00:00Z')).date)).toBeTruthy();
    expect(mockContentMenu).toHaveBeenLastCalledWith(expect.objectContaining({ shareable: false }));
  });

  it('heads an undated, untitled import Imported', async () => {
    const imported = { ...entry('entry-1', 'enriched'), title: undefined, source: 'import' };
    mountStore({ entries: [imported], parts: [], mentions: [] });
    await render(<EntryDetail />);
    expect(screen.getByText('Imported')).toBeTruthy();
  });

  it('leaves a take unmarked', async () => {
    mountStore();
    await render(<EntryDetail />);
    expect(screen.queryByText('From your past writing')).toBeNull();
  });
});

// GOO-1047: the store holds the feed's newest page, and quote-backs, recall, the system view and
// letters open older entries. Entry detail reads one by id: loading while it reads, the entry once
// held, "Entry not found" only when the server confirms it is gone, and Retry when the read failed.
describe('EntryDetail, an entry outside the feed', () => {
  const OLD = '0d1e2f30-4152-4637-8899-aabbccddeeff';
  const older = { ...entry(OLD, 'enriched'), title: 'An older Sunday', transcript: 'An older take.' };

  /** A store whose loadEntry holds what it reads, as the real one does. */
  function mountOutsideFeed(read: () => Promise<unknown>) {
    const state = mountStore({ entries: [entry('entry-1', 'enriched')] }) as Record<string, unknown> & {
      detachedEntries: Record<string, unknown>;
      loadEntry: jest.Mock;
    };
    state.loadEntry.mockImplementation(async (id: string) => {
      const value = await read();
      if (value) state.detachedEntries = { ...state.detachedEntries, [id]: value };
      return value;
    });
    return state;
  }

  it('reads it by id while showing loading, then shows it', async () => {
    mockId = OLD;
    let resolve!: (v: unknown) => void;
    const state = mountOutsideFeed(() => new Promise((r) => { resolve = r; }));
    const view = await render(<EntryDetail />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('Entry not found')).toBeNull();
    expect(state.loadEntry).toHaveBeenCalledWith(OLD);
    resolve(older);
    await waitFor(() => expect(state.loadEntry).toHaveBeenCalledTimes(1));
    await view.rerender(<EntryDetail />);
    await waitFor(() => expect(screen.getByText('An older Sunday')).toBeTruthy());
  });

  it('shows an entry already held without reading it again', async () => {
    mockId = OLD;
    const state = mountStore({ entries: [], detachedEntries: { [OLD]: older } });
    await render(<EntryDetail />);
    expect(screen.getByText('An older Sunday')).toBeTruthy();
    expect(state.loadEntry).not.toHaveBeenCalled();
  });

  it('says Entry not found only when the server confirms it is gone or another account\'s', async () => {
    mockId = OLD;
    mountOutsideFeed(async () => null);
    await render(<EntryDetail />);
    await waitFor(() => expect(screen.getByText('Entry not found')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('offers Retry when the read failed, not "not found", and reads again on Retry', async () => {
    mockId = OLD;
    let fail = true;
    const state = mountOutsideFeed(async () => {
      if (fail) throw new Error('offline');
      return older;
    });
    const view = await render(<EntryDetail />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(state.loadEntry).toHaveBeenCalledTimes(2));
    await view.rerender(<EntryDetail />);
    await waitFor(() => expect(screen.getByText('An older Sunday')).toBeTruthy());
  });

  it('says it could not load, once that sentence is reviewed', async () => {
    mockLoadErrorReviewed = true;
    mockId = OLD;
    mountOutsideFeed(async () => { throw new Error('offline'); });
    await render(<EntryDetail />);
    await waitFor(() => expect(screen.getByText('Couldn’t load this entry. Check your connection.')).toBeTruthy());
    expect(screen.queryByText('Entry not found')).toBeNull();
  });

  it('reads again for the new account when the account changes', async () => {
    mockId = OLD;
    const state = mountOutsideFeed(async () => null);
    const view = await render(<EntryDetail />);
    await waitFor(() => expect(screen.getByText('Entry not found')).toBeTruthy());
    state.uid = 'u2';
    await view.rerender(<EntryDetail />);
    await waitFor(() => expect(state.loadEntry).toHaveBeenCalledTimes(2));
  });

  it('says Entry not found for a route with no id, without reading', async () => {
    mockId = '';
    const state = mountStore();
    await render(<EntryDetail />);
    expect(screen.getByText('Entry not found')).toBeTruthy();
    expect(state.loadEntry).not.toHaveBeenCalled();
  });

  it('waits on loading, not "not found", until the account is known (a cold-start link)', async () => {
    mockId = OLD;
    const state = mountOutsideFeed(async () => older);
    state.uid = null;
    const view = await render(<EntryDetail />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('Entry not found')).toBeNull();
    expect(state.loadEntry).not.toHaveBeenCalled();
    state.uid = 'u1';
    await view.rerender(<EntryDetail />);
    await waitFor(() => expect(state.loadEntry).toHaveBeenCalledWith(OLD));
  });

  it('re-reads a held entry whose pipeline settled while the feed was loading', async () => {
    mockId = OLD;
    const state = mountStore({
      entries: [],
      detachedEntries: { [OLD]: { ...older, status: 'received', analysis: undefined } },
      pipelineStatuses: { [OLD]: { status: 'enriched' } },
    }) as Record<string, unknown> & { loadEntry: jest.Mock };
    state.loadEntry.mockResolvedValue(older);
    await render(<EntryDetail />);
    await waitFor(() => expect(state.loadEntry).toHaveBeenCalledWith(OLD));
  });

  it('does not re-read a held entry that already matches its pipeline', async () => {
    mockId = OLD;
    const state = mountStore({
      entries: [],
      detachedEntries: { [OLD]: older },
      pipelineStatuses: { [OLD]: { status: 'enriched' } },
    }) as Record<string, unknown> & { loadEntry: jest.Mock };
    await render(<EntryDetail />);
    expect(state.loadEntry).not.toHaveBeenCalled();
  });

  // Each link that names an older entry: the id it routes with opens that entry by id.
  const recallId = recallCitations([OLD], { entries: [older], parts: [], mentions: [] })[0].href.params.id;
  const edge: SystemEdge = {
    id: 'edge-1', type: 'supportive',
    source: { id: 'p-guard', name: 'The Guard', role: 'MANAGER' },
    target: { id: 'p-small', name: 'The Small One', role: 'EXILE' },
    entries: [{ id: OLD, createdAt: '2026-08-01T10:00:00Z' }],
  } as SystemEdge;
  const systemId = systemRows({ status: 'ready', value: [edge] }, [])[0].entries[0].route.params.id;
  // A quote card's "Open entry" sends its quoteBack.sourceEntryId (PromptCardList.test.tsx), which
  // Home routes to /entry/[id] unchanged (app/(tabs)/journal.tsx openEntry).
  const quoteId = { quotedSnippet: 'The meeting kept me up.', sourceEntryId: OLD }.sourceEntryId;

  it.each([
    ['a quote card', quoteId],
    ['a recall citation', recallId],
    ['a system row', systemId],
  ])('opens the entry %s links to when the feed does not hold it', async (_source, id) => {
    mockId = id;
    const state = mountOutsideFeed(async () => older);
    const view = await render(<EntryDetail />);
    expect(state.loadEntry).toHaveBeenCalledWith(OLD);
    await view.rerender(<EntryDetail />);
    await waitFor(() => expect(screen.getByText('An older Sunday')).toBeTruthy());
  });
});

// GOO-1040: the delete copy is reviewed (GRK-10, GRK-13), so a settled entry's menu carries the
// destructive Delete entry action; EntryDetailDelete.test.tsx covers the flow and the hidden state.
describe('EntryDetail, with the delete copy reviewed', () => {
  it('offers Delete entry as a destructive action', async () => {
    mountStore();
    await render(<EntryDetail />);
    expect(mockContentMenu).toHaveBeenLastCalledWith(
      expect.objectContaining({
        actions: [expect.objectContaining({ id: 'delete', label: 'Delete entry', destructive: true })],
      }),
    );
  });
});
