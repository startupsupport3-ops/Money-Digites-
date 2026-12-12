import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
  applyFamilyBusinessSeparation,
  computeExpensePeriodPopupSummary,
  computeGoldDashboardSummary,
  isBusinessBankAccount,
} from '../src/utils/dashboardFilters';
import {
  collectActionableAlerts,
  computePendingRemindersBadgeCount,
} from '../src/utils/reminderNotifications';
import {
  DEFAULT_DASHBOARD_SECTION_ORDER,
  mergeUserHomePreferences,
  normalizePriorityCards,
  resolveUserHomePreferences,
} from '../src/utils/migrations';
import { computeVehicleMileageSummary } from '../src/utils/vehicleFinance';
import { CURRENT_TERMS_VERSION, hasAcceptedTerms } from '../src/components/TermsPrivacyModal';
import { FamilyFinanceDB } from '../src/types/finance';

const rootDir = path.resolve(import.meta.dirname, '..');

function makeFixtureDb(overrides?: Partial<FamilyFinanceDB>): FamilyFinanceDB {
  const base: FamilyFinanceDB = {
    version: 2,
    syncRevision: 1,
    lastUpdatedAt: '2026-12-04T10:00:00+05:30',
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
        id: 'acc-family-sbi',
        name: 'SBI Family Savings',
        accountType: 'bank',
        accountStatus: 'Active',
        accountNumberMask: '•••• 4401',
        openingBalance: 120000,
        currentBalance: 120000,
        updatedAt: '2026-12-04T10:00:00+05:30',
      },
      {
        id: 'acc-biz-icici',
        name: 'ICICI Business Current',
        accountType: 'bank',
        accountStatus: 'Active',
        accountNumberMask: '•••• 8899',
        openingBalance: 65000,
        currentBalance: 65000,
        notes: 'Business settlements account',
        updatedAt: '2026-12-04T10:00:00+05:30',
      },
    ],
    bankTransfers: [],
    rentalHouses: [],
    incomes: [
      {
        id: 'inc-today',
        date: '2026-12-04',
        amount: 5000,
        source: 'Freelance Bonus',
        category: 'Salary',
        bankAccountId: 'acc-family-sbi',
        description: 'Today family credit',
      },
      {
        id: 'inc-prev-month',
        date: '2026-11-15',
        amount: 80000,
        source: 'Salary',
        category: 'Salary',
        bankAccountId: 'acc-family-sbi',
        description: 'Nov salary',
      },
      {
        id: 'inc-biz-acct',
        date: '2026-12-02',
        amount: 22000,
        source: 'Shop Sales',
        category: 'Business Income',
        bankAccountId: 'acc-biz-icici',
        description: 'Merchant settlement',
      },
    ],
    expenses: [
      {
        id: 'exp-today',
        date: '2026-12-04',
        categoryId: 'cat-groceries',
        categoryName: 'Groceries',
        amount: 1200,
        paymentMethod: 'UPI',
        paymentStatus: 'paid',
        bankAccountId: 'acc-family-sbi',
        payee: 'Fresh Mart',
        isRecurring: false,
        isFixed: false,
        description: 'Vegetables & rice',
      },
      {
        id: 'exp-yesterday',
        date: '2026-12-03',
        categoryId: 'cat-milk',
        categoryName: 'Milk',
        amount: 350,
        paymentMethod: 'Cash',
        paymentStatus: 'paid',
        bankAccountId: 'acc-family-sbi',
        payee: 'Nandini Dairy',
        isRecurring: false,
        isFixed: false,
        description: 'Dairy',
      },
      {
        id: 'exp-last-week',
        date: '2026-11-26',
        categoryId: 'cat-electricity',
        categoryName: 'Electricity',
        amount: 2450,
        paymentMethod: 'Bank Account',
        paymentStatus: 'paid',
        bankAccountId: 'acc-family-sbi',
        payee: 'BESCOM',
        isRecurring: true,
        isFixed: true,
        description: 'Home power bill',
      },
      {
        id: 'exp-biz',
        date: '2026-12-04',
        categoryId: 'cat-business-expenses',
        categoryName: 'Business Expenses',
        amount: 4500,
        paymentMethod: 'UPI',
        paymentStatus: 'paid',
        bankAccountId: 'acc-biz-icici',
        payee: 'Wholesale Supplier',
        isRecurring: false,
        isFixed: false,
        description: 'Shop stock purchase',
      },
    ],
    categories: [
      { id: 'cat-groceries', name: 'Groceries', color: '#047857', iconName: 'shopping-cart', isHouseholdExpense: true, isEnabled: true },
      { id: 'cat-milk', name: 'Milk', color: '#0D9488', iconName: 'milk', isHouseholdExpense: true, isEnabled: true },
      { id: 'cat-electricity', name: 'Electricity', color: '#D97706', iconName: 'zap', isHouseholdExpense: true, isEnabled: true },
      { id: 'cat-business-expenses', name: 'Business Expenses', color: '#0284C7', iconName: 'briefcase', isHouseholdExpense: false, isEnabled: true },
    ],
    businessProfiles: [
      {
        id: 'bp-1',
        name: 'Sri Lakshmi Stores',
        industryType: 'grocery_kirana',
        defaultBankAccountId: 'acc-biz-icici',
        active: true,
      },
    ],
    businessRecords: [
      {
        id: 'br-1',
        date: '2026-12-02',
        businessName: 'Sri Lakshmi Stores',
        sourceName: 'Direct Store Sales',
        grossSales: 25000,
        platformCommission: 2000,
        advertisingExpenses: 1000,
        groceryDeductions: 0,
        otherExpenses: 0,
        netSettlement: 22000,
        actualBankReceived: 22000,
        pendingPayout: 0,
        paymentMethod: 'Bank Transfer',
        settlementDate: '2026-12-02',
        bankAccountId: 'acc-biz-icici',
        notes: 'Weekly settlement',
      },
    ],
    savingsGoals: [
      {
        id: 'sav-gold',
        name: 'Family Gold Coins',
        investmentType: 'gold',
        goldGrams: 16,
        targetAmount: 180000,
        currentAmount: 120000,
        startDate: '2026-01-01',
        targetDate: '2027-06-01',
        depositHistory: [],
      },
      {
        id: 'sav-edu',
        name: 'Education Fund',
        investmentType: 'fd',
        targetAmount: 300000,
        currentAmount: 95000,
        startDate: '2026-01-01',
        targetDate: '2028-05-01',
        depositHistory: [],
      },
    ],
    loans: [],
    moneyGiven: [],
    recurringReminders: [],
    budgets: [
      {
        id: 'bud-overall',
        monthKey: 'recurring',
        categoryId: OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
        categoryName: 'Overall Monthly Expense Limit',
        limitAmount: 5000,
        alertThresholdPercent: 80,
      },
    ],
    auditLogs: [],
  };

  return { ...base, ...overrides };
}

