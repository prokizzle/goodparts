/**
 * Every word the single-entry delete shows (GOO-1040), and the pure rules that pick them.
 *
 * Approved by Nick, 2026-10-09 (owner session); edits per App Compliance, GRK-13.
 *
 * ONE module on purpose (GRK-10 copy gate): App Compliance reviews these strings as a set, and the
 * help centre quotes them word for word (goodparts-web help-articles.test.ts holds each quote to
 * the app's source). Lives in a `.ts` because `collectCoverageFrom` holds `src/**\/*.ts` at 100%
 * and excludes `.tsx`.
 *
 * While DELETE_ENTRY_COPY_REVIEWED is false nothing here reaches a screen: the entry menu offers
 * no delete action at all. Flipping it is the owner's sign-off, in its own commit, together with
 * the web flag ENTRY_DELETE_COPY_REVIEWED (apps/goodparts-web/src/lib/entry-delete-copy.ts).
 *
 * What the words must and must not say (GRK-10 amendments):
 *   - never that parts or people are deleted on their own, and never "everything drawn from it": a
 *     part or person goes only when the user chooses, from the review a confirmed delete may offer
 *     (GOO-1041) or from its own page;
 *   - the provider sentence only when a provider copy's erase is requested and unconfirmed;
 *   - a partial or kept result lists what was not confirmed, and never says "gone" for it;
 *   - a refusal names the action that clears it.
 */
import type { EntryDeleteAnswer, EntryDeleteArtifact } from '../../services/entryDeleteAnswer';
import type { EntryDeleteResult } from '../../services/entryDeleteFlow';

/** Approved by Nick, 2026-10-09 (owner session); edits per App Compliance, GRK-13. False hides the action. */
export const DELETE_ENTRY_COPY_REVIEWED = true;

export const DELETE_ENTRY_COPY = {
  actionLabel: 'Delete entry',
  confirmTitle: 'Delete this entry?',
  confirmLabel: 'Delete',
  confirmMessage:
    'This removes the entry, its recording and transcript, and the insights and prompts that cite or quote it, then checks each is gone. ' +
    'Part and person summaries will refresh. ' +
    'Parts and people it mentioned stay. If some came only from this entry, you may be offered a review afterwards to keep or delete them. ' +
    'To delete a person at any time, open them and choose Delete Person.' +
    '\n\nDatabase backups clear within 7 days.',
  providerDisclosure:
    'Our transcription provider may still hold a copy of this recording until its own retention period ends. We’ll ask it to delete it where we can.',
  deletedTitle: 'Entry deleted',
  deletedMessage:
    'The entry, its recording and transcript, and the insights and prompts that cite or quote it were removed, and each was checked. Part and person summaries will refresh.',
  partialTitle: 'Entry deleted, with exceptions',
  partialLead: 'The entry was deleted. These weren’t confirmed removed yet:',
  localKept: 'The recording saved on this phone',
  keptTitle: 'Entry not deleted',
  keptNothing: 'Nothing was deleted.',
  /** Kept or refused after the app removed the recording, which no rollback brings back. */
  recordingRemoved: 'The entry was kept, but its recording was already removed.',
  keptList: 'These couldn’t be removed:',
  keptTail: 'Try again in a moment.',
  unknownTitle: 'Couldn’t confirm the delete',
  unknownMessage:
    'The delete was sent, but we couldn’t check that the entry is gone. Check your connection, then open your journal again. If the entry is still there, delete it again.',
  /** The remove failed, so the delete was cancelled; it may still have landed, so never "intact". */
  failureMessage:
    'The entry was kept, but we couldn’t confirm whether its recording was removed. Check your connection and try again.',
  errorMessage: 'Couldn’t delete this entry. Check your connection and try again.',
  /** Shown when the database lacks the RPCs; a relaunch after the backend ships offers it again. */
  unavailableMessage: 'Deleting an entry isn’t available yet. Close and reopen the app later, then try again.',
  /**
   * The entry menu's VoiceOver hint gains this after "Opens a menu of things you can copy or share"
   * (contentActions.ts), only while the menu offers Delete entry.
   */
  menuHintActions: 'and other actions',
  /**
   * The pending-take panel, for a take on this phone whose entry was deleted (on this phone or
   * another): the server refuses it with entry_deleted, so the app removes it here too.
   */
  takeEntryDeletedLabel: 'Entry deleted',
  takeEntryDeleted: 'This recording’s entry was deleted, so the recording was removed from this phone too.',
  /** The phone's copy or its record survived the removal: never "removed", and Discard finishes it. */
  takeEntryDeletedKept:
    'This recording’s entry was deleted, but removing the recording from this phone didn’t finish. Discard it to remove it.',
} as const;

