// Pure re-export barrel — excluded from coverage (no executable statements).
// All logic lives in ./selectors/* which are covered at 100%.
export {
  DAY_MS,
  startOfLocalDay,
  calculateStreakDays,
  formatLastEntryLabel,
  formatTodayLabel,
  mapEntriesForDisplay,
  filterEntries,
  pickInsight,
  formatDayHeaderTitle,
  journalEmptyPrompt,
  partitionJobs,
  type JournalEmptyPrompt,
  type PartitionedJobs,
} from './selectors';