test('ExpensePeriodPopup computes live Income, Expenses, Balance & category breakdown for all 7 periods', () => {
  const db = makeFixtureDb();
  const refDate = '2026-12-04';

  const today = computeExpensePeriodPopupSummary(db, 'today', { referenceDateStr: refDate });
  assert.equal(today.totalIncome, 5000);
  assert.equal(today.totalExpenses, 5700); // 1200 + 4500
  assert.equal(today.netBalance, -700);
  assert.equal(today.expenseCount, 2);

  const yesterday = computeExpensePeriodPopupSummary(db, 'yesterday', { referenceDateStr: refDate });
  assert.equal(yesterday.totalIncome, 0);
  assert.equal(yesterday.totalExpenses, 350);
  assert.equal(yesterday.cashTotal, 350);

  const last7Days = computeExpensePeriodPopupSummary(db, 'last_7_days', { referenceDateStr: refDate });
  assert.equal(last7Days.totalIncome, 27000);
  assert.equal(last7Days.totalExpenses, 6050);

  const lastWeek = computeExpensePeriodPopupSummary(db, 'last_week', { referenceDateStr: refDate });
  assert.equal(lastWeek.totalExpenses, 2450);

  const thisMonth = computeExpensePeriodPopupSummary(db, 'this_month', { referenceDateStr: refDate });
  assert.equal(thisMonth.totalIncome, 27000);
  assert.equal(thisMonth.totalExpenses, 6050);

  const prevMonth = computeExpensePeriodPopupSummary(db, 'previous_month', { referenceDateStr: refDate });
  assert.equal(prevMonth.totalIncome, 80000);
  assert.equal(prevMonth.totalExpenses, 2450);

  const custom = computeExpensePeriodPopupSummary(db, 'custom_range', {
    referenceDateStr: refDate,
    customFromDate: '2026-12-03',
    customToDate: '2026-12-04',
  });
  assert.equal(custom.totalIncome, 5000);
  assert.equal(custom.totalExpenses, 6050);
});

