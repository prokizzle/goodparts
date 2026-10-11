/**
 * Deleting parts and people and checking each went (GOO-1041). The deletes and the read are faked;
 * the counting and the missing-function rule run for real.
 */
const mockMarkUnavailable = jest.fn();
jest.mock('../personDeleteAvailability', () => {
  const actual = jest.requireActual('../personDeleteAvailability');
  return { ...actual, markPersonDeleteUnavailable: () => mockMarkUnavailable() };
});

import { deleteLibraryItems, libraryDeleteDeps, reloadAfterLibraryDelete, type LibraryDeleteDeps } from '../libraryDelete';
import { RELOAD_TIMEOUT_MS } from '../../store/journalStoreHelpers';
import { PersonDeleteUnavailableError } from '../personDeleteAvailability';
import type { ReviewCandidates } from '../entryDeleteReview';

const NONE_LEFT: ReviewCandidates = { partIds: [], personIds: [] };

function deps(over: Partial<LibraryDeleteDeps> = {}): LibraryDeleteDeps & {
  deletePart: jest.Mock;
  deletePerson: jest.Mock;
  readRemaining: jest.Mock;
  reload: jest.Mock;
} {
  return {
    deletePart: jest.fn().mockResolvedValue(undefined),
    deletePerson: jest.fn().mockResolvedValue(undefined),
    readRemaining: jest.fn().mockResolvedValue(NONE_LEFT),
    reload: jest.fn().mockResolvedValue(undefined),
    ...over,
  } as never;
}

beforeEach(() => jest.clearAllMocks());

describe('deleteLibraryItems', () => {
  it('deletes each in turn, then checks them all in one read', async () => {
    const d = deps();
    const order: string[] = [];
    d.deletePart.mockImplementation(async (id: string) => void order.push(`part:${id}`));
    d.deletePerson.mockImplementation(async (id: string) => void order.push(`person:${id}`));

    const outcome = await deleteLibraryItems(
      [
        { kind: 'part', id: 'p1' },
        { kind: 'person', id: 'm1' },
        { kind: 'part', id: 'p2' },
      ],
      d,
    );

    expect(order).toEqual(['part:p1', 'person:m1', 'part:p2']);
    expect(d.readRemaining).toHaveBeenCalledTimes(1);
    expect(d.readRemaining).toHaveBeenCalledWith({ partIds: ['p1', 'p2'], personIds: ['m1'] });
    expect(outcome).toEqual({ deleted: 3, failed: 0, unavailable: 0, errors: [] });
  });

  it('counts a row the read still finds as failed, even when its delete answered', async () => {
    const d = deps({ readRemaining: jest.fn().mockResolvedValue({ partIds: ['p1'], personIds: ['m1'] }) });
    const outcome = await deleteLibraryItems(
      [
        { kind: 'part', id: 'p1' },
        { kind: 'person', id: 'm1' },
        { kind: 'person', id: 'm2' },
      ],
      d,
    );
    expect(outcome).toEqual({ deleted: 1, failed: 2, unavailable: 0, errors: [] });
  });

  it('does not mistake a person for a part with the same id', async () => {
    const d = deps({ readRemaining: jest.fn().mockResolvedValue({ partIds: ['x'], personIds: [] }) });
    const outcome = await deleteLibraryItems([{ kind: 'person', id: 'x' }], d);
    expect(outcome.deleted).toBe(1);
  });

  it('counts a row the read no longer finds as deleted, even when its delete threw, and keeps the error', async () => {
    const lost = new Error('network');
    const d = deps({ deletePart: jest.fn().mockRejectedValue(lost) });
    const outcome = await deleteLibraryItems([{ kind: 'part', id: 'p1' }], d);
    expect(outcome).toEqual({ deleted: 1, failed: 0, unavailable: 0, errors: [lost] });
  });

  it('counts every row as failed when the read fails: nothing unconfirmed is reported gone', async () => {
    const offline = new Error('offline');
    const d = deps({ readRemaining: jest.fn().mockRejectedValue(offline) });
    const outcome = await deleteLibraryItems(
      [
        { kind: 'part', id: 'p1' },
        { kind: 'person', id: 'm1' },
      ],
      d,
    );
    expect(outcome).toEqual({ deleted: 0, failed: 2, unavailable: 0, errors: [offline] });
  });

  it('leaves a person alone, unreported, when delete_person is missing, and marks it for the run', async () => {
    const d = deps({ deletePerson: jest.fn().mockRejectedValue(new PersonDeleteUnavailableError()) });
    const outcome = await deleteLibraryItems(
      [
        { kind: 'part', id: 'p1' },
        { kind: 'person', id: 'm1' },
      ],
      d,
    );
    expect(mockMarkUnavailable).toHaveBeenCalledTimes(1);
    expect(d.readRemaining).toHaveBeenCalledWith({ partIds: ['p1'], personIds: [] });
    expect(outcome).toEqual({ deleted: 1, failed: 0, unavailable: 1, errors: [] });
  });

  it('reads nothing when nothing was sent', async () => {
    const d = deps({ deletePerson: jest.fn().mockRejectedValue(new PersonDeleteUnavailableError()) });
    const outcome = await deleteLibraryItems([{ kind: 'person', id: 'm1' }], d);
    expect(d.readRemaining).not.toHaveBeenCalled();
    expect(outcome).toEqual({ deleted: 0, failed: 0, unavailable: 1, errors: [] });
  });
});

