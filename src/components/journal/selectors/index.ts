// Pure re-export barrel — excluded from coverage (no executable statements).
// Individual selector files (streak.ts, dates.ts, entries.ts) are covered at 100%.
export { DAY_MS, startOfLocalDay, calculateStreakDays } from './streak';
export { formatLastEntryLabel, formatTodayLabel } from './dates';
export {
  mapEntriesForDisplay,
  filterEntries,
  pickInsight,
  formatDayHeaderTitle,
  journalEmptyPrompt,
  partitionJobs,
  type JournalEmptyPrompt,
  type PartitionedJobs,
} from './entries';
