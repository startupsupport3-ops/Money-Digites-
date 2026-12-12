import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatINR,
  calculateNetSettlement,
  calculateBusinessProfit,
  calculateOutstandingMoney,
  calculateSavingsProgress,
  calculateLoanProgress,
  filterByMonth,
  filterByDate,
  calculateMonthlyHouseholdSummary,
  calculateDateAndMonthExpenseTotals,
  calculateAccountLedgerSummary,
  evaluateBankReconciliation,
  computeBusinessRecordFields,
  calculateBusinessMetrics,
  getHouseForMonth,
} from './finance';
import { ensureDbMigrations } from './migrations';
import { BusinessRecord, ExpenseRecord, FamilyFinanceDB, RentalHouse } from '../types/finance';
import { DEFAULT_BRANDING } from './branding';

test('formatINR formats numbers with Indian numbering commas and rupee sign', () => {
  assert.equal(formatINR(0), '₹0');
  assert.equal(formatINR(4500), '₹4,500');
  assert.equal(formatINR(18500), '₹18,500');
  assert.equal(formatINR(100000), '₹1,00,000');
  assert.equal(formatINR(-500), '-₹500');
});

test('calculateNetSettlement correctly calculates gross minus commission and expenses', () => {
  const settlement = calculateNetSettlement(12000, 2400, 100);
  assert.equal(settlement, 9500);
  assert.equal(calculateNetSettlement(0, 0, 0), 0);
});

test('calculateBusinessProfit computes revenue minus expenses', () => {
  assert.equal(calculateBusinessProfit(50000, 15000), 35000);
  assert.equal(calculateBusinessProfit(10000, 12000), -2000);
});

test('calculateOutstandingMoney correctly calculates remaining, percentage and statuses', () => {
  const result1 = calculateOutstandingMoney(15000, 8000);
  assert.equal(result1.remaining, 7000);
  assert.equal(result1.percentage, 53);
  assert.equal(result1.status, 'partial');

  const result2 = calculateOutstandingMoney(5000, 0);
  assert.equal(result2.remaining, 5000);
  assert.equal(result2.percentage, 0);
  assert.equal(result2.status, 'pending');

  const result3 = calculateOutstandingMoney(10000, 10000);
  assert.equal(result3.remaining, 0);
  assert.equal(result3.percentage, 100);
  assert.equal(result3.status, 'returned');
});

test('calculateSavingsProgress handles percentage and remaining balance', () => {
  const progress = calculateSavingsProgress(65000, 100000);
  assert.equal(progress.percentage, 65);
  assert.equal(progress.remaining, 35000);
});

test('calculateLoanProgress handles EMI repayment progress', () => {
  const loan = calculateLoanProgress(200000, 122000);
  assert.equal(loan.remainingBalance, 78000);
  assert.equal(loan.percentagePaid, 61);
});

test('filterByMonth and filterByDate filter records cleanly', () => {
  const items = [
    { date: '2026-11-05', name: 'Item 1' },
    { date: '2026-11-12', name: 'Item 2' },
    { date: '2026-10-20', name: 'Item 3' },
  ];
  assert.equal(filterByMonth(items, '2026-11').length, 2);
  assert.equal(filterByDate(items, '2026-11-12').length, 1);
  assert.equal(filterByDate(items, '2026-11-13').length, 0);
});

test('calculateMonthlyHouseholdSummary calculates totals, paid, pending and top category', () => {
  const sampleExpenses: ExpenseRecord[] = [
    {
      id: 'e1',
      date: '2026-11-01',
      categoryId: 'groceries',
      categoryName: 'Groceries',
      amount: 4500,
      bankAccountId: 'sbi',
      payee: 'Supermarket',
      description: 'Monthly provisions',
      paymentStatus: 'paid',
      isRecurring: true,
      isFixed: false,
    },
    {
      id: 'e2',
      date: '2026-11-05',
      categoryId: 'tuition',
      categoryName: 'Tuition fees',
      amount: 3000,
      bankAccountId: 'hdfc',
      payee: 'Tutor',
      description: 'Math tuition',
      paymentStatus: 'paid',
      isRecurring: true,
      isFixed: true,
    },
    {
      id: 'e3',
      date: '2026-11-15',
      categoryId: 'bescom',
      categoryName: 'Home BESCOM bill',
      amount: 1250,
      bankAccountId: 'sbi',
      payee: 'BESCOM',
      description: 'Electricity bill',
      paymentStatus: 'pending',
      isRecurring: true,
      isFixed: false,
    },
    {
      id: 'e4',
      date: '2026-10-10',
      categoryId: 'bakery',
      categoryName: 'Bakery',
      amount: 800,
      bankAccountId: 'sbi',
      payee: 'Iyengar Bakery',
      description: 'Snacks',
      paymentStatus: 'paid',
      isRecurring: false,
      isFixed: false,
    },
  ];

  const summary = calculateMonthlyHouseholdSummary(sampleExpenses, '2026-11');
  assert.equal(summary.totalAmount, 8750);
  assert.equal(summary.paidAmount, 7500);
  assert.equal(summary.pendingAmount, 1250);
  assert.equal(summary.topCategory?.name, 'Groceries');
  assert.equal(summary.topCategory?.amount, 4500);
});