test('Family vs Business home separation filters dashboard view non-destructively while keeping raw DB intact', () => {
  const db = makeFixtureDb();
  const bizBank = db.bankAccounts.find((a) => a.id === 'acc-biz-icici')!;
  const familyBank = db.bankAccounts.find((a) => a.id === 'acc-family-sbi')!;

  assert.equal(isBusinessBankAccount(bizBank, db), true);
  assert.equal(isBusinessBankAccount(familyBank, db), false);

  const familyOnlyDb = applyFamilyBusinessSeparation(db, true);
  assert.equal(familyOnlyDb.bankAccounts.length, 1);
  assert.equal(familyOnlyDb.bankAccounts[0].id, 'acc-family-sbi');
  assert.equal(familyOnlyDb.businessRecords?.length, 0);
  assert.equal(
    familyOnlyDb.expenses.some((e) => e.categoryId === 'cat-business-expenses'),
    false
  );
  assert.equal(
    familyOnlyDb.incomes.some((i) => i.bankAccountId === 'acc-biz-icici'),
    false
  );

  // Original raw DB untouched
  assert.equal(db.bankAccounts.length, 2);
  assert.equal(db.expenses.length, 4);
  assert.equal(db.businessRecords?.length, 1);
});

test('Gold dashboard summary aggregates gold savings goals & grams accurately', () => {
  const db = makeFixtureDb();
  const goldSummary = computeGoldDashboardSummary(db);
  assert.equal(goldSummary.goalCount, 1);
  assert.equal(goldSummary.totalGrams, 16);
  assert.equal(goldSummary.totalCurrentValue, 120000);
  assert.equal(goldSummary.totalTargetValue, 180000);
});

test('Budget alert notifications evaluate Overall Monthly Expense Limit & trigger badge counts when limit exceeded', () => {
  // 2026-12 total expenses = 6050 vs limit 5000 -> exceeded (danger)
  const db = makeFixtureDb();
  const alerts = collectActionableAlerts(db, '2026-12');
  const overallAlert = alerts.find((a) => a.id.includes('budget-overall-'));
  assert.ok(overallAlert, 'Expected overall monthly limit budget alert');
  assert.equal(overallAlert?.severity, 'danger');
  assert.equal(overallAlert?.kind, 'budget');

  const badge = computePendingRemindersBadgeCount(db, '2026-12');
  assert.ok(badge >= 1, 'Pending reminders badge count should include budget alert');
});

test('Priority card pinning persists per user and normalizes safely without losing other cards', () => {
  const db = makeFixtureDb();
  const normalized = normalizePriorityCards(['availableBalance', 'goldSummary', 'availableBalance']);
  assert.deepEqual(normalized, ['availableBalance', 'goldSummary']);

  const merged = mergeUserHomePreferences(db.settings.dashboardCards, 'user-priya', {
    cards: { goldSummary: true },
    sectionOrder: DEFAULT_DASHBOARD_SECTION_ORDER,
    priorityCards: ['goldSummary', 'loansSummary'],
  });

  const priyaPrefs = resolveUserHomePreferences({ ...db.settings, dashboardCards: merged }, 'user-priya');
  const otherPrefs = resolveUserHomePreferences({ ...db.settings, dashboardCards: merged }, 'user-rahul');

  assert.equal(priyaPrefs.cards.goldSummary, true);
  assert.deepEqual(priyaPrefs.priorityCards, ['goldSummary', 'loansSummary']);
  assert.deepEqual(otherPrefs.priorityCards, []);
});

test('Terms & Privacy helper recognizes onboarding acceptance timestamp & version', () => {
  assert.equal(CURRENT_TERMS_VERSION, '2026-12');
  assert.equal(hasAcceptedTerms(undefined, undefined), false);
  assert.equal(
    hasAcceptedTerms({ completed: true, termsAcceptedAt: '2026-12-04T10:15:00+05:30' }, undefined),
    true
  );
});

