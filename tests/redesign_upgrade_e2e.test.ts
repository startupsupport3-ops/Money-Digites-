import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { applyMutationToDb, createMutationId } from '../src/utils/syncEngine';
import { ensureDbMigrations } from '../src/utils/migrations';
import { computeAvailableBalanceBreakdown, computeCashWalletSummary } from '../src/utils/finance';
import { resolveDashboardDateRange } from '../src/utils/dashboardFilters';
import { serializeRentLeaseEntry } from '../src/services/firestoreSerializers';
import { createFreshZeroDatabase } from '../src/services/userFirestoreDb';
import { getISTTimestamp } from '../src/utils/dateIST';

const rootDir = path.resolve(import.meta.dirname, '..');

test('4-direction Rent & Lease Ledger updates Bank & Cash balances accurately, reverses on delete, and serializes safely', () => {
  let db = createFreshZeroDatabase();
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_bank_account',
    payload: {
      id: 'acc-sbi',
      name: 'SBI Bank',
      accountType: 'bank',
      openingBalance: 100000,
      currentBalance: 100000,
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  // Seed Cash in Hand with ₹20,000
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_bank_account',
    payload: {
      id: 'acc-cash',
      name: 'Cash in Hand',
      accountType: 'cash',
      openingBalance: 20000,
      currentBalance: 20000,
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;

  // 1. Rent Paid (-₹15,000 from SBI)
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_rent_lease_entry',
    payload: {
      id: 'rl-rent-paid',
      entryType: 'rent_paid',
      propertyName: 'Flat 2B, Indiranagar',
      partyName: 'Srinivas',
      amount: 15000,
      date: '2026-11-05',
      bankAccountId: 'acc-sbi',
      paymentMethod: 'Bank Transfer',
      status: 'paid',
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  assert.equal(db.bankAccounts.find((b) => b.id === 'acc-sbi')?.currentBalance, 85000);

  // 2. Rent Received (+₹8,000 into Cash)
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_rent_lease_entry',
    payload: {
      id: 'rl-rent-recv',
      entryType: 'rent_received',
      propertyName: 'Shop No. 4',
      partyName: 'Ramesh',
      amount: 8000,
      date: '2026-11-06',
      bankAccountId: 'acc-cash',
      paymentMethod: 'Cash',
      status: 'received',
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  assert.equal(db.bankAccounts.find((b) => b.id === 'acc-cash')?.currentBalance, 28000);

  // 3. Lease Paid (-₹25,000 from SBI) & Lease Received (+₹50,000 into SBI)
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_rent_lease_entry',
    payload: {
      id: 'rl-lease-paid',
      entryType: 'lease_paid',
      propertyName: 'Warehouse Deposit',
      amount: 25000,
      date: '2026-11-07',
      bankAccountId: 'acc-sbi',
      paymentMethod: 'Bank Transfer',
      status: 'paid',
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_rent_lease_entry',
    payload: {
      id: 'rl-lease-recv',
      entryType: 'lease_received',
      propertyName: '1BHK Lease Advance',
      amount: 50000,
      date: '2026-11-08',
      bankAccountId: 'acc-sbi',
      paymentMethod: 'UPI',
      status: 'received',
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  // SBI: 85,000 - 25,000 + 50,000 = 110,000
  assert.equal(db.bankAccounts.find((b) => b.id === 'acc-sbi')?.currentBalance, 110000);

  // 4. Delete Lease Received -> reverses +50,000 -> SBI back to 60,000
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'delete_rent_lease_entry',
    payload: { id: 'rl-lease-recv' },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  assert.equal(db.bankAccounts.find((b) => b.id === 'acc-sbi')?.currentBalance, 60000);

  // 5. Serializer produces valid owner-scoped Firestore doc without undefineds
  const serialized = serializeRentLeaseEntry('uid-123', db.rentLeaseEntries![0]);
  assert.equal(serialized.userId, 'uid-123');
  assert.equal(serialized.entryType, 'rent_paid');
  assert.equal(serialized.propertyName, 'Flat 2B, Indiranagar');
});

test('Cash vs UPI separation prevents double counting across bankAccounts and cash wallets', () => {
  let db = createFreshZeroDatabase();
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_bank_account',
    payload: {
      id: 'acc-sbi',
      name: 'SBI Bank',
      accountType: 'bank',
      openingBalance: 40000,
      currentBalance: 40000,
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_bank_account',
    payload: {
      id: 'acc-cash',
      name: 'Cash in Hand',
      accountType: 'cash',
      openingBalance: 10000,
      currentBalance: 10000,
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;

  // Cash expense ₹1,200 + UPI expense ₹2,300 from SBI
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_expense',
    payload: {
      id: 'exp-cash-1',
      date: '2026-11-20',
      categoryId: 'cat-groceries',
      categoryName: 'Groceries',
      amount: 1200,
      paymentMethod: 'Cash',
      bankAccountId: 'acc-cash',
      paymentStatus: 'paid',
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_expense',
    payload: {
      id: 'exp-upi-1',
      date: '2026-11-20',
      categoryId: 'cat-milk',
      categoryName: 'Milk',
      amount: 2300,
      paymentMethod: 'UPI',
      bankAccountId: 'acc-sbi',
      paymentStatus: 'paid',
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;

  const avail = computeAvailableBalanceBreakdown(db);
  assert.equal(avail.totalBankBalance, 37700); // 40,000 - 2,300
  assert.equal(avail.totalCashBalance, 8800); // 10,000 - 1,200
  assert.equal(avail.totalAvailableBalance, 46500); // Zero double-counting

  const cashSummary = computeCashWalletSummary(db, '2026-11-01', '2026-11-30');
  assert.equal(cashSummary.currentCashBalance, 8800);
  assert.equal(cashSummary.cashExpenses, 1200);
  assert.equal(cashSummary.upiExpenses, 2300);
});

test('Business categories default cleanly to Personal Business and support add/rename/delete', () => {
  let db = createFreshZeroDatabase();
  assert.deepEqual(db.settings.businessCategories, ['Personal Business']);

  // Add custom business category "Textile Shop"
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'update_settings',
    payload: { businessCategories: ['Personal Business', 'Textile Shop'] },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  assert.deepEqual(db.settings.businessCategories, ['Personal Business', 'Textile Shop']);

  // Rename business category and migrate records
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_business',
    payload: {
      id: 'biz-rec-1',
      date: '2026-11-21',
      sourceName: 'Textile Shop',
      entryType: 'income',
      grossSales: 25000,
      netSettlement: 25000,
      actualBankReceived: 25000,
      bankAccountId: 'acc-cash',
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'rename_business_category',
    payload: { oldName: 'Textile Shop', newName: 'Sri Lakshmi Silks' },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  }).db;
  assert.ok(db.settings.businessCategories?.includes('Sri Lakshmi Silks'));
  assert.equal(db.businessRecords[0].sourceName, 'Sri Lakshmi Silks');

  // Re-running ensureDbMigrations keeps customized list cleanly
  const migrated = ensureDbMigrations(db);
  assert.ok(migrated.settings.businessCategories?.includes('Sri Lakshmi Silks'));
});

test('Safe Category Delete survives ensureDbMigrations and last_week preset resolves Monday-Sunday range', () => {
  let db = createFreshZeroDatabase();
  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'upsert_expense',
    payload: {
      id: 'exp-gro-1',
      date: '2026-11-18',
      categoryId: 'cat-groceries',
      categoryName: 'Groceries',
      amount: 950,
      paymentMethod: 'Cash',
      bankAccountId: 'acc-cash',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-18T10:00:00+05:30',
    retryCount: 0,
  }).db;

  db = applyMutationToDb(db, {
    mutationId: createMutationId(),
    type: 'delete_category',
    payload: { id: 'cat-groceries' },
    clientTimestamp: '2026-11-19T10:00:00+05:30',
    retryCount: 0,
  }).db;
  assert.equal(db.categories.some((c) => c.id === 'cat-groceries'), false);
  assert.ok(db.settings.deletedCategoryIds?.includes('cat-groceries'));
  assert.equal(db.expenses[0].categoryName, 'Groceries');

  // Must NOT re-appear after ensureDbMigrations
  const afterMigrate = ensureDbMigrations(db);
  assert.equal(afterMigrate.categories.some((c) => c.id === 'cat-groceries'), false);

  // last_week date range check relative to Wednesday 2026-11-18 -> 2026-11-09..2026-11-15
  const lastWeek = resolveDashboardDateRange('last_week', { referenceDateStr: '2026-11-18' });
  assert.equal(lastWeek.fromDate, '2026-11-09');
  assert.equal(lastWeek.toDate, '2026-11-15');
});

test('Clean customer SignInGate, GlobalSearch Ctrl+K, TM Digits footer, and Chitti preservation contracts hold', () => {
  const appTsx = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
  assert.ok(appTsx.includes('Kutumba Finance'));
  assert.ok(appTsx.includes('Powered by TM Digits'));
  assert.ok(appTsx.includes('<GlobalSearchModal'));
  // No Demo Mode / Undo clutter on customer sign-in or header
  assert.equal(/Demo Mode|Try Demo/i.test(appTsx), false);

  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');
  assert.ok(headerTsx.includes('header-search-btn'));
  assert.equal(/header-undo-btn|Undo Last/i.test(headerTsx), false);

  const adminViewTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'AdminSettingsView.tsx'), 'utf8');
  assert.ok(adminViewTsx.includes('Rent & Lease Module (ON / OFF)'));
  assert.ok(adminViewTsx.includes('Family Workspace'));
  assert.equal(/Demo Mode|Try Demo|enterDemoMode/i.test(adminViewTsx), false);
});
