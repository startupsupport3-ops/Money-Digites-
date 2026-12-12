import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import JSZip from 'jszip';
import {
  createFreshZeroDatabase,
  formatWorkspaceErrorMessage,
  mapFirebaseAuthError,
  verifyAndParseUserUploadFile,
} from '../src/services/userFirestoreDb';
import { applyMutationToDb, createMutationId } from '../src/utils/syncEngine';
import { getDueBackupSlots, PersistedBackupMetadata } from '../src/utils/backupScheduler';
import { getISTDateString, getISTTimestamp } from '../src/utils/dateIST';

test('Multi-user fresh registration: two independent accounts both start strictly at Rs 0 with all features enabled', () => {
  const userA = createFreshZeroDatabase();
  const userB = createFreshZeroDatabase();

  for (const [label, ws] of [
    ['User A', userA],
    ['User B', userB],
  ] as const) {
    // 1. All financial balances start strictly at ₹0
    const totalBankAndCash = ws.bankAccounts.reduce((sum, a) => sum + (a.currentBalance || 0), 0);
    assert.equal(totalBankAndCash, 0, `${label}: total bank/cash balance must be ₹0`);
    assert.equal(ws.bankAccounts[0].openingBalance || 0, 0, `${label}: cash openingBalance must be ₹0`);
    assert.equal(ws.incomes.length, 0, `${label}: incomes must be empty`);
    assert.equal(ws.expenses.length, 0, `${label}: expenses must be empty`);
    assert.equal(ws.rentalHouses.length, 0, `${label}: rentalHouses must be empty`);
    assert.equal(ws.businessRecords.length, 0, `${label}: businessRecords must be empty`);
    assert.equal(ws.savingsGoals.length, 0, `${label}: savingsGoals must be empty`);
    assert.equal(ws.loans.length, 0, `${label}: loans must be empty`);
    assert.equal(ws.moneyGiven.length, 0, `${label}: moneyGiven must be empty`);
    assert.equal(ws.recurringReminders.length, 0, `${label}: reminders must be empty`);

    // 2. All existing modules, categories, and settings remain enabled & available
    const mods = ws.settings.modules;
    assert.equal(mods.credits, true);
    assert.equal(mods.business, true);
    assert.equal(mods.savings, true);
    assert.equal(mods.loans, true);
    assert.equal(mods.moneyGiven, true);
    assert.equal(mods.rentalHouses, true);
    assert.equal(mods.bankAccounts, true);
    assert.equal(mods.reports, true);

    assert.ok(ws.categories.length >= 10, `${label}: all household categories must exist`);
    assert.deepEqual(
      ws.settings.businessCategories || [],
      ['Personal Business'],
      `${label}: business categories should default cleanly to Personal Business`
    );
    assert.equal(ws.settings.dashboardCards.availableBalance, true);
    assert.equal(ws.settings.dashboardCards.bankBalances, true);
    assert.equal(ws.settings.dashboardCards.cashBalance, true);
    assert.equal(ws.settings.dashboardCards.familyIncome, true);
    assert.equal(ws.settings.dashboardCards.totalExpenses, true);
    assert.equal(ws.settings.dashboardCards.monthlyExpenseLimit, true);
    assert.equal(ws.settings.dashboardCards.loansSummary, false);
    assert.equal(ws.settings.dashboardCards.savingsSummary, false);
    assert.equal(ws.settings.dashboardCards.rentalHouses, true);
    assert.equal(ws.settings.dashboardCards.moneyGivenSummary, true);
    assert.equal(ws.settings.dashboardCards.moneyTakenSummary, true);
  }
});

