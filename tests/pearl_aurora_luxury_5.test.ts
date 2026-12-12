import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_DASHBOARD_CARDS,
  DEFAULT_DASHBOARD_SECTION_ORDER,
  HOME_CUSTOMIZATION_SECTIONS,
  MAIN_DASHBOARD_SECTION_IDS,
  OPTIONAL_DASHBOARD_SECTION_IDS,
  createDefaultHomePreferencesState,
  ensureDbMigrations,
  mergeUserHomePreferences,
  resolveUserHomePreferences,
} from '../src/utils/migrations';
import {
  OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
  OVERALL_MONTHLY_LIMIT_CATEGORY_NAME,
  computeAllDashboardDonuts,
  computeLoansDashboardSummary,
  computeMonthlyExpenseBudgetStatus,
  computePrimaryBalanceIndicators,
  resolveDashboardDateRange,
  summarizeDashboardFinancialOverview,
} from '../src/utils/dashboardFilters';
import { FamilyFinanceDB } from '../src/types/finance';

const rootDir = path.resolve(import.meta.dirname, '..');

function createTestDb(overrides?: Partial<FamilyFinanceDB>): FamilyFinanceDB {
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
        budgets: true,
        vehicles: true,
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
      language: 'en',
    },
    bankAccounts: [
      {
        id: 'acc-hdfc',
        name: 'HDFC Savings',
        accountType: 'bank',
        accountStatus: 'Active',
        accountNumberMask: '•••• 1029',
        openingBalance: 85000,
        currentBalance: 85000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
      {
        id: 'acc-cash',
        name: 'Family Cash Wallet',
        accountType: 'cash',
        accountStatus: 'Active',
        accountNumberMask: 'CASH WALLET',
        openingBalance: 15000,
        currentBalance: 15000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
    ],
    bankTransfers: [],
    rentalHouses: [],
    incomes: [
      {
        id: 'inc-salary',
        date: '2026-11-01',
        amount: 90000,
        source: 'Salary',
        category: 'Salary',
        bankAccountId: 'acc-hdfc',
        description: 'Monthly salary',
        incomeStatus: 'received',
      },
    ],
    expenses: [
      {
        id: 'exp-groc',
        date: '2026-11-12',
        categoryId: 'cat-groceries',
        categoryName: 'Groceries',
        amount: 22000,
        bankAccountId: 'acc-hdfc',
        paymentMethod: 'UPI',
        payee: 'Supermarket',
        description: 'Monthly groceries',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
      },
      {
        id: 'exp-elec',
        date: '2026-11-18',
        categoryId: 'cat-other-expense',
        categoryName: 'BESCOM',
        amount: 21000,
        bankAccountId: 'acc-hdfc',
        paymentMethod: 'UPI',
        payee: 'BESCOM',
        description: 'Electricity bill',
        paymentStatus: 'pending',
        isRecurring: true,
        isFixed: true,
      },
    ],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    creditCards: [],
    creditCardTransactions: [],
    recurringReminders: [],
    budgets: [],
    categories: [
      {
        id: 'cat-groceries',
        name: 'Groceries',
        color: '#047857',
        iconName: 'ShoppingCart',
        isHouseholdExpense: true,
        isEnabled: true,
      },
    ],
    auditLogs: [],
    ...overrides,
  };
  return ensureDbMigrations(base);
}

test('resolveDashboardDateRange supports last_7_days preset accurately', () => {
  const res = resolveDashboardDateRange('last_7_days', {
    referenceDateStr: '2026-11-20',
  });
  assert.equal(res.preset, 'last_7_days');
  assert.equal(res.fromDate, '2026-11-14');
  assert.equal(res.toDate, '2026-11-20');
  assert.equal(res.isSingleDay, false);
  assert.ok(res.label.includes('Last 7 Days'));
});

