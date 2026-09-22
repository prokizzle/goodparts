import {
  activeProcessingWithdrawal,
  withdrawalActionLabel,
  withdrawalScopeLabel,
  type ProcessingWithdrawal,
} from '../processingWithdrawalState';

const row = (scope: ProcessingWithdrawal['scope'], reinstatedAt: string | null = null): ProcessingWithdrawal => ({
  scope,
  requestedAt: '2026-09-22T00:00:00Z',
  requestedBy: 'account_holder',
  effectiveAt: '2026-09-22T00:00:00Z',
  reinstatedAt,
});

describe('processing withdrawal state', () => {
  it('returns only an active withdrawal for the requested scope', () => {
    expect(activeProcessingWithdrawal([row('optional_sharing'), row('collection')], 'collection')).toEqual(row('collection'));
    expect(activeProcessingWithdrawal([row('collection', '2026-09-22T01:00:00Z')], 'collection')).toBeNull();
  });

  it('keeps collection and sharing copy distinct', () => {
    expect(withdrawalScopeLabel('collection')).toBe('future collection');
    expect(withdrawalScopeLabel('optional_sharing')).toBe('optional sharing');
    expect(withdrawalActionLabel('collection', false)).toBe('Withdraw future collection');
    expect(withdrawalActionLabel('optional_sharing', true)).toBe('Restore optional sharing');
  });
});
