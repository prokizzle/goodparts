import { JobState } from './pipeline';
import { ENTRY_STAGES, KNOWN_ENTRY_STATUSES, entryStatusCopy, entryStatusStageIndex } from './pipeline';

/**
 * Maps backend entry statuses (Supabase or Firestore) to pipeline job states.
 *
 * Keyed on KNOWN_ENTRY_STATUSES rather than on the drawn journey: a status this build no
 * longer draws is still running, not failed. See KNOWN_ENTRY_STATUSES for why the two lists
 * differ.
 */
export const STATUS_TO_STATE: Record<string, JobState> = {
  ...Object.fromEntries(KNOWN_ENTRY_STATUSES.map((status) => [status, 'running' as const])),
  enriched: 'done',
  failed: 'failed',
};

/**
 * Overall baseline sits a fifth of the way into each stage's own band.
 *
 * A known-but-undrawn status has no band of its own, so it borrows the last drawn stage's:
 * those statuses are all late-pipeline, and the alternative — no entry at all — would leave
 * the bar at zero for an entry that is nearly done.
 */
const lastBand = (ENTRY_STAGES.length - 1 + 0.2) / ENTRY_STAGES.length;
export const STATUS_BASELINE_FRACTION: Record<string, number> = {
  ...Object.fromEntries(KNOWN_ENTRY_STATUSES.map((status) => [status, lastBand])),
  ...Object.fromEntries(ENTRY_STAGES.map((stage, index) =>
    [stage.key, (index + 0.2) / ENTRY_STAGES.length])),
  enriched: 1,
};

/** Statuses that warrant an active Firestore listener (running pipeline). */
export function isRunningStatus(status: string): boolean {
  return STATUS_TO_STATE[status] === 'running';
}

/**
 * The user-facing name for an in-flight stage, resolved from the one place that
 * copy lives: `ENTRY_STAGES[].gentle`.
 *
 * This is the canonical status -> label resolver, for callers that hold a backend
 * status string rather than a stage. Surfaces that already have the stage itself
 * (`workingLabel`, `WorkingIndicator`, `usePipelineJobs`, the activity UI) read
 * `stage.gentle` directly — same table, one hop earlier.
 *
 * What must not come back is a SECOND table. `journalStore.watchPipeline` used to
 * carry a `displayName` on the same lines as its fractions, and the two disagreed
 * on all seven shared stages — the feed said "Tidying the words" while the entry
 * screen said "Cleaning" (GOO-428). Fractions were already deduplicated onto
 * `STATUS_BASELINE_FRACTION`; labels now follow the same rule.
 *
 * Returns undefined for the terminal statuses (`enriched`, `failed`) and for
 * anything unrecognized: those are not stages, and each screen renders its own
 * terminal copy.
 *
 * Resolved from the copy table rather than from the drawn journey, so a status an older
 * worker is still publishing gets its real name instead of a blank label on an entry the
 * app has already agreed is running.
 */
export function stageLabelForStatus(status: string): string | undefined {
  return entryStatusCopy(status)?.gentle;
}

/**
 * Maps backend stage.name values (see functions/src/entry-pipeline-stages.ts)
 * to the frontend ENTRY_STAGES.key the user-facing UI groups by.
 */
export const BACKEND_STAGE_NAME_TO_KEY: Record<string, string> = {
  cleanup: 'cleaning',
  analyze: 'analyzing',
  detect_persons: 'detecting_persons',
  summarize_persons: 'detecting_persons',
  map_relationships: 'mapping',
  forecast: 'forecasting',
  synthesize_memory: 'synthesizing',
  embed_entry: 'synthesizing',
  find_connections: 'synthesizing',
};

/**
 * Parse the Cloud Functions analysisError prefix (`${stage.name}: ${message}`)
 * and return the matching ENTRY_STAGES index. Returns -1 when the error doesn't
 * match a known backend stage name.
 */
export function failedStageIndexFromError(analysisError: string | undefined): number {
  if (!analysisError) return -1;
  const match = /^([a-z_]+):/.exec(analysisError);
  if (!match) return -1;
  const key = BACKEND_STAGE_NAME_TO_KEY[match[1]];
  if (!key) return -1;
  // Same compatibility as entryStatusStageIndex, and for the same reason: `forecast` and
  // `synthesize_memory` map to keys the Supabase journey does not draw, and a raw -1 is
  // floored to 0 by usePipelineJobs -- so an entry that failed at the END of the pipeline
  // was drawn as having failed at 'Transcribing' (review catch on #484). This path is the
  // one taken when there is no live snapshot to fall back on, i.e. after an app restart,
  // which is exactly when the user is looking for what went wrong.
  return entryStatusStageIndex(key);
}