/**
 * An entry carrying a delete stamp (entries.deleting_at): a delete answered 'kept', or one still
 * running. Approved by Nick, 2026-10-09 (owner session); per App Compliance, GRK-17. Gated like the
 * rest by DELETE_ENTRY_COPY_REVIEWED, through the helpers below.
 */
export const DELETE_ENTRY_STAMP_COPY = {
  /** Retry or reanalyse refused with entry_deleting: the entry screen and the activity card. */
  retryRefused: 'This entry is being deleted. Delete it again to finish.',
  /** A pending recording card held as entry_deleting, in place of the raw refusal. */
  takeHeld: 'This recording’s entry is being deleted. Delete that entry again to finish, then discard this recording.',
  /** The entry screen's line while its delete runs, also announced to screen readers. */
  deleting: 'Deleting this entry…',
} as const;

/** Retry's line for an entry_deleting refusal, or null while unreviewed (the surface keeps its own). */
export function entryDeletingRetryMessage(reviewed: boolean): string | null {
  return reviewed ? DELETE_ENTRY_STAMP_COPY.retryRefused : null;
}

/** A held take's card line, or null while unreviewed (the card keeps the line it showed before). */
export function entryDeletingTakeMessage(reviewed: boolean): string | null {
  return reviewed ? DELETE_ENTRY_STAMP_COPY.takeHeld : null;
}

/** The entry screen's line while a delete runs, or null while unreviewed. */
export function entryDeletingProgressMessage(reviewed: boolean): string | null {
  return reviewed ? DELETE_ENTRY_STAMP_COPY.deleting : null;
}

/** Refusals, each naming what clears it. An unknown code reads as a short wait (PR1 may add codes). */
export const DELETE_ENTRY_REFUSAL_COPY: Readonly<Record<string, string>> = {
  entry_running: 'This entry is still being processed. Try again when it finishes.',
  entry_in_flight: 'This entry is still being processed. Try again when it finishes.',
  queue_owes_submit:
    'A recording on this phone is still being saved. Wait for it to finish, or reconnect if you’re offline, then delete this entry.',
  queue_owes_action:
    'A recording on this phone couldn’t be saved. Go back to your journal and retry or discard it from the panel at the top of the screen, then delete this entry.',
  queue_owes_consent:
    'A recording on this phone is waiting for you to choose whether to send it. Go back to your journal and choose, or discard it, from the panel at the top of the screen, then delete this entry.',
  queue_unreadable:
    'Couldn’t check the recordings waiting on this phone. Close and reopen the app, then try again.',
  entry_already_deleted: 'This entry has already been deleted. Go back to your journal to refresh it.',
  entry_not_found: 'This entry couldn’t be found. Go back to your journal to refresh it.',
};

export const DELETE_ENTRY_RETRY_SHORTLY = 'Couldn’t delete this entry yet. Try again shortly.';

/**
 * A refusal after the app removed the recording, for the codes that say the entry row is gone or
 * missing. DELETE_ENTRY_COPY.recordingRemoved opens with "The entry was kept", which these codes
 * contradict, so each gets its own whole sentence instead.
 */
export const DELETE_ENTRY_REFUSAL_AFTER_RECORDING_COPY: Readonly<Record<string, string>> = {
  entry_not_found: 'Its recording was removed, but this entry couldn’t be found. Go back to your journal to refresh it.',
  entry_already_deleted:
    'Its recording was removed, and this entry has already been deleted. Go back to your journal to refresh it.',
};

