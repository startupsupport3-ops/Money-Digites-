import {
  FamilyFinanceDB,
  ExpenseRecord,
  IncomeRecord,
  BusinessRecord,
  MoneyGivenRecord,
  SavingsGoal,
  LoanRecord,
  RentalHouse,
  RentalMonthlySnapshot,
  BankAccount,
} from '../types/finance';
import { computeRawAccountFlows } from './migrations';
import { isChittiBankDebitEntry } from './chittiFinance';

/**
 * Format number into Indian Rupee (INR) representation with ₹
 * Examples: 18500 -> ₹18,500 | 100000 -> ₹1,00,000 | 10000000 -> ₹1,00,00,000
 */
export function formatINR(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || isNaN(amount)) {
    return '₹0';
  }
  const isNegative = amount < 0;
  const absVal = Math.round(Math.abs(amount));
  const formatted = new Intl.NumberFormat('en-IN').format(absVal);
  return `${isNegative ? '-' : ''}₹${formatted}`;
}

/**
 * Calculate net settlement for business platforms:
 * Net settlement = Gross revenue − applicable deductions
 */
export function calculateNetSettlement(
  grossSales: number,
  platformCommission: number,
  otherExpenses: number = 0
): number {
  const gross = Math.max(0, grossSales || 0);
  const commission = Math.max(0, platformCommission || 0);
  const other = Math.max(0, otherExpenses || 0);
  return Math.max(0, gross - commission - other);
}

/**
 * Calculate business profit:
 * Business profit = Business revenue − business expenses
 */
export function calculateBusinessProfit(
  businessRevenue: number,
  businessExpenses: number
): number {
  return (businessRevenue || 0) - (businessExpenses || 0);
}

/**
 * Calculate outstanding money given to someone:
 * Outstanding amount = Amount given − Amount returned
 * Repayment percentage = Amount returned ÷ Amount given × 100
 */
export function calculateOutstandingMoney(
  amountGiven: number,
  amountReturned: number
): {
  remaining: number;
  percentage: number;
  status: 'pending' | 'partial' | 'returned';
} {
  const given = Math.max(0, amountGiven || 0);
  const returned = Math.max(0, amountReturned || 0);
  const remaining = Math.max(0, given - returned);

  let percentage = 0;
  if (given > 0) {
    percentage = Math.min(100, Math.round((returned / given) * 100));
  } else if (returned > 0) {
    percentage = 100;
  }

  let status: 'pending' | 'partial' | 'returned' = 'pending';
  if (remaining === 0 && given > 0) {
    status = 'returned';
  } else if (returned > 0) {
    status = 'partial';
  }

  return { remaining, percentage, status };
}

/**
 * Calculate savings goal progress percentage and remaining amount
 */
export function calculateSavingsProgress(
  currentAmount: number,
  targetAmount: number
): { percentage: number; remaining: number } {
  const current = Math.max(0, currentAmount || 0);
  const target = Math.max(0, targetAmount || 0);
  const remaining = Math.max(0, target - current);
  const percentage = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 100;
  return { percentage, remaining };
}

/**
 * Calculate loan repayment progress
 */
export function calculateLoanProgress(
  originalAmount: number,
  amountPaid: number
): { percentagePaid: number; remainingBalance: number } {
  const original = Math.max(0, originalAmount || 0);
  const paid = Math.max(0, amountPaid || 0);
  const remainingBalance = Math.max(0, original - paid);
  const percentagePaid =
    original > 0 ? Math.min(100, Math.round((paid / original) * 100)) : 100;
  return { percentagePaid, remainingBalance };
}

/**
 * Filter records that have a date field formatted as YYYY-MM-DD by a given YYYY-MM
 */
export function filterByMonth<T extends { date: string }>(
  records: T[],
  yearMonth: string
): T[] {
  if (!yearMonth) return records;
  return records.filter((r) => r.date && r.date.startsWith(yearMonth));
}

/**
 * Filter records that have a date field formatted as YYYY-MM-DD by an exact YYYY-MM-DD
 */
export function filterByDate<T extends { date: string }>(
  records: T[],
  dateStr: string | null | undefined
): T[] {
  if (!dateStr) return records;
  return records.filter((r) => r.date === dateStr);
}

/**
 * Separate Daily variable expenses vs Monthly fixed/bill expenses cleanly without double counting.
 */