test('Vehicle fuel mileage distinguishes Measured (Full-to-Full) vs Pending Full Tank clearly', () => {
  const vehicle = {
    id: 'veh-1',
    name: 'Honda City',
    vehicleType: 'car' as const,
    registrationNumber: 'KA01MX2026',
    brand: 'Honda',
    model: 'City',
    purchaseDate: '2024-01-01',
    fuelType: 'petrol' as const,
    initialOdometer: 10000,
    currentOdometer: 10450,
    status: 'active' as const,
  };

  const singleFull = computeVehicleMileageSummary(
    vehicle,
    [
      {
        id: 'f1',
        vehicleId: 'veh-1',
        date: '2026-12-01',
        odometer: 10000,
        fuelType: 'petrol',
        quantity: 30,
        pricePerUnit: 102,
        totalAmount: 3060,
        paymentMethod: 'UPI',
        bankAccountId: 'acc-family-sbi',
        isFullTank: true,
      },
    ],
    '2026-12'
  );
  assert.equal(singleFull.overallMeasuredMileage, null);
  assert.equal(singleFull.estimatedStatusLabel, 'Pending Full Tank');

  const measuredTwoFull = computeVehicleMileageSummary(
    vehicle,
    [
      {
        id: 'f1',
        vehicleId: 'veh-1',
        date: '2026-12-01',
        odometer: 10000,
        fuelType: 'petrol',
        quantity: 30,
        pricePerUnit: 102,
        totalAmount: 3060,
        paymentMethod: 'UPI',
        bankAccountId: 'acc-family-sbi',
        isFullTank: true,
      },
      {
        id: 'f2',
        vehicleId: 'veh-1',
        date: '2026-12-04',
        odometer: 10450,
        fuelType: 'petrol',
        quantity: 30,
        pricePerUnit: 102,
        totalAmount: 3060,
        paymentMethod: 'UPI',
        bankAccountId: 'acc-family-sbi',
        isFullTank: true,
      },
    ],
    '2026-12'
  );
  assert.equal(measuredTwoFull.overallMeasuredMileage, 15);
  assert.equal(measuredTwoFull.estimatedStatusLabel, 'Measured (Full-to-Full)');
  assert.equal(measuredTwoFull.monthlyMeasuredMileage, 15);
});

test('Light/Dark theme tokens, Terms integration, Refer a Friend, and Simplified Settings UI contracts exist', () => {
  const indexCss = fs.readFileSync(path.join(rootDir, 'src', 'index.css'), 'utf8');
  assert.ok(indexCss.includes('@custom-variant dark'));
  assert.ok(indexCss.includes('.dark .aurora-glass-card'));

  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('kutumba_theme'));

  const appTsx = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
  assert.ok(appTsx.includes('register-terms-checkbox'));
  assert.ok(appTsx.includes('signin-theme-toggle-btn'));
  assert.ok(appTsx.includes('<TermsPrivacyModal'));

  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');
  assert.ok(headerTsx.includes('theme-toggle-btn'));
  assert.ok(headerTsx.includes('profile-menu-refer-btn'));

  const adminTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'AdminSettingsView.tsx'), 'utf8');
  assert.ok(adminTsx.includes('settings-theme-toggle-btn'));
  assert.ok(adminTsx.includes('settings-separate-business-toggle'));
  assert.ok(adminTsx.includes('settings-scene-selector'));
  assert.equal(adminTsx.includes('settings-terms-btn'), false);
  assert.equal(adminTsx.includes('TermsPrivacyModal'), false);
  assert.ok(adminTsx.includes('settings-logout-btn'));
  assert.ok(adminTsx.includes('settings-family-admin-card'));

  const dashTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'DashboardView.tsx'), 'utf8');
  assert.ok(dashTsx.includes('quick-action-refer-btn'));

  const auroraBg = fs.readFileSync(path.join(rootDir, 'src', 'components', 'AuroraBackground.tsx'), 'utf8');
  assert.ok(auroraBg.includes('aurora-base-canvas'));
  assert.ok(indexCss.includes('.dark .aurora-base-canvas'));
  assert.ok(indexCss.includes('.dark [role="dialog"]'));

  const expensesTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'ExpensesView.tsx'), 'utf8');
  assert.equal(expensesTsx.includes('HouseRentTrackerPanel'), false);
  assert.equal(expensesTsx.includes('BescomBillTrackerPanel'), false);
  assert.ok(expensesTsx.includes('Month Total Expenses'));

  const reportsTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'ReportsView.tsx'), 'utf8');
  assert.equal(reportsTsx.includes('Print Preview'), false);
  assert.ok(reportsTsx.includes('reports-export-csv-btn'));
  assert.ok(reportsTsx.includes('reports-export-excel-btn'));
  assert.ok(reportsTsx.includes('reports-print-btn'));
  assert.ok(reportsTsx.includes('reports-clickable-dates-bar'));
  assert.ok(reportsTsx.includes('handleDateClick('));

  const fuelTabTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'vehicle', 'VehicleFuelTab.tsx'),
    'utf8'
  );
  assert.ok(fuelTabTsx.includes('odometer-same-hint'));
  assert.ok(fuelTabTsx.includes('.toFixed(2)'));
  assert.ok(fuelTabTsx.includes('min="0.001"'));
  assert.ok(fuelTabTsx.includes('step="0.1"'));
});
