import type { PipelineJob } from '../../data/pipeline';

/**
 * One row of the journal feed.
 *
 * An entry that is still moving through the pipeline does NOT get its own
 * separate row: the job is attached to the entry row that shares its id, so the
 * entry occupies ONE stable position from the moment it is created until it is
 * enriched. `usePipelineJobs` builds every job with `id: entry.id`, which is what
 * makes that join possible, and what previously caused an in-flight entry to be
 * rendered twice (once in the "Coming in" header section, once in the feed).
 *
 * A take whose transcription has not finished is NOT a feed row at all. It lives
 * in the app top bar's peek region instead (`navigation/peekSurfaceState.ts`),
 * because a card in this list is visible only on this tab, and only once scrolled
 * to — the user records, moves on, and loses the take until an entry appears
 * minutes later. See `context/decisions/014-transcribing-peek.md`.
 */
export type JournalFeedItem<E> = { kind: 'entry'; key: string; value: E; job?: PipelineJob };

/**
 * Compose the single journal feed.
 *
 * Entries keep the order they arrive in. The store already returns them
 * newest-first, and re-sorting here would silently fight whatever the caller
 * filtered or paginated.
 *
 * `entries` is passed in ALREADY FILTERED by the caller. An in-flight entry has
 * no parts yet, so a non-`all` journal filter excludes it from `entries` and it
 * will not appear as a row here, even while its job is still active. In-flight
 * work stays reachable through the peek strip and drawer regardless of the
 * active filter.
 *
 * Pure: no I/O, no clock, inputs are never mutated.
 */
export function buildJournalFeed<E extends { id: string }>(
  entries: readonly E[],
  inFlightJobs: readonly PipelineJob[],
): JournalFeedItem<E>[] {
  const jobsByEntryId = new Map<string, PipelineJob>();
  for (const job of inFlightJobs) {
    if (!jobsByEntryId.has(job.id)) jobsByEntryId.set(job.id, job);
  }

  return entries.map((value) => {
    const job = jobsByEntryId.get(value.id);
    return job
      ? { kind: 'entry' as const, key: `entry:${value.id}`, value, job }
      : { kind: 'entry' as const, key: `entry:${value.id}`, value };
  });
}