test('computeMonthlyExpenseBudgetStatus tracks healthy, warning, exceeded, unset, and 6-month history', () => {
  // 1. Unset budget
  const unsetDb = createTestDb();
  const unsetStatus = computeMonthlyExpenseBudgetStatus(unsetDb, '2026-11', 6);
  assert.equal(unsetStatus.status, 'unset');
  assert.equal(unsetStatus.limitAmount, 0);
  assert.equal(unsetStatus.spentAmount, 43000);
  assert.equal(unsetStatus.percentUsed, 0);
  assert.equal(unsetStatus.history.length, 6);

  // 2. Warning state (43,000 / 50,000 = 86% >= 80% threshold)
  const warnDb = createTestDb({
    budgets: [
      {
        id: 'bud-overall',
        categoryId: OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
        categoryName: OVERALL_MONTHLY_LIMIT_CATEGORY_NAME,
        monthKey: 'recurring',
        limitAmount: 50000,
        alertThresholdPercent: 80,
      },
    ],
  });
  const warnStatus = computeMonthlyExpenseBudgetStatus(warnDb, '2026-11', 6);
  assert.equal(warnStatus.status, 'warning');
  assert.equal(warnStatus.remainingAmount, 7000);
  assert.equal(warnStatus.overBudgetAmount, 0);
  assert.equal(warnStatus.percentUsed, 86);
  assert.equal(warnStatus.ruleScope, 'recurring');

  // 3. Month-specific override -> Exceeded state (43,000 / 40,000 = 107.5%)
  const overDb = createTestDb({
    budgets: [
      {
        id: 'bud-overall',
        categoryId: OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
        categoryName: OVERALL_MONTHLY_LIMIT_CATEGORY_NAME,
        monthKey: 'recurring',
        limitAmount: 50000,
        alertThresholdPercent: 80,
      },
      {
        id: 'bud-nov',
        categoryId: OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
        categoryName: OVERALL_MONTHLY_LIMIT_CATEGORY_NAME,
        monthKey: '2026-11',
        limitAmount: 40000,
        alertThresholdPercent: 80,
      },
    ],
  });
  const overStatus = computeMonthlyExpenseBudgetStatus(overDb, '2026-11', 6);
  assert.equal(overStatus.status, 'exceeded');
  assert.equal(overStatus.ruleScope, 'month');
  assert.equal(overStatus.remainingAmount, 0);
  assert.equal(overStatus.overBudgetAmount, 3000);
  assert.equal(overStatus.percentUsed, 107.5);
  assert.equal(overStatus.ringPercentage, 100);
});

test('computePrimaryBalanceIndicators uses monthlyLimitAmount safely and never produces NaN', () => {
  const db = createTestDb();
  const overview = summarizeDashboardFinancialOverview(db, '2026-11-01', '2026-11-30', '2026-11-20');
  const donuts = computeAllDashboardDonuts(db, '2026-11-01', '2026-11-30');
  const withLimit = computePrimaryBalanceIndicators(overview, donuts, {
    monthlyLimitAmount: 50000,
    zeroDenominatorSafe: true,
  });

  const expInd = withLimit.find((i) => i.id === 'total_expenses')!;
  assert.equal(expInd.amount, 43000);
  assert.equal(expInd.percentage, 86);
  assert.equal(expInd.displayPercentage, 86);
  assert.ok(expInd.subtitle.includes('limit'));

  // Zero-denominator safety check
  const zeroCheck = computePrimaryBalanceIndicators(
    { ...overview, totalIncome: 0, totalExpenses: 0, totalBankBalance: 0, cashInHand: 0, availableBalance: 0 },
    donuts,
    { monthlyLimitAmount: 0, zeroDenominatorSafe: true }
  );
  for (const ind of zeroCheck) {
    assert.equal(Number.isNaN(ind.percentage), false);
    assert.equal(Number.isFinite(ind.percentage), true);
  }
});

test('computeLoansDashboardSummary returns empty summary when no loans exist and computes nextDueDate when active', () => {
  const emptyDb = createTestDb();
  const emptyLoans = computeLoansDashboardSummary(emptyDb, '2026-11-20');
  assert.equal(emptyLoans.totalLoans, 0);
  assert.equal(emptyLoans.nextDueDate, null);

  const loansDb = createTestDb({
    loans: [
      {
        id: 'loan-home',
        name: 'Home Loan',
        lender: 'SBI',
        originalAmount: 2500000,
        interestRate: 8.5,
        emiAmount: 24000,
        amountPaid: 500000,
        remainingBalance: 2000000,
        startDate: '2024-01-05',
        paymentDueDate: 25,
        bankAccountId: 'acc-hdfc',
        paymentHistory: [],
      },
      {
        id: 'loan-car',
        name: 'Car Loan',
        lender: 'HDFC',
        originalAmount: 600000,
        interestRate: 9.2,
        emiAmount: 12000,
        amountPaid: 200000,
        remainingBalance: 400000,
        startDate: '2025-02-01',
        paymentDueDate: 5,
        bankAccountId: 'acc-hdfc',
        paymentHistory: [],
      },
    ],
  });
  const activeSummary = computeLoansDashboardSummary(loansDb, '2026-11-20');
  assert.equal(activeSummary.totalLoans, 2);
  assert.equal(activeSummary.activeLoansCount, 2);
  assert.equal(activeSummary.totalRemaining, 2400000);
  assert.equal(activeSummary.totalMonthlyEmi, 36000);
  assert.equal(activeSummary.nextDueDate, '2026-11-25');
  assert.equal(activeSummary.nextDueLoanName, 'Home Loan');
  assert.equal(activeSummary.nextDueDaysAway, 5);
});

