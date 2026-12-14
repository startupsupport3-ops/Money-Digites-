import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  filterExpensesByDateRange,
  getISTWeekRange,
  resolveDashboardDateRange,
  shiftISTDate,
  summarizeExpensesForRange,
} from '../src/utils/dashboardFilters';
import { BankAccount, Category, ExpenseRecord } from '../src/types/finance';

const TEST_CATEGORIES: Category[] = [
  {
    id: 'cat-groceries',
    name: 'Groceries',
    color: '#10B981',
    iconName: 'ShoppingBag',
    isHouseholdExpense: true,
    isEnabled: true,
  },
  {
    id: 'cat-milk',
    name: 'Milk',
    color: '#3B82F6',
    iconName: 'Droplet',
    isHouseholdExpense: true,
    isEnabled: true,
  },
  {
    id: 'cat-bescom',
    name: 'Home BESCOM bill',
    color: '#F59E0B',
    iconName: 'Zap',
    isHouseholdExpense: true,
    isEnabled: true,
  },
];

const TEST_ACCOUNTS: BankAccount[] = [
  {
    id: 'acc-sbi',
    name: 'SBI',
    accountType: 'bank',
    accountNumberMask: '•••• 4892',
    currentBalance: 42000,
    updatedAt: '2026-11-20T09:00:00+05:30',
  },
  {
    id: 'acc-hdfc',
    name: 'HDFC Bank',
    accountType: 'bank',
    accountNumberMask: '•••• 7130',
    currentBalance: 78500,
    updatedAt: '2026-11-20T09:00:00+05:30',
  },
  {
    id: 'acc-cash',
    name: 'Cash in Hand',
    accountType: 'cash',
    accountNumberMask: 'CASH WALLET',
    currentBalance: 3800,
    updatedAt: '2026-11-20T09:00:00+05:30',
  },
];

const TEST_EXPENSES: ExpenseRecord[] = [
  // Historical record from previous year
  {
    id: 'exp-hist-2025',
    date: '2025-12-25',
    categoryId: 'cat-groceries',
    categoryName: 'Groceries',
    amount: 2100,
    bankAccountId: 'acc-sbi',
    paymentMethod: 'Bank Account',
    payee: 'Historical Store',
    description: 'Year-end historical purchase',
    paymentStatus: 'paid',
    isRecurring: false,
    isFixed: false,
  },
  // Previous month (2026-10)
  {
    id: 'exp-oct-1',
    date: '2026-10-14',
    categoryId: 'cat-bescom',
    categoryName: 'Home BESCOM bill',
    amount: 1550,
    bankAccountId: 'acc-sbi',
    paymentMethod: 'UPI',
    payee: 'BESCOM',
    description: 'October electricity bill',
    paymentStatus: 'paid',
    isRecurring: true,
    isFixed: true,
  },
  {
    id: 'exp-oct-2',
    date: '2026-10-28',
    categoryId: 'cat-groceries',
    categoryName: 'Groceries',
    amount: 900,
    bankAccountId: 'acc-cash',
    paymentMethod: 'Cash',
    payee: 'Local Kirana',
    description: 'October cash groceries',
    paymentStatus: 'paid',
    isRecurring: false,
    isFixed: false,
  },
  // Earlier in current month (2026-11-05)
  {
    id: 'exp-nov-early',
    date: '2026-11-05',
    categoryId: 'cat-bescom',
    categoryName: 'Home BESCOM bill',
    amount: 1680,
    bankAccountId: 'acc-hdfc',
    paymentMethod: 'Bank Account',
    payee: 'BESCOM',
    description: 'November electricity bill',
    paymentStatus: 'pending',
    isRecurring: true,
    isFixed: true,
  },
  // This week Monday (2026-11-16 when ref today is Friday 2026-11-20)
  {
    id: 'exp-nov-mon',
    date: '2026-11-16',
    categoryId: 'cat-milk',
    categoryName: 'Milk',
    amount: 600,
    bankAccountId: 'acc-sbi',
    paymentMethod: 'UPI',
    payee: 'Nandini Booth',
    description: 'Weekly milk recharge',
    paymentStatus: 'paid',
    isRecurring: false,
    isFixed: false,
  },
  // Yesterday (2026-11-19)
  {
    id: 'exp-yest',
    date: '2026-11-19',
    categoryId: 'cat-groceries',
    categoryName: 'Groceries',
    amount: 450,
    bankAccountId: 'acc-cash',
    paymentMethod: 'Cash',
    payee: 'Vegetable Market',
    description: 'Fresh produce',
    paymentStatus: 'paid',
    isRecurring: false,
    isFixed: false,
  },
  // Today (2026-11-20) — Cash + UPI + Bank Account entries
  {
    id: 'exp-today-cash',
    date: '2026-11-20',
    categoryId: 'cat-milk',
    categoryName: 'Milk',
    amount: 120,
    bankAccountId: 'acc-cash',
    paymentMethod: 'Cash',
    payee: 'Nandini Dairy',
    description: 'Morning milk packets',
    paymentStatus: 'paid',
    isRecurring: false,
    isFixed: false,
  },
  {
    id: 'exp-today-upi',
    date: '2026-11-20',
    categoryId: 'cat-groceries',
    categoryName: 'Groceries',
    amount: 880,
    bankAccountId: 'acc-sbi',
    paymentMethod: 'UPI',
    payee: 'More Supermarket',
    description: 'Fruits and staples',
    paymentStatus: 'paid',
    isRecurring: false,
    isFixed: false,
  },
  {
    id: 'exp-today-bank',
    date: '2026-11-20',
    categoryId: 'cat-groceries',
    categoryName: 'Groceries',
    amount: 1500,
    bankAccountId: 'acc-hdfc',
    paymentMethod: 'Bank Account',
    payee: 'Metro Wholesale',
    description: 'Bulk rice bag',
    paymentStatus: 'paid',
    isRecurring: false,
    isFixed: false,
  },
];