test('User isolation & full CRUD lifecycle: User A add/edit/delete updates User A cleanly without affecting User B', () => {
  let userA = createFreshZeroDatabase();
  const userB = createFreshZeroDatabase();

  // User A adds a Bank Account with ₹10,000 opening balance
  const addBank = applyMutationToDb(userA, {
    mutationId: createMutationId(),
    type: 'upsert_bank_account',
    payload: {
      id: 'acc-usera-hdfc',
      name: 'HDFC Savings',
      accountType: 'bank',
      openingBalance: 10000,
      currentBalance: 10000,
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  });
  userA = addBank.db;
  assert.equal(userA.bankAccounts.length, 2);

  // User A records ₹25,000 income into HDFC
  const addIncome = applyMutationToDb(userA, {
    mutationId: createMutationId(),
    type: 'upsert_income',
    payload: {
      id: 'inc-usera-1',
      date: getISTDateString(),
      amount: 25000,
      source: 'Salary',
      category: 'Salary',
      bankAccountId: 'acc-usera-hdfc',
      paymentMethod: 'Bank Transfer',
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  });
  userA = addIncome.db;
  const hdfcAfterIncome = userA.bankAccounts.find((a) => a.id === 'acc-usera-hdfc');
  assert.equal(hdfcAfterIncome?.currentBalance, 35000);

  // User A pays ₹2,500 grocery expense from HDFC
  const addExp = applyMutationToDb(userA, {
    mutationId: createMutationId(),
    type: 'upsert_expense',
    payload: {
      id: 'exp-usera-1',
      date: getISTDateString(),
      categoryId: 'cat-groceries',
      categoryName: 'Groceries',
      amount: 2500,
      bankAccountId: 'acc-usera-hdfc',
      paymentMethod: 'UPI',
      expenseScope: 'daily',
      paymentStatus: 'paid',
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  });
  userA = addExp.db;
  assert.equal(userA.bankAccounts.find((a) => a.id === 'acc-usera-hdfc')?.currentBalance, 32500);

  // User A edits that expense from ₹2,500 to ₹4,000 -> balance adjusts automatically to ₹31,000
  const editExp = applyMutationToDb(userA, {
    mutationId: createMutationId(),
    type: 'upsert_expense',
    payload: {
      id: 'exp-usera-1',
      date: getISTDateString(),
      categoryId: 'cat-groceries',
      categoryName: 'Groceries',
      amount: 4000,
      bankAccountId: 'acc-usera-hdfc',
      paymentMethod: 'UPI',
      expenseScope: 'daily',
      paymentStatus: 'paid',
    },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  });
  userA = editExp.db;
  assert.equal(userA.bankAccounts.find((a) => a.id === 'acc-usera-hdfc')?.currentBalance, 31000);

  // User A deletes that expense -> balance reverses cleanly back to ₹35,000
  const delExp = applyMutationToDb(userA, {
    mutationId: createMutationId(),
    type: 'delete_expense',
    payload: { id: 'exp-usera-1' },
    clientTimestamp: getISTTimestamp(),
    retryCount: 0,
  });
  userA = delExp.db;
  assert.equal(userA.expenses.length, 0);
  assert.equal(userA.bankAccounts.find((a) => a.id === 'acc-usera-hdfc')?.currentBalance, 35000);

  // Verify User B remained 100% isolated at ₹0
  assert.equal(userB.bankAccounts.length, 1);
  assert.equal(userB.bankAccounts[0].currentBalance, 0);
  assert.equal(userB.incomes.length, 0);
  assert.equal(userB.expenses.length, 0);
});

test('Backup ZIP verification catches tampering and flags older snapshot restores', async () => {
  const ws = createFreshZeroDatabase();
  const oldSnapshot = {
    ...ws,
    lastUpdatedAt: '2026-01-01T10:00:00.000+05:30',
  };
  const dbText = JSON.stringify(oldSnapshot, null, 2);
  const checksum = crypto.createHash('sha256').update(dbText, 'utf-8').digest('hex');

  // Build valid ZIP with manifest
  const zip = new JSZip();
  zip.file('family_finance.json', dbText);
  zip.file(
    'manifest.json',
    JSON.stringify({
      version: 2,
      createdAtIST: '2026-01-01T10:00:00.000+05:30',
      checksumSha256: checksum,
    })
  );
  const validZipB64 = await zip.generateAsync({ type: 'base64' });

  const verifiedRes = await verifyAndParseUserUploadFile({
    fileName: 'older_snapshot.zip',
    contentTextOrDataUrl: validZipB64,
    currentDbLastUpdatedAt: '2026-11-18T10:00:00.000+05:30',
  });
  assert.equal(verifiedRes.report.valid, true);
  assert.equal(verifiedRes.report.checksumVerified, true);
  assert.ok(
    verifiedRes.report.warnings.some((w) => w.toUpperCase().includes('OLDER')),
    'Restoring an older backup over newer live state must emit explicit warning'
  );

  // Tamper with family_finance.json inside ZIP -> verification must FAIL
  const badZip = new JSZip();
  badZip.file('family_finance.json', dbText + '\n ');
  badZip.file(
    'manifest.json',
    JSON.stringify({
      version: 2,
      createdAtIST: '2026-01-01T10:00:00.000+05:30',
      checksumSha256: checksum,
    })
  );
  const badZipB64 = await badZip.generateAsync({ type: 'base64' });
  const tamperedRes = await verifyAndParseUserUploadFile({
    fileName: 'tampered.zip',
    contentTextOrDataUrl: badZipB64,
  });
  assert.equal(tamperedRes.report.valid, false);
  assert.equal(tamperedRes.report.checksumVerified, false);
  assert.equal(tamperedRes.snapshot, null);
});

test('Twice-daily 6:00 AM & 6:00 PM IST scheduler allows same-day retry after failure', () => {
  const after6amUtc = new Date('2026-11-18T00:35:00.000Z'); // 06:05 AM IST
  const metaWhenFailed: PersistedBackupMetadata = {
    driveConnectedAccount: null,
    driveDisplayName: null,
    driveConnectedAt: null,
    driveFolderId: null,
    driveFolderName: 'Kutumba Finance Backups',
    lastManualBackupAt: null,
    lastAutoBackupAt: null,
    lastSuccessfulBackupAt: null,
    lastAutoBackupDateIST: null, // Not advanced on failure!
    completedSlotKeys: [],
    lastBackupStatus: 'failed',
    lastBackupFileName: null,
    lastBackupFileSize: null,
    lastBackupVerified: false,
    lastBackupDestination: null,
    lastBackupError: 'Simulated transient error',
    history: [],
    alerts: [],
  };

  assert.equal(
    getDueBackupSlots(metaWhenFailed, after6amUtc).length,
    1,
    'Scheduler must still permit same-day retry when previous attempt failed'
  );

  metaWhenFailed.completedSlotKeys = ['2026-11-18:morning'];
  metaWhenFailed.lastAutoBackupDateIST = '2026-11-18';
  metaWhenFailed.lastBackupStatus = 'success';
  assert.equal(
    getDueBackupSlots(metaWhenFailed, after6amUtc).length,
    0,
    'Scheduler should not re-run morning slot once it completed'
  );
});

test('Auth and workspace error mappers produce clear actionable messages instead of failing silently', () => {
  assert.match(
    mapFirebaseAuthError({ code: 'auth/popup-blocked' }, 'google'),
    /popup was blocked/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/popup-closed-by-user' }, 'google'),
    /closed before completing/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/unauthorized-domain' }, 'google', 'finance.onrender.com'),
    /finance\.onrender\.com.*Authorized Domains/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/operation-not-allowed' }, 'email'),
    /Email\/Password sign-in is not yet enabled/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/network-request-failed' }, 'google'),
    /Network error/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/internal-error' }, 'google'),
    /Redirect Sign-In/i
  );

  const permJson = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    operationType: 'create',
    path: 'users/uid-123/finance/settings',
  });
  assert.match(
    formatWorkspaceErrorMessage(new Error(permJson)),
    /permission check failed \(users\/uid-123\/finance\/settings\)/i
  );
  assert.match(
    formatWorkspaceErrorMessage(new Error('7 PERMISSION_DENIED: quota exceeded')),
    /quota/i
  );
  assert.match(
    formatWorkspaceErrorMessage(new Error('Failed to get document because the client is offline.')),
    /internet connection/i
  );
});