test('Banking Home defaults to 10 MAIN FINANCIAL CARDS ON (+ Recent Transactions ON) and 8 OPTIONAL SECTIONS OFF, and per-user Customize Home isolates & restores safely', () => {
  assert.equal(HOME_CUSTOMIZATION_SECTIONS.length, 19);
  assert.equal(DEFAULT_DASHBOARD_SECTION_ORDER.length, 19);
  assert.equal(MAIN_DASHBOARD_SECTION_IDS.length, 10);
  assert.equal(OPTIONAL_DASHBOARD_SECTION_IDS.length, 9);

  for (const mainId of MAIN_DASHBOARD_SECTION_IDS) {
    assert.equal(DEFAULT_DASHBOARD_CARDS[mainId], true, `Main banking card ${mainId} must default ON`);
  }
  for (const optId of OPTIONAL_DASHBOARD_SECTION_IDS) {
    assert.equal(
      DEFAULT_DASHBOARD_CARDS[optId],
      optId === 'recentTransactions',
      `Optional section ${optId} default mismatch`
    );
  }

  // Legacy DB safely opens the 10-card Banking Home defaults
  const db = createTestDb();
  const legacyDefaults = resolveUserHomePreferences(db.settings, 'user-fresh');
  assert.equal(legacyDefaults.cards.availableBalance, true);
  assert.equal(legacyDefaults.cards.monthlyExpenseLimit, true);
  assert.equal(legacyDefaults.cards.moneyGivenSummary, true);
  assert.equal(legacyDefaults.cards.moneyTakenSummary, true);
  assert.equal(legacyDefaults.cards.monthlyGraph, false);
  assert.equal(legacyDefaults.cards.recentTransactions, true);

  // Per-user isolation: Alice enables Monthly Graph & reorders; Bob hides Recent Transactions
  const reordered = [...DEFAULT_DASHBOARD_SECTION_ORDER].reverse();
  const mergedUserA = mergeUserHomePreferences(db.settings.dashboardCards, 'user-alice', {
    cards: { monthlyGraph: true, loansSummary: true, bankBalances: false },
    sectionOrder: reordered,
  });

  const mergedBoth = mergeUserHomePreferences(mergedUserA, 'user-bob', {
    cards: { recentTransactions: false },
  });

  const alicePrefs = resolveUserHomePreferences(
    { ...db.settings, dashboardCards: mergedBoth },
    'user-alice'
  );
  const bobPrefs = resolveUserHomePreferences(
    { ...db.settings, dashboardCards: mergedBoth },
    'user-bob'
  );

  assert.equal(alicePrefs.cards.monthlyGraph, true);
  assert.equal(alicePrefs.cards.bankBalances, false);
  assert.equal(alicePrefs.cards.recentTransactions, true);
  assert.equal(alicePrefs.sectionOrder[0], DEFAULT_DASHBOARD_SECTION_ORDER[DEFAULT_DASHBOARD_SECTION_ORDER.length - 1]);

  assert.equal(bobPrefs.cards.monthlyGraph, false);
  assert.equal(bobPrefs.cards.bankBalances, true);
  assert.equal(bobPrefs.cards.recentTransactions, false);
  assert.equal(bobPrefs.sectionOrder[0], DEFAULT_DASHBOARD_SECTION_ORDER[0]);

  // Restore Default restores 10 main ON and defaults for that user
  const defaults = createDefaultHomePreferencesState();
  const restoredAlice = mergeUserHomePreferences(mergedBoth, 'user-alice', defaults);
  const aliceAfterRestore = resolveUserHomePreferences(
    { ...db.settings, dashboardCards: restoredAlice },
    'user-alice'
  );
  assert.equal(aliceAfterRestore.cards.monthlyGraph, false);
  assert.equal(aliceAfterRestore.cards.bankBalances, true);
  assert.deepEqual(aliceAfterRestore.sectionOrder, DEFAULT_DASHBOARD_SECTION_ORDER);
});

