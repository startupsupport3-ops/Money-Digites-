import {
  BankAccount,
  Category,
  ExpenseRecord,
  FamilyFinanceDB,
} from '../types/finance';
import {
  formatISTDateLabel,
  formatISTMonthLabel,
  getISTDateString,
  getISTYearMonth,
  getMonthDaysCount,
  shiftYearMonth,
} from './dateIST';
import { isCashAccount, isCashPaymentMethod } from './expenseHelpers';
import { isBescomExpenseRecord, isHouseRentExpenseRecord } from './houseRentBescom';
import { isChittiBankDebitEntry } from './chittiFinance';

export type DashboardFilterPreset =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'previous_month'
  | 'last_3_months'
  | 'last_6_months'
  | 'this_year'
  | 'single_date'
  | 'custom_range';

export type DashboardViewMode = 'monthly' | 'date_wise';

export interface ResolvedDashboardRange {
  preset: DashboardFilterPreset;
  viewMode: DashboardViewMode;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  yearMonth: string; // YYYY-MM
  label: string;
  isSingleDay: boolean;
}

export interface CategoryExpenseSummaryItem {
  categoryId: string;
  categoryName: string;
  color: string;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  count: number;
  records: ExpenseRecord[];
}

export interface DailyExpenseSummaryItem {
  date: string;
  totalAmount: number;
  count: number;
  records: ExpenseRecord[];
}

export interface DashboardExpenseSummary {
  fromDate: string;
  toDate: string;
  records: ExpenseRecord[];
  count: number;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  dailyVariableAmount: number;
  monthlyFixedAmount: number;
  cashTotal: number;
  cashCount: number;
  cashRecords: ExpenseRecord[];
  upiTotal: number;
  upiCount: number;
  upiRecords: ExpenseRecord[];
  bankTotal: number;
  bankCount: number;
  bankRecords: ExpenseRecord[];
  houseRentTotal: number;
  houseRentCount: number;
  houseRentRecords: ExpenseRecord[];
  bescomTotal: number;
  bescomCount: number;
  bescomRecords: ExpenseRecord[];
  categoryBreakdown: CategoryExpenseSummaryItem[];
  dailyBreakdown: DailyExpenseSummaryItem[];
  remainingCashBalance: number;
  remainingBankBalance: number;
  cashAccounts: BankAccount[];
  bankOnlyAccounts: BankAccount[];
}

/**
 * Shift a YYYY-MM-DD calendar date by offsetDays using UTC midday arithmetic (zero TZ/DST drift).
 */
