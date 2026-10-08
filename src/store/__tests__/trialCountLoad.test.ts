jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  query: jest.fn(),
  orderBy: jest.fn(),
  limit: jest.fn(),
  getDocs: jest.fn(),
  getDoc: jest.fn(),
  addDoc: jest.fn(),
  Timestamp: { fromDate: jest.fn() },
  doc: jest.fn(),
  onSnapshot: jest.fn(),
  updateDoc: jest.fn(),
}));
jest.mock('../../firebase/config', () => ({ db: {}, ensureAuthenticated: jest.fn(), abandonFirebaseAuth: jest.fn() }));
jest.mock('../../supabase/config', () => ({
  USE_SUPABASE: true,
  ensureSupabaseAuth: jest.fn(),
  abandonSupabaseBootstrap: jest.fn(),
  startFreshSession: jest.fn(),
  supabase: { auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } },
}));
jest.mock('../../supabase/auth', () => ({ redeemPendingMergeClaim: jest.fn() }));
jest.mock('../../supabase/ensureBoundOnLaunch', () => ({ ensureBoundOnLaunch: jest.fn(async () => 'no-session') }));
const mockScheduleAfter = jest.fn();
jest.mock('../../services/mergeClaimRetry', () => ({
  createMergeClaimRetry: () => ({ run: jest.fn(), scheduleAfter: (...args: unknown[]) => mockScheduleAfter(...args), cancel: jest.fn() }),
}));
jest.mock('../../supabase/journal', () => ({
  loadEntries: jest.fn(), loadParts: jest.fn(), loadMentions: jest.fn(),
  loadInsights: jest.fn(), loadProfile: jest.fn(), loadPrompts: jest.fn(), loadLivedTakes: jest.fn(),
}));
jest.mock('../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  saveOnboardingProfile: jest.fn(),
}));

import { useJournalStore } from '../journalStore';

const config = jest.requireMock('../../supabase/config');
const auth = jest.requireMock('../../supabase/auth');
const journal = jest.requireMock('../../supabase/journal');
const state = () => useJournalStore.getState();
const loadAll = state().loadAll;
const never = () => new Promise<never>(() => {});

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  config.ensureSupabaseAuth.mockResolvedValue('user');
  auth.redeemPendingMergeClaim.mockResolvedValue({ kind: 'none' });
  for (const fn of Object.values(journal) as jest.Mock[]) fn.mockResolvedValue([]);
  journal.loadProfile.mockResolvedValue({ trialEntriesUsed: 0, subscriptionStatus: null });
  state().reset();
  useJournalStore.setState({ loadAll, maybeSeedOnboardingPrompts: jest.fn() });
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

const sentry = jest.requireMock('@sentry/react-native');

// GOO-547: the trial counter is null until a profile read has answered for this account. A failed
// read on a cold start used to leave the initial 0 standing, which the record gate read as "no
// free takes used".

it('leaves the trial count unknown when the first profile read fails, and reports it', async () => {
  journal.loadProfile.mockRejectedValue(new Error('profiles select failed'));

  await state().initialize();

  expect(state().trialEntriesUsed).toBeNull();
  expect(sentry.captureException).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({ tags: expect.objectContaining({ operation: 'loadProfile' }) }),
  );
});

it('keeps the count it already loaded when a later profile read fails', async () => {
  journal.loadProfile.mockResolvedValue({ trialEntriesUsed: 3, subscriptionStatus: null });
  await state().initialize();
  expect(state().trialEntriesUsed).toBe(3);

  journal.loadProfile.mockRejectedValue(new Error('profiles select failed'));
  await state().loadAll();

  expect(state().trialEntriesUsed).toBe(3);
});

it('starts unknown, not zero', () => {
  expect(state().trialEntriesUsed).toBeNull();
});
