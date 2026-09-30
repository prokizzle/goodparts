import type { SuccessWrite } from './loadSequence';
import type { FSEntry, FSInsight, FSMention, FSPart, JournalState } from './journalStoreTypes';

/** Normalized rows from either journal backend, ready for one ordered store update. */
export interface JournalLoadData {
  entries: FSEntry[];
  parts: FSPart[];
  mentions: FSMention[];
  insights: FSInsight[];
  hasMoreEntries: boolean;
  /** Supabase-only account data; Firestore must retain its existing values. */
  account?: Pick<JournalState, 'trialEntriesUsed' | 'subscriptionStatus' | 'serverPrompts'>;
}

/**
 * The shared success transition for full journal loads.
 *
 * Both backends must reset pagination and honor the sequencer identically; keeping that state
 * transition here prevents one branch from drifting when the feed shape changes.
 */
export function journalLoadSuccessUpdate(
  data: JournalLoadData,
  write: SuccessWrite,
  loadsApplied: number,
): Partial<JournalState> {
  if (write === 'skip') return { isLoading: false };

  const { account, ...feed } = data;
  return {
    ...feed,
    ...account,
    isLoading: false,
    isLoadingMore: false,
    entriesPageError: null,
    loadsApplied: loadsApplied + 1,
    ...(write === 'apply' ? { error: null } : {}),
  };
}
