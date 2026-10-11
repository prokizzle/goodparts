/**
 * Delete Person on person detail (GOO-1041). The delete-and-check is covered in
 * services/__tests__/libraryDelete.test.ts; this holds the screen to when it offers the row, what
 * it asks, what it hands that module, and what it does with each outcome.
 */
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import MentionDetail from '../../../../app/mention/[id]';
import { useJournalStore } from '../../../store/journalStore';
import {
  DELETE_PERSON_COPY,
  deletePersonConfirmBody,
  deletePersonConfirmTitle,
  deletePersonFailure,
} from '../../journal/libraryDeleteCopy';
import type { LibraryDeleteDeps, LibraryDeleteOutcome } from '../../../services/libraryDelete';

const mockBack = jest.fn();
let mockUseSupabase = true;
let mockUnavailable = false;
const mockDeleteLibraryItems = jest.fn();
const mockReadRemaining = jest.fn();
const mockBreadcrumb = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'm1' }),
  useRouter: () => ({ push: jest.fn(), back: mockBack, replace: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
jest.mock('../../ContentMenu', () => ({ ContentMenu: () => null }));
jest.mock('../../ReflectButton', () => ({ ReflectButton: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../RelationshipPicker', () => ({ RelationshipPicker: () => null }));
jest.mock('../../letter/LetterButton', () => ({ LetterButton: () => null }));
jest.mock('../../letter/RecentLetters', () => ({ RecentLetters: () => null }));
jest.mock('../../../hooks/useCollectionGrant', () => ({
  useCollectionGrant: () => ({ status: 'granted', check: jest.fn(), grant: jest.fn(), granting: false, grantFailed: false }),
}));
jest.mock('../../../services/sentry', () => ({
  addAppBreadcrumb: (...args: unknown[]) => mockBreadcrumb(...args),
}));
jest.mock('../../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
}));
jest.mock('../../../supabase/entryDeleteReviewReads', () => ({
  readRemainingLibraryRows: (...args: unknown[]) => mockReadRemaining(...args),
}));
jest.mock('../../../services/personDeleteAvailability', () => ({ isPersonDeleteUnavailable: () => mockUnavailable }));
jest.mock('../../../services/libraryDelete', () => ({
  ...jest.requireActual('../../../services/libraryDelete'),
  deleteLibraryItems: (...args: unknown[]) => mockDeleteLibraryItems(...args),
}));

const mockStore = useJournalStore as unknown as jest.Mock & { getState: () => unknown };
let identity = { uid: 'u1', epoch: 1 };

const person = {
  id: 'm1',
  name: 'Sammy',
  canonicalName: 'Sammy',
  type: 'person',
  frequency: 2,
};

function mountStore(overrides: Record<string, unknown> = {}) {
  const state = {
    uid: 'u1',
    accountDataGeneration: 0,
    mentions: [person],
    loadMention: jest.fn().mockResolvedValue(null),
    loadMentionAppearances: jest.fn().mockResolvedValue([]),
    loadRelatedParts: jest.fn().mockResolvedValue([]),
    renamePerson: jest.fn(),
    mergePersons: jest.fn(),
    deletePart: jest.fn().mockResolvedValue(undefined),
    deletePerson: jest.fn().mockResolvedValue(undefined),
    loadAll: jest.fn().mockResolvedValue(undefined),
    sessionIdentity: () => identity,
    ...overrides,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  mockStore.getState = () => state;
  return state;
}

function outcome(over: Partial<LibraryDeleteOutcome> = {}): LibraryDeleteOutcome {
  return { deleted: 0, failed: 0, unavailable: 0, errors: [], ...over };
}

let alertSpy: jest.SpyInstance;

async function openConfirm(): Promise<AlertButton[]> {
  await fireEvent.press(await screen.findByRole('button', { name: DELETE_PERSON_COPY.actionLabel }));
  return alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2] as AlertButton[];
}

async function answer(buttons: AlertButton[]): Promise<void> {
  await act(async () => {
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUseSupabase = true;
  mockUnavailable = false;
  identity = { uid: 'u1', epoch: 1 };
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => alertSpy.mockRestore());

describe('when Delete Person is offered', () => {
  it('offers it for a person on Supabase', async () => {
    mountStore();
    await render(<MentionDetail />);
    expect(await screen.findByRole('button', { name: DELETE_PERSON_COPY.actionLabel })).toBeTruthy();
  });

  it.each([
    ['off Supabase', () => (mockUseSupabase = false), {}],
    ['while delete_person is missing', () => (mockUnavailable = true), {}],
    ['for a pet', () => {}, { mentions: [{ ...person, type: 'pet' }] }],
  ])('hides it %s', async (_label, arrange, overrides) => {
    arrange();
    mountStore(overrides);
    await render(<MentionDetail />);
    await screen.findByText('Sammy');
    expect(screen.queryByRole('button', { name: DELETE_PERSON_COPY.actionLabel })).toBeNull();
  });
});

describe('what a delete does', () => {
  it('asks first, with the approved words and the person named', async () => {
    mountStore();
    await render(<MentionDetail />);
    const buttons = await openConfirm();
    expect(alertSpy).toHaveBeenCalledWith(deletePersonConfirmTitle('Sammy'), deletePersonConfirmBody('Sammy'), buttons, {
      cancelable: true,
    });
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      [DELETE_PERSON_COPY.confirmLabel, 'destructive'],
    ]);
    expect(mockDeleteLibraryItems).not.toHaveBeenCalled();
  });

  it('hands the delete-and-check this person, bound to the account it was offered to', async () => {
    mockDeleteLibraryItems.mockResolvedValue(outcome({ deleted: 1 }));
    const state = mountStore();
    await render(<MentionDetail />);
    await answer(await openConfirm());

    expect(mockDeleteLibraryItems).toHaveBeenCalledWith([{ kind: 'person', id: 'm1' }], expect.any(Object));
    const deps = mockDeleteLibraryItems.mock.calls[0][1] as LibraryDeleteDeps;
    await deps.deletePerson('m1');
    // Pinned to the account, and no reload of its own: the screen reloads once, after.
    expect(state.deletePerson).toHaveBeenCalledWith('m1', 'u1', { reload: false });
    await deps.readRemaining({ partIds: [], personIds: ['m1'] });
    expect(mockReadRemaining).toHaveBeenCalledWith({ partIds: [], personIds: ['m1'] }, 'u1');
  });

  it('leaves the screen with no alert once the check finds the person gone', async () => {
    mockDeleteLibraryItems.mockResolvedValue(outcome({ deleted: 1 }));
    mountStore();
    await render(<MentionDetail />);
    await answer(await openConfirm());
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    // Counts only, never the name.
    expect(mockBreadcrumb).toHaveBeenCalledWith('library', 'person delete', { deleted: 1, failed: 0, unavailable: 0 });
  });

  it('stays and says so when the check still finds the person, reporting what threw', async () => {
    const lost = new Error('network');
    mockDeleteLibraryItems.mockResolvedValue(outcome({ failed: 1, errors: [lost] }));
    mountStore();
    await render(<MentionDetail />);
    await answer(await openConfirm());
    await waitFor(() => expect(alertSpy).toHaveBeenLastCalledWith(deletePersonFailure('Sammy')));
    expect(mockBack).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(lost, { tags: { flow: 'personDelete' } });
    // The row is back to tappable.
    expect(screen.getByRole('button', { name: DELETE_PERSON_COPY.actionLabel }).props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: false }),
    );
  });

  // Review (Sentry): the reload dropped the person from the store before router.back(), so the
  // screen flashed "Mention not found". It leaves first, then reloads once.
  it('leaves before the one reload after the delete', async () => {
    mockDeleteLibraryItems.mockResolvedValue(outcome({ deleted: 1 }));
    let landReload: () => void = () => {};
    const state = mountStore({ loadAll: jest.fn(() => new Promise<void>((resolve) => (landReload = resolve))) });
    await render(<MentionDetail />);
    await answer(await openConfirm());
    await waitFor(() => expect(state.loadAll).toHaveBeenCalledTimes(1));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockBack.mock.invocationCallOrder[0]).toBeLessThan(state.loadAll.mock.invocationCallOrder[0]);
    await act(async () => landReload());
    expect(state.loadAll).toHaveBeenCalledTimes(1);
  });

  it('reloads after a failed delete too, and reports a reload that failed', async () => {
    const lost = new Error('reload failed');
    mockDeleteLibraryItems.mockResolvedValue(outcome({ failed: 1 }));
    const state = mountStore({ loadAll: jest.fn().mockRejectedValue(lost) });
    await render(<MentionDetail />);
    await answer(await openConfirm());
    await waitFor(() => expect(Sentry.captureException).toHaveBeenCalledWith(lost, { tags: { flow: 'personDelete' } }));
    expect(state.loadAll).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenLastCalledWith(deletePersonFailure('Sammy'));
  });

  // A stalled reload never holds the row busy: busy clears with the delete's check.
  it('is not left busy by a reload that never lands', async () => {
    mockDeleteLibraryItems.mockResolvedValue(outcome({ failed: 1 }));
    const state = mountStore({ loadAll: jest.fn(() => new Promise<void>(() => {})) });
    await render(<MentionDetail />);
    await answer(await openConfirm());
    await waitFor(() => expect(state.loadAll).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: DELETE_PERSON_COPY.actionLabel }).props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: false }),
    );
  });

  it('does not reload when nothing was sent', async () => {
    mockDeleteLibraryItems.mockResolvedValue(outcome({ unavailable: 1 }));
    const state = mountStore();
    await render(<MentionDetail />);
    await answer(await openConfirm());
    await waitFor(() => expect(mockDeleteLibraryItems).toHaveBeenCalled());
    expect(state.loadAll).not.toHaveBeenCalled();
  });

  // Review: the screen allows the request to outlive a back swipe; its failure must not alert over
  // an unrelated screen.
  it('reports but does not alert a failure that lands after the screen closed', async () => {
    const lost = new Error('network');
    let settle: (o: unknown) => void = () => {};
    mockDeleteLibraryItems.mockImplementation(() => new Promise((resolve) => (settle = resolve)));
    mountStore();
    const view = await render(<MentionDetail />);
    await answer(await openConfirm());
    await view.unmount();
    await act(async () => settle(outcome({ failed: 1, errors: [lost] })));
    expect(Sentry.captureException).toHaveBeenCalledWith(lost, { tags: { flow: 'personDelete' } });
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('hides the row and says nothing when delete_person turns out to be missing', async () => {
    mockDeleteLibraryItems.mockResolvedValue(outcome({ unavailable: 1 }));
    mountStore();
    await render(<MentionDetail />);
    await answer(await openConfirm());
    await waitFor(() => expect(screen.queryByRole('button', { name: DELETE_PERSON_COPY.actionLabel })).toBeNull());
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('a session change', () => {
  it('sends nothing when the account changed before the confirm was answered', async () => {
    mountStore();
    await render(<MentionDetail />);
    const buttons = await openConfirm();
    identity = { uid: 'u2', epoch: 2 };
    await answer(buttons);
    expect(mockDeleteLibraryItems).not.toHaveBeenCalled();
  });

  it('neither leaves nor reports when the account changed while the delete ran', async () => {
    mockDeleteLibraryItems.mockImplementation(async () => {
      identity = { uid: 'u2', epoch: 2 };
      return outcome({ failed: 1, errors: [new Error('session_mismatch')] });
    });
    mountStore();
    await render(<MentionDetail />);
    await answer(await openConfirm());
    await waitFor(() => expect(mockDeleteLibraryItems).toHaveBeenCalled());
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockBack).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
