import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDbMigrations, computeRawAccountFlows } from '../src/utils/migrations';
import { calculateAccountLedgerSummary } from '../src/utils/finance';
import { applyMutationToDb } from '../src/utils/syncEngine';
import {
  buildHistoricalPaymentSchedule,
  computeChittiPaymentLedgerRows,
  computeChittiSummary,
  normalizeChittiRecord,
  resolveBiddingMonthsCredited,
} from '../src/utils/chittiFinance';
import { buildLatestTransactionsFeed } from '../src/utils/dashboardFilters';
import { serializeChitti } from '../src/services/firestoreSerializers';
import { VALID_NAV_TABS } from '../src/utils/backNavigation';
import { FamilyFinanceDB } from '../src/types/finance';

const rootDir = path.resolve(import.meta.dirname, '..');

function createTestFinanceDb(): FamilyFinanceDB {
  const base: FamilyFinanceDB = {
    version: 2,
    syncRevision: 1,
    lastUpdatedAt: '2026-11-20T10:00:00+05:30',
    appliedMutationIds: [],
    syncConflicts: [],
    settings: {
      appTitle: 'Kutumba Finance',
      modules: {
        credits: true,
        business: true,
        savings: true,
        loans: true,
        chitti: true,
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
      securityQuestion: 'Pet?',
      currency: 'INR',
      language: 'en',
    },
    bankAccounts: [
      {
        id: 'acc-sbi',
        name: 'SBI Savings',
        accountType: 'bank',
        accountStatus: 'Active',
        accountNumberMask: '•••• 4892',
        openingBalance: 100000,
        currentBalance: 100000,
        updatedAt: '2026-11-20T10:00:00+05:30',
      },
      {
        id: 'acc-cash',
        name: 'Cash in Hand',
        accountType: 'cash',
        accountStatus: 'Active',
        accountNumberMask: 'CASH WALLET',
        openingBalance: 25000,
        currentBalance: 25000,
        updatedAt: '2026-11-20T10:00:00+05:30',
      },
    ],
    bankTransfers: [],
    rentalHouses: [],
    incomes: [],
    expenses: [],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    chittis: [],
    moneyGiven: [],
    creditCards: [],
    creditCardTransactions: [],
    recurringReminders: [],
    categories: [],
    auditLogs: [],
  };
  return ensureDbMigrations(base);
}

test('Chitty creation and Single vs Double bidding keep actual money paid separate from months credited', () => {
  let db = createTestFinanceDb();

  // 1. Create Chitty: ₹2,00,000 total, ₹10,000 monthly, 20 months, prizeTaken=false
  const createRes = applyMutationToDb(db, {
    mutationId: 'mut-chit-create-1',
    type: 'upsert_chitti',
    payload: {
      id: 'chit-1',
      name: 'Sri Lakshmi Chitty',
      setupType: 'new',
      totalPotAmount: 200000,
      monthlyInstallment: 10000,
      totalMonths: 20,
      startDate: '2026-11-01',
      prizeTaken: false,
      notes: 'Monthly 5th auction',
    },
    clientTimestamp: '2026-11-01T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(createRes.applied, true);
  db = createRes.db;
  assert.equal(db.chittis?.length, 1);

  // 2. Single bidding payment: ₹10,000 via SBI -> 1 month credited
  const singleRes = applyMutationToDb(db, {
    mutationId: 'mut-chit-pay-1',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-1',
      paymentId: 'chitpay-1',
      amountPaid: 10000,
      biddingType: 'single',
      date: '2026-11-05',
      paymentMethod: 'Bank Transfer',
      bankAccountId: 'acc-sbi',
      notes: 'Month 1 single bidding',
    },
    clientTimestamp: '2026-11-05T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(singleRes.applied, true);
  db = singleRes.db;

  // 3. Double bidding payment keeping normal ₹10,000 amount (NOT ₹20,000) via Cash -> 2 months credited!
  const doubleRes = applyMutationToDb(db, {
    mutationId: 'mut-chit-pay-2',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-1',
      paymentId: 'chitpay-2',
      amountPaid: 10000,
      biddingType: 'double',
      date: '2026-12-05',
      paymentMethod: 'Cash',
      bankAccountId: 'acc-cash',
      notes: 'Double bidding auction month',
    },
    clientTimestamp: '2026-12-05T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(doubleRes.applied, true);
  db = doubleRes.db;

  const chitti = db.chittis![0];
  const summary = computeChittiSummary(chitti, '2026-12-10');

  assert.equal(summary.totalChittyAmount, 200000);
  assert.equal(summary.totalAmountPaid, 20000); // 10k + 10k (NOT 30k!)
  assert.equal(summary.overallAmountPaid, 20000);
  assert.equal(summary.actualPaymentsCount, 2);
  assert.equal(summary.singleChittyCount, 1);
  assert.equal(summary.doubleChittyCount, 1);
  assert.equal(summary.extraMonthsReduced, 1);
  assert.equal(summary.totalMonthsReduced, 3); // 2 payments + 1 double extra = 3 months
  assert.equal(summary.remainingMonths, 17); // 20 - 3 = 17 months
  assert.equal(summary.remainingAmountToPay, 170000); // 17 × ₹10,000 = ₹1,70,000
  assert.equal(summary.totalMonths, 20);
  assert.equal(summary.monthsCredited, 3);
  assert.equal(summary.newlyPaidMonths, 3);
  assert.equal(summary.previouslyPaidMonths, 0);
  assert.equal(summary.currentMonthPaymentStatus, 'Paid');
  assert.equal(summary.currentBiddingType, 'double');
  assert.equal(summary.singleBiddingCount, 1);
  assert.equal(summary.doubleBiddingCount, 1);

  // Bank and Cash balances updated accurately
  const sbi = db.bankAccounts.find((a) => a.id === 'acc-sbi')!;
  const cash = db.bankAccounts.find((a) => a.id === 'acc-cash')!;
  assert.equal(sbi.currentBalance, 90000); // 100000 - 10000
  assert.equal(cash.currentBalance, 15000); // 25000 - 10000

  // Verify idempotency: replaying the same mutationId must NOT deduct again
  const replayRes = applyMutationToDb(db, {
    mutationId: 'mut-chit-pay-2',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-1',
      paymentId: 'chitpay-2',
      amountPaid: 10000,
      biddingType: 'double',
      date: '2026-12-05',
      paymentMethod: 'Cash',
      bankAccountId: 'acc-cash',
    },
    clientTimestamp: '2026-12-05T10:00:00+05:30',
    retryCount: 1,
  });
  assert.equal(replayRes.applied, false);
  assert.equal(replayRes.skippedReason, 'duplicate_mutation');
  assert.equal(replayRes.db.bankAccounts.find((a) => a.id === 'acc-cash')!.currentBalance, 15000);
});

test('Already Running Chitty setup & editable historical schedule preserve bank/cash balances while continuing current payments deduct live balances', () => {
  let db = createTestFinanceDb();

  // Build editable schedule: 5 months already paid, total ₹48,000 (due to dividends)
  const schedule = buildHistoricalPaymentSchedule({
    startDate: '2026-06-01',
    totalMonths: 20,
    monthlyInstallment: 10000,
    initialPaidMonths: 5,
    initialPaidAmount: 48000,
  });
  assert.equal(schedule.length, 5);
  assert.equal(
    schedule.reduce((s, r) => s + r.amountPaid, 0),
    48000
  );

  // Create Already Running Chitty
  const createRes = applyMutationToDb(db, {
    mutationId: 'mut-run-1',
    type: 'upsert_chitti',
    payload: {
      id: 'chit-running-1',
      name: 'Running Gold Chitty',
      setupType: 'running',
      totalPotAmount: 200000,
      monthlyInstallment: 10000,
      totalMonths: 20,
      startDate: '2026-06-01',
      initialPaidMonths: 5,
      initialPaidAmount: 48000,
      prizeTaken: false,
    },
    clientTimestamp: '2026-11-20T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(createRes.applied, true);
  db = createRes.db;

  // CRITICAL: Existing Bank & Cash balances MUST remain completely untouched!
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 100000);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')!.currentBalance, 25000);

  let summary = computeChittiSummary(db.chittis![0], '2026-11-30');
  assert.equal(summary.setupType, 'running');
  assert.equal(summary.previouslyPaidMonths, 5);
  assert.equal(summary.newlyPaidMonths, 0);
  assert.equal(summary.totalMonthsCredited, 5);
  assert.equal(summary.remainingMonths, 15);
  assert.equal(summary.previousAmountPaid, 48000);
  assert.equal(summary.newAmountPaid, 0);
  assert.equal(summary.overallAmountPaid, 48000);
  assert.equal(summary.remainingAmountToPay, 150000); // 15 remaining months × ₹10,000
  assert.equal(summary.nextMonthNumber, 6);
  assert.equal(summary.currentMonthPaymentStatus, 'Pending');

  // Edit Month 3 in historical schedule: switch Single -> Double Bidding & edit amount 9600 -> 10000
  const histEntry3 = db.chittis![0].paymentHistory[2];
  db = applyMutationToDb(db, {
    mutationId: 'mut-run-edit-hist',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-running-1',
      paymentId: histEntry3.id,
      amountPaid: 10000,
      biddingType: 'double',
      date: histEntry3.date,
      historyOrigin: 'historical',
      paymentStatus: 'paid',
      monthNumber: 3,
    },
    clientTimestamp: '2026-11-21T10:00:00+05:30',
    retryCount: 0,
  }).db;

  // Bank & Cash STILL untouched after editing historical entry!
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 100000);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')!.currentBalance, 25000);

  summary = computeChittiSummary(db.chittis![0], '2026-11-30');
  assert.equal(summary.previouslyPaidMonths, 6); // 4 single + 1 double = 6
  assert.equal(summary.previousAmountPaid, 48400); // 48000 - 9600 + 10000
  assert.equal(summary.nextMonthNumber, 7);

  // Toggle Month 2 in historical schedule to Pending -> reduces previouslyPaidMonths & previousAmountPaid, NO bank change
  const histEntry2 = db.chittis![0].paymentHistory[1];
  db = applyMutationToDb(db, {
    mutationId: 'mut-run-pending-hist',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-running-1',
      paymentId: histEntry2.id,
      amountPaid: histEntry2.amountPaid,
      biddingType: histEntry2.biddingType,
      date: histEntry2.date,
      historyOrigin: 'historical',
      paymentStatus: 'pending',
      monthNumber: 2,
    },
    clientTimestamp: '2026-11-22T10:00:00+05:30',
    retryCount: 0,
  }).db;

  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 100000);
  summary = computeChittiSummary(db.chittis![0], '2026-11-30');
  assert.equal(summary.previouslyPaidMonths, 5);
  assert.equal(summary.previousAmountPaid, 38800);
  assert.equal(summary.pendingPaymentsCount, 1);

  // Continue current payment: Pay Month 6 (2026-11-30) via SBI with Double Bidding keeping ₹10,000 amount
  db = applyMutationToDb(db, {
    mutationId: 'mut-run-current-1',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-running-1',
      paymentId: 'chitpay-cur-1',
      amountPaid: 10000,
      biddingType: 'double',
      date: '2026-11-30',
      paymentMethod: 'Bank Transfer',
      bankAccountId: 'acc-sbi',
      historyOrigin: 'current',
      paymentStatus: 'paid',
      monthNumber: 6,
    },
    clientTimestamp: '2026-11-30T10:00:00+05:30',
    retryCount: 0,
  }).db;

  // ONLY the new current payment deducts from SBI (100000 - 10000 = 90000)
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 90000);
  summary = computeChittiSummary(db.chittis![0], '2026-11-30');
  assert.equal(summary.previouslyPaidMonths, 5);
  assert.equal(summary.newlyPaidMonths, 2);
  assert.equal(summary.totalMonthsCredited, 7);
  assert.equal(summary.remainingMonths, 13);
  assert.equal(summary.previousAmountPaid, 38800);
  assert.equal(summary.newAmountPaid, 10000);
  assert.equal(summary.overallAmountPaid, 48800);
  assert.equal(summary.remainingAmountToPay, 130000); // 13 remaining months × ₹10,000
  assert.equal(summary.currentMonthPaymentStatus, 'Paid');

  // Ledger audit & raw flows MUST ONLY count the ₹10,000 live payment, NEVER the ₹38,800 historical total!
  const sbiLedger = calculateAccountLedgerSummary(db, 'acc-sbi');
  assert.equal(sbiLedger.totalDebits, 10000);
  assert.equal(sbiLedger.calculatedBalance, 90000);
  assert.equal(sbiLedger.currentBalance, 90000);

  const feed = buildLatestTransactionsFeed(db, 10);
  assert.equal(feed.filter((item) => item.kind === 'chitti').length, 1);

  // Toggle that current payment from 'paid' -> 'pending': MUST refund ₹10,000 back to SBI!
  db = applyMutationToDb(db, {
    mutationId: 'mut-run-cur-pending',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-running-1',
      paymentId: 'chitpay-cur-1',
      amountPaid: 10000,
      biddingType: 'double',
      date: '2026-11-30',
      paymentMethod: 'Bank Transfer',
      bankAccountId: 'acc-sbi',
      historyOrigin: 'current',
      paymentStatus: 'pending',
      monthNumber: 6,
    },
    clientTimestamp: '2026-11-30T11:00:00+05:30',
    retryCount: 0,
  }).db;

  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 100000);
  summary = computeChittiSummary(db.chittis![0], '2026-11-30');
  assert.equal(summary.newlyPaidMonths, 0);
  assert.equal(summary.newAmountPaid, 0);
  assert.equal(summary.currentMonthPaymentStatus, 'Pending');
  assert.equal(buildLatestTransactionsFeed(db, 10).filter((item) => item.kind === 'chitti').length, 0);
});

