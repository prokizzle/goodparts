/**
 * Deleting an entry from its detail screen (GOO-1040), with the copy flag switched on per test.
 * The flow itself is covered in services/__tests__/entryDeleteFlow.test.ts; this holds the screen
 * to when it offers the action, what it asks, and what it shows for each result.
 */
import React from 'react';
import { AccessibilityInfo, Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import EntryDetail from '../../../../app/entry/[id]';
import { useJournalStore } from '../../../store/journalStore';
import { DELETE_ENTRY_COPY, DELETE_ENTRY_STAMP_COPY, refusalMessage } from '../deleteEntryCopy';
import type { EntryDeleteResult } from '../../../services/entryDeleteFlow';
import { ENTRY_DELETE_REVIEW_COPY } from '../libraryDeleteCopy';

const mockBack = jest.fn();
const mockPush = jest.fn();
const mockBreadcrumb = jest.fn();
const mockReadFacts = jest.fn();
const mockHandOff = jest.fn((_uid: string | null, _items: unknown[]) => '7');
// GOO-1041: the review offer is the covered module's call; by default it offers nothing.
const mockLoadReview = jest.fn(async (..._args: unknown[]) => ({ items: [] as unknown[], error: null as unknown }));
let mockReviewed = true;
let mockUnavailable = false;
let mockFocused = true;
let mockPersonDeleteUnavailable = false;
const mockCollectionWithdrawnFor = jest.fn(async (_uid: string | null) => false);

jest.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRoute: () => ({ key: 'route-1', name: '[id]' }),
  useLocalSearchParams: () => ({ id: 'entry-1' }),
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn() }),
  useIsFocused: () => mockFocused,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: (...args: unknown[]) => mockBreadcrumb(...args) }));