export function calculateDateAndMonthExpenseTotals(
  expenses: ExpenseRecord[],
  selectedMonth: string,
  selectedDate: string | null
): {
  monthTotal: number;
  monthDailyTotal: number;
  monthFixedTotal: number;
  monthPaidTotal: number;
  monthPendingTotal: number;
  dateTotal: number;
  dateDailyTotal: number;
  dateFixedTotal: number;
  dateRecords: ExpenseRecord[];
  monthRecords: ExpenseRecord[];
} {
  const monthRecords = filterByMonth(expenses || [], selectedMonth);
  const dateRecords = selectedDate ? filterByDate(expenses || [], selectedDate) : [];

  let monthTotal = 0;
  let monthDailyTotal = 0;
  let monthFixedTotal = 0;
  let monthPaidTotal = 0;
  let monthPendingTotal = 0;

  for (const e of monthRecords) {
    const amt = Number(e.amount || 0);
    monthTotal += amt;
    if (e.isFixed || e.expenseScope === 'monthly') {
      monthFixedTotal += amt;
    } else {
      monthDailyTotal += amt;
    }
    if (e.paymentStatus === 'paid') {
      monthPaidTotal += amt;
    } else {
      monthPendingTotal += amt;
    }
  }

  let dateTotal = 0;
  let dateDailyTotal = 0;
  let dateFixedTotal = 0;

  for (const e of dateRecords) {
    const amt = Number(e.amount || 0);
    dateTotal += amt;
    if (e.isFixed || e.expenseScope === 'monthly') {
      dateFixedTotal += amt;
    } else {
      dateDailyTotal += amt;
    }
  }

  return {
    monthTotal,
    monthDailyTotal,
    monthFixedTotal,
    monthPaidTotal,
    monthPendingTotal,
    dateTotal,
    dateDailyTotal,
    dateFixedTotal,
    dateRecords,
    monthRecords,
  };
}

export interface AccountLedgerTransaction {
  id: string;
  date: string;
  type: 'credit' | 'debit';
  module: string;
  title: string;
  amount: number;
  paymentMethod?: string;
}

/**
 * Full transparent ledger summary for a bank or cash account:
 * Calculated Balance = Opening Balance + Total Credits - Total Expenses/Debits
 */
