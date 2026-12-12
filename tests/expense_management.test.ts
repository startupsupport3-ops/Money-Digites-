import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMutationToDb } from '../src/utils/syncEngine';
import {
  getCashAccount,
  getEnabledCategories,
  getRegisteredBankAccounts,
  isCashPaymentMethod,
  resolveAccountForExpense,
  resolveAccountIdForExpense,
} from '../src/utils/expenseHelpers';
import { ensureDbMigrations } from '../src/utils/migrations';
import { FamilyFinanceDB } from '../src/types/finance';

function createFixtureDb(): FamilyFinanceDB {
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
        name: 'SBI (State Bank of India)',
        accountType: 'bank',
        accountNumberMask: '•••• 4892',
        openingBalance: 50000,
        currentBalance: 45000,
        updatedAt: '2026-11-20T09:00:00+05:30',
      },
      {
        id: 'acc-hdfc',
        name: 'HDFC Bank',
        accountType: 'bank',
        accountNumberMask: '•••• 7130',
        openingBalance: 80000,
        currentBalance: 80000,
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
    rentalHouses: [
      {
        id: 'house-1',
        name: 'House 1',
        address: 'Malleshwaram',
        tenantName: 'Ramesh',
        tenantContact: '+91 98450 12345',
        monthlyRent: 4500,
        rentDueDate: 5,
        rentStatus: 'received',
        bescomAccountNumber: 'BES-1',
        bescomAmount: 600,
        bescomDueDate: '2026-11-16',
        bescomStatus: 'paid',
        notes: 'Ground floor',
        photos: [],
        paymentHistory: [],
      },
    ],
    incomes: [
      {
        id: 'inc-existing',
        date: '2026-11-01',
        amount: 50000,
        source: 'My salary',
        category: 'Salary',
        bankAccountId: 'acc-sbi',
        description: 'Existing salary',
      },
    ],
    expenses: [
      {
        id: 'exp-existing',
        date: '2026-11-02',
        categoryId: 'cat-milk',
        categoryName: 'Milk',
        amount: 5000,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'UPI',
        payee: 'Nandini Milk',
        description: 'Existing monthly milk record',
        paymentStatus: 'paid',
        isRecurring: true,
        isFixed: true,
      },
    ],
    recurringReminders: [],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    categories: [
      {
        id: 'cat-milk',
        name: 'Milk',
        color: '#3B82F6',
        iconName: 'Milk',
        isHouseholdExpense: true,
        isEnabled: true,
      },
      {
        id: 'cat-groceries',
        name: 'Groceries',
        color: '#10B981',
        iconName: 'ShoppingBag',
        isHouseholdExpense: true,
        isEnabled: true,
      },
    ],
    auditLogs: [],
  };

  return ensureDbMigrations(base);
}

test('expenseHelpers strictly separate Cash account vs registered Bank accounts', () => {
  const db = createFixtureDb();

  const cashAcc = getCashAccount(db.bankAccounts);
  assert.equal(cashAcc?.id, 'acc-cash');

  const registeredBanks = getRegisteredBankAccounts(db.bankAccounts);
  assert.equal(registeredBanks.length, 2);
  assert.equal(
    registeredBanks.some((b) => b.id === 'acc-cash'),
    false
  );

  // Cash method never resolves to a bank account even if a bank ID was passed
  assert.equal(isCashPaymentMethod('Cash'), true);
  assert.equal(
    resolveAccountIdForExpense(db.bankAccounts, 'Cash', 'acc-hdfc'),
    'acc-cash'
  );

  // Bank Account & UPI methods never resolve to acc-cash
  assert.equal(
    resolveAccountForExpense(db.bankAccounts, 'Bank Account', 'acc-cash')?.id,
    'acc-sbi'
  );
  assert.equal(
    resolveAccountForExpense(db.bankAccounts, 'UPI', 'acc-hdfc')?.id,
    'acc-hdfc'
  );
});

