import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDbMigrations, computeRawAccountFlows } from '../src/utils/migrations';
import { applyMutationToDb } from '../src/utils/syncEngine';
import {
  buildLatestTransactionsFeed,
  computeExpenseCategorySeries,
  computeMonthlyIncomeExpenseSeries,
  computeMonthlyTrendSeries,
  findDuplicateTransactionMatch,
  summarizeDashboardFinancialOverview,
} from '../src/utils/dashboardFilters';
import { computeReportSummary } from '../src/utils/finance';
import {
  computePendingRemindersBadgeCount,
  evaluateBillNotifications,
} from '../src/utils/reminderNotifications';
import {
  buildExcelWorkbookXml,
  buildSafeCsvContent,
  sanitizeCsvCell,
} from '../src/utils/exportHelpers';
import { FamilyFinanceDB } from '../src/types/finance';

function createCleanFixtureDb(): FamilyFinanceDB {
  const base: FamilyFinanceDB = {
    version: 2,
    syncRevision: 1,
    lastUpdatedAt: '2026-11-20T09:00:00+05:30',
    appliedMutationIds: [],
    syncConflicts: [],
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
      moduleOrder: ['rentalHouses', 'bankAccounts', 'credits'],
      autoLockMinutes: 15,
      securityQuestion: 'Keyword?',
      currency: 'INR',
    },
    bankAccounts: [
      {
        id: 'acc-sbi',
        name: 'SBI Bank',
        accountType: 'bank',
        accountNumberMask: '•••• 4892',
        openingBalance: 100000,
        currentBalance: 100000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
      {
        id: 'acc-hdfc',
        name: 'HDFC Bank',
        accountType: 'bank',
        accountNumberMask: '•••• 7130',
        openingBalance: 25000,
        currentBalance: 25000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
      {
        id: 'acc-cash',
        name: 'Cash in Hand',
        accountType: 'cash',
        accountNumberMask: 'CASH WALLET',
        openingBalance: 5000,
        currentBalance: 5000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
    ],
    rentalHouses: [],
    incomes: [],
    expenses: [],
    recurringReminders: [],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    categories: [
      {
        id: 'cat-house-rent',
        name: 'House Rent',
        color: '#2563EB',
        iconName: 'Home',
        isHouseholdExpense: true,
        isEnabled: true,
      },
      {
        id: 'cat-bescom',
        name: 'Home BESCOM bill',
        color: '#EAB308',
        iconName: 'Zap',
        isHouseholdExpense: true,
        isEnabled: true,
      },
      {
        id: 'cat-groceries',
        name: 'Groceries',
        color: '#16A34A',
        iconName: 'ShoppingCart',
        isHouseholdExpense: true,
        isEnabled: true,
      },
      {
        id: 'cat-milk',
        name: 'Milk',
        color: '#0EA5E9',
        iconName: 'Droplet',
        isHouseholdExpense: true,
        isEnabled: true,
      },
    ],
    auditLogs: [],
  };

  return ensureDbMigrations(base);
}

test('ensureDbMigrations preserves existing production family_finance.json zero-loss baseline and applies additive defaults', () => {
  const dbPath = path.resolve(process.cwd(), 'data/family_finance.json');
  assert.equal(fs.existsSync(dbPath), true, 'data/family_finance.json should exist');

  const rawText = fs.readFileSync(dbPath, 'utf8');
  const rawDb = JSON.parse(rawText) as FamilyFinanceDB;
  const migrated = ensureDbMigrations(rawDb);

  // Strict zero-loss checks on historical records
  assert.equal(migrated.expenses.length, rawDb.expenses.length);
  assert.equal(migrated.incomes.length, rawDb.incomes.length);
  assert.equal(migrated.rentalHouses.length, rawDb.rentalHouses.length);
  assert.ok(migrated.categories.length >= rawDb.categories.length);

  // Known baseline production records and subsequent saved records must remain completely intact
  assert.ok(rawDb.expenses.length >= 8, 'Preserved baseline expenses (exp-1..exp-8) must remain intact');
  for (const baseId of ['exp-1', 'exp-2', 'exp-3', 'exp-4', 'exp-5', 'exp-6', 'exp-7', 'exp-8']) {
    assert.ok(
      migrated.expenses.some((e) => e.id === baseId),
      `Baseline expense ${baseId} must remain preserved`
    );
  }
  const ninthExpense = migrated.expenses.find((e) => e.id === 'exp-1795662853107-7gy4');
  if (ninthExpense) {
    assert.equal(ninthExpense.amount, 200);
  }
  assert.ok(rawDb.rentalHouses.length >= 3);
  assert.ok(rawDb.incomes.length >= 4);
  const exp7 = migrated.expenses.find((e) => e.id === 'exp-7');
  assert.ok(exp7, 'exp-7 must remain preserved');
  assert.equal(exp7.amount, 1680);

  // Additive defaults present without clobbering
  assert.equal(Array.isArray(migrated.bankTransfers), true);
  assert.equal(typeof migrated.settings.language, 'string');
  assert.equal(Array.isArray(migrated.settings.familyMembers), true);
  assert.ok((migrated.settings.businessNames || []).length >= 1);
  assert.ok((migrated.settings.businessCategories || []).includes('Personal Business'));
  assert.ok((migrated.settings.businessCategories || []).includes('Swiggy'));
});

test('upsert_bank_transfer and delete_bank_transfer move balances atomically without inflating income/expense reports', () => {
  const db = createCleanFixtureDb();

  // Same-account transfer must fail safely
  const sameAccount = applyMutationToDb(db, {
    mutationId: 'mut-tr-same',
    type: 'upsert_bank_transfer',
    payload: {
      id: 'tr-bad',
      date: '2026-11-21',
      fromAccountId: 'acc-sbi',
      toAccountId: 'acc-sbi',
      amount: 5000,
    },
    clientTimestamp: '2026-11-21T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(sameAccount.applied, false);
  assert.equal(sameAccount.skippedReason, 'invalid_payload');

  // Transfer 15,000 from SBI -> Cash in Hand (cash withdrawal)
  const validTr = applyMutationToDb(db, {
    mutationId: 'mut-tr-1',
    type: 'upsert_bank_transfer',
    payload: {
      id: 'tr-1',
      date: '2026-11-21',
      fromAccountId: 'acc-sbi',
      toAccountId: 'acc-cash',
      amount: 15000,
      paymentMethod: 'ATM Cash Withdrawal',
      notes: 'Monthly household cash float',
    },
    clientTimestamp: '2026-11-21T10:05:00+05:30',
    retryCount: 0,
  });

  assert.equal(validTr.applied, true);
  assert.equal(validTr.db.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 85000);
  assert.equal(validTr.db.bankAccounts.find((a) => a.id === 'acc-cash')?.currentBalance, 20000);
  assert.equal(validTr.db.bankAccounts.find((a) => a.id === 'acc-hdfc')?.currentBalance, 25000);

  // Raw ledger flows reconcile cleanly
  const sbiFlows = computeRawAccountFlows(validTr.db, 'acc-sbi');
  const cashFlows = computeRawAccountFlows(validTr.db, 'acc-cash');
  assert.equal(sbiFlows.debits, 15000);
  assert.equal(cashFlows.credits, 15000);

  // Transfers MUST NOT inflate totalIncome or totalExpenses in dashboard or reports
  const overview = summarizeDashboardFinancialOverview(
    validTr.db,
    '2026-11-01',
    '2026-11-30',
    '2026-11-21'
  );
  assert.equal(overview.totalIncome, 0);
  assert.equal(overview.totalExpenses, 0);
  assert.equal(overview.availableBalance, 130000); // 85k + 25k + 20k unchanged overall
  assert.equal(overview.hasAnyActivity, true); // transfer shows up as activity

  const report = computeReportSummary(validTr.db, '2026-11');
  assert.equal(report.familyIncomeTotal, 0);
  assert.equal(report.householdExpenseTotal, 0);
  assert.equal(report.bankTransfersVolume, 15000);

  // Latest transactions feed includes transfer entry
  const feed = buildLatestTransactionsFeed(validTr.db, 5);
  assert.equal(feed.some((item) => item.id === 'tr-tr-1' && item.kind === 'transfer'), true);

  // Deleting transfer reverses balances cleanly
  const delTr = applyMutationToDb(validTr.db, {
    mutationId: 'mut-tr-del',
    type: 'delete_bank_transfer',
    payload: { id: 'tr-1' },
    clientTimestamp: '2026-11-21T10:10:00+05:30',
    retryCount: 0,
  });
  assert.equal(delTr.applied, true);
  assert.equal(delTr.db.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 100000);
  assert.equal(delTr.db.bankAccounts.find((a) => a.id === 'acc-cash')?.currentBalance, 5000);
});

test('Expected income never alters bank balance or received income totals until marked received', () => {
  const db = createCleanFixtureDb();

  // Add expected income
  const expInc = applyMutationToDb(db, {
    mutationId: 'mut-inc-exp',
    type: 'upsert_income',
    payload: {
      id: 'inc-expected-1',
      date: '2026-11-25',
      amount: 40000,
      source: 'Freelancing',
      bankAccountId: 'acc-hdfc',
      incomeStatus: 'expected',
    },
    clientTimestamp: '2026-11-21T11:00:00+05:30',
    retryCount: 0,
  });

  assert.equal(expInc.applied, true);
  // HDFC bank balance stays 25,000 while expected
  assert.equal(expInc.db.bankAccounts.find((a) => a.id === 'acc-hdfc')?.currentBalance, 25000);

  const overviewExpected = summarizeDashboardFinancialOverview(
    expInc.db,
    '2026-11-01',
    '2026-11-30',
    '2026-11-21'
  );
  assert.equal(overviewExpected.totalIncome, 0);
  assert.equal(overviewExpected.expectedIncome, 40000);

  const reportExpected = computeReportSummary(expInc.db, '2026-11');
  assert.equal(reportExpected.familyIncomeTotal, 0);
  assert.equal(reportExpected.expectedIncomeTotal, 40000);

  // Mark as received -> HDFC balance credits +40,000 -> 65,000
  const recInc = applyMutationToDb(expInc.db, {
    mutationId: 'mut-inc-rec',
    type: 'upsert_income',
    payload: {
      id: 'inc-expected-1',
      incomeStatus: 'received',
    },
    clientTimestamp: '2026-11-21T11:05:00+05:30',
    retryCount: 0,
  });

  assert.equal(recInc.applied, true);
  assert.equal(recInc.db.bankAccounts.find((a) => a.id === 'acc-hdfc')?.currentBalance, 65000);

  const overviewReceived = summarizeDashboardFinancialOverview(
    recInc.db,
    '2026-11-01',
    '2026-11-30',
    '2026-11-21'
  );
  assert.equal(overviewReceived.totalIncome, 40000);
  assert.equal(overviewReceived.expectedIncome, 0);
});

test('Dashboard chart series use live ledger data, exclude zero categories, and respect blank empty states', () => {
  const emptyDb = createCleanFixtureDb();
  const emptyOverview = summarizeDashboardFinancialOverview(
    emptyDb,
    '2026-11-01',
    '2026-11-30',
    '2026-11-21'
  );
  assert.equal(emptyOverview.hasAnyActivity, false);
  assert.equal(
    computeExpenseCategorySeries(emptyDb.expenses, emptyDb.categories, '2026-11-01', '2026-11-30').length,
    0
  );

  let db = applyMutationToDb(emptyDb, {
    mutationId: 'mut-c-inc',
    type: 'upsert_income',
    payload: {
      id: 'inc-sal',
      date: '2026-11-05',
      amount: 60000,
      source: 'Salary',
      bankAccountId: 'acc-sbi',
      incomeStatus: 'received',
    },
    clientTimestamp: '2026-11-21T12:00:00+05:30',
    retryCount: 0,
  }).db;

  db = applyMutationToDb(db, {
    mutationId: 'mut-c-exp1',
    type: 'upsert_expense',
    payload: {
      id: 'exp-groc',
      date: '2026-11-10',
      categoryId: 'cat-groceries',
      amount: 4500,
      paymentMethod: 'UPI',
      bankAccountId: 'acc-sbi',
      payee: 'Reliance Fresh',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-21T12:01:00+05:30',
    retryCount: 0,
  }).db;

  const monthlyBar = computeMonthlyIncomeExpenseSeries(db, '2026-11');
  assert.equal(monthlyBar.income, 60000);
  assert.equal(monthlyBar.expenses, 4500);
  assert.equal(monthlyBar.savings, 55500);

  const catSeries = computeExpenseCategorySeries(db.expenses, db.categories, '2026-11-01', '2026-11-30');
  // Only Groceries has > 0 spending; Milk/Rent/BESCOM with ₹0 are excluded
  assert.equal(catSeries.length, 1);
  assert.equal(catSeries[0].categoryId, 'cat-groceries');
  assert.equal(catSeries[0].percentage, 100);

  const trend3 = computeMonthlyTrendSeries(db, '2026-11', 3);
  const trend6 = computeMonthlyTrendSeries(db, '2026-11', 6);
  const trend12 = computeMonthlyTrendSeries(db, '2026-11', 12);
  assert.equal(trend3.length, 3);
  assert.equal(trend6.length, 6);
  assert.equal(trend12.length, 12);
  assert.equal(trend3[trend3.length - 1].monthKey, '2026-11');
  assert.equal(trend3[trend3.length - 1].income, 60000);
});

test('findDuplicateTransactionMatch detects duplicate expenses, incomes, and transfers accurately', () => {
  let db = createCleanFixtureDb();
  db = applyMutationToDb(db, {
    mutationId: 'mut-d-exp',
    type: 'upsert_expense',
    payload: {
      id: 'exp-d1',
      date: '2026-11-21',
      categoryId: 'cat-milk',
      amount: 180,
      paymentMethod: 'Cash',
      payee: 'Nandini Booth',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-21T12:30:00+05:30',
    retryCount: 0,
  }).db;

  db = applyMutationToDb(db, {
    mutationId: 'mut-d-inc',
    type: 'upsert_income',
    payload: {
      id: 'inc-d1',
      date: '2026-11-21',
      amount: 20000,
      source: 'Business income',
      bankAccountId: 'acc-hdfc',
      incomeStatus: 'received',
    },
    clientTimestamp: '2026-11-21T12:31:00+05:30',
    retryCount: 0,
  }).db;

  db = applyMutationToDb(db, {
    mutationId: 'mut-d-tr',
    type: 'upsert_bank_transfer',
    payload: {
      id: 'tr-d1',
      date: '2026-11-21',
      fromAccountId: 'acc-sbi',
      toAccountId: 'acc-hdfc',
      amount: 7500,
    },
    clientTimestamp: '2026-11-21T12:32:00+05:30',
    retryCount: 0,
  }).db;

  assert.equal(
    findDuplicateTransactionMatch(db, {
      kind: 'expense',
      date: '2026-11-21',
      amount: 180,
      categoryId: 'cat-milk',
      payeeOrSource: 'nandini booth',
    }).hasDuplicate,
    true
  );

  // Editing same record id does not flag itself
  assert.equal(
    findDuplicateTransactionMatch(db, {
      kind: 'expense',
      id: 'exp-d1',
      date: '2026-11-21',
      amount: 180,
      categoryId: 'cat-milk',
      payeeOrSource: 'Nandini Booth',
    }).hasDuplicate,
    false
  );

  assert.equal(
    findDuplicateTransactionMatch(db, {
      kind: 'income',
      date: '2026-11-21',
      amount: 20000,
      payeeOrSource: 'business income',
    }).hasDuplicate,
    true
  );

  assert.equal(
    findDuplicateTransactionMatch(db, {
      kind: 'transfer',
      date: '2026-11-21',
      amount: 7500,
      fromAccountId: 'acc-sbi',
      toAccountId: 'acc-hdfc',
    }).hasDuplicate,
    true
  );
});

test('Reminder pause suppresses notifications/badges and recurring monthly payments advance without duplicates', () => {
  let db = createCleanFixtureDb();

  // Add due pending house rent & BESCOM for 2026-11
  db = applyMutationToDb(db, {
    mutationId: 'mut-hr-1',
    type: 'upsert_house_rent_month',
    payload: {
      monthKey: '2026-11',
      amount: 12000,
      dueDay: 5,
      status: 'pending',
      frequency: 'monthly',
    },
    clientTimestamp: '2026-11-21T13:00:00+05:30',
    retryCount: 0,
  }).db;

  db = applyMutationToDb(db, {
    mutationId: 'mut-bs-1',
    type: 'upsert_bescom_month',
    payload: {
      monthKey: '2026-11',
      consumerNumber: '1234567890',
      amount: 1450,
      dueDay: 18,
      status: 'pending',
    },
    clientTimestamp: '2026-11-21T13:01:00+05:30',
    retryCount: 0,
  }).db;

  db = applyMutationToDb(db, {
    mutationId: 'mut-rem-custom',
    type: 'upsert_reminder',
    payload: {
      id: 'rem-gas-1',
      title: 'LPG Gas Cylinder',
      amount: 950,
      dueDate: '2026-11-21',
      frequency: 'this_month',
      status: 'pending',
    },
    clientTimestamp: '2026-11-21T13:02:00+05:30',
    retryCount: 0,
  }).db;

  assert.equal(computePendingRemindersBadgeCount(db, '2026-11', '2026-11-21'), 3);
  assert.equal(
    evaluateBillNotifications(db, { todayDateIST: '2026-11-21', targetMonth: '2026-11' }).all.length,
    2
  );

  // Pause House Rent and BESCOM and custom reminder -> suppressed completely
  db = applyMutationToDb(db, {
    mutationId: 'mut-hr-pause',
    type: 'upsert_house_rent_month',
    payload: { monthKey: '2026-11', amount: 12000, dueDay: 5, status: 'pending', paused: true },
    clientTimestamp: '2026-11-21T13:03:00+05:30',
    retryCount: 0,
  }).db;
  db = applyMutationToDb(db, {
    mutationId: 'mut-bs-pause',
    type: 'upsert_bescom_month',
    payload: { monthKey: '2026-11', amount: 1450, dueDay: 18, status: 'pending', paused: true },
    clientTimestamp: '2026-11-21T13:04:00+05:30',
    retryCount: 0,
  }).db;
  db = applyMutationToDb(db, {
    mutationId: 'mut-rem-pause',
    type: 'upsert_reminder',
    payload: { id: 'rem-gas-1', paused: true },
    clientTimestamp: '2026-11-21T13:05:00+05:30',
    retryCount: 0,
  }).db;

  assert.equal(computePendingRemindersBadgeCount(db, '2026-11', '2026-11-21'), 0);
  assert.equal(
    evaluateBillNotifications(db, { todayDateIST: '2026-11-21', targetMonth: '2026-11' }).all.length,
    0
  );

  // Resume & mark House Rent Paid with monthly frequency -> creates 2026-12 pending schedule once (no duplicates)
  db = applyMutationToDb(db, {
    mutationId: 'mut-hr-paid-advance',
    type: 'upsert_house_rent_month',
    payload: {
      monthKey: '2026-11',
      amount: 12000,
      dueDay: 5,
      status: 'paid',
      paused: false,
      frequency: 'monthly',
      autoAdvanceNextMonth: true,
    },
    clientTimestamp: '2026-11-21T13:06:00+05:30',
    retryCount: 0,
  }).db;

  const decReminders = db.recurringReminders.filter((r) => r.id === 'hr-m-2026-12');
  assert.equal(decReminders.length, 1);
  assert.equal(decReminders[0].status, 'pending');
  assert.equal(decReminders[0].amount, 12000);

  // Paying again with updated note must NOT create a duplicate 2026-12 reminder
  db = applyMutationToDb(db, {
    mutationId: 'mut-hr-paid-again',
    type: 'upsert_house_rent_month',
    payload: {
      monthKey: '2026-11',
      amount: 12000,
      dueDay: 5,
      status: 'paid',
      paused: false,
      notes: 'Updated note',
      autoAdvanceNextMonth: true,
    },
    clientTimestamp: '2026-11-21T13:07:00+05:30',
    retryCount: 0,
  }).db;
  assert.equal(db.recurringReminders.filter((r) => r.id === 'hr-m-2026-12').length, 1);
});

test('Money Given (+) vs Money Borrowed (-) apply opposite bank balance effects cleanly', () => {
  let db = createCleanFixtureDb();

  // Given ₹10,000 to Suresh
  db = applyMutationToDb(db, {
    mutationId: 'mut-mg-1',
    type: 'upsert_money_given',
    payload: {
      id: 'mg-given-1',
      direction: 'given',
      personName: 'Suresh',
      amountGiven: 10000,
      dateGiven: '2026-11-10',
    },
    clientTimestamp: '2026-11-21T14:00:00+05:30',
    retryCount: 0,
  }).db;

  // Borrowed ₹8,000 from Ramesh
  db = applyMutationToDb(db, {
    mutationId: 'mut-mg-2',
    type: 'upsert_money_given',
    payload: {
      id: 'mg-borrowed-1',
      direction: 'borrowed',
      personName: 'Ramesh',
      amountGiven: 8000,
      dateGiven: '2026-11-12',
    },
    clientTimestamp: '2026-11-21T14:01:00+05:30',
    retryCount: 0,
  }).db;

  // Collect ₹4,000 from Suresh into SBI -> SBI increases 100,000 -> 104,000
  db = applyMutationToDb(db, {
    mutationId: 'mut-mg-ret-given',
    type: 'return_money_given',
    payload: {
      id: 'mg-given-1',
      amount: 4000,
      date: '2026-11-21',
      bankAccountId: 'acc-sbi',
    },
    clientTimestamp: '2026-11-21T14:02:00+05:30',
    retryCount: 0,
  }).db;
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 104000);

  // Repay ₹3,000 to Ramesh from SBI -> SBI decreases 104,000 -> 101,000
  db = applyMutationToDb(db, {
    mutationId: 'mut-mg-ret-borrowed',
    type: 'return_money_given',
    payload: {
      id: 'mg-borrowed-1',
      amount: 3000,
      date: '2026-11-21',
      bankAccountId: 'acc-sbi',
    },
    clientTimestamp: '2026-11-21T14:03:00+05:30',
    retryCount: 0,
  }).db;
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 101000);

  const report = computeReportSummary(db, '2026-11');
  assert.equal(report.totalMoneyToCollect, 6000);
  assert.equal(report.totalMoneyBorrowedRemaining, 5000);
});

test('CSV formula-injection protection and Excel SpreadsheetML XML generation produce safe valid output', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(sanitizeCsvCell('+100+200'), '"\'+100+200"');
  assert.equal(sanitizeCsvCell('-500'), '"\'-500"');
  assert.equal(sanitizeCsvCell('@SUM(A1:A5)'), '"\'@SUM(A1:A5)"');
  assert.equal(sanitizeCsvCell('Normal Note'), '"Normal Note"');

  const csv = buildSafeCsvContent(['Name', 'Formula', 'Amount'], [['Milk', '=1+1', 500]]);
  assert.equal(csv.startsWith('\uFEFF"Name","Formula","Amount"'), true);
  assert.equal(csv.includes('"\'=1+1"'), true);

  const xls = buildExcelWorkbookXml([
    {
      name: 'Combined Summary',
      headers: ['Metric', 'FormulaTest', 'Amount'],
      rows: [['Total Income', '=A1', 75000]],
    },
  ]);
  assert.equal(xls.includes('<?mso-application progid="Excel.Sheet"?>'), true);
  assert.equal(xls.includes('ss:Name="Combined Summary"'), true);
  assert.equal(xls.includes('<Data ss:Type="Number">75000</Data>'), true);
  assert.equal(xls.includes('<Data ss:Type="String">&apos;=A1</Data>'), true);
});