test('Duplicate month payment guard and totalMonths overflow guard protect Chitty integrity unless overridden', () => {
  let db = createTestFinanceDb();
  db = applyMutationToDb(db, {
    mutationId: 'm-guard-setup',
    type: 'upsert_chitti',
    payload: {
      id: 'chit-guard-1',
      name: 'Short 3-Month Chitty',
      totalPotAmount: 30000,
      monthlyInstallment: 10000,
      totalMonths: 3,
      startDate: '2026-10-01',
      prizeTaken: false,
    },
    clientTimestamp: '2026-10-01T10:00:00+05:30',
    retryCount: 0,
  }).db;

  // Pay Month 1 (Oct 2026, double bid = 2 months)
  db = applyMutationToDb(db, {
    mutationId: 'm-guard-p1',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-guard-1',
      paymentId: 'pay-g1',
      amountPaid: 10000,
      biddingType: 'double',
      date: '2026-10-05',
      bankAccountId: 'acc-sbi',
      monthNumber: 1,
    },
    clientTimestamp: '2026-10-05T10:00:00+05:30',
    retryCount: 0,
  }).db;

  // Attempt duplicate current paid payment in same calendar month (2026-10) -> rejected!
  const dupAttempt = applyMutationToDb(db, {
    mutationId: 'm-guard-dup',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-guard-1',
      paymentId: 'pay-dup',
      amountPaid: 10000,
      biddingType: 'single',
      date: '2026-10-20',
      bankAccountId: 'acc-sbi',
      monthNumber: 3,
    },
    clientTimestamp: '2026-10-20T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(dupAttempt.applied, false);
  assert.equal(dupAttempt.skippedReason, 'duplicate_month_payment');
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 90000);

  // Attempt double bidding in Nov 2026 which would push 2 + 2 = 4 > totalMonths(3) -> rejected!
  const exceedAttempt = applyMutationToDb(db, {
    mutationId: 'm-guard-exceed',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-guard-1',
      paymentId: 'pay-ex',
      amountPaid: 10000,
      biddingType: 'double',
      date: '2026-11-05',
      bankAccountId: 'acc-sbi',
      monthNumber: 3,
    },
    clientTimestamp: '2026-11-05T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(exceedAttempt.applied, false);
  assert.equal(exceedAttempt.skippedReason, 'exceeds_total_months');

  // Explicitly authorized override succeeds!
  const overrideSuccess = applyMutationToDb(db, {
    mutationId: 'm-guard-override',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-guard-1',
      paymentId: 'pay-ex',
      amountPaid: 10000,
      biddingType: 'double',
      date: '2026-11-05',
      bankAccountId: 'acc-sbi',
      monthNumber: 3,
      allowExceedTotalMonths: true,
    },
    clientTimestamp: '2026-11-05T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(overrideSuccess.applied, true);
});

test('Chitty payment manual amount edit, payment delete, and chitty delete reverse and re-apply Bank & Cash balances cleanly', () => {
  let db = createTestFinanceDb();
  db = applyMutationToDb(db, {
    mutationId: 'm-1',
    type: 'upsert_chitti',
    payload: {
      id: 'chit-edit-1',
      name: 'Gold Scheme',
      totalPotAmount: 100000,
      monthlyInstallment: 10000,
      totalMonths: 10,
      startDate: '2026-11-01',
      prizeTaken: true,
      actualCashReceived: 92000,
    },
    clientTimestamp: '2026-11-01T09:00:00+05:30',
    retryCount: 0,
  }).db;

  // Pay ₹10,000 from SBI with single bidding
  db = applyMutationToDb(db, {
    mutationId: 'm-2',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-edit-1',
      paymentId: 'pay-a',
      amountPaid: 10000,
      biddingType: 'single',
      date: '2026-11-05',
      bankAccountId: 'acc-sbi',
    },
    clientTimestamp: '2026-11-05T09:00:00+05:30',
    retryCount: 0,
  }).db;
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 90000);

  // Edit payment 'pay-a' -> change to manual custom ₹8,500 via Cash + double bidding
  db = applyMutationToDb(db, {
    mutationId: 'm-3',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-edit-1',
      paymentId: 'pay-a',
      amountPaid: 8500,
      biddingType: 'double',
      date: '2026-11-06',
      paymentMethod: 'Cash',
      bankAccountId: 'acc-cash',
      notes: 'Edited after dividend discount',
    },
    clientTimestamp: '2026-11-06T09:00:00+05:30',
    retryCount: 0,
  }).db;

  // SBI must be refunded ₹10,000 back to 100,000; Cash must be debited ₹8,500 to 16,500
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 100000);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')!.currentBalance, 16500);
  const afterEditSummary = computeChittiSummary(db.chittis![0]);
  assert.equal(afterEditSummary.totalAmountPaid, 8500);
  assert.equal(afterEditSummary.monthsCredited, 2);
  assert.equal(afterEditSummary.remainingMonths, 8);
  assert.equal(afterEditSummary.currentBiddingType, 'double');

  // Verify raw flows and ledger summary match currentBalance identically
  const sbiFlow = computeRawAccountFlows(db, 'acc-sbi');
  const cashFlow = computeRawAccountFlows(db, 'acc-cash');
  assert.equal(100000 + sbiFlow.credits - sbiFlow.debits, 100000);
  assert.equal(25000 + cashFlow.credits - cashFlow.debits, 16500);
  const cashLedger = calculateAccountLedgerSummary(db, 'acc-cash');
  assert.equal(cashLedger.totalDebits, 8500);
  assert.equal(cashLedger.calculatedBalance, 16500);
  assert.equal(cashLedger.currentBalance, 16500);

  // Add second payment on SBI ₹10,000, then test ledger rows and feed
  db = applyMutationToDb(db, {
    mutationId: 'm-4',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-edit-1',
      paymentId: 'pay-b',
      amountPaid: 10000,
      biddingType: 'single',
      date: '2026-12-05',
      bankAccountId: 'acc-sbi',
    },
    clientTimestamp: '2026-12-05T09:00:00+05:30',
    retryCount: 0,
  }).db;
  const ledgerRows = computeChittiPaymentLedgerRows(db.chittis![0], db.bankAccounts);
  assert.equal(ledgerRows.length, 2);
  assert.equal(ledgerRows[0].id, 'pay-b'); // newest first
  assert.equal(ledgerRows[0].monthsCreditedAfter, 3);
  assert.equal(ledgerRows[0].remainingMonthsAfter, 7);
  assert.equal(ledgerRows[1].id, 'pay-a');
  assert.equal(ledgerRows[1].monthsCreditedAfter, 2);
  assert.equal(ledgerRows[1].remainingMonthsAfter, 8);

  const feed = buildLatestTransactionsFeed(db, 10);
  assert.equal(feed.filter((item) => item.kind === 'chitti').length, 2);

  // Delete single payment 'pay-b' -> refunds SBI back to 100,000
  db = applyMutationToDb(db, {
    mutationId: 'm-5',
    type: 'delete_chitti_payment',
    payload: { id: 'chit-edit-1', paymentId: 'pay-b' },
    clientTimestamp: '2026-12-06T09:00:00+05:30',
    retryCount: 0,
  }).db;
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 100000);
  assert.equal(computeChittiSummary(db.chittis![0]).monthsCredited, 2);

  // Delete entire Chitty -> refunds remaining Cash payment back to 25,000
  db = applyMutationToDb(db, {
    mutationId: 'm-6',
    type: 'delete_chitti',
    payload: { id: 'chit-edit-1' },
    clientTimestamp: '2026-12-07T09:00:00+05:30',
    retryCount: 0,
  }).db;
  assert.equal(db.chittis!.length, 0);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')!.currentBalance, 25000);
});

