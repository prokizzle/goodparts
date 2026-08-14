import type { PipelineJob } from '../data/pipeline';
import { Colors } from '../design-tokens/colors';

/** Returns the display label for a pipeline job's current working state. */
export function workingLabel(job: Pick<PipelineJob, 'state' | 'failedStage' | 'stageKey'> & {
  stage?: { gentle: string };
}): string {
  if (job.state === 'failed') return job.failedStage ? `Couldn't finish - ${job.failedStage}` : 'Needs you';
  if (job.state === 'paused') return 'Paused - waiting for Wi-Fi';
  if (job.state === 'queued') return 'Waiting in line';
  return `${job.stage?.gentle ?? job.stageKey}...`;
}

/** Returns the tone color for a job state.
 *  GOO-438: left on `accent` deliberately — no renderer consumes this today
 *  (tests only), and as a job-state TONE it is a fill duty. If a call site
 *  ever spends it as text/icon ink, it must switch to the palette's
 *  accentText (and take ThemeColors instead of the frozen light Colors). */
export function jobToneColor(job: Pick<PipelineJob, 'state'>): string {
  return job.state === 'failed' ? Colors.error : Colors.accent;
}
