import {
  DELETE_ENTRY_COPY,
  DELETE_ENTRY_COPY_REVIEWED,
  DELETE_ENTRY_RETRY_SHORTLY,
  DELETE_ENTRY_STAMP_COPY,
  deleteEntryActionVisible,
  entryDeletingProgressMessage,
  entryDeletingRetryMessage,
  entryDeletingTakeMessage,
  entryDeletedTakeMessage,
  entryDeletedTakePurge,
  refusalMessage,
  showsProviderDisclosure,
  summarizeEntryDeletion,
} from '../deleteEntryCopy';
import type { EntryDeleteAnswer } from '../../../services/entryDeleteAnswer';

function answer(outcome: EntryDeleteAnswer['outcome'], artifacts: EntryDeleteAnswer['artifacts']): EntryDeleteAnswer {
  return { entryId: 'entry-1', outcome, refusal: null, artifacts };
}

const ALL_REMOVED = answer('deleted', [
  { artifact: 'entry', status: 'removed', count: 1 },
  { artifact: 'audio', status: 'removed', count: 1 },
  { artifact: 'provider_transcript', status: 'erased_at_processing', count: 0 },
  { artifact: 'insights', status: 'none', count: 0 },
  { artifact: 'synthesis', status: 'queued', count: 1 },
]);

const EVERY_STRING = (): string[] => [
  ...Object.values(DELETE_ENTRY_COPY),
  ...Object.values(DELETE_ENTRY_STAMP_COPY),
  ...[
    'entry_running',
    'queue_owes_submit',
    'queue_owes_action',
    'queue_owes_consent',
    'queue_unreadable',
    'entry_already_deleted',
    'entry_not_found',
    'x',
  ].map(refusalMessage),
];

describe('the copy gate', () => {
  // Approved by Nick, 2026-10-09 (owner session); edits per App Compliance, GRK-13.
  it('ships reviewed, after the owner signed off on the App Compliance review (GRK-10, GRK-13)', () => {
    expect(DELETE_ENTRY_COPY_REVIEWED).toBe(true);
  });

  it('shows the action only with reviewed copy, on Supabase, with the RPCs, for a settled entry', () => {
    const shown = { reviewed: true, useSupabase: true, rpcMissing: false, isProcessing: false };
    expect(deleteEntryActionVisible(shown)).toBe(true);
    expect(deleteEntryActionVisible({ ...shown, reviewed: false })).toBe(false);
    expect(deleteEntryActionVisible({ ...shown, useSupabase: false })).toBe(false);
    expect(deleteEntryActionVisible({ ...shown, rpcMissing: true })).toBe(false);
    expect(deleteEntryActionVisible({ ...shown, isProcessing: true })).toBe(false);
  });
});

describe('the words themselves (GRK-10)', () => {
  it('asks with the reviewed title and states what goes, what stays and the backup window', () => {
    expect(DELETE_ENTRY_COPY.confirmTitle).toBe('Delete this entry?');
    expect(DELETE_ENTRY_COPY.confirmMessage).toContain('insights and prompts that cite or quote it');
    expect(DELETE_ENTRY_COPY.confirmMessage).toContain('Part and person summaries will refresh.');
    // GOO-1041: the review a confirmed delete may offer, and Delete Person.
    expect(DELETE_ENTRY_COPY.confirmMessage).toContain(
      'Parts and people it mentioned stay. If some came only from this entry, you may be offered a review afterwards to keep or delete them. ' +
        'To delete a person at any time, open them and choose Delete Person.',
    );
    expect(DELETE_ENTRY_COPY.confirmMessage).not.toMatch(/until you change them/);
    expect(DELETE_ENTRY_COPY.confirmMessage).toMatch(/Database backups clear within 7 days\.$/);
  });

  // GOO-1041: a review may be offered after a confirmed delete, but nothing goes on its own.
  it('never says parts or people go on their own, and never promises everything drawn from it', () => {
    for (const text of EVERY_STRING()) {
      expect(text).not.toMatch(/automatic/i);
      expect(text).not.toMatch(/everything/i);
    }
  });

  it('carries the provider sentence word for word', () => {
    expect(DELETE_ENTRY_COPY.providerDisclosure).toBe(
      'Our transcription provider may still hold a copy of this recording until its own retention period ends. We’ll ask it to delete it where we can.',
    );
  });
});