test('Chitty completion marks status completed when monthsCredited reaches totalMonths and serializes cleanly for Firestore', () => {
  const chitti = normalizeChittiRecord({
    id: 'chit-comp-1',
    name: 'Mini 4-Month Chitty',
    setupType: 'running',
    totalPotAmount: 40000,
    monthlyInstallment: 10000,
    totalMonths: 4,
    startDate: '2026-09-01',
    prizeTaken: true,
    paymentHistory: [
      {
        id: 'p1',
        date: '2026-09-05',
        amountPaid: 10000,
        biddingType: 'double',
        monthsCredited: 2,
        paymentMethod: 'Historical',
        bankAccountId: 'historical',
        historyOrigin: 'historical',
        paymentStatus: 'paid',
        monthNumber: 1,
        monthLabel: 'Month 1 · Sep 2026',
      },
      {
        id: 'p2',
        date: '2026-10-05',
        amountPaid: 10000,
        biddingType: 'double',
        monthsCredited: 2,
        paymentMethod: 'UPI',
        bankAccountId: 'acc-sbi',
        historyOrigin: 'current',
        paymentStatus: 'paid',
        monthNumber: 3,
        monthLabel: 'Month 3 · Nov 2026',
      },
    ],
  });

  assert.equal(resolveBiddingMonthsCredited('single'), 1);
  assert.equal(resolveBiddingMonthsCredited('double'), 2);
  const summary = computeChittiSummary(chitti);
  assert.equal(summary.monthsCredited, 4);
  assert.equal(summary.previouslyPaidMonths, 2);
  assert.equal(summary.newlyPaidMonths, 2);
  assert.equal(summary.previousAmountPaid, 10000);
  assert.equal(summary.newAmountPaid, 10000);
  assert.equal(summary.overallAmountPaid, 20000);
  assert.equal(summary.remainingMonths, 0);
  assert.equal(summary.remainingAmountToPay, 0); // 0 remaining months × ₹10,000
  assert.equal(summary.status, 'completed');

  const serialized = serializeChitti('uid-test-123', chitti);
  assert.equal(serialized.userId, 'uid-test-123');
  assert.equal(serialized.id, 'chit-comp-1');
  assert.equal(serialized.setupType, 'running');
  assert.equal(serialized.totalPotAmount, 40000);
  assert.equal(serialized.monthlyInstallment, 10000);
  assert.equal(serialized.totalMonths, 4);
  assert.equal(serialized.prizeTaken, true);
  assert.equal(serialized.currentBiddingType, 'double');
  assert.equal(serialized.status, 'completed');
  assert.equal(serialized.paymentHistory.length, 2);
  assert.equal(serialized.paymentHistory[0].historyOrigin, 'historical');
  assert.equal(serialized.paymentHistory[1].historyOrigin, 'current');
});