jest.mock('../../../supabase/entryDeleteReviewReads', () => ({
  readEntryDeleteReviewFacts: (...args: unknown[]) => mockReadFacts(...args),
}));
jest.mock('../../../services/entryDeleteReviewOffer', () => ({
  loadEntryDeleteReview: (...args: unknown[]) => mockLoadReview(...args),
  handOffReview: (uid: string | null, items: unknown[]) => mockHandOff(uid, items),
}));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: Object.assign(jest.fn(), { getState: jest.fn() }) }));
// The upgrade link and the trial moment (GOO-1151): mid-trial, so no close-of-trial line.
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({ showPaywall: jest.fn(), trialMoment: 'none' }),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
const mockContentMenu = jest.fn((_props: unknown) => null);
jest.mock('../../ContentMenu', () => ({ ContentMenu: (props: unknown) => mockContentMenu(props) }));
jest.mock('../../ReflectButton', () => ({ ReflectButton: () => null }));
jest.mock('../EntryResidencyBlock', () => ({ EntryResidencyBlock: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../services/firstCompletionSeen', () => ({ markFirstCompletionSeen: jest.fn(async () => undefined) }));
jest.mock('../../../services/entryDeleteWithdrawal', () => ({
  collectionWithdrawnFor: (uid: string | null) => mockCollectionWithdrawnFor(uid),
}));
jest.mock('../../../services/entryDeleteAvailability', () => ({ isEntryDeleteUnavailable: () => mockUnavailable }));
jest.mock('../../../services/personDeleteAvailability', () => ({
  isPersonDeleteUnavailable: () => mockPersonDeleteUnavailable,
}));
// defineProperty, not a getter in a spread literal, which the spread helper reads once at mock time.
jest.mock('../deleteEntryCopy', () => {
  const actual = { ...jest.requireActual('../deleteEntryCopy') };
  return Object.defineProperty(actual, 'DELETE_ENTRY_COPY_REVIEWED', { get: () => mockReviewed });
});

const mockStore = useJournalStore as unknown as jest.Mock & { getState: jest.Mock };
let identity = { uid: 'u1' as string | null, epoch: 1 };

type EntryExtra = { deletingAt?: Date; clientSubmitKey?: string; audioObjectKey?: string };

function entry(status: string, extra: EntryExtra = {}) {
  return {
    ...extra,
    id: 'entry-1',
    title: 'Sunday',
    status,
    transcript: 'A quiet morning.',
    createdAt: new Date('2026-08-09T10:00:00Z'),
    analysis: { summary: 'A pause.', themes: [], mood: { primary: 'calm' } },
  };
}

function mountStore(
  deleteEntry: jest.Mock,
  status = 'enriched',
  entryDeletesInFlight: string[] = [],
  extra: EntryExtra = {},
) {
  const state = {
    uid: 'u1',
    accountDataGeneration: 0,
    // GOO-1047: an entry outside the feed is read by id; these tests keep theirs in the feed.
    detachedEntries: {},
    loadEntry: jest.fn().mockResolvedValue(null),
    entries: [entry(status, extra)],
    entryDeletesInFlight,
    pipelineStatuses: {},
    watchPipeline: jest.fn(() => () => {}),
    watchReflection: jest.fn(() => () => {}),
    loadEntryParts: jest.fn().mockResolvedValue([]),
    loadEntryPersons: jest.fn().mockResolvedValue([]),
    retryEntry: jest.fn() as jest.Mock,
    deleteEntry,
    sessionIdentity: () => identity,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  mockStore.getState.mockImplementation(() => state);
  return state;
}

type MenuProps = {
  actions: { id: string; label: string; destructive?: boolean; onPress: () => void }[];
  actionsHint?: string;
  disabled?: boolean;
  busy?: boolean;
};
const lastMenu = (): MenuProps => mockContentMenu.mock.calls[mockContentMenu.mock.calls.length - 1][0] as MenuProps;

let alertSpy: jest.SpyInstance;
/** Opens the menu's delete action. Inside act(), so the state it sets flushes before the next line. */
async function openDelete(): Promise<void> {
  await act(async () => {
    lastMenu().actions[0].onPress();
  });
}

/** Answers the confirm with Delete, inside act() for the same reason. */
async function answerDelete(): Promise<void> {
  const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
  await act(async () => {
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
  });
}

/** Opens the menu's delete action and answers the confirm with Delete. */
async function confirmDelete(): Promise<void> {
  await openDelete();
  const [title, message] = alertSpy.mock.calls[0] as [string, string, AlertButton[]];
  expect(title).toBe(DELETE_ENTRY_COPY.confirmTitle);
  expect(message).toBe(DELETE_ENTRY_COPY.confirmMessage);
  await answerDelete();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockReviewed = true;
  mockUnavailable = false;
  mockFocused = true;
  mockPersonDeleteUnavailable = false;
  mockCollectionWithdrawnFor.mockResolvedValue(false);
  mockLoadReview.mockResolvedValue({ items: [], error: null });
  identity = { uid: 'u1', epoch: 1 };
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('when the action is offered', () => {
  it('offers a destructive Delete entry once the copy is reviewed', async () => {
    mountStore(jest.fn());
    await render(<EntryDetail />);
    expect(lastMenu().actions).toEqual([
      expect.objectContaining({ id: 'delete', label: 'Delete entry', destructive: true }),
    ]);
    // The menu hint's clause for it comes from the reviewed module too.
    expect(lastMenu().actionsHint).toBe(DELETE_ENTRY_COPY.menuHintActions);
  });

  it.each([
    ['the copy is unreviewed', () => (mockReviewed = false)],
    ['the RPCs are missing', () => (mockUnavailable = true)],
  ])('hides it when %s', async (_label, arrange) => {
    arrange();
    mountStore(jest.fn());
    await render(<EntryDetail />);
    expect(lastMenu().actions).toEqual([]);
  });

  it('hides it while the entry is still being processed', async () => {
    mountStore(jest.fn(), 'analyzing');
    await render(<EntryDetail />);
    expect(lastMenu().actions).toEqual([]);
    // Only a take a withdrawal can hold is asked about.
    expect(mockCollectionWithdrawnFor).not.toHaveBeenCalled();
  });

  // Decision 032 step 1: a take parked by a collection withdrawal is not in flight.
  it.each(['received', 'transcribing'])(
    'offers it for a %s take parked by a collection withdrawal, and says so to the delete',
    async (status) => {
      mockCollectionWithdrawnFor.mockResolvedValue(true);
      const deleteEntry = jest.fn().mockResolvedValue({ kind: 'unknown' });
      mountStore(deleteEntry, status);
      await render(<EntryDetail />);
      await waitFor(() => expect(lastMenu().actions).toEqual([expect.objectContaining({ id: 'delete' })]));
      expect(mockCollectionWithdrawnFor).toHaveBeenCalledWith('u1');
      await confirmDelete();
      expect(deleteEntry).toHaveBeenCalledWith('entry-1', {
        liveStatus: status,
        expectedUid: 'u1',
        collectionWithdrawn: true,
        deleteStamped: false,
        entryKeys: undefined,
      });
    },
  );

  it('hides it for a received take while no withdrawal stands', async () => {
    mountStore(jest.fn(), 'received');
    await render(<EntryDetail />);
    await waitFor(() => expect(mockCollectionWithdrawnFor).toHaveBeenCalledWith('u1'));
    expect(lastMenu().actions).toEqual([]);
  });

  it('hides it while the withdrawal answer is still on its way', async () => {
    mockCollectionWithdrawnFor.mockReturnValue(new Promise<boolean>(() => {}));
    mountStore(jest.fn(), 'received');
    await render(<EntryDetail />);
    expect(lastMenu().actions).toEqual([]);
  });

  // GOO-1040: a delete answered 'kept' leaves entries.deleting_at. Once a reinstatement ends the
  // withdrawal, the frozen take still reads as running; the stamp is what says it can go again.
  describe('an entry whose delete was kept', () => {
    const STAMP = new Date('2026-10-09T08:00:00Z');

    it.each(['received', 'analyzing'])(
      'offers it for a stamped %s entry once no withdrawal stands, and says so to the delete',
      async (status) => {
        const deleteEntry = jest.fn().mockResolvedValue({ kind: 'unknown' });
        mountStore(deleteEntry, status, [], { deletingAt: STAMP });
        await render(<EntryDetail />);
        await waitFor(() => expect(lastMenu().actions).toEqual([expect.objectContaining({ id: 'delete' })]));
        expect(mockCollectionWithdrawnFor).toHaveBeenCalledWith('u1');
        await confirmDelete();
        expect(deleteEntry).toHaveBeenCalledWith('entry-1', {
          liveStatus: status,
          expectedUid: 'u1',
          collectionWithdrawn: false,
          deleteStamped: true,
          entryKeys: undefined,
        });
      },
    );

    it('hides it for a stamped later stage while a collection withdrawal stands', async () => {
      mockCollectionWithdrawnFor.mockResolvedValue(true);
      mountStore(jest.fn(), 'analyzing', [], { deletingAt: STAMP });
      await render(<EntryDetail />);
      await waitFor(() => expect(mockCollectionWithdrawnFor).toHaveBeenCalledWith('u1'));
      expect(lastMenu().actions).toEqual([]);
    });

    it('hides it while the withdrawal answer is still on its way', async () => {
      mockCollectionWithdrawnFor.mockReturnValue(new Promise<boolean>(() => {}));
      mountStore(jest.fn(), 'analyzing', [], { deletingAt: STAMP });
      await render(<EntryDetail />);
      expect(lastMenu().actions).toEqual([]);
    });

    it('offers it for a settled stamped entry without asking, as for any settled entry', async () => {
      mountStore(jest.fn(), 'failed', [], { deletingAt: STAMP });
      await render(<EntryDetail />);
      expect(lastMenu().actions).toEqual([expect.objectContaining({ id: 'delete' })]);
      expect(mockCollectionWithdrawnFor).not.toHaveBeenCalled();
    });

    it('keeps an unstamped entry in flight hidden, as before', async () => {
      mountStore(jest.fn(), 'analyzing', [], {});
      await render(<EntryDetail />);
      expect(lastMenu().actions).toEqual([]);
      expect(mockCollectionWithdrawnFor).not.toHaveBeenCalled();
    });
  });

  it('does not ask while the copy is unreviewed', async () => {
    mockReviewed = false;
    mountStore(jest.fn(), 'received');
    await render(<EntryDetail />);
    expect(mockCollectionWithdrawnFor).not.toHaveBeenCalled();
  });
});

describe('what a delete shows', () => {
  it('asks first, deletes as the account it was offered to, confirms, and leaves', async () => {
    const result: EntryDeleteResult = {
      kind: 'deleted',
      answer: { entryId: 'entry-1', outcome: 'deleted', refusal: null, artifacts: [] },
      localKept: 0,
    };
    const deleteEntry = jest.fn().mockResolvedValue(result);
    mountStore(deleteEntry);
    await render(<EntryDetail />);
    await confirmDelete();
    expect(deleteEntry).toHaveBeenCalledWith('entry-1', {
      liveStatus: 'enriched',
      expectedUid: 'u1',
      collectionWithdrawn: false,
      deleteStamped: false,
      entryKeys: undefined,
    });
    await waitFor(() => expect(alertSpy).toHaveBeenLastCalledWith(DELETE_ENTRY_COPY.deletedTitle, DELETE_ENTRY_COPY.deletedMessage));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // GOO-1040: the keys a held take was refused on, so a confirmed delete can settle this entry's.
  it('hands the delete the entry’s submit keys', async () => {
    const deleteEntry = jest.fn().mockResolvedValue({ kind: 'unknown' });
    mountStore(deleteEntry, 'failed', [], { clientSubmitKey: '3-1700', audioObjectKey: 'u1/3-1700.wav' });
    await render(<EntryDetail />);
    await confirmDelete();
    expect(deleteEntry).toHaveBeenCalledWith(
      'entry-1',
      expect.objectContaining({ entryKeys: { clientSubmitKey: '3-1700', audioObjectKey: 'u1/3-1700.wav' } }),
    );
  });

  // An entry with neither key cannot link a held take: the delete then keeps the fail-safe rule
  // (count every held take as possibly this entry's, touch none) rather than read "none are".
  it('hands the delete no keys when the entry has neither, and one key when it has one', async () => {
    const deleteEntry = jest.fn().mockResolvedValue({ kind: 'unknown' });
    mountStore(deleteEntry, 'failed', [], { audioObjectKey: 'u1/3-1700.wav' });
    await render(<EntryDetail />);
    await confirmDelete();
    expect(deleteEntry).toHaveBeenCalledWith(
      'entry-1',
      expect.objectContaining({ entryKeys: { clientSubmitKey: null, audioObjectKey: 'u1/3-1700.wav' } }),
    );
  });

  it('shows a kept result and stays, saying the recording went when it had', async () => {
    const result: EntryDeleteResult = {
      kind: 'kept',
      answer: { entryId: 'entry-1', outcome: 'kept', refusal: null, artifacts: [] },
      recordingRemoved: true,
    };
    mountStore(jest.fn().mockResolvedValue(result));
    await render(<EntryDetail />);
    await confirmDelete();
    await waitFor(() =>
      expect(alertSpy).toHaveBeenLastCalledWith(
        DELETE_ENTRY_COPY.keptTitle,
        `${DELETE_ENTRY_COPY.recordingRemoved} ${DELETE_ENTRY_COPY.keptTail}`,
      ),
    );
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('shows a refusal inline, naming what clears it, and keeps it out of Sentry', async () => {
    mountStore(jest.fn().mockResolvedValue({ kind: 'refused', refusal: 'queue_owes_submit', recordingRemoved: false }));
    await render(<EntryDetail />);
    await confirmDelete();
    expect(await screen.findByText(refusalMessage('queue_owes_submit'))).toBeTruthy();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('hides the action with a neutral note when the RPC turns out to be missing', async () => {
    mountStore(jest.fn().mockResolvedValue({ kind: 'unavailable' }));
    await render(<EntryDetail />);
    await confirmDelete();
    expect(await screen.findByText(DELETE_ENTRY_COPY.unavailableMessage)).toBeTruthy();
    expect(lastMenu().actions).toEqual([]);
  });

  it('reports an unexpected failure and says so inline', async () => {
    const failure = new Error('offline');
    mountStore(jest.fn().mockRejectedValue(failure));
    await render(<EntryDetail />);
    await confirmDelete();
    expect(await screen.findByText(DELETE_ENTRY_COPY.errorMessage)).toBeTruthy();
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, { tags: { flow: 'entryDelete', entryId: 'entry-1' } });
  });

  // GRK-17: a visible line while the delete runs, spoken once as it starts.
  it('says the entry is being deleted while the delete runs, and announces it once', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    let settle: (r: EntryDeleteResult) => void = () => {};
    mountStore(jest.fn(() => new Promise<EntryDeleteResult>((resolve) => (settle = resolve))));
    await render(<EntryDetail />);
    expect(screen.queryByText(DELETE_ENTRY_STAMP_COPY.deleting)).toBeNull();
    await confirmDelete();
    const line = await screen.findByText(DELETE_ENTRY_STAMP_COPY.deleting);
    // A second route for screen readers: the line itself is a polite live region.
    expect(line.props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(DELETE_ENTRY_STAMP_COPY.deleting);
    await act(async () => settle({ kind: 'refused', refusal: 'entry_in_flight', recordingRemoved: false }));
    await waitFor(() => expect(screen.queryByText(DELETE_ENTRY_STAMP_COPY.deleting)).toBeNull());
    // The deleting line is spoken once; the refusal that replaces it is an InlineError, which
    // speaks its own message on iOS (goodparts-rmr).
    const spoken = announce.mock.calls.map(([said]) => said);
    expect(spoken.filter((said) => said === DELETE_ENTRY_STAMP_COPY.deleting)).toHaveLength(1);
    expect(spoken).toHaveLength(2);
    expect(screen.getByText(spoken[1] as string)).toBeTruthy();
    announce.mockRestore();
  });

  // The store drops a confirmed entry before the flow's answer reaches the screen; the screen then
  // renders its not-found state, so every hook must sit above that return.
  it('renders the not-found state when the store drops the entry while its delete runs', async () => {
    const state = mountStore(jest.fn(), 'enriched', ['entry-1']);
    const view = await render(<EntryDetail />);
    expect(screen.getByText(DELETE_ENTRY_STAMP_COPY.deleting)).toBeTruthy();
    const dropped = { ...state, entries: [], entryDeletesInFlight: [] };
    mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(dropped));
    await view.rerender(<EntryDetail />);
    expect(screen.getByRole('button', { name: 'Go back' })).toBeTruthy();
  });

  // Review: Retry during a delete met the stamp and told the user to delete again beside
  // "Deleting this entry…"; and its line outlived a delete whose cancel cleared the stamp.
  it('disables Retry while the delete runs, and clears an earlier retry line when one starts', async () => {
    let settle: (r: EntryDeleteResult) => void = () => {};
    const retryEntry = jest.fn().mockRejectedValue(new Error('entry_deleting [code=P0001]'));
    const state = mountStore(jest.fn(() => new Promise<EntryDeleteResult>((resolve) => (settle = resolve))), 'failed');
    state.retryEntry = retryEntry;
    await render(<EntryDetail />);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry analysis' }));
    expect(await screen.findByText(DELETE_ENTRY_STAMP_COPY.retryRefused)).toBeTruthy();
    await confirmDelete();
    expect(screen.queryByText(DELETE_ENTRY_STAMP_COPY.retryRefused)).toBeNull();
    const retry = screen.getByRole('button', { name: 'Retry analysis' });
    expect(retry.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    await fireEvent.press(retry);
    expect(retryEntry).toHaveBeenCalledTimes(1);
    await act(async () => settle({ kind: 'refused', refusal: 'entry_in_flight', recordingRemoved: false }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Retry analysis' }).props.accessibilityState).toEqual(
        expect.objectContaining({ disabled: false }),
      ),
    );
  });

  it('shows no deleting line while the copy is unreviewed', async () => {
    mockReviewed = false;
    mountStore(jest.fn(), 'enriched', ['entry-1']);
    await render(<EntryDetail />);
    expect(screen.queryByText(DELETE_ENTRY_STAMP_COPY.deleting)).toBeNull();
  });

  it('disables the menu while the delete runs', async () => {
    let settle: (r: EntryDeleteResult) => void = () => {};
    mountStore(jest.fn(() => new Promise<EntryDeleteResult>((resolve) => (settle = resolve))));
    await render(<EntryDetail />);
    await confirmDelete();
    await waitFor(() => expect(lastMenu().disabled).toBe(true));
    // Busy as well as disabled, as Retry is, so VoiceOver says the delete is running.
    expect(lastMenu().busy).toBe(true);
    // A second tap while it runs asks nothing.
    await openDelete();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    await act(async () => settle({ kind: 'refused', refusal: 'entry_in_flight', recordingRemoved: false }));
    await waitFor(() => expect(lastMenu().disabled).toBe(false));
    expect(lastMenu().busy).toBe(false);
  });
});

describe('a delete that outlives the screen', () => {
  const deleted: EntryDeleteResult = {
    kind: 'deleted',
    answer: { entryId: 'entry-1', outcome: 'deleted', refusal: null, artifacts: [] },
    localKept: 0,
  };

  it('offers nothing on a reopened screen while the store says the entry is being deleted', async () => {
    const deleteEntry = jest.fn();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    mountStore(deleteEntry, 'enriched', ['entry-1']);
    await render(<EntryDetail />);
    // The line shows; it is not spoken on opening, as nothing the user just did started it.
    expect(screen.getByText(DELETE_ENTRY_STAMP_COPY.deleting)).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
    announce.mockRestore();
    expect(lastMenu().disabled).toBe(true);
    expect(lastMenu().busy).toBe(true);
    await openDelete();
    expect(alertSpy).not.toHaveBeenCalled();
    expect(deleteEntry).not.toHaveBeenCalled();
  });

  it('shows the result but does not go back when another screen is on top', async () => {
    let settle: (r: EntryDeleteResult) => void = () => {};
    mountStore(jest.fn(() => new Promise<EntryDeleteResult>((resolve) => (settle = resolve))));
    const view = await render(<EntryDetail />);
    await confirmDelete();
    mockFocused = false;
    await view.rerender(<EntryDetail />);
    await act(async () => settle(deleted));
    expect(alertSpy).toHaveBeenLastCalledWith(DELETE_ENTRY_COPY.deletedTitle, DELETE_ENTRY_COPY.deletedMessage);
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('does not go back when the user already left the screen', async () => {
    let settle: (r: EntryDeleteResult) => void = () => {};
    mountStore(jest.fn(() => new Promise<EntryDeleteResult>((resolve) => (settle = resolve))));
    const view = await render(<EntryDetail />);
    await confirmDelete();
    await view.unmount();
    await act(async () => settle(deleted));
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('a session change', () => {
  it('sends nothing when the account changed before the confirm was answered', async () => {
    const deleteEntry = jest.fn();
    mountStore(deleteEntry);
    await render(<EntryDetail />);
    await openDelete();
    identity = { uid: 'u2', epoch: 2 };
    await answerDelete();
    expect(deleteEntry).not.toHaveBeenCalled();
  });

  it('shows nothing when the account changed while the delete ran', async () => {
    let settle: (r: EntryDeleteResult) => void = () => {};
    let fail: (e: unknown) => void = () => {};
    const deleteEntry = jest
      .fn()
      .mockImplementationOnce(() => new Promise<EntryDeleteResult>((resolve) => (settle = resolve)))
      .mockImplementationOnce(() => new Promise<EntryDeleteResult>((_resolve, reject) => (fail = reject)));
    mountStore(deleteEntry);
    await render(<EntryDetail />);
    await confirmDelete();
    identity = { uid: 'u2', epoch: 2 };
    await act(async () =>
      settle({ kind: 'deleted', answer: { entryId: 'entry-1', outcome: 'deleted', refusal: null, artifacts: [] }, localKept: 0 }),
    );
    await waitFor(() => expect(lastMenu().disabled).toBe(false));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockBack).not.toHaveBeenCalled();

    identity = { uid: 'u1', epoch: 3 };
    alertSpy.mockClear();
    await confirmDelete();
    identity = { uid: 'u2', epoch: 4 };
    await act(async () => fail(new Error('session_mismatch')));
    await waitFor(() => expect(lastMenu().disabled).toBe(false));
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});

describe('the review after a confirmed delete (GOO-1041)', () => {
  const deleted: EntryDeleteResult = {
    kind: 'deleted',
    answer: { entryId: 'entry-1', outcome: 'deleted', refusal: null, artifacts: [] },
    localKept: 0,
  };
  const ITEMS = [
    { kind: 'part', id: 'p1', name: 'The Planner' },
    { kind: 'person', id: 'm1', name: 'Rowan' },
    { kind: 'person', id: 'm2', name: 'Sky' },
  ];

  function mountWithFindings(result: EntryDeleteResult) {
    const state = mountStore(jest.fn().mockResolvedValue(result));
    state.loadEntryParts = jest
      .fn()
      .mockResolvedValue([{ partId: 'p1', name: 'The Planner', roleCategory: 'manager', quote: null, sentiment: null }]);
    state.loadEntryPersons = jest.fn().mockResolvedValue([
      { personId: 'm1', name: 'Rowan', context: null },
      { personId: null, name: 'Someone', context: null },
    ]);
    return state;
  }

  async function confirmOnceLoaded(): Promise<void> {
    await render(<EntryDetail />);
    // The parts and people load after the screen opens; the confirm reads them as it opens.
    await screen.findByText('The Planner');
    await confirmDelete();
  }

  it('hands the offer the result and the parts and people read when the confirm opened', async () => {
    mountWithFindings(deleted);
    await confirmOnceLoaded();
    await waitFor(() => expect(mockLoadReview).toHaveBeenCalledTimes(1));
    const [kind, candidates, read] = mockLoadReview.mock.calls[0] as [string, unknown, (c: unknown) => unknown];
    expect(kind).toBe('deleted');
    expect(candidates).toEqual({ partIds: ['p1'], personIds: ['m1'] });
    // Its read is the server's, pinned to the account the delete was offered to.
    read({ partIds: ['p1'], personIds: [] });
    expect(mockReadFacts).toHaveBeenCalledWith({ partIds: ['p1'], personIds: [] }, 'u1');
  });

  it('adds Review parts and people beside the receipt’s own button, and opens the review with a token', async () => {
    mockLoadReview.mockResolvedValue({ items: ITEMS, error: null });
    mountWithFindings(deleted);
    await confirmOnceLoaded();
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(2));
    const [title, message, buttons] = alertSpy.mock.calls[1] as [string, string, AlertButton[]];
    expect(title).toBe(DELETE_ENTRY_COPY.deletedTitle);
    expect(message).toBe(DELETE_ENTRY_COPY.deletedMessage);
    expect(buttons.map((b) => b.text)).toEqual(['OK', ENTRY_DELETE_REVIEW_COPY.offerLabel]);
    expect(mockHandOff).toHaveBeenCalledWith('u1', ITEMS);
    // Counts only: the rows carry names.
    expect(mockBreadcrumb).toHaveBeenCalledWith('entryDelete', 'review offered', { parts: 1, people: 2 });
    expect(mockBack).toHaveBeenCalledTimes(1);

    buttons[1].onPress?.();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry-delete-review', params: { token: '7' } });
    expect(JSON.stringify(mockPush.mock.calls)).not.toContain('Rowan');
  });

  it('offers it after a delete with exceptions too, which is still a confirmed delete', async () => {
    mockLoadReview.mockResolvedValue({ items: ITEMS, error: null });
    mountWithFindings({ ...deleted, localKept: 1 });
    await confirmOnceLoaded();
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(2));
    const [title, , buttons] = alertSpy.mock.calls[1] as [string, string, AlertButton[]];
    expect(title).toBe(DELETE_ENTRY_COPY.partialTitle);
    expect(buttons.map((b) => b.text)).toEqual(['OK', ENTRY_DELETE_REVIEW_COPY.offerLabel]);
  });

  it('shows the plain receipt when there is nothing to review', async () => {
    mountWithFindings(deleted);
    await confirmOnceLoaded();
    await waitFor(() =>
      expect(alertSpy).toHaveBeenLastCalledWith(DELETE_ENTRY_COPY.deletedTitle, DELETE_ENTRY_COPY.deletedMessage),
    );
    expect(mockHandOff).not.toHaveBeenCalled();
  });

  it('shows the plain receipt and leaves a breadcrumb when the read failed', async () => {
    mockLoadReview.mockResolvedValue({ items: [], error: new Error('offline') });
    mountWithFindings(deleted);
    await confirmOnceLoaded();
    await waitFor(() =>
      expect(alertSpy).toHaveBeenLastCalledWith(DELETE_ENTRY_COPY.deletedTitle, DELETE_ENTRY_COPY.deletedMessage),
    );
    expect(mockBreadcrumb).toHaveBeenCalledWith('entryDelete', 'review read failed', undefined, 'warning');
  });

  it('hands a kept result to the offer, which decides, and asks nothing for an inline one', async () => {
    mountWithFindings({
      kind: 'kept',
      answer: { entryId: 'entry-1', outcome: 'kept', refusal: null, artifacts: [] },
      recordingRemoved: false,
    });
    await confirmOnceLoaded();
    await waitFor(() => expect(mockLoadReview).toHaveBeenCalledWith('kept', expect.anything(), expect.any(Function)));

    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mountWithFindings({ kind: 'refused', refusal: 'entry_in_flight', recordingRemoved: false } as EntryDeleteResult);
    await confirmOnceLoaded();
    expect(await screen.findByText(refusalMessage('entry_in_flight'))).toBeTruthy();
    expect(mockLoadReview).not.toHaveBeenCalled();
  });

  // Review: the review read used to run with the deleted entry's screen still up, which showed
  // its loading and "not found" states until the read answered.
  it('leaves the screen before the review read answers', async () => {
    let answer: (offer: { items: unknown[]; error: unknown }) => void = () => {};
    mockLoadReview.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    mountWithFindings(deleted);
    await confirmOnceLoaded();
    await waitFor(() => expect(mockLoadReview).toHaveBeenCalledTimes(1));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    await act(async () => answer({ items: ITEMS, error: null }));
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // Review: a person-only review opened blank once delete_person was known missing.
  it('offers no review when delete_person is missing and only people qualify', async () => {
    mockPersonDeleteUnavailable = true;
    mockLoadReview.mockResolvedValue({ items: ITEMS.filter((i) => i.kind === 'person'), error: null });
    mountWithFindings(deleted);
    await confirmOnceLoaded();
    await waitFor(() =>
      expect(alertSpy).toHaveBeenLastCalledWith(DELETE_ENTRY_COPY.deletedTitle, DELETE_ENTRY_COPY.deletedMessage),
    );
    expect(mockHandOff).not.toHaveBeenCalled();
  });

  it('offers only the parts when delete_person is missing', async () => {
    mockPersonDeleteUnavailable = true;
    mockLoadReview.mockResolvedValue({ items: ITEMS, error: null });
    mountWithFindings(deleted);
    await confirmOnceLoaded();
    await waitFor(() => expect(mockHandOff).toHaveBeenCalledWith('u1', [ITEMS[0]]));
    expect(mockBreadcrumb).toHaveBeenCalledWith('entryDelete', 'review offered', { parts: 1, people: 0 });
  });

  // Review: a delete confirmed before the parts and people loaded captured none, so no review.
  it('reads the parts and people itself when the delete comes before they load, and waits for them', async () => {
    const state = mountWithFindings(deleted);
    const parts = state.loadEntryParts as jest.Mock;
    let answerParts: (rows: unknown[]) => void = () => {};
    // The screen's own read never answers; the delete's read answers when the test says.
    parts
      .mockReturnValueOnce(new Promise(() => {}))
      .mockImplementationOnce(() => new Promise((resolve) => (answerParts = resolve)));
    await render(<EntryDetail />);
    await confirmDelete();
    expect(state.deleteEntry).not.toHaveBeenCalled();
    await act(async () =>
      answerParts([{ partId: 'p1', name: 'The Planner', roleCategory: 'manager', quote: null, sentiment: null }]),
    );
    await waitFor(() => expect(mockLoadReview).toHaveBeenCalledTimes(1));
    expect(state.deleteEntry).toHaveBeenCalledTimes(1);
    expect(mockLoadReview.mock.calls[0][1]).toEqual({ partIds: ['p1'], personIds: ['m1'] });
  });

  it('still deletes, offering nothing, when that read fails', async () => {
    const state = mountWithFindings(deleted);
    (state.loadEntryParts as jest.Mock)
      .mockReturnValueOnce(new Promise(() => {}))
      .mockRejectedValueOnce(new Error('offline'));
    await render(<EntryDetail />);
    await confirmDelete();
    await waitFor(() => expect(mockLoadReview).toHaveBeenCalledTimes(1));
    expect(state.deleteEntry).toHaveBeenCalledTimes(1);
    expect(mockLoadReview.mock.calls[0][1]).toEqual({ partIds: [], personIds: [] });
  });

  it('offers nothing when the account changed while the review was read', async () => {
    mockLoadReview.mockImplementation(async () => {
      identity = { uid: 'u2', epoch: 2 };
      return { items: ITEMS, error: null };
    });
    mountWithFindings(deleted);
    await confirmOnceLoaded();
    await waitFor(() => expect(mockLoadReview).toHaveBeenCalled());
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockHandOff).not.toHaveBeenCalled();
  });
});
