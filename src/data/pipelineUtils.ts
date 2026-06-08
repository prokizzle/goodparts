import { JobState } from './pipeline';
import { ENTRY_STAGES } from './pipeline';

/** Maps Firestore entry statuses to pipeline job states. */
export const STATUS_TO_STATE: Record<string, JobState> = {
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

/** Canonical overall progress (0-1) per status for baseline fraction before live snapshot. */
export const STATUS_BASELINE_FRACTION: Record<string, number> = {
  received: 0.05,
  cleaning: 0.15,
  analyzing: 0.35,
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