test('Chitty navigation, Firestore rules, blueprint, and simplified 7-card colourful ChittiView contracts hold', () => {
  assert.ok(VALID_NAV_TABS.includes('chitti'));

  const chittiViewTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'views', 'ChittiView.tsx'),
    'utf8'
  );
  // Emerald Luxury + Colourful gradient palette & tabular typography
  assert.ok(chittiViewTsx.includes('#173B32'));
  assert.ok(chittiViewTsx.includes('#087F5B'));
  assert.ok(chittiViewTsx.includes('#D6B46A'));
  assert.ok(chittiViewTsx.includes('violet-50'));
  assert.ok(chittiViewTsx.includes('rose-50'));
  assert.ok(chittiViewTsx.includes('sky-50'));
  assert.ok(chittiViewTsx.includes('tabular-nums'));
  // Setup options preserved inside Add/Edit modal
  assert.ok(chittiViewTsx.includes('New Chitty'));
  assert.ok(chittiViewTsx.includes('Already Running Chitty'));
  // ONLY the 7 Main Dashboard Details
  assert.ok(chittiViewTsx.includes('Total Chitty Amount'));
  assert.ok(chittiViewTsx.includes('Overall Amount Paid'));
  assert.ok(chittiViewTsx.includes('Total Months Paid'));
  assert.ok(chittiViewTsx.includes('Remaining Amount'));
  assert.ok(chittiViewTsx.includes('Remaining Months'));
  assert.ok(chittiViewTsx.includes('Double Chitty'));
  assert.ok(chittiViewTsx.includes("This Month&apos;s Payment Status"));
  // Cluttered extra dashboard metrics removed from main screen
  assert.equal(chittiViewTsx.includes('metric-previous-amount-paid'), false);
  assert.equal(chittiViewTsx.includes('metric-new-amount-paid'), false);
  assert.equal(chittiViewTsx.includes('metric-extra-months-reduced'), false);
  assert.equal(chittiViewTsx.includes('metric-single-chitty-count'), false);
  // Record Payment + Compact Modal + Collapsible Sections
  assert.ok(chittiViewTsx.includes('Record Payment'));
  assert.ok(chittiViewTsx.includes('Confirm Payment'));
  assert.ok(chittiViewTsx.includes('Single Chitty'));
  assert.ok(chittiViewTsx.includes('Double Chitty'));
  assert.ok(chittiViewTsx.includes('Chitty Amount Taken'));
  assert.ok(chittiViewTsx.includes('Monthly Payment History'));
  assert.ok(chittiViewTsx.includes('useState(false)'));
  assert.ok(chittiViewTsx.includes('multiple-chitty-list'));
  assert.ok(chittiViewTsx.includes('<ResponsiveModal'));
  assert.ok(chittiViewTsx.includes('<AdminDeleteModal'));
  assert.equal(chittiViewTsx.includes('window.alert'), false);
  assert.equal(chittiViewTsx.includes('window.confirm'), false);

  const rules = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  assert.ok(rules.includes('function isValidChitti('));
  assert.ok(rules.includes("'setupType'"));
  assert.ok(rules.includes('match /chittis/{chittiId}'));

  const blueprint = fs.readFileSync(path.join(rootDir, 'firebase-blueprint.json'), 'utf8');
  assert.ok(blueprint.includes('/users/{userId}/chittis/{chittiId}'));
  assert.ok(blueprint.includes('/adminWorkspaces/{adminUid}/chittis/{chittiId}'));
  assert.ok(blueprint.includes('"setupType"'));
});

