/**
 * The spent-claim notice end to end through the store and the real retry (GOO-524 review): the
 * store's bootstrap and foreground trigger, `createMergeClaimRetry` unmocked, and the redeem and
 * load faked at their edges.
 */
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), addBreadcrumb: jest.fn() }));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(() => 'col'),
  query: jest.fn(() => 'query'),
  orderBy: jest.fn(() => 'orderBy'),
  limit: jest.fn(() => 'limit'),
  getDocs: jest.fn(),
  getDoc: jest.fn(),
  addDoc: jest.fn(),
  Timestamp: { fromDate: jest.fn() },
  doc: jest.fn(() => 'doc'),
  onSnapshot: jest.fn(),
  updateDoc: jest.fn(),
}));
jest.mock('../../firebase/config', () => ({ db: {}, ensureAuthenticated: jest.fn(), abandonFirebaseAuth: jest.fn() }));
jest.mock('../../supabase/config', () => ({
  USE_SUPABASE: true,
  ensureSupabaseAuth: jest.fn(),
  abandonSupabaseBootstrap: jest.fn(),
  supabase: { auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } },
}));
jest.mock('../../supabase/auth', () => ({ redeemPendingMergeClaim: jest.fn() }));
jest.mock('../../supabase/ensureBoundOnLaunch', () => ({ ensureBoundOnLaunch: jest.fn(async () => 'no-session') }));
jest.mock('../../supabase/journal', () => ({}));
jest.mock('../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  saveOnboardingProfile: jest.fn(),
}));

import { mergeClaimFailureWarning } from '../../services/anonymousDataGuard';
import { MERGE_RETRY_FOLLOW_UP_DELAYS_MS } from '../../services/mergeClaimRetry';
import { useJournalStore } from '../journalStore';

const mockConfig = jest.requireMock('../../supabase/config') as { ensureSupabaseAuth: jest.Mock };
const mockAuth = jest.requireMock('../../supabase/auth') as { redeemPendingMergeClaim: jest.Mock };

const noticeNow = () => useJournalStore.getState().pendingMergeFailureNotice;
const claimNotFoundNotice = {
  reason: 'claim_not_found',
  ...mergeClaimFailureWarning('claim_not_found'),
};

const notAnonymousNotice = {
  reason: 'not_anonymous',
  ...mergeClaimFailureWarning('not_anonymous'),
};

/** A loadAll that fails its first `failures` calls, recording the failure as the real one does. */
function loadAllFailing(failures: number) {
  let calls = 0;
  return jest.fn(async () => {
    calls += 1;
    useJournalStore.setState({ error: calls <= failures ? 'offline' : null } as never);
  });
}

/** A loadAll that stays in flight until `land` is called, and then succeeds. */
function loadAllHeld() {
  let land: () => void = () => {};
  const loadAll = jest.fn(
    () =>
      new Promise<void>((resolve) => {
        land = () => {
          useJournalStore.setState({ error: null } as never);
          resolve();
        };
      }),
  );
  return { loadAll, land: () => land() };
}

/** Lets pending promise callbacks run until `done` holds, or fails the test. */
async function flushUntil(done: () => boolean) {
  for (let i = 0; i < 100 && !done(); i += 1) await Promise.resolve();
  expect(done()).toBe(true);
}