describe('libraryDeleteDeps', () => {
  function actions() {
    return {
      deletePart: jest.fn().mockResolvedValue(undefined),
      deletePerson: jest.fn().mockResolvedValue(undefined),
      loadAll: jest.fn().mockResolvedValue(undefined),
    };
  }

  // Each send is still pinned to the account; none reloads, the caller reloads once after.
  it('binds both deletes and the read to the account the delete was offered to, without a reload each', async () => {
    const store = actions();
    const read = jest.fn().mockResolvedValue(NONE_LEFT);
    const bound = libraryDeleteDeps(store, 'u1', read);

    await bound.deletePart('p1');
    await bound.deletePerson('m1');
    await bound.readRemaining({ partIds: ['p1'], personIds: ['m1'] });

    expect(store.deletePart).toHaveBeenCalledWith('p1', 'u1', { reload: false });
    expect(store.deletePerson).toHaveBeenCalledWith('m1', 'u1', { reload: false });
    expect(read).toHaveBeenCalledWith({ partIds: ['p1'], personIds: ['m1'] }, 'u1');
    expect(store.loadAll).not.toHaveBeenCalled();
  });

  it('reloads the store when asked', async () => {
    const store = actions();
    await libraryDeleteDeps(store, 'u1', jest.fn()).reload();
    expect(store.loadAll).toHaveBeenCalledTimes(1);
  });
});

describe('deleteLibraryItems and the reload', () => {
  it('never reloads between or after the deletes: that is the caller’s one reload', async () => {
    const d = deps();
    await deleteLibraryItems(
      [
        { kind: 'part', id: 'p1' },
        { kind: 'person', id: 'm1' },
      ],
      d,
    );
    expect(d.reload).not.toHaveBeenCalled();
  });
});

describe('reloadAfterLibraryDelete', () => {
  afterEach(() => jest.useRealTimers());

  it('answers null once the reload lands', async () => {
    const d = deps();
    await expect(reloadAfterLibraryDelete(d)).resolves.toBeNull();
    expect(d.reload).toHaveBeenCalledTimes(1);
  });

  it('answers what the reload threw, for the caller to report', async () => {
    const lost = new Error('offline');
    await expect(reloadAfterLibraryDelete(deps({ reload: jest.fn().mockRejectedValue(lost) }))).resolves.toBe(lost);
  });

  // A stalled reload must not hold the caller: it settles at the store's reload deadline.
  it('gives up on a reload that never lands, at the store’s reload deadline', async () => {
    jest.useFakeTimers();
    const pending = reloadAfterLibraryDelete(deps({ reload: jest.fn(() => new Promise<void>(() => {})) }));
    jest.advanceTimersByTime(RELOAD_TIMEOUT_MS);
    await expect(pending).resolves.toEqual(new Error('Library reload timed out'));
  });
});
