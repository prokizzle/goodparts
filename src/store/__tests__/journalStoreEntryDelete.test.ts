/**
 * The store's deleteEntry action (GOO-1040) against the real store: the Supabase guard, the session
 * guards, the confirmed-only removal, which results reload, and an account switch mid-delete.
 */
let mockUseSupabase = true;

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  doc: jest.fn(),
  getDocs: jest.fn(),
  getDoc: jest.fn(),
  query: jest.fn(),
  orderBy: jest.fn(),
  limit: jest.fn(),
  addDoc: jest.fn(),
  onSnapshot: jest.fn(),
  updateDoc: jest.fn(),
  Timestamp: { fromDate: jest.fn() },
}));
jest.mock('../../firebase/config', () => ({ db: {}, ensureAuthenticated: jest.fn(), abandonFirebaseAuth: jest.fn() }));
jest.mock('../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
  ensureSupabaseAuth: jest.fn(),
  abandonSupabaseBootstrap: jest.fn(),
  supabase: { auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } },
}));
jest.mock('../../supabase/auth', () => ({ redeemPendingMergeClaim: jest.fn() }));
jest.mock('../../supabase/ensureBoundOnLaunch', () => ({ ensureBoundOnLaunch: jest.fn(async () => 'no-session') }));
jest.mock('../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  saveOnboardingProfile: jest.fn(),
}));
const mockCancelEntryDelete = jest.fn();
jest.mock('../../supabase/journal', () => ({
  ...jest.requireActual('../../supabase/journal'),
  cancelEntryDelete: (...args: unknown[]) => mockCancelEntryDelete(...args),
}));
jest.mock('../supabaseJournalSnapshot', () => ({
  loadSupabaseJournalSnapshot: jest.fn(() => new Promise(() => {})),
}));
const mockDeleteEntryEverywhere = jest.fn();
jest.mock('../../services/entryDeleteRuntime', () => ({
  deleteEntryEverywhere: (...args: unknown[]) => mockDeleteEntryEverywhere(...args),
}));

import type { EntryDeleteResult } from '../../services/entryDeleteFlow';
import type { FSEntry, FSInsight } from '../journalStoreTypes';
import { useJournalStore } from '../journalStore';
import { oweEntryDeleteCancel, owedEntryDeleteCancels } from '../../services/entryDeleteOwedCancels';
import * as Sentry from '@sentry/react-native';
import { DELETE_ENTRY_COPY } from '../../components/journal/deleteEntryCopy';

const realLoadAll = useJournalStore.getState().loadAll;

const store = () => useJournalStore.getState();
const loadAll = jest.fn(async () => undefined);
const loadEntry = jest.fn(async (_id: string) => null);
const answer = { entryId: 'entry-1', outcome: 'deleted' as const, refusal: null, artifacts: [] };
const citing = { id: 'i1', title: 't', body: 'As you said [entry:entry-1].', evidence: [] } as unknown as FSInsight;
const other = { id: 'i2', title: 't', body: 'b', evidence: [] } as unknown as FSInsight;

beforeEach(() => {
  mockUseSupabase = true;
  mockDeleteEntryEverywhere.mockReset();
  loadAll.mockClear();
  loadEntry.mockClear();
  useJournalStore.setState({
    uid: 'u1',
    loadAll,
    loadEntry,
    detachedEntries: {},
    entries: [{ id: 'entry-1' } as FSEntry, { id: 'entry-2' } as FSEntry],
    entryIds: ['entry-1', 'entry-2'],
    insights: [citing, other],
  });
});

const options = { liveStatus: 'enriched' };