/** What each artifact is called when it is listed as not confirmed. */
const ARTIFACT_LABELS: Readonly<Record<string, string>> = {
  entry: 'The entry',
  audio: 'The recording',
  provider_transcript: 'The transcription provider’s copy',
  provider_upload: 'The transcription provider’s copy',
  part_mentions: 'Links to the parts it mentioned',
  person_mentions: 'Links to the people it mentioned',
  pipeline_job: 'Its processing record',
  relationship_evidence: 'Notes on how parts relate',
  relationship_text: 'Notes on how parts relate',
  suggestion_run_links: 'Part suggestions drawn from it',
  part_suggestions: 'Part suggestions drawn from it',
  insights: 'Insights that cite or quote it',
  prompts: 'Prompts that cite or quote it',
  merge_snapshots: 'Undo records for merged parts',
  llm_calls: 'Processing logs',
  queue_messages: 'Processing queue messages',
  part_summaries: 'Part summaries',
  person_summaries: 'Person summaries',
  memory: 'Summaries of your journal',
  forecast: 'Summaries of your journal',
  synthesis: 'Summaries of your journal',
};
const OTHER_ARTIFACT_LABEL = 'Other records';

/** Statuses that are not a confirmed removal. 'queued' (summaries rebuilding) is expected, not a gap. */
const UNCONFIRMED: ReadonlySet<string> = new Set(['not_removed', 'unknown', 'requested_unconfirmed']);
const PROVIDER_ARTIFACTS: ReadonlySet<string> = new Set(['provider_transcript', 'provider_upload']);

export function refusalMessage(code: string): string {
  return DELETE_ENTRY_REFUSAL_COPY[code] ?? DELETE_ENTRY_RETRY_SHORTLY;
}

/** "The entry was kept" leads only where the row is known to remain; see the copy above. */
function refusalAfterRecordingRemoved(code: string): string {
  return DELETE_ENTRY_REFUSAL_AFTER_RECORDING_COPY[code] ?? `${DELETE_ENTRY_COPY.recordingRemoved} ${refusalMessage(code)}`;
}

function unconfirmedArtifacts(answer: EntryDeleteAnswer): EntryDeleteArtifact[] {
  return answer.artifacts.filter((a) => UNCONFIRMED.has(a.status));
}

function labelsFor(artifacts: readonly EntryDeleteArtifact[]): string[] {
  return [...new Set(artifacts.map((a) => ARTIFACT_LABELS[a.artifact] ?? OTHER_ARTIFACT_LABEL))];
}

/**
 * Only a provider copy whose erase was asked for and not yet confirmed. A recording under another
 * account's prefix that is unconfirmed is listed, but it is our storage, not the provider's.
 */
export function showsProviderDisclosure(answer: EntryDeleteAnswer): boolean {
  return answer.artifacts.some((a) => a.status === 'requested_unconfirmed' && PROVIDER_ARTIFACTS.has(a.artifact));
}

export type EntryDeletionSummary =
  | { presentation: 'inline'; message: string; hideAction: boolean }
  | {
      presentation: 'alert';
      kind: 'deleted' | 'partial' | 'kept' | 'unknown';
      title: string;
      message: string;
      unconfirmed: string[];
      showProviderDisclosure: boolean;
      /** Leave the screen: the entry is gone, or may be. */
      leave: boolean;
    };

function bulleted(lead: string, labels: readonly string[]): string {
  return `${lead}\n${labels.join('\n')}`;
}

function deletedSummary(answer: EntryDeleteAnswer, localKept: number): EntryDeletionSummary {
  const unconfirmed = labelsFor(unconfirmedArtifacts(answer));
  if (localKept > 0) unconfirmed.push(DELETE_ENTRY_COPY.localKept);
  const showProviderDisclosure = showsProviderDisclosure(answer);
  if (unconfirmed.length === 0) {
    return {
      presentation: 'alert',
      kind: 'deleted',
      title: DELETE_ENTRY_COPY.deletedTitle,
      message: DELETE_ENTRY_COPY.deletedMessage,
      unconfirmed,
      showProviderDisclosure,
      leave: true,
    };
  }
  const body = bulleted(DELETE_ENTRY_COPY.partialLead, unconfirmed);
  return {
    presentation: 'alert',
    kind: 'partial',
    title: DELETE_ENTRY_COPY.partialTitle,
    message: showProviderDisclosure ? `${body}\n\n${DELETE_ENTRY_COPY.providerDisclosure}` : body,
    unconfirmed,
    showProviderDisclosure,
    leave: true,
  };
}