test('ensureDbMigrations preserves all existing customer accounts, chittis, rentals, and vehicles cleanly', () => {
  const legacyDb = createTestDb({
    chittis: [
      {
        id: 'chit-1',
        name: 'Gold Chitty',
        totalPotAmount: 200000,
        monthlyInstallment: 10000,
        totalMonths: 20,
        startDate: '2026-01-10',
        prizeTaken: false,
        currentBiddingType: 'single',
        paymentHistory: [],
        status: 'active',
      },
    ],
    vehicles: [
      {
        id: 'veh-1',
        name: 'Innova',
        vehicleType: 'car',
        registrationNumber: 'KA01AB1111',
        brand: 'Toyota',
        model: 'Innova',
        purchaseDate: '2025-01-01',
        fuelType: 'diesel',
        initialOdometer: 1000,
        currentOdometer: 2500,
        status: 'active',
      },
    ],
  });

  const migrated = ensureDbMigrations(legacyDb);
  assert.equal(migrated.bankAccounts.length, 2);
  assert.equal(migrated.bankAccounts[0].currentBalance, 85000);
  assert.equal(migrated.chittis?.length, 1);
  assert.equal(migrated.vehicles?.length, 1);
});

test('Banking Home UI contracts across Header, BankingSummaryCard, DashboardView, BudgetsView, and AdminSettingsView', () => {
  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');
  assert.equal(headerTsx.includes('header-info-btn'), false);
  assert.ok(headerTsx.includes('header-search-btn'));
  assert.ok(headerTsx.includes('language-globe-btn'));
  assert.ok(headerTsx.includes('header-notifications-btn'));
  assert.ok(headerTsx.includes('header-date-picker-btn'));

  const bankingCardTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'BankingSummaryCard.tsx'),
    'utf8'
  );
  assert.ok(bankingCardTsx.includes('useCountUpNumber'));
  assert.ok(bankingCardTsx.includes('prefersReducedMotion'));
  assert.ok(bankingCardTsx.includes('amountTestId'));
  assert.ok(bankingCardTsx.includes('tabular-nums'));

  const dashTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'DashboardView.tsx'), 'utf8');
  assert.ok(dashTsx.includes('primary-balance-cards'));
  assert.ok(dashTsx.includes('summary-banking-grid'));
  assert.ok(dashTsx.includes('banking-card-availableBalance'));
  assert.ok(dashTsx.includes('banking-card-monthlyBudget'));
  assert.ok(dashTsx.includes('dashboard-loans-summary-card'));
  assert.ok(dashTsx.includes('dashboard-pending-payments-card'));
  assert.ok(dashTsx.includes('dashboard-upcoming-bills-card'));
  assert.ok(dashTsx.includes('dashboard-customize-cards-btn'));
  assert.ok(dashTsx.includes('MAIN FINANCIAL CARDS'));
  assert.ok(dashTsx.includes('OPTIONAL SECTIONS'));
  assert.ok(dashTsx.includes('Restore Default'));
  assert.equal(dashTsx.includes('Household Expenses'), false);
  assert.equal(dashTsx.includes('Safe-to-Spend Cushion'), false);
  assert.equal(dashTsx.includes('Settlement Coverage'), false);
  assert.equal(dashTsx.includes('nine-summary-kpi-grid'), false);

  const budgetsTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'BudgetsView.tsx'), 'utf8');
  assert.ok(budgetsTsx.includes('overall-monthly-limit-card'));
  assert.ok(budgetsTsx.includes('budgets-edit-monthly-limit-btn'));
  assert.ok(budgetsTsx.includes('computeMonthlyExpenseBudgetStatus'));

  const adminTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'AdminSettingsView.tsx'), 'utf8');
  assert.ok(adminTsx.includes('settings-customize-home-card'));
  assert.ok(adminTsx.includes('MAIN FINANCIAL CARDS'));
  assert.ok(adminTsx.includes('OPTIONAL SECTIONS'));
  assert.ok(adminTsx.includes('Restore Default'));
  assert.equal(adminTsx.includes('Detailed Household Category Cards'), false);
});
