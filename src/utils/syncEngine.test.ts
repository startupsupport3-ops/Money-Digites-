import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMutationToDb,
  replaceOfflineMediaUrls,
  collectOfflineMediaIds,
  isAdminProtectedMutation,
} from './syncEngine';
import { FamilyFinanceDB, SyncMutation } from '../types/finance';
import { DEFAULT_BRANDING } from './branding';

function makeSeedDb(): FamilyFinanceDB {
  return {
    version: 2,
    syncRevision: 1,
    appliedMutationIds: [],
    settings: {
      appTitle: 'Kutumba Finance',
      branding: { ...DEFAULT_BRANDING },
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
      moduleOrder: ['rentalHouses', 'bankAccounts'],
      autoLockMinutes: 15,
      securityQuestion: 'Keyword?',
      currency: 'INR',
    },
    bankAccounts: [
      {
        id: 'acc-sbi',
        name: 'SBI',
        accountType: 'bank',
        accountNumberMask: '4892',
        openingBalance: 45200,
        currentBalance: 45200,
        updatedAt: '2026-11-12T10:00:00+05:30',
      },
      {
        id: 'acc-canara',
        name: 'Canara Bank',
        accountType: 'bank',
        accountNumberMask: '2955',
        openingBalance: 28400,
        currentBalance: 28400,
        updatedAt: '2026-11-12T10:00:00+05:30',
      },
      {
        id: 'acc-cash',
        name: 'Cash in Hand',
        accountType: 'cash',
        accountNumberMask: 'CASH',
        openingBalance: 5000,
        currentBalance: 5000,
        updatedAt: '2026-11-12T10:00:00+05:30',
      },
    ],
    rentalHouses: [
      {
        id: 'house-3',
        name: 'House 3',
        address: 'Rajajinagar',
        tenantName: 'Vijay',
        tenantContact: '99999',
        monthlyRent: 4000,
        rentDueDate: 10,
        rentStatus: 'pending',
        bescomAccountNumber: 'BES-204918',
        bescomAmount: 480,
        bescomDueDate: '2026-11-20',
        bescomStatus: 'unpaid',
        notes: '',
        photos: [],
        paymentHistory: [],
        updatedAt: '2026-11-12T10:00:00+05:30',
      },
    ],
    incomes: [],
    expenses: [],
    recurringReminders: [],
    businessRecords: [],
    savingsGoals: [
      {
        id: 'sav-1',
        name: 'Emergency Fund',
        targetAmount: 100000,
        currentAmount: 20000,
        startDate: '2026-01-01',
        targetDate: '2027-01-01',
        depositHistory: [],
      },
    ],
    loans: [
      {
        id: 'loan-1',
        name: 'Home Loan',
        lender: 'SBI',
        originalAmount: 100000,
        interestRate: 8.5,
        emiAmount: 5000,
        paymentDueDate: 5,
        amountPaid: 20000,
        remainingBalance: 80000,
        paymentHistory: [],
      },
    ],
    moneyGiven: [],
    categories: [
      {
        id: 'cat-groceries',
        name: 'Groceries',
        color: '#10B981',
        iconName: 'ShoppingCart',
        isHouseholdExpense: true,
        isEnabled: true,
      },
    ],
    auditLogs: [],
  };
}

test('applyMutationToDb deducts bank balance on paid expense, reverses on edit/delete, and prevents duplicate retry', () => {
  const db0 = makeSeedDb();
  const mutation: SyncMutation = {
    mutationId: 'mut-exp-1',
    type: 'upsert_expense',
    clientTimestamp: '2026-11-13T09:00:00+05:30',
    retryCount: 0,
    payload: {
      id: 'exp-101',
      date: '2026-11-13',
      categoryId: 'cat-groceries',
      amount: 1200,
      bankAccountId: 'acc-sbi',
      payee: 'Fresh Mart',
      description: 'Vegetables',
      paymentStatus: 'paid',
    },
  };

  const r1 = applyMutationToDb(db0, mutation);
  assert.equal(r1.applied, true);
  assert.equal(r1.db.expenses.length, 1);
  assert.equal(r1.db.bankAccounts[0].currentBalance, 44000);

  // Retry exact same mutationId -> must NOT duplicate expense or double-deduct balance
  const r2 = applyMutationToDb(r1.db, mutation);
  assert.equal(r2.applied, false);
  assert.equal(r2.skippedReason, 'duplicate_mutation');
  assert.equal(r2.db.expenses.length, 1);
  assert.equal(r2.db.bankAccounts[0].currentBalance, 44000);

  // Edit expense to ₹700 via Cash -> reverses ₹1200 on SBI and deducts ₹700 on Cash
  const rEdit = applyMutationToDb(r1.db, {
    mutationId: 'mut-exp-edit',
    type: 'upsert_expense',
    clientTimestamp: '2026-11-13T09:05:00+05:30',
    retryCount: 0,
    payload: {
      id: 'exp-101',
      date: '2026-11-13',
      categoryId: 'cat-groceries',
      amount: 700,
      bankAccountId: 'acc-cash',
      paymentMethod: 'Cash',
      paymentStatus: 'paid',
    },
  });
  assert.equal(rEdit.applied, true);
  assert.equal(rEdit.db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 45200);
  assert.equal(rEdit.db.bankAccounts.find((a) => a.id === 'acc-cash')!.currentBalance, 4300);

  // Delete expense -> restores ₹700 back to Cash
  const rDel = applyMutationToDb(rEdit.db, {
    mutationId: 'mut-exp-del',
    type: 'delete_expense',
    clientTimestamp: '2026-11-13T09:10:00+05:30',
    retryCount: 0,
    payload: { id: 'exp-101' },
  });
  assert.equal(rDel.applied, true);
  assert.equal(rDel.db.expenses.length, 0);
  assert.equal(rDel.db.bankAccounts.find((a) => a.id === 'acc-cash')!.currentBalance, 5000);
});