test('Chitty Firestore rules allow every serialized key on create & update, isolate users, and prevent silent chittis load drops', async () => {
  const { buildUserWorkspaceDiffOps, USER_ROOT_KNOWN_KEY } = await import(
    '../src/services/userFirestoreDb'
  );

  const rules = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  const userDbTs = fs.readFileSync(
    path.join(rootDir, 'src', 'services', 'userFirestoreDb.ts'),
    'utf8'
  );
  const adminDbTs = fs.readFileSync(
    path.join(rootDir, 'src', 'services', 'adminFirestoreDb.ts'),
    'utf8'
  );

  // Extract isValidChitti allowed & required keys
  const isValidBlock = rules.match(
    /function isValidChitti\(data, userId, chittiId\)\s*\{[\s\S]*?\n\s*\}/
  )?.[0];
  assert.ok(isValidBlock, 'isValidChitti function must exist in firestore.rules');

  const extractQuoted = (src: string): string[] =>
    Array.from(src.matchAll(/'([a-zA-Z0-9_]+)'/g)).map((m) => m[1]);

  const hasAllChunk = isValidBlock.match(/data\.keys\(\)\.hasAll\(\[([\s\S]*?)\]\)/)?.[1] || '';
  const hasOnlyChunk = isValidBlock.match(/data\.keys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/)?.[1] || '';
  const requiredKeys = new Set(extractQuoted(hasAllChunk));
  const allowedKeys = new Set(extractQuoted(hasOnlyChunk));

  // Extract BOTH match /chittis/{chittiId} blocks (users and adminWorkspaces)
  const chittiMatchBlocks = Array.from(
    rules.matchAll(/match \/chittis\/\{chittiId\}\s*\{[\s\S]*?\n\s*\}/g)
  ).map((m) => m[0]);
  assert.equal(
    chittiMatchBlocks.length,
    2,
    'Expected chittis match blocks for both /users and /adminWorkspaces'
  );

  for (const block of chittiMatchBlocks) {
    assert.ok(block.includes('allow get:'), 'chittis block must enforce allow get');
    assert.ok(
      block.includes('existing().userId == request.auth.uid'),
      'chittis list rule must enforce existing().userId == request.auth.uid'
    );
    assert.ok(
      block.includes('hasCreateTimestamps('),
      'chittis create must enforce server timestamps'
    );
    assert.ok(
      block.includes('hasImmutableUserAndCreated('),
      'chittis update must enforce immutable userId & createdAt'
    );

    const affectedChunk =
      block.match(/affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/)?.[1] || '';
    const updateAllowed = new Set(extractQuoted(affectedChunk));
    assert.ok(
      updateAllowed.has('setupType'),
      'chittis allow update affectedKeys MUST include setupType'
    );

    // Every serialized Chitty key (minimal and maximal) must satisfy both create and update rules
    const minimalSerialized = serializeChitti('uid-test-user', {
      id: 'chit-1795958647365-0rqa',
      name: 'Legacy Chitty',
      totalPotAmount: 100000,
      monthlyInstallment: 5000,
      totalMonths: 20,
      startDate: '2026-01-01',
      prizeTaken: false,
      currentBiddingType: 'single',
      status: 'active',
      paymentHistory: [],
    });
    const maximalSerialized = serializeChitti('uid-test-user', {
      id: 'chit-1795958647365-0rqa',
      name: 'Full Chitty',
      setupType: 'running',
      totalPotAmount: 200000,
      monthlyInstallment: 10000,
      totalMonths: 20,
      startDate: '2026-01-01',
      prizeTaken: true,
      prizeReceivedDate: '2026-06-05',
      actualCashReceived: 182000,
      prizeBankAccountId: 'acc-sbi',
      currentBiddingType: 'double',
      status: 'active',
      paymentHistory: [
        {
          id: 'chitpay-1',
          date: '2026-01-05',
          amountPaid: 10000,
          biddingType: 'single',
          monthsCredited: 1,
          paymentMethod: 'Historical',
          bankAccountId: 'historical',
          historyOrigin: 'historical',
          paymentStatus: 'paid',
          monthNumber: 1,
          monthLabel: 'Month 1 · Jan 2026',
          notes: 'Prior note',
        },
      ],
      notes: 'Chitty note',
      visibility: 'personal',
      ownerMemberId: 'mem-1',
      updatedAt: '2026-11-30T10:00:00+05:30',
    });

    for (const sample of [minimalSerialized, maximalSerialized]) {
      const fullCreateKeys = new Set([...Object.keys(sample), 'createdAt', 'updatedAt']);
      for (const req of requiredKeys) {
        assert.ok(fullCreateKeys.has(req), `Missing required key "${req}" in serializeChitti`);
      }
      for (const k of fullCreateKeys) {
        assert.ok(allowedKeys.has(k), `Key "${k}" missing from isValidChitti hasOnly`);
        if (k !== 'id' && k !== 'userId' && k !== 'createdAt') {
          assert.ok(
            updateAllowed.has(k),
            `Updatable key "${k}" missing from chittis allow update affectedKeys()`
          );
        }
      }
    }
  }

  // Ensure auth rules allow both Email/Password and Google (non-anonymous) and enforce owner UID check
  const isSignedInBlock = rules.match(/function isSignedIn\(\)\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
  assert.ok(isSignedInBlock.includes("sign_in_provider != 'anonymous'"));
  assert.equal(isSignedInBlock.includes("== 'google.com'"), false);

  // Ensure chittis subcollection reads never silently swallow errors into empty lists
  assert.equal(
    userDbTs.includes("queryUserSubcollection(uid, 'chittis').catch("),
    false,
    'userFirestoreDb must not swallow chittis query errors'
  );
  assert.equal(
    adminDbTs.includes("queryAdminSubcollection(adminUid, 'chittis').catch("),
    false,
    'adminFirestoreDb must not swallow chittis query errors'
  );

  // Verify buildUserWorkspaceDiffOps uses `update` (not `set`) when existing Chitty is in knownDocKeys
  const prevDb = createTestFinanceDb();
  prevDb.chittis = [
    normalizeChittiRecord({
      id: 'chit-1795958647365-0rqa',
      name: 'Existing Cloud Chitty',
      totalPotAmount: 100000,
      monthlyInstallment: 5000,
      totalMonths: 20,
      startDate: '2026-01-01',
      prizeTaken: false,
      currentBiddingType: 'single',
      status: 'active',
      paymentHistory: [],
    }),
  ];
  const mutated = applyMutationToDb(prevDb, {
    mutationId: 'mut-existing-pay-1',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-1795958647365-0rqa',
      paymentId: 'chitpay-new-1',
      amountPaid: 5000,
      biddingType: 'single',
      date: '2026-11-30',
      bankAccountId: 'acc-sbi',
      paymentMethod: 'Bank Transfer',
      historyOrigin: 'current',
      paymentStatus: 'paid',
    },
    clientTimestamp: '2026-11-30T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(mutated.applied, true);

  const knownDocKeys = new Set<string>([
    USER_ROOT_KNOWN_KEY,
    'finance/settings',
    'bankAccounts/acc-sbi',
    'bankAccounts/acc-cash',
    'chittis/chit-1795958647365-0rqa',
  ]);

  const diffPlan = buildUserWorkspaceDiffOps({
    uid: 'mn0Ivk9f78doHKS9faJfCTckD0j1',
    prevDb,
    nextDb: mutated.db,
    knownDocKeys,
    timestampToken: 'SERVER_TS',
  });
  const chittiOp = diffPlan.ops.find(
    (op) => op.path === 'users/mn0Ivk9f78doHKS9faJfCTckD0j1/chittis/chit-1795958647365-0rqa'
  );
  assert.ok(chittiOp, 'Expected chitti diff operation');
  assert.equal(chittiOp.kind, 'update');
  assert.equal('createdAt' in chittiOp.data, false);
  assert.equal('userId' in chittiOp.data, false);
  assert.equal('id' in chittiOp.data, false);
  assert.equal(chittiOp.data.setupType, 'new');
});

test('Exact 20-month Chitty example with 12 payments (10 Single, 2 Double) calculates 14 months reduced, 6 remaining, ₹60,000 remaining, and deducts ₹10,000 only for Double Chitty', () => {
  let db = createTestFinanceDb();

  // Build 12 historical payments of ₹10,000 each (Total ₹1,20,000), with 2 Double Chitty & 10 Single Chitty
  const schedule = buildHistoricalPaymentSchedule({
    startDate: '2025-11-01',
    totalMonths: 20,
    monthlyInstallment: 10000,
    initialPaidMonths: 12,
    initialPaidAmount: 120000,
  });
  schedule[3] = { ...schedule[3], biddingType: 'double', monthsCredited: 2 };
  schedule[8] = { ...schedule[8], biddingType: 'double', monthsCredited: 2 };

  const setupRes = applyMutationToDb(db, {
    mutationId: 'mut-exact-ex-1',
    type: 'upsert_chitti',
    payload: {
      id: 'chit-exact-ex',
      name: '20 Month Chitty',
      setupType: 'running',
      totalPotAmount: 200000,
      monthlyInstallment: 10000,
      totalMonths: 20,
      startDate: '2025-11-01',
      historicalEntries: schedule,
      prizeTaken: false,
    },
    clientTimestamp: '2026-11-29T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(setupRes.applied, true);
  db = setupRes.db;

  // Historical records must NEVER change bank or cash balances
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 100000);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')!.currentBalance, 25000);

  let s = computeChittiSummary(db.chittis![0], '2026-11-30');
  assert.equal(s.originalTotalMonths, 20);
  assert.equal(s.actualPaymentsCount, 12);
  assert.equal(s.previousAmountPaid, 120000);
  assert.equal(s.singleChittyCount, 10);
  assert.equal(s.doubleChittyCount, 2);
  assert.equal(s.extraMonthsReduced, 2);
  assert.equal(s.totalMonthsReduced, 14);
  assert.equal(s.remainingMonths, 6);
  assert.equal(s.remainingAmountToPay, 60000);

  // Record a new ₹10,000 Double Chitty payment from SBI
  const payRes = applyMutationToDb(db, {
    mutationId: 'mut-exact-ex-pay',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-exact-ex',
      paymentId: 'pay-cur-double',
      amountPaid: 10000,
      biddingType: 'double',
      date: '2026-11-30',
      paymentMethod: 'Bank Transfer',
      bankAccountId: 'acc-sbi',
      historyOrigin: 'current',
      paymentStatus: 'paid',
      monthNumber: 15,
    },
    clientTimestamp: '2026-11-30T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(payRes.applied, true);
  db = payRes.db;

  // MUST deduct ONLY ₹10,000 (100000 - 10000 = 90000), NEVER ₹20,000!
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 90000);

  s = computeChittiSummary(db.chittis![0], '2026-11-30');
  assert.equal(s.actualPaymentsCount, 13);
  assert.equal(s.singleChittyCount, 10);
  assert.equal(s.doubleChittyCount, 3);
  assert.equal(s.extraMonthsReduced, 3);
  assert.equal(s.totalMonthsReduced, 16);
  assert.equal(s.remainingMonths, 4);
  assert.equal(s.remainingAmountToPay, 40000);
  assert.equal(s.newAmountPaid, 10000);
  assert.equal(s.overallAmountPaid, 130000);
  assert.equal(s.currentMonthPaymentStatus, 'Paid');

  // Edit the current payment from Double Chitty -> Single Chitty (keeps ₹10,000, reverses 1 extra month reduction)
  db = applyMutationToDb(db, {
    mutationId: 'mut-exact-ex-edit',
    type: 'upsert_chitti_payment',
    payload: {
      id: 'chit-exact-ex',
      paymentId: 'pay-cur-double',
      amountPaid: 10000,
      biddingType: 'single',
      date: '2026-11-30',
      paymentMethod: 'Bank Transfer',
      bankAccountId: 'acc-sbi',
      historyOrigin: 'current',
      paymentStatus: 'paid',
      monthNumber: 15,
    },
    clientTimestamp: '2026-11-30T10:05:00+05:30',
    retryCount: 0,
  }).db;
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 90000);
  s = computeChittiSummary(db.chittis![0], '2026-11-30');
  assert.equal(s.doubleChittyCount, 2);
  assert.equal(s.singleChittyCount, 11);
  assert.equal(s.totalMonthsReduced, 15);
  assert.equal(s.remainingMonths, 5);
  assert.equal(s.remainingAmountToPay, 50000);

  // Delete that current payment -> refunds ₹10,000 to SBI and restores 6 remaining months / ₹60,000
  db = applyMutationToDb(db, {
    mutationId: 'mut-exact-ex-del',
    type: 'delete_chitti_payment',
    payload: { id: 'chit-exact-ex', paymentId: 'pay-cur-double' },
    clientTimestamp: '2026-11-30T10:10:00+05:30',
    retryCount: 0,
  }).db;
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 100000);
  s = computeChittiSummary(db.chittis![0], '2026-11-30');
  assert.equal(s.totalMonthsReduced, 14);
  assert.equal(s.remainingMonths, 6);
  assert.equal(s.remainingAmountToPay, 60000);
});

test('Updating Chitty Amount Taken via upsert_chitti saves custom amount & date while preserving paymentHistory and bank balances', () => {
  let db = createTestFinanceDb();
  const schedule = buildHistoricalPaymentSchedule({
    startDate: '2026-01-01',
    totalMonths: 10,
    monthlyInstallment: 10000,
    initialPaidMonths: 4,
    initialPaidAmount: 40000,
  });

  db = applyMutationToDb(db, {
    mutationId: 'mut-taken-init',
    type: 'upsert_chitti',
    payload: {
      id: 'chit-taken-1',
      name: 'Gold Chitty',
      setupType: 'running',
      totalPotAmount: 100000,
      monthlyInstallment: 10000,
      totalMonths: 10,
      startDate: '2026-01-01',
      historicalEntries: schedule,
      prizeTaken: false,
    },
    clientTimestamp: '2026-11-30T09:00:00+05:30',
    retryCount: 0,
  }).db;

  // Mark Chitty Amount Taken with custom amount (e.g., ₹88,500, NOT full ₹1,00,000) & date
  db = applyMutationToDb(db, {
    mutationId: 'mut-taken-mark',
    type: 'upsert_chitti',
    payload: {
      id: 'chit-taken-1',
      name: 'Gold Chitty',
      setupType: 'running',
      totalPotAmount: 100000,
      monthlyInstallment: 10000,
      totalMonths: 10,
      startDate: '2026-01-01',
      prizeTaken: true,
      prizeReceivedDate: '2026-11-15',
      actualCashReceived: 88500,
    },
    clientTimestamp: '2026-11-30T09:05:00+05:30',
    retryCount: 0,
  }).db;

  const updated = db.chittis![0];
  assert.equal(updated.prizeTaken, true);
  assert.equal(updated.actualCashReceived, 88500);
  assert.equal(updated.prizeReceivedDate, '2026-11-15');
  assert.equal(updated.setupType, 'running');
  assert.equal(updated.paymentHistory.length, 4);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, 100000);

  // Switch back to Not Taken -> clears taken date & amount while preserving payments
  db = applyMutationToDb(db, {
    mutationId: 'mut-taken-clear',
    type: 'upsert_chitti',
    payload: {
      id: 'chit-taken-1',
      name: 'Gold Chitty',
      setupType: 'running',
      totalPotAmount: 100000,
      monthlyInstallment: 10000,
      totalMonths: 10,
      startDate: '2026-01-01',
      prizeTaken: false,
    },
    clientTimestamp: '2026-11-30T09:10:00+05:30',
    retryCount: 0,
  }).db;

  const cleared = db.chittis![0];
  assert.equal(cleared.prizeTaken, false);
  assert.equal(cleared.actualCashReceived, undefined);
  assert.equal(cleared.prizeReceivedDate, undefined);
  assert.equal(cleared.paymentHistory.length, 4);
});

