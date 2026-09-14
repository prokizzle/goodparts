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
jest.mock('../../firebase/config', () => ({ db: {}, ensureAuthenticated: jest.fn() }));

let mockUseSupabase = true;
jest.mock('../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
  ensureSupabaseAuth: jest.fn(),
  supabase: { auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } },
}));
jest.mock('../../supabase/auth', () => ({ redeemPendingMergeClaim: jest.fn() }));
jest.mock('../../supabase/journal', () => ({}));
jest.mock('../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  saveOnboardingProfile: jest.fn(),
}));

import type { PendingClaimOutcome } from '../../services/mergeClaimOutcome';

let nextOutcome: PendingClaimOutcome | null = null;
let nextLoadLanded: boolean | null = null;
const mockRun = jest.fn(async () => {
  if (nextOutcome) mockOnOutcome?.(nextOutcome, nextLoadLanded);
  return 'nothing-owed';
});
const mockScheduleAfter = jest.fn();
const mockCancel = jest.fn();
let mockOnOutcome: ((outcome: PendingClaimOutcome, loadLanded: boolean | null) => void) | undefined;

jest.mock('../../services/mergeClaimRetry', () => {
  const actual = jest.requireActual('../../services/mergeClaimRetry');
  return {
    ...actual,
    createMergeClaimRetry: jest.fn(
      (deps: { onOutcome?: (outcome: PendingClaimOutcome, loadLanded: boolean | null) => void }) => {
      mockOnOutcome = deps.onOutcome;
      return {
        run: async () => mockRun(),
        scheduleAfter: (outcome: PendingClaimOutcome, uid: string, loadLanded: boolean) =>
          mockScheduleAfter(outcome, uid, loadLanded),
        cancel: () => mockCancel(),
      };
      },
    ),
  };
});

import { useJournalStore } from '../journalStore';

const mockConfig = jest.requireMock('../../supabase/config') as { ensureSupabaseAuth: jest.Mock };
const mockAuth = jest.requireMock('../../supabase/auth') as { redeemPendingMergeClaim: jest.Mock };

describe('pending merge failure notice', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseSupabase = true;
    nextOutcome = null;
    nextLoadLanded = null;
    mockConfig.ensureSupabaseAuth.mockResolvedValue('user-b');
    mockAuth.redeemPendingMergeClaim.mockResolvedValue({ kind: 'none' });
    useJournalStore.setState({ uid: 'user-b', isAuthenticated: true } as any);
    useJournalStore.setState({
      pendingMergeFailureNotice: null,
      loadAll: jest.fn(async () => {}),
      maybeSeedOnboardingPrompts: jest.fn(async () => {}),
    } as any);
  });

  it('stores a one-shot notice for not_anonymous', async () => {
    nextOutcome = { kind: 'spent', reason: 'not_anonymous' };

    await useJournalStore.getState().retryPendingMerge();

    expect(mockRun).toHaveBeenCalledTimes(1);
    expect((useJournalStore.getState() as any).pendingMergeFailureNotice).toMatchObject({
      reason: 'not_anonymous',
      title: expect.any(String),
    });
    expect((useJournalStore.getState() as any).pendingMergeFailureNotice.message).not.toMatch(/keep trying/i);
  });

  it('stores a claim_not_found notice only when the owed reload did not land', async () => {
    nextOutcome = { kind: 'spent', reason: 'claim_not_found' };
    nextLoadLanded = false;

    await useJournalStore.getState().retryPendingMerge();

    expect((useJournalStore.getState() as any).pendingMergeFailureNotice).toMatchObject({
      reason: 'claim_not_found',
    });
  });

  it('stays silent for claim_not_found when the owed reload landed', async () => {
    nextOutcome = { kind: 'spent', reason: 'claim_not_found' };
    nextLoadLanded = true;

    await useJournalStore.getState().retryPendingMerge();

    expect((useJournalStore.getState() as any).pendingMergeFailureNotice).toBeNull();
  });

  it('stays silent when the spent code is cannot_claim_self', async () => {
    nextOutcome = { kind: 'spent', reason: 'cannot_claim_self' };

    await useJournalStore.getState().retryPendingMerge();

    expect((useJournalStore.getState() as any).pendingMergeFailureNotice).toBeNull();
  });

  it('stores the same notice when bootstrap spends a pending claim', async () => {
    mockAuth.redeemPendingMergeClaim.mockResolvedValue({ kind: 'spent', reason: 'not_anonymous' });

    await useJournalStore.getState().initialize();

    expect(mockAuth.redeemPendingMergeClaim).toHaveBeenCalled();
    expect((useJournalStore.getState() as any).pendingMergeFailureNotice).toMatchObject({
      reason: 'not_anonymous',
    });
  });

  it('stays silent when bootstrap gets claim_not_found and its reload lands', async () => {
    mockAuth.redeemPendingMergeClaim.mockResolvedValue({ kind: 'spent', reason: 'claim_not_found' });

    await useJournalStore.getState().initialize();

    expect((useJournalStore.getState() as any).pendingMergeFailureNotice).toBeNull();
  });

  it('stays silent when bootstrap went stale during claim redemption', async () => {
    mockAuth.redeemPendingMergeClaim.mockImplementationOnce(async () => {
      useJournalStore.setState((state) => ({ sessionEpoch: state.sessionEpoch + 1 }));
      return { kind: 'spent', reason: 'not_anonymous' };
    });

    await useJournalStore.getState().initialize();

    expect((useJournalStore.getState() as any).pendingMergeFailureNotice).toBeNull();
  });

  it('clears the notice when dismissed', () => {
    useJournalStore.setState({
      pendingMergeFailureNotice: {
        reason: 'claim_not_found',
        title: 'Earlier entries need help',
        message: 'Your earlier entries could not be moved.',
      },
    } as any);

    (useJournalStore.getState() as any).dismissPendingMergeFailureNotice();

    expect((useJournalStore.getState() as any).pendingMergeFailureNotice).toBeNull();
  });
});
