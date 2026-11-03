import { jobProgress, stagesFor, type PipelineJob, type PipelineStage } from '../../data/pipeline';
import { Motion } from '../../design-tokens/motion';
import { headlineStatus } from '../activity/activityDetailUtils';

/** How many job rows the expanded drawer shows before deferring to /activity. */
export const ACTIVITY_DRAWER_MAX_ROWS = 4;

/** What the one-line peek strip renders. */
export interface PeekSummary {
  /** A shared stage name, or neutral queue copy when stages differ. */
  label: string;
  /** VoiceOver copy without repeating the neutral queue count. */
  accessibilityLabel: string;
  /** 0-1 average fill across the in-flight queue. */
  progress: number;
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
 * A drawer row's spoken name. It replaces the JobStatusCard it wraps, so it says what that card
 * shows: the headline status, and the percent while the job runs (goodparts-rmr).
 */
export function activityDrawerRowLabel(job: PipelineJob): string {
  const status = headlineStatus(job.state, stageForJob(job).gentle);
  if (job.state !== 'running') return `${job.title}. ${status}`;
  return `${job.title}. ${status}, ${Math.round(jobProgress(job) * 100)}%`;
}

/**
 * Summarise the in-flight queue for the strip. A shared stage can be named;
 * heterogeneous work gets neutral copy. Progress is averaged so the bar never
 * presents one job's fill as if it described the whole queue.
 */
export function peekSummary(jobs: readonly PipelineJob[]): PeekSummary | null {
  const lead = jobs[0];
  if (!lead) return null;
  const leadLabel = stageForJob(lead).gentle;
  let sharedLabel = true;
  let totalProgress = 0;
  for (const job of jobs) {
    if (stageForJob(job).gentle !== leadLabel) sharedLabel = false;
    totalProgress += jobProgress(job);
  }
  const label = sharedLabel
    ? `${leadLabel}${jobs.length > 1 ? ` · ${jobs.length}` : ''}`
    : `Tending ${jobs.length} things`;
  return {
    label,
    accessibilityLabel: sharedLabel
      ? `Activity. ${leadLabel}, ${jobs.length} in progress`
      : `Activity. ${label}`,
    progress: totalProgress / jobs.length,
  };
}

/**
 * How long the drawer's slide/fade takes. Reduce Motion jumps (0); otherwise it is
 * micro-feedback to a tap, so the fast token. A pending check (null) also jumps —
 * the drawer only moves on a tap, and a Reduce Motion user must not see the first one
 * animate while the setting is still being read.
 */
export function activityDrawerDuration(reduceMotion: boolean | null): number {
  return reduceMotion === false ? Motion.fast : 0;
}

/** Footer copy that states exactly how much work the four-row preview omits. */
export function activityDrawerFooterLabel(jobCount: number): string {
  const hiddenCount = Math.max(jobCount - ACTIVITY_DRAWER_MAX_ROWS, 0);
  return hiddenCount > 0 ? `See ${hiddenCount} more in Activity` : 'See all activity';
}

// The activity button formerly carried a tri-state here ('navigate' | 'expanded'
// | 'collapsed') so its label could announce which of two behaviours the tap
// would trigger. That overload is gone (GOO-475): the button always navigates
// to /activity, and the drawer is toggled by the peek strip alone — the control
// that visually discloses the drawer is the one that opens it. A control that
// changed meaning based on state the user cannot see was the defect, not a
// labelling problem.
