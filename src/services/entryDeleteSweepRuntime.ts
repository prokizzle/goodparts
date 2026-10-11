/**
 * The launch sweep (entryDeleteSweep) wired to the store, Supabase and Sentry (GOO-1040).
 *
 * The store starts it after a journal load lands for a session. The re-run goes through the
 * store's own deleteEntry, so it is the flow a tap runs (the held-take settle and the store's drop
 * and reload included), as a retry of a stamped entry. Telemetry is Sentry breadcrumbs with an
 * outcome and an entry id; a failure is captured with no content.
 */
import * as Sentry from '@sentry/react-native';
import { cancelEntryDelete, loadStampedEntries } from '../supabase/journal';
import type { JournalState } from '../store/journalStoreTypes';
import { anyEntryDeleteInFlight, isEntryDeleteInFlight } from './entryDeleteInFlight';
import { flushOwedEntryDeleteCancels, oweEntryDeleteCancel } from './entryDeleteOwedCancels';
import { runEntryDeleteSweep } from './entryDeleteSweep';

export interface EntryDeleteSweepHooks {
  uid: string;
  epoch: number;
  /** Whether the session the load landed in is still current. */
  isCurrent: () => boolean;
  deleteEntry: JournalState['deleteEntry'];
  /**
   * Reloads the journal after a cancel changed it, given the entries whose cancel went through, so
   * one held outside the feed is re-read as well (GOO-1053).
   */
  reload: (cancelledEntryIds: readonly string[]) => void;
}

function reportError(error: unknown): void {
  Sentry.captureException(error, { tags: { flow: 'entryDeleteSweep' } });
}

export function startEntryDeleteSweep(hooks: EntryDeleteSweepHooks): Promise<'ran' | 'skipped'> {
  const { uid } = hooks;
  const sendOwedCancels = async (): Promise<void> => {
    const cancelled = await flushOwedEntryDeleteCancels(
      uid,
      (entryId, stamp) => cancelEntryDelete(entryId, uid, stamp),
      reportError,
    );
    if (cancelled.length > 0 && hooks.isCurrent()) hooks.reload(cancelled);
  };
  return runEntryDeleteSweep(
    { uid, epoch: hooks.epoch },
    {
      loadStamped: () => loadStampedEntries(uid),
      isCurrent: hooks.isCurrent,
      isInFlight: (entryId) => isEntryDeleteInFlight(uid, entryId),
      anyInFlight: () => anyEntryDeleteInFlight(uid),
      now: () => Date.now(),
      redelete: (entry) =>
        hooks.deleteEntry(entry.id, {
          liveStatus: entry.status,
          expectedUid: uid,
          collectionWithdrawn: false,
          deleteStamped: true,
          entryKeys: entry.entryKeys,
        }),
      oweCancel: (entryId, stamp) => oweEntryDeleteCancel(uid, entryId, stamp),
      sendOwedCancels,
      drainOwedCancels: sendOwedCancels,
      breadcrumb: (outcome, entryId) =>
        Sentry.addBreadcrumb({ category: 'entryDelete', level: 'info', message: 'entryDeleteSweep', data: { outcome, entryId } }),
      reportError,
    },
  );
}
