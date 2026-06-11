import { PipelineJob, PipelineStage, bannerCopy, BannerCopy, jobProgress, stagesFor } from '../../data/pipeline';

export interface BannerSummary {
  running: PipelineJob[];
  waiting: PipelineJob[];
  failed: PipelineJob[];
  runningStages: PipelineStage[];
  isIdle: boolean;
  headline: string;
  sub: string;
}

/** Resolve the current display stage for a running job, clamped to bounds.
 * `stagesFor()` is contractually guaranteed to return at least one stage
 * for every PipelineJob, so the clamped index is always in-bounds. */
export function resolveRunningStage(job: PipelineJob): PipelineStage {
  const stages = stagesFor(job);
  const clamped = Math.min(Math.max(job.stageIndex, 0), stages.length - 1);
  return stages[clamped] as PipelineStage;
}

/**
 * Derive all banner display state from a jobs array.
 * Returned object is a plain value — safe to memo-compare field by field.
 */
export function summarizeBannerJobs(jobs: PipelineJob[]): BannerSummary {
  const running = jobs.filter((j) => j.state === 'running');
  const waiting = jobs.filter((j) => j.state === 'queued' || j.state === 'paused');
  const failed = jobs.filter((j) => j.state === 'failed');
  const runningStages = running.map(resolveRunningStage);
  const isIdle = running.length === 0 && waiting.length === 0 && failed.length === 0;

  const { headline, sub }: BannerCopy = bannerCopy({
    runningCount: running.length,
    waitingCount: waiting.length,
    failedCount: failed.length,
    runningStages,
  });

  return { running, waiting, failed, runningStages, isIdle, headline, sub };
}

/** Width percentage (0–100, integer) for a single running job's progress fill. */
export function progressPercent(job: PipelineJob): number {
  return Math.round(jobProgress(job) * 100);
}

/** Tone color to use for a progress fill segment, falling back to accent.
 * Uses `||` (not `??`) because an empty-string tone isn't a valid color
 * — treat empty as "no tone, use the fallback". */
export function segmentTone(stage: PipelineStage | undefined, fallback: string): string {
  return stage?.tone || fallback;
}