export function shiftISTDate(dateStr: string, offsetDays: number): string {
  const safeBase = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : getISTDateString();
  const [yStr, mStr, dStr] = safeBase.split('-');
  const dt = new Date(
    Date.UTC(parseInt(yStr, 10), parseInt(mStr, 10) - 1, parseInt(dStr, 10) + offsetDays, 12, 0, 0)
  );
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns Monday..Sunday inclusive for the week containing referenceDateStr.
 */
export function getISTWeekRange(referenceDateStr: string): { fromDate: string; toDate: string } {
  const safeBase = /^\d{4}-\d{2}-\d{2}$/.test(referenceDateStr)
    ? referenceDateStr
    : getISTDateString();
  const [yStr, mStr, dStr] = safeBase.split('-');
  const dt = new Date(
    Date.UTC(parseInt(yStr, 10), parseInt(mStr, 10) - 1, parseInt(dStr, 10), 12, 0, 0)
  );
  // Convert Sunday (0) -> 6, Monday (1) -> 0, ...
  const daysSinceMonday = (dt.getUTCDay() + 6) % 7;
  const fromDate = shiftISTDate(safeBase, -daysSinceMonday);
  const toDate = shiftISTDate(fromDate, 6);
  return { fromDate, toDate };
}

/**
 * Returns first and last YYYY-MM-DD of a given YYYY-MM month.
 */
export function getMonthDateRange(yearMonth: string): { fromDate: string; toDate: string } {
  const validYm = /^\d{4}-\d{2}$/.test(yearMonth) ? yearMonth : getISTYearMonth();
  const [yStr, mStr] = validYm.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  const lastDay = getMonthDaysCount(y, m);
  return {
    fromDate: `${validYm}-01`,
    toDate: `${validYm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function resolveDashboardDateRange(
  preset: DashboardFilterPreset,
  options?: {
    referenceDateStr?: string;
    selectedMonth?: string;
    customSingleDate?: string;
    customFromDate?: string;
    customToDate?: string;
  }
): ResolvedDashboardRange {
  const today = options?.referenceDateStr && /^\d{4}-\d{2}-\d{2}$/.test(options.referenceDateStr)
    ? options.referenceDateStr
    : getISTDateString();
  const currentYm = today.slice(0, 7);

  switch (preset) {
    case 'today':
      return {
        preset,
        viewMode: 'date_wise',
        fromDate: today,
        toDate: today,
        yearMonth: today.slice(0, 7),
        label: `Today (${formatISTDateLabel(today)})`,
        isSingleDay: true,
      };

    case 'yesterday': {
      const yest = shiftISTDate(today, -1);
      return {
        preset,
        viewMode: 'date_wise',
        fromDate: yest,
        toDate: yest,
        yearMonth: yest.slice(0, 7),
        label: `Yesterday (${formatISTDateLabel(yest)})`,
        isSingleDay: true,
      };
    }

    case 'last_7_days': {
      const fromDate = shiftISTDate(today, -6);
      return {
        preset,
        viewMode: 'date_wise',
        fromDate,
        toDate: today,
        yearMonth: today.slice(0, 7),
        label: `Last 7 Days (${formatISTDateLabel(fromDate)} – ${formatISTDateLabel(today)})`,
        isSingleDay: false,
      };
    }

    case 'this_week': {
      const week = getISTWeekRange(today);
      return {
        preset,
        viewMode: 'date_wise',
        fromDate: week.fromDate,
        toDate: week.toDate,
        yearMonth: today.slice(0, 7),
        label: `This Week (${formatISTDateLabel(week.fromDate)} – ${formatISTDateLabel(week.toDate)})`,
        isSingleDay: false,
      };
    }

    case 'last_week': {
      const lastWeekAnchor = shiftISTDate(today, -7);
      const week = getISTWeekRange(lastWeekAnchor);
      return {
        preset,
        viewMode: 'date_wise',
        fromDate: week.fromDate,
        toDate: week.toDate,
        yearMonth: week.toDate.slice(0, 7),
        label: `Last Week (${formatISTDateLabel(week.fromDate)} – ${formatISTDateLabel(week.toDate)})`,
        isSingleDay: false,
      };
    }

    case 'previous_month': {
      const anchorYm =
        options?.selectedMonth && /^\d{4}-\d{2}$/.test(options.selectedMonth)
          ? options.selectedMonth
          : currentYm;
      const baseYm = shiftYearMonth(anchorYm, -1);
      const { fromDate, toDate } = getMonthDateRange(baseYm);
      return {
        preset,
        viewMode: 'monthly',
        fromDate,
        toDate,
        yearMonth: baseYm,
        label: `${formatISTMonthLabel(baseYm, 'long')}`,
        isSingleDay: false,
      };
    }

    case 'last_3_months': {
      const endYm =
        options?.selectedMonth && /^\d{4}-\d{2}$/.test(options.selectedMonth)
          ? options.selectedMonth
          : currentYm;
      const startYm = shiftYearMonth(endYm, -2);
      const { fromDate } = getMonthDateRange(startYm);
      const { toDate } = getMonthDateRange(endYm);
      return {
        preset,
        viewMode: 'date_wise',
        fromDate,
        toDate,
        yearMonth: endYm,
        label: `Last 3 Months (${formatISTMonthLabel(startYm, 'short')} – ${formatISTMonthLabel(endYm, 'short')})`,
        isSingleDay: false,
      };
    }

    case 'last_6_months': {
      const endYm =
        options?.selectedMonth && /^\d{4}-\d{2}$/.test(options.selectedMonth)
          ? options.selectedMonth
          : currentYm;
      const startYm = shiftYearMonth(endYm, -5);
      const { fromDate } = getMonthDateRange(startYm);
      const { toDate } = getMonthDateRange(endYm);
      return {
        preset,
        viewMode: 'date_wise',
        fromDate,
        toDate,
        yearMonth: endYm,
        label: `Last 6 Months (${formatISTMonthLabel(startYm, 'short')} – ${formatISTMonthLabel(endYm, 'short')})`,
        isSingleDay: false,
      };
    }

    case 'this_year': {
      const yearStr = (
        options?.selectedMonth && /^\d{4}-\d{2}$/.test(options.selectedMonth)
          ? options.selectedMonth
          : currentYm
      ).slice(0, 4);
      return {
        preset,
        viewMode: 'date_wise',
        fromDate: `${yearStr}-01-01`,
        toDate: `${yearStr}-12-31`,
        yearMonth: `${yearStr}-${currentYm.slice(5, 7)}`,
        label: `Year ${yearStr}`,
        isSingleDay: false,
      };
    }

    case 'single_date': {
      const picked =
        options?.customSingleDate && /^\d{4}-\d{2}-\d{2}$/.test(options.customSingleDate)
          ? options.customSingleDate
          : today;
      return {
        preset,
        viewMode: 'date_wise',
        fromDate: picked,
        toDate: picked,
        yearMonth: picked.slice(0, 7),
        label: formatISTDateLabel(picked),
        isSingleDay: true,
      };
    }

    case 'custom_range': {
      const rawFrom =
        options?.customFromDate && /^\d{4}-\d{2}-\d{2}$/.test(options.customFromDate)
          ? options.customFromDate
          : today;
      const rawTo =
        options?.customToDate && /^\d{4}-\d{2}-\d{2}$/.test(options.customToDate)
          ? options.customToDate
          : rawFrom;
      const fromDate = rawFrom <= rawTo ? rawFrom : rawTo;
      const toDate = rawFrom <= rawTo ? rawTo : rawFrom;
      const isSingleDay = fromDate === toDate;
      return {
        preset,
        viewMode: 'date_wise',
        fromDate,
        toDate,
        yearMonth: toDate.slice(0, 7),
        label: isSingleDay
          ? formatISTDateLabel(fromDate)
          : `${formatISTDateLabel(fromDate)} – ${formatISTDateLabel(toDate)}`,
        isSingleDay,
      };
    }

    case 'this_month':
    default: {
      const ym =
        options?.selectedMonth && /^\d{4}-\d{2}$/.test(options.selectedMonth)
          ? options.selectedMonth
          : currentYm;
      const { fromDate, toDate } = getMonthDateRange(ym);
      return {
        preset: 'this_month',
        viewMode: 'monthly',
        fromDate,
        toDate,
        yearMonth: ym,
        label: formatISTMonthLabel(ym, 'long'),
        isSingleDay: false,
      };
    }
  }
}

/**
 * Pure read-only filter across all historical expense records for an inclusive [fromDate, toDate] range.
 */
export function filterExpensesByDateRange(
  expenses: ExpenseRecord[] = [],
  fromDate: string,
  toDate: string
): ExpenseRecord[] {
  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;
  return expenses
    .filter((e) => {
      const day = String(e.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
      return day >= start && day <= end;
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

export function classifyExpensePaymentBucket(
  expense: ExpenseRecord,
  cashAccountIds: Set<string>
): 'cash' | 'upi' | 'bank' {
  const method = String(expense.paymentMethod || '').trim().toLowerCase();
  if (isCashPaymentMethod(method) || (!method && cashAccountIds.has(expense.bankAccountId))) {
    return 'cash';
  }
  if (method === 'upi') {
    return 'upi';
  }
  return 'bank';
}

/**
 * Pure deterministic summary for Dashboard expenses within [fromDate, toDate].
 * Never mutates inputs.
 */
export function summarizeExpensesForRange(
  expenses: ExpenseRecord[] = [],
  categories: Category[] = [],
  bankAccounts: BankAccount[] = [],
  fromDate: string,
  toDate: string
): DashboardExpenseSummary {
  const records = filterExpensesByDateRange(expenses, fromDate, toDate);

  const cashAccounts = bankAccounts.filter((a) => isCashAccount(a));
  const bankOnlyAccounts = bankAccounts.filter((a) => !isCashAccount(a));
  const cashAccountIds = new Set(cashAccounts.map((a) => a.id));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  let totalAmount = 0;
  let paidAmount = 0;
  let pendingAmount = 0;
  let dailyVariableAmount = 0;
  let monthlyFixedAmount = 0;

  let cashTotal = 0;
  let upiTotal = 0;
  let bankTotal = 0;
  let houseRentTotal = 0;
  let bescomTotal = 0;
  const cashRecords: ExpenseRecord[] = [];
  const upiRecords: ExpenseRecord[] = [];
  const bankRecords: ExpenseRecord[] = [];
  const houseRentRecords: ExpenseRecord[] = [];
  const bescomRecords: ExpenseRecord[] = [];

  const catBuckets = new Map<string, CategoryExpenseSummaryItem>();
  const dayBuckets = new Map<string, DailyExpenseSummaryItem>();

  for (const exp of records) {
    const amt = Number(exp.amount || 0);
    totalAmount += amt;

    if (exp.paymentStatus === 'paid') {
      paidAmount += amt;
    } else {
      pendingAmount += amt;
    }

    if (exp.isFixed || exp.expenseScope === 'monthly') {
      monthlyFixedAmount += amt;
    } else {
      dailyVariableAmount += amt;
    }

    const bucket = classifyExpensePaymentBucket(exp, cashAccountIds);
    if (bucket === 'cash') {
      cashTotal += amt;
      cashRecords.push(exp);
    } else if (bucket === 'upi') {
      upiTotal += amt;
      upiRecords.push(exp);
    } else {
      bankTotal += amt;
      bankRecords.push(exp);
    }

    if (isHouseRentExpenseRecord(exp)) {
      houseRentTotal += amt;
      houseRentRecords.push(exp);
    }
    if (isBescomExpenseRecord(exp)) {
      bescomTotal += amt;
      bescomRecords.push(exp);
    }

    const matchedCat = categoryMap.get(exp.categoryId);
    const catKey = exp.categoryId || exp.categoryName || 'uncategorized';
    const existingCat = catBuckets.get(catKey);
    if (existingCat) {
      existingCat.totalAmount += amt;
      if (exp.paymentStatus === 'paid') existingCat.paidAmount += amt;
      else existingCat.pendingAmount += amt;
      existingCat.count += 1;
      existingCat.records.push(exp);
    } else {
      catBuckets.set(catKey, {
        categoryId: exp.categoryId,
        categoryName: matchedCat?.name || exp.categoryName || 'Household Expense',
        color: matchedCat?.color || '#64748B',
        totalAmount: amt,
        paidAmount: exp.paymentStatus === 'paid' ? amt : 0,
        pendingAmount: exp.paymentStatus === 'paid' ? 0 : amt,
        count: 1,
        records: [exp],
      });
    }

    const dayKey = String(exp.date || '').slice(0, 10);
    const existingDay = dayBuckets.get(dayKey);
    if (existingDay) {
      existingDay.totalAmount += amt;
      existingDay.count += 1;
      existingDay.records.push(exp);
    } else {
      dayBuckets.set(dayKey, {
        date: dayKey,
        totalAmount: amt,
        count: 1,
        records: [exp],
      });
    }
  }

  const categoryBreakdown = Array.from(catBuckets.values()).sort(
    (a, b) => b.totalAmount - a.totalAmount
  );
  const dailyBreakdown = Array.from(dayBuckets.values()).sort((a, b) =>
    b.date.localeCompare(a.date)
  );

  const remainingCashBalance = cashAccounts.reduce(
    (sum, a) => sum + Number(a.currentBalance || 0),
    0
  );
  const remainingBankBalance = bankOnlyAccounts.reduce(
    (sum, a) => sum + Number(a.currentBalance || 0),
    0
  );

  return {
    fromDate,
    toDate,
    records,
    count: records.length,
    totalAmount,
    paidAmount,
    pendingAmount,
    dailyVariableAmount,
    monthlyFixedAmount,
    cashTotal,
    cashCount: cashRecords.length,
    cashRecords,
    upiTotal,
    upiCount: upiRecords.length,
    upiRecords,
    bankTotal,
    bankCount: bankRecords.length,
    bankRecords,
    houseRentTotal,
    houseRentCount: houseRentRecords.length,
    houseRentRecords,
    bescomTotal,
    bescomCount: bescomRecords.length,
    bescomRecords,
    categoryBreakdown,
    dailyBreakdown,
    remainingCashBalance,
    remainingBankBalance,
    cashAccounts,
    bankOnlyAccounts,
  };
}

export interface DashboardFinancialOverview {
  fromDate: string;
  toDate: string;
  totalIncome: number;
  expectedIncome: number;
  totalExpenses: number;
  availableBalance: number;
  totalBankBalance: number;
  cashInHand: number;
  totalSavings: number;
  outstandingLoans: number;
  moneyGivenToOthers: number;
  moneyBorrowed: number;
  monthlySavings: number;
  actualPendingPayments: number;
  upcomingBillsCount: number;
  upcomingBillsTotal: number;
  incomeCount: number;
  expenseCount: number;
  activeBankCount: number;
  activeCashCount: number;
  savingsGoalsCount: number;
  activeLoansCount: number;
  moneyGivenCount: number;
  moneyBorrowedCount: number;
  hasAnyActivity: boolean;
}

export interface DonutSliceItem {
  id: string;
  label: string;
  amount: number;
  percentage: number;
  color: string;
  count?: number;
  subtitle?: string;
}

export interface BusinessBreakdownRow {
  businessName: string;
  income: number;
  expense: number;
  net: number;
  recordsCount: number;
}

export interface DashboardDonutDatasets {
  incomeDistribution: DonutSliceItem[];
  incomeTotal: number;
  expenseDistribution: DonutSliceItem[];
  expenseTotal: number;
  bankBalances: DonutSliceItem[];
  bankBalancesTotal: number;
  cashVsBank: DonutSliceItem[];
  cashVsBankTotal: number;
  savingsPercentage: {
    slices: DonutSliceItem[];
    savingsRatePercent: number;
    netSavingsAmount: number;
    totalIncome: number;
    totalExpenses: number;
    goalsSavedTotal: number;
    goalsTargetTotal: number;
    mode: 'income_savings_rate' | 'goal_progress' | 'empty';
  };
  personalVsBusiness: {
    slices: DonutSliceItem[];
    personalTotal: number;
    businessTotal: number;
    grandTotal: number;
  };
  businessWiseIncomeExpense: {
    slices: DonutSliceItem[];
    totalBusinessIncome: number;
    totalBusinessExpense: number;
    totalBusinessNet: number;
    rows: BusinessBreakdownRow[];
  };
}

export type ExpenseAnalysisCategoryId =
  | 'house_rent'
  | 'bescom'
  | 'groceries'
  | 'food'
  | 'education'
  | 'medical'
  | 'transport'
  | 'salaries'
  | 'business'
  | 'other';

export interface ExpenseAnalysisDrilldownItem {
  id: string;
  date: string;
  title: string;
  subtitle: string;
  amount: number;
  status: string;
}

export interface TenCategoryExpenseItem {
  id: ExpenseAnalysisCategoryId;
  label: string;
  color: string;
  amount: number;
  previousAmount: number;
  sharePercent: number;
  changePercent: number | null;
  comparisonDirection: 'up' | 'down' | 'flat' | 'new';
  count: number;
  records: ExpenseAnalysisDrilldownItem[];
}

export interface TenCategoryExpenseAnalysisResult {
  fromDate: string;
  toDate: string;
  prevFromDate: string;
  prevToDate: string;
  totalAmount: number;
  previousTotalAmount: number;
  overallChangePercent: number | null;
  categories: TenCategoryExpenseItem[];
}

export interface LatestTransactionFeedItem {
  id: string;
  date: string;
  kind: 'income' | 'expense' | 'transfer' | 'business' | 'loan' | 'chitti';
  title: string;
  subtitle: string;
  amount: number;
  accountName: string;
  status?: string;
  enteredBy?: string;
  sortTimestamp: string;
}

export interface MonthlyIncomeExpensePoint {
  monthKey: string;
  label: string;
  income: number;
  expenses: number;
  savings: number;
  difference: number;
}

export interface ExpenseCategoryChartPoint {
  categoryId: string;
  categoryName: string;
  color: string;
  amount: number;
  percentage: number;
  count: number;
}

export interface MonthlyTrendPoint {
  monthKey: string;
  label: string;
  income: number;
  expenses: number;
  savings: number;
}

export interface DuplicateCheckResult {
  hasDuplicate: boolean;
  matchedRecordId?: string;
  matchedSummary?: string;
}

const CHART_PALETTE = [
  '#059669',
  '#2563EB',
  '#D97706',
  '#7C3AED',
  '#0D9488',
  '#DC2626',
  '#0284C7',
  '#DB2777',
  '#4F46E5',
  '#64748B',
];

function computeRemainingLoanOrContactAmount(item: {
  amountGiven?: number;
  amountReturned?: number;
  remainingAmount?: number;
}): number {
  if (typeof item.remainingAmount === 'number' && Number.isFinite(item.remainingAmount)) {
    return Math.max(0, Number(item.remainingAmount));
  }
  return Math.max(0, Number(item.amountGiven || 0) - Number(item.amountReturned || 0));
}

export function getPreviousComparisonRange(
  fromDate: string,
  toDate: string
): { prevFromDate: string; prevToDate: string } {
  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;

  // Full calendar month match -> previous full calendar month
  if (/^\d{4}-\d{2}-01$/.test(start) && start.slice(0, 7) === end.slice(0, 7)) {
    const [yStr, mStr] = start.slice(0, 7).split('-');
    const lastDay = String(getMonthDaysCount(parseInt(yStr, 10), parseInt(mStr, 10))).padStart(2, '0');
    if (end.endsWith(`-${lastDay}`)) {
      const prevYm = shiftYearMonth(start.slice(0, 7), -1);
      return {
        prevFromDate: `${prevYm}-01`,
        prevToDate: getMonthDateRange(prevYm).toDate,
      };
    }
  }

  // Full calendar year match -> previous full calendar year
  if (/^\d{4}-01-01$/.test(start) && /^\d{4}-12-31$/.test(end) && start.slice(0, 4) === end.slice(0, 4)) {
    const prevYear = String(parseInt(start.slice(0, 4), 10) - 1);
    return {
      prevFromDate: `${prevYear}-01-01`,
      prevToDate: `${prevYear}-12-31`,
    };
  }

  // Arbitrary day span -> immediately preceding span of equal length
  const startDate = new Date(`${start}T12:00:00Z`);
  const endDate = new Date(`${end}T12:00:00Z`);
  const daySpan = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / 86_400_000) + 1);
  return {
    prevFromDate: shiftISTDate(start, -daySpan),
    prevToDate: shiftISTDate(start, -1),
  };
}

export function summarizeDashboardFinancialOverview(
  db: FamilyFinanceDB,
  fromDate: string,
  toDate: string,
  referenceTodayStr?: string
): DashboardFinancialOverview {
  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;
  const today = referenceTodayStr && /^\d{4}-\d{2}-\d{2}$/.test(referenceTodayStr)
    ? referenceTodayStr
    : getISTDateString();

  const inRange = (d?: string) => {
    const day = String(d || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= start && day <= end;
  };

  let totalIncome = 0;
  let expectedIncome = 0;
  let incomeCount = 0;
  for (const inc of db.incomes || []) {
    if (!inRange(inc.date)) continue;
    const amt = Number(inc.amount || 0);
    if (inc.incomeStatus === 'expected') {
      expectedIncome += amt;
    } else {
      totalIncome += amt;
      incomeCount += 1;
    }
  }

  let totalExpenses = 0;
  let pendingExpensesInRange = 0;
  let rangeExpenseCount = 0;
  for (const exp of db.expenses || []) {
    if (!inRange(exp.date)) continue;
    rangeExpenseCount += 1;
    const amt = Number(exp.amount || 0);
    totalExpenses += amt;
    if (exp.paymentStatus !== 'paid') pendingExpensesInRange += amt;
  }

  if (db.settings?.modules?.rentalHouses !== false) {
    for (const rl of db.rentLeaseEntries || []) {
      if (!inRange(rl.date) || rl.status === 'pending') continue;
      const amt = Number(rl.amount || 0);
      if (amt <= 0) continue;
      if (rl.entryType === 'rent_received' || rl.entryType === 'lease_received') {
        totalIncome += amt;
        incomeCount += 1;
      } else {
        totalExpenses += amt;
        rangeExpenseCount += 1;
      }
    }
  }

  // Active bank vs cash balances across accounts (excluding Inactive)
  const activeAccounts = (db.bankAccounts || []).filter(
    (a) => a.accountStatus !== 'Inactive'
  );
  const cashAccounts = activeAccounts.filter((a) => isCashAccount(a));
  const bankAccountsOnly = activeAccounts.filter((a) => !isCashAccount(a));

  const cashInHand = cashAccounts.reduce(
    (sum, a) => sum + Number(a.currentBalance || 0),
    0
  );
  const totalBankBalance = bankAccountsOnly.reduce(
    (sum, a) => sum + Number(a.currentBalance || 0),
    0
  );
  const availableBalance = totalBankBalance + cashInHand;

  const totalSavings = (db.savingsGoals || []).reduce(
    (sum, sg) => sum + Math.max(0, Number(sg.currentAmount || 0)),
    0
  );
  const outstandingLoans = (db.loans || []).reduce(
    (sum, l) => sum + Math.max(0, Number(l.remainingBalance || 0)),
    0
  );

  const moneyGivenItems = (db.moneyGiven || []).filter((m) => m.direction !== 'borrowed');
  const moneyBorrowedItems = (db.moneyGiven || []).filter((m) => m.direction === 'borrowed');
  const moneyGivenToOthers = moneyGivenItems.reduce(
    (sum, m) => sum + computeRemainingLoanOrContactAmount(m),
    0
  );
  const moneyBorrowed = moneyBorrowedItems.reduce(
    (sum, m) => sum + computeRemainingLoanOrContactAmount(m),
    0
  );

  const monthlySavings = totalIncome - totalExpenses;

  // Actual Pending Payments: pending/overdue expenses (all pending non-zero) + pending due reminders (excluding cfg docs & paused)
  const totalPendingExpenses = (db.expenses || [])
    .filter((e) => e.paymentStatus !== 'paid' && Number(e.amount || 0) > 0)
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const upcomingCutoff = shiftISTDate(today, 14);
  let upcomingBillsCount = 0;
  let upcomingBillsTotal = 0;

  for (const rem of db.recurringReminders || []) {
    if (!rem || rem.paused) continue;
    if (rem.id.startsWith('cfg-')) continue;
    if (rem.status !== 'pending' && rem.status !== 'overdue') continue;
    const amt = Number(rem.amount || 0);
    if (amt <= 0) continue;
    const due = String(rem.dueDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) continue;
    if (due <= upcomingCutoff) {
      upcomingBillsCount += 1;
      upcomingBillsTotal += amt;
    }
  }

  // Also include pending scheduled expenses due within 14 days if not already tied to a reminder id
  for (const exp of db.expenses || []) {
    if (exp.paymentStatus !== 'pending' && exp.paymentStatus !== 'overdue') continue;
    const amt = Number(exp.amount || 0);
    if (amt <= 0) continue;
    const due = String(exp.dueDate || exp.date || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(due) && due >= today && due <= upcomingCutoff) {
      const alreadyTrackedByRem = (db.recurringReminders || []).some(
        (r) => !r.paused && r.relatedId === exp.id && (r.status === 'pending' || r.status === 'overdue')
      );
      if (!alreadyTrackedByRem) {
        upcomingBillsCount += 1;
        upcomingBillsTotal += amt;
      }
    }
  }

  const actualPendingPayments = Math.max(pendingExpensesInRange, totalPendingExpenses);

  const rangeTransferCount = (db.bankTransfers || []).filter((t) => inRange(t.date)).length;
  const hasAnyActivity =
    totalIncome > 0 ||
    expectedIncome > 0 ||
    totalExpenses > 0 ||
    rangeExpenseCount > 0 ||
    rangeTransferCount > 0;

  return {
    fromDate: start,
    toDate: end,
    totalIncome,
    expectedIncome,
    totalExpenses,
    availableBalance,
    totalBankBalance,
    cashInHand,
    totalSavings,
    outstandingLoans,
    moneyGivenToOthers,
    moneyBorrowed,
    monthlySavings,
    actualPendingPayments,
    upcomingBillsCount,
    upcomingBillsTotal,
    incomeCount,
    expenseCount: rangeExpenseCount,
    activeBankCount: bankAccountsOnly.length,
    activeCashCount: cashAccounts.length,
    savingsGoalsCount: (db.savingsGoals || []).length,
    activeLoansCount: (db.loans || []).length,
    moneyGivenCount: moneyGivenItems.length,
    moneyBorrowedCount: moneyBorrowedItems.length,
    hasAnyActivity,
  };
}

function normalizeSlices(raw: Array<Omit<DonutSliceItem, 'percentage'>>): DonutSliceItem[] {
  const positive = raw.filter((item) => item.amount > 0);
  const total = positive.reduce((s, item) => s + item.amount, 0);
  if (total <= 0) return [];
  return positive
    .sort((a, b) => b.amount - a.amount)
    .map((item) => ({
      ...item,
      percentage: Math.round((item.amount / total) * 1000) / 10,
    }));
}

export function getBusinessRecordExpenseAmount(rec: {
  entryType?: string;
  platformCommission?: number;
  advertisingExpenses?: number;
  groceryDeductions?: number;
  otherExpenses?: number;
  netSettlement?: number;
}): number {
  const sumParts =
    Number(rec.platformCommission || 0) +
    Number(rec.advertisingExpenses || 0) +
    Number(rec.groceryDeductions || 0) +
    Number(rec.otherExpenses || 0);
  if (rec.entryType === 'expense') {
    if (sumParts > 0) return sumParts;
    return Math.abs(Number(rec.netSettlement || 0));
  }
  return Math.max(0, sumParts);
}

export function getBusinessRecordIncomeAmount(rec: {
  entryType?: string;
  grossSales?: number;
  otherIncome?: number;
  actualBankReceived?: number;
}): number {
  if (rec.entryType === 'expense') return 0;
  const gross = Number(rec.grossSales || 0) + Number(rec.otherIncome || 0);
  if (gross > 0) return gross;
  return Math.max(0, Number(rec.actualBankReceived || 0));
}

export function isBusinessTaggedExpense(exp: ExpenseRecord): boolean {
  const cat = String(exp.categoryName || '').toLowerCase();
  const sub = String(exp.subcategory || '').toLowerCase();
  return (
    cat.includes('business') ||
    sub.includes('business') ||
    cat.includes('vendor') ||
    cat.includes('inventory')
  );
}

export function computeAllDashboardDonuts(
  db: FamilyFinanceDB,
  fromDate: string,
  toDate: string
): DashboardDonutDatasets {
  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;
  const inRange = (d?: string) => {
    const day = String(d || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= start && day <= end;
  };

  // 1. Income distribution (strictly received incomes in range, excluding transfers & expected)
  const incomeMap = new Map<string, { label: string; amount: number; count: number }>();
  for (const inc of db.incomes || []) {
    if (!inRange(inc.date) || inc.incomeStatus === 'expected') continue;
    const amt = Number(inc.amount || 0);
    if (amt <= 0) continue;
    const label = String(inc.source || inc.category || 'Income').trim();
    const key = label.toLowerCase();
    const cur = incomeMap.get(key);
    if (cur) {
      cur.amount += amt;
      cur.count += 1;
    } else {
      incomeMap.set(key, { label, amount: amt, count: 1 });
    }
  }
  const incomeDistribution = normalizeSlices(
    Array.from(incomeMap.values()).map((entry, idx) => ({
      id: `inc-slice-${idx}-${entry.label.toLowerCase().replace(/\s+/g, '-')}`,
      label: entry.label,
      amount: entry.amount,
      count: entry.count,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    }))
  );
  const incomeTotal = incomeDistribution.reduce((s, item) => s + item.amount, 0);

  // 2. Expense distribution (categories > 0 in range)
  const expCatPoints = computeExpenseCategorySeries(
    db.expenses || [],
    (db.categories || []) as Category[],
    start,
    end
  );
  const expenseDistribution: DonutSliceItem[] = expCatPoints.map((pt, idx) => ({
    id: pt.categoryId || `exp-cat-${idx}`,
    label: pt.categoryName,
    amount: pt.amount,
    percentage: pt.percentage,
    color: pt.color || CHART_PALETTE[idx % CHART_PALETTE.length],
    count: pt.count,
  }));
  const expenseTotal = expenseDistribution.reduce((s, item) => s + item.amount, 0);

  // 3. Bank account balances (active non-cash bank accounts)
  const activeAccounts = (db.bankAccounts || []).filter((a) => a.accountStatus !== 'Inactive');
  const activeBanks = activeAccounts.filter((a) => !isCashAccount(a));
  const activeCash = activeAccounts.filter((a) => isCashAccount(a));

  const bankBalances = normalizeSlices(
    activeBanks.map((acc, idx) => ({
      id: acc.id,
      label: acc.nickname || acc.name,
      amount: Math.max(0, Number(acc.currentBalance || 0)),
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
      subtitle: acc.accountNumberMask,
    }))
  );
  const bankBalancesTotal = activeBanks.reduce((s, a) => s + Number(a.currentBalance || 0), 0);

  // 4. Cash vs Bank Balance
  const totalCashBal = activeCash.reduce((s, a) => s + Number(a.currentBalance || 0), 0);
  const cashVsBank = normalizeSlices([
    {
      id: 'slice-bank-total',
      label: 'Bank Balance',
      amount: Math.max(0, bankBalancesTotal),
      color: '#2563EB',
      count: activeBanks.length,
    },
    {
      id: 'slice-cash-total',
      label: 'Cash in Hand',
      amount: Math.max(0, totalCashBal),
      color: '#0D9488',
      count: activeCash.length,
    },
  ]);
  const cashVsBankTotal = bankBalancesTotal + totalCashBal;

  // 5. Savings percentage
  const netSavingsRaw = incomeTotal - expenseTotal;
  const goalsSavedTotal = (db.savingsGoals || []).reduce(
    (s, sg) => s + Math.max(0, Number(sg.currentAmount || 0)),
    0
  );
  const goalsTargetTotal = (db.savingsGoals || []).reduce(
    (s, sg) => s + Math.max(0, Number(sg.targetAmount || 0)),
    0
  );

  let savingsSlices: DonutSliceItem[] = [];
  let savingsRatePercent = 0;
  let savingsMode: 'income_savings_rate' | 'goal_progress' | 'empty' = 'empty';

  if (incomeTotal > 0) {
    savingsMode = 'income_savings_rate';
    const savedSlice = Math.max(0, netSavingsRaw);
    const spentSlice = Math.min(incomeTotal, expenseTotal);
    savingsRatePercent = Math.max(0, Math.round((savedSlice / incomeTotal) * 1000) / 10);
    savingsSlices = normalizeSlices([
      {
        id: 'slice-net-savings',
        label: 'Net Savings',
        amount: savedSlice,
        color: '#059669',
      },
      {
        id: 'slice-period-spent',
        label: 'Spent',
        amount: spentSlice > 0 ? spentSlice : expenseTotal,
        color: '#F43F5E',
      },
    ]);
  } else if (goalsTargetTotal > 0 || goalsSavedTotal > 0) {
    savingsMode = 'goal_progress';
    const remaining = Math.max(0, goalsTargetTotal - goalsSavedTotal);
    savingsRatePercent =
      goalsTargetTotal > 0
        ? Math.min(100, Math.round((goalsSavedTotal / goalsTargetTotal) * 1000) / 10)
        : 100;
    savingsSlices = normalizeSlices([
      {
        id: 'slice-goals-saved',
        label: 'Saved in Goals',
        amount: goalsSavedTotal,
        color: '#059669',
        count: (db.savingsGoals || []).length,
      },
      {
        id: 'slice-goals-remaining',
        label: 'Remaining Target',
        amount: remaining,
        color: '#CBD5E1',
      },
    ]);
  }

  // 6. Personal vs Business expenses (zero double counting)
  let personalTotal = 0;
  let personalCount = 0;
  let businessExpFromHousehold = 0;
  let businessExpFromHouseholdCount = 0;
  for (const exp of db.expenses || []) {
    if (!inRange(exp.date)) continue;
    const amt = Number(exp.amount || 0);
    if (amt <= 0) continue;
    if (isBusinessTaggedExpense(exp)) {
      businessExpFromHousehold += amt;
      businessExpFromHouseholdCount += 1;
    } else {
      personalTotal += amt;
      personalCount += 1;
    }
  }

  let businessExpFromRecords = 0;
  let businessExpRecordsCount = 0;
  for (const biz of db.businessRecords || []) {
    if (!inRange(biz.date)) continue;
    const bExp = getBusinessRecordExpenseAmount(biz);
    if (bExp > 0) {
      businessExpFromRecords += bExp;
      businessExpRecordsCount += 1;
    }
  }
  const businessTotal = businessExpFromHousehold + businessExpFromRecords;
  const personalVsBusinessSlices = normalizeSlices([
    {
      id: 'slice-personal-expenses',
      label: 'Personal & Family Expenses',
      amount: personalTotal,
      color: '#2563EB',
      count: personalCount,
    },
    {
      id: 'slice-business-expenses',
      label: 'Business Expenses',
      amount: businessTotal,
      color: '#7C3AED',
      count: businessExpFromHouseholdCount + businessExpRecordsCount,
    },
  ]);

  // 7. Business-wise income and expenditure
  const bizMap = new Map<string, BusinessBreakdownRow>();
  for (const biz of db.businessRecords || []) {
    if (!inRange(biz.date)) continue;
    const name = String(biz.businessName || biz.sourceName || 'General Business').trim();
    const key = name.toLowerCase();
    const inc = getBusinessRecordIncomeAmount(biz);
    const exp = getBusinessRecordExpenseAmount(biz);
    if (inc <= 0 && exp <= 0) continue;
    const cur = bizMap.get(key);
    if (cur) {
      cur.income += inc;
      cur.expense += exp;
      cur.net = cur.income - cur.expense;
      cur.recordsCount += 1;
    } else {
      bizMap.set(key, {
        businessName: name,
        income: inc,
        expense: exp,
        net: inc - exp,
        recordsCount: 1,
      });
    }
  }
  const businessRows = Array.from(bizMap.values()).sort(
    (a, b) => b.income + b.expense - (a.income + a.expense)
  );
  const totalBusinessIncome = businessRows.reduce((s, r) => s + r.income, 0);
  const totalBusinessExpense = businessRows.reduce((s, r) => s + r.expense, 0);

  const bizDonutRaw: Array<Omit<DonutSliceItem, 'percentage'>> = [];
  businessRows.forEach((row, idx) => {
    const baseColor = CHART_PALETTE[idx % CHART_PALETTE.length];
    if (row.income > 0) {
      bizDonutRaw.push({
        id: `biz-inc-${idx}-${row.businessName.toLowerCase().replace(/\s+/g, '-')}`,
        label: `${row.businessName} (Income)`,
        amount: row.income,
        color: baseColor,
        count: row.recordsCount,
        subtitle: `Expense: ₹${row.expense.toLocaleString('en-IN')}`,
      });
    }
    if (row.expense > 0) {
      bizDonutRaw.push({
        id: `biz-exp-${idx}-${row.businessName.toLowerCase().replace(/\s+/g, '-')}`,
        label: `${row.businessName} (Expense)`,
        amount: row.expense,
        color: row.income > 0 ? '#F43F5E' : baseColor,
        count: row.recordsCount,
        subtitle: `Income: ₹${row.income.toLocaleString('en-IN')}`,
      });
    }
  });

  return {
    incomeDistribution,
    incomeTotal,
    expenseDistribution,
    expenseTotal,
    bankBalances,
    bankBalancesTotal,
    cashVsBank,
    cashVsBankTotal,
    savingsPercentage: {
      slices: savingsSlices,
      savingsRatePercent,
      netSavingsAmount: netSavingsRaw,
      totalIncome: incomeTotal,
      totalExpenses: expenseTotal,
      goalsSavedTotal,
      goalsTargetTotal,
      mode: savingsMode,
    },
    personalVsBusiness: {
      slices: personalVsBusinessSlices,
      personalTotal,
      businessTotal,
      grandTotal: personalTotal + businessTotal,
    },
    businessWiseIncomeExpense: {
      slices: normalizeSlices(bizDonutRaw),
      totalBusinessIncome,
      totalBusinessExpense,
      totalBusinessNet: totalBusinessIncome - totalBusinessExpense,
      rows: businessRows,
    },
  };
}

const TEN_CATEGORY_DEFS: Array<{
  id: ExpenseAnalysisCategoryId;
  label: string;
  color: string;
}> = [
  { id: 'house_rent', label: 'House Rent', color: '#2563EB' },
  { id: 'bescom', label: 'BESCOM', color: '#D97706' },
  { id: 'groceries', label: 'Groceries', color: '#059669' },
  { id: 'food', label: 'Food', color: '#EA580C' },
  { id: 'education', label: 'Education', color: '#7C3AED' },
  { id: 'medical', label: 'Medical', color: '#DC2626' },
  { id: 'transport', label: 'Transport', color: '#0284C7' },
  { id: 'salaries', label: 'Salaries', color: '#0D9488' },
  { id: 'business', label: 'Business expenses', color: '#4F46E5' },
  { id: 'other', label: 'Other expenses', color: '#64748B' },
];

export function classifyExpenseAnalysisCategory(exp: ExpenseRecord): ExpenseAnalysisCategoryId {
  if (isHouseRentExpenseRecord(exp)) return 'house_rent';
  if (isBescomExpenseRecord(exp)) return 'bescom';

  const text = `${exp.categoryName || ''} ${exp.subcategory || ''} ${exp.payee || ''} ${exp.description || ''}`
    .toLowerCase();

  if (
    text.includes('house rent') ||
    text.includes('home rent') ||
    /\brent\b/.test(text)
  ) {
    return 'house_rent';
  }
  if (text.includes('bescom') || text.includes('electricity') || text.includes('power bill')) {
    return 'bescom';
  }
  if (isBusinessTaggedExpense(exp)) {
    return 'business';
  }
  if (
    text.includes('salary') ||
    text.includes('salaries') ||
    text.includes('wages') ||
    text.includes('maid') ||
    text.includes('staff pay') ||
    text.includes('househelp')
  ) {
    return 'salaries';
  }
  if (
    text.includes('medical') ||
    text.includes('medicine') ||
    text.includes('pharmacy') ||
    text.includes('hospital') ||
    text.includes('clinic') ||
    text.includes('doctor') ||
    text.includes('health') ||
    text.includes('dental') ||
    text.includes('diagnostic')
  ) {
    return 'medical';
  }
  if (
    text.includes('tuition') ||
    text.includes('school') ||
    text.includes('education') ||
    text.includes('college') ||
    text.includes('coaching') ||
    text.includes('dance class') ||
    text.includes('music class') ||
    text.includes('stationery') ||
    text.includes('textbook')
  ) {
    return 'education';
  }
  if (
    text.includes('petrol') ||
    text.includes('diesel') ||
    text.includes('fuel') ||
    text.includes('transport') ||
    text.includes('uber') ||
    text.includes('ola') ||
    text.includes('rapido') ||
    text.includes('metro') ||
    text.includes('bus ') ||
    text.includes('train') ||
    text.includes('flight') ||
    text.includes('auto') ||
    text.includes('cab') ||
    text.includes('parking') ||
    text.includes('toll') ||
    text.includes('travel')
  ) {
    return 'transport';
  }
  if (
    text.includes('grocer') ||
    text.includes('kirana') ||
    text.includes('supermarket') ||
    text.includes('vegetable') ||
    text.includes('fruit') ||
    text.includes('provision') ||
    text.includes('ration') ||
    text.includes('milk') ||
    text.includes('dairy')
  ) {
    return 'groceries';
  }
  if (
    text.includes('food') ||
    text.includes('meal') ||
    text.includes('bakery') ||
    text.includes('restaurant') ||
    text.includes('dining') ||
    text.includes('hotel') ||
    text.includes('tiffin') ||
    text.includes('snack') ||
    text.includes('coffee') ||
    text.includes('tea ') ||
    text.includes('lunch') ||
    text.includes('dinner') ||
    text.includes('breakfast') ||
    text.includes('swiggy') ||
    text.includes('zomato')
  ) {
    return 'food';
  }
  return 'other';
}

export function computeTenCategoryExpenseAnalysis(
  db: FamilyFinanceDB,
  fromDate: string,
  toDate: string
): TenCategoryExpenseAnalysisResult {
  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;
  const { prevFromDate, prevToDate } = getPreviousComparisonRange(start, end);

  const curTotals = new Map<ExpenseAnalysisCategoryId, number>();
  const curCounts = new Map<ExpenseAnalysisCategoryId, number>();
  const curRecords = new Map<ExpenseAnalysisCategoryId, ExpenseAnalysisDrilldownItem[]>();
  const prevTotals = new Map<ExpenseAnalysisCategoryId, number>();

  for (const def of TEN_CATEGORY_DEFS) {
    curTotals.set(def.id, 0);
    curCounts.set(def.id, 0);
    curRecords.set(def.id, []);
    prevTotals.set(def.id, 0);
  }

  const inCur = (d?: string) => {
    const day = String(d || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= start && day <= end;
  };
  const inPrev = (d?: string) => {
    const day = String(d || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= prevFromDate && day <= prevToDate;
  };

  for (const exp of db.expenses || []) {
    const amt = Number(exp.amount || 0);
    if (amt <= 0) continue;
    const catId = classifyExpenseAnalysisCategory(exp);
    if (inCur(exp.date)) {
      curTotals.set(catId, (curTotals.get(catId) || 0) + amt);
      curCounts.set(catId, (curCounts.get(catId) || 0) + 1);
      curRecords.get(catId)!.push({
        id: exp.id,
        date: exp.date,
        title: exp.payee || exp.categoryName,
        subtitle: `${exp.categoryName}${exp.paymentMethod ? ` · ${exp.paymentMethod}` : ''}${
          exp.description ? ` — ${exp.description}` : ''
        }`,
        amount: amt,
        status: exp.paymentStatus === 'paid' ? 'Paid' : 'Pending',
      });
    } else if (inPrev(exp.date)) {
      prevTotals.set(catId, (prevTotals.get(catId) || 0) + amt);
    }
  }

  for (const biz of db.businessRecords || []) {
    const bExp = getBusinessRecordExpenseAmount(biz);
    if (bExp <= 0) continue;
    if (inCur(biz.date)) {
      curTotals.set('business', (curTotals.get('business') || 0) + bExp);
      curCounts.set('business', (curCounts.get('business') || 0) + 1);
      curRecords.get('business')!.push({
        id: `biz-${biz.id}`,
        date: biz.date,
        title: biz.businessName ? `${biz.businessName} · ${biz.sourceName}` : biz.sourceName,
        subtitle: biz.entryType === 'expense' ? 'Business Expense' : 'Business Deductions & Fees',
        amount: bExp,
        status: biz.paymentStatus === 'pending' ? 'Pending' : 'Recorded',
      });
    } else if (inPrev(biz.date)) {
      prevTotals.set('business', (prevTotals.get('business') || 0) + bExp);
    }
  }

  const totalAmount = Array.from(curTotals.values()).reduce((s, v) => s + v, 0);
  const previousTotalAmount = Array.from(prevTotals.values()).reduce((s, v) => s + v, 0);

  const calcChange = (
    cur: number,
    prev: number
  ): { changePercent: number | null; direction: 'up' | 'down' | 'flat' | 'new' } => {
    if (prev === 0 && cur === 0) return { changePercent: 0, direction: 'flat' };
    if (prev === 0 && cur > 0) return { changePercent: null, direction: 'new' };
    const pct = Math.round(((cur - prev) / prev) * 1000) / 10;
    return {
      changePercent: pct,
      direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat',
    };
  };

  const overallCmp = calcChange(totalAmount, previousTotalAmount);

  const categories: TenCategoryExpenseItem[] = TEN_CATEGORY_DEFS.map((def) => {
    const amount = curTotals.get(def.id) || 0;
    const previousAmount = prevTotals.get(def.id) || 0;
    const sharePercent =
      totalAmount > 0 ? Math.round((amount / totalAmount) * 1000) / 10 : 0;
    const cmp = calcChange(amount, previousAmount);
    return {
      id: def.id,
      label: def.label,
      color: def.color,
      amount,
      previousAmount,
      sharePercent,
      changePercent: cmp.changePercent,
      comparisonDirection: cmp.direction,
      count: curCounts.get(def.id) || 0,
      records: (curRecords.get(def.id) || []).sort((a, b) => b.date.localeCompare(a.date)),
    };
  });

  return {
    fromDate: start,
    toDate: end,
    prevFromDate,
    prevToDate,
    totalAmount,
    previousTotalAmount,
    overallChangePercent: overallCmp.changePercent,
    categories,
  };
}


export function buildLatestTransactionsFeed(
  db: FamilyFinanceDB,
  maxItems: number = 10
): LatestTransactionFeedItem[] {
  const accountNameById = new Map(
    (db.bankAccounts || []).map((a) => [a.id, a.nickname || a.name])
  );
  const items: LatestTransactionFeedItem[] = [];

  for (const inc of db.incomes || []) {
    items.push({
      id: `inc-${inc.id}`,
      date: inc.date || '',
      kind: 'income',
      title: inc.source || 'Family Income',
      subtitle: inc.description || inc.category || 'Credit',
      amount: Number(inc.amount || 0),
      accountName: accountNameById.get(inc.bankAccountId) || 'Bank',
      status: inc.incomeStatus === 'expected' ? 'expected' : 'received',
      enteredBy: inc.receivedBy,
      sortTimestamp: `${inc.date || ''}T${inc.updatedAt || ''}`,
    });
  }

  for (const exp of db.expenses || []) {
    items.push({
      id: `exp-${exp.id}`,
      date: exp.date || '',
      kind: 'expense',
      title: exp.categoryName || 'Expense',
      subtitle: exp.payee || exp.description || 'Expense',
      amount: Number(exp.amount || 0),
      accountName: accountNameById.get(exp.bankAccountId) || exp.paymentMethod || 'Account',
      status: exp.paymentStatus,
      enteredBy: exp.enteredBy,
      sortTimestamp: `${exp.date || ''}T${exp.updatedAt || ''}`,
    });
  }

  for (const tr of db.bankTransfers || []) {
    const fromName = accountNameById.get(tr.fromAccountId) || tr.fromAccountId;
    const toName = accountNameById.get(tr.toAccountId) || tr.toAccountId;
    items.push({
      id: `tr-${tr.id}`,
      date: tr.date || '',
      kind: 'transfer',
      title: 'Bank Transfer',
      subtitle: `${fromName} → ${toName}`,
      amount: Number(tr.amount || 0),
      accountName: `${fromName} → ${toName}`,
      status: 'transferred',
      enteredBy: tr.enteredBy,
      sortTimestamp: `${tr.date || ''}T${tr.updatedAt || ''}`,
    });
  }

  for (const biz of db.businessRecords || []) {
    const amt =
      biz.entryType === 'expense'
        ? Number(biz.advertisingExpenses || 0) +
          Number(biz.groceryDeductions || 0) +
          Number(biz.otherExpenses || 0)
        : Number(biz.actualBankReceived || biz.netSettlement || 0);
    if (amt <= 0) continue;
    items.push({
      id: `biz-${biz.id}`,
      date: biz.date || '',
      kind: 'business',
      title: biz.businessName ? `${biz.businessName} • ${biz.sourceName}` : biz.sourceName,
      subtitle: biz.entryType === 'expense' ? 'Business Expense' : 'Business Settlement',
      amount: amt,
      accountName: accountNameById.get(biz.bankAccountId) || 'Business',
      status: biz.paymentStatus || 'paid',
      sortTimestamp: `${biz.date || ''}T${biz.updatedAt || ''}`,
    });
  }

  for (const loan of db.loans || []) {
    for (const lp of loan.paymentHistory || []) {
      items.push({
        id: `loan-${lp.id}`,
        date: lp.date || '',
        kind: 'loan',
        title: `Loan EMI • ${loan.name}`,
        subtitle: lp.notes || loan.lender || 'EMI',
        amount: Number(lp.amount || 0),
        accountName: lp.bankAccountId ? accountNameById.get(lp.bankAccountId) || 'Bank' : 'Bank',
        status: 'paid',
        sortTimestamp: `${lp.date || ''}`,
      });
    }
  }

  for (const chitti of db.chittis || []) {
    for (const cp of chitti.paymentHistory || []) {
      if (!isChittiBankDebitEntry(cp)) continue;
      items.push({
        id: `chitti-${cp.id}`,
        date: cp.date || '',
        kind: 'chitti',
        title: `Chitty • ${chitti.name}`,
        subtitle: `${cp.biddingType === 'double' ? 'Double Bidding (2 Mo)' : 'Single Bidding (1 Mo)'}${cp.notes ? ` · ${cp.notes}` : ''}`,
        amount: Number(cp.amountPaid || 0),
        accountName: cp.bankAccountId
          ? accountNameById.get(cp.bankAccountId) || cp.paymentMethod || 'Account'
          : cp.paymentMethod || 'Account',
        status: 'paid',
        sortTimestamp: `${cp.date || ''}T${cp.updatedAt || ''}`,
      });
    }
  }

  if (db.settings?.modules?.rentalHouses !== false) {
    for (const rl of db.rentLeaseEntries || []) {
      const isInflow = rl.entryType === 'rent_received' || rl.entryType === 'lease_received';
      const labelMap = {
        rent_paid: 'Rent Paid',
        rent_received: 'Rent Received',
        lease_paid: 'Lease Paid',
        lease_received: 'Lease Received',
      } as const;
      items.push({
        id: `rl-${rl.id}`,
        date: rl.date || '',
        kind: isInflow ? 'income' : 'expense',
        title: `${labelMap[rl.entryType] || 'Rent & Lease'} • ${rl.propertyName}`,
        subtitle: rl.description || rl.partyName || rl.paymentMethod || 'Rent & Lease',
        amount: Number(rl.amount || 0),
        accountName: accountNameById.get(rl.bankAccountId) || rl.paymentMethod || 'Account',
        status: rl.status || (isInflow ? 'received' : 'paid'),
        enteredBy: rl.enteredBy,
        sortTimestamp: `${rl.date || ''}T${rl.updatedAt || ''}`,
      });
    }
  }

  return items
    .sort((a, b) => b.sortTimestamp.localeCompare(a.sortTimestamp))
    .slice(0, Math.max(1, maxItems));
}

export function computeMonthlyIncomeExpenseSeries(
  db: FamilyFinanceDB,
  anchorMonth: string
): MonthlyIncomeExpensePoint {
  const ym = /^\d{4}-\d{2}$/.test(anchorMonth) ? anchorMonth : getISTYearMonth();
  const income = (db.incomes || [])
    .filter((i) => i.date?.startsWith(ym) && i.incomeStatus !== 'expected')
    .reduce((s, i) => s + Number(i.amount || 0), 0);
  const expenses = (db.expenses || [])
    .filter((e) => e.date?.startsWith(ym))
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  const savings = income - expenses;
  return {
    monthKey: ym,
    label: formatISTMonthLabel(ym, 'short'),
    income,
    expenses,
    savings,
    difference: savings,
  };
}

export function computeExpenseCategorySeries(
  expenses: ExpenseRecord[] = [],
  categories: Category[] = [],
  fromDate: string,
  toDate: string
): ExpenseCategoryChartPoint[] {
  const filtered = filterExpensesByDateRange(expenses, fromDate, toDate);
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const totals = new Map<string, { categoryId: string; categoryName: string; color: string; amount: number; count: number }>();

  for (const exp of filtered) {
    const amt = Number(exp.amount || 0);
    if (amt <= 0) continue;
    const matched = catMap.get(exp.categoryId);
    const key = exp.categoryId || exp.categoryName || 'other';
    const existing = totals.get(key);
    if (existing) {
      existing.amount += amt;
      existing.count += 1;
    } else {
      totals.set(key, {
        categoryId: key,
        categoryName: matched?.name || exp.categoryName || 'Other Expenses',
        color: matched?.color || '#2563EB',
        amount: amt,
        count: 1,
      });
    }
  }

  const grandTotal = Array.from(totals.values()).reduce((s, item) => s + item.amount, 0);
  if (grandTotal <= 0) return [];

  return Array.from(totals.values())
    .filter((item) => item.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((item) => ({
      ...item,
      percentage: Math.round((item.amount / grandTotal) * 1000) / 10,
    }));
}

export function computeMonthlyTrendSeries(
  db: FamilyFinanceDB,
  endMonth: string,
  monthsCount: 3 | 6 | 12 = 6
): MonthlyTrendPoint[] {
  const anchor = /^\d{4}-\d{2}$/.test(endMonth) ? endMonth : getISTYearMonth();
  const points: MonthlyTrendPoint[] = [];

  for (let offset = -(monthsCount - 1); offset <= 0; offset++) {
    const ym = shiftYearMonth(anchor, offset);
    const income = (db.incomes || [])
      .filter((i) => i.date?.startsWith(ym) && i.incomeStatus !== 'expected')
      .reduce((s, i) => s + Number(i.amount || 0), 0);
    const expenses = (db.expenses || [])
      .filter((e) => e.date?.startsWith(ym))
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    points.push({
      monthKey: ym,
      label: formatISTMonthLabel(ym, 'short'),
      income,
      expenses,
      savings: income - expenses,
    });
  }

  return points;
}

export function findDuplicateTransactionMatch(
  db: FamilyFinanceDB,
  candidate: {
    kind: 'expense' | 'income' | 'transfer';
    id?: string;
    date: string;
    amount: number;
    categoryId?: string;
    payeeOrSource?: string;
    fromAccountId?: string;
    toAccountId?: string;
  }
): DuplicateCheckResult {
  const amt = Number(candidate.amount || 0);
  if (!Number.isFinite(amt) || amt <= 0) return { hasDuplicate: false };
  const dateDay = String(candidate.date || '').slice(0, 10);
  const normText = (s?: string) => String(s || '').trim().toLowerCase();

  if (candidate.kind === 'expense') {
    const payeeNorm = normText(candidate.payeeOrSource);
    const match = (db.expenses || []).find((e) => {
      if (candidate.id && e.id === candidate.id) return false;
      if (String(e.date || '').slice(0, 10) !== dateDay) return false;
      if (Math.abs(Number(e.amount || 0) - amt) > 0.01) return false;
      const sameCategory = candidate.categoryId ? e.categoryId === candidate.categoryId : true;
      const samePayee = payeeNorm ? normText(e.payee) === payeeNorm : true;
      return sameCategory && samePayee;
    });
    if (match) {
      return {
        hasDuplicate: true,
        matchedRecordId: match.id,
        matchedSummary: `${match.categoryName} • ₹${match.amount} (${match.payee}) on ${match.date}`,
      };
    }
  } else if (candidate.kind === 'income') {
    const srcNorm = normText(candidate.payeeOrSource);
    const match = (db.incomes || []).find((i) => {
      if (candidate.id && i.id === candidate.id) return false;
      if (String(i.date || '').slice(0, 10) !== dateDay) return false;
      if (Math.abs(Number(i.amount || 0) - amt) > 0.01) return false;
      return srcNorm ? normText(i.source) === srcNorm : true;
    });
    if (match) {
      return {
        hasDuplicate: true,
        matchedRecordId: match.id,
        matchedSummary: `${match.source} • ₹${match.amount} on ${match.date}`,
      };
    }
  } else if (candidate.kind === 'transfer') {
    const match = (db.bankTransfers || []).find((t) => {
      if (candidate.id && t.id === candidate.id) return false;
      if (String(t.date || '').slice(0, 10) !== dateDay) return false;
      if (Math.abs(Number(t.amount || 0) - amt) > 0.01) return false;
      return (
        t.fromAccountId === candidate.fromAccountId &&
        t.toAccountId === candidate.toAccountId
      );
    });
    if (match) {
      return {
        hasDuplicate: true,
        matchedRecordId: match.id,
        matchedSummary: `Transfer ₹${match.amount} on ${match.date}`,
      };
    }
  }

  return { hasDuplicate: false };
}

export interface PrimaryBalanceIndicator {
  id:
    | 'available_balance'
    | 'bank_balance'
    | 'cash_in_hand'
    | 'total_income'
    | 'total_expenses'
    | 'monthly_expense_limit';
  label: string;
  amount: number;
  percentage: number;
  displayPercentage: number;
  subtitle: string;
  accentColor: string;
  trackColor?: string;
  badgeColorClass?: string;
}

const clampPercent = (val: number): number => {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val * 10) / 10));
};

const round1 = (val: number): number => {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
};

export interface PrimaryBalanceIndicatorOptions {
  monthlyLimitAmount?: number;
  zeroDenominatorSafe?: boolean;
}

/**
 * Deterministic calculation for the 4 hero circular indicators under TOTAL AVAILABLE BALANCE:
 * 1. Bank Balance (% of Total Available Balance)
 * 2. Cash in Hand (% of Total Available Balance)
 * 3. Total Income (% of income distribution — primary source share or received vs expected+received)
 * 4. Total Expenses (% of configured Monthly Expense Limit when provided, or period income spent)
 */
export function computePrimaryBalanceIndicators(
  overview: DashboardFinancialOverview,
  donuts: DashboardDonutDatasets,
  options?: PrimaryBalanceIndicatorOptions
): PrimaryBalanceIndicator[] {
  const avail = Math.max(0, Number(overview.availableBalance || 0));
  const bankAmt = Number(overview.totalBankBalance || 0);
  const cashAmt = Number(overview.cashInHand || 0);
  const incomeAmt = Math.max(0, Number(overview.totalIncome || 0));
  const expenseAmt = Math.max(0, Number(overview.totalExpenses || 0));
  const limitAmt = Math.max(0, Number(options?.monthlyLimitAmount || 0));

  const bankShare = avail > 0 && bankAmt > 0 ? clampPercent((bankAmt / avail) * 100) : 0;
  const cashShare = avail > 0 && cashAmt > 0 ? clampPercent((cashAmt / avail) * 100) : 0;

  const topIncomeSlice = donuts.incomeDistribution[0];
  let incomeShare = 0;
  let incomeSubtitle = 'No received income in period';
  if (incomeAmt > 0) {
    if (topIncomeSlice && donuts.incomeDistribution.length > 1) {
      incomeShare = clampPercent(topIncomeSlice.percentage);
      incomeSubtitle = `Top: ${topIncomeSlice.label} (${incomeShare}% share)`;
    } else if (topIncomeSlice) {
      incomeShare = 100;
      incomeSubtitle = `${topIncomeSlice.label} · 100% of income`;
    } else {
      incomeShare = 100;
      incomeSubtitle = '100% of period income';
    }
  } else if (overview.expectedIncome > 0) {
    incomeSubtitle = `Expected: ₹${Math.round(overview.expectedIncome).toLocaleString('en-IN')}`;
  }

  let expensePctDisplay = 0;
  let expenseRingPct = 0;
  let expenseSubtitle = 'No expenses recorded';
  if (limitAmt > 0) {
    const rawPct = round1((expenseAmt / limitAmt) * 100);
    expensePctDisplay = Math.max(0, rawPct);
    expenseRingPct = clampPercent(rawPct);
    expenseSubtitle = `${expensePctDisplay}% of ₹${Math.round(limitAmt).toLocaleString('en-IN')} limit`;
  } else if (incomeAmt > 0) {
    const rawPct = round1((expenseAmt / incomeAmt) * 100);
    expensePctDisplay = Math.max(0, rawPct);
    expenseRingPct = clampPercent(rawPct);
    expenseSubtitle = `${expensePctDisplay}% of period income`;
  } else if (expenseAmt > 0) {
    if (options?.zeroDenominatorSafe) {
      expensePctDisplay = 0;
      expenseRingPct = 0;
      expenseSubtitle = 'Set a monthly expense limit to track %';
    } else {
      expensePctDisplay = 100;
      expenseRingPct = 100;
      expenseSubtitle = 'No received income in period';
    }
  }

  return [
    {
      id: 'bank_balance',
      label: 'Bank Balance',
      amount: bankAmt,
      percentage: bankShare,
      displayPercentage: bankShare,
      subtitle: avail > 0 ? `${bankShare}% of available balance` : 'No bank balance',
      accentColor: '#047857',
      trackColor: '#E5E7EB',
      badgeColorClass: 'text-[#047857] bg-[#ECFDF5]',
    },
    {
      id: 'cash_in_hand',
      label: 'Cash in Hand',
      amount: cashAmt,
      percentage: cashShare,
      displayPercentage: cashShare,
      subtitle: avail > 0 ? `${cashShare}% of available balance` : 'No cash balance',
      accentColor: '#D4AF37',
      trackColor: '#E5E7EB',
      badgeColorClass: 'text-[#8C6D23] bg-[#FDF8EC]',
    },
    {
      id: 'total_income',
      label: 'Total Income',
      amount: incomeAmt,
      percentage: incomeShare,
      displayPercentage: incomeShare,
      subtitle: incomeSubtitle,
      accentColor: '#064E3B',
      trackColor: '#E5E7EB',
      badgeColorClass: 'text-[#064E3B] bg-[#ECFDF5]',
    },
    {
      id: 'total_expenses',
      label: 'Total Expenses',
      amount: expenseAmt,
      percentage: expenseRingPct,
      displayPercentage: expensePctDisplay,
      subtitle: expenseSubtitle,
      accentColor: '#BE123C',
      trackColor: '#E5E7EB',
      badgeColorClass: 'text-rose-700 bg-rose-50',
    },
  ];
}

export const OVERALL_MONTHLY_LIMIT_CATEGORY_ID = '__overall_monthly_limit__';
export const OVERALL_MONTHLY_LIMIT_CATEGORY_NAME = 'Overall Monthly Expense Limit';

export interface MonthlyExpenseBudgetHistoryPoint {
  monthKey: string;
  label: string;
  spentAmount: number;
  limitAmount: number;
  remainingAmount: number;
  percentUsed: number;
  status: 'unset' | 'healthy' | 'warning' | 'exceeded';
}

export interface MonthlyExpenseBudgetStatus {
  monthKey: string;
  monthLabel: string;
  ruleId: string | null;
  ruleScope: 'month' | 'recurring' | null;
  limitAmount: number;
  spentAmount: number;
  remainingAmount: number;
  overBudgetAmount: number;
  percentUsed: number;
  ringPercentage: number;
  alertThresholdPercent: number;
  status: 'unset' | 'healthy' | 'warning' | 'exceeded';
  history: MonthlyExpenseBudgetHistoryPoint[];
}

export function computeMonthlyExpenseBudgetStatus(
  db: FamilyFinanceDB,
  yearMonth?: string,
  monthsHistoryCount = 6
): MonthlyExpenseBudgetStatus {
  const ym = yearMonth && /^\d{4}-\d{2}$/.test(yearMonth) ? yearMonth : getISTYearMonth();
  const budgets = db.budgets || [];
  const expenses = db.expenses || [];

  const findOverallRuleForMonth = (targetYm: string) => {
    const exact = budgets.find(
      (b) => b.categoryId === OVERALL_MONTHLY_LIMIT_CATEGORY_ID && b.monthKey === targetYm
    );
    if (exact) return { rule: exact, scope: 'month' as const };
    const recurring = budgets.find(
      (b) => b.categoryId === OVERALL_MONTHLY_LIMIT_CATEGORY_ID && b.monthKey === 'recurring'
    );
    if (recurring) return { rule: recurring, scope: 'recurring' as const };
    return { rule: undefined, scope: null };
  };

  const evaluateMonth = (targetYm: string) => {
    const { rule, scope } = findOverallRuleForMonth(targetYm);
    const limitAmount = Math.max(0, Number(rule?.limitAmount || 0));
    const threshold = Math.max(10, Math.min(100, Number(rule?.alertThresholdPercent || 80)));
    const spentAmount = expenses
      .filter((e) => e.date?.startsWith(targetYm))
      .reduce((s, e) => s + Number(e.amount || 0), 0);

    const remainingAmount = limitAmount > 0 ? Math.max(0, limitAmount - spentAmount) : 0;
    const overBudgetAmount = limitAmount > 0 ? Math.max(0, spentAmount - limitAmount) : 0;
    const percentUsed =
      limitAmount > 0 ? Math.max(0, Math.round((spentAmount / limitAmount) * 1000) / 10) : 0;
    const ringPercentage = limitAmount > 0 ? Math.min(100, percentUsed) : 0;
    const status: 'unset' | 'healthy' | 'warning' | 'exceeded' =
      limitAmount <= 0
        ? 'unset'
        : spentAmount > limitAmount
          ? 'exceeded'
          : percentUsed >= threshold
            ? 'warning'
            : 'healthy';

    return {
      ruleId: rule?.id || null,
      ruleScope: scope,
      limitAmount,
      spentAmount,
      remainingAmount,
      overBudgetAmount,
      percentUsed,
      ringPercentage,
      alertThresholdPercent: threshold,
      status,
    };
  };

  const current = evaluateMonth(ym);
  const history: MonthlyExpenseBudgetHistoryPoint[] = [];
  const safeCount = Math.max(1, Math.min(12, monthsHistoryCount));
  for (let offset = -(safeCount - 1); offset <= 0; offset++) {
    const mKey = shiftYearMonth(ym, offset);
    const evalMonth = evaluateMonth(mKey);
    history.push({
      monthKey: mKey,
      label: formatISTMonthLabel(mKey, 'short'),
      spentAmount: evalMonth.spentAmount,
      limitAmount: evalMonth.limitAmount,
      remainingAmount: evalMonth.limitAmount > 0 ? evalMonth.limitAmount - evalMonth.spentAmount : 0,
      percentUsed: evalMonth.percentUsed,
      status: evalMonth.status,
    });
  }

  return {
    monthKey: ym,
    monthLabel: formatISTMonthLabel(ym, 'long'),
    ...current,
    history,
  };
}

export interface LoansDashboardSummary {
  totalLoans: number;
  activeLoansCount: number;
  totalRemaining: number;
  totalMonthlyEmi: number;
  nextDueDate: string | null;
  nextDueLoanName: string | null;
  nextDueAmount: number;
  nextDueDaysAway: number | null;
}

export function computeLoansDashboardSummary(
  db: FamilyFinanceDB,
  referenceDateStr?: string
): LoansDashboardSummary {
  const today =
    referenceDateStr && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateStr)
      ? referenceDateStr
      : getISTDateString();
  const loans = db.loans || [];
  if (loans.length === 0) {
    return {
      totalLoans: 0,
      activeLoansCount: 0,
      totalRemaining: 0,
      totalMonthlyEmi: 0,
      nextDueDate: null,
      nextDueLoanName: null,
      nextDueAmount: 0,
      nextDueDaysAway: null,
    };
  }

  const activeLoans = loans.filter((l) => Number(l.remainingBalance || 0) > 0);
  const totalRemaining = loans.reduce((s, l) => s + Math.max(0, Number(l.remainingBalance || 0)), 0);
  const totalMonthlyEmi = activeLoans.reduce((s, l) => s + Math.max(0, Number(l.emiAmount || 0)), 0);

  const [yStr, mStr, dStr] = today.split('-');
  const todayYear = parseInt(yStr, 10);
  const todayMonth = parseInt(mStr, 10);
  const todayDay = parseInt(dStr, 10);
  const currentYm = `${yStr}-${mStr}`;
  const nextYm = shiftYearMonth(currentYm, 1);

  const buildDateForDay = (ymKey: string, dueDayRaw: number): string => {
    const [yy, mm] = ymKey.split('-').map((n) => parseInt(n, 10));
    const maxDays = getMonthDaysCount(yy, mm);
    const clampedDay = Math.max(1, Math.min(maxDays, Math.round(dueDayRaw || 1)));
    return `${ymKey}-${String(clampedDay).padStart(2, '0')}`;
  };

  let bestLoan: { date: string; name: string; emi: number; daysAway: number } | null = null;
  for (const loan of activeLoans) {
    const dueDay = Number(loan.paymentDueDate || 5);
    const ymCandidate = dueDay >= todayDay ? currentYm : nextYm;
    const dueDate = buildDateForDay(ymCandidate, dueDay);
    const [dy, dm, dd] = dueDate.split('-').map((n) => parseInt(n, 10));
    const diffDays = Math.round(
      (Date.UTC(dy, dm - 1, dd, 12) - Date.UTC(todayYear, todayMonth - 1, todayDay, 12)) / 86400000
    );
    if (!bestLoan || dueDate < bestLoan.date) {
      bestLoan = {
        date: dueDate,
        name: loan.name,
        emi: Number(loan.emiAmount || 0),
        daysAway: diffDays,
      };
    }
  }

  return {
    totalLoans: loans.length,
    activeLoansCount: activeLoans.length,
    totalRemaining,
    totalMonthlyEmi,
    nextDueDate: bestLoan?.date || null,
    nextDueLoanName: bestLoan?.name || null,
    nextDueAmount: bestLoan?.emi || 0,
    nextDueDaysAway: bestLoan?.daysAway ?? null,
  };
}

export interface GoldDashboardSummary {
  goalCount: number;
  activeCount: number;
  totalCurrentValue: number;
  totalTargetValue: number;
  totalGrams: number;
  goals: Array<{
    id: string;
    name: string;
    goldGrams: number;
    currentAmount: number;
    targetAmount: number;
  }>;
}

export function computeGoldDashboardSummary(db: FamilyFinanceDB): GoldDashboardSummary {
  const matched = (db.savingsGoals || []).filter((goal) => {
    const invType = String(goal.investmentType || '').toLowerCase();
    const name = String(goal.name || '');
    return (
      invType.includes('gold') ||
      Number(goal.goldGrams || 0) > 0 ||
      /\bgold\b|\bsovereign\b|\bcoin\b|\bjewell?ery\b/i.test(name)
    );
  });

  if (matched.length === 0) {
    return {
      goalCount: 0,
      activeCount: 0,
      totalCurrentValue: 0,
      totalTargetValue: 0,
      totalGrams: 0,
      goals: [],
    };
  }

  let totalCurrentValue = 0;
  let totalTargetValue = 0;
  let totalGrams = 0;
  let activeCount = 0;

  const goals = matched.map((g) => {
    const cur = Math.max(0, Number(g.currentAmount || 0));
    const tgt = Math.max(0, Number(g.targetAmount || 0));
    const grams = Math.max(0, Number(g.goldGrams || 0));
    totalCurrentValue += cur;
    totalTargetValue += tgt;
    totalGrams += grams;
    if (tgt <= 0 || cur < tgt) activeCount += 1;
    return {
      id: g.id,
      name: g.name,
      goldGrams: grams,
      currentAmount: cur,
      targetAmount: tgt,
    };
  });

  return {
    goalCount: matched.length,
    activeCount,
    totalCurrentValue,
    totalTargetValue,
    totalGrams: Math.round(totalGrams * 1000) / 1000,
    goals,
  };
}

export function isBusinessBankAccount(acc: BankAccount, db: FamilyFinanceDB): boolean {
  const linkedToProfile = (db.businessProfiles || []).some(
    (bp) => bp.defaultBankAccountId && bp.defaultBankAccountId === acc.id
  );
  if (linkedToProfile) return true;
  const notes = String(acc.notes || '').toLowerCase();
  const name = String(acc.nickname || acc.name || '').toLowerCase();
  return notes.includes('business') || /\bbusiness\b/.test(name);
}

/**
 * Non-destructive view filter that excludes business accounts, business expenses,
 * and business ledger settlements when the customer enables Family/Business separation.
 */
export function applyFamilyBusinessSeparation(
  db: FamilyFinanceDB,
  separateBusiness: boolean
): FamilyFinanceDB {
  if (!separateBusiness) return db;
  const businessAccountIds = new Set(
    (db.bankAccounts || [])
      .filter((acc) => isBusinessBankAccount(acc, db))
      .map((acc) => acc.id)
  );
  return {
    ...db,
    bankAccounts: (db.bankAccounts || []).filter((acc) => !businessAccountIds.has(acc.id)),
    expenses: (db.expenses || []).filter(
      (exp) =>
        exp.categoryId !== 'cat-business-expenses' &&
        !isBusinessTaggedExpense(exp) &&
        !businessAccountIds.has(exp.bankAccountId)
    ),
    incomes: (db.incomes || []).filter((inc) => !businessAccountIds.has(inc.bankAccountId)),
    businessRecords: [],
  };
}

export type ExpensePeriodPopupPreset =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_week'
  | 'this_month'
  | 'previous_month'
  | 'custom_range';

export interface ExpensePeriodPopupSummary {
  preset: ExpensePeriodPopupPreset;
  range: ResolvedDashboardRange;
  totalIncome: number;
  totalExpenses: number;
  netBalance: number;
  incomeCount: number;
  expenseCount: number;
  paidExpenses: number;
  pendingExpenses: number;
  cashTotal: number;
  upiTotal: number;
  bankTotal: number;
  topCategories: Array<{
    categoryId: string;
    categoryName: string;
    color: string;
    totalAmount: number;
    count: number;
  }>;
}

export function computeExpensePeriodPopupSummary(
  db: FamilyFinanceDB,
  preset: ExpensePeriodPopupPreset,
  options?: {
    referenceDateStr?: string;
    selectedMonth?: string;
    customFromDate?: string;
    customToDate?: string;
  }
): ExpensePeriodPopupSummary {
  const range = resolveDashboardDateRange(preset, options);
  const overview = summarizeDashboardFinancialOverview(
    db,
    range.fromDate,
    range.toDate,
    options?.referenceDateStr
  );
  const expenseSummary = summarizeExpensesForRange(
    db.expenses || [],
    db.categories || [],
    db.bankAccounts || [],
    range.fromDate,
    range.toDate
  );
  const totalIncome = overview.totalIncome;
  const totalExpenses = overview.totalExpenses;

  return {
    preset,
    range,
    totalIncome,
    totalExpenses,
    netBalance: totalIncome - totalExpenses,
    incomeCount: overview.incomeCount,
    expenseCount: overview.expenseCount,
    paidExpenses: expenseSummary.paidAmount,
    pendingExpenses: expenseSummary.pendingAmount,
    cashTotal: expenseSummary.cashTotal,
    upiTotal: expenseSummary.upiTotal,
    bankTotal: expenseSummary.bankTotal,
    topCategories: expenseSummary.categoryBreakdown.slice(0, 5).map((cat) => ({
      categoryId: cat.categoryId,
      categoryName: cat.categoryName,
      color: cat.color,
      totalAmount: cat.totalAmount,
      count: cat.count,
    })),
  };
}