describe('refusalMessage', () => {
  it('names the action that clears each refusal', () => {
    expect(refusalMessage('entry_running')).toMatch(/Try again when it finishes/);
    expect(refusalMessage('entry_in_flight')).toBe(refusalMessage('entry_running'));
    // GOO-1040 review: a take still saving has no Retry or Discard; only a failed one does, and the
    // controls live on the journal's top panel, not on the entry.
    expect(refusalMessage('queue_owes_submit')).toMatch(/Wait for it to finish, or reconnect if you’re offline/);
    expect(refusalMessage('queue_owes_submit')).not.toMatch(/retry|discard/i);
    expect(refusalMessage('queue_owes_action')).toMatch(/retry or discard it from the panel at the top of the screen/);
    expect(refusalMessage('queue_owes_consent')).toMatch(/choose whether to send it/);
    expect(refusalMessage('queue_owes_consent')).toMatch(/from the panel at the top of the screen/);
    expect(refusalMessage('queue_unreadable')).toMatch(/Close and reopen the app/);
    expect(refusalMessage('entry_already_deleted')).toMatch(/already been deleted/);
    expect(refusalMessage('entry_not_found')).toMatch(/couldn’t be found/);
  });

  it('never says a recording whose remove failed is intact, since the remove may have landed', () => {
    expect(DELETE_ENTRY_COPY.failureMessage).toMatch(/couldn’t confirm whether its recording was removed/);
    expect(DELETE_ENTRY_COPY.failureMessage).not.toMatch(/Couldn’t remove the recording/);
  });

  it('names the actions below copy and share in the menu hint (reviewed with the rest)', () => {
    expect(DELETE_ENTRY_COPY.menuHintActions).toBe('and other actions');
  });

  it('points a missing RPC at a relaunch, which is what brings the action back', () => {
    expect(DELETE_ENTRY_COPY.unavailableMessage).toBe(
      'Deleting an entry isn’t available yet. Close and reopen the app later, then try again.',
    );
    expect(DELETE_ENTRY_COPY.unavailableMessage).not.toMatch(/update/i);
  });

  it('reads a code this build does not know as a short wait', () => {
    expect(refusalMessage('trial_uncharged')).toBe(DELETE_ENTRY_RETRY_SHORTLY);
    expect(refusalMessage('delete_not_begun')).toBe(DELETE_ENTRY_RETRY_SHORTLY);
  });
});

describe('showsProviderDisclosure', () => {
  it('only for a provider copy whose erase is requested and unconfirmed', () => {
    expect(showsProviderDisclosure(answer('deleted', [{ artifact: 'provider_transcript', status: 'requested_unconfirmed', count: 1 }]))).toBe(true);
    expect(showsProviderDisclosure(answer('deleted', [{ artifact: 'provider_upload', status: 'requested_unconfirmed', count: 1 }]))).toBe(true);
    expect(showsProviderDisclosure(answer('deleted', [{ artifact: 'provider_upload', status: 'removed', count: 1 }]))).toBe(false);
    expect(showsProviderDisclosure(answer('deleted', [{ artifact: 'audio', status: 'requested_unconfirmed', count: 1 }]))).toBe(false);
  });
});

