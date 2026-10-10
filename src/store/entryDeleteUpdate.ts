/**
 * The store after one entry was confirmed deleted on the server (GOO-1040).
 *
 * Applied only after verify_entry_deleted said 'deleted', and only while the session that asked is
 * still current; the full reload that follows is the authority. It exists so the feed does not show
 * the entry, or an insight the server deleted with it, for the length of that reload.
 *
 * The server deletes every insight linked to the entry or citing it with an `[entry:<id>]` token,
 * so both are dropped here too, as is an entry held apart from the feed (detachedEntries).
 */
import type { EntryDeleteResult } from '../services/entryDeleteFlow';
import type { JournalState } from './journalStoreTypes';

type EntryScopedState = Pick<
  JournalState,
  'entries' | 'entryIds' | 'insights' | 'pipelineStatuses' | 'pipelineErrors' | 'detachedEntries'
>;

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}

export function withoutDeletedEntry(state: EntryScopedState, entryId: string): EntryScopedState {
  const token = `[entry:${entryId}]`;
  return {
    entries: state.entries.filter((e) => e.id !== entryId),
    entryIds: state.entryIds.filter((id) => id !== entryId),
    insights: state.insights.filter(
      (insight) =>
        !insight.evidence.some((e) => e.id === entryId) &&
        !insight.body.includes(token) &&
        !(insight.detailBody ?? '').includes(token),
    ),
    pipelineStatuses: without(state.pipelineStatuses, entryId),
    pipelineErrors: without(state.pipelineErrors, entryId),
    // An entry opened outside the feed (GOO-1047) is held apart; it goes too, or reopening it would
    // show the deleted entry without reading it again.
    detachedEntries: without(state.detachedEntries, entryId),
  };
}

/** begin's refusals that mean the entry row is not there for this account. */
const ROW_GONE_REFUSALS: ReadonlySet<string> = new Set(['entry_already_deleted', 'entry_not_found']);

export interface EntryDeleteStoreEffect {
  /** Drop the entry now: only a delete verify confirmed. */
  drop: boolean;
  /**
   * Reload the journal: the entry is gone or may be, a kept entry carries a stamp to read (and may
   * have lost its recording), or a cancel may have failed its parked take.
   */
  reload: boolean;
}

/** What the store does with a finished delete flow, decided here so coverage holds it. */
export function entryDeleteStoreEffect(result: EntryDeleteResult): EntryDeleteStoreEffect {
  switch (result.kind) {
    case 'deleted':
      return { drop: true, reload: true };
    case 'unknown':
      return { drop: false, reload: true };
    case 'kept':
      // The stamp stays on purpose, and the reload reads it (deletingAt), so the entry screen can
      // offer the delete again once nothing parks the take (entryDeleteParked).
      return { drop: false, reload: true };
    case 'refused':
      // cancel_entry_delete may have failed a parked take whose recording is gone (audio_missing),
      // including one this phone did not remove: a take with no key, or one Storage had no object for.
      // A row begin calls already deleted or not found is gone from the server (or never this
      // account's) even when verify could not say so, and nothing else reloads the journal on focus.
      return {
        drop: false,
        reload: result.recordingRemoved || result.stampCleared === true || ROW_GONE_REFUSALS.has(result.refusal),
      };
    case 'not_started':
      // The remove threw, but may have landed before its answer was lost: same reason to reload.
      return { drop: false, reload: true };
    default:
      return { drop: false, reload: false };
  }
}