describe('pending merge failure notice, through the real retry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConfig.ensureSupabaseAuth.mockResolvedValue('user-b');
    mockAuth.redeemPendingMergeClaim.mockResolvedValue({ kind: 'none' });
    useJournalStore.setState({
      uid: 'user-b',
      isAuthenticated: true,
      pendingMergeFailureNotice: null,
      pendingMergeFailureNoticeQueue: [],
      error: null,
      loadAll: loadAllFailing(0),
      maybeSeedOnboardingPrompts: jest.fn(async () => {}),
    } as never);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows a bootstrap claim_not_found once its load lands, rather than dropping it', async () => {
    mockAuth.redeemPendingMergeClaim.mockResolvedValueOnce({ kind: 'spent', reason: 'claim_not_found' });

    await useJournalStore.getState().initialize();

    expect(noticeNow()).toEqual(claimNotFoundNotice);
  });

  it('notifies the caller when bootstrap completes a deferred account claim', async () => {
    mockAuth.redeemPendingMergeClaim.mockResolvedValueOnce({ kind: 'merged' });
    const onAnonymousClaimed = jest.fn().mockResolvedValue(undefined);

    await useJournalStore.getState().initialize({ onAnonymousClaimed });

    expect(onAnonymousClaimed).toHaveBeenCalledWith('user-b');
  });

  it('skips the purchase callback when the session changes after claim redemption', async () => {
    let resolveClaim!: (value: { kind: 'merged' }) => void;
    mockAuth.redeemPendingMergeClaim.mockReturnValueOnce(
      new Promise<{ kind: 'merged' }>((resolve) => { resolveClaim = resolve; }),
    ).mockResolvedValueOnce({ kind: 'none' });
    const onAnonymousClaimed = jest.fn();
    const bootstrap = useJournalStore.getState().initialize({ onAnonymousClaimed });
    await flushUntil(() => typeof resolveClaim === 'function');

    useJournalStore.setState((state) => ({ sessionEpoch: state.sessionEpoch + 1 }));
    resolveClaim({ kind: 'merged' });
    await bootstrap;

    expect(onAnonymousClaimed).not.toHaveBeenCalled();
  });

  it('waits for the reload a failed bootstrap load still owes, then shows the notice once', async () => {
    jest.useFakeTimers();
    mockAuth.redeemPendingMergeClaim.mockResolvedValueOnce({ kind: 'spent', reason: 'claim_not_found' });
    useJournalStore.setState({ loadAll: loadAllFailing(1) } as never);

    await useJournalStore.getState().initialize();
    // A follow-up is still going to reload: saying anything now could be contradicted by it.
    expect(noticeNow()).toBeNull();

    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[0]);
    expect(noticeNow()).toEqual(claimNotFoundNotice);

    useJournalStore.getState().dismissPendingMergeFailureNotice();
    await jest.advanceTimersByTimeAsync(MERGE_RETRY_FOLLOW_UP_DELAYS_MS[1]);
    await useJournalStore.getState().retryPendingMerge();
    expect(noticeNow()).toBeNull();
  });

  it('stays silent for a claim_not_found proven consumed, whose rows the load put on screen', async () => {
    // A deferred sign-in's re-bootstrap finishing a merge whose response was lost (GOO-523).
    mockAuth.redeemPendingMergeClaim.mockResolvedValueOnce({
      kind: 'spent',
      reason: 'claim_not_found',
      consumed: true,
    });

    const onAnonymousClaimed = jest.fn().mockResolvedValue(undefined);
    await useJournalStore.getState().initialize({ onAnonymousClaimed });

    expect(noticeNow()).toBeNull();
    expect(onAnonymousClaimed).toHaveBeenCalledWith('user-b');
  });

  it('shows a bootstrap not_anonymous while its load never settles', async () => {
    // loadAll has no deadline. A notice due at once must not wait on it.
    mockAuth.redeemPendingMergeClaim.mockResolvedValueOnce({ kind: 'spent', reason: 'not_anonymous' });
    const held = loadAllHeld();
    useJournalStore.setState({ loadAll: held.loadAll } as never);

    void useJournalStore.getState().initialize();
    await flushUntil(() => held.loadAll.mock.calls.length === 1);

    expect(noticeNow()).toEqual(notAnonymousNotice);
  });

  it('shows a bootstrap not_anonymous once when its held load lands later', async () => {
    mockAuth.redeemPendingMergeClaim.mockResolvedValueOnce({ kind: 'spent', reason: 'not_anonymous' });
    const held = loadAllHeld();
    useJournalStore.setState({ loadAll: held.loadAll } as never);

    const bootstrap = useJournalStore.getState().initialize();
    await flushUntil(() => held.loadAll.mock.calls.length === 1);
    expect(noticeNow()).toEqual(notAnonymousNotice);
    useJournalStore.getState().dismissPendingMergeFailureNotice();

    // The hand-over after the load is the same outcome again, and says nothing new.
    held.land();
    await bootstrap;

    expect(noticeNow()).toBeNull();
  });

  it('shows a foreground claim_not_found whose reload lands', async () => {
    mockAuth.redeemPendingMergeClaim.mockResolvedValueOnce({ kind: 'spent', reason: 'claim_not_found' });

    await useJournalStore.getState().retryPendingMerge();

    expect(noticeNow()).toEqual(claimNotFoundNotice);
  });
});
