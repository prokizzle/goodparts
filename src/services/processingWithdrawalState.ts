export type WithdrawalScope = 'collection' | 'optional_sharing';

export interface ProcessingWithdrawal {
  scope: WithdrawalScope;
  requestedAt: string;
  requestedBy: string;
  effectiveAt: string | null;
  reinstatedAt: string | null;
}

export function activeProcessingWithdrawal(
  rows: readonly ProcessingWithdrawal[],
  scope: WithdrawalScope,
): ProcessingWithdrawal | null {
  return rows.find((row) => row.scope === scope && row.reinstatedAt === null) ?? null;
}

export function withdrawalScopeLabel(scope: WithdrawalScope): string {
  return scope === 'collection' ? 'future collection' : 'optional sharing';
}

export function withdrawalActionLabel(scope: WithdrawalScope, active: boolean): string {
  return active ? `Restore ${withdrawalScopeLabel(scope)}` : `Withdraw ${withdrawalScopeLabel(scope)}`;
}
