/**
 * The review after a single-entry delete (GOO-1041). Which rows qualify is covered in
 * services/__tests__/entryDeleteReview.test.ts and the delete-and-check in libraryDelete.test.ts;
 * this holds the screen to what it shows, what it hands those modules, and when it closes.
 */
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import EntryDeleteReview from '../../../../app/entry-delete-review';
import { useJournalStore } from '../../../store/journalStore';
import { ENTRY_DELETE_REVIEW_COPY, deleteSelectedLabel, reviewConfirmTitle } from '../libraryDeleteCopy';
import type { ReviewFacts, ReviewItem } from '../../../services/entryDeleteReview';
import type { LibraryDeleteDeps, LibraryDeleteOutcome } from '../../../services/libraryDelete';

const mockBack = jest.fn();
const mockPush = jest.fn();
let mockFocused = true;
let mockPending: { token: string; uid: string | null; items: ReviewItem[] } | null = null;
let mockUnavailable = false;
const mockClearReview = jest.fn();
const mockDeleteLibraryItems = jest.fn();
const mockReadFacts = jest.fn();
const mockReadRemaining = jest.fn();
const mockBreadcrumb = jest.fn();

jest.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRoute: () => ({ key: 'route-1', name: '[id]' }),
  useLocalSearchParams: () => ({ token: '7' }),
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn() }),
  useIsFocused: () => mockFocused,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: Object.assign(jest.fn(), { getState: jest.fn() }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: (...args: unknown[]) => mockBreadcrumb(...args) }));
jest.mock('../../../services/personDeleteAvailability', () => ({ isPersonDeleteUnavailable: () => mockUnavailable }));
jest.mock('../../../services/entryDeleteReviewOffer', () => ({
  pendingReview: (token: string) => (mockPending?.token === token ? mockPending : null),
  clearReview: (token: string) => mockClearReview(token),
}));
jest.mock('../../../supabase/entryDeleteReviewReads', () => ({
  readEntryDeleteReviewFacts: (...args: unknown[]) => mockReadFacts(...args),
  readRemainingLibraryRows: (...args: unknown[]) => mockReadRemaining(...args),
}));
jest.mock('../../../services/libraryDelete', () => ({
  ...jest.requireActual('../../../services/libraryDelete'),
  deleteLibraryItems: (...args: unknown[]) => mockDeleteLibraryItems(...args),
}));

const mockStore = useJournalStore as unknown as jest.Mock & { getState: jest.Mock };
let identity = { uid: 'u1' as string | null, epoch: 1 };

const ITEMS: ReviewItem[] = [
  { kind: 'part', id: 'p1', name: 'The Planner' },
  { kind: 'person', id: 'm1', name: 'Rowan' },
];

function mountStore() {
  const state = {
    deletePart: jest.fn().mockResolvedValue(undefined),
    deletePerson: jest.fn().mockResolvedValue(undefined),
    loadAll: jest.fn().mockResolvedValue(undefined) as jest.Mock,
    sessionIdentity: () => identity,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  mockStore.getState.mockImplementation(() => state);
  return state;
}

function outcome(over: Partial<LibraryDeleteOutcome> = {}): LibraryDeleteOutcome {
  return { deleted: 0, failed: 0, unavailable: 0, errors: [], ...over };
}

const deleteButton = (n: number) => screen.getByRole('button', { name: deleteSelectedLabel(n) });
const choice = (label: string, name: string) => screen.getByRole('radio', { name: `${label} ${name}` });

let alertSpy: jest.SpyInstance;

async function confirmSelected(): Promise<AlertButton[]> {
  await fireEvent.press(deleteButton(1));
  return alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2] as AlertButton[];
}

