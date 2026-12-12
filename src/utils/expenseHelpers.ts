import { BankAccount, Category } from '../types/finance';

export const EXPENSE_PAYMENT_METHODS = ['Cash', 'UPI', 'Bank Account'] as const;
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];

export const CATEGORY_COLOR_PALETTE: string[] = [
  '#EF4444',
  '#F59E0B',
  '#10B981',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#14B8A6',
  '#6366F1',
  '#F97316',
  '#64748B',
];

export function isCashPaymentMethod(method?: string | null): boolean {
  return String(method || '').trim().toLowerCase() === 'cash';
}

export function isStandardExpensePaymentMethod(
  method?: string | null
): method is ExpensePaymentMethod {
  return method === 'Cash' || method === 'UPI' || method === 'Bank Account';
}

export function isCashAccount(account?: Partial<BankAccount> | null): boolean {
  if (!account) return false;
  return account.id === 'acc-cash' || account.accountType === 'cash';
}

export function getCashAccount(bankAccounts: BankAccount[] = []): BankAccount | undefined {
  return bankAccounts.find((b) => isCashAccount(b));
}

export function getRegisteredBankAccounts(bankAccounts: BankAccount[] = []): BankAccount[] {
  return bankAccounts.filter((b) => !isCashAccount(b));
}

/**
 * Resolves the safe account for an expense payment method:
 * - Cash -> always binds strictly to the Cash account (never a bank account)
 * - UPI / Bank Account (or legacy card/transfer methods) -> binds strictly to a registered bank account
 */
export function resolveAccountForExpense(
  bankAccounts: BankAccount[] = [],
  paymentMethod?: string | null,
  preferredBankAccountId?: string | null
): BankAccount | undefined {
  if (isCashPaymentMethod(paymentMethod)) {
    return getCashAccount(bankAccounts);
  }

  const nonCashBanks = getRegisteredBankAccounts(bankAccounts);
  if (preferredBankAccountId) {
    const matchedNonCash = nonCashBanks.find((b) => b.id === preferredBankAccountId);
    if (matchedNonCash) return matchedNonCash;
  }

  if (nonCashBanks.length > 0) {
    return nonCashBanks[0];
  }

  return bankAccounts[0];
}

export function resolveAccountIdForExpense(
  bankAccounts: BankAccount[] = [],
  paymentMethod?: string | null,
  preferredBankAccountId?: string | null
): string {
  if (isCashPaymentMethod(paymentMethod)) {
    return getCashAccount(bankAccounts)?.id || 'acc-cash';
  }
  const resolved = resolveAccountForExpense(bankAccounts, paymentMethod, preferredBankAccountId);
  return resolved?.id || preferredBankAccountId || 'acc-sbi';
}

export function getEnabledCategories(categories: Category[] = []): Category[] {
  return categories.filter((c) => c.isEnabled !== false && !c.archived);
}

export const INCOME_SOURCE_OPTIONS: string[] = [
  'Salary',
  'Daily wages',
  'Business income',
  'Rental income',
  'Agricultural income',
  'Pension',
  'Freelancing',
  'Interest',
  'Other income',
  'My salary',
  "Mother's salary",
  'Additional credits',
];
