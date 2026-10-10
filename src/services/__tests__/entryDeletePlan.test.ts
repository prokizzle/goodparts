import { planEntryDelete, type EntryDeletePlanInput } from '../entryDeletePlan';
import type { TranscriptionJob } from '../transcriptionQueue';

function job(jobId: string, overrides: Partial<TranscriptionJob> = {}): TranscriptionJob {
  return {
    jobId,
    uid: 'u1',
    wavUri: `file:///cache/recording-${jobId}.wav`,
    durationSec: 30,
    promptId: null,
    createdAt: 1,
    ...overrides,
  } as TranscriptionJob;
}

function input(overrides: Partial<EntryDeletePlanInput> = {}): EntryDeletePlanInput {
  return {
    entryId: 'entry-1',
    liveStatus: 'enriched',
    uid: 'u1',
    jobs: [],
    mergedOwners: [],
    persistedJobsUnreadable: false,
    wavListingUnreadable: false,
    mergedOwnersUnreadable: false,
    ...overrides,
  };
}

describe('planEntryDelete', () => {
  it('proceeds with no takes on the phone', () => {
    expect(planEntryDelete(input())).toEqual({ proceed: true, stampedJobIds: [], heldJobIds: [], entryHeldJobIds: [] });
  });

  it('proceeds for a failed entry too', () => {
    expect(planEntryDelete(input({ liveStatus: 'failed' }))).toEqual({ proceed: true, stampedJobIds: [], heldJobIds: [], entryHeldJobIds: [] });
  });

  it('refuses an entry still being processed', () => {
    expect(planEntryDelete(input({ liveStatus: 'analyzing' }))).toEqual({ proceed: false, refusal: 'entry_running' });
  });

  // Decision 032 step 1: a take parked by a collection withdrawal is not in flight, so begin
  // stamps it. The server's entry_in_flight still refuses one that is really running.
  it.each(['received', 'transcribing'])('proceeds for a %s take parked by a collection withdrawal', (liveStatus) => {
    expect(planEntryDelete(input({ liveStatus, collectionWithdrawn: true }))).toEqual({
      proceed: true,
      stampedJobIds: [],
      heldJobIds: [],
      entryHeldJobIds: [],
    });
  });

  it.each(['received', 'transcribing'])('refuses a %s take while no withdrawal parks it', (liveStatus) => {
    expect(planEntryDelete(input({ liveStatus }))).toEqual({ proceed: false, refusal: 'entry_running' });
    expect(planEntryDelete(input({ liveStatus, collectionWithdrawn: false }))).toEqual({
      proceed: false,
      refusal: 'entry_running',
    });
  });

  it('refuses a later stage under a withdrawal: only an unsent take is parked', () => {
    expect(planEntryDelete(input({ liveStatus: 'analyzing', collectionWithdrawn: true }))).toEqual({
      proceed: false,
      refusal: 'entry_running',
    });
  });

  // GOO-1040: a delete answered 'kept' leaves its stamp; once a reinstatement ends the withdrawal,
  // the frozen take still reads as running, and only the stamp says it is a retry.
  it.each(['received', 'transcribing', 'analyzing'])(
    'proceeds for a stamped %s entry once no withdrawal stands: a retry of its delete',
    (liveStatus) => {
      expect(planEntryDelete(input({ liveStatus, deleteStamped: true, collectionWithdrawn: false }))).toEqual({
        proceed: true,
        stampedJobIds: [],
        heldJobIds: [],
      entryHeldJobIds: [],
      });
    },
  );

  it('refuses a stamped later stage while a withdrawal stands, as the parked rule does', () => {
    expect(planEntryDelete(input({ liveStatus: 'analyzing', deleteStamped: true, collectionWithdrawn: true }))).toEqual({
      proceed: false,
      refusal: 'entry_running',
    });
  });

  it('still refuses a stamped entry while a take on this phone is owed', () => {
    expect(planEntryDelete(input({ liveStatus: 'received', deleteStamped: true, jobs: [job('j1')] }))).toEqual({
      proceed: false,
      refusal: 'queue_owes_submit',
    });
  });

  it('still refuses a parked take while a take on this phone is owed', () => {
    expect(
      planEntryDelete(input({ liveStatus: 'received', collectionWithdrawn: true, jobs: [job('j1')] })),
    ).toEqual({ proceed: false, refusal: 'queue_owes_submit' });
  });

  it.each([
    ['the queue', { persistedJobsUnreadable: true }],
    ['the recording listing', { wavListingUnreadable: true }],
    ['the merged-owner list', { mergedOwnersUnreadable: true }],
  ])('refuses when %s could not be read', (_label, flags) => {
    expect(planEntryDelete(input(flags))).toEqual({ proceed: false, refusal: 'queue_unreadable' });
  });

  it('refuses while a take this account owns is still owed a submit', () => {
    expect(planEntryDelete(input({ jobs: [job('1')] }))).toEqual({ proceed: false, refusal: 'queue_owes_submit' });
  });

  // GOO-1040 review: the refusal names what clears it, which depends on the owed take's state.
  it.each([
    ['still transcribing', 'transcribing', 'queue_owes_submit'],
    ['held offline', 'offline', 'queue_owes_submit'],
    ['failed', 'failed', 'queue_owes_action'],
    ['stranded', 'stranded', 'queue_owes_action'],
    ['waiting for consent', 'consent', 'queue_owes_consent'],
  ] as const)('names the refusal for a take that is %s', (_label, status, refusal) => {
    expect(planEntryDelete(input({ jobs: [job('1')], pendingStatuses: { '1': status } }))).toEqual({
      proceed: false,
      refusal,
    });
  });

  it('reads an owed take with no card as still saving', () => {
    expect(planEntryDelete(input({ jobs: [job('1')], pendingStatuses: { '2': 'failed' } }))).toEqual({
      proceed: false,
      refusal: 'queue_owes_submit',
    });
  });

  it('leads with the take the user has to act on, then the one waiting for consent', () => {
    const jobs = [job('1'), job('2'), job('3')];
    expect(
      planEntryDelete(input({ jobs, pendingStatuses: { '1': 'transcribing', '2': 'consent', '3': 'failed' } })),
    ).toEqual({ proceed: false, refusal: 'queue_owes_action' });
    expect(planEntryDelete(input({ jobs, pendingStatuses: { '1': 'transcribing', '2': 'consent' } }))).toEqual({
      proceed: false,
      refusal: 'queue_owes_consent',
    });
  });

  it('ignores the state of a take it does not count as owed', () => {
    const jobs = [job('1'), job('2', { uid: 'u2' })];
    expect(planEntryDelete(input({ jobs, pendingStatuses: { '1': 'offline', '2': 'failed' } }))).toEqual({
      proceed: false,
      refusal: 'queue_owes_submit',
    });
  });

  // GOO-1040 review: a take whose entry was deleted, stuck on the phone, can never land as an entry
  // (the server refuses it every time, and its card offers Discard alone), so it owes nothing.
  it('ignores a take whose entry was deleted, and still counts the others', () => {
    const jobs = [job('1'), job('2')];
    expect(planEntryDelete(input({ jobs: [job('1')], pendingStatuses: { '1': 'entry_deleted' } }))).toEqual({
      proceed: true,
      stampedJobIds: [],
      heldJobIds: [],
      entryHeldJobIds: [],
    });
    expect(planEntryDelete(input({ jobs, pendingStatuses: { '1': 'entry_deleted', '2': 'offline' } }))).toEqual({
      proceed: false,
      refusal: 'queue_owes_submit',
    });
  });

  // GOO-1040 review: a take the server refused as entry_deleting belongs to an entry that already
  // exists and carries a delete stamp. It cannot land as a new entry, and counting it would refuse
  // every delete on this phone, the one that clears the stamp included.
  it('ignores a take refused because its entry is being deleted, and still counts the others', () => {
    expect(planEntryDelete(input({ jobs: [job('1')], pendingStatuses: { '1': 'entry_deleting' } }))).toEqual({
      proceed: true,
      stampedJobIds: [],
      heldJobIds: ['1'],
      entryHeldJobIds: [],
    });
    expect(
      planEntryDelete(input({ jobs: [job('1'), job('2')], pendingStatuses: { '1': 'entry_deleting', '2': 'failed' } })),
    ).toEqual({ proceed: false, refusal: 'queue_owes_action' });
  });

  // GOO-1040 review: the refusal does not say which entry a held take belongs to. With no
  // submittedEntryId it may be this entry's own take, whose WAV a confirmed delete must not call
  // removed, so the plan names it. One stamped with another entry, or another account's, is not.
  it('names this account’s takes held as entry_deleting with no known entry', () => {
    const jobs = [
      job('1'),
      job('2', { submittedEntryId: 'entry-2' }),
      job('3', { uid: 'u2' }),
      job('4', { submittedEntryId: 'entry-1' }),
    ];
    const pendingStatuses = { '1': 'entry_deleting', '2': 'entry_deleting', '3': 'entry_deleting', '4': 'entry_deleting' } as const;
    expect(planEntryDelete(input({ jobs, pendingStatuses }))).toEqual({
      proceed: true,
      stampedJobIds: ['4'],
      heldJobIds: ['1'],
      entryHeldJobIds: [],
    });
  });

  // GOO-1040: the server refused a held take on its own key, the entry's client_submit_key (a
  // transcript submit) or audio_object_key (an audio submit). With the entry's keys known, that
  // equality says which held takes are this entry's; the rest are another entry's.
  describe('with the entry’s submit keys', () => {
    const pendingStatuses = { '1': 'entry_deleting', '2': 'entry_deleting' } as const;
    const jobs = [job('1', { createdAt: 11 }), job('2', { createdAt: 22 })];

    it('names a held take whose key is the entry’s client key as this entry’s, and leaves the other alone', () => {
      expect(
        planEntryDelete(input({ jobs, pendingStatuses, entryKeys: { clientSubmitKey: '1-11', audioObjectKey: null } })),
      ).toEqual({ proceed: true, stampedJobIds: [], heldJobIds: [], entryHeldJobIds: ['1'] });
    });

    it('names a held take whose upload is the entry’s recording as this entry’s', () => {
      expect(
        planEntryDelete(input({ jobs, pendingStatuses, entryKeys: { clientSubmitKey: null, audioObjectKey: 'u1/2-22.wav' } })),
      ).toEqual({ proceed: true, stampedJobIds: [], heldJobIds: [], entryHeldJobIds: ['2'] });
    });

    it('names none when neither key matches, so no held take is counted or touched', () => {
      expect(
        planEntryDelete(input({ jobs, pendingStatuses, entryKeys: { clientSubmitKey: '9-99', audioObjectKey: 'u1/9-99.wav' } })),
      ).toEqual({ proceed: true, stampedJobIds: [], heldJobIds: [], entryHeldJobIds: [] });
    });

    it('never names a take that is not held, even with a matching key', () => {
      expect(
        planEntryDelete(
          input({ jobs: [job('1', { createdAt: 11, submittedEntryId: 'entry-1' })], entryKeys: { clientSubmitKey: '1-11', audioObjectKey: null } }),
        ),
      ).toEqual({ proceed: true, stampedJobIds: ['1'], heldJobIds: [], entryHeldJobIds: [] });
    });
  });

  it('counts an ownerless take and one a proven merge made this account’s', () => {
    expect(planEntryDelete(input({ jobs: [job('1', { uid: null })] })).proceed).toBe(false);
    expect(planEntryDelete(input({ jobs: [job('1', { uid: '' })] })).proceed).toBe(false);
    expect(
      planEntryDelete(input({ jobs: [job('1', { uid: 'anon-1' })], mergedOwners: [{ from: 'anon-1', to: 'u1' }] })).proceed,
    ).toBe(false);
  });

  it('counts every take when no account is signed in', () => {
    expect(planEntryDelete(input({ uid: null, jobs: [job('1', { uid: 'u9' })] })).proceed).toBe(false);
  });

  it('ignores another account’s unsubmitted take', () => {
    expect(planEntryDelete(input({ jobs: [job('1', { uid: 'u2' })] }))).toEqual({ proceed: true, stampedJobIds: [], heldJobIds: [], entryHeldJobIds: [] });
  });

  it('names the takes stamped with this entry, and only those', () => {
    const jobs = [
      job('1', { submittedEntryId: 'entry-1' }),
      job('2', { submittedEntryId: 'entry-2' }),
      job('3', { submittedEntryId: 'entry-1', uid: 'u2' }),
    ];
    expect(planEntryDelete(input({ jobs }))).toEqual({ proceed: true, stampedJobIds: ['1', '3'], heldJobIds: [], entryHeldJobIds: [] });
  });

  it('treats an empty stamp as not submitted', () => {
    expect(planEntryDelete(input({ jobs: [job('1', { submittedEntryId: '' })] })).proceed).toBe(false);
  });
});
