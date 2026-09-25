// Pure re-export barrel — excluded from coverage (no executable statements).
// All logic lives in ./selectors/* which are covered at 100%.
export {
  DAY_MS,
  startOfLocalDay,
  formatLastEntryLabel,
  formatTodayLabel,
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
} from './selectors';