describe('journalStore.deleteEntry', () => {
  it('refuses off Supabase without sending anything', async () => {
    mockUseSupabase = false;
    await expect(store().deleteEntry('entry-1', options)).rejects.toThrow('requires the Supabase backend');
    expect(mockDeleteEntryEverywhere).not.toHaveBeenCalled();
  });

  it('refuses with no account, or for another account than the one pinned', async () => {
    useJournalStore.setState({ uid: null });
    await expect(store().deleteEntry('entry-1', options)).rejects.toThrow('Not authenticated');
    useJournalStore.setState({ uid: 'u1' });
    await expect(store().deleteEntry('entry-1', { ...options, expectedUid: 'u2' })).rejects.toThrow('session_mismatch');
    expect(mockDeleteEntryEverywhere).not.toHaveBeenCalled();
  });

  it('drops a confirmed delete and the insights citing it, then reloads', async () => {
    const result: EntryDeleteResult = { kind: 'deleted', answer, localKept: 0 };
    mockDeleteEntryEverywhere.mockResolvedValue(result);
    await expect(store().deleteEntry('entry-1', { ...options, expectedUid: 'u1' })).resolves.toBe(result);
    expect(mockDeleteEntryEverywhere).toHaveBeenCalledWith({
      entryId: 'entry-1',
      uid: 'u1',
      liveStatus: 'enriched',
      isCurrent: expect.any(Function),
      pendingStatuses: {},
    });
    expect(store().entryIds).toEqual(['entry-2']);
    expect(store().insights).toEqual([other]);
    expect(loadAll).toHaveBeenCalledTimes(1);
  });

  it('passes a collection withdrawal the screen read on to the delete', async () => {
    mockDeleteEntryEverywhere.mockResolvedValue({ kind: 'unknown' });
    await store().deleteEntry('entry-1', { liveStatus: 'received', collectionWithdrawn: true });
    expect(mockDeleteEntryEverywhere).toHaveBeenCalledWith(
      expect.objectContaining({ liveStatus: 'received', collectionWithdrawn: true }),
    );
  });

  it('passes the entry’s submit keys on to the delete', async () => {
    mockDeleteEntryEverywhere.mockResolvedValue({ kind: 'unknown' });
    const entryKeys = { clientSubmitKey: 'k', audioObjectKey: null };
    await store().deleteEntry('entry-1', { liveStatus: 'enriched', entryKeys });
    expect(mockDeleteEntryEverywhere).toHaveBeenCalledWith(expect.objectContaining({ entryKeys }));
  });

  it('passes the delete stamp the screen read on to the delete', async () => {
    mockDeleteEntryEverywhere.mockResolvedValue({ kind: 'unknown' });
    await store().deleteEntry('entry-1', { liveStatus: 'received', collectionWithdrawn: false, deleteStamped: true });
    expect(mockDeleteEntryEverywhere).toHaveBeenCalledWith(
      expect.objectContaining({ liveStatus: 'received', collectionWithdrawn: false, deleteStamped: true }),
    );
  });

  // GOO-1047 holds an entry opened outside the feed apart, and loadAll never reaches it: a kept or
  // unconfirmed delete re-reads that one, so its stamp (or its absence) shows.
  it('re-reads an entry held outside the feed whenever it reloads, and drops it on a confirmed delete', async () => {
    useJournalStore.setState({ entries: [], entryIds: [], detachedEntries: { 'entry-1': { id: 'entry-1' } as FSEntry } });
    mockDeleteEntryEverywhere.mockResolvedValueOnce({ kind: 'kept', answer, recordingRemoved: false });
    await store().deleteEntry('entry-1', options);
    expect(loadEntry).toHaveBeenCalledWith('entry-1');

    loadEntry.mockClear();
    mockDeleteEntryEverywhere.mockResolvedValueOnce({ kind: 'deleted', answer, localKept: 0 });
    await store().deleteEntry('entry-1', options);
    expect(store().detachedEntries).toEqual({});
    expect(loadEntry).not.toHaveBeenCalled();
  });

  it('does not read by id an entry the feed holds', async () => {
    mockDeleteEntryEverywhere.mockResolvedValueOnce({ kind: 'kept', answer, recordingRemoved: false });
    await store().deleteEntry('entry-1', options);
    expect(loadEntry).not.toHaveBeenCalled();
  });

  it('reloads an unconfirmed delete without dropping anything', async () => {
    mockDeleteEntryEverywhere.mockResolvedValue({ kind: 'unknown' });
    await store().deleteEntry('entry-1', options);
    expect(store().entryIds).toEqual(['entry-1', 'entry-2']);
    expect(loadAll).toHaveBeenCalledTimes(1);
  });

  it('leaves a refusal alone, and reloads a kept entry so its stamp is read, dropping neither', async () => {
    mockDeleteEntryEverywhere.mockResolvedValueOnce({ kind: 'refused', refusal: 'entry_in_flight', recordingRemoved: false });
    await store().deleteEntry('entry-1', options);
    expect(loadAll).not.toHaveBeenCalled();

    mockDeleteEntryEverywhere.mockResolvedValueOnce({ kind: 'kept', answer, recordingRemoved: false });
    await store().deleteEntry('entry-1', options);
    expect(store().entryIds).toEqual(['entry-1', 'entry-2']);
    expect(loadAll).toHaveBeenCalledTimes(1);
  });

  it('hands the flow this session’s currency and this phone’s pending-take cards', async () => {
    useJournalStore.setState({
      pendingTranscriptions: [
        { jobId: '4', status: 'failed', createdAt: 1 },
        { jobId: '5', status: 'offline', createdAt: 2 },
      ] as never,
    });
    mockDeleteEntryEverywhere.mockImplementation(async ({ isCurrent }: { isCurrent: () => boolean }) => {
      expect(isCurrent()).toBe(true);
      useJournalStore.setState((s) => ({ sessionEpoch: s.sessionEpoch + 1 }));
      expect(isCurrent()).toBe(false);
      return { kind: 'unknown' };
    });
    await store().deleteEntry('entry-1', options);
    expect(mockDeleteEntryEverywhere.mock.calls[0][0].pendingStatuses).toEqual({ '4': 'failed', '5': 'offline' });
  });

  it('names a take whose entry was deleted as such, whether or not it left the phone', async () => {
    useJournalStore.setState({
      pendingTranscriptions: [
        { jobId: '6', status: 'failed', createdAt: 1, error: DELETE_ENTRY_COPY.takeEntryDeletedKept },
        { jobId: '7', status: 'failed', createdAt: 2, error: DELETE_ENTRY_COPY.takeEntryDeleted },
        { jobId: '8', status: 'failed', createdAt: 3, error: 'Transcription failed' },
      ] as never,
    });
    mockDeleteEntryEverywhere.mockResolvedValue({ kind: 'unknown' });
    await store().deleteEntry('entry-1', options);
    expect(mockDeleteEntryEverywhere.mock.calls[0][0].pendingStatuses).toEqual({
      '6': 'entry_deleted',
      '7': 'entry_deleted',
      '8': 'failed',
    });
  });

  it('names a take refused because its entry is being deleted as such', async () => {
    useJournalStore.setState({
      pendingTranscriptions: [
        { jobId: '9', status: 'failed', createdAt: 1, error: 'entry_deleting [code=P0001]' },
        { jobId: '10', status: 'failed', createdAt: 2, error: 'Transcription failed' },
      ] as never,
    });
    mockDeleteEntryEverywhere.mockResolvedValue({ kind: 'unknown' });
    await store().deleteEntry('entry-1', options);
    expect(mockDeleteEntryEverywhere.mock.calls[0][0].pendingStatuses).toEqual({
      '9': 'entry_deleting',
      '10': 'failed',
    });
  });

  it('marks the entry as being deleted while the flow runs, failed or not', async () => {
    let finish: (r: EntryDeleteResult) => void = () => {};
    mockDeleteEntryEverywhere.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const running = store().deleteEntry('entry-1', options);
    expect(store().entryDeletesInFlight).toEqual(['entry-1']);
    finish({ kind: 'refused', refusal: 'entry_in_flight', recordingRemoved: false });
    await running;
    expect(store().entryDeletesInFlight).toEqual([]);

    mockDeleteEntryEverywhere.mockRejectedValueOnce(new Error('offline'));
    await expect(store().deleteEntry('entry-1', options)).rejects.toThrow('offline');
    expect(store().entryDeletesInFlight).toEqual([]);
  });

  // GOO-1040 review: a begin that throws has already sent cancel_entry_delete, which can fail a
  // parked take with no recording (audio_missing), so the journal reloads before the error surfaces.
  it('reloads the journal when the delete throws, then rethrows', async () => {
    mockDeleteEntryEverywhere.mockRejectedValueOnce(new Error('offline'));
    await expect(store().deleteEntry('entry-1', options)).rejects.toThrow('offline');
    expect(loadAll).toHaveBeenCalledTimes(1);
    expect(store().entryIds).toEqual(['entry-1', 'entry-2']);
  });

  it('reloads nothing for a throw after the account changed', async () => {
    mockDeleteEntryEverywhere.mockImplementationOnce(async () => {
      useJournalStore.setState((s) => ({ sessionEpoch: s.sessionEpoch + 1 }));
      throw new Error('offline');
    });
    await expect(store().deleteEntry('entry-1', options)).rejects.toThrow('offline');
    expect(loadAll).not.toHaveBeenCalled();
  });

  it('forgets an in-flight mark when the account changes', () => {
    useJournalStore.setState({ entryDeletesInFlight: ['entry-1'] });
    store().clearAccountScopedState();
    expect(store().entryDeletesInFlight).toEqual([]);
  });

  it('resolves with a confirmed delete without waiting for the reload', async () => {
    loadAll.mockImplementationOnce(() => new Promise(() => {}));
    mockDeleteEntryEverywhere.mockResolvedValue({ kind: 'deleted', answer, localKept: 0 });
    await expect(store().deleteEntry('entry-1', options)).resolves.toMatchObject({ kind: 'deleted' });
    expect(loadAll).toHaveBeenCalledTimes(1);
  });

  it('writes nothing and reloads nothing when the account changed while the delete ran', async () => {
    mockDeleteEntryEverywhere.mockImplementation(async () => {
      useJournalStore.setState((s) => ({ sessionEpoch: s.sessionEpoch + 1 }));
      return { kind: 'deleted', answer, localKept: 0 };
    });
    await store().deleteEntry('entry-1', options);
    expect(store().entryIds).toEqual(['entry-1', 'entry-2']);
    expect(loadAll).not.toHaveBeenCalled();
  });
});

