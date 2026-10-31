/**
 * The Supabase data calls, one module per area (GOO-743 split the former 1340-line file).
 * Import from here: tests mock this path, and the modules behind it are an implementation detail.
 */
export * from './journalEntries';
export * from './entryProvenanceRpc';
export * from './journalAccount';
export * from './journalPrompts';
export * from './journalLibrary';
export * from './journalWithdrawals';
export * from './journalConsents';
export * from './journalEdits';
export * from './journalVisits';
export * from './journalLetters';
export * from './journalRealtime';
export * from './journalEntryDelete';
export * from './partMonthPush';
export * from './noticeContact';
