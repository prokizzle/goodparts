import { jobProgress, stagesFor, type PipelineJob, type PipelineStage } from '../../data/pipeline';

/** How many job rows the expanded drawer shows before deferring to /activity. */
export const ACTIVITY_DRAWER_MAX_ROWS = 4;

/** What the one-line peek strip renders. */
export interface PeekSummary {
  /** The gentle, user-facing name of the leading job's current stage. */
  label: string;
  /** 0-1 fill for the leading job. */
  progress: number;
  /** How many jobs are in flight in total. */
  count: number;
}

/**
 * Whether the full-width peek strip should be on screen.
 *
 * Recording OUTRANKS processing for the full-width surface: while a take is live
 * the bottom recording sheet owns that role, and processing collapses to the
 * ProcessingRing on the activity button. The drawer is still one tap away. This
 * keeps at most ONE full-width persistent surface on screen at a time.
 */
export function shouldShowPeek(inFlightCount: number, isRecording: boolean): boolean {
  if (isRecording) return false;
  return inFlightCount > 0;
}

/**
 * The stage a job is currently on, with its index clamped into range.
 *
 * Shared by the peek strip (which needs the stage's gentle label) and the drawer
 * rows (JobStatusCard requires the resolved stage). Extracted so the clamp exists
 * in exactly one place: jobProgress performs the same clamp internally but returns
 * only a number, so without this the label and the progress bar beside it could
 * silently disagree if that rule ever changed.
 */
export function stageForJob(job: PipelineJob): PipelineStage {
  const stages = stagesFor(job);
  const index = Math.min(Math.max(job.stageIndex, 0), stages.length - 1);
  return stages[index];
}

/**
 * Summarise the in-flight queue for the strip. The leading job supplies the label
 * and the fill; the rest only contribute to the count, because a single line
 * cannot honestly represent several different stages at once.
 */
export function peekSummary(jobs: readonly PipelineJob[]): PeekSummary | null {
  const lead = jobs[0];
  if (!lead) return null;
  return {
    label: stageForJob(lead).gentle,
    progress: jobProgress(lead),
    count: jobs.length,
  };
}

/** What the activity control will do when tapped, which is what its label must announce. */
export type ActivityControlMode = 'navigate' | 'expanded' | 'collapsed';

/**
 * Resolve what the activity button currently does.
 *
 * That one control has two behaviours: while the peek is eligible it
 * toggles the drawer in place, otherwise it navigates to the activity screen.
 * A screen reader has no way to tell those apart from the icon, so the label has
 * to say which one is about to happen.
 */
export function activityControlMode(showPeek: boolean, open: boolean): ActivityControlMode {
  if (!showPeek) return 'navigate';
  return open ? 'expanded' : 'collapsed';
}
