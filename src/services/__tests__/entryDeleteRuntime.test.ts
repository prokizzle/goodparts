/** The single-entry delete's wiring (GOO-1040): every effect reaches the right call, as the right account. */
import * as Sentry from '@sentry/react-native';

const mockEnsureStartup = jest.fn(async () => undefined);
const mockDiscard = jest.fn(async (_jobId: string) => 'discarded');
const mockSb = {
  beginEntryDelete: jest.fn(),
  cancelEntryDelete: jest.fn(async () => ({ outcome: 'cancelled' })),
  deleteEntry: jest.fn(),
  removeOwnEntryAudio: jest.fn(async () => true),
  verifyEntryDeleted: jest.fn(),
};
const mockRuntime = {
  persistedJobs: [] as unknown[],
  mergedOwners: [] as unknown[],
  persistedJobsUnreadable: false,
  wavListingUnreadable: false,
  mergedOwnersUnreadable: false,
};

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));
jest.mock('../../supabase/journal', () => ({
  beginEntryDelete: (...a: unknown[]) => mockSb.beginEntryDelete(...a),
  cancelEntryDelete: (...a: unknown[]) => (mockSb.cancelEntryDelete as jest.Mock)(...a),
  deleteEntry: (...a: unknown[]) => mockSb.deleteEntry(...a),
  removeOwnEntryAudio: (...a: unknown[]) => (mockSb.removeOwnEntryAudio as jest.Mock)(...a),
  verifyEntryDeleted: (...a: unknown[]) => mockSb.verifyEntryDeleted(...a),
}));
jest.mock('../recordingTranscriptionStartup', () => ({ ensureTranscriptionStartup: () => mockEnsureStartup() }));
jest.mock('../recordingQueueControls', () => ({ discardTranscription: (id: string) => mockDiscard(id) }));
const mockSettle = jest.fn(async (_jobId: string) => true);
jest.mock('../transcriptionDrain/entryDeletedTake', () => ({ settleTakeOfDeletedEntry: (id: string) => mockSettle(id) }));
let mockStampCount = 0;
jest.mock('../entryDeleteStamp', () => ({ newEntryDeleteStamp: () => `s-${++mockStampCount}` }));
jest.mock('../transcriptionQueueRuntime', () => ({
  get queueRuntime() {
    return mockRuntime;
  },
}));

import { deleteEntryEverywhere, entryDeleteQueueSnapshot } from '../entryDeleteRuntime';
import { isEntryDeleteUnavailable } from '../entryDeleteAvailability';
import { EntryDeleteUnavailableError } from '../entryDeleteFlow';
import {
  flushOwedEntryDeleteCancels,
  oweEntryDeleteCancel,
  owedEntryDeleteCancels,
  forgetOwedEntryDeleteCancel,
  hydrateOwedEntryDeleteCancels,
} from '../entryDeleteOwedCancels';

let isolatedRun: Promise<unknown> = Promise.resolve();
import { isEntryDeleteInFlight } from '../entryDeleteInFlight';

const REQUEST = { entryId: 'entry-1', uid: 'u1', liveStatus: 'enriched', isCurrent: () => true };

const DELETED = { entryId: 'entry-1', outcome: 'deleted', refusal: null, artifacts: [] };

beforeEach(() => {
  jest.clearAllMocks();
  mockStampCount = 0;
  mockRuntime.persistedJobs = [];
  mockRuntime.wavListingUnreadable = false;
  mockSb.beginEntryDelete.mockResolvedValue({ outcome: 'begun', audioObjectKey: 'u1/a.wav' });
  mockSb.deleteEntry.mockResolvedValue(DELETED);
  mockSb.verifyEntryDeleted.mockResolvedValue(DELETED);
  for (const id of owedEntryDeleteCancels('u1')) forgetOwedEntryDeleteCancel('u1', id);
});

describe('entryDeleteQueueSnapshot', () => {
  it('waits for the startup sweep, then reads the queue and its three readability flags', async () => {
    mockRuntime.wavListingUnreadable = true;
    const snapshot = await entryDeleteQueueSnapshot();
    expect(mockEnsureStartup).toHaveBeenCalledTimes(1);
    expect(snapshot).toEqual({
      jobs: [],
      mergedOwners: [],
      persistedJobsUnreadable: false,
      wavListingUnreadable: true,
      mergedOwnersUnreadable: false,
    });
  });
});