test('Resolves Today, Yesterday, This Week, This Month, Previous Month, Specific Date & Custom Date Range accurately', () => {
  const refToday = '2026-11-20'; // Friday

  const todayRange = resolveDashboardDateRange('today', { referenceDateStr: refToday });
  assert.equal(todayRange.viewMode, 'date_wise');
  assert.equal(todayRange.fromDate, '2026-11-20');
  assert.equal(todayRange.toDate, '2026-11-20');
  assert.equal(todayRange.isSingleDay, true);

  const yestRange = resolveDashboardDateRange('yesterday', { referenceDateStr: refToday });
  assert.equal(yestRange.viewMode, 'date_wise');
  assert.equal(yestRange.fromDate, '2026-11-19');
  assert.equal(yestRange.toDate, '2026-11-19');

  const week = getISTWeekRange(refToday);
  assert.equal(week.fromDate, '2026-11-16'); // Monday
  assert.equal(week.toDate, '2026-11-22'); // Sunday
  const weekRange = resolveDashboardDateRange('this_week', { referenceDateStr: refToday });
  assert.equal(weekRange.viewMode, 'date_wise');
  assert.equal(weekRange.fromDate, '2026-11-16');
  assert.equal(weekRange.toDate, '2026-11-22');

  const thisMonthRange = resolveDashboardDateRange('this_month', {
    referenceDateStr: refToday,
    selectedMonth: '2026-11',
  });
  assert.equal(thisMonthRange.viewMode, 'monthly');
  assert.equal(thisMonthRange.fromDate, '2026-11-01');
  assert.equal(thisMonthRange.toDate, '2026-11-30');

  const prevMonthRange = resolveDashboardDateRange('previous_month', { referenceDateStr: refToday });
  assert.equal(prevMonthRange.viewMode, 'monthly');
  assert.equal(prevMonthRange.yearMonth, '2026-10');
  assert.equal(prevMonthRange.fromDate, '2026-10-01');
  assert.equal(prevMonthRange.toDate, '2026-10-31');

  const singleDateRange = resolveDashboardDateRange('single_date', {
    referenceDateStr: refToday,
    customSingleDate: '2025-12-25',
  });
  assert.equal(singleDateRange.viewMode, 'date_wise');
  assert.equal(singleDateRange.fromDate, '2025-12-25');
  assert.equal(singleDateRange.toDate, '2025-12-25');

  // Inverted custom range auto-normalizes cleanly
  const customRange = resolveDashboardDateRange('custom_range', {
    referenceDateStr: refToday,
    customFromDate: '2026-11-20',
    customToDate: '2026-11-16',
  });
  assert.equal(customRange.viewMode, 'date_wise');
  assert.equal(customRange.fromDate, '2026-11-16');
  assert.equal(customRange.toDate, '2026-11-20');
  assert.equal(shiftISTDate('2026-03-01', -1), '2026-02-28'); // non-leap Feb check
});

