import { PipelineJob, stagesFor, isSameLocalDay } from '../../data/pipeline';
import { StatusFilter } from '../../design-tokens/colors';
import { currentStage } from './activityDetailUtils';

export interface QueueGroup {
  readonly key: string;
  readonly label: string;
  readonly filter: (j: PipelineJob) => boolean;
}

export const QUEUE_GROUPS: readonly QueueGroup[] = [
  { key: 'running', label: 'Working now', filter: (j) => j.state === 'running' },
  { key: 'waiting', label: 'Waiting', filter: (j) => j.state === 'queued' || j.state === 'paused' },
  { key: 'failed', label: 'Needs you', filter: (j) => j.state === 'failed' },
  {
    key: 'done',
    label: 'Done today',
    filter: (j) => j.state === 'done' && j.finishedAt !== undefined && isSameLocalDay(j.finishedAt),
  },
];

export function queueRowSub(job: PipelineJob): string {
  if (job.state === 'running') {
    const stages = stagesFor(job);
    const stage = currentStage(job, stages);
    return `${stage.gentle}...`;
  }
  if (job.state === 'queued') return 'In line';
  if (job.state === 'paused') return 'Waiting for Wi-Fi';
  if (job.state === 'failed') return job.error ?? 'Needs you';
  return 'Complete';
}

export function hasAnyQueuedJobs(jobs: readonly PipelineJob[]): boolean {
  return QUEUE_GROUPS.some((group) => jobs.some(group.filter));
}

// Which QUEUE_GROUPS a status filter spans. Defining the filter in terms of the
// same groups QueueList renders keeps them from diverging — e.g. 'complete' maps
// to the "Done today" group, so it can't surface done jobs that QueueList would
// then drop (and leave the screen looking empty). GOO-310.
const STATUS_FILTER_GROUPS: Record<Exclude<StatusFilter, 'all'>, readonly string[]> = {
  processing: ['running', 'waiting'],
  complete: ['done'],
  failed: ['failed'],
};

/** Narrows the activity queue to a pipeline-status filter (GOO-310, moved here
 *  from the journal feed). 'processing' spans the in-flight states (running /
 *  queued / paused); 'complete' is done-today; 'failed' is failed; 'all' passes
 *  everything. Returns a new array so callers can treat it as immutable. */
export function filterJobsByStatus(
  jobs: readonly PipelineJob[],
  filter: StatusFilter,
): PipelineJob[] {
  if (filter === 'all') return [...jobs];
  const groups = QUEUE_GROUPS.filter((g) => STATUS_FILTER_GROUPS[filter].includes(g.key));
  return jobs.filter((j) => groups.some((g) => g.filter(j)));
}