async function answer(buttons: AlertButton[]): Promise<void> {
  await act(async () => {
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFocused = true;
  mockUnavailable = false;
  identity = { uid: 'u1', epoch: 1 };
  mockPending = { token: '7', uid: 'u1', items: ITEMS };
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => alertSpy.mockRestore());

describe('what the review shows', () => {
  it('shows the approved title and body, each row by name and kind, and nothing chosen', async () => {
    mountStore();
    await render(<EntryDeleteReview />);
    expect(screen.getByText(ENTRY_DELETE_REVIEW_COPY.title)).toBeTruthy();
    expect(screen.getByText(ENTRY_DELETE_REVIEW_COPY.body)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'The Planner, Part' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rowan, Person' })).toBeTruthy();
    for (const label of [ENTRY_DELETE_REVIEW_COPY.keep, ENTRY_DELETE_REVIEW_COPY.delete]) {
      expect(choice(label, 'Rowan').props.accessibilityState).toEqual(expect.objectContaining({ checked: false }));
    }
    expect(deleteButton(0).props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    expect(screen.getByRole('button', { name: ENTRY_DELETE_REVIEW_COPY.keepAll })).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('counts the rows marked Delete, and not those marked Keep', async () => {
    mountStore();
    await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan'));
    expect(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan').props.accessibilityState).toEqual(
      expect.objectContaining({ checked: true }),
    );
    expect(deleteButton(1).props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.keep, 'Rowan'));
    expect(deleteButton(0)).toBeTruthy();
  });

  it('opens part management for a part and person detail for a person', async () => {
    mountStore();
    await render(<EntryDeleteReview />);
    await fireEvent.press(screen.getByRole('button', { name: 'The Planner, Part' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/settings/part/[id]', params: { id: 'p1' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Rowan, Person' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/mention/[id]', params: { id: 'm1' } });
  });

  it('offers no person while delete_person is missing', async () => {
    mockUnavailable = true;
    mountStore();
    await render(<EntryDeleteReview />);
    expect(screen.getByRole('button', { name: 'The Planner, Part' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Rowan, Person' })).toBeNull();
  });

  it.each([
    ['its token holds no review', () => (mockPending = null)],
    ['the review belongs to another account', () => (mockPending = { token: '7', uid: 'u2', items: ITEMS })],
  ])('closes at once when %s', async (_label, arrange) => {
    arrange();
    mountStore();
    await render(<EntryDeleteReview />);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('drops its rows when it closes', async () => {
    mountStore();
    const view = await render(<EntryDeleteReview />);
    await view.unmount();
    expect(mockClearReview).toHaveBeenCalledWith('7');
  });
});

describe('Keep all', () => {
  it('closes, changing nothing, with a count-only breadcrumb', async () => {
    mountStore();
    await render(<EntryDeleteReview />);
    await fireEvent.press(screen.getByRole('button', { name: ENTRY_DELETE_REVIEW_COPY.keepAll }));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockDeleteLibraryItems).not.toHaveBeenCalled();
    expect(mockBreadcrumb).toHaveBeenCalledWith('entryDelete', 'review kept', { shown: 2 });
  });
});

describe('Delete selected', () => {
  it('asks first with the approved words', async () => {
    mountStore();
    await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan'));
    const buttons = await confirmSelected();
    // One row is named, never "Delete 1 parts and people?".
    expect(alertSpy).toHaveBeenCalledWith('Delete Rowan?', ENTRY_DELETE_REVIEW_COPY.confirmBody, buttons, {
      cancelable: true,
    });
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      [ENTRY_DELETE_REVIEW_COPY.confirmCancel, 'cancel'],
      [ENTRY_DELETE_REVIEW_COPY.confirmLabel, 'destructive'],
    ]);
    expect(mockDeleteLibraryItems).not.toHaveBeenCalled();
  });

  it('counts the rows in the confirm title when more than one is selected', async () => {
    mountStore();
    await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan'));
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'The Planner'));
    await fireEvent.press(deleteButton(2));
    expect(alertSpy.mock.calls[0][0]).toBe(reviewConfirmTitle(ITEMS));
    expect(alertSpy.mock.calls[0][0]).toBe('Delete 2 parts and people?');
  });

  it('hands the delete-and-check only the rows marked Delete, bound to the review’s account, then closes', async () => {
    mockDeleteLibraryItems.mockResolvedValue(outcome({ deleted: 1 }));
    const state = mountStore();
    await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan'));
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.keep, 'The Planner'));
    await answer(await confirmSelected());

    expect(mockDeleteLibraryItems).toHaveBeenCalledWith([ITEMS[1]], expect.any(Object));
    const deps = mockDeleteLibraryItems.mock.calls[0][1] as LibraryDeleteDeps;
    await deps.deletePart('p1');
    await deps.deletePerson('m1');
    await deps.readRemaining({ partIds: [], personIds: ['m1'] });
    // Pinned per send, with no reload each: the screen reloads once for the batch.
    expect(state.deletePart).toHaveBeenCalledWith('p1', 'u1', { reload: false });
    expect(state.deletePerson).toHaveBeenCalledWith('m1', 'u1', { reload: false });
    expect(mockReadRemaining).toHaveBeenCalledWith({ partIds: [], personIds: ['m1'] }, 'u1');

    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockBreadcrumb).toHaveBeenCalledWith('entryDelete', 'review delete', {
      selected: 1,
      deleted: 1,
      failed: 0,
      unavailable: 0,
    });
  });

  it('says some could not be deleted, reports what threw, and closes', async () => {
    const lost = new Error('network');
    mockDeleteLibraryItems.mockResolvedValue(outcome({ failed: 1, errors: [lost] }));
    mountStore();
    await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'The Planner'));
    await answer(await confirmSelected());
    await waitFor(() => expect(alertSpy).toHaveBeenLastCalledWith(ENTRY_DELETE_REVIEW_COPY.partialFailure));
    expect(Sentry.captureException).toHaveBeenCalledWith(lost, { tags: { flow: 'entryDeleteReview' } });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // Review (Sentry): a reload after every row could stall the batch busy. One reload, after it
  // closes, bounded; busy clears before it.
  it('closes, then reloads once for the whole batch', async () => {
    mockDeleteLibraryItems.mockResolvedValue(outcome({ deleted: 2 }));
    const state = mountStore();
    state.loadAll = jest.fn(() => new Promise<void>(() => {}));
    await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan'));
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'The Planner'));
    await fireEvent.press(deleteButton(2));
    await answer(alertSpy.mock.calls[0][2] as AlertButton[]);
    await waitFor(() => expect(state.loadAll).toHaveBeenCalledTimes(1));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockBack.mock.invocationCallOrder[0]).toBeLessThan(state.loadAll.mock.invocationCallOrder[0]);
  });

  it('reports a reload that failed', async () => {
    const lost = new Error('reload failed');
    mockDeleteLibraryItems.mockResolvedValue(outcome({ deleted: 1 }));
    const state = mountStore();
    state.loadAll = jest.fn().mockRejectedValue(lost);
    await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan'));
    await answer(await confirmSelected());
    await waitFor(() =>
      expect(Sentry.captureException).toHaveBeenCalledWith(lost, { tags: { flow: 'entryDeleteReview' } }),
    );
  });

  it('does not reload when nothing was sent', async () => {
    mockDeleteLibraryItems.mockResolvedValue(outcome({ unavailable: 1 }));
    const state = mountStore();
    await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan'));
    await answer(await confirmSelected());
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(state.loadAll).not.toHaveBeenCalled();
  });

  // Review: a back swipe while the deletes ran left the failure alert over another screen.
  it('reports but does not alert a failure that lands after the screen closed', async () => {
    const lost = new Error('network');
    let settle: (o: unknown) => void = () => {};
    mockDeleteLibraryItems.mockImplementation(() => new Promise((resolve) => (settle = resolve)));
    mountStore();
    const view = await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'The Planner'));
    await answer(await confirmSelected());
    await view.unmount();
    await act(async () => settle(outcome({ failed: 1, errors: [lost] })));
    expect(Sentry.captureException).toHaveBeenCalledWith(lost, { tags: { flow: 'entryDeleteReview' } });
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('deletes nothing when the account changed before the confirm was answered', async () => {
    mountStore();
    await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan'));
    const buttons = await confirmSelected();
    identity = { uid: 'u2', epoch: 2 };
    await answer(buttons);
    expect(mockDeleteLibraryItems).not.toHaveBeenCalled();
  });

  it('neither reports nor closes when the account changed while the deletes ran', async () => {
    mockDeleteLibraryItems.mockImplementation(async () => {
      identity = { uid: 'u2', epoch: 2 };
      return outcome({ failed: 1, errors: [new Error('session_mismatch')] });
    });
    mountStore();
    await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan'));
    await answer(await confirmSelected());
    await waitFor(() => expect(mockDeleteLibraryItems).toHaveBeenCalled());
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('coming back from a part or person', () => {
  const facts = (personRenamed: boolean): ReviewFacts => ({
    parts: [
      {
        id: 'p1',
        name: 'The Planner',
        descriptionSetBy: 'model',
        hasDescription: true,
        descriptionModelWritten: true,
        linkCount: 0,
        hasUserVerdict: false,
        confirmedFromSuggestion: false,
      },
    ],
    persons: [
      {
        id: 'm1',
        name: 'Ro',
        kind: 'person',
        relationshipSetBy: 'model',
        nameAliases: personRenamed ? ['Rowan'] : [],
        linkCount: 0,
      },
    ],
  });

  it('reads the rows again and drops one that was renamed there, with its choice', async () => {
    mockReadFacts.mockResolvedValue(facts(true));
    mountStore();
    const view = await render(<EntryDeleteReview />);
    await fireEvent.press(choice(ENTRY_DELETE_REVIEW_COPY.delete, 'Rowan'));
    mockFocused = false;
    await view.rerender(<EntryDeleteReview />);
    expect(mockReadFacts).not.toHaveBeenCalled();
    mockFocused = true;
    await view.rerender(<EntryDeleteReview />);

    expect(mockReadFacts).toHaveBeenCalledWith({ partIds: ['p1'], personIds: ['m1'] }, 'u1');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Rowan, Person' })).toBeNull());
    expect(deleteButton(0)).toBeTruthy();
    expect(mockReadFacts).toHaveBeenCalledTimes(1);
  });

  it('keeps the rows, with a breadcrumb, when that read fails', async () => {
    mockReadFacts.mockRejectedValue(new Error('offline'));
    mountStore();
    const view = await render(<EntryDeleteReview />);
    mockFocused = false;
    await view.rerender(<EntryDeleteReview />);
    mockFocused = true;
    await view.rerender(<EntryDeleteReview />);
    await waitFor(() =>
      expect(mockBreadcrumb).toHaveBeenCalledWith('entryDelete', 'review refresh failed', undefined, 'warning'),
    );
    expect(screen.getByRole('button', { name: 'Rowan, Person' })).toBeTruthy();
  });

  it('applies nothing from a read that lands after the account changed', async () => {
    let settle: (f: ReviewFacts) => void = () => {};
    mockReadFacts.mockImplementation(() => new Promise<ReviewFacts>((resolve) => (settle = resolve)));
    mountStore();
    const view = await render(<EntryDeleteReview />);
    mockFocused = false;
    await view.rerender(<EntryDeleteReview />);
    mockFocused = true;
    await view.rerender(<EntryDeleteReview />);
    identity = { uid: 'u2', epoch: 2 };
    await act(async () => settle(facts(true)));
    expect(screen.getByRole('button', { name: 'Rowan, Person' })).toBeTruthy();
  });

  it('reads nothing on a return once the review is no longer this account’s', async () => {
    mountStore();
    const view = await render(<EntryDeleteReview />);
    mockFocused = false;
    await view.rerender(<EntryDeleteReview />);
    identity = { uid: 'u2', epoch: 2 };
    mockFocused = true;
    await view.rerender(<EntryDeleteReview />);
    expect(mockReadFacts).not.toHaveBeenCalled();
  });
});
