import { EntryDeleteUnavailableError, runEntryDelete, type EntryDeleteDeps } from '../entryDeleteFlow';
import type { EntryDeleteAnswer } from '../entryDeleteAnswer';
import type { EntryDeleteQueueSnapshot } from '../entryDeletePlan';
import type { TranscriptionJob } from '../transcriptionQueue';

const REQUEST = { entryId: 'entry-1', uid: 'u1', liveStatus: 'enriched' };

function answer(outcome: EntryDeleteAnswer['outcome'], artifacts: EntryDeleteAnswer['artifacts'] = []): EntryDeleteAnswer {
  return { entryId: 'entry-1', outcome, refusal: outcome === 'refused' ? 'entry_in_flight' : null, artifacts };
}

const DELETED = answer('deleted', [{ artifact: 'entry', status: 'removed', count: 1 }]);
const RESIDUE = answer('deleted_with_residue', [
  { artifact: 'entry', status: 'removed', count: 1 },
  { artifact: 'insights', status: 'not_removed', count: 1 },
]);

function snapshot(overrides: Partial<EntryDeleteQueueSnapshot> = {}): EntryDeleteQueueSnapshot {
  return {
    jobs: [],
    mergedOwners: [],
    persistedJobsUnreadable: false,
    wavListingUnreadable: false,
    mergedOwnersUnreadable: false,
    ...overrides,
  };
}

function deps(overrides: Partial<EntryDeleteDeps> = {}): EntryDeleteDeps & { order: string[] } {
  const order: string[] = [];
  const track = <A extends unknown[], R>(name: string, impl: (...args: A) => Promise<R>) =>
    jest.fn(async (...args: A) => {
      order.push(name);
      return impl(...args);
    });
  return {
    order,
    queueSnapshot: jest.fn(async () => snapshot()),
    begin: track('begin', async () => ({ outcome: 'begun' as const, audioObjectKey: 'u1/take.wav' })),
    cancel: track('cancel', async () => ({ outcome: 'cancelled' as const })),
    removeOwnAudio: track('remove', async () => true),
    deleteEntry: track('delete', async () => DELETED),
    verify: track('verify', async () => DELETED),
    discardJob: track('discard', async () => 'discarded' as const),
    settleHeldTake: track('settle', async () => true),
    isCurrent: jest.fn(() => true),
    oweCancel: jest.fn(),
    takeOverCancel: jest.fn(),
    markUnavailable: jest.fn(),
    warn: jest.fn(),
    reportError: jest.fn(),
    ...overrides,
  };
}

const stampedJob = { jobId: '7', uid: 'u1', submittedEntryId: 'entry-1' } as TranscriptionJob;

