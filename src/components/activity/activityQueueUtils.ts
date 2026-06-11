import { PipelineJob, stagesFor, isSameLocalDay } from '../../data/pipeline';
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