describe('summarizeEntryDeletion', () => {
  it('confirms a full delete, without the provider sentence', () => {
    const summary = summarizeEntryDeletion({ kind: 'deleted', answer: ALL_REMOVED, localKept: 0 });
    expect(summary).toEqual({
      presentation: 'alert',
      kind: 'deleted',
      title: 'Entry deleted',
      message: DELETE_ENTRY_COPY.deletedMessage,
      unconfirmed: [],
      showProviderDisclosure: false,
      leave: true,
    });
  });

  it('lists what was not confirmed, adds the provider sentence only for a provider copy, and never says gone', () => {
    const partial = answer('deleted', [
      { artifact: 'entry', status: 'removed', count: 1 },
      { artifact: 'provider_transcript', status: 'requested_unconfirmed', count: 1 },
      { artifact: 'provider_upload', status: 'requested_unconfirmed', count: 1 },
      { artifact: 'memory', status: 'unknown', count: 0 },
      { artifact: 'brand_new', status: 'not_removed', count: 1 },
    ]);
    const summary = summarizeEntryDeletion({ kind: 'deleted', answer: partial, localKept: 0 });
    expect(summary).toMatchObject({ kind: 'partial', title: 'Entry deleted, with exceptions', showProviderDisclosure: true, leave: true });
    expect(summary.presentation === 'alert' && summary.unconfirmed).toEqual([
      'The transcription provider’s copy',
      'Summaries of your journal',
      'Other records',
    ]);
    expect(summary.presentation === 'alert' && summary.message).toBe(
      `${DELETE_ENTRY_COPY.partialLead}\nThe transcription provider’s copy\nSummaries of your journal\nOther records\n\n${DELETE_ENTRY_COPY.providerDisclosure}`,
    );
    expect(summary.presentation === 'alert' && summary.message).not.toMatch(/gone/);
  });

  it('lists a recording under another account’s prefix without the provider sentence', () => {
    const crossPrefix = answer('deleted', [{ artifact: 'audio', status: 'requested_unconfirmed', count: 1 }]);
    const summary = summarizeEntryDeletion({ kind: 'deleted', answer: crossPrefix, localKept: 0 });
    expect(summary).toMatchObject({ kind: 'partial', unconfirmed: ['The recording'], showProviderDisclosure: false });
    expect(summary.presentation === 'alert' && summary.message).not.toContain(DELETE_ENTRY_COPY.providerDisclosure);
  });

  it('lists the phone’s own recording when it was not discarded', () => {
    const summary = summarizeEntryDeletion({ kind: 'deleted', answer: ALL_REMOVED, localKept: 1 });
    expect(summary).toMatchObject({ kind: 'partial', unconfirmed: ['The recording saved on this phone'] });
  });

  it('says nothing was deleted when kept, listing what blocked it', () => {
    const kept = answer('kept', [{ artifact: 'insights', status: 'not_removed', count: 2 }]);
    expect(summarizeEntryDeletion({ kind: 'kept', answer: kept, recordingRemoved: false })).toEqual({
      presentation: 'alert',
      kind: 'kept',
      title: 'Entry not deleted',
      message: 'Nothing was deleted. These couldn’t be removed:\nInsights that cite or quote it\n\nTry again in a moment.',
      unconfirmed: ['Insights that cite or quote it'],
      showProviderDisclosure: false,
      leave: false,
    });
    expect(summarizeEntryDeletion({ kind: 'kept', answer: answer('kept', []), recordingRemoved: false })).toMatchObject({
      message: 'Nothing was deleted. Try again in a moment.',
    });
  });

  it('never says nothing was deleted when kept after the recording was removed', () => {
    const kept = answer('kept', [{ artifact: 'insights', status: 'not_removed', count: 2 }]);
    const listed = summarizeEntryDeletion({ kind: 'kept', answer: kept, recordingRemoved: true });
    expect(listed).toMatchObject({ kind: 'kept', title: 'Entry not deleted', leave: false });
    expect(listed.presentation === 'alert' && listed.message).toBe(
      'The entry was kept, but its recording was already removed. These couldn’t be removed:\nInsights that cite or quote it\n\nTry again in a moment.',
    );
    const plain = summarizeEntryDeletion({ kind: 'kept', answer: answer('kept', []), recordingRemoved: true });
    expect(plain.presentation === 'alert' && plain.message).toBe(
      'The entry was kept, but its recording was already removed. Try again in a moment.',
    );
    for (const summary of [listed, plain]) {
      expect(summary.presentation === 'alert' && summary.message).not.toMatch(/Nothing was deleted|gone/);
    }
  });

  it('says the recording was removed when a refusal came after it was', () => {
    expect(summarizeEntryDeletion({ kind: 'refused', refusal: 'entry_in_flight', recordingRemoved: true })).toEqual({
      presentation: 'inline',
      message: `The entry was kept, but its recording was already removed. ${refusalMessage('entry_in_flight')}`,
      hideAction: false,
    });
  });

  it.each([
    ['entry_not_found', 'Its recording was removed, but this entry couldn’t be found. Go back to your journal to refresh it.'],
    ['entry_already_deleted', 'Its recording was removed, and this entry has already been deleted. Go back to your journal to refresh it.'],
  ])('never says the entry was kept when %s came after the recording was removed', (refusal, message) => {
    const summary = summarizeEntryDeletion({ kind: 'refused', refusal, recordingRemoved: true });
    expect(summary).toEqual({ presentation: 'inline', message, hideAction: false });
    expect(summary.message).not.toContain('was kept');
  });

  it('never reads an unconfirmed delete as success', () => {
    expect(summarizeEntryDeletion({ kind: 'unknown' })).toMatchObject({
      presentation: 'alert',
      kind: 'unknown',
      title: 'Couldn’t confirm the delete',
      leave: true,
    });
  });

  it('shows refusals, a cancelled start and a missing RPC inline', () => {
    expect(summarizeEntryDeletion({ kind: 'refused', refusal: 'queue_owes_submit', recordingRemoved: false })).toEqual({
      presentation: 'inline',
      message: refusalMessage('queue_owes_submit'),
      hideAction: false,
    });
    expect(summarizeEntryDeletion({ kind: 'not_started' })).toEqual({
      presentation: 'inline',
      message: DELETE_ENTRY_COPY.failureMessage,
      hideAction: false,
    });
    expect(summarizeEntryDeletion({ kind: 'unavailable' })).toEqual({
      presentation: 'inline',
      message: DELETE_ENTRY_COPY.unavailableMessage,
      hideAction: true,
    });
  });
});