/** Never "Nothing was deleted" once the recording went: Storage does not roll back with the scrub. */
function keptOpening(recordingRemoved: boolean): string {
  return recordingRemoved ? DELETE_ENTRY_COPY.recordingRemoved : DELETE_ENTRY_COPY.keptNothing;
}

function keptSummary(answer: EntryDeleteAnswer, recordingRemoved: boolean): EntryDeletionSummary {
  const unconfirmed = labelsFor(unconfirmedArtifacts(answer));
  const opening = keptOpening(recordingRemoved);
  const message =
    unconfirmed.length === 0
      ? `${opening} ${DELETE_ENTRY_COPY.keptTail}`
      : `${bulleted(`${opening} ${DELETE_ENTRY_COPY.keptList}`, unconfirmed)}\n\n${DELETE_ENTRY_COPY.keptTail}`;
  return {
    presentation: 'alert',
    kind: 'kept',
    title: DELETE_ENTRY_COPY.keptTitle,
    message,
    unconfirmed,
    showProviderDisclosure: false,
    leave: false,
  };
}

/** The words for a finished delete flow. Pure: the screen only shows what this returns. */
export function summarizeEntryDeletion(result: EntryDeleteResult): EntryDeletionSummary {
  switch (result.kind) {
    case 'refused': {
      return {
        presentation: 'inline',
        message: result.recordingRemoved
          ? refusalAfterRecordingRemoved(result.refusal)
          : refusalMessage(result.refusal),
        hideAction: false,
      };
    }
    case 'unavailable':
      return { presentation: 'inline', message: DELETE_ENTRY_COPY.unavailableMessage, hideAction: true };
    case 'not_started':
      return { presentation: 'inline', message: DELETE_ENTRY_COPY.failureMessage, hideAction: false };
    case 'kept':
      return keptSummary(result.answer, result.recordingRemoved);
    case 'deleted':
      return deletedSummary(result.answer, result.localKept);
    case 'unknown':
      return {
        presentation: 'alert',
        kind: 'unknown',
        title: DELETE_ENTRY_COPY.unknownTitle,
        message: DELETE_ENTRY_COPY.unknownMessage,
        unconfirmed: [],
        showProviderDisclosure: false,
        leave: true,
      };
  }
}

/**
 * The panel line for a take whose entry was deleted, or null while the copy is unreviewed (the
 * caller then keeps the line it showed before GOO-1040). `cleared` is whether both the recording
 * and its record left this phone.
 */
export function entryDeletedTakeMessage(cleared: boolean, reviewed: boolean): string | null {
  if (!reviewed) return null;
  return cleared ? DELETE_ENTRY_COPY.takeEntryDeleted : DELETE_ENTRY_COPY.takeEntryDeletedKept;
}

/**
 * Whether a failed take is one whose entry was deleted: 'clean' when nothing is left on the phone
 * (the panel only acknowledges it), 'stuck' when something is (the panel offers Discard alone, as
 * Retry would send a take the server will always refuse).
 */
export function entryDeletedTakePurge(take: { status: string; error?: string | null }): 'clean' | 'stuck' | null {
  if (take.status !== 'failed') return null;
  if (take.error === DELETE_ENTRY_COPY.takeEntryDeleted) return 'clean';
  if (take.error === DELETE_ENTRY_COPY.takeEntryDeletedKept) return 'stuck';
  return null;
}

export interface DeleteEntryVisibility {
  reviewed: boolean;
  useSupabase: boolean;
  /** The database predates the delete RPCs (detected on a first attempt this run). */
  rpcMissing: boolean;
  isProcessing: boolean;
}

/** The action shows only with reviewed copy, on Supabase, with the RPCs deployed, for a settled entry. */
export function deleteEntryActionVisible(v: DeleteEntryVisibility): boolean {
  return v.reviewed && v.useSupabase && !v.rpcMissing && !v.isProcessing;
}