describe('deleteEntryEverywhere', () => {
  it('sends every call as the account that asked, and discards the stamped take through the queue', async () => {
    mockRuntime.persistedJobs = [{ jobId: '4', uid: 'u1', submittedEntryId: 'entry-1' }];
    await expect(deleteEntryEverywhere(REQUEST)).resolves.toEqual({
      kind: 'deleted',
      answer: DELETED,
      localKept: 0,
    });
    expect(mockSb.beginEntryDelete).toHaveBeenCalledWith('entry-1', 'u1', 's-1');
    expect(mockSb.removeOwnEntryAudio).toHaveBeenCalledWith('u1/a.wav', 'u1');
    expect(mockSb.deleteEntry).toHaveBeenCalledWith('entry-1', 'u1');
    expect(mockSb.verifyEntryDeleted).toHaveBeenCalledWith('entry-1', 'u1');
    expect(mockDiscard).toHaveBeenCalledWith('4');
  });

  // GOO-1040: a take held for this entry (its key is the entry's) is settled through the queue.
  it('carries the entry’s submit keys to the plan, and settles this entry’s held take through the queue', async () => {
    mockRuntime.persistedJobs = [
      { jobId: '5', uid: 'u1', createdAt: 55 },
      { jobId: '6', uid: 'u1', createdAt: 66 },
    ];
    const request = {
      ...REQUEST,
      pendingStatuses: { '5': 'entry_deleting' as const, '6': 'entry_deleting' as const },
      entryKeys: { clientSubmitKey: '5-55', audioObjectKey: null },
    };
    await expect(deleteEntryEverywhere(request)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 0 });
    expect(mockSettle).toHaveBeenCalledTimes(1);
    expect(mockSettle).toHaveBeenCalledWith('5');
  });

  it('carries a collection withdrawal to the plan, so a parked take reaches begin', async () => {
    await expect(deleteEntryEverywhere({ ...REQUEST, liveStatus: 'received', collectionWithdrawn: true })).resolves.toEqual(
      { kind: 'deleted', answer: DELETED, localKept: 0 },
    );
    expect(mockSb.beginEntryDelete).toHaveBeenCalledWith('entry-1', 'u1', 's-1');
  });

  it('carries the delete stamp to the plan, so a kept entry reinstated since reaches begin', async () => {
    await expect(deleteEntryEverywhere({ ...REQUEST, liveStatus: 'received', deleteStamped: true })).resolves.toEqual({
      kind: 'deleted',
      answer: DELETED,
      localKept: 0,
    });
    expect(mockSb.beginEntryDelete).toHaveBeenCalledWith('entry-1', 'u1', 's-1');
  });

  it('refuses a received take before begin when no withdrawal parks it', async () => {
    await expect(deleteEntryEverywhere({ ...REQUEST, liveStatus: 'received' })).resolves.toEqual(
      expect.objectContaining({ kind: 'refused', refusal: 'entry_running' }),
    );
    expect(mockSb.beginEntryDelete).not.toHaveBeenCalled();
  });

  it('cancels as the same account and reports the failure with no key', async () => {
    const failure = new Error('denied');
    (mockSb.removeOwnEntryAudio as jest.Mock).mockRejectedValueOnce(failure);
    await expect(deleteEntryEverywhere(REQUEST)).resolves.toEqual({
      kind: 'not_started',
    });
    expect(mockSb.cancelEntryDelete).toHaveBeenCalledWith('entry-1', 'u1', 's-1');
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, { tags: { flow: 'entryDelete', entryId: 'entry-1' } });
    expect(Sentry.captureMessage).toHaveBeenCalledWith('entryDelete', {
      level: 'warning',
      tags: { flow: 'entryDelete', reason: 'audio_not_removed', entryId: 'entry-1' },
    });
    expect(JSON.stringify((Sentry.captureMessage as jest.Mock).mock.calls)).not.toContain('u1/a.wav');
  });

  it('marks the delete unavailable for this run when the RPC is missing', async () => {
    mockSb.beginEntryDelete.mockRejectedValueOnce(new EntryDeleteUnavailableError('begin_entry_delete'));
    expect(isEntryDeleteUnavailable()).toBe(false);
    await expect(deleteEntryEverywhere(REQUEST)).resolves.toEqual({
      kind: 'unavailable',
    });
    expect(isEntryDeleteUnavailable()).toBe(true);
  });

  it('owes the cancel to the account the delete started for when the session changed', async () => {
    const isCurrent = jest.fn().mockReturnValueOnce(false);
    await expect(deleteEntryEverywhere({ ...REQUEST, isCurrent })).resolves.toEqual({ kind: 'unknown' });
    expect(mockSb.removeOwnEntryAudio).not.toHaveBeenCalled();
    expect(mockSb.cancelEntryDelete).not.toHaveBeenCalled();
    expect(owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
  });

  it('owes the cancel to the account a proven merge moved the entry into', async () => {
    // An anonymous delete interrupted by a sign-in that merged its journal: claim_anonymous_data
    // moved the stamped entry, so only the destination account's cancel can clear the stamp.
    mockRuntime.mergedOwners = [{ from: 'u1', to: 'u2' }];
    try {
      const isCurrent = jest.fn().mockReturnValueOnce(false);
      await expect(deleteEntryEverywhere({ ...REQUEST, isCurrent })).resolves.toEqual({ kind: 'unknown' });
      expect(owedEntryDeleteCancels('u1')).toEqual([]);
      expect(owedEntryDeleteCancels('u2')).toEqual(['entry-1']);
    } finally {
      mockRuntime.mergedOwners = [];
      forgetOwedEntryDeleteCancel('u2', 'entry-1');
    }
  });

  it('takes over a cancel an earlier attempt owed for the same entry, so a flush cannot clear its stamp', async () => {
    oweEntryDeleteCancel('u1', 'entry-1');
    oweEntryDeleteCancel('u1', 'entry-2');
    await deleteEntryEverywhere(REQUEST);
    expect(owedEntryDeleteCancels('u1')).toEqual(['entry-2']);
  });

  // GOO-1040 review: the attempt takes the cancel over only once begin re-stamps the entry. A plan
  // or begin refusal sends nothing, so the earlier attempt's stamp still needs that cancel.
  it('keeps an owed cancel when the plan refuses, since this attempt never stamped the entry', async () => {
    oweEntryDeleteCancel('u1', 'entry-1');
    mockRuntime.persistedJobs = [{ jobId: '4', uid: 'u1' }];
    await expect(deleteEntryEverywhere({ ...REQUEST, pendingStatuses: { '4': 'failed' } })).resolves.toMatchObject({
      kind: 'refused',
    });
    expect(mockSb.beginEntryDelete).not.toHaveBeenCalled();
    expect(owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
  });

  it('keeps an owed cancel when begin refuses, or the RPC is missing', async () => {
    oweEntryDeleteCancel('u1', 'entry-1');
    mockSb.beginEntryDelete.mockResolvedValueOnce({ outcome: 'refused', refusal: 'entry_in_flight' });
    await expect(deleteEntryEverywhere(REQUEST)).resolves.toMatchObject({ kind: 'refused', refusal: 'entry_in_flight' });
    expect(owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
    mockSb.beginEntryDelete.mockRejectedValueOnce(new EntryDeleteUnavailableError('begin_entry_delete'));
    await expect(deleteEntryEverywhere(REQUEST)).resolves.toEqual({ kind: 'unavailable' });
    expect(owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
  });

  it('joins a second delete of the same entry to the running one, so it never begins twice', async () => {
    let begun: (v: unknown) => void = () => {};
    mockSb.beginEntryDelete.mockImplementationOnce(() => new Promise((resolve) => (begun = resolve)));
    const first = deleteEntryEverywhere(REQUEST);
    const second = deleteEntryEverywhere(REQUEST);
    expect(isEntryDeleteInFlight('u1', 'entry-1')).toBe(true);
    await new Promise(process.nextTick);
    begun({ outcome: 'begun', audioObjectKey: 'u1/a.wav' });
    const [one, two] = await Promise.all([first, second]);
    expect(two).toBe(one);
    expect(mockSb.beginEntryDelete).toHaveBeenCalledTimes(1);
    expect(mockSb.cancelEntryDelete).not.toHaveBeenCalled();
    expect(isEntryDeleteInFlight('u1', 'entry-1')).toBe(false);
  });

  it('waits for a cancel already on its way for the entry before it begins', async () => {
    // A process that has read the stored cancels (every flush after a launch's first).
    await hydrateOwedEntryDeleteCancels();
    oweEntryDeleteCancel('u1', 'entry-1');
    const order: string[] = [];
    let answer: () => void = () => {};
    const flushing = flushOwedEntryDeleteCancels(
      'u1',
      () => new Promise<void>((resolve) => (answer = () => { order.push('cancel'); resolve(); })),
      jest.fn(),
    );
    mockSb.beginEntryDelete.mockImplementationOnce(async () => {
      order.push('begin');
      return { outcome: 'begun', audioObjectKey: 'u1/a.wav' };
    });
    const deleting = deleteEntryEverywhere(REQUEST);
    await new Promise(process.nextTick);
    expect(mockSb.beginEntryDelete).not.toHaveBeenCalled();
    answer();
    await Promise.all([deleting, flushing]);
    expect(order).toEqual(['cancel', 'begin']);
  });

  // The launch's first flush reads the store before it sends. A delete that starts meanwhile is in
  // flight by the time the flush resumes, so the flush skips its cancel and leaves it owed; begin's
  // 'begun' then takes it over, as for any delete of an entry with a cancel owed.
  it('takes over a cancel a launch’s first flush had not sent yet', async () => {
    jest.isolateModules(() => {
      const owedApi = require('../entryDeleteOwedCancels') as typeof import('../entryDeleteOwedCancels');
      const runtimeApi = require('../entryDeleteRuntime') as typeof import('../entryDeleteRuntime');
      owedApi.oweEntryDeleteCancel('u1', 'entry-1');
      const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
      const flushing = owedApi.flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
      const deleting = runtimeApi.deleteEntryEverywhere(REQUEST);
      isolatedRun = Promise.all([deleting, flushing]).then(([result]) => {
        expect(cancel).not.toHaveBeenCalled();
        expect(owedApi.owedEntryDeleteCancels('u1')).toEqual([]);
        return result;
      });
    });
    await expect(isolatedRun).resolves.toEqual(expect.objectContaining({ kind: 'deleted' }));
  });

  it('still owes a flush cancel that failed while this delete waited, when its plan then refuses', async () => {
    oweEntryDeleteCancel('u1', 'entry-1');
    let refuse: (e: unknown) => void = () => {};
    const flushing = flushOwedEntryDeleteCancels('u1', () => new Promise((_r, reject) => (refuse = reject)), jest.fn());
    mockRuntime.persistedJobs = [{ jobId: '4', uid: 'u1' }];
    const deleting = deleteEntryEverywhere({ ...REQUEST, pendingStatuses: { '4': 'failed' } });
    await new Promise(process.nextTick);
    refuse(new Error('offline'));
    await expect(deleting).resolves.toMatchObject({ kind: 'refused' });
    await flushing;
    expect(mockSb.beginEntryDelete).not.toHaveBeenCalled();
    expect(owedEntryDeleteCancels('u1')).toEqual(['entry-1']);
  });

  it('takes over a flush cancel that failed while this delete waited, once its begin answers begun', async () => {
    oweEntryDeleteCancel('u1', 'entry-1');
    let refuse: (e: unknown) => void = () => {};
    const flushing = flushOwedEntryDeleteCancels('u1', () => new Promise((_r, reject) => (refuse = reject)), jest.fn());
    const deleting = deleteEntryEverywhere(REQUEST);
    await new Promise(process.nextTick);
    refuse(new Error('offline'));
    await Promise.all([deleting, flushing]);
    expect(mockSb.beginEntryDelete).toHaveBeenCalledTimes(1);
    expect(owedEntryDeleteCancels('u1')).toEqual([]);
  });

  // GOO-1050: one stamp token per attempt. Its begin records it, so its cancel clears only a stamp it
  // set; a later attempt, here or on another phone, takes the stamp over with its own. delete_entry
  // takes none: an attempt that removed the recording finishes its delete even after a takeover.
  it('sends one token per attempt to begin and cancel, none to delete, and a new one the next attempt', async () => {
    mockSb.deleteEntry.mockResolvedValueOnce({ entryId: 'entry-1', outcome: 'refused', refusal: 'delete_not_begun', artifacts: [] });
    await expect(deleteEntryEverywhere(REQUEST)).resolves.toMatchObject({ kind: 'refused', refusal: 'delete_not_begun' });
    expect(mockSb.beginEntryDelete).toHaveBeenLastCalledWith('entry-1', 'u1', 's-1');
    expect(mockSb.deleteEntry).toHaveBeenLastCalledWith('entry-1', 'u1');
    expect(mockSb.cancelEntryDelete).toHaveBeenLastCalledWith('entry-1', 'u1', 's-1');
    await deleteEntryEverywhere(REQUEST);
    expect(mockSb.beginEntryDelete).toHaveBeenLastCalledWith('entry-1', 'u1', 's-2');
  });

  it('owes a cancel it cannot send under the attempt’s token', async () => {
    const isCurrent = jest.fn().mockReturnValueOnce(false);
    await deleteEntryEverywhere({ ...REQUEST, isCurrent });
    const cancel = jest.fn(async () => ({ outcome: 'cancelled' }));
    await flushOwedEntryDeleteCancels('u1', cancel, jest.fn());
    expect(cancel.mock.calls).toEqual([['entry-1', 's-1']]);
  });

  it('hands a kept delete’s token back with its result, so the launch sweep can cancel under it', async () => {
    const kept = { entryId: 'entry-1', outcome: 'kept', refusal: null, artifacts: [] };
    mockSb.deleteEntry.mockResolvedValueOnce(kept);
    await expect(deleteEntryEverywhere(REQUEST)).resolves.toEqual({
      kind: 'kept',
      answer: kept,
      recordingRemoved: true,
      stamp: 's-1',
    });
  });

  it('passes this phone’s pending-take cards to the plan, so the refusal names what clears it', async () => {
    mockRuntime.persistedJobs = [{ jobId: '4', uid: 'u1' }];
    await expect(deleteEntryEverywhere({ ...REQUEST, pendingStatuses: { '4': 'failed' } })).resolves.toEqual({
      kind: 'refused',
      refusal: 'queue_owes_action',
      recordingRemoved: false,
    });
  });
});
