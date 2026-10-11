import { PipelineJob, type JobState, stagesFor, isSameLocalDay } from '../../data/pipeline';
import { StatusFilter } from '../../design-tokens/colors';
import type { PendingTranscription } from '../../store/pendingTranscriptions';
import { currentStage } from './activityDetailUtils';

interface QueueCandidate {
  readonly state: JobState;
  readonly finishedAt?: number;
}

export type ActivityQueueItem =
  | {
      readonly kind: 'job';
      readonly key: string;
      readonly state: JobState;
      readonly startedAt?: number;
      readonly finishedAt?: number;
      readonly job: PipelineJob;
    }
  | {
      readonly kind: 'pending';
      readonly key: string;
      readonly state: Extract<JobState, 'running' | 'paused' | 'failed'>;
      readonly startedAt: number;
      readonly take: PendingTranscription;
    };

export interface QueueGroup {
  readonly key: string;
  readonly label: string;
  readonly filter: (j: QueueCandidate) => boolean;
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

const PENDING_STATE: Record<
  PendingTranscription['status'],
  Extract<JobState, 'running' | 'paused' | 'failed'>
> = {
  transcribing: 'running',
  offline: 'paused',
  paused: 'paused',
  consent: 'paused',
  stranded: 'failed',
  failed: 'failed',
};

/** Merge local transcription takes with server pipeline jobs into one newest-first queue. */
export function buildActivityQueueItems(
  jobs: readonly PipelineJob[],
  pending: readonly PendingTranscription[],
): ActivityQueueItem[] {
  const items: ActivityQueueItem[] = [
    ...pending.map((take) => ({
      kind: 'pending' as const,
      key: `pending:${take.jobId}`,
      state: PENDING_STATE[take.status],
      startedAt: take.createdAt,
      take,
    })),
    ...jobs.map((job) => ({
      kind: 'job' as const,
      key: `job:${job.id}`,
      state: job.state,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      job,
    })),
  ];
  return items.sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
}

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

export function hasAnyQueuedJobs(jobs: readonly QueueCandidate[]): boolean {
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
export function filterJobsByStatus<T extends QueueCandidate>(
  jobs: readonly T[],
  filter: StatusFilter,
): T[] {
  if (filter === 'all') return [...jobs];
  const groups = QUEUE_GROUPS.filter((g) => STATUS_FILTER_GROUPS[filter].includes(g.key));
  return jobs.filter((j) => groups.some((g) => g.filter(j)));
}