export function calculateAccountLedgerSummary(
  db: FamilyFinanceDB,
  accountId: string
): {
  account: BankAccount | null;
  openingBalance: number;
  totalCredits: number;
  totalDebits: number;
  calculatedBalance: number;
  currentBalance: number;
  transactions: AccountLedgerTransaction[];
} {
  const account = (db.bankAccounts || []).find((a) => a.id === accountId) || null;
  const openingBalance = Number(account?.openingBalance ?? 0);
  const { credits: totalCredits, debits: totalDebits } = computeRawAccountFlows(db, accountId);
  const calculatedBalance = openingBalance + totalCredits - totalDebits;
  const currentBalance = Number(account?.currentBalance ?? calculatedBalance);

  const transactions: AccountLedgerTransaction[] = [];

  for (const inc of db.incomes || []) {
    if (inc.bankAccountId === accountId && inc.incomeStatus !== 'expected') {
      transactions.push({
        id: inc.id,
        date: inc.date,
        type: 'credit',
        module: 'Income',
        title: `${inc.source}${inc.description ? ` — ${inc.description}` : ''}`,
        amount: Number(inc.amount || 0),
        paymentMethod: inc.paymentMethod,
      });
    }
  }

  for (const exp of db.expenses || []) {
    if (exp.bankAccountId === accountId && exp.paymentStatus === 'paid') {
      transactions.push({
        id: exp.id,
        date: exp.date,
        type: 'debit',
        module: 'Expense',
        title: `${exp.categoryName} (${exp.payee || exp.description || 'Paid'})`,
        amount: Number(exp.amount || 0),
        paymentMethod: exp.paymentMethod,
      });
    }
  }

  for (const tr of db.bankTransfers || []) {
    const amt = Number(tr.amount || 0);
    if (amt <= 0) continue;
    if (tr.toAccountId === accountId) {
      const fromAcc = (db.bankAccounts || []).find((a) => a.id === tr.fromAccountId);
      transactions.push({
        id: `${tr.id}-in`,
        date: tr.date,
        type: 'credit',
        module: 'Bank Transfer',
        title: `Transfer from ${fromAcc?.name || tr.fromAccountId}${tr.notes ? ` — ${tr.notes}` : ''}`,
        amount: amt,
        paymentMethod: tr.paymentMethod || 'Transfer',
      });
    }
    if (tr.fromAccountId === accountId) {
      const toAcc = (db.bankAccounts || []).find((a) => a.id === tr.toAccountId);
      transactions.push({
        id: `${tr.id}-out`,
        date: tr.date,
        type: 'debit',
        module: 'Bank Transfer',
        title: `Transfer to ${toAcc?.name || tr.toAccountId}${tr.notes ? ` — ${tr.notes}` : ''}`,
        amount: amt,
        paymentMethod: tr.paymentMethod || 'Transfer',
      });
    }
  }

  for (const biz of db.businessRecords || []) {
    if (biz.bankAccountId !== accountId) continue;
    if (biz.entryType === 'expense') {
      if (biz.paymentStatus !== 'pending') {
        const paidOut =
          Number(biz.advertisingExpenses || 0) +
          Number(biz.groceryDeductions || 0) +
          Number(biz.otherExpenses || 0) +
          (biz.customFields || [])
            .filter((cf) => cf.type === 'deduction')
            .reduce((s, cf) => s + Number(cf.amount || 0), 0);
        if (paidOut > 0) {
          transactions.push({
            id: biz.id,
            date: biz.date,
            type: 'debit',
            module: 'Business Expense',
            title: `${biz.sourceName}${biz.notes ? ` — ${biz.notes}` : ''}`,
            amount: paidOut,
            paymentMethod: biz.paymentMethod,
          });
        }
      }
    } else if (Number(biz.actualBankReceived || 0) > 0) {
      transactions.push({
        id: biz.id,
        date: biz.settlementDate || biz.date,
        type: 'credit',
        module: 'Business Payout',
        title: `${biz.sourceName}${biz.notes ? ` — ${biz.notes}` : ''}`,
        amount: Number(biz.actualBankReceived || 0),
        paymentMethod: biz.paymentMethod,
      });
    }
  }

  for (const loan of db.loans || []) {
    for (const lp of loan.paymentHistory || []) {
      if (lp.bankAccountId === accountId) {
        transactions.push({
          id: lp.id,
          date: lp.date,
          type: 'debit',
          module: 'Loan EMI',
          title: `${loan.name}${lp.notes ? ` — ${lp.notes}` : ''}`,
          amount: Number(lp.amount || 0),
        });
      }
    }
  }

  for (const chitti of db.chittis || []) {
    for (const cp of chitti.paymentHistory || []) {
      if (isChittiBankDebitEntry(cp) && cp.bankAccountId === accountId) {
        transactions.push({
          id: cp.id,
          date: cp.date,
          type: 'debit',
          module: 'Chitty Payment',
          title: `${chitti.name} (${cp.biddingType === 'double' ? 'Double Bid · 2 Mo' : 'Single Bid · 1 Mo'})${cp.notes ? ` — ${cp.notes}` : ''}`,
          amount: Number(cp.amountPaid || 0),
          paymentMethod: cp.paymentMethod,
        });
      }
    }
  }

  for (const mg of db.moneyGiven || []) {
    const isBorrowed = mg.direction === 'borrowed';
    for (const rh of mg.returnHistory || []) {
      if (rh.bankAccountId === accountId) {
        transactions.push({
          id: rh.id,
          date: rh.date,
          type: isBorrowed ? 'debit' : 'credit',
          module: isBorrowed ? 'Debt Repaid' : 'Money Returned',
          title: isBorrowed ? `Repaid to ${mg.personName}` : `Repayment from ${mg.personName}`,
          amount: Number(rh.amount || 0),
        });
      }
    }
  }

  for (const sav of db.savingsGoals || []) {
    for (const dep of sav.depositHistory || []) {
      if (dep.bankAccountId === accountId && dep.deductFromAccount) {
        transactions.push({
          id: dep.id,
          date: dep.date,
          type: 'debit',
          module: 'Savings Deposit',
          title: `Transfer to ${sav.name}`,
          amount: Number(dep.amount || 0),
        });
      }
    }
  }

  for (const house of db.rentalHouses || []) {
    for (const ph of house.paymentHistory || []) {
      if (ph.bankAccountId === accountId && ph.type === 'bescom' && (ph as any).deductFromAccount) {
        transactions.push({
          id: ph.id,
          date: ph.date,
          type: 'debit',
          module: 'Rental BESCOM',
          title: `${house.name} BESCOM (${house.bescomAccountNumber})`,
          amount: Number(ph.amount || 0),
        });
      }
    }
  }

  for (const rl of db.rentLeaseEntries || []) {
    if (rl.status !== 'pending' && rl.bankAccountId === accountId) {
      const isInflow = rl.entryType === 'rent_received' || rl.entryType === 'lease_received';
      const labelMap = {
        rent_paid: 'Rent Paid',
        rent_received: 'Rent Received',
        lease_paid: 'Lease Paid',
        lease_received: 'Lease Received',
      } as const;
      transactions.push({
        id: rl.id,
        date: rl.date,
        type: isInflow ? 'credit' : 'debit',
        module: labelMap[rl.entryType] || 'Rent & Lease',
        title: `${rl.propertyName}${rl.partyName ? ` · ${rl.partyName}` : ''}${rl.description ? ` — ${rl.description}` : ''}`,
        amount: Number(rl.amount || 0),
        paymentMethod: rl.paymentMethod,
      });
    }
  }

  transactions.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  return {
    account,
    openingBalance,
    totalCredits,
    totalDebits,
    calculatedBalance,
    currentBalance,
    transactions,
  };
}

