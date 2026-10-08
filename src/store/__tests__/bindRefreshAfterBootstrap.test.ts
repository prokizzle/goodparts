/**
 * GOO-855: the refresh a bind owes starts only after the store's bootstrap has done its own reads.
 * auth-js's refreshSession() takes no abort signal and holds the session lock for its whole call,
 * so a refresh that hangs stops every later session read. This harness models that lock: once
 * refreshSession has started, every getSession waits for it, and it never settles. The real
 * sessionBind scheduler runs; the store's auth read, claim redemption and load all read the
 * session, as they do in production, so the bootstrap only resolves if the refresh starts after them.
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

const mockOrder: string[] = [];
const mockLock: { held: Promise<never> | null } = { held: null };
const mockLive = { session: null as unknown };

/** A session read that queues behind a refresh holding the lock, as auth-js's does. */
async function mockReadSession(label: string): Promise<{ data: { session: unknown }; error: null }> {
  if (mockLock.held) await mockLock.held;
  mockOrder.push(label);
  return { data: { session: mockLive.session }, error: null };
}

jest.mock('../../supabase/config', () => ({
  USE_SUPABASE: true,
  ensureSupabaseAuth: jest.fn(async () => {
    await mockReadSession('auth read');
    return 'user';
  }),
  abandonSupabaseBootstrap: jest.fn(),
  startFreshSession: jest.fn(),
  supabase: {
    auth: {
      onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
      getSession: () => mockReadSession('refresh check'),
      refreshSession: jest.fn(() => {
        mockOrder.push('refresh');
        mockLock.held = new Promise<never>(() => {});
        return mockLock.held;
      }),
    },
  },
}));
const mockSignIn = { active: false };
jest.mock('../../supabase/auth', () => ({
  isNativeSignInActive: () => mockSignIn.active,
  redeemPendingMergeClaim: jest.fn(async () => {
    await mockReadSession('claim redemption');
    return { kind: 'none' };
  }),
}));
jest.mock('../../supabase/ensureBoundOnLaunch', () => ({
  ensureBoundOnLaunch: jest.fn(async () => {
    await mockReadSession('launch bind');
    return 'not-eligible';
  }),
}));
jest.mock('../../services/mergeClaimRetry', () => ({
  createMergeClaimRetry: () => ({ run: jest.fn(), scheduleAfter: jest.fn(), cancel: jest.fn() }),
}));
jest.mock('../../supabase/journal', () => ({
  loadEntries: jest.fn(async () => {
    await mockReadSession('load');
    return [];
  }),
  loadParts: jest.fn(async () => []),
  loadMentions: jest.fn(async () => []),
  loadInsights: jest.fn(async () => []),
  loadProfile: jest.fn(async () => ({ trialEntriesUsed: 0, subscriptionStatus: null })),
  loadPrompts: jest.fn(async () => []),
  loadLivedTakes: jest.fn(async () => []),
}));
jest.mock('../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  saveOnboardingProfile: jest.fn(),
}));

import type { Session } from '@supabase/supabase-js';

import { oweBoundSessionRefresh } from '../../supabase/sessionBind';
import { fakeAccessToken } from '../../supabase/__tests__/testJwt';
import { useJournalStore } from '../journalStore';

const config = jest.requireMock('../../supabase/config');
const state = () => useJournalStore.getState();
const MINTED = {
  access_token: fakeAccessToken({ sub: 'user', session_id: '6f1c1d52-6d1e-4c8a-9f0e-1a2b3c4d5e6f' }),
  user: { id: 'user' },
} as unknown as Session;

/** Lets the unawaited refresh start run. */
async function settleBackground(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

beforeEach(() => {
  mockOrder.length = 0;
  mockLock.held = null;
  mockLive.session = MINTED;
  mockSignIn.active = false;
  config.supabase.auth.refreshSession.mockClear();
  state().reset();
  useJournalStore.setState({ maybeSeedOnboardingPrompts: jest.fn() });
});

it('a hanging owed refresh starts after the bootstrap, which still resolves with its claim redeemed', async () => {
  // What nativeSignIn's finally does once a bound sign-in settles.
  oweBoundSessionRefresh(MINTED, 'switchAndRedeemClaim');
  await settleBackground();
  expect(config.supabase.auth.refreshSession).not.toHaveBeenCalled();

  await expect(state().initialize()).resolves.toBeUndefined();
  await settleBackground();

  expect(state().isLoading).toBe(false);
  expect(state().error).toBeNull();
  expect(state().uid).toBe('user');
  expect(config.supabase.auth.refreshSession).toHaveBeenCalledTimes(1);
  expect(config.supabase.auth.refreshSession).toHaveBeenCalledWith();
  expect(mockOrder).toEqual(['auth read', 'launch bind', 'claim redemption', 'load', 'refresh check', 'refresh']);
});

it('starts nothing when nothing is owed', async () => {
  await state().initialize();
  await settleBackground();
  expect(config.supabase.auth.refreshSession).not.toHaveBeenCalled();
  expect(mockOrder).not.toContain('refresh check');
});

it('keeps the owed refresh while a native sign-in runs, and a later bootstrap with none starts it once', async () => {
  oweBoundSessionRefresh(MINTED, 'launch');
  // The user is in the Apple or Google sheet when this bootstrap reaches 'Journal data loaded'.
  mockSignIn.active = true;
  await state().initialize();
  await settleBackground();
  expect(config.supabase.auth.refreshSession).not.toHaveBeenCalled();
  expect(mockOrder).not.toContain('refresh check');

  // The sign-in finished without owing a refresh of its own; its re-bootstrap starts the kept one.
  mockSignIn.active = false;
  await state().initialize();
  await settleBackground();
  expect(config.supabase.auth.refreshSession).toHaveBeenCalledTimes(1);

  // Started once: the slot is empty now.
  await state().initialize();
  await settleBackground();
  expect(config.supabase.auth.refreshSession).toHaveBeenCalledTimes(1);
});
