import { createSelector } from 'reselect';
import { ENTRIES, INSIGHTS } from '../data/model';
import {
  mapEntriesForDisplay,
  pickInsight,
  partitionJobs,
} from '../components/journal/selectors';
import {
  calculateStreakDays,
  formatLastEntryLabel,
} from '../components/journal/selectors';
import type { PipelineJob } from '../data/pipeline';

// ---------------------------------------------------------------------------
// Zustand state shape (minimal slice we select from)
// ---------------------------------------------------------------------------

interface StoreSlice {
  entries: Array<{
    id: string;
    transcript: string;
    status: string;
    partsCount?: number;
    parts?: Array<{ name: string; roleCategory: string }>;
    createdAt?: Date;
    updatedAt?: Date;
    analysis?: { mood?: { primary?: string }; summary?: string };
    analysisError?: string;
  }>;
  insights: Array<{
    id: string; type: string; title: string; body: string;
    icon: string; accentColor: string; priority: number;
    isRead: boolean; createdAt?: Date;
  }>;
}

// ---------------------------------------------------------------------------
// Atomic input selectors (identity — just extract the slice)
// ---------------------------------------------------------------------------

export const selectRawEntries = (state: StoreSlice) => state.entries;
export const selectRawInsights = (state: StoreSlice) => state.insights;

// ---------------------------------------------------------------------------
// Derived selectors — memoized via createSelector
// ---------------------------------------------------------------------------

/** Whether the store has at least one real entry (not demo data). */
export const selectHasLiveData = createSelector(
  [selectRawEntries],
  (entries) => entries.length > 0,
);

/** Raw entry dates sorted descending — input to streak + last-entry label. */
export const selectEntryDates = createSelector(
  [selectRawEntries],
  (entries) =>
    entries
      .map((e) => e.createdAt)
      .filter((d): d is Date => d instanceof Date)
      .sort((a, b) => b.getTime() - a.getTime()),
);

/** Consecutive-day streak count. */
export const selectStreakDays = createSelector(
  [selectEntryDates],
  calculateStreakDays,
);

/** Human label for the most recent entry date. */
export const selectLastEntryLabel = createSelector(
  [selectEntryDates],
  (dates) => formatLastEntryLabel(dates[0]),
);

/** Entries mapped to the display shape; falls back to demo data when empty. */
export const selectDisplayEntries = createSelector(
  [selectRawEntries],
  (entries) => mapEntriesForDisplay(entries, ENTRIES),
);

/** Highest-priority insight; falls back to demo insight when no live data. */
export const selectTopInsight = createSelector(
  [selectRawInsights, selectHasLiveData],
  (insights, hasLiveData) => pickInsight(insights, INSIGHTS, hasLiveData),
);

// ---------------------------------------------------------------------------
// Job selectors — take the jobs array directly (not from Zustand)
// ---------------------------------------------------------------------------

/** Partitioned job counts; memoized on the jobs array reference. */
export const selectPartitionedJobs = createSelector(
  [(jobs: readonly PipelineJob[]) => jobs],
  partitionJobs,
);
