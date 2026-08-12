import { JobState } from './pipeline';
import { ENTRY_STAGES } from './pipeline';

/** Maps backend entry statuses (Supabase or Firestore) to pipeline job states. */
export const STATUS_TO_STATE: Record<string, JobState> = {
  transcribing: 'running',
  received: 'running',
  cleaning: 'running',
  analyzing: 'running',
  detecting_persons: 'running',
  mapping: 'running',
  forecasting: 'running',
  synthesizing: 'running',
  enriched: 'done',
  failed: 'failed',
};

/**
 * Canonical overall progress (0-1) per status for baseline fraction before live snapshot.
 * `journalStore.watchPipeline` reads the same table for its live snapshots, so the two can
 * never drift.
 *
 * INVARIANT — applies ONLY to statuses that are themselves `ENTRY_STAGES` keys. The
 * terminal statuses below (`enriched`, and `failed` if ever added) are not stages —
 * `pipelineStatusToStageIndex` returns -1 for them — so they sit outside the banding
 * rule and `enriched` is pinned to 1 rather than to a band.
 *
 * For each stage status, its fraction must fall inside that stage's own band of the
 * `ENTRY_STAGES` sequence: `i / N <= fraction < (i + 1) / N`, where `i` is the status's
 * index in ENTRY_STAGES and `N` is ENTRY_STAGES.length. `usePipelineJobs` converts this
 * OVERALL fraction back into within-stage progress with `fraction * N - stageIndex`, so a
 * value below its own band clamps to 0 and the baseline is silently discarded (the bar
 * pins to the stage floor and the sub-step never advances). Adding or removing an
 * ENTRY_STAGES entry changes N and therefore every band — respace these values with it.
 * Enforced by `STATUS_BASELINE_FRACTION` tests in __tests__/pipelineUtils.test.ts.
 */
export const STATUS_BASELINE_FRACTION: Record<string, number> = {
  transcribing: 0.02,
  received: 0.15,
  cleaning: 0.3,
  analyzing: 0.45,
  detecting_persons: 0.55,
  mapping: 0.7,
  forecasting: 0.85,
  synthesizing: 0.95,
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
 */
export function stageLabelForStatus(status: string): string | undefined {
  return ENTRY_STAGES.find((s) => s.key === status)?.gentle;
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
  return ENTRY_STAGES.findIndex((s) => s.key === key);
}
