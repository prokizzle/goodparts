import type { PipelineJob } from '../../data/pipeline';
import type { PendingTranscription } from '../../store/pendingTranscriptions';

/**
 * One row of the journal feed.
 *
 * An entry that is still moving through the pipeline does NOT get its own
 * separate row: the job is attached to the entry row that shares its id, so the
 * entry occupies ONE stable position from the moment it is created until it is
 * enriched. `usePipelineJobs` builds every job with `id: entry.id`, which is what
 * makes that join possible, and what previously caused an in-flight entry to be
 * rendered twice (once in the "Coming in" header section, once in the feed).
 */
export type JournalFeedItem<E> =
  | { kind: 'pending'; key: string; value: PendingTranscription }
  | { kind: 'entry'; key: string; value: E; job?: PipelineJob };

/** Pending statuses that are still worth a card. A success is REMOVED, never "done". */
const VISIBLE_PENDING: ReadonlySet<PendingTranscription['status']> = new Set([
  'transcribing',
  'failed',
  'offline',
]);

/**
 * Compose the single journal feed.
 *
 * Ordering: pending takes (newest first) sit above entries, and entries keep the
 * order they arrive in. The store already returns them newest-first, and
 * re-sorting here would silently fight whatever the caller filtered or paginated.
 *
 * No cross-dedup is attempted between a pending take and the entry it eventually
 * becomes: their id spaces are disjoint (a `jobId` is never an entry id), so there
 * is nothing here to match on. "One card per recording across the transition" is
 * guaranteed instead by the temporal handoff in the store: the pending take is
 * resolved and removed only after the corresponding entry has already been
 * inserted, so the two never coexist in a way that would render twice.
 *
 * `entries` is passed in ALREADY FILTERED by the caller. An in-flight entry has
 * no parts yet, so a non-`all` journal filter excludes it from `entries` and it
 * will not appear as a row here, even while its job is still active. Pending
 * takes are never filtered. Either way, in-flight work stays reachable through
 * the peek strip and drawer regardless of the active filter.
 *
 * Pure: no I/O, no clock, inputs are never mutated.
 */
export function buildJournalFeed<E extends { id: string }>(
  pending: readonly PendingTranscription[],
  entries: readonly E[],
  inFlightJobs: readonly PipelineJob[],
): JournalFeedItem<E>[] {
  const jobsByEntryId = new Map<string, PipelineJob>();
  for (const job of inFlightJobs) {
    if (!jobsByEntryId.has(job.id)) jobsByEntryId.set(job.id, job);
  }

  const seen = new Set<string>();
  const pendingItems: JournalFeedItem<E>[] = pending
    .filter((c) => {
      if (!VISIBLE_PENDING.has(c.status)) return false;
      if (seen.has(c.jobId)) return false;
      seen.add(c.jobId);
      return true;
    })
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((value) => ({ kind: 'pending' as const, key: `pending:${value.jobId}`, value }));

  const entryItems: JournalFeedItem<E>[] = entries.map((value) => {
    const job = jobsByEntryId.get(value.id);
    return job
      ? { kind: 'entry' as const, key: `entry:${value.id}`, value, job }
      : { kind: 'entry' as const, key: `entry:${value.id}`, value };
  });

  return [...pendingItems, ...entryItems];
}