test('Summarizes Today Total, Cash, UPI, Bank, Category-wise expenses, Transactions & Remaining Balances accurately', () => {
  const summary = summarizeExpensesForRange(
    TEST_EXPENSES,
    TEST_CATEGORIES,
    TEST_ACCOUNTS,
    '2026-11-20',
    '2026-11-20'
  );

  assert.equal(summary.count, 3);
  assert.equal(summary.totalAmount, 2500); // 120 + 880 + 1500
  assert.equal(summary.cashTotal, 120);
  assert.equal(summary.cashCount, 1);
  assert.equal(summary.upiTotal, 880);
  assert.equal(summary.upiCount, 1);
  assert.equal(summary.bankTotal, 1500);
  assert.equal(summary.bankCount, 1);
  assert.equal(summary.cashTotal + summary.upiTotal + summary.bankTotal, summary.totalAmount);

  // Category breakdown sorted highest first: Groceries (2380) then Milk (120)
  assert.equal(summary.categoryBreakdown.length, 2);
  assert.equal(summary.categoryBreakdown[0].categoryName, 'Groceries');
  assert.equal(summary.categoryBreakdown[0].totalAmount, 2380);
  assert.equal(summary.categoryBreakdown[0].count, 2);
  assert.equal(summary.categoryBreakdown[1].categoryName, 'Milk');
  assert.equal(summary.categoryBreakdown[1].totalAmount, 120);

  // Remaining Cash & Bank Balances
  assert.equal(summary.remainingCashBalance, 3800);
  assert.equal(summary.remainingBankBalance, 120500); // 42000 + 78500
});

test('Includes historical records accurately across Previous Month & Custom Date Ranges without mutating source data', () => {
  const snapshotBefore = JSON.stringify(TEST_EXPENSES);

  // Previous month (2026-10)
  const octSummary = summarizeExpensesForRange(
    TEST_EXPENSES,
    TEST_CATEGORIES,
    TEST_ACCOUNTS,
    '2026-10-01',
    '2026-10-31'
  );
  assert.equal(octSummary.count, 2);
  assert.equal(octSummary.totalAmount, 2450); // 1550 + 900
  assert.equal(octSummary.upiTotal, 1550);
  assert.equal(octSummary.cashTotal, 900);
  assert.equal(octSummary.bankTotal, 0);

  // Historical custom range spanning 2025-12-01 to 2026-10-31
  const histRange = filterExpensesByDateRange(TEST_EXPENSES, '2025-12-01', '2026-10-31');
  assert.equal(histRange.length, 3);
  assert.equal(histRange[histRange.length - 1].id, 'exp-hist-2025');

  // Verify Monthly November total includes all November entries (early + week + yest + today)
  const novSummary = summarizeExpensesForRange(
    TEST_EXPENSES,
    TEST_CATEGORIES,
    TEST_ACCOUNTS,
    '2026-11-01',
    '2026-11-30'
  );
  assert.equal(novSummary.count, 6);
  assert.equal(novSummary.totalAmount, 5230); // 1680 + 600 + 450 + 120 + 880 + 1500
  assert.equal(novSummary.paidAmount, 3550);
  assert.equal(novSummary.pendingAmount, 1680);
  assert.equal(novSummary.bescomTotal, 1680);
  assert.equal(novSummary.bescomCount, 1);
  assert.equal(novSummary.houseRentTotal, 0);
  assert.equal(novSummary.houseRentCount, 0);

  // Confirm read-only immutability
  assert.equal(JSON.stringify(TEST_EXPENSES), snapshotBefore);
});

test('Dashboard and Header date picker icons open a portaled viewport-bounded calendar modal without clipping', () => {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const calendarModal = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'CalendarDateModal.tsx'),
    'utf8'
  );
  assert.ok(calendarModal.includes("from 'react-dom'"));
  assert.ok(calendarModal.includes('createPortal(modalContent, document.body)'));
  assert.ok(calendarModal.includes('fixed inset-0 z-[110] flex items-start'));
  assert.ok(calendarModal.includes('max-h-[calc(100dvh-2rem)]'));

  const headerTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'Header.tsx'),
    'utf8'
  );
  // Header must not use backdrop-blur-md which creates a fixed-position containing block and clips modals
  assert.equal(headerTsx.includes('backdrop-blur-md'), false);
  assert.ok(headerTsx.includes('<CalendarDateModal'));

  const filterPanelTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'DashboardExpenseFilterPanel.tsx'),
    'utf8'
  );
  assert.ok(filterPanelTsx.includes('specific-date-calendar-btn'));
  assert.ok(filterPanelTsx.includes('from-date-calendar-btn'));
  assert.ok(filterPanelTsx.includes('to-date-calendar-btn'));
  assert.ok(filterPanelTsx.includes('<CalendarDateModal'));
});
