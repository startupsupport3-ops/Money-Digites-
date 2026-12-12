import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDbMigrations } from '../src/utils/migrations';
import {
  computeAllDashboardDonuts,
  computePrimaryBalanceIndicators,
  summarizeDashboardFinancialOverview,
} from '../src/utils/dashboardFilters';
import { FamilyFinanceDB } from '../src/types/finance';

function createBaseTestDb(overrides?: Partial<FamilyFinanceDB>): FamilyFinanceDB {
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
      moduleOrder: [],
      autoLockMinutes: 15,
      securityQuestion: 'Keyword?',
      currency: 'INR',
      language: 'en',
    },
    bankAccounts: [
      {
        id: 'acc-sbi',
        name: 'SBI Bank',
        accountType: 'bank',
        accountStatus: 'Active',
        accountNumberMask: '•••• 4892',
        openingBalance: 75000,
        currentBalance: 75000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
      {
        id: 'acc-cash',
        name: 'Cash in Hand',
        accountType: 'cash',
        accountStatus: 'Active',
        accountNumberMask: 'CASH WALLET',
        openingBalance: 25000,
        currentBalance: 25000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
    ],
    bankTransfers: [],
    rentalHouses: [],
    incomes: [
      {
        id: 'inc-1',
        date: '2026-11-02',
        amount: 60000,
        source: 'Salary',
        category: 'Salary',
        bankAccountId: 'acc-sbi',
        description: 'Monthly Salary',
        incomeStatus: 'received',
      },
      {
        id: 'inc-2',
        date: '2026-11-08',
        amount: 40000,
        source: 'Rental Income',
        category: 'Rental',
        bankAccountId: 'acc-sbi',
        description: 'Shop Rent',
        incomeStatus: 'received',
      },
    ],
    expenses: [
      {
        id: 'exp-1',
        date: '2026-11-05',
        categoryId: 'cat-rent',
        categoryName: 'House Rent',
        amount: 35000,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'Bank Transfer',
        payee: 'Owner',
        description: 'Monthly rent',
        paymentStatus: 'paid',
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
    categories: [
      {
        id: 'cat-rent',
        name: 'House Rent',
        color: '#087F5B',
        iconName: 'Home',
        isHouseholdExpense: true,
        isEnabled: true,
      },
    ],
    auditLogs: [],
    ...overrides,
  };
  return ensureDbMigrations(base);
}

test('computePrimaryBalanceIndicators calculates accurate ring percentages for Bank, Cash, Income, and Expenses', () => {
  const db = createBaseTestDb();
  const overview = summarizeDashboardFinancialOverview(db, '2026-11-01', '2026-11-30', '2026-11-20');
  const donuts = computeAllDashboardDonuts(db, '2026-11-01', '2026-11-30');
  const indicators = computePrimaryBalanceIndicators(overview, donuts);

  assert.equal(indicators.length, 4);

  const bank = indicators.find((i) => i.id === 'bank_balance')!;
  const cash = indicators.find((i) => i.id === 'cash_in_hand')!;
  const income = indicators.find((i) => i.id === 'total_income')!;
  const expenses = indicators.find((i) => i.id === 'total_expenses')!;

  // 75k bank + 25k cash = 100k available -> 75% bank, 25% cash
  assert.equal(bank.amount, 75000);
  assert.equal(bank.percentage, 75);
  assert.equal(bank.displayPercentage, 75);
  assert.equal(bank.accentColor, '#047857');

  assert.equal(cash.amount, 25000);
  assert.equal(cash.percentage, 25);
  assert.equal(cash.displayPercentage, 25);
  assert.equal(cash.accentColor, '#D4AF37');

  // Top income share = Salary 60k / 100k = 60%
  assert.equal(income.amount, 100000);
  assert.equal(income.percentage, 60);
  assert.equal(income.displayPercentage, 60);
  assert.equal(income.accentColor, '#064E3B');

  // Expenses = 35k / 100k income = 35%
  assert.equal(expenses.amount, 35000);
  assert.equal(expenses.percentage, 35);
  assert.equal(expenses.displayPercentage, 35);
});

test('computePrimaryBalanceIndicators clamps overspent expense ring at 100% while showing true percentage and handles zero balances safely', () => {
  const deficitDb = createBaseTestDb({
    expenses: [
      {
        id: 'exp-overspend',
        date: '2026-11-10',
        categoryId: 'cat-rent',
        categoryName: 'House Rent',
        amount: 125000,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'Bank Transfer',
        payee: 'Vendor',
        description: 'Major repair',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
      },
    ],
  });
  const overview = summarizeDashboardFinancialOverview(deficitDb, '2026-11-01', '2026-11-30', '2026-11-20');
  const donuts = computeAllDashboardDonuts(deficitDb, '2026-11-01', '2026-11-30');
  const indicators = computePrimaryBalanceIndicators(overview, donuts);

  const expenses = indicators.find((i) => i.id === 'total_expenses')!;
  assert.equal(expenses.amount, 125000);
  assert.equal(expenses.percentage, 100);
  assert.equal(expenses.displayPercentage, 125);

  // Zero-activity & zero-balance edge case
  const emptyDb = createBaseTestDb({
    bankAccounts: [
      {
        id: 'acc-empty',
        name: 'Zero Bank',
        accountType: 'bank',
        accountStatus: 'Active',
        accountNumberMask: '•••• 0000',
        openingBalance: 0,
        currentBalance: 0,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
    ],
    incomes: [
      {
        id: 'inc-exp',
        date: '2026-11-25',
        amount: 12000,
        source: 'Bonus',
        category: 'Bonus',
        bankAccountId: 'acc-empty',
        description: 'Expected',
        incomeStatus: 'expected',
      },
    ],
    expenses: [],
  });
  const zeroOverview = summarizeDashboardFinancialOverview(emptyDb, '2026-11-01', '2026-11-30', '2026-11-20');
  const zeroDonuts = computeAllDashboardDonuts(emptyDb, '2026-11-01', '2026-11-30');
  const zeroIndicators = computePrimaryBalanceIndicators(zeroOverview, zeroDonuts);

  for (const ind of zeroIndicators) {
    assert.equal(Number.isNaN(ind.percentage), false);
    assert.equal(Number.isNaN(ind.displayPercentage), false);
  }
  const zeroIncomeInd = zeroIndicators.find((i) => i.id === 'total_income')!;
  assert.equal(zeroIncomeInd.percentage, 0);
  assert.ok(zeroIncomeInd.subtitle.includes('Expected'));
});

test('Emerald Luxury theme, Header, Navigation, Settings Family Admin, Dashboard, and memoization contracts hold', () => {
  const rootDir = path.resolve(import.meta.dirname, '..');

  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('#FBF9F5'));
  assert.ok(indexHtml.includes('#047857'));
  assert.ok(indexHtml.includes('#064E3B'));
  assert.ok(indexHtml.includes('Plus+Jakarta+Sans'));
  assert.ok(indexHtml.includes('DM+Sans'));

  const indexCss = fs.readFileSync(path.join(rootDir, 'src', 'index.css'), 'utf8');
  assert.ok(indexCss.includes('Plus Jakarta Sans'));
  assert.ok(indexCss.includes('DM Sans'));
  assert.ok(indexCss.includes('#FBF9F5'));
  assert.ok(indexCss.includes('#FFFFFF'));
  assert.ok(indexCss.includes('#047857'));
  assert.ok(indexCss.includes('#064E3B'));
  assert.ok(indexCss.includes('#D4AF37'));
  assert.ok(indexCss.includes('#E5E7EB'));
  assert.ok(indexCss.includes('prefers-reduced-motion: reduce'));

  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');
  assert.equal(headerTsx.includes('backdrop-blur-md'), false);
  assert.equal(/Admin Mode|Unlock Admin Panel/i.test(headerTsx), false);
  assert.ok(headerTsx.includes('language-globe-btn'));
  assert.ok(headerTsx.includes('lang-option-'));
  assert.ok(headerTsx.includes('PWAInstallButton'));
  assert.ok(headerTsx.includes('header-notifications-btn'));
  assert.ok(headerTsx.includes('header-quick-add-btn'));
  assert.ok(headerTsx.includes('header-search-btn'));
  assert.ok(headerTsx.includes('<CalendarDateModal'));

  const pwaBtn = fs.readFileSync(path.join(rootDir, 'src', 'components', 'PWAInstallButton.tsx'), 'utf8');
  assert.ok(pwaBtn.includes('<Info'));
  assert.equal(pwaBtn.includes('SW Controlling'), false);
  assert.equal(pwaBtn.includes('SW Initializing'), false);

  const navTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Navigation.tsx'), 'utf8');
  assert.ok(navTsx.includes('bottom-nav-more'));
  assert.ok(navTsx.includes('min-h-[48px]'));
  assert.ok(navTsx.includes('#064E3B'));
  for (const requiredItem of [
    'Settings',
    'Family Admin',
    'Reports',
    'Loans',
    'Credit Cards',
    'Budgets',
    'Savings',
    'Rent & Lease',
  ]) {
    assert.ok(navTsx.includes(requiredItem), `Navigation missing More item: ${requiredItem}`);
  }

  const adminView = fs.readFileSync(path.join(rootDir, 'src', 'views', 'AdminSettingsView.tsx'), 'utf8');
  assert.ok(adminView.includes('settings-family-admin-card'));
  assert.ok(adminView.includes('settings-unlock-family-admin-btn'));
  assert.ok(adminView.includes("accountMode === 'admin' && isAdmin"));
  assert.ok(adminView.includes('admin-save-status-banner'));

  const dashView = fs.readFileSync(path.join(rootDir, 'src', 'views', 'DashboardView.tsx'), 'utf8');
  assert.ok(dashView.includes('Total Available Balance'));
  assert.ok(dashView.includes('hero-available-balance'));
  assert.ok(dashView.includes('primary-balance-cards'));
  assert.ok(dashView.includes('summary-banking-grid'));
  assert.ok(dashView.includes('BankingSummaryCard'));
  assert.ok(dashView.includes('useCallback'));
  assert.equal(dashView.includes('from-emerald-600 via-teal-600'), false);

  // Memoized dashboard panels for smooth animations & navigation
  for (const relPath of [
    'src/components/BankingSummaryCard.tsx',
    'src/components/InteractiveDonutChart.tsx',
    'src/components/DashboardChartsPanel.tsx',
    'src/components/DashboardExpenseAnalysisPanel.tsx',
    'src/components/DashboardExpenseFilterPanel.tsx',
  ]) {
    const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    assert.ok(content.includes('React.memo'), `${relPath} must use React.memo`);
  }
});
