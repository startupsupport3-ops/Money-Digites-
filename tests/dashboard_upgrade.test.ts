import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDbMigrations } from '../src/utils/migrations';
import { applyMutationToDb } from '../src/utils/syncEngine';
import {
  computeAllDashboardDonuts,
  computeTenCategoryExpenseAnalysis,
  getPreviousComparisonRange,
  resolveDashboardDateRange,
  summarizeDashboardFinancialOverview,
} from '../src/utils/dashboardFilters';
import { FamilyFinanceDB } from '../src/types/finance';

function createDashboardUpgradeDb(): FamilyFinanceDB {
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
      language: 'en',
    },
    bankAccounts: [
      {
        id: 'acc-sbi',
        name: 'SBI Bank',
        accountType: 'bank',
        accountStatus: 'Active',
        accountNumberMask: '•••• 4892',
        openingBalance: 60000,
        currentBalance: 60000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
      {
        id: 'acc-hdfc',
        name: 'HDFC Bank',
        accountType: 'bank',
        accountStatus: 'Active',
        accountNumberMask: '•••• 7130',
        openingBalance: 40000,
        currentBalance: 40000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
      {
        id: 'acc-inactive',
        name: 'Closed Old Bank',
        accountType: 'bank',
        accountStatus: 'Inactive',
        accountNumberMask: '•••• 0001',
        openingBalance: 99999,
        currentBalance: 99999,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
      {
        id: 'acc-cash',
        name: 'Cash in Hand',
        accountType: 'cash',
        accountStatus: 'Active',
        accountNumberMask: 'CASH WALLET',
        openingBalance: 12000,
        currentBalance: 12000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
    ],
    bankTransfers: [
      {
        id: 'tr-1',
        date: '2026-11-12',
        fromAccountId: 'acc-sbi',
        toAccountId: 'acc-cash',
        amount: 5000,
        paymentMethod: 'ATM Withdrawal',
      },
    ],
    rentalHouses: [],
    incomes: [
      {
        id: 'inc-salary',
        date: '2026-11-02',
        amount: 80000,
        source: 'Salary',
        category: 'Salary',
        bankAccountId: 'acc-sbi',
        description: 'Monthly Salary',
        incomeStatus: 'received',
      },
      {
        id: 'inc-rent',
        date: '2026-11-05',
        amount: 20000,
        source: 'Rental Income',
        category: 'Rental',
        bankAccountId: 'acc-hdfc',
        description: 'Flat Rent',
        incomeStatus: 'received',
      },
      {
        id: 'inc-expected',
        date: '2026-11-25',
        amount: 15000,
        source: 'Bonus Expected',
        category: 'Bonus',
        bankAccountId: 'acc-sbi',
        description: 'Pending bonus',
        incomeStatus: 'expected',
      },
    ],
    expenses: [
      // Current month (2026-11) covering all 10 analysis categories
      {
        id: 'exp-rent-nov',
        date: '2026-11-03',
        categoryId: 'cat-rent',
        categoryName: 'House Rent',
        amount: 15000,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'Bank Transfer',
        payee: 'Landlord',
        description: 'November House Rent',
        paymentStatus: 'paid',
        isRecurring: true,
        isFixed: true,
      },
      {
        id: 'exp-bescom-nov',
        date: '2026-11-06',
        categoryId: 'cat-bescom',
        categoryName: 'Home BESCOM bill',
        amount: 2200,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'UPI',
        payee: 'BESCOM',
        description: 'November electricity',
        paymentStatus: 'paid',
        isRecurring: true,
        isFixed: true,
      },
      {
        id: 'exp-groceries-nov',
        date: '2026-11-10',
        categoryId: 'cat-groceries',
        categoryName: 'Groceries',
        amount: 4500,
        bankAccountId: 'acc-cash',
        paymentMethod: 'Cash',
        payee: 'Kirana Store',
        description: 'Monthly ration and vegetables',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
      },
      {
        id: 'exp-food-nov',
        date: '2026-11-12',
        categoryId: 'cat-food',
        categoryName: 'Bakery & Snacks',
        amount: 1800,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'UPI',
        payee: 'Udupi Restaurant',
        description: 'Family dinner',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
      },
      {
        id: 'exp-edu-nov',
        date: '2026-11-14',
        categoryId: 'cat-edu',
        categoryName: 'School Fees',
        amount: 6000,
        bankAccountId: 'acc-hdfc',
        paymentMethod: 'Bank Transfer',
        payee: 'National Public School',
        description: 'Term school fee',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: true,
      },
      {
        id: 'exp-med-nov',
        date: '2026-11-15',
        categoryId: 'cat-med',
        categoryName: 'Medical',
        amount: 1500,
        bankAccountId: 'acc-cash',
        paymentMethod: 'Cash',
        payee: 'Apollo Pharmacy',
        description: 'Medicine',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
      },
      {
        id: 'exp-trans-nov',
        date: '2026-11-18',
        categoryId: 'cat-trans',
        categoryName: 'Transport',
        amount: 2400,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'UPI',
        payee: 'IndianOil',
        description: 'Petrol fill',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
      },
      {
        id: 'exp-sal-nov',
        date: '2026-11-19',
        categoryId: 'cat-sal',
        categoryName: 'Househelp',
        amount: 3500,
        bankAccountId: 'acc-cash',
        paymentMethod: 'Cash',
        payee: 'Lakshmi',
        description: 'Monthly maid salary',
        paymentStatus: 'paid',
        isRecurring: true,
        isFixed: true,
      },
      {
        id: 'exp-biz-nov',
        date: '2026-11-20',
        categoryId: 'cat-biz',
        categoryName: 'Business Vendor',
        amount: 2000,
        bankAccountId: 'acc-hdfc',
        paymentMethod: 'Bank Transfer',
        payee: 'Packaging Co',
        description: 'Vendor packaging supplies',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
      },
      {
        id: 'exp-other-nov',
        date: '2026-11-20',
        categoryId: 'cat-other',
        categoryName: 'Misc',
        amount: 1100,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'UPI',
        payee: 'Local Repair',
        description: 'Plumbing repair',
        paymentStatus: 'pending',
        dueDate: '2026-11-24',
        isRecurring: false,
        isFixed: false,
      },
      // Previous month (2026-10) expenses for % comparison
      {
        id: 'exp-rent-oct',
        date: '2026-10-03',
        categoryId: 'cat-rent',
        categoryName: 'House Rent',
        amount: 15000,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'Bank Transfer',
        payee: 'Landlord',
        description: 'October House Rent',
        paymentStatus: 'paid',
        isRecurring: true,
        isFixed: true,
      },
      {
        id: 'exp-bescom-oct',
        date: '2026-10-06',
        categoryId: 'cat-bescom',
        categoryName: 'Home BESCOM bill',
        amount: 2000,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'UPI',
        payee: 'BESCOM',
        description: 'October electricity',
        paymentStatus: 'paid',
        isRecurring: true,
        isFixed: true,
      },
      {
        id: 'exp-groceries-oct',
        date: '2026-10-12',
        categoryId: 'cat-groceries',
        categoryName: 'Groceries',
        amount: 5000,
        bankAccountId: 'acc-cash',
        paymentMethod: 'Cash',
        payee: 'Kirana Store',
        description: 'October groceries',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
      },
    ],
    businessRecords: [
      {
        id: 'biz-1',
        date: '2026-11-10',
        businessName: 'Sri Ganesh Kitchen',
        sourceName: 'Swiggy',
        entryType: 'income',
        grossSales: 50000,
        platformCommission: 5000,
        advertisingExpenses: 2000,
        groceryDeductions: 1000,
        otherExpenses: 500,
        netSettlement: 41500,
        actualBankReceived: 41500,
        pendingPayout: 0,
        settlementDate: '2026-11-10',
        bankAccountId: 'acc-hdfc',
      },
      {
        id: 'biz-2',
        date: '2026-11-16',
        businessName: 'Kutumba Retail',
        sourceName: 'Store Direct',
        entryType: 'income',
        grossSales: 30000,
        platformCommission: 0,
        otherExpenses: 4000,
        netSettlement: 26000,
        actualBankReceived: 26000,
        pendingPayout: 0,
        settlementDate: '2026-11-16',
        bankAccountId: 'acc-sbi',
      },
    ],
    savingsGoals: [
      {
        id: 'sav-1',
        name: 'Emergency Fund',
        targetAmount: 200000,
        currentAmount: 75000,
        startDate: '2026-01-01',
        targetDate: '2027-06-01',
        depositHistory: [],
      },
      {
        id: 'sav-2',
        name: 'Child Education',
        targetAmount: 100000,
        currentAmount: 25000,
        startDate: '2026-01-01',
        targetDate: '2028-01-01',
        depositHistory: [],
      },
    ],
    loans: [
      {
        id: 'loan-1',
        name: 'Home Loan',
        lender: 'SBI',
        originalAmount: 1000000,
        amountPaid: 550000,
        interestRate: 8.5,
        emiAmount: 18000,
        remainingBalance: 450000,
        paymentDueDate: 10,
        paymentHistory: [],
      },
    ],
    moneyGiven: [
      {
        id: 'mg-1',
        direction: 'given',
        personName: 'Ramesh',
        amountGiven: 20000,
        amountReturned: 5000,
        remainingAmount: 15000,
        dateGiven: '2026-10-10',
        expectedReturnDate: '2026-12-10',
        status: 'partial',
        returnHistory: [],
      },
      {
        id: 'mb-1',
        direction: 'borrowed',
        personName: 'Suresh',
        amountGiven: 10000,
        amountReturned: 2000,
        remainingAmount: 8000,
        dateGiven: '2026-11-01',
        expectedReturnDate: '2026-12-30',
        status: 'partial',
        returnHistory: [],
      },
    ],
    creditCards: [
      {
        id: 'cc-1',
        cardName: 'HDFC Millennia',
        issuerBank: 'HDFC',
        last4: '4421',
        creditLimit: 100000,
        currentOutstanding: 12000,
        billingCycleDay: 15,
        paymentDueDay: 5,
        status: 'active',
      },
    ],
    creditCardTransactions: [
      {
        id: 'cct-1',
        cardId: 'cc-1',
        date: '2026-11-18',
        merchant: 'Amazon',
        categoryName: 'Shopping',
        amount: 3200,
      },
    ],
    recurringReminders: [],
    categories: [
      {
        id: 'cat-rent',
        name: 'House Rent',
        color: '#2563EB',
        iconName: 'Home',
        isHouseholdExpense: true,
        isEnabled: true,
      },
      {
        id: 'cat-bescom',
        name: 'Home BESCOM bill',
        color: '#D97706',
        iconName: 'Zap',
        isHouseholdExpense: true,
        isEnabled: true,
      },
      {
        id: 'cat-groceries',
        name: 'Groceries',
        color: '#059669',
        iconName: 'ShoppingCart',
        isHouseholdExpense: true,
        isEnabled: true,
      },
    ],
    auditLogs: [],
  };
  return ensureDbMigrations(base);
}

test('Computes all 9 Dashboard KPI cards accurately excluding transfers, inactive accounts, and expected income', () => {
  const db = createDashboardUpgradeDb();
  const overview = summarizeDashboardFinancialOverview(db, '2026-11-01', '2026-11-30', '2026-11-20');

  // 1. Total Income = Salary (80,000) + Rental (20,000), excludes expected bonus (15,000) and bankTransfer (5,000)
  assert.equal(overview.totalIncome, 100000);
  assert.equal(overview.expectedIncome, 15000);
  assert.equal(overview.incomeCount, 2);

  // 2. Total Expenses = sum of November expenses (15000+2200+4500+1800+6000+1500+2400+3500+2000+1100 = 40,000)
  // Excludes bankTransfer (5,000) and creditCardTransactions (3,200)
  assert.equal(overview.totalExpenses, 40000);
  assert.equal(overview.expenseCount, 10);

  // 3, 4, 5. Bank Balance (60,000 + 40,000, excluding Inactive 99,999), Cash in Hand (12,000), Available Balance (112,000)
  assert.equal(overview.totalBankBalance, 100000);
  assert.equal(overview.cashInHand, 12000);
  assert.equal(overview.availableBalance, 112000);
  assert.equal(overview.activeBankCount, 2);
  assert.equal(overview.activeCashCount, 1);

  // 6. Total Savings = 75,000 + 25,000 = 100,000
  assert.equal(overview.totalSavings, 100000);

  // 7. Outstanding Loans = 450,000
  assert.equal(overview.outstandingLoans, 450000);

  // 8 & 9. Money Given to Others = 15,000, Money Borrowed = 8,000
  assert.equal(overview.moneyGivenToOthers, 15000);
  assert.equal(overview.moneyBorrowed, 8000);
});

test('Computes all 7 interactive circular donut charts accurately with zero double-counting and clean empty state', () => {
  const db = createDashboardUpgradeDb();
  const donuts = computeAllDashboardDonuts(db, '2026-11-01', '2026-11-30');

  // 1. Income Distribution (80% Salary, 20% Rental Income)
  assert.equal(donuts.incomeTotal, 100000);
  assert.equal(donuts.incomeDistribution.length, 2);
  assert.equal(donuts.incomeDistribution[0].label, 'Salary');
  assert.equal(donuts.incomeDistribution[0].percentage, 80);
  assert.equal(donuts.incomeDistribution[1].percentage, 20);

  // 2. Expense Distribution
  assert.equal(donuts.expenseTotal, 40000);
  assert.equal(donuts.expenseDistribution[0].label, 'House Rent');
  assert.equal(donuts.expenseDistribution[0].amount, 15000);
  assert.equal(donuts.expenseDistribution[0].percentage, 37.5);

  // 3. Bank Account Balances (excludes Inactive & Cash)
  assert.equal(donuts.bankBalancesTotal, 100000);
  assert.equal(donuts.bankBalances.length, 2);
  assert.equal(donuts.bankBalances[0].percentage, 60);
  assert.equal(donuts.bankBalances[1].percentage, 40);

  // 4. Cash vs Bank Balance (100,000 bank vs 12,000 cash = 112,000)
  assert.equal(donuts.cashVsBankTotal, 112000);
  assert.equal(donuts.cashVsBank.length, 2);
  assert.equal(donuts.cashVsBank[0].label, 'Bank Balance');
  assert.equal(donuts.cashVsBank[1].label, 'Cash in Hand');

  // 5. Savings Percentage (Income 100k - Expense 40k = Net Savings 60k -> 60%)
  assert.equal(donuts.savingsPercentage.mode, 'income_savings_rate');
  assert.equal(donuts.savingsPercentage.netSavingsAmount, 60000);
  assert.equal(donuts.savingsPercentage.savingsRatePercent, 60);

  // 6. Personal vs Business expenses (zero double-counting)
  // Household non-business = 40,000 - 2,000 = 38,000
  // Business = 2,000 (household business-tagged) + (5000+2000+1000+500 = 8,500) + 4,000 = 14,500
  assert.equal(donuts.personalVsBusiness.personalTotal, 38000);
  assert.equal(donuts.personalVsBusiness.businessTotal, 14500);
  assert.equal(donuts.personalVsBusiness.grandTotal, 52500);

  // 7. Business-wise income & expenditure
  assert.equal(donuts.businessWiseIncomeExpense.totalBusinessIncome, 80000); // 50,000 + 30,000
  assert.equal(donuts.businessWiseIncomeExpense.totalBusinessExpense, 12500); // 8,500 + 4,000
  assert.equal(donuts.businessWiseIncomeExpense.totalBusinessNet, 67500);
  assert.equal(donuts.businessWiseIncomeExpense.rows.length, 2);

  // Empty range produces clean ₹0 state with no NaN
  const emptyDonuts = computeAllDashboardDonuts(db, '2024-01-01', '2024-01-31');
  assert.equal(emptyDonuts.incomeTotal, 0);
  assert.equal(emptyDonuts.incomeDistribution.length, 0);
  assert.equal(emptyDonuts.expenseTotal, 0);
  assert.equal(emptyDonuts.expenseDistribution.length, 0);
  assert.equal(emptyDonuts.personalVsBusiness.grandTotal, 0);
  assert.equal(Number.isNaN(emptyDonuts.savingsPercentage.savingsRatePercent), false);
});

test('Computes 10-category Expense Analysis with exact shares and previous-month percentage comparison', () => {
  const db = createDashboardUpgradeDb();
  const prevRange = getPreviousComparisonRange('2026-11-01', '2026-11-30');
  assert.equal(prevRange.prevFromDate, '2026-10-01');
  assert.equal(prevRange.prevToDate, '2026-10-31');

  const analysis = computeTenCategoryExpenseAnalysis(db, '2026-11-01', '2026-11-30');
  assert.equal(analysis.categories.length, 10);

  // Total includes 40,000 household expenses + 12,500 business deductions from businessRecords = 52,500
  assert.equal(analysis.totalAmount, 52500);
  // Previous month (Oct): 15,000 Rent + 2,000 BESCOM + 5,000 Groceries = 22,000
  assert.equal(analysis.previousTotalAmount, 22000);

  const byId = new Map(analysis.categories.map((c) => [c.id, c]));

  // House Rent: 15,000 vs 15,000 -> flat 0%
  assert.equal(byId.get('house_rent')!.amount, 15000);
  assert.equal(byId.get('house_rent')!.previousAmount, 15000);
  assert.equal(byId.get('house_rent')!.comparisonDirection, 'flat');
  assert.equal(byId.get('house_rent')!.changePercent, 0);

  // BESCOM: 2,200 vs 2,000 -> up +10%
  assert.equal(byId.get('bescom')!.amount, 2200);
  assert.equal(byId.get('bescom')!.previousAmount, 2000);
  assert.equal(byId.get('bescom')!.comparisonDirection, 'up');
  assert.equal(byId.get('bescom')!.changePercent, 10);

  // Groceries: 4,500 vs 5,000 -> down -10%
  assert.equal(byId.get('groceries')!.amount, 4500);
  assert.equal(byId.get('groceries')!.previousAmount, 5000);
  assert.equal(byId.get('groceries')!.comparisonDirection, 'down');
  assert.equal(byId.get('groceries')!.changePercent, -10);

  // Food, Education, Medical, Transport, Salaries, Business (2,000 + 12,500 = 14,500), Other (1,100)
  assert.equal(byId.get('food')!.amount, 1800);
  assert.equal(byId.get('food')!.comparisonDirection, 'new');
  assert.equal(byId.get('education')!.amount, 6000);
  assert.equal(byId.get('medical')!.amount, 1500);
  assert.equal(byId.get('transport')!.amount, 2400);
  assert.equal(byId.get('salaries')!.amount, 3500);
  assert.equal(byId.get('business')!.amount, 14500);
  assert.equal(byId.get('other')!.amount, 1100);
});

test('Dashboard filter presets update KPIs, 7 donuts, and 10-category Expense Analysis cohesively', () => {
  const db = createDashboardUpgradeDb();
  const refToday = '2026-11-20';

  const todayRange = resolveDashboardDateRange('today', { referenceDateStr: refToday });
  const todayKpi = summarizeDashboardFinancialOverview(db, todayRange.fromDate, todayRange.toDate, refToday);
  const todayDonuts = computeAllDashboardDonuts(db, todayRange.fromDate, todayRange.toDate);
  const todayAnalysis = computeTenCategoryExpenseAnalysis(db, todayRange.fromDate, todayRange.toDate);

  // On 2026-11-20 only exp-biz-nov (2000) and exp-other-nov (1100) exist = 3,100
  assert.equal(todayKpi.totalExpenses, 3100);
  assert.equal(todayDonuts.expenseTotal, 3100);
  assert.equal(todayAnalysis.totalAmount, 3100);

  const prevMonthRange = resolveDashboardDateRange('previous_month', { referenceDateStr: refToday });
  const prevKpi = summarizeDashboardFinancialOverview(
    db,
    prevMonthRange.fromDate,
    prevMonthRange.toDate,
    refToday
  );
  const prevAnalysis = computeTenCategoryExpenseAnalysis(
    db,
    prevMonthRange.fromDate,
    prevMonthRange.toDate
  );
  assert.equal(prevKpi.totalExpenses, 22000);
  assert.equal(prevAnalysis.totalAmount, 22000);

  const yearRange = resolveDashboardDateRange('this_year', { referenceDateStr: refToday });
  assert.equal(yearRange.fromDate, '2026-01-01');
  assert.equal(yearRange.toDate, '2026-12-31');
  const yearKpi = summarizeDashboardFinancialOverview(db, yearRange.fromDate, yearRange.toDate, refToday);
  assert.equal(yearKpi.totalExpenses, 62000); // 40,000 Nov + 22,000 Oct
});

test('Admin category add/edit/enable-disable/delete and settings updates persist reliably', () => {
  let db = createDashboardUpgradeDb();

  // 1. Add new category
  const addCatRes = applyMutationToDb(db, {
    mutationId: 'm-add-cat',
    type: 'upsert_category',
    clientTimestamp: '2026-11-21T10:00:00+05:30',
    retryCount: 0,
    payload: {
      id: 'cat-festival',
      name: 'Festival',
      color: '#DB2777',
      iconName: 'Tag',
      isHouseholdExpense: true,
      isEnabled: true,
    },
  });
  assert.equal(addCatRes.applied, true);
  db = addCatRes.db;
  assert.ok(db.categories.some((c) => c.id === 'cat-festival' && c.name === 'Festival' && c.isEnabled));

  // 2. Rename, change color, and disable category
  const editCatRes = applyMutationToDb(db, {
    mutationId: 'm-edit-cat',
    type: 'upsert_category',
    clientTimestamp: '2026-11-21T10:05:00+05:30',
    retryCount: 0,
    payload: {
      id: 'cat-festival',
      name: 'Festivals & Puja',
      color: '#7C3AED',
      isEnabled: false,
    },
  });
  assert.equal(editCatRes.applied, true);
  db = editCatRes.db;
  const edited = db.categories.find((c) => c.id === 'cat-festival');
  assert.ok(edited);
  assert.equal(edited.name, 'Festivals & Puja');
  assert.equal(edited.color, '#7C3AED');
  assert.equal(edited.isEnabled, false);

  // 3. Safely deleting a category used in expenses removes it from active list while preserving historical records
  const delUsed = applyMutationToDb(db, {
    mutationId: 'm-del-used',
    type: 'delete_category',
    clientTimestamp: '2026-11-21T10:06:00+05:30',
    retryCount: 0,
    payload: { id: 'cat-rent' },
  });
  assert.equal(delUsed.applied, true);
  assert.equal(delUsed.db.categories.some((c) => c.id === 'cat-rent'), false);
  assert.ok((delUsed.db.settings.deletedCategoryIds || []).includes('cat-rent'));
  assert.equal(delUsed.db.expenses.some((e) => e.categoryName === 'House Rent'), true);

  const delUnused = applyMutationToDb(db, {
    mutationId: 'm-del-unused',
    type: 'delete_category',
    clientTimestamp: '2026-11-21T10:07:00+05:30',
    retryCount: 0,
    payload: { id: 'cat-festival' },
  });
  assert.equal(delUnused.applied, true);
  db = delUnused.db;
  assert.equal(db.categories.some((c) => c.id === 'cat-festival'), false);

  // 4. Update Admin settings (language, modules, autoLockMinutes)
  const settingsRes = applyMutationToDb(db, {
    mutationId: 'm-upd-settings',
    type: 'update_settings',
    clientTimestamp: '2026-11-21T10:10:00+05:30',
    retryCount: 0,
    payload: {
      language: 'kn',
      autoLockMinutes: 30,
      modules: {
        ...db.settings.modules,
        credits: false,
      },
    },
  });
  assert.equal(settingsRes.applied, true);
  assert.equal(settingsRes.db.settings.language, 'kn');
  assert.equal(settingsRes.db.settings.autoLockMinutes, 30);
  assert.equal(settingsRes.db.settings.modules.credits, false);
});

test('UI components, server settings endpoint, and SMS removal contracts hold across the codebase', () => {
  const rootDir = path.resolve(import.meta.dirname, '..');

  const adminView = fs.readFileSync(path.join(rootDir, 'src', 'views', 'AdminSettingsView.tsx'), 'utf8');
  assert.ok(adminView.includes('admin-save-status-banner'));
  assert.ok(adminView.includes('runAdminSave'));
  assert.ok(adminView.includes('handleSaveEditedCategory'));

  const dashboardView = fs.readFileSync(path.join(rootDir, 'src', 'views', 'DashboardView.tsx'), 'utf8');
  assert.ok(dashboardView.includes('primary-balance-cards'));
  assert.ok(dashboardView.includes('summary-banking-grid'));
  assert.ok(dashboardView.includes('DashboardChartsPanel'));

  const chartsPanel = fs.readFileSync(path.join(rootDir, 'src', 'components', 'DashboardChartsPanel.tsx'), 'utf8');
  assert.ok(chartsPanel.includes('computeAllDashboardDonuts'));
  assert.ok(chartsPanel.includes('InteractiveDonutChart'));

  const serverTs = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
  assert.ok(serverTs.includes("app.post('/api/finance/settings'"));
  assert.ok(serverTs.includes('updatedAt: nowIST'));
  assert.ok(serverTs.includes('db: getSafeDbSnapshot()'));

  // Confirm zero SMS integration files/endpoints exist
  assert.equal(/\/api\/sms|SmsReader|smsImport/i.test(serverTs), false);
});
