/**
 * The journal store's side of the unreadable-session escape (GOO-535). `journalStore.ts` is outside
 * the coverage gate, so this drives the real `initialize()` and `startFresh()` with the Supabase
 * bootstrap faked at its edge.
 */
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
jest.mock('../../supabase/journal', () => ({}));
jest.mock('../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  saveOnboardingProfile: jest.fn(),
}));

import { SessionUnreadableError } from '../../services/sessionUnreadableEscape';
import { useJournalStore } from '../journalStore';

const mockConfig = jest.requireMock('../../supabase/config') as {
  ensureSupabaseAuth: jest.Mock;
  startFreshSession: jest.Mock;
};
const mockAuth = jest.requireMock('../../supabase/auth') as { redeemPendingMergeClaim: jest.Mock };

const state = () => useJournalStore.getState();

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.redeemPendingMergeClaim.mockResolvedValue({ kind: 'none' });
  useJournalStore.setState({
    uid: null,
    isAuthenticated: false,
    error: null,
    sessionUnreadable: null,
    loadAll: jest.fn(async () => {}),
    maybeSeedOnboardingPrompts: jest.fn(async () => {}),
  } as never);
});

describe('initialize', () => {
  it('records an unreadable session, and whether the fresh start is offered', async () => {
    mockConfig.ensureSupabaseAuth.mockRejectedValueOnce(new SessionUnreadableError(true));

    await state().initialize();

    expect(state().sessionUnreadable).toEqual({ offerFreshStart: true });
    expect(state().error).not.toBeNull();
    expect(state().isLoading).toBe(false);
  });

  it('records an unreadable session below the threshold without the offer', async () => {
    mockConfig.ensureSupabaseAuth.mockRejectedValueOnce(new SessionUnreadableError(false));

    await state().initialize();

    expect(state().sessionUnreadable).toEqual({ offerFreshStart: false });
  });

  it('leaves it unset for any other bootstrap failure', async () => {
    mockConfig.ensureSupabaseAuth.mockRejectedValueOnce(new Error('offline'));

    await state().initialize();

    expect(state().sessionUnreadable).toBeNull();
    expect(state().error).not.toBeNull();
  });

  it('clears it once a bootstrap succeeds', async () => {
    mockConfig.ensureSupabaseAuth.mockRejectedValueOnce(new SessionUnreadableError(true));
    await state().initialize();
    mockConfig.ensureSupabaseAuth.mockResolvedValueOnce('anon-1');

    await state().initialize();

    expect(state().sessionUnreadable).toBeNull();
    expect(state().error).toBeNull();
    expect(state().uid).toBe('anon-1');
  });
});

describe('startFresh', () => {
  it('starts a fresh session, then runs the normal bootstrap and load', async () => {
    mockConfig.ensureSupabaseAuth.mockRejectedValueOnce(new SessionUnreadableError(true));
    await state().initialize();
    mockConfig.startFreshSession.mockResolvedValueOnce('anon-1');
    mockConfig.ensureSupabaseAuth.mockResolvedValueOnce('anon-1');

    await state().startFresh();

    expect(mockConfig.startFreshSession).toHaveBeenCalledTimes(1);
    expect(mockConfig.startFreshSession.mock.invocationCallOrder[0]).toBeLessThan(
      mockConfig.ensureSupabaseAuth.mock.invocationCallOrder[1],
    );
    expect(state().loadAll).toHaveBeenCalledTimes(1);
    expect(state().uid).toBe('anon-1');
    expect(state().sessionUnreadable).toBeNull();
    expect(state().error).toBeNull();
  });

  it('leaves the empty state and its retry in place when the fresh start fails', async () => {
    mockConfig.ensureSupabaseAuth.mockRejectedValueOnce(new SessionUnreadableError(true));
    await state().initialize();
    mockConfig.startFreshSession.mockRejectedValueOnce(new Error('offline'));

    await state().startFresh();

    expect(mockConfig.ensureSupabaseAuth).toHaveBeenCalledTimes(1);
    expect(state().error).not.toBeNull();
    expect(state().isLoading).toBe(false);
    expect(state().uid).toBeNull();
    expect(state().loadAll).not.toHaveBeenCalled();
  });

  it('keeps reporting an unreadable session the fresh start could not clear', async () => {
    // The count is only reset on success, so a removal that did not take still offers it.
    mockConfig.startFreshSession.mockRejectedValueOnce(new SessionUnreadableError(true));

    await state().startFresh();

    expect(state().sessionUnreadable).toEqual({ offerFreshStart: true });
    expect(state().error).not.toBeNull();
  });
});
