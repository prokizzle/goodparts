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
  transcribing: { fraction: STATUS_BASELINE_FRACTION.transcribing },
  received: { fraction: STATUS_BASELINE_FRACTION.received },
  cleaning: { fraction: STATUS_BASELINE_FRACTION.cleaning },
  analyzing: { fraction: STATUS_BASELINE_FRACTION.analyzing },
  detecting_persons: { fraction: STATUS_BASELINE_FRACTION.detecting_persons },
  mapping: { fraction: STATUS_BASELINE_FRACTION.mapping },
  forecasting: { fraction: STATUS_BASELINE_FRACTION.forecasting },
  synthesizing: { fraction: STATUS_BASELINE_FRACTION.synthesizing },
  enriched: { fraction: STATUS_BASELINE_FRACTION.enriched },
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
 * Pure update for a pipeline status event. Returns null when there is nothing to change.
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
    next.pipelineStatuses = {
      ...state.pipelineStatuses,
      [entryId]: { status, ...stage, finishedAt, errorMessage, lastStageKey },
    };
  }
  return next;
}