describe('runEntryDelete', () => {
  it('plans, begins, removes the recording, deletes, verifies, then discards the stamped take', async () => {
    const d = deps({ queueSnapshot: jest.fn(async () => snapshot({ jobs: [stampedJob] })) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 0 });
    expect(d.order).toEqual(['begin', 'remove', 'delete', 'verify', 'discard']);
    expect(d.removeOwnAudio).toHaveBeenCalledWith('u1/take.wav');
    expect(d.discardJob).toHaveBeenCalledWith('7');
    expect(d.warn).not.toHaveBeenCalled();
  });

  it('refuses before sending anything when the plan refuses', async () => {
    const d = deps({ queueSnapshot: jest.fn(async () => snapshot({ wavListingUnreadable: true })) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({
      kind: 'refused',
      refusal: 'queue_unreadable',
      recordingRemoved: false,
    });
    expect(d.begin).not.toHaveBeenCalled();
  });

  it('reads a queue it could not snapshot as unreadable, and reports the failure', async () => {
    const failure = new Error('storage');
    const d = deps({ queueSnapshot: jest.fn(async () => Promise.reject(failure)) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({
      kind: 'refused',
      refusal: 'queue_unreadable',
      recordingRemoved: false,
    });
    expect(d.reportError).toHaveBeenCalledWith(failure);
    expect(d.begin).not.toHaveBeenCalled();
  });

  it('takes over an owed cancel only once begin answers begun', async () => {
    const takeOverCancel = jest.fn();
    const d = deps({ takeOverCancel });
    await runEntryDelete(REQUEST, d);
    expect(takeOverCancel).toHaveBeenCalledWith('entry-1');
    expect(takeOverCancel.mock.invocationCallOrder[0]).toBeLessThan((d.removeOwnAudio as jest.Mock).mock.invocationCallOrder[0]);
  });

  it('never takes over an owed cancel when the plan or begin refuses, or begin is missing or throws', async () => {
    const takeOverCancel = jest.fn();
    await runEntryDelete(REQUEST, deps({ takeOverCancel, queueSnapshot: jest.fn(async () => snapshot({ wavListingUnreadable: true })) }));
    await runEntryDelete(
      REQUEST,
      deps({ takeOverCancel, begin: jest.fn(async () => ({ outcome: 'refused' as const, refusal: 'entry_in_flight' })) }),
    );
    await runEntryDelete(
      REQUEST,
      deps({ takeOverCancel, begin: jest.fn(async () => Promise.reject(new EntryDeleteUnavailableError('begin_entry_delete'))) }),
    );
    await runEntryDelete(REQUEST, deps({ takeOverCancel, begin: jest.fn(async () => Promise.reject(new Error('offline'))) })).catch(
      () => undefined,
    );
    expect(takeOverCancel).not.toHaveBeenCalled();
  });

  it('passes on the server’s refusal to begin', async () => {
    const d = deps({ begin: jest.fn(async () => ({ outcome: 'refused' as const, refusal: 'entry_in_flight' })) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({
      kind: 'refused',
      refusal: 'entry_in_flight',
      recordingRemoved: false,
    });
    expect(d.removeOwnAudio).not.toHaveBeenCalled();
    expect(d.verify).not.toHaveBeenCalled();
  });

  it('hides the action when the database has no begin RPC, before any side effect', async () => {
    const d = deps({ begin: jest.fn(async () => Promise.reject(new EntryDeleteUnavailableError('begin_entry_delete'))) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'unavailable' });
    expect(d.markUnavailable).toHaveBeenCalledTimes(1);
    expect(d.warn).toHaveBeenCalledWith('missing_rpc');
    expect(d.removeOwnAudio).not.toHaveBeenCalled();
  });

  it('rethrows any other failure to begin, after clearing a stamp that may have committed', async () => {
    const failure = new Error('offline');
    const d = deps({ begin: jest.fn(async () => Promise.reject(failure)) });
    await expect(runEntryDelete(REQUEST, d)).rejects.toBe(failure);
    expect(d.markUnavailable).not.toHaveBeenCalled();
    expect(d.cancel).toHaveBeenCalledWith('entry-1');
    expect(d.oweCancel).not.toHaveBeenCalled();
  });

  it('owes the cancel for later when clearing after a failed begin fails too', async () => {
    const failure = new Error('offline');
    const cancelFailure = new Error('still offline');
    const d = deps({
      begin: jest.fn(async () => Promise.reject(failure)),
      cancel: jest.fn(async () => Promise.reject(cancelFailure)),
    });
    await expect(runEntryDelete(REQUEST, d)).rejects.toBe(failure);
    expect(d.reportError).toHaveBeenCalledWith(cancelFailure);
    expect(d.oweCancel).toHaveBeenCalledWith('entry-1');
  });

  // GOO-1040 (e): the session switched between the check and the cancel, so the server refused the
  // cancel as session_mismatch. Expected: owed to its account, no Sentry report.
  it('owes a cancel refused as session_mismatch without reporting it', async () => {
    const failure = new Error('offline');
    const d = deps({
      begin: jest.fn(async () => Promise.reject(failure)),
      cancel: jest.fn(async () => Promise.reject(new Error('session_mismatch [code=28000]'))),
    });
    await expect(runEntryDelete(REQUEST, d)).rejects.toBe(failure);
    expect(d.oweCancel).toHaveBeenCalledWith('entry-1');
    expect(d.reportError).not.toHaveBeenCalled();
  });

  it('owes the cancel rather than sending it when the session changed during a failed begin', async () => {
    const failure = new Error('session_mismatch');
    const d = deps({ begin: jest.fn(async () => Promise.reject(failure)), isCurrent: jest.fn(() => false) });
    await expect(runEntryDelete(REQUEST, d)).rejects.toBe(failure);
    expect(d.cancel).not.toHaveBeenCalled();
    expect(d.oweCancel).toHaveBeenCalledWith('entry-1');
  });

  // GOO-1040 review: every RPC after begin names the account it started for, so after a switch they
  // would all fail as session_mismatch. The flow stops instead, and owes the cancel to that account.
  it.each([
    ['before the recording is removed', 1, ['begin']],
    ['before delete_entry', 2, ['begin', 'remove']],
    ['before verify', 3, ['begin', 'remove', 'delete']],
  ] as const)('stops when the session changed %s, and owes the cancel', async (_label, steps, sent) => {
    const run = deps();
    // Current until the given number of calls has been sent.
    run.isCurrent = jest.fn(() => run.order.length < steps);
    await expect(runEntryDelete(REQUEST, run)).resolves.toEqual({ kind: 'unknown' });
    expect(run.order).toEqual(sent);
    expect(run.cancel).not.toHaveBeenCalled();
    expect(run.oweCancel).toHaveBeenCalledWith('entry-1');
    expect(run.warn).toHaveBeenCalledWith('session_changed');
  });

  it('leaves a recording under another account’s prefix for the server to register', async () => {
    const d = deps({ begin: jest.fn(async () => ({ outcome: 'begun' as const, audioObjectKey: 'anon-1/take.wav' })) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toMatchObject({ kind: 'deleted' });
    expect(d.removeOwnAudio).not.toHaveBeenCalled();
  });

  it('skips the recording when there is no key, or no account to own it', async () => {
    const noKey = deps({ begin: jest.fn(async () => ({ outcome: 'begun' as const, audioObjectKey: null })) });
    await runEntryDelete(REQUEST, noKey);
    expect(noKey.removeOwnAudio).not.toHaveBeenCalled();

    const noUid = deps();
    await runEntryDelete({ ...REQUEST, uid: null }, noUid);
    expect(noUid.removeOwnAudio).not.toHaveBeenCalled();
  });

  it('goes on to delete_entry, which re-reads storage, when Storage removed nothing', async () => {
    const kept = answer('kept', [{ artifact: 'audio', status: 'not_removed', count: 1 }]);
    const d = deps({ removeOwnAudio: jest.fn(async () => false), deleteEntry: jest.fn(async () => kept) });
    // Never "the recording was already removed": Storage answered without removing it.
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'kept', answer: kept, recordingRemoved: false });
    expect(d.warn).toHaveBeenCalledWith('audio_not_confirmed');
    expect(d.cancel).not.toHaveBeenCalled();
  });

  it('cancels and deletes nothing when the recording cannot be removed', async () => {
    const failure = new Error('storage down');
    const d = deps({ removeOwnAudio: jest.fn(async () => Promise.reject(failure)) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'not_started' });
    expect(d.cancel).toHaveBeenCalledWith('entry-1');
    expect(d.deleteEntry).not.toHaveBeenCalled();
    expect(d.warn).toHaveBeenCalledWith('audio_not_removed');
    expect(d.reportError).toHaveBeenCalledWith(failure);
  });

  it('still reports not started when the cancel fails too', async () => {
    const cancelFailure = new Error('cancel failed');
    const d = deps({
      removeOwnAudio: jest.fn(async () => Promise.reject(new Error('storage down'))),
      cancel: jest.fn(async () => Promise.reject(cancelFailure)),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'not_started' });
    expect(d.reportError).toHaveBeenCalledWith(cancelFailure);
    expect(d.oweCancel).toHaveBeenCalledWith('entry-1');
  });

  it('passes on a refusal from delete_entry, with or without a code, and says the recording went', async () => {
    const refused = deps({ deleteEntry: jest.fn(async () => answer('refused')) });
    await expect(runEntryDelete(REQUEST, refused)).resolves.toEqual({
      kind: 'refused',
      refusal: 'entry_in_flight',
      recordingRemoved: true,
      stampCleared: true,
    });

    const noCode = deps({ deleteEntry: jest.fn(async () => ({ ...answer('refused'), refusal: null })) });
    await expect(runEntryDelete(REQUEST, noCode)).resolves.toEqual({
      kind: 'refused',
      refusal: 'unknown_refusal',
      recordingRemoved: true,
      stampCleared: true,
    });
    expect(noCode.verify).not.toHaveBeenCalled();
  });

  it('clears the stamp when delete_entry refuses, so Retry and re-admit are not left blocked', async () => {
    const d = deps({ deleteEntry: jest.fn(async () => answer('refused')) });
    await runEntryDelete(REQUEST, d);
    expect(d.order).toEqual(['begin', 'remove', 'cancel']);
    expect(d.cancel).toHaveBeenCalledWith('entry-1');
  });

  it('still passes on the refusal when clearing the stamp fails, and reports it', async () => {
    const cancelFailure = new Error('cancel failed');
    const d = deps({
      deleteEntry: jest.fn(async () => answer('refused')),
      cancel: jest.fn(async () => Promise.reject(cancelFailure)),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toMatchObject({ kind: 'refused', refusal: 'entry_in_flight' });
    expect(d.reportError).toHaveBeenCalledWith(cancelFailure);
    expect(d.oweCancel).toHaveBeenCalledWith('entry-1');
  });

  it('says the recording was not removed when delete_entry refuses an entry whose recording it left alone', async () => {
    const d = deps({
      begin: jest.fn(async () => ({ outcome: 'begun' as const, audioObjectKey: 'anon-1/take.wav' })),
      deleteEntry: jest.fn(async () => answer('refused')),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toMatchObject({ kind: 'refused', recordingRemoved: false });
  });

  // PR1's cancel_entry_delete can fail a parked take whose recording is missing (audio_missing),
  // even one this flow did not remove (no key, or Storage removed nothing), so a refusal after
  // begin says the stamp was cleared and the store reloads. A refusal before begin sent no cancel.
  it('marks only a refusal that cleared the stamp', async () => {
    const afterBegin = deps({
      begin: jest.fn(async () => ({ outcome: 'begun' as const, audioObjectKey: null })),
      deleteEntry: jest.fn(async () => answer('refused')),
    });
    await expect(runEntryDelete(REQUEST, afterBegin)).resolves.toEqual({
      kind: 'refused',
      refusal: 'entry_in_flight',
      recordingRemoved: false,
      stampCleared: true,
    });

    const atBegin = deps({ begin: jest.fn(async () => ({ outcome: 'refused' as const, refusal: 'entry_in_flight' })) });
    await expect(runEntryDelete(REQUEST, atBegin)).resolves.toEqual({
      kind: 'refused',
      refusal: 'entry_in_flight',
      recordingRemoved: false,
    });
  });

  it('returns kept when the scrub rolled back, says the recording went, and keeps the local take', async () => {
    const kept = answer('kept', [{ artifact: 'insights', status: 'not_removed', count: 2 }]);
    const d = deps({
      queueSnapshot: jest.fn(async () => snapshot({ jobs: [stampedJob] })),
      deleteEntry: jest.fn(async () => kept),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'kept', answer: kept, recordingRemoved: true });
    expect(d.verify).not.toHaveBeenCalled();
    expect(d.discardJob).not.toHaveBeenCalled();
    // A kept entry stays stamped on purpose (decision 032): the user is told to try again.
    expect(d.cancel).not.toHaveBeenCalled();
  });

  it('returns kept without a removed recording when there was none of its own to remove', async () => {
    const kept = answer('kept', [{ artifact: 'insights', status: 'not_removed', count: 2 }]);
    const d = deps({
      begin: jest.fn(async () => ({ outcome: 'begun' as const, audioObjectKey: null })),
      deleteEntry: jest.fn(async () => kept),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'kept', answer: kept, recordingRemoved: false });
  });

  it('checks with verify when delete_entry throws, since it may have committed', async () => {
    const failure = new Error('connection dropped');
    const d = deps({
      queueSnapshot: jest.fn(async () => snapshot({ jobs: [stampedJob] })),
      deleteEntry: jest.fn(async () => Promise.reject(failure)),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 0 });
    expect(d.reportError).toHaveBeenCalledWith(failure);
    expect(d.warn).toHaveBeenCalledWith('delete_unanswered');
    expect(d.discardJob).toHaveBeenCalledWith('7');
    expect(d.cancel).not.toHaveBeenCalled();
  });

  it('is kept when delete_entry throws and verify finds the entry still there', async () => {
    const stays = answer('kept', [{ artifact: 'entry', status: 'not_removed', count: 1 }]);
    const d = deps({
      deleteEntry: jest.fn(async () => Promise.reject(new Error('timeout'))),
      verify: jest.fn(async () => stays),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'kept', answer: stays, recordingRemoved: true });
  });

  it('is unknown when delete_entry throws and verify cannot answer either, and clears the stamp', async () => {
    const d = deps({
      deleteEntry: jest.fn(async () => Promise.reject(new Error('timeout'))),
      verify: jest.fn(async () => Promise.reject(new Error('offline'))),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'unknown' });
    // Safe either way: after a committed delete it answers entry_not_found, before one the delete
    // answers delete_not_begun. Without it Retry and re-analysis stay blocked.
    expect(d.order).toEqual(['begin', 'remove', 'cancel']);
    expect(d.cancel).toHaveBeenCalledWith('entry-1');
    expect(d.verify).toHaveBeenCalled();
  });

  // GOO-1040 review: a missing function (PGRST202, or 42883 from a helper delete_entry calls) cannot
  // have committed, so the stamp is cleared and a recording step 3 removed is still disclosed.
  it('clears the stamp when delete_entry is missing, and says the recording was removed', async () => {
    const missing = new EntryDeleteUnavailableError('delete_entry');
    const d = deps({ deleteEntry: jest.fn(async () => Promise.reject(missing)) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({
      kind: 'refused',
      refusal: 'unknown_refusal',
      recordingRemoved: true,
      stampCleared: true,
    });
    expect(d.order).toEqual(['begin', 'remove', 'cancel']);
    expect(d.deleteEntry).toHaveBeenCalledWith('entry-1');
    expect(d.verify).not.toHaveBeenCalled();
    expect(d.warn).toHaveBeenCalledWith('missing_rpc');
    expect(d.reportError).toHaveBeenCalledWith(missing);
  });

  it('owes the cancel when delete_entry is missing and the cancel fails too', async () => {
    const d = deps({
      begin: jest.fn(async () => ({ outcome: 'begun' as const, audioObjectKey: null })),
      deleteEntry: jest.fn(async () => Promise.reject(new EntryDeleteUnavailableError('delete_entry'))),
      cancel: jest.fn(async () => Promise.reject(new Error('offline'))),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({
      kind: 'refused',
      refusal: 'unknown_refusal',
      recordingRemoved: false,
      stampCleared: true,
    });
    expect(d.oweCancel).toHaveBeenCalledWith('entry-1');
  });

  it('verifies an entry begin says is already deleted, then discards this phone’s take', async () => {
    const d = deps({
      queueSnapshot: jest.fn(async () => snapshot({ jobs: [stampedJob] })),
      begin: jest.fn(async () => ({ outcome: 'refused' as const, refusal: 'entry_already_deleted' })),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 0 });
    expect(d.order).toEqual(['verify', 'discard']);
    expect(d.removeOwnAudio).not.toHaveBeenCalled();
    expect(d.deleteEntry).not.toHaveBeenCalled();
  });

  it('passes on already deleted when verify cannot confirm it', async () => {
    const d = deps({
      queueSnapshot: jest.fn(async () => snapshot({ jobs: [stampedJob] })),
      begin: jest.fn(async () => ({ outcome: 'refused' as const, refusal: 'entry_already_deleted' })),
      verify: jest.fn(async () => Promise.reject(new Error('offline'))),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({
      kind: 'refused',
      refusal: 'entry_already_deleted',
      recordingRemoved: false,
    });
    expect(d.discardJob).not.toHaveBeenCalled();
  });

  it('does not verify an already deleted entry after the session changed', async () => {
    const d = deps({
      begin: jest.fn(async () => ({ outcome: 'refused' as const, refusal: 'entry_already_deleted' })),
      isCurrent: jest.fn(() => false),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toMatchObject({ kind: 'refused', refusal: 'entry_already_deleted' });
    expect(d.verify).not.toHaveBeenCalled();
    expect(d.oweCancel).not.toHaveBeenCalled();
  });

  it('never counts a verify that throws as success, and keeps the local take', async () => {
    const failure = new Error('offline');
    const d = deps({
      queueSnapshot: jest.fn(async () => snapshot({ jobs: [stampedJob] })),
      verify: jest.fn(async () => Promise.reject(failure)),
    });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'unknown' });
    expect(d.warn).toHaveBeenCalledWith('verify_unknown');
    expect(d.discardJob).not.toHaveBeenCalled();
  });

  it('reports the error a verify throws, so a broken contract reaches Sentry with its message', async () => {
    const failure = new Error('verify_entry_deleted returned an unexpected response');
    const d = deps({ verify: jest.fn(async () => Promise.reject(failure)) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'unknown' });
    expect(d.warn).toHaveBeenCalledWith('verify_unknown');
    expect(d.reportError).toHaveBeenCalledWith(failure);
  });

  it('scrubs once more on residue and reports the second look', async () => {
    const verify = jest.fn().mockResolvedValueOnce(RESIDUE).mockResolvedValueOnce(DELETED);
    const d = deps({ verify });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 0 });
    expect(d.order).toEqual(['begin', 'remove', 'delete', 'delete']);
    expect(verify).toHaveBeenCalledTimes(2);
    expect(d.warn).toHaveBeenCalledWith('residue');
  });

  it('reports the residue as it stands when the second scrub fails', async () => {
    const failure = new Error('scrub failed');
    const deleteEntry = jest.fn().mockResolvedValueOnce(DELETED).mockRejectedValueOnce(failure);
    const d = deps({ deleteEntry, verify: jest.fn(async () => RESIDUE) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'deleted', answer: RESIDUE, localKept: 0 });
    expect(d.reportError).toHaveBeenCalledWith(failure);
  });

  it('keeps the first residue answer when the second verify fails', async () => {
    const failure = new Error('offline');
    const verify = jest.fn().mockResolvedValueOnce(RESIDUE).mockRejectedValueOnce(failure);
    const d = deps({ verify });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'deleted', answer: RESIDUE, localKept: 0 });
    expect(d.warn).toHaveBeenCalledWith('verify_unknown');
    expect(d.reportError).toHaveBeenCalledWith(failure);
  });

  it('is unknown when residue still holds the entry row itself', async () => {
    const entryStays = answer('deleted_with_residue', [{ artifact: 'entry', status: 'not_removed', count: 1 }]);
    const d = deps({ verify: jest.fn(async () => entryStays) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'unknown' });
  });

  it('returns kept when verify finds the entry still there', async () => {
    const kept = answer('kept', [{ artifact: 'entry', status: 'not_removed', count: 1 }]);
    const d = deps({ verify: jest.fn(async () => kept) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'kept', answer: kept, recordingRemoved: true });
  });

  it('is unknown when verify cannot find the entry at all, and clears any stamp', async () => {
    const d = deps({ verify: jest.fn(async () => ({ ...answer('refused'), refusal: 'entry_not_found' })) });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'unknown' });
    expect(d.cancel).toHaveBeenCalledWith('entry-1');
  });

  it('sends no cancel for an already deleted entry, even when verify cannot confirm it', async () => {
    const d = deps({
      begin: jest.fn(async () => ({ outcome: 'refused' as const, refusal: 'entry_already_deleted' })),
      verify: jest.fn(async () => Promise.reject(new Error('offline'))),
    });
    await runEntryDelete(REQUEST, d);
    expect(d.cancel).not.toHaveBeenCalled();
    expect(d.oweCancel).not.toHaveBeenCalled();
  });

  // GOO-1040 review: a take refused as entry_deleting may be this entry's own, with no
  // submittedEntryId to say so. It is never discarded here (it may be another stamped entry's), so
  // a confirmed delete counts it as kept on this phone instead of reporting a clean delete.
  // GOO-1040: with the entry's submit keys, a held take the server refused for this entry is
  // settled as Retry would (removed, with the entry-deleted card), and another entry's is left.
  describe('takes held for this entry', () => {
    const heldMine = { jobId: '5', uid: 'u1', createdAt: 55 } as TranscriptionJob;
    const heldOther = { jobId: '6', uid: 'u1', createdAt: 66 } as TranscriptionJob;
    const request = {
      ...REQUEST,
      pendingStatuses: { '5': 'entry_deleting' as const, '6': 'entry_deleting' as const },
      entryKeys: { clientSubmitKey: '5-55', audioObjectKey: null },
    };
    const held = () => jest.fn(async () => snapshot({ jobs: [heldMine, heldOther] }));

    it('settles this entry’s held take after a confirmed delete, and leaves another entry’s alone', async () => {
      const d = deps({ queueSnapshot: held() });
      await expect(runEntryDelete(request, d)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 0 });
      expect(d.settleHeldTake).toHaveBeenCalledTimes(1);
      expect(d.settleHeldTake).toHaveBeenCalledWith('5');
      expect(d.order).toEqual(['begin', 'remove', 'delete', 'verify', 'settle']);
      expect(d.discardJob).not.toHaveBeenCalled();
    });

    it('settles it on the already-deleted path once verify confirms', async () => {
      const d = deps({
        queueSnapshot: held(),
        begin: jest.fn(async () => ({ outcome: 'refused' as const, refusal: 'entry_already_deleted' })),
      });
      await expect(runEntryDelete(request, d)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 0 });
      expect(d.settleHeldTake).toHaveBeenCalledWith('5');
    });

    it('counts it as kept when it could not be settled, or settling threw', async () => {
      const failure = new Error('disk');
      const settleHeldTake = jest.fn().mockResolvedValueOnce(false);
      const d = deps({ queueSnapshot: held(), settleHeldTake });
      await expect(runEntryDelete(request, d)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 1 });
      const throwing = deps({ queueSnapshot: held(), settleHeldTake: jest.fn().mockRejectedValueOnce(failure) });
      await expect(runEntryDelete(request, throwing)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 1 });
      expect(throwing.reportError).toHaveBeenCalledWith(failure);
    });

    it.each([
      ['kept', { deleteEntry: jest.fn(async () => answer('kept')) }],
      ['refused', { deleteEntry: jest.fn(async () => answer('refused')) }],
      ['unverified', { verify: jest.fn(async () => Promise.reject(new Error('offline'))) }],
    ])('settles nothing when the delete is %s', async (_label, overrides) => {
      const d = deps({ queueSnapshot: held(), ...overrides });
      await runEntryDelete(request, d);
      expect(d.settleHeldTake).not.toHaveBeenCalled();
    });

    it('settles nothing when the session changed before it could', async () => {
      let current = true;
      const d = deps({
        queueSnapshot: held(),
        isCurrent: jest.fn(() => current),
        verify: jest.fn(async () => {
          current = false;
          return DELETED;
        }),
      });
      await runEntryDelete(request, d);
      expect(d.settleHeldTake).not.toHaveBeenCalled();
    });
  });

  it('counts a held entry_deleting take as kept on this phone, and never discards it', async () => {
    const held = { jobId: '5', uid: 'u1' } as TranscriptionJob;
    const d = deps({ queueSnapshot: jest.fn(async () => snapshot({ jobs: [stampedJob, held] })) });
    const request = { ...REQUEST, pendingStatuses: { '5': 'entry_deleting' as const } };
    await expect(runEntryDelete(request, d)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 1 });
    expect(d.discardJob).toHaveBeenCalledTimes(1);
    expect(d.discardJob).toHaveBeenCalledWith('7');
    expect(d.warn).toHaveBeenCalledWith('local_kept');
  });

  it('counts a held take after an earlier attempt already committed the delete', async () => {
    const held = { jobId: '5', uid: 'u1' } as TranscriptionJob;
    const d = deps({
      queueSnapshot: jest.fn(async () => snapshot({ jobs: [held] })),
      begin: jest.fn(async () => ({ outcome: 'refused' as const, refusal: 'entry_already_deleted' })),
    });
    const request = { ...REQUEST, pendingStatuses: { '5': 'entry_deleting' as const } };
    await expect(runEntryDelete(request, d)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 1 });
    expect(d.discardJob).not.toHaveBeenCalled();
  });

  it('counts each stamped take it could not fully discard', async () => {
    const jobs = [stampedJob, { ...stampedJob, jobId: '8' }, { ...stampedJob, jobId: '9' }];
    const failure = new Error('fs');
    const discardJob = jest
      .fn()
      .mockResolvedValueOnce('record-kept')
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce('discarded');
    const d = deps({ queueSnapshot: jest.fn(async () => snapshot({ jobs })), discardJob });
    await expect(runEntryDelete(REQUEST, d)).resolves.toEqual({ kind: 'deleted', answer: DELETED, localKept: 2 });
    expect(d.warn).toHaveBeenCalledWith('local_kept');
    expect(d.reportError).toHaveBeenCalledWith(failure);
  });
});