test('Cash expense deducts strictly from Cash in Hand and leaves all bank balances untouched', () => {
  const db = createFixtureDb();

  const res = applyMutationToDb(db, {
    mutationId: 'mut-cash-1',
    type: 'upsert_expense',
    payload: {
      id: 'exp-cash-1',
      date: '2026-11-20',
      categoryId: 'cat-groceries',
      categoryName: 'Groceries',
      amount: 650,
      paymentMethod: 'Cash',
      // Intentionally pass wrong bank account id to ensure Cash rule overrides safely
      bankAccountId: 'acc-sbi',
      payee: 'Local Vegetable Cart',
      description: 'Fresh vegetables and greens',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-20T10:00:00+05:30',
    retryCount: 0,
  });

  assert.equal(res.applied, true);
  const cashAfter = res.db.bankAccounts.find((b) => b.id === 'acc-cash')?.currentBalance;
  const sbiAfter = res.db.bankAccounts.find((b) => b.id === 'acc-sbi')?.currentBalance;
  const hdfcAfter = res.db.bankAccounts.find((b) => b.id === 'acc-hdfc')?.currentBalance;

  assert.equal(cashAfter, 4350); // 5000 - 650
  assert.equal(sbiAfter, 45000); // Untouched
  assert.equal(hdfcAfter, 80000); // Untouched

  const savedExp = res.db.expenses.find((e) => e.id === 'exp-cash-1');
  assert.equal(savedExp?.bankAccountId, 'acc-cash');
  assert.equal(savedExp?.paymentMethod, 'Cash');
  assert.equal(savedExp?.payee, 'Local Vegetable Cart');
  assert.equal(savedExp?.description, 'Fresh vegetables and greens');
});

test('UPI and Bank Account expenses deduct strictly from the selected registered bank account', () => {
  const db = createFixtureDb();

  const upiRes = applyMutationToDb(db, {
    mutationId: 'mut-upi-1',
    type: 'upsert_expense',
    payload: {
      id: 'exp-upi-1',
      date: '2026-11-20',
      categoryId: 'cat-groceries',
      amount: 1200,
      paymentMethod: 'UPI',
      bankAccountId: 'acc-hdfc',
      payee: 'More Supermarket',
      description: 'Rice & cooking oil via UPI',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-20T10:05:00+05:30',
    retryCount: 0,
  });

  assert.equal(upiRes.applied, true);
  assert.equal(upiRes.db.bankAccounts.find((b) => b.id === 'acc-hdfc')?.currentBalance, 78800);
  assert.equal(upiRes.db.bankAccounts.find((b) => b.id === 'acc-sbi')?.currentBalance, 45000);
  assert.equal(upiRes.db.bankAccounts.find((b) => b.id === 'acc-cash')?.currentBalance, 5000);

  const bankRes = applyMutationToDb(upiRes.db, {
    mutationId: 'mut-bank-1',
    type: 'upsert_expense',
    payload: {
      id: 'exp-bank-1',
      date: '2026-11-20',
      categoryId: 'cat-milk',
      amount: 2500,
      paymentMethod: 'Bank Account',
      bankAccountId: 'acc-sbi',
      payee: 'School Bus Transport',
      description: 'Direct bank transfer',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-20T10:10:00+05:30',
    retryCount: 0,
  });

  assert.equal(bankRes.applied, true);
  assert.equal(bankRes.db.bankAccounts.find((b) => b.id === 'acc-sbi')?.currentBalance, 42500);
  assert.equal(bankRes.db.bankAccounts.find((b) => b.id === 'acc-hdfc')?.currentBalance, 78800);
  assert.equal(bankRes.db.bankAccounts.find((b) => b.id === 'acc-cash')?.currentBalance, 5000);
});

test('Duplicate mutationId prevention stops duplicate balance deductions and rejects invalid amounts', () => {
  const db = createFixtureDb();

  const first = applyMutationToDb(db, {
    mutationId: 'mut-dup-guard',
    type: 'upsert_expense',
    payload: {
      id: 'exp-dup-1',
      date: '2026-11-20',
      categoryId: 'cat-groceries',
      amount: 500,
      paymentMethod: 'Cash',
      payee: 'Corner Bakery',
      description: 'Bread & snacks',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-20T11:00:00+05:30',
    retryCount: 0,
  });

  assert.equal(first.applied, true);
  assert.equal(first.db.bankAccounts.find((b) => b.id === 'acc-cash')?.currentBalance, 4500);

  // Re-send exact same mutationId -> must be ignored cleanly
  const duplicate = applyMutationToDb(first.db, {
    mutationId: 'mut-dup-guard',
    type: 'upsert_expense',
    payload: {
      id: 'exp-dup-1',
      date: '2026-11-20',
      categoryId: 'cat-groceries',
      amount: 500,
      paymentMethod: 'Cash',
      payee: 'Corner Bakery',
      description: 'Bread & snacks',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-20T11:00:00+05:30',
    retryCount: 1,
  });

  assert.equal(duplicate.applied, false);
  assert.equal(duplicate.skippedReason, 'duplicate_mutation');
  assert.equal(duplicate.db.bankAccounts.find((b) => b.id === 'acc-cash')?.currentBalance, 4500);
  assert.equal(duplicate.db.expenses.filter((e) => e.id === 'exp-dup-1').length, 1);

  // Zero or negative amounts must fail safely
  const invalidZero = applyMutationToDb(first.db, {
    mutationId: 'mut-invalid-0',
    type: 'upsert_expense',
    payload: {
      categoryId: 'cat-groceries',
      amount: 0,
      paymentMethod: 'Cash',
      payee: 'Invalid Shop',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-20T11:05:00+05:30',
    retryCount: 0,
  });
  assert.equal(invalidZero.applied, false);
  assert.equal(invalidZero.skippedReason, 'invalid_payload');
});

test('Editing and deleting expenses accurately reverse previous deductions and recalculate balances while preserving existing records', () => {
  const db = createFixtureDb();

  // Edit existing SBI ₹5,000 paid expense -> change to HDFC ₹3,200 via Bank Account
  const editRes = applyMutationToDb(db, {
    mutationId: 'mut-edit-1',
    type: 'upsert_expense',
    payload: {
      id: 'exp-existing',
      date: '2026-11-02',
      categoryId: 'cat-milk',
      amount: 3200,
      paymentMethod: 'Bank Account',
      bankAccountId: 'acc-hdfc',
      payee: 'Nandini Milk',
      description: 'Updated monthly milk bill',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-20T12:00:00+05:30',
    retryCount: 0,
  });

  assert.equal(editRes.applied, true);
  // SBI restored +5000 (45000 -> 50000); HDFC deducted -3200 (80000 -> 76800)
  assert.equal(editRes.db.bankAccounts.find((b) => b.id === 'acc-sbi')?.currentBalance, 50000);
  assert.equal(editRes.db.bankAccounts.find((b) => b.id === 'acc-hdfc')?.currentBalance, 76800);

  // Delete that edited expense -> HDFC restored +3200 (76800 -> 80000)
  const delRes = applyMutationToDb(editRes.db, {
    mutationId: 'mut-del-1',
    type: 'delete_expense',
    payload: { id: 'exp-existing' },
    clientTimestamp: '2026-11-20T12:05:00+05:30',
    retryCount: 0,
  });

  assert.equal(delRes.applied, true);
  assert.equal(delRes.db.bankAccounts.find((b) => b.id === 'acc-hdfc')?.currentBalance, 80000);
  assert.equal(delRes.db.bankAccounts.find((b) => b.id === 'acc-sbi')?.currentBalance, 50000);
  assert.equal(delRes.db.expenses.length, 0);

  // Unrelated existing records remain completely intact
  assert.equal(delRes.db.incomes.length, 1);
  assert.equal(delRes.db.incomes[0].id, 'inc-existing');
  assert.equal(delRes.db.rentalHouses.length, 1);
});

test('Expense categories support create, edit, delete permanently and reject blank names', () => {
  const db = createFixtureDb();

  // Reject blank category
  const badCat = applyMutationToDb(db, {
    mutationId: 'mut-cat-bad',
    type: 'upsert_category',
    payload: { name: '   ' },
    clientTimestamp: '2026-11-20T13:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(badCat.applied, false);
  assert.equal(badCat.skippedReason, 'invalid_payload');

  // Create new category
  const addCat = applyMutationToDb(db, {
    mutationId: 'mut-cat-add',
    type: 'upsert_category',
    payload: {
      id: 'cat-medicine',
      name: 'Medicine',
      color: '#EF4444',
      iconName: 'Tag',
      isHouseholdExpense: true,
      isEnabled: true,
    },
    clientTimestamp: '2026-11-20T13:01:00+05:30',
    retryCount: 0,
  });
  assert.equal(addCat.applied, true);
  assert.equal(addCat.db.categories.some((c) => c.id === 'cat-medicine' && c.name === 'Medicine'), true);

  // Edit category name & color
  const editCat = applyMutationToDb(addCat.db, {
    mutationId: 'mut-cat-edit',
    type: 'upsert_category',
    payload: {
      id: 'cat-medicine',
      name: 'Medical & Pharmacy',
      color: '#8B5CF6',
    },
    clientTimestamp: '2026-11-20T13:02:00+05:30',
    retryCount: 0,
  });
  assert.equal(editCat.applied, true);
  const updatedCat = editCat.db.categories.find((c) => c.id === 'cat-medicine');
  assert.equal(updatedCat?.name, 'Medical & Pharmacy');
  assert.equal(updatedCat?.color, '#8B5CF6');

  // Safely deleting a category used by an existing expense removes it from active categories
  // while preserving historical expenses, categoryName labels, and deletedCategoryIds
  const usedCatDel = applyMutationToDb(editCat.db, {
    mutationId: 'mut-cat-del-used',
    type: 'delete_category',
    payload: { id: 'cat-milk' },
    clientTimestamp: '2026-11-20T13:02:30+05:30',
    retryCount: 0,
  });
  assert.equal(usedCatDel.applied, true);
  assert.equal(usedCatDel.db.categories.some((c) => c.id === 'cat-milk'), false);
  assert.ok((usedCatDel.db.settings.deletedCategoryIds || []).includes('cat-milk'));
  assert.equal(usedCatDel.db.expenses[0].categoryName, 'Milk');
  assert.equal(usedCatDel.db.bankAccounts.find((b) => b.id === 'acc-sbi')?.currentBalance, 45000);

  // Delete unused category removes it from active list while preserving historical expenses
  const delCat = applyMutationToDb(editCat.db, {
    mutationId: 'mut-cat-del',
    type: 'delete_category',
    payload: { id: 'cat-medicine' },
    clientTimestamp: '2026-11-20T13:03:00+05:30',
    retryCount: 0,
  });
  assert.equal(delCat.applied, true);
  assert.equal(delCat.db.categories.some((c) => c.id === 'cat-medicine'), false);
  assert.equal(getEnabledCategories(delCat.db.categories).some((c) => c.id === 'cat-milk'), true);
  assert.equal(delCat.db.expenses.length, 1);

  // Optional notes persist across expense add & edit
  const withNotes = applyMutationToDb(delCat.db, {
    mutationId: 'mut-notes-save',
    type: 'upsert_expense',
    payload: {
      id: 'exp-existing',
      notes: 'Invoice #INV-402 paid online',
    },
    clientTimestamp: '2026-11-20T13:04:00+05:30',
    retryCount: 0,
  });
  assert.equal(withNotes.applied, true);
  assert.equal(withNotes.db.expenses[0].notes, 'Invoice #INV-402 paid online');
});
