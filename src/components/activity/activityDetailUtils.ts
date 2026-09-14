import type { ThemeColors } from '../../design-tokens/colors';
import type { GoodPartsIconName } from '../iconGlyphs';
import { JobType, PipelineJob, PipelineStage, StageStatus, agoText } from '../../data/pipeline';
import { stageTone as themedStageTone } from '../../data/jobTones';

/** GOO-447: hero-badge icon per job type — GoodPartsIcon names, not raw
 *  glyphs (the old dingbats resolved through platform font fallback). */
export const TYPE_ICONS: Record<JobType, GoodPartsIconName> = {
  entry: 'pencil',
  digest: 'book',
  insights: 'sparkles',
  refinement: 'merge',
  longitudinal: 'compass',
  reanalysis: 'refresh',
};

/**
 * Clamp a sub-step index to a valid range within the stage's sub-steps array.
 * Returns 0 when the array is empty, ensuring safe array access.
 */
export function clampSubIndex(subIndex: number, subLength: number): number {
  return Math.min(Math.max(subIndex, 0), Math.max(subLength - 1, 0));
}

/**
 * Derive the accent color for the status card based on job state and stage tone.
 * Failed → error, done → success, running → the stage tone mapped onto the theme,
 * else muted. Every branch reads the active palette, so dark mode gets dark ink.
 */
export function statusTone(
  colors: ThemeColors,
  state: PipelineJob['state'],
  stageTone: string
): string {
  if (state === 'failed') return colors.error;
  if (state === 'done') return colors.success;
  if (state === 'running') return themedStageTone(colors, stageTone);
  return colors.textMuted;
}

/**
 * Derive the headline text for the status card.
 * Maps each job state to a user-facing label; running jobs show the stage's
 * gentle name.
 */
export function headlineStatus(
  state: PipelineJob['state'],
  stageGentle: string
): string {
  if (state === 'failed') return "Couldn't finish";
  if (state === 'done') return 'Tended';
  if (state === 'paused') return 'Paused';
  if (state === 'queued') return 'Waiting';
  return stageGentle;
}

/**
 * Derive the sub-text for the status card.
 * For failed: names the stage that stopped. For done: shows relative finish time.
 * For queued: shows "In line". For running: shows the current sub-step label.
 */
export function headlineSubtext(args: {
  state: PipelineJob['state'];
  failedStage: string | undefined;
  stageGentle: string;
  finishedAt: number | undefined;
  stageSub: readonly string[];
  subIndex: number;
}): string {
  const { state, failedStage, stageGentle, finishedAt, stageSub, subIndex } = args;

  if (state === 'failed') {
    return `Stopped at "${failedStage ?? stageGentle}"`;
  }

  if (state === 'done') {
    return finishedAt ? `Finished ${agoText(finishedAt)}` : 'Complete';
  }

  if (state === 'queued') return 'In line';

  const clamped = clampSubIndex(subIndex, stageSub.length);
  return stageSub[clamped] ?? '';
}

/**
 * Resolve the glyph status for a spine row. When a job is NOT running, an
 * "active" stage visually regresses to "upcoming" so the glyph doesn't animate.
 */
export function glyphStatusFor(status: StageStatus, isRunning: boolean): StageStatus {
  return status === 'active' && !isRunning ? 'upcoming' : status;
}

/**
 * Derive the current stage from the job's stageIndex, clamped to the stages array bounds.
 * Throws if stages is empty — stagesFor() always returns at least one entry.
 */
export function currentStage(
  job: Pick<PipelineJob, 'stageIndex'>,
  stages: readonly PipelineStage[]
): PipelineStage {
  if (stages.length === 0) throw new Error('currentStage: stages array must not be empty');
  const clamped = Math.min(Math.max(job.stageIndex, 0), stages.length - 1);
  return stages[clamped];
}