export interface AvailableBalanceBreakdown {
  totalAvailableBalance: number;
  totalBankBalance: number;
  totalCashBalance: number;
  bankAccounts: BankAccount[];
  cashAccounts: BankAccount[];
}

export function computeAvailableBalanceBreakdown(
  db: FamilyFinanceDB
): AvailableBalanceBreakdown {
  const activeAccounts = (db.bankAccounts || []).filter((a) => a.accountStatus !== 'Inactive');
  const cashAccounts = activeAccounts.filter((a) => a.accountType === 'cash' || a.id === 'acc-cash');
  const bankAccounts = activeAccounts.filter((a) => !(a.accountType === 'cash' || a.id === 'acc-cash'));
  const totalBankBalance = bankAccounts.reduce((s, a) => s + Number(a.currentBalance || 0), 0);
  const totalCashBalance = cashAccounts.reduce((s, a) => s + Number(a.currentBalance || 0), 0);
  return {
    totalAvailableBalance: totalBankBalance + totalCashBalance,
    totalBankBalance,
    totalCashBalance,
    bankAccounts,
    cashAccounts,
  };
}

export interface CashWalletSummary {
  currentCashBalance: number;
  cashIncome: number;
  cashExpenses: number;
  upiExpenses: number;
  cashTransfersIn: number;
  cashTransfersOut: number;
  cashExpenseCount: number;
  upiExpenseCount: number;
  cashIncomeCount: number;
}