test('calculateDateAndMonthExpenseTotals isolates date from month and separates daily vs fixed', () => {
  const expenses: ExpenseRecord[] = [
    {
      id: 'd1',
      date: '2026-11-13',
      categoryId: 'cat-milk',
      categoryName: 'Milk',
      amount: 90,
      bankAccountId: 'acc-cash',
      paymentMethod: 'Cash',
      expenseScope: 'daily',
      payee: 'Dairy',
      description: 'Morning milk',
      paymentStatus: 'paid',
      isRecurring: false,
      isFixed: false,
    },
    {
      id: 'f1',
      date: '2026-11-05',
      categoryId: 'cat-school',
      categoryName: 'School fees',
      amount: 5000,
      bankAccountId: 'acc-sbi',
      paymentMethod: 'Net Banking',
      expenseScope: 'monthly',
      payee: 'School',
      description: 'Term fee',
      paymentStatus: 'paid',
      isRecurring: true,
      isFixed: true,
    },
    {
      id: 'd2',
      date: '2026-11-14',
      categoryId: 'cat-groceries',
      categoryName: 'Groceries',
      amount: 600,
      bankAccountId: 'acc-sbi',
      expenseScope: 'daily',
      payee: 'Mart',
      description: 'Veg',
      paymentStatus: 'pending',
      isRecurring: false,
      isFixed: false,
    },
  ];

  const resDay13 = calculateDateAndMonthExpenseTotals(expenses, '2026-11', '2026-11-13');
  assert.equal(resDay13.dateTotal, 90);
  assert.equal(resDay13.dateDailyTotal, 90);
  assert.equal(resDay13.dateFixedTotal, 0);
  assert.equal(resDay13.monthTotal, 5690);
  assert.equal(resDay13.monthDailyTotal, 690);
  assert.equal(resDay13.monthFixedTotal, 5000);
  assert.equal(resDay13.monthPaidTotal, 5090);
  assert.equal(resDay13.monthPendingTotal, 600);

  // Unrelated date starts strictly at ₹0
  const resEmptyDay = calculateDateAndMonthExpenseTotals(expenses, '2026-11', '2026-11-19');
  assert.equal(resEmptyDay.dateTotal, 0);
  assert.equal(resEmptyDay.dateRecords.length, 0);
});

test('computeBusinessRecordFields zeroes out phantom positive values when gross and income are 0', () => {
  const zeroed = computeBusinessRecordFields({
    entryType: 'settlement',
    grossSales: 0,
    otherIncome: 0,
    platformCommission: 200,
    advertisingExpenses: 100,
    groceryDeductions: 0,
    otherExpenses: 0,
    actualBankReceived: 0,
  });
  assert.equal(zeroed.netSettlement, 0);
  assert.equal(zeroed.pendingPayout, 0);
  assert.equal(zeroed.actualBankReceived, 0);
  assert.equal(zeroed.paymentStatus, 'paid');

  const expOnly = computeBusinessRecordFields({
    entryType: 'expense',
    grossSales: 5000, // Should be ignored for expense entryType
    advertisingExpenses: 800,
    groceryDeductions: 400,
    paymentStatus: 'paid',
  });
  assert.equal(expOnly.grossSales, 0);
  assert.equal(expOnly.netSettlement, 0);
  assert.equal(expOnly.actualBankReceived, 0);
});

test('calculateBusinessMetrics isolates daily metrics (₹0 on dates without records) and computes all 10 monthly metrics', () => {
  const records: BusinessRecord[] = [
    {
      id: 'b1',
      date: '2026-11-10',
      entryType: 'settlement',
      sourceName: 'Swiggy',
      grossSales: 10000,
      otherIncome: 500,
      platformCommission: 2000,
      advertisingExpenses: 500,
      groceryDeductions: 1000,
      otherExpenses: 200,
      netSettlement: 6800,
      actualBankReceived: 6000,
      pendingPayout: 800,
      settlementDate: '2026-11-10',
      bankAccountId: 'acc-hdfc',
    },
    {
      id: 'b2',
      date: '2026-11-12',
      entryType: 'expense',
      sourceName: 'Advertising',
      grossSales: 0,
      otherIncome: 0,
      platformCommission: 0,
      advertisingExpenses: 300,
      groceryDeductions: 0,
      otherExpenses: 0,
      netSettlement: 0,
      actualBankReceived: 0,
      pendingPayout: 0,
      settlementDate: '2026-11-12',
      bankAccountId: 'acc-hdfc',
    },
  ];

  // Pick a date with no entries -> daily must start at 0 with zero carry-over
  const metricsNoDay = calculateBusinessMetrics(records, '2026-11', '2026-11-13');
  assert.equal(metricsNoDay.daily.grossSales, 0);
  assert.equal(metricsNoDay.daily.netProfit, 0);
  assert.equal(metricsNoDay.daily.recordCount, 0);

  // Monthly aggregates all 10 metrics cleanly
  assert.equal(metricsNoDay.monthly.grossSales, 10000);
  assert.equal(metricsNoDay.monthly.otherIncome, 500);
  assert.equal(metricsNoDay.monthly.commission, 2000);
  assert.equal(metricsNoDay.monthly.advertisingExpenses, 800);
  assert.equal(metricsNoDay.monthly.groceryDeductions, 1000);
  assert.equal(metricsNoDay.monthly.otherDeductions, 200);
  assert.equal(metricsNoDay.monthly.actualBankReceived, 6000);
  assert.equal(metricsNoDay.monthly.revenueReceived, 6000);
  assert.equal(metricsNoDay.monthly.pendingSettlement, 800);
  assert.equal(metricsNoDay.monthly.netProfit, 10500 - 4000); // 6500
});

