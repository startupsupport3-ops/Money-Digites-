import { BankAccount } from '../types/finance';

export interface OverdraftCheckResult {
  requiresConfirmation: boolean;
  accountId: string;
  accountName: string;
  currentBalance: number;
  requestedOutflow: number;
  shortfall: number;
  projectedBalance: number;
  allowOverdraft: boolean;
}

/**
 * Checks whether an outgoing payment exceeds the selected account's available balance
 * when overdraft is disabled on that account. Pure helper — never modifies any balances.
 */
export function evaluateAccountShortfall(
  accounts: BankAccount[] | undefined,
  accountId: string | undefined,
  requestedOutflow: number,
  options?: { priorDeductedAmount?: number }
): OverdraftCheckResult | null {
  if (!accountId || !Number.isFinite(requestedOutflow) || requestedOutflow <= 0) {
    return null;
  }
  const account = (accounts || []).find((a) => a.id === accountId);
  if (!account) return null;

  const prior = Number(options?.priorDeductedAmount || 0);
  const effectiveAvailable = Number(account.currentBalance || 0) + prior;
  const projectedBalance = effectiveAvailable - requestedOutflow;
  const allowOverdraft = Boolean(account.allowOverdraft);

  if (projectedBalance >= 0 || allowOverdraft) {
    return null;
  }

  return {
    requiresConfirmation: true,
    accountId: account.id,
    accountName: account.name,
    currentBalance: effectiveAvailable,
    requestedOutflow,
    shortfall: Math.abs(projectedBalance),
    projectedBalance,
    allowOverdraft,
  };
}
