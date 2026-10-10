/**
 * The refusal for an entry that carries a delete stamp (GOO-1040).
 *
 * While begin_entry_delete's stamp (entries.deleting_at) stands, submit_entry, submit_audio_entry
 * and reanalyze_entry raise `entry_deleting`. The app keeps a stamp on purpose after a 'kept'
 * result, and while a cancel is owed, so Retry and a re-admit can meet it. Unlike entry_deleted,
 * the entry row exists and references the take's upload (the manifest's provesNoEntryRow is false),
 * so the audio stays; and the take cannot land as a new entry, since its entry already exists.
 *
 * A refusal working as designed, not a fault: neither surface reports it to Sentry. Each says
 * what finishes it in GRK-17's words (DELETE_ENTRY_STAMP_COPY in deleteEntryCopy.ts): Retry's line
 * (retryOutcome), and a held take's card line (peekSurfaceState), which keeps the refusal as its
 * error so the delete plan can name it.
 *
 * Pure, and light on purpose: the journal store imports it, and the store never loads the queue.
 */
import { withoutPostgrestDetail } from '../utils/errors';

export const ENTRY_DELETING_REFUSAL = 'entry_deleting';

function isEntryDeletingMessage(message: string): boolean {
  return withoutPostgrestDetail(message) === ENTRY_DELETING_REFUSAL;
}

/** Whether a thrown value is the entry_deleting refusal, bare or as fromPostgrestError renders it. */
export function isEntryDeletingRefusal(e: unknown): boolean {
  return e instanceof Error && isEntryDeletingMessage(e.message);
}

/**
 * Whether a pending-take card failed on that refusal. The drain gives such a card the refusal's own
 * message (handleDrainError), so the card's line is what names it.
 */
export function isEntryDeletingCard(take: { status: string; error?: string | null }): boolean {
  return take.status === 'failed' && typeof take.error === 'string' && isEntryDeletingMessage(take.error);
}