export function computeCashWalletSummary(
  db: FamilyFinanceDB,
  fromDate?: string,
  toDate?: string
): CashWalletSummary {
  const activeAccounts = (db.bankAccounts || []).filter((a) => a.accountStatus !== 'Inactive');
  const cashAccounts = activeAccounts.filter((a) => a.accountType === 'cash' || a.id === 'acc-cash');
  const cashIds = new Set(cashAccounts.map((a) => a.id));
  const currentCashBalance = cashAccounts.reduce((s, a) => s + Number(a.currentBalance || 0), 0);

  const inRange = (d?: string) => {
    if (!fromDate || !toDate) return true;
    const day = String(d || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= fromDate && day <= toDate;
  };

  let cashIncome = 0;
  let cashIncomeCount = 0;
  for (const inc of db.incomes || []) {
    if (!inRange(inc.date) || inc.incomeStatus === 'expected') continue;
    const isCash = cashIds.has(inc.bankAccountId) || String(inc.paymentMethod || '').trim().toLowerCase() === 'cash';
    if (isCash) {
      cashIncome += Number(inc.amount || 0);
      cashIncomeCount += 1;
    }
  }

  for (const rl of db.rentLeaseEntries || []) {
    if (!inRange(rl.date) || rl.status === 'pending') continue;
    const isIn = rl.entryType === 'rent_received' || rl.entryType === 'lease_received';
    const isCash = cashIds.has(rl.bankAccountId) || String(rl.paymentMethod || '').trim().toLowerCase() === 'cash';
    if (isIn && isCash) {
      cashIncome += Number(rl.amount || 0);
      cashIncomeCount += 1;
    }
  }

  for (const biz of db.businessRecords || []) {
    if (!inRange(biz.date) || biz.entryType === 'expense') continue;
    const recAmt = Number(biz.actualBankReceived || 0);
    if (recAmt > 0 && cashIds.has(biz.bankAccountId)) {
      cashIncome += recAmt;
      cashIncomeCount += 1;
    }
  }

  let cashExpenses = 0;
  let cashExpenseCount = 0;
  let upiExpenses = 0;
  let upiExpenseCount = 0;

  for (const exp of db.expenses || []) {
    if (!inRange(exp.date)) continue;
    const amt = Number(exp.amount || 0);
    const method = String(exp.paymentMethod || '').trim().toLowerCase();
    if (method === 'cash' || (!method && cashIds.has(exp.bankAccountId))) {
      cashExpenses += amt;
      cashExpenseCount += 1;
    } else if (method === 'upi') {
      upiExpenses += amt;
      upiExpenseCount += 1;
    }
  }

  for (const rl of db.rentLeaseEntries || []) {
    if (!inRange(rl.date) || rl.status === 'pending') continue;
    const isOut = rl.entryType === 'rent_paid' || rl.entryType === 'lease_paid';
    if (!isOut) continue;
    const amt = Number(rl.amount || 0);
    const method = String(rl.paymentMethod || '').trim().toLowerCase();
    if (method === 'cash' || (!method && cashIds.has(rl.bankAccountId))) {
      cashExpenses += amt;
      cashExpenseCount += 1;
    } else if (method === 'upi') {
      upiExpenses += amt;
      upiExpenseCount += 1;
    }
  }

  let cashTransfersIn = 0;
  let cashTransfersOut = 0;
  for (const tr of db.bankTransfers || []) {
    if (!inRange(tr.date)) continue;
    const amt = Number(tr.amount || 0);
    if (cashIds.has(tr.toAccountId)) cashTransfersIn += amt;
    if (cashIds.has(tr.fromAccountId)) cashTransfersOut += amt;
  }

  return {
    currentCashBalance,
    cashIncome,
    cashExpenses,
    upiExpenses,
    cashTransfersIn,
    cashTransfersOut,
    cashExpenseCount,
    upiExpenseCount,
    cashIncomeCount,
  };
}

/**
 * Evaluate Bank Reconciliation strictly:
 * Difference = Actual Bank Balance - Calculated App Balance
 * Matched only when |Difference| < 0.01 (never forces a match).
 */
export function evaluateBankReconciliation(
  calculatedBalance: number,
  actualBalance: number
): {
  calculatedBalance: number;
  actualBalance: number;
  difference: number;
  matched: boolean;
} {
  const calc = Number(calculatedBalance || 0);
  const actual = Number(actualBalance || 0);
  const difference = Math.round((actual - calc) * 100) / 100;
  return {
    calculatedBalance: calc,
    actualBalance: actual,
    difference,
    matched: Math.abs(difference) < 0.01,
  };
}

/**
 * Deterministic Business record field calculator supporting settlement, daily income, and business expense.
 * Zero phantom positive values: when gross & income are 0, netSettlement & pendingPayout are 0.
 */
export function computeBusinessRecordFields(input: Partial<BusinessRecord>): {
  entryType: 'settlement' | 'income' | 'expense';
  grossSales: number;
  otherIncome: number;
  platformCommission: number;
  advertisingExpenses: number;
  groceryDeductions: number;
  otherExpenses: number;
  netSettlement: number;
  actualBankReceived: number;
  pendingPayout: number;
  paymentStatus: 'paid' | 'pending';
} {
  const entryType = input.entryType || 'settlement';
  const grossSales = Math.max(0, Number(input.grossSales || 0));
  const otherIncome = Math.max(0, Number(input.otherIncome || 0));
  const platformCommission = Math.max(0, Number(input.platformCommission || 0));
  const advertisingExpenses = Math.max(0, Number(input.advertisingExpenses || 0));
  const groceryDeductions = Math.max(0, Number(input.groceryDeductions || 0));
  const otherExpenses = Math.max(0, Number(input.otherExpenses || 0));

  const customIncome = (input.customFields || [])
    .filter((f) => f.type === 'income')
    .reduce((s, f) => s + Math.max(0, Number(f.amount || 0)), 0);
  const customDeduction = (input.customFields || [])
    .filter((f) => f.type === 'deduction')
    .reduce((s, f) => s + Math.max(0, Number(f.amount || 0)), 0);

  const totalGross = grossSales + otherIncome + customIncome;
  const totalDeductions =
    platformCommission + advertisingExpenses + groceryDeductions + otherExpenses + customDeduction;

  if (entryType === 'expense') {
    const paymentStatus: 'paid' | 'pending' =
      input.paymentStatus === 'pending' ? 'pending' : 'paid';
    return {
      entryType: 'expense',
      grossSales: 0,
      otherIncome: 0,
      platformCommission,
      advertisingExpenses,
      groceryDeductions,
      otherExpenses,
      netSettlement: 0,
      actualBankReceived: 0,
      pendingPayout: 0,
      paymentStatus,
    };
  }

  const netSettlement = Math.max(0, totalGross - totalDeductions);
  const actualBankReceived =
    input.actualBankReceived !== undefined && input.actualBankReceived !== null
      ? Math.max(0, Number(input.actualBankReceived))
      : netSettlement;
  const pendingPayout = Math.max(0, netSettlement - actualBankReceived);
  const paymentStatus: 'paid' | 'pending' = pendingPayout > 0 ? 'pending' : 'paid';

  return {
    entryType,
    grossSales,
    otherIncome,
    platformCommission,
    advertisingExpenses,
    groceryDeductions,
    otherExpenses,
    netSettlement,
    actualBankReceived,
    pendingPayout,
    paymentStatus,
  };
}

export interface BusinessMetricsSnapshot {
  grossSales: number;
  revenueReceived: number;
  commission: number;
  advertisingExpenses: number;
  groceryDeductions: number;
  otherDeductions: number;
  otherIncome: number;
  actualBankReceived: number;
  pendingSettlement: number;
  netProfit: number;
  recordCount: number;
  records: BusinessRecord[];
  byChannel: Record<
    string,
    {
      gross: number;
      commission: number;
      advertising: number;
      grocery: number;
      otherDeductions: number;
      otherIncome: number;
      received: number;
      pending: number;
      netProfit: number;
      count: number;
    }
  >;
}

function aggregateBusinessSlice(records: BusinessRecord[]): BusinessMetricsSnapshot {
  let grossSales = 0;
  let revenueReceived = 0;
  let commission = 0;
  let advertisingExpenses = 0;
  let groceryDeductions = 0;
  let otherDeductions = 0;
  let otherIncome = 0;
  let actualBankReceived = 0;
  let pendingSettlement = 0;

  const byChannel: BusinessMetricsSnapshot['byChannel'] = {};

  for (const r of records) {
    const g = Number(r.grossSales || 0);
    const oi =
      Number(r.otherIncome || 0) +
      (r.customFields || [])
        .filter((cf) => cf.type === 'income')
        .reduce((s, cf) => s + Number(cf.amount || 0), 0);
    const c = Number(r.platformCommission || 0);
    const adv = Number(r.advertisingExpenses || 0);
    const groc = Number(r.groceryDeductions || 0);
    const oth =
      Number(r.otherExpenses || 0) +
      (r.customFields || [])
        .filter((cf) => cf.type === 'deduction')
        .reduce((s, cf) => s + Number(cf.amount || 0), 0);
    const rec = Number(r.actualBankReceived || 0);
    const pend = Number(r.pendingPayout || 0);

    grossSales += g;
    otherIncome += oi;
    commission += c;
    advertisingExpenses += adv;
    groceryDeductions += groc;
    otherDeductions += oth;
    actualBankReceived += rec;
    revenueReceived += rec;
    pendingSettlement += pend;

    const channel = r.sourceName || 'Other';
    if (!byChannel[channel]) {
      byChannel[channel] = {
        gross: 0,
        commission: 0,
        advertising: 0,
        grocery: 0,
        otherDeductions: 0,
        otherIncome: 0,
        received: 0,
        pending: 0,
        netProfit: 0,
        count: 0,
      };
    }
    const ch = byChannel[channel];
    ch.gross += g;
    ch.otherIncome += oi;
    ch.commission += c;
    ch.advertising += adv;
    ch.grocery += groc;
    ch.otherDeductions += oth;
    ch.received += rec;
    ch.pending += pend;
    ch.count += 1;
    ch.netProfit =
      ch.gross +
      ch.otherIncome -
      (ch.commission + ch.advertising + ch.grocery + ch.otherDeductions);
  }

  const totalDeductions = commission + advertisingExpenses + groceryDeductions + otherDeductions;
  const netProfit = grossSales + otherIncome - totalDeductions;

  return {
    grossSales,
    revenueReceived,
    commission,
    advertisingExpenses,
    groceryDeductions,
    otherDeductions,
    otherIncome,
    actualBankReceived,
    pendingSettlement,
    netProfit,
    recordCount: records.length,
    records,
    byChannel,
  };
}

/**
 * Compute daily (strictly ₹0 when no entries exist on selectedDate — zero carry-over)
 * and monthly business metrics with all 10 traceability numbers.
 */
export function calculateBusinessMetrics(
  records: BusinessRecord[],
  yearMonth: string,
  selectedDate: string | null
): {
  daily: BusinessMetricsSnapshot;
  monthly: BusinessMetricsSnapshot;
} {
  const monthRecords = filterByMonth(records || [], yearMonth);
  const dayRecords = selectedDate ? filterByDate(records || [], selectedDate) : [];
  return {
    daily: aggregateBusinessSlice(dayRecords),
    monthly: aggregateBusinessSlice(monthRecords),
  };
}

/**
 * Get the Rental House state scoped strictly to a target YYYY-MM without cross-month pollution.
 * If monthlyRecords[yearMonth] exists, it returns that month's values.
 * Otherwise, returns base property defaults with 'pending' rent & 'unpaid' BESCOM for clean historical/future months.
 */
export function getHouseForMonth(
  house: RentalHouse,
  yearMonth: string
): RentalMonthlySnapshot & { rentPendingAmount: number } {
  const snap = house.monthlyRecords?.[yearMonth];
  if (snap) {
    const monthlyRent = Number(snap.monthlyRent ?? house.monthlyRent ?? 0);
    const rentReceivedAmount = Number(
      snap.rentReceivedAmount ?? (snap.rentStatus === 'received' ? monthlyRent : 0)
    );
    const rentPendingAmount =
      snap.rentStatus === 'received' ? 0 : Math.max(0, monthlyRent - rentReceivedAmount);
    return {
      monthKey: yearMonth,
      monthlyRent,
      rentReceivedAmount,
      rentStatus: snap.rentStatus || 'pending',
      rentPaymentDate: snap.rentPaymentDate,
      bescomAmount: Number(snap.bescomAmount ?? 0),
      bescomStatus: snap.bescomStatus || 'unpaid',
      bescomPaymentDate: snap.bescomPaymentDate,
      bescomBankAccountId: snap.bescomBankAccountId,
      otherCharges: Number(snap.otherCharges ?? 0),
      otherChargesNotes: snap.otherChargesNotes || '',
      updatedAt: snap.updatedAt,
      rentPendingAmount,
    };
  }

  // Fallback for a month without an explicit snapshot: check paymentHistory for that month or default pending/unpaid
  const rentPaymentsThisMonth = (house.paymentHistory || []).filter(
    (p) => p.type === 'rent' && (p.monthKey === yearMonth || p.date?.startsWith(yearMonth))
  );
  const bescomPaymentsThisMonth = (house.paymentHistory || []).filter(
    (p) => p.type === 'bescom' && (p.monthKey === yearMonth || p.date?.startsWith(yearMonth))
  );

  const monthlyRent = Number(house.monthlyRent || 0);
  const paidRentSum = rentPaymentsThisMonth.reduce((s, p) => s + Number(p.amount || 0), 0);
  const rentStatus =
    paidRentSum >= monthlyRent && monthlyRent > 0
      ? 'received'
      : paidRentSum > 0
        ? 'partial'
        : 'pending';

  const legacyMonth =
    house.rentPaymentDate?.slice(0, 7) ||
    house.bescomDueDate?.slice(0, 7) ||
    '';
  const useLegacyBescom = legacyMonth === yearMonth;

  const bescomAmount =
    bescomPaymentsThisMonth.length > 0
      ? bescomPaymentsThisMonth.reduce((s, p) => s + Number(p.amount || 0), 0)
      : useLegacyBescom
        ? Number(house.bescomAmount || 0)
        : 0;
  const bescomStatus =
    bescomPaymentsThisMonth.length > 0
      ? 'paid'
      : useLegacyBescom
        ? house.bescomStatus || 'unpaid'
        : 'unpaid';

  return {
    monthKey: yearMonth,
    monthlyRent,
    rentReceivedAmount: paidRentSum,
    rentStatus,
    rentPaymentDate: rentPaymentsThisMonth[0]?.date,
    bescomAmount,
    bescomStatus,
    bescomPaymentDate: bescomPaymentsThisMonth[0]?.date,
    bescomBankAccountId: bescomPaymentsThisMonth[0]?.bankAccountId,
    otherCharges: useLegacyBescom ? Number(house.otherCharges || 0) : 0,
    otherChargesNotes: useLegacyBescom ? house.otherChargesNotes || '' : '',
    rentPendingAmount: rentStatus === 'received' ? 0 : Math.max(0, monthlyRent - paidRentSum),
  };
}

/**
 * Calculate monthly household expenses summary for the dashboard
 */
export function calculateMonthlyHouseholdSummary(
  expenses: ExpenseRecord[],
  yearMonth: string
): {
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  categoryBreakdown: { [categoryName: string]: { total: number; count: number; paid: number; pending: number } };
  topCategory: { name: string; amount: number } | null;
} {
  const monthExpenses = filterByMonth(expenses, yearMonth);
  let totalAmount = 0;
  let paidAmount = 0;
  let pendingAmount = 0;
  const categoryBreakdown: {
    [categoryName: string]: { total: number; count: number; paid: number; pending: number };
  } = {};

  for (const exp of monthExpenses) {
    const amt = exp.amount || 0;
    totalAmount += amt;
    if (exp.paymentStatus === 'paid') {
      paidAmount += amt;
    } else {
      pendingAmount += amt;
    }

    const catName = exp.categoryName || 'Other household expenses';
    if (!categoryBreakdown[catName]) {
      categoryBreakdown[catName] = { total: 0, count: 0, paid: 0, pending: 0 };
    }
    categoryBreakdown[catName].total += amt;
    categoryBreakdown[catName].count += 1;
    if (exp.paymentStatus === 'paid') {
      categoryBreakdown[catName].paid += amt;
    } else {
      categoryBreakdown[catName].pending += amt;
    }
  }

  let topCategory: { name: string; amount: number } | null = null;
  for (const [name, data] of Object.entries(categoryBreakdown)) {
    if (!topCategory || data.total > topCategory.amount) {
      topCategory = { name, amount: data.total };
    }
  }

  return {
    totalAmount,
    paidAmount,
    pendingAmount,
    categoryBreakdown,
    topCategory,
  };
}

/**
 * Compute the comprehensive financial report scoped cleanly by selected YYYY-MM
 */
export function computeReportSummary(
  db: FamilyFinanceDB,
  yearMonth: string
) {
  const monthExpenses = filterByMonth(db.expenses || [], yearMonth);
  const monthIncomes = filterByMonth(db.incomes || [], yearMonth);
  const bizMetrics = calculateBusinessMetrics(db.businessRecords || [], yearMonth, null).monthly;

  // Household expenses
  const householdExpenseTotal = monthExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
  const householdPaid = monthExpenses
    .filter((e) => e.paymentStatus === 'paid')
    .reduce((sum, e) => sum + (e.amount || 0), 0);
  const householdPending = householdExpenseTotal - householdPaid;

  // Family Income (actual received vs expected)
  const familyIncomeTotal = monthIncomes
    .filter((i) => i.incomeStatus !== 'expected')
    .reduce((sum, i) => sum + (i.amount || 0), 0);
  const expectedIncomeTotal = monthIncomes
    .filter((i) => i.incomeStatus === 'expected')
    .reduce((sum, i) => sum + (i.amount || 0), 0);

  const rentLeaseMonth = filterByMonth(db.rentLeaseEntries || [], yearMonth);
  const rentLeaseReceived = rentLeaseMonth
    .filter((r) => r.status !== 'pending' && (r.entryType === 'rent_received' || r.entryType === 'lease_received'))
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const rentLeasePaid = rentLeaseMonth
    .filter((r) => r.status !== 'pending' && (r.entryType === 'rent_paid' || r.entryType === 'lease_paid'))
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);

  // Month-scoped rental calculations
  const houseSnapshots = (db.rentalHouses || []).map((h) => getHouseForMonth(h, yearMonth));
  const totalRentExpected = houseSnapshots.reduce((sum, s) => sum + s.monthlyRent, 0);
  const rentReceived = houseSnapshots.reduce((sum, s) => sum + s.rentReceivedAmount, 0) + rentLeaseReceived;
  const rentPending = houseSnapshots.reduce((sum, s) => sum + s.rentPendingAmount, 0);

  // Month-scoped Rental BESCOM calculations
  const totalBescom = houseSnapshots.reduce((sum, s) => sum + s.bescomAmount, 0);
  const bescomPaid = houseSnapshots
    .filter((s) => s.bescomStatus === 'paid')
    .reduce((sum, s) => sum + s.bescomAmount, 0);
  const bescomUnpaid = totalBescom - bescomPaid;

  // Business revenue and profit
  const businessGrossRevenue = bizMetrics.grossSales + bizMetrics.otherIncome;
  const businessDeductions =
    bizMetrics.commission +
    bizMetrics.advertisingExpenses +
    bizMetrics.groceryDeductions +
    bizMetrics.otherDeductions;
  const businessNetProfit = bizMetrics.netProfit;
  const businessBankReceived = bizMetrics.actualBankReceived;
  const businessPendingPayout = bizMetrics.pendingSettlement;

  // Bank & Cash totals
  const bankAccountsOnly = (db.bankAccounts || []).filter((a) => a.accountType !== 'cash');
  const cashAccountsOnly = (db.bankAccounts || []).filter((a) => a.accountType === 'cash');
  const totalBankOnlyBalance = bankAccountsOnly.reduce(
    (sum, b) => sum + (b.currentBalance || 0),
    0
  );
  const totalCashBalance = cashAccountsOnly.reduce(
    (sum, b) => sum + (b.currentBalance || 0),
    0
  );
  const totalBankBalance = totalBankOnlyBalance + totalCashBalance;

  // Savings total
  const totalSavings = (db.savingsGoals || []).reduce((sum, s) => sum + (s.currentAmount || 0), 0);

  // Loans total remaining
  const totalLoanBalance = (db.loans || []).reduce((sum, l) => sum + (l.remainingBalance || 0), 0);

  // Money given to collect & money borrowed to repay
  const totalMoneyToCollect = (db.moneyGiven || [])
    .filter((m) => m.direction !== 'borrowed')
    .reduce((sum, m) => sum + (m.remainingAmount || 0), 0);
  const totalMoneyBorrowedRemaining = (db.moneyGiven || [])
    .filter((m) => m.direction === 'borrowed')
    .reduce((sum, m) => sum + (m.remainingAmount || 0), 0);

  // Bank Transfers volume for month
  const monthTransfers = filterByMonth(db.bankTransfers || [], yearMonth);
  const bankTransfersVolume = monthTransfers.reduce((sum, t) => sum + (t.amount || 0), 0);

  // Monthly Net Savings / Deficit
  const netMonthlyCashflow = familyIncomeTotal + businessBankReceived + rentLeaseReceived - householdPaid - rentLeasePaid;

  return {
    yearMonth,
    familyIncomeTotal,
    expectedIncomeTotal,
    householdExpenseTotal,
    householdPaid,
    householdPending,
    totalRentExpected,
    rentReceived,
    rentPending,
    rentLeaseReceived,
    rentLeasePaid,
    totalBescom,
    bescomPaid,
    bescomUnpaid,
    businessGrossRevenue,
    businessDeductions,
    businessNetProfit,
    businessBankReceived,
    businessPendingPayout,
    totalBankBalance,
    totalBankOnlyBalance,
    totalCashBalance,
    totalSavings,
    totalLoanBalance,
    totalMoneyToCollect,
    totalMoneyBorrowedRemaining,
    bankTransfersVolume,
    netMonthlyCashflow,
  };
}
