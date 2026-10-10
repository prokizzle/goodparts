import * as Sentry from '@sentry/react-native';
import {
  deletableWhileRunning,
  isParkedByWithdrawal,
  isWithdrawalParkable,
  needsWithdrawalAnswer,
} from '../entryDeleteParked';
import { collectionWithdrawnFor } from '../entryDeleteWithdrawal';

const mockActiveProcessingWithdrawals = jest.fn();
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../supabase/journal', () => ({
  activeProcessingWithdrawals: (uid: string | null) => mockActiveProcessingWithdrawals(uid),
}));

function withdrawal(scope: 'collection' | 'optional_sharing', reinstatedAt: string | null = null) {
  return { scope, requestedAt: '2026-10-01T00:00:00Z', requestedBy: 'u1', effectiveAt: null, reinstatedAt };
}

beforeEach(() => jest.clearAllMocks());

describe('isWithdrawalParkable', () => {
  it.each(['received', 'transcribing'])('reads %s as a status a withdrawal can park', (status) => {
    expect(isWithdrawalParkable(status)).toBe(true);
  });

  it.each(['analyzing', 'mapping', 'enriched', 'failed', 'unknown'])('reads %s as not parkable', (status) => {
    expect(isWithdrawalParkable(status)).toBe(false);
  });
});

describe('isParkedByWithdrawal', () => {
  it('is parked only for a parkable status under a collection withdrawal', () => {
    expect(isParkedByWithdrawal('received', true)).toBe(true);
    expect(isParkedByWithdrawal('transcribing', true)).toBe(true);
    expect(isParkedByWithdrawal('received', false)).toBe(false);
    expect(isParkedByWithdrawal('analyzing', true)).toBe(false);
  });
});

// A delete answered 'kept' leaves entries.deleting_at (decision 032). A stamped entry's status is
// frozen, and begin stamps only one that is not in flight, so once no withdrawal stands it is a
// retry of that delete, whatever its status reads.
describe('deletableWhileRunning', () => {
  it('offers a stamped entry once no collection withdrawal stands, at any status', () => {
    expect(deletableWhileRunning('received', { collectionWithdrawn: false, stamped: true })).toBe(true);
    expect(deletableWhileRunning('analyzing', { collectionWithdrawn: false, stamped: true })).toBe(true);
  });

  it('leaves a stamped entry under a withdrawal to the parked rule', () => {
    expect(deletableWhileRunning('analyzing', { collectionWithdrawn: true, stamped: true })).toBe(false);
    expect(deletableWhileRunning('received', { collectionWithdrawn: true, stamped: true })).toBe(true);
  });

  it('keeps the parked rule for an unstamped take, and refuses one nothing parks', () => {
    expect(deletableWhileRunning('received', { collectionWithdrawn: true, stamped: false })).toBe(true);
    expect(deletableWhileRunning('received', { collectionWithdrawn: false, stamped: false })).toBe(false);
    expect(deletableWhileRunning('analyzing', { collectionWithdrawn: false, stamped: false })).toBe(false);
  });
});

describe('needsWithdrawalAnswer', () => {
  it('asks for a parkable status, and for a stamped entry still reading as running', () => {
    expect(needsWithdrawalAnswer('received', false)).toBe(true);
    expect(needsWithdrawalAnswer('analyzing', true)).toBe(true);
  });

  it('does not ask for an unstamped later stage or a settled entry', () => {
    expect(needsWithdrawalAnswer('analyzing', false)).toBe(false);
    expect(needsWithdrawalAnswer('enriched', true)).toBe(false);
  });
});

describe('collectionWithdrawnFor', () => {
  it('is true while a collection withdrawal stands for the account', async () => {
    mockActiveProcessingWithdrawals.mockResolvedValue([withdrawal('collection')]);
    await expect(collectionWithdrawnFor('u1')).resolves.toBe(true);
    expect(mockActiveProcessingWithdrawals).toHaveBeenCalledWith('u1');
  });

  it('is false with only an optional-sharing withdrawal, or none', async () => {
    mockActiveProcessingWithdrawals.mockResolvedValue([withdrawal('optional_sharing')]);
    await expect(collectionWithdrawnFor('u1')).resolves.toBe(false);
    mockActiveProcessingWithdrawals.mockResolvedValue([]);
    await expect(collectionWithdrawnFor('u1')).resolves.toBe(false);
  });

  it('is false with no account, without asking', async () => {
    await expect(collectionWithdrawnFor(null)).resolves.toBe(false);
    expect(mockActiveProcessingWithdrawals).not.toHaveBeenCalled();
  });

  it('reads an unreadable withdrawal as none and reports it, so the action stays hidden', async () => {
    const error = new Error('offline');
    mockActiveProcessingWithdrawals.mockRejectedValue(error);
    await expect(collectionWithdrawnFor('u1')).resolves.toBe(false);
    expect(Sentry.captureException).toHaveBeenCalledWith(error, { tags: { flow: 'entryDeleteParkedCheck' } });
  });
});
