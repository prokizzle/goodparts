import { ROLES, RoleKey } from '../../../design-tokens/colors';
import { JournalEntry, Insight } from '../../../data/model';
import { PipelineJob } from '../../../data/pipeline';
import { JournalFilter } from '../types';

/** Maps raw store entries to the display shape. Falls back to demo entries when store is empty. */
export function mapEntriesForDisplay(
  storeEntries: Array<{
    id: string;
    transcript?: string;
    status?: string;
    partsCount?: number;
    parts?: Array<{ name: string; roleCategory: string }>;
    createdAt?: Date;
    updatedAt?: Date;
    analysis?: { mood?: { primary?: string }; themes?: string[]; summary?: string };
    analysisError?: string;
  }>,
  demoEntries: JournalEntry[],
): JournalEntry[] {
  if (storeEntries.length === 0) return demoEntries;
  return storeEntries.map((e) => ({
    id: e.id,
    transcript: e.transcript || '',
    status: e.status || 'unknown',
    partsCount: e.partsCount || 0,
    parts: e.parts,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    analysis: e.analysis,
    analysisError: e.analysisError,
  }));
}

/** Filters entries by the active JournalFilter. */
export function filterEntries(entries: JournalEntry[], filter: JournalFilter): JournalEntry[] {
  if (filter === 'all') return entries;
  return entries.filter((entry) => {
    if (filter === 'processing') return entry.status !== 'enriched' && entry.status !== 'failed';
    if (filter === 'complete') return entry.status === 'enriched';
    if (filter === 'failed') return entry.status === 'failed';
    return (entry.parts || []).some(
      (p: { roleCategory: string }) => p.roleCategory.toLowerCase() === filter,
    );
  });
}

/** Returns the highest-priority live insight, or the first demo insight. */
export function pickInsight(
  storeInsights: Insight[],
  demoInsights: Insight[],
  hasLiveData: boolean,
): Insight | undefined {
  if (hasLiveData && storeInsights.length > 0) {
    return [...storeInsights].sort((a, b) => b.priority - a.priority)[0];
  }
  return demoInsights[0];
}

/** Section title for the day-header above the entry list. */
export function formatDayHeaderTitle(filter: JournalFilter): string {
  if (filter === 'all') return 'Recent';
  if (filter === 'processing') return 'Processing';
  if (filter === 'complete') return 'Complete';
  if (filter === 'failed') return 'Failed';
  return ROLES[filter as RoleKey]?.label ?? filter;
}

export interface PartitionedJobs {
  inFlight: PipelineJob[];
  failedCount: number;
  activityCount: number;
}

/** Splits a flat job list into in-flight, failed counts, and total activity count. */
export function partitionJobs(jobs: readonly PipelineJob[]): PartitionedJobs {
  const inFlight: PipelineJob[] = [];
  let failedCount = 0;
  for (const j of jobs) {
    if (j.state === 'running' || j.state === 'queued' || j.state === 'paused') inFlight.push(j);
    else if (j.state === 'failed') failedCount += 1;
  }
  return { inFlight, failedCount, activityCount: inFlight.length + failedCount };
}
