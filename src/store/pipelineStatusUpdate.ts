import { STATUS_BASELINE_FRACTION } from '../data/pipelineUtils';
import type { PipelineStatusRecord } from './journalStoreTypes';

/**
 * Stage fractions for live pipeline snapshots. Fractions come from STATUS_BASELINE_FRACTION:
 * usePipelineJobs uses the SAME number whether it came from a live snapshot (this map) or the
 * pre-snapshot baseline, and it must satisfy that table's stage-band invariant either way.
 *
 * Labels are NOT here at all. Callers resolve copy through `stageLabelForStatus`.
 */
export const PIPELINE_STAGE_FRACTIONS: Record<string, { fraction: number | null }> = {
  ...Object.fromEntries(Object.entries(STATUS_BASELINE_FRACTION).map(([status, fraction]) =>
    [status, { fraction }])),
  failed: { fraction: null },
};

export interface PipelineSnapshotState {
  pipelineStatuses: Record<string, PipelineStatusRecord>;
  pipelineErrors: Record<string, string>;
}

export interface PipelineSnapshotUpdate {
  pipelineStatuses?: Record<string, PipelineStatusRecord>;
  pipelineErrors?: Record<string, string>;
}

export function isTerminalPipelineStatus(status: string): boolean {
  return status === 'enriched' || status === 'failed';
}

/**
 * Pure update for a pipeline status event. Returns null when there is nothing to change: an
 * unknown status with no error to clear, or an event that repeats the stored record.
 */
export function computePipelineSnapshotUpdate(
  state: PipelineSnapshotState,
  entryId: string,
  status: string,
  updatedAtMs: number | undefined,
  rawError: unknown,
  nowMs: number = Date.now(),
): PipelineSnapshotUpdate | null {
  const stage = PIPELINE_STAGE_FRACTIONS[status];
  const isTerminal = isTerminalPipelineStatus(status);
  const finishedAt = isTerminal ? (updatedAtMs ?? nowMs) : undefined;
  const errorMessage =
    status === 'failed' && typeof rawError === 'string' ? rawError : undefined;
  // Nothing to do for an unrecognized status with no error to clear — skip the
  // set() so we don't notify subscribers with an unchanged state.
  if (!stage && !(entryId in state.pipelineErrors)) return null;

  const next: PipelineSnapshotUpdate = {};
  if (entryId in state.pipelineErrors) {
    const nextErrors = { ...state.pipelineErrors };
    delete nextErrors[entryId];
    next.pipelineErrors = nextErrors;
  }
  if (stage) {
    const prev = state.pipelineStatuses[entryId];
    // Failed-first falls back to 'received' so the UI reports failure at the
    // entry-ingest stage rather than rendering stage 0 mute.
    const lastStageKey = isTerminal
      ? (prev?.lastStageKey ?? prev?.status ?? 'received')
      : status;
    // A repeated finish with no time of its own (a poll tick) keeps the first finish time.
    const keptFinishedAt = isTerminal && updatedAtMs === undefined && prev?.status === status
      ? prev.finishedAt
      : finishedAt;
    const record: PipelineStatusRecord = { status, ...stage, finishedAt: keptFinishedAt, errorMessage, lastStageKey };
    // goodparts-bs5 (PERF-06): a duplicate realtime row or a poll tick that repeats the stored
    // record leaves the map as it is, so its subscribers do not re-render for nothing.
    if (!prev || !sameStatusRecord(prev, record)) {
      next.pipelineStatuses = { ...state.pipelineStatuses, [entryId]: record };
    }
  }
  return next.pipelineStatuses || next.pipelineErrors ? next : null;
}

/**
 * Every field of a record, so the no-op check compares all of them. Typed as a Record over the
 * interface's keys: a field added to PipelineStatusRecord does not compile until it is listed here.
 */
const STATUS_RECORD_FIELDS = Object.keys({
  status: true,
  fraction: true,
  errorMessage: true,
  finishedAt: true,
  lastStageKey: true,
} satisfies Record<keyof PipelineStatusRecord, true>) as (keyof PipelineStatusRecord)[];

function sameStatusRecord(a: PipelineStatusRecord, b: PipelineStatusRecord): boolean {
  const extra = (r: PipelineStatusRecord) => Object.keys(r).some((k) => !STATUS_RECORD_FIELDS.includes(k as keyof PipelineStatusRecord));
  return !extra(a) && !extra(b) && STATUS_RECORD_FIELDS.every((field) => a[field] === b[field]);
}