describe('a take whose entry was deleted (GOO-1040)', () => {
  it('has no line of its own while the copy is unreviewed', () => {
    expect(entryDeletedTakeMessage(true, false)).toBeNull();
    expect(entryDeletedTakeMessage(false, false)).toBeNull();
  });

  it('says it was removed only when the recording and its record both left the phone', () => {
    expect(entryDeletedTakeMessage(true, true)).toBe(DELETE_ENTRY_COPY.takeEntryDeleted);
    expect(entryDeletedTakeMessage(false, true)).toBe(DELETE_ENTRY_COPY.takeEntryDeletedKept);
    expect(DELETE_ENTRY_COPY.takeEntryDeletedKept).not.toContain('was removed');
  });

  it('tells the panel what is left to do', () => {
    expect(entryDeletedTakePurge({ status: 'failed', error: DELETE_ENTRY_COPY.takeEntryDeleted })).toBe('clean');
    expect(entryDeletedTakePurge({ status: 'failed', error: DELETE_ENTRY_COPY.takeEntryDeletedKept })).toBe('stuck');
    expect(entryDeletedTakePurge({ status: 'failed', error: 'entry_deleted' })).toBeNull();
    expect(entryDeletedTakePurge({ status: 'transcribing', error: DELETE_ENTRY_COPY.takeEntryDeleted })).toBeNull();
  });
});

// GRK-17: approved by Nick, 2026-10-09 (owner session); per App Compliance. Word for word.
describe('an entry carrying a delete stamp (GRK-17)', () => {
  it('has the approved words, with a single ellipsis character', () => {
    expect(DELETE_ENTRY_STAMP_COPY).toEqual({
      retryRefused: 'This entry is being deleted. Delete it again to finish.',
      takeHeld:
        'This recording\u2019s entry is being deleted. Delete that entry again to finish, then discard this recording.',
      deleting: 'Deleting this entry\u2026',
    });
    expect(DELETE_ENTRY_STAMP_COPY.deleting).not.toContain('...');
  });

  it('shows none of them while the copy is unreviewed, so each surface keeps its line', () => {
    expect(entryDeletingRetryMessage(false)).toBeNull();
    expect(entryDeletingTakeMessage(false)).toBeNull();
    expect(entryDeletingProgressMessage(false)).toBeNull();
  });

  it('shows each once reviewed', () => {
    expect(entryDeletingRetryMessage(true)).toBe(DELETE_ENTRY_STAMP_COPY.retryRefused);
    expect(entryDeletingTakeMessage(true)).toBe(DELETE_ENTRY_STAMP_COPY.takeHeld);
    expect(entryDeletingProgressMessage(true)).toBe(DELETE_ENTRY_STAMP_COPY.deleting);
  });

  it('never says gone or promises anything unconfirmed', () => {
    for (const text of Object.values(DELETE_ENTRY_STAMP_COPY)) {
      expect(text).not.toMatch(/gone|reviewed|everything/i);
    }
  });
});