test('evaluateBankReconciliation flags mismatches accurately and matches only within 0.01', () => {
  const mismatch = evaluateBankReconciliation(45000, 44250);
  assert.equal(mismatch.matched, false);
  assert.equal(mismatch.difference, -750);

  const match = evaluateBankReconciliation(45000, 45000);
  assert.equal(match.matched, true);
  assert.equal(match.difference, 0);
});

test('getHouseForMonth isolates snapshots per month cleanly without cross-month leakage', () => {
  const house: RentalHouse = {
    id: 'house-1',
    name: 'House 1',
    address: 'Bengaluru',
    tenantName: 'Ramesh',
    tenantContact: '9876543210',
    monthlyRent: 10000,
    rentDueDate: 5,
    rentStatus: 'received',
    rentPaymentDate: '2026-11-05',
    bescomAccountNumber: 'BES-101',
    bescomAmount: 650,
    bescomDueDate: '2026-11-15',
    bescomStatus: 'paid',
    monthlyRecords: {
      '2026-11': {
        monthKey: '2026-11',
        monthlyRent: 10000,
        rentReceivedAmount: 10000,
        rentStatus: 'received',
        rentPaymentDate: '2026-11-05',
        bescomAmount: 650,
        bescomStatus: 'paid',
        otherCharges: 200,
        otherChargesNotes: 'Water motor repair',
      },
    },
    notes: '',
    photos: [],
    paymentHistory: [],
  };

  const nov = getHouseForMonth(house, '2026-11');
  assert.equal(nov.rentStatus, 'received');
  assert.equal(nov.bescomAmount, 650);
  assert.equal(nov.otherCharges, 200);

  // December has no snapshot yet -> must stay clean (pending/unpaid, zero other charges)
  const dec = getHouseForMonth(house, '2026-12');
  assert.equal(dec.rentStatus, 'pending');
  assert.equal(dec.rentReceivedAmount, 0);
  assert.equal(dec.bescomStatus, 'unpaid');
  assert.equal(dec.bescomAmount, 0);
  assert.equal(dec.otherCharges, 0);
});

test('ensureDbMigrations preserves existing bank balances and adds acc-cash, openingBalance, and Meal fees safely', () => {
  const legacyDb: FamilyFinanceDB = {
    version: 1,
    settings: {
      appTitle: 'Kutumba Finance',
      modules: {
        credits: true,
        business: true,
        savings: true,
        loans: true,
        moneyGiven: true,
        rentalHouses: true,
        bankAccounts: true,
        reports: true,
      },
      dashboardCards: {
        totalExpenses: true,
        homeElectricity: true,
        rentalHouses: true,
        tuitionFees: true,
        schoolFees: true,
        milk: true,
        groceries: true,
        bakery: true,
        otherExpenses: true,
      },
      moduleOrder: [],
      autoLockMinutes: 15,
      securityQuestion: 'Keyword?',
      currency: 'INR',
    },
    bankAccounts: [
      {
        id: 'acc-sbi',
        name: 'SBI',
        accountNumberMask: '1234',
        currentBalance: 45200,
        updatedAt: '2026-11-10T10:00:00+05:30',
      },
    ],
    rentalHouses: [],
    incomes: [
      {
        id: 'inc-1',
        date: '2026-11-01',
        amount: 20000,
        source: 'Salary',
        category: 'Salary',
        bankAccountId: 'acc-sbi',
        description: 'Nov salary',
      },
    ],
    expenses: [],
    recurringReminders: [],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    categories: [],
    auditLogs: [],
  };

  const migrated = ensureDbMigrations(legacyDb);
  // Existing SBI balance preserved
  const sbi = migrated.bankAccounts.find((a) => a.id === 'acc-sbi')!;
  assert.equal(sbi.currentBalance, 45200);
  assert.equal(sbi.openingBalance, 25200); // 45200 - 20000 credit = 25200 opening
  // Cash wallet added
  assert.ok(migrated.bankAccounts.some((a) => a.id === 'acc-cash' && a.accountType === 'cash'));
  // Meal fees added
  assert.ok(migrated.categories.some((c) => c.name === 'Meal fees'));
  // Ledger summary invariant holds: Opening + Credits - Debits === Current
  const sbiLedger = calculateAccountLedgerSummary(migrated, 'acc-sbi');
  assert.equal(sbiLedger.calculatedBalance, sbiLedger.currentBalance);
});
