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

it.each(['auth', 'merge', 'journal'])('offers retry after 15 seconds when %s hangs', async stage => {
  const hang = stage === 'auth' ? config.ensureSupabaseAuth
    : stage === 'merge' ? auth.redeemPendingMergeClaim : journal.loadEntries;
  hang.mockImplementationOnce(never);
  let settled = false;
  const initialize = state().initialize().then(() => { settled = true; });
  await jest.advanceTimersByTimeAsync(14_999);
  expect(state().isLoading).toBe(true);
  await jest.advanceTimersByTimeAsync(1);
  expect(settled).toBe(true);
  expect(state().isLoading).toBe(false);
  expect(state().error).toContain('timed out');
  expect(state().sessionUnreadable).toBeNull();
  expect(state().maybeSeedOnboardingPrompts).not.toHaveBeenCalled();
  await initialize;
  await state().initialize();
  expect(state().error).toBeNull();
  expect(state().isLoading).toBe(false);
  expect(state().uid).toBe('user');
});

it('uses one 15-second budget across auth and journal loading', async () => {
  config.ensureSupabaseAuth.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve('user'), 10_000)));
  journal.loadEntries.mockImplementationOnce(never);
  void state().initialize();
  await jest.advanceTimersByTimeAsync(15_000);
  expect(state().isLoading).toBe(false);
  expect(state().error).toContain('timed out');
});