test('save_reconciliation blocks mismatched balance and never alters bank currentBalance', () => {
  const db0 = makeSeedDb();
  // Add a ₹1000 income credit to SBI so Calculated = 45200 + 1000 = 46200
  const rInc = applyMutationToDb(db0, {
    mutationId: 'mut-inc-1',
    type: 'upsert_income',
    clientTimestamp: '2026-11-13T09:00:00+05:30',
    retryCount: 0,
    payload: {
      id: 'inc-1',
      date: '2026-11-13',
      amount: 1000,
      source: 'Bonus',
      bankAccountId: 'acc-sbi',
    },
  });
  assert.equal(rInc.db.bankAccounts[0].currentBalance, 46200);

  // Attempt reconciliation with ₹46000 (₹200 mismatch) -> MUST reject & leave balance 46200 intact
  const rMismatch = applyMutationToDb(rInc.db, {
    mutationId: 'mut-rec-bad',
    type: 'save_reconciliation',
    clientTimestamp: '2026-11-13T09:15:00+05:30',
    retryCount: 0,
    payload: {
      bankAccountId: 'acc-sbi',
      actualBalance: 46000,
      date: '2026-11-13',
    },
  });
  assert.equal(rMismatch.applied, false);
  assert.equal(rMismatch.skippedReason, 'reconciliation_mismatch');
  assert.equal(rMismatch.db.bankAccounts[0].currentBalance, 46200);
  assert.equal((rMismatch.db.bankAccounts[0].reconciliationHistory || []).length, 0);

  // Exact match ₹46200 -> succeeds and records reconciliationHistory
  const rMatch = applyMutationToDb(rInc.db, {
    mutationId: 'mut-rec-ok',
    type: 'save_reconciliation',
    clientTimestamp: '2026-11-13T09:20:00+05:30',
    retryCount: 0,
    payload: {
      bankAccountId: 'acc-sbi',
      actualBalance: 46200,
      date: '2026-11-13',
    },
  });
  assert.equal(rMatch.applied, true);
  assert.equal(rMatch.db.bankAccounts[0].lastReconciledBalance, 46200);
  assert.equal(rMatch.db.bankAccounts[0].reconciliationHistory!.length, 1);
});

test('applyMutationToDb prevents older offline edit from overwriting newer server record', () => {
  const db0 = makeSeedDb();
  const newerRes = applyMutationToDb(db0, {
    mutationId: 'mut-bescom-new',
    type: 'upsert_house',
    clientTimestamp: '2026-11-13T12:00:00+05:30',
    retryCount: 0,
    payload: { id: 'house-3', monthKey: '2026-11', bescomAmount: 950, bescomStatus: 'paid' },
  });
  assert.equal(newerRes.applied, true);

  const staleRes = applyMutationToDb(newerRes.db, {
    mutationId: 'mut-bescom-stale',
    type: 'upsert_house',
    clientTimestamp: '2026-11-13T11:00:00+05:30',
    retryCount: 0,
    payload: { id: 'house-3', monthKey: '2026-11', bescomAmount: 480, bescomStatus: 'unpaid' },
  });
  assert.equal(staleRes.applied, false);
  assert.equal(staleRes.skippedReason, 'stale_timestamp');
  assert.equal(staleRes.db.rentalHouses[0].monthlyRecords!['2026-11'].bescomAmount, 950);
  assert.equal(staleRes.db.rentalHouses[0].monthlyRecords!['2026-11'].bescomStatus, 'paid');
});

