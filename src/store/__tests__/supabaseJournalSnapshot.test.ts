jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../supabase/journal', () => ({
  loadEntries: jest.fn(),
  loadParts: jest.fn(),
  loadMentions: jest.fn(),
  loadInsights: jest.fn(),
  loadProfile: jest.fn(),
  loadPrompts: jest.fn(),
  loadLivedTakes: jest.fn(),
  OPEN_PROMPTS_LIMIT: 50,
}));

import * as Sentry from '@sentry/react-native';
import * as journal from '../../supabase/journal';
import { LIVED_TAKES_LIMIT, loadSupabaseJournalSnapshot } from '../supabaseJournalSnapshot';

const fallbackProfile: { trialEntriesUsed: number; subscriptionStatus: string | null } = {
  trialEntriesUsed: 4,
  subscriptionStatus: 'active',
};
const fallbackPrompts = [{ id: 'previous' }] as Awaited<ReturnType<typeof journal.loadPrompts>>;

beforeEach(() => {
  jest.clearAllMocks();
  (journal.loadEntries as jest.Mock).mockResolvedValue([{ id: 'entry' }]);
  (journal.loadParts as jest.Mock).mockResolvedValue([{ id: 'part' }]);
  (journal.loadMentions as jest.Mock).mockResolvedValue([{ id: 'mention' }]);
  (journal.loadInsights as jest.Mock).mockResolvedValue([{ id: 'insight' }]);
  (journal.loadProfile as jest.Mock).mockResolvedValue({ trialEntriesUsed: 5, subscriptionStatus: null });
  (journal.loadPrompts as jest.Mock).mockResolvedValue([{ id: 'fresh' }]);
  (journal.loadLivedTakes as jest.Mock).mockResolvedValue([{ id: 'take', createdAt: new Date(0) }]);
});

describe('loadSupabaseJournalSnapshot', () => {
  it('loads all seven data sets with the requested entry window and prompt cap', async () => {
    const snapshot = await loadSupabaseJournalSnapshot(80, () => fallbackProfile, () => fallbackPrompts);

    expect(journal.loadEntries).toHaveBeenCalledWith(81);
    expect(journal.loadParts).toHaveBeenCalledWith(20);
    expect(journal.loadMentions).toHaveBeenCalledWith(20);
    expect(journal.loadInsights).toHaveBeenCalledWith(20);
    expect(journal.loadProfile).toHaveBeenCalledTimes(1);
    expect(journal.loadPrompts).toHaveBeenCalledWith(50);
    expect(journal.loadLivedTakes).toHaveBeenCalledWith(LIVED_TAKES_LIMIT);
    expect(snapshot).toEqual({
      entries: [{ id: 'entry' }],
      parts: [{ id: 'part' }],
      mentions: [{ id: 'mention' }],
      insights: [{ id: 'insight' }],
      profile: { trialEntriesUsed: 5, subscriptionStatus: null },
      prompts: [{ id: 'fresh' }],
      livedTakes: [{ id: 'take', createdAt: new Date(0) }],
    });
  });

  it('keeps current optional data and reports the insight and profile failures', async () => {
    const insightError = new Error('insights offline');
    const profileError = new Error('profile offline');
    (journal.loadInsights as jest.Mock).mockRejectedValue(insightError);
    (journal.loadProfile as jest.Mock).mockRejectedValue(profileError);
    (journal.loadPrompts as jest.Mock).mockRejectedValue(new Error('prompts offline'));

    const snapshot = await loadSupabaseJournalSnapshot(50, () => fallbackProfile, () => fallbackPrompts);

    expect(snapshot.insights).toEqual([]);
    expect(snapshot.profile).toBe(fallbackProfile);
    expect(snapshot.prompts).toBe(fallbackPrompts);
    expect(Sentry.captureException).toHaveBeenCalledTimes(2);
    expect(Sentry.captureException).toHaveBeenNthCalledWith(1, insightError, {
      tags: { module: 'journal', flow: 'initialize', operation: 'loadInsights' },
    });
    expect(Sentry.captureException).toHaveBeenNthCalledWith(2, profileError, {
      tags: { module: 'journal', flow: 'initialize', operation: 'loadProfile' },
    });
  });

  it('leaves the lived takes unknown, and reports it, when their read fails', async () => {
    const error = new Error('takes offline');
    (journal.loadLivedTakes as jest.Mock).mockRejectedValue(error);

    const snapshot = await loadSupabaseJournalSnapshot(50, () => fallbackProfile, () => fallbackPrompts);

    expect(snapshot.livedTakes).toBeNull();
    expect(snapshot.entries).toEqual([{ id: 'entry' }]);
    expect(Sentry.captureException).toHaveBeenCalledWith(error, {
      tags: { module: 'journal', flow: 'initialize', operation: 'loadLivedTakes' },
    });
  });

  it('reads optional fallbacks when their requests fail, not when the refresh starts', async () => {
    const error = new Error('optional data unavailable');
    (journal.loadProfile as jest.Mock).mockRejectedValue(error);
    (journal.loadPrompts as jest.Mock).mockRejectedValue(error);
    let currentProfile = fallbackProfile;
    let currentPrompts = fallbackPrompts;

    const loading = loadSupabaseJournalSnapshot(50, () => currentProfile, () => currentPrompts);
    currentProfile = { trialEntriesUsed: 9, subscriptionStatus: null };
    currentPrompts = [{ id: 'latest' }] as typeof fallbackPrompts;

    const snapshot = await loading;

    expect(snapshot.profile).toBe(currentProfile);
    expect(snapshot.prompts).toBe(currentPrompts);
  });

  it.each([
    ['entries', 'loadEntries'],
    ['parts', 'loadParts'],
    ['mentions', 'loadMentions'],
  ] as const)('propagates failures from the required %s read', async (_, operation) => {
    const error = new Error(`${operation} unavailable`);
    (journal[operation] as jest.Mock).mockRejectedValue(error);

    await expect(loadSupabaseJournalSnapshot(50, () => fallbackProfile, () => fallbackPrompts)).rejects.toBe(error);
  });
});