describe('journalStore.loadAll and owed entry delete cancels', () => {
  beforeEach(() => {
    mockCancelEntryDelete.mockReset();
    useJournalStore.setState({ loadAll: realLoadAll });
  });

  it('sends the cancels owed to this account when its journal loads', async () => {
    oweEntryDeleteCancel('u1', 'entry-9', 's-9');
    oweEntryDeleteCancel('u2', 'entry-8');
    mockCancelEntryDelete.mockResolvedValue({ outcome: 'cancelled' });
    void store().loadAll();
    await new Promise(process.nextTick);
    expect(mockCancelEntryDelete).toHaveBeenCalledTimes(1);
    expect(mockCancelEntryDelete).toHaveBeenCalledWith('entry-9', 'u1', 's-9');  // the token it was owed under (GOO-1050)
    expect(owedEntryDeleteCancels('u1')).toEqual([]);
    expect(owedEntryDeleteCancels('u2')).toEqual(['entry-8']);
  });

  it('keeps a cancel that fails owed, and reports it', async () => {
    const failure = new Error('offline');
    oweEntryDeleteCancel('u1', 'entry-7');
    mockCancelEntryDelete.mockRejectedValue(failure);
    void store().loadAll();
    await new Promise(process.nextTick);
    expect(owedEntryDeleteCancels('u1')).toEqual(['entry-7']);
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, { tags: { flow: 'entryDelete' } });
  });

  // GOO-1040 review: the cancel commits after this load's fetches have read the journal, so a
  // cleared stamp (or a take it failed) shows only on one more load.
  it('loads once more after a cancel it sent went through, as the account that owed it', async () => {
    oweEntryDeleteCancel('u1', 'entry-9');
    mockCancelEntryDelete.mockResolvedValue({ outcome: 'cancelled' });
    useJournalStore.setState({ loadAll });
    void realLoadAll();
    await new Promise(process.nextTick);
    expect(loadAll).toHaveBeenCalledTimes(1);
  });

  // GOO-1053: loadAll never reaches an entry held outside the feed (GOO-1047), so a cleared stamp
  // would keep showing on it until it was reopened.
  it('re-reads each entry held outside the feed whose cancel went through, and only those', async () => {
    oweEntryDeleteCancel('u1', 'entry-9');
    oweEntryDeleteCancel('u1', 'entry-10');
    mockCancelEntryDelete.mockResolvedValue({ outcome: 'cancelled' });
    useJournalStore.setState({
      loadAll,
      // entry-9 is held outside the feed and cancelled; entry-12 is held but was owed nothing.
      detachedEntries: { 'entry-9': { id: 'entry-9' } as FSEntry, 'entry-12': { id: 'entry-12' } as FSEntry },
    });
    void realLoadAll();
    await new Promise(process.nextTick);
    expect(loadAll).toHaveBeenCalledTimes(1);
    expect(loadEntry.mock.calls).toEqual([['entry-9']]);
  });

  it('does not load again when nothing was owed, every cancel failed, or the account changed', async () => {
    useJournalStore.setState({ loadAll });
    void realLoadAll();
    await new Promise(process.nextTick);
    oweEntryDeleteCancel('u1', 'entry-7');
    mockCancelEntryDelete.mockRejectedValueOnce(new Error('offline'));
    void realLoadAll();
    await new Promise(process.nextTick);
    let answer: (v: unknown) => void = () => {};
    mockCancelEntryDelete.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    void realLoadAll();
    await new Promise(process.nextTick);
    useJournalStore.setState((s) => ({ sessionEpoch: s.sessionEpoch + 1 }));
    answer({ outcome: 'cancelled' });
    await new Promise(process.nextTick);
    expect(mockCancelEntryDelete).toHaveBeenCalledTimes(2);
    expect(loadAll).not.toHaveBeenCalled();
  });

  it('sends nothing off Supabase', async () => {
    mockUseSupabase = false;
    oweEntryDeleteCancel('u1', 'entry-6');
    void store().loadAll().catch(() => undefined);
    await new Promise(process.nextTick);
    expect(mockCancelEntryDelete).not.toHaveBeenCalled();
  });
});