it.each(['resolve', 'reject'])('ignores a late journal %s after timing out', async outcome => {
  let resolve!: (value: unknown[]) => void;
  let reject!: (error: Error) => void;
  journal.loadEntries.mockImplementationOnce(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
  void state().initialize();
  await jest.advanceTimersByTimeAsync(15_000);
  const error = state().error;
  const applied = state().loadsApplied;
  if (outcome === 'resolve') resolve([]); else reject(new Error('late failure'));
  await jest.advanceTimersByTimeAsync(0);
  expect(state().error).toBe(error);
  expect(state().loadsApplied).toBe(applied);
  expect(state().maybeSeedOnboardingPrompts).not.toHaveBeenCalled();
});

it('does not adopt a late auth result after timeout and a successful retry', async () => {
  let resolve!: (uid: string) => void;
  config.ensureSupabaseAuth.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  void state().initialize();
  await jest.advanceTimersByTimeAsync(15_000);
  await state().initialize();
  resolve('old');
  await jest.advanceTimersByTimeAsync(0);
  expect(state().uid).toBe('user');
  expect(state().error).toBeNull();
  expect(auth.redeemPendingMergeClaim).toHaveBeenCalledTimes(1);
});

it('does not let an older bootstrap timeout overwrite a newer successful one', async () => {
  config.ensureSupabaseAuth.mockImplementationOnce(never);
  void state().initialize();
  await state().initialize();
  await jest.advanceTimersByTimeAsync(15_000);
  expect(state().error).toBeNull();
  expect(state().isLoading).toBe(false);
});

it('invalidates the merge guard and ignores a merge result delivered after timeout', async () => {
  let resolve!: (value: unknown) => void;
  auth.redeemPendingMergeClaim.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  void state().initialize();
  await jest.advanceTimersByTimeAsync(15_000);
  expect(auth.redeemPendingMergeClaim.mock.calls[0][0]()).toBe(false);
  resolve({ kind: 'merged' });
  await jest.advanceTimersByTimeAsync(0);
  expect(journal.loadEntries).not.toHaveBeenCalled();
  expect(state().error).toContain('timed out');
});

it('restarts against the live account instead of painting its predecessor’s timeout', async () => {
  journal.loadEntries.mockImplementationOnce(never);
  void state().initialize();
  await jest.advanceTimersByTimeAsync(0);
  state().syncAuthSession('other', 'SIGNED_IN');
  config.ensureSupabaseAuth.mockResolvedValue('other');
  await jest.advanceTimersByTimeAsync(15_000);
  expect(state().uid).toBe('other');
  expect(state().error).toBeNull();
  expect(state().isLoading).toBe(false);
});

it('preserves initialize loading while adopting a different Firebase account', () => {
  useJournalStore.setState({ uid: 'previous', isLoading: true });
  state().syncAuthSession('next', 'SIGNED_IN', false, true);
  expect(state().uid).toBe('next');
  expect(state().isLoading).toBe(true);
});

it('clears prior PostHog alias intent when an anonymous account is linked in place', () => {
  useJournalStore.setState({ uid: 'anon-user', isAnonymous: true, posthogAliasPrevious: true });
  state().syncAuthSession('anon-user', 'USER_UPDATED', false);
  expect(state().isAnonymous).toBe(false);
  expect(state().posthogAliasPrevious).toBe(false);
});

it('also bounds legacy Firebase startup and ignores its late journal result', async () => {
  const firebase = jest.requireMock('../../firebase/config');
  const firestore = jest.requireMock('firebase/firestore');
  config.USE_SUPABASE = false;
  let resolve!: (value: { docs: unknown[] }) => void;
  firebase.ensureAuthenticated.mockResolvedValue('firebase-user');
  firestore.getDocs.mockResolvedValue({ docs: [] });
  firestore.getDocs.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  try {
    void state().initialize();
    await jest.advanceTimersByTimeAsync(15_000);
    expect(state().error).toContain('timed out');
    const applied = state().loadsApplied;
    resolve({ docs: [] });
    await jest.advanceTimersByTimeAsync(0);
    expect(state().loadsApplied).toBe(applied);
    expect(state().isLoading).toBe(false);
  } finally {
    config.USE_SUPABASE = true;
  }
});

// GOO-529: the deadline fires while `redeemPendingMergeClaim` is still awaiting its RPC. The
// redemption can still COMMIT — the rows move into this account — but `active` is already false,
// so every guard after the await returns early and the outcome is dropped on the floor. Nothing
// then reloads the moved journal and a spent claim's notice is never published, so the rows stay
// hidden until some unrelated foreground or reconnect trigger happens to fire. The outcome has to
// reach the retry coordinator even though this bootstrap may no longer write anything.
it('hands a merge redemption that lands after the deadline to the retry coordinator', async () => {
  let settleClaim!: (outcome: unknown) => void;
  auth.redeemPendingMergeClaim.mockImplementationOnce(() => new Promise(done => { settleClaim = done; }));
  void state().initialize();
  await jest.advanceTimersByTimeAsync(15_000);
  expect(state().error).toContain('timed out');
  expect(mockScheduleAfter).not.toHaveBeenCalled();

  settleClaim({ kind: 'merged' });
  await jest.advanceTimersByTimeAsync(0);

  // loadLanded is false: this bootstrap never reached loadAll, so the journal is owed a reload.
  expect(mockScheduleAfter).toHaveBeenCalledWith({ kind: 'merged' }, 'user', false);
});

// GOO-529: the deadline cannot cancel the auth call it wrapped, so that call keeps running and
// keeps owning its module-level single-flight slot. Retry therefore re-joined the SAME dead
// promise and timed out again — indefinitely — which made the error state this PR introduces a
// dead end. The store has to release the slot so the next attempt is a genuinely fresh call.
it('releases the auth attempt on timeout so Retry starts a fresh one', async () => {
  config.ensureSupabaseAuth.mockImplementationOnce(never);
  void state().initialize();
  await jest.advanceTimersByTimeAsync(15_000);
  expect(state().error).toContain('timed out');
  expect(config.abandonSupabaseBootstrap).toHaveBeenCalled();

  // The retry must actually call auth again rather than silently awaiting the first attempt.
  await state().initialize();
  expect(config.ensureSupabaseAuth).toHaveBeenCalledTimes(2);
  expect(state().uid).toBe('user');
  expect(state().error).toBeNull();
});

it('releases the legacy Firebase auth attempt on the same path', async () => {
  const fb = jest.requireMock('../../firebase/config');
  const sbConfig = jest.requireMock('../../supabase/config');
  Object.defineProperty(sbConfig, 'USE_SUPABASE', { value: false, configurable: true });
  try {
    fb.ensureAuthenticated.mockImplementationOnce(never);
    void state().initialize();
    await jest.advanceTimersByTimeAsync(15_000);
    expect(fb.abandonFirebaseAuth).toHaveBeenCalled();
  } finally {
    Object.defineProperty(sbConfig, 'USE_SUPABASE', { value: true, configurable: true });
  }
});

// GOO-855: the launch bind's only production wiring. journalStore.ts is excluded from coverage,
// so these assertions are what keep the call in place, after the uid is adopted, and Supabase-only.
describe('launch bind (ensureBoundOnLaunch)', () => {
  const launch = jest.requireMock('../../supabase/ensureBoundOnLaunch');

  it('runs once after a Supabase bootstrap adopts the account', async () => {
    const seen: Array<{ uid: string | null; isAuthenticated: boolean }> = [];
    launch.ensureBoundOnLaunch.mockImplementation(async () => {
      seen.push({ uid: state().uid, isAuthenticated: state().isAuthenticated });
      return 'no-session';
    });
    await state().initialize();
    expect(launch.ensureBoundOnLaunch).toHaveBeenCalledTimes(1);
    expect(launch.ensureBoundOnLaunch).toHaveBeenCalledWith();
    expect(seen).toEqual([{ uid: 'user', isAuthenticated: true }]);
  });

  it('is not run by a stale bootstrap, only by the restart against the live account', async () => {
    const seen: Array<string | null> = [];
    launch.ensureBoundOnLaunch.mockImplementation(async () => {
      seen.push(state().uid);
      return 'no-session';
    });
    config.ensureSupabaseAuth.mockImplementationOnce(async () => {
      // A switch lands while the auth read is in flight: this bootstrap is stale.
      state().syncAuthSession('other', 'SIGNED_IN');
      return 'user';
    });
    config.ensureSupabaseAuth.mockResolvedValue('other');
    await state().initialize();
    await jest.advanceTimersByTimeAsync(0);
    expect(config.ensureSupabaseAuth).toHaveBeenCalledTimes(2);
    expect(launch.ensureBoundOnLaunch).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['other']);
  });

  it('is not run on the legacy Firebase path', async () => {
    const fb = jest.requireMock('../../firebase/config');
    const firestore = jest.requireMock('firebase/firestore');
    config.USE_SUPABASE = false;
    fb.ensureAuthenticated.mockResolvedValue('firebase-user');
    firestore.getDocs.mockResolvedValue({ docs: [] });
    try {
      await state().initialize();
      await jest.advanceTimersByTimeAsync(0);
      expect(state().uid).toBe('firebase-user');
      expect(launch.ensureBoundOnLaunch).not.toHaveBeenCalled();
    } finally {
      config.USE_SUPABASE = true;
    }
  });
});
