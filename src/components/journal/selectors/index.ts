// Pure re-export barrel — excluded from coverage (no executable statements).
// Individual selector files (dates.ts, entries.ts) are covered at 100%.
export { DAY_MS, startOfLocalDay, formatLastEntryLabel, formatTodayLabel } from './dates';
export {
  mapEntriesForDisplay,
  filterEntries,
  pickInsight,
  formatDayHeaderTitle,
  journalEmptyPrompt,
  emptyPromptIcon,
  partitionJobs,
  type JournalEmptyPrompt,
  type JournalEmptyPromptInput,
  type PartitionedJobs,
} from './entries';