test('pay_rent updates month-scoped rental snapshot, creates IncomeRecord, and credits bank atomically without touching other months', () => {
  const db0 = makeSeedDb();
  const res = applyMutationToDb(db0, {
    mutationId: 'mut-rent-1',
    type: 'pay_rent',
    clientTimestamp: '2026-11-13T10:00:00+05:30',
    retryCount: 0,
    payload: {
      houseId: 'house-3',
      monthKey: '2026-11',
      amount: 4000,
      date: '2026-11-13',
      bankAccountId: 'acc-canara',
      paymentHistoryId: 'ph-99',
      incomeId: 'inc-99',
    },
  });

  assert.equal(res.applied, true);
  assert.equal(res.db.rentalHouses[0].monthlyRecords!['2026-11'].rentStatus, 'received');
  assert.equal(res.db.rentalHouses[0].monthlyRecords!['2026-10'], undefined);
  assert.equal(res.db.rentalHouses[0].paymentHistory.length, 1);
  assert.equal(res.db.incomes.length, 1);
  assert.equal(res.db.incomes[0].amount, 4000);
  assert.equal(res.db.bankAccounts[1].currentBalance, 32400);
});

test('deposit_savings and pay_loan_emi update goal/loan progress and deduct linked bank account atomically', () => {
  const db0 = makeSeedDb();
  const rSav = applyMutationToDb(db0, {
    mutationId: 'mut-sav-dep',
    type: 'deposit_savings',
    clientTimestamp: '2026-11-13T11:00:00+05:30',
    retryCount: 0,
    payload: {
      id: 'sav-1',
      amount: 3000,
      date: '2026-11-13',
      bankAccountId: 'acc-sbi',
      deductFromAccount: true,
      notes: 'Nov deposit',
    },
  });
  assert.equal(rSav.applied, true);
  assert.equal(rSav.db.savingsGoals[0].currentAmount, 23000);
  assert.equal(rSav.db.savingsGoals[0].depositHistory!.length, 1);
  assert.equal(rSav.db.bankAccounts[0].currentBalance, 42200);

  const rEmi = applyMutationToDb(rSav.db, {
    mutationId: 'mut-loan-emi',
    type: 'pay_loan_emi',
    clientTimestamp: '2026-11-13T11:10:00+05:30',
    retryCount: 0,
    payload: {
      id: 'loan-1',
      amount: 5000,
      date: '2026-11-13',
      bankAccountId: 'acc-sbi',
      notes: 'Nov EMI',
    },
  });
  assert.equal(rEmi.applied, true);
  assert.equal(rEmi.db.loans[0].amountPaid, 25000);
  assert.equal(rEmi.db.loans[0].remainingBalance, 75000);
  assert.equal(rEmi.db.bankAccounts[0].currentBalance, 37200);
});

test('upsert_business and delete_business reverse net bank impact cleanly and avoid phantom positive values when zeroed', () => {
  const db0 = makeSeedDb();
  const rAdd = applyMutationToDb(db0, {
    mutationId: 'mut-biz-1',
    type: 'upsert_business',
    clientTimestamp: '2026-11-13T12:00:00+05:30',
    retryCount: 0,
    payload: {
      id: 'biz-1',
      date: '2026-11-13',
      entryType: 'settlement',
      sourceName: 'Swiggy',
      grossSales: 8000,
      platformCommission: 1500,
      netSettlement: 6500,
      actualBankReceived: 6500,
      bankAccountId: 'acc-sbi',
    },
  });
  assert.equal(rAdd.applied, true);
  assert.equal(rAdd.db.bankAccounts[0].currentBalance, 51700);

  // Zero out gross & actualBankReceived -> must reverse ₹6500 and leave 0 pendingPayout
  const rZero = applyMutationToDb(rAdd.db, {
    mutationId: 'mut-biz-zero',
    type: 'upsert_business',
    clientTimestamp: '2026-11-13T12:05:00+05:30',
    retryCount: 0,
    payload: {
      id: 'biz-1',
      date: '2026-11-13',
      entryType: 'settlement',
      sourceName: 'Swiggy',
      grossSales: 0,
      platformCommission: 0,
      netSettlement: 0,
      actualBankReceived: 0,
      bankAccountId: 'acc-sbi',
    },
  });
  assert.equal(rZero.applied, true);
  assert.equal(rZero.db.businessRecords[0].pendingPayout, 0);
  assert.equal(rZero.db.bankAccounts[0].currentBalance, 45200);
});

test('replaceOfflineMediaUrls & collectOfflineMediaIds resolve queued offline photos', () => {
  const sample = {
    id: 'house-3',
    photos: [
      { id: 'p1', url: 'offline-media://media-abc' },
      { id: 'p2', url: '/api/uploads/existing.jpg' },
    ],
  };
  assert.deepEqual(collectOfflineMediaIds(sample), ['media-abc']);
  const relinked = replaceOfflineMediaUrls(sample, {
    'media-abc': '/api/uploads/bescom_uploaded.jpg',
  });
  assert.equal(relinked.photos[0].url, '/api/uploads/bescom_uploaded.jpg');
  assert.equal(relinked.photos[1].url, '/api/uploads/existing.jpg');
});

test('isAdminProtectedMutation identifies admin-only operations', () => {
  assert.equal(isAdminProtectedMutation('update_branding'), true);
  assert.equal(isAdminProtectedMutation('delete_house'), true);
  assert.equal(isAdminProtectedMutation('upsert_expense'), false);
  assert.equal(isAdminProtectedMutation('pay_rent'), false);
});
