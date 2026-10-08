import { journalLoadSuccessUpdate, type JournalLoadData } from '../journalLoadUpdate';

const feed: JournalLoadData = {
  entries: [{ id: 'entry-1', transcript: 'hello', status: 'complete' }],
  parts: [],
  mentions: [],
  insights: [],
  hasMoreEntries: true,
  livedTakes: null,
};

describe('journalLoadSuccessUpdate', () => {
  it('only clears the loading state when a newer load already wrote', () => {
    expect(journalLoadSuccessUpdate(feed, 'skip', 4)).toEqual({ isLoading: false });
  });

  it('applies the Supabase feed, resets pagination, and clears an error', () => {
    expect(journalLoadSuccessUpdate({
      ...feed,
      account: {
        trialEntriesUsed: 3,
        subscriptionStatus: 'active',
        serverPrompts: [],
      },
    }, 'apply', 4)).toEqual({
      ...feed,
      trialEntriesUsed: 3,
      subscriptionStatus: 'active',
      serverPrompts: [],
      isLoading: false,
      isLoadingMore: false,
      entriesPageError: null,
      loadsApplied: 5,
      error: null,
    });
  });

  it('keeps account fields and a newer error untouched for the Firestore fallback', () => {
    const update = journalLoadSuccessUpdate(feed, 'apply-keep-error', 4);

    expect(update).toMatchObject({
      ...feed,
      isLoading: false,
      isLoadingMore: false,
      entriesPageError: null,
      loadsApplied: 5,
    });
    expect(update).not.toHaveProperty('trialEntriesUsed');
    expect(update).not.toHaveProperty('subscriptionStatus');
    expect(update).not.toHaveProperty('serverPrompts');
    expect(update).not.toHaveProperty('error');
  });
});
