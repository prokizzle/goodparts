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

let mockUseSupabase = true;
jest.mock('../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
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

import type { ObservableClaimFailure, PendingClaimOutcome } from '../../services/mergeClaimOutcome';
import { mergeClaimFailureWarning } from '../../services/anonymousDataGuard';

const mockRun = jest.fn(async () => 'nothing-owed');
const mockScheduleAfter = jest.fn();
const mockCancel = jest.fn();
let mockOnClaimNotice: ((reason: ObservableClaimFailure) => void) | undefined;

jest.mock('../../services/mergeClaimRetry', () => {
  const actual = jest.requireActual('../../services/mergeClaimRetry');
  return {
    ...actual,
    createMergeClaimRetry: jest.fn((deps: { onClaimNotice?: (reason: ObservableClaimFailure) => void }) => {
      mockOnClaimNotice = deps.onClaimNotice;
      return {
        run: async () => mockRun(),
        scheduleAfter: (outcome: PendingClaimOutcome, uid: string, loadLanded: boolean) =>
          mockScheduleAfter(outcome, uid, loadLanded),
        cancel: () => mockCancel(),
      };
    }),
  };
});

import { useJournalStore } from '../journalStore';
import { markAsked, readLastAskedAt } from '../../services/recallAskClock';

const mockConfig = jest.requireMock('../../supabase/config') as { ensureSupabaseAuth: jest.Mock };
const mockAuth = jest.requireMock('../../supabase/auth') as { redeemPendingMergeClaim: jest.Mock };

const noticeNow = () => (useJournalStore.getState() as any).pendingMergeFailureNotice;

describe('pending merge failure notice', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseSupabase = true;
    mockConfig.ensureSupabaseAuth.mockResolvedValue('user-b');
    mockAuth.redeemPendingMergeClaim.mockResolvedValue({ kind: 'none' });
    useJournalStore.setState({ uid: 'user-b', isAuthenticated: true } as any);
    useJournalStore.setState({
      pendingMergeFailureNotice: null,
      pendingMergeFailureNoticeQueue: [],
      error: null,
      loadAll: jest.fn(async () => {}),
      maybeSeedOnboardingPrompts: jest.fn(async () => {}),
    } as any);
  });

  it.each<ObservableClaimFailure>(['claim_not_found', 'not_anonymous'])(
    'publishes the %s notice, with its copy, when the retry says it is due',
    (reason) => {
      mockOnClaimNotice!(reason);

      expect(noticeNow()).toEqual({ reason, ...mergeClaimFailureWarning(reason) });
    },
  );

  it('runs the one retry for a foreground trigger', async () => {
    await useJournalStore.getState().retryPendingMerge();

    expect(mockRun).toHaveBeenCalledTimes(1);
  });

  it('hands a bootstrap claim_not_found to the retry before and after the load, and sets no notice itself', async () => {
    const claim: PendingClaimOutcome = { kind: 'spent', reason: 'claim_not_found' };
    mockAuth.redeemPendingMergeClaim.mockResolvedValue(claim);

    await useJournalStore.getState().initialize();

    expect(mockScheduleAfter.mock.calls).toEqual([
      [claim, 'user-b', false],
      [claim, 'user-b', true],
    ]);
    // The same object both times, which is how the retry tells the second hand-over from a new claim.
    expect(mockScheduleAfter.mock.calls[0][0]).toBe(claim);
    expect(mockScheduleAfter.mock.calls[1][0]).toBe(claim);
    expect(noticeNow()).toBeNull();
  });

  it('hands a failed bootstrap load over as not landed', async () => {
    const claim: PendingClaimOutcome = { kind: 'spent', reason: 'claim_not_found' };
    mockAuth.redeemPendingMergeClaim.mockResolvedValue(claim);
    useJournalStore.setState({
      loadAll: jest.fn(async () => useJournalStore.setState({ error: 'offline' } as any)),
    } as any);

    await useJournalStore.getState().initialize();

    expect(mockScheduleAfter.mock.calls).toEqual([
      [claim, 'user-b', false],
      [claim, 'user-b', false],
    ]);
    expect(noticeNow()).toBeNull();
  });

  it('hands a bootstrap not_anonymous to the retry before and after the load, and sets no notice itself', async () => {
    // Before, so a load that never settles cannot hold back a notice due at once.
    const claim: PendingClaimOutcome = { kind: 'spent', reason: 'not_anonymous' };
    mockAuth.redeemPendingMergeClaim.mockResolvedValue(claim);

    await useJournalStore.getState().initialize();

    expect(mockScheduleAfter.mock.calls).toEqual([
      [claim, 'user-b', false],
      [claim, 'user-b', true],
    ]);
    expect(mockScheduleAfter.mock.calls[0][0]).toBe(claim);
    expect(mockScheduleAfter.mock.calls[1][0]).toBe(claim);
    expect(noticeNow()).toBeNull();
  });

  it.each<PendingClaimOutcome>([
    { kind: 'none' },
    { kind: 'busy' },
    { kind: 'kept', reason: 'error' },
    { kind: 'spent', reason: 'cannot_claim_self' },
  ])('hands a bootstrap %o over only after the load', async (claim) => {
    mockAuth.redeemPendingMergeClaim.mockResolvedValue(claim);

    await useJournalStore.getState().initialize();

    expect(mockScheduleAfter.mock.calls).toEqual([[claim, 'user-b', true]]);
  });

  it('hands nothing over when bootstrap went stale during claim redemption', async () => {
    mockAuth.redeemPendingMergeClaim.mockImplementationOnce(async () => {
      useJournalStore.setState((state) => ({ sessionEpoch: state.sessionEpoch + 1 }));
      return { kind: 'spent', reason: 'not_anonymous' };
    });
    // The restarted bootstrap finds nothing pending.
    mockAuth.redeemPendingMergeClaim.mockResolvedValue({ kind: 'none' });

    await useJournalStore.getState().initialize();

    expect(mockScheduleAfter).not.toHaveBeenCalledWith(
      { kind: 'spent', reason: 'not_anonymous' },
      expect.anything(),
      expect.anything(),
    );
    expect(noticeNow()).toBeNull();
  });

  it('clears the notice when dismissed', () => {
    mockOnClaimNotice!('claim_not_found');

    useJournalStore.getState().dismissPendingMergeFailureNotice();

    expect(noticeNow()).toBeNull();
  });

  it('queues multiple notices until the presenter dismisses each one', () => {
    mockOnClaimNotice!('claim_not_found');
    mockOnClaimNotice!('not_anonymous');

    expect(noticeNow()).toEqual({ reason: 'claim_not_found', ...mergeClaimFailureWarning('claim_not_found') });
    useJournalStore.getState().dismissPendingMergeFailureNotice();
    expect(noticeNow()).toEqual({ reason: 'not_anonymous', ...mergeClaimFailureWarning('not_anonymous') });
    useJournalStore.getState().dismissPendingMergeFailureNotice();
    expect(noticeNow()).toBeNull();
  });

  it('clears the notice with the rest of the account-scoped state', () => {
    mockOnClaimNotice!('not_anonymous');

    useJournalStore.getState().clearAccountScopedState();

    expect(noticeNow()).toBeNull();
  });

  // GOO-788: the recall cooldown's last ask is account memory too.
  it('forgets the last recall ask with the rest of the account-scoped state', () => {
    markAsked(1_000);

    useJournalStore.getState().clearAccountScopedState();

    expect(readLastAskedAt()).toBeNull();
  });
});
