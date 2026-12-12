import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_DASHBOARD_CARDS, ensureDbMigrations } from '../src/utils/migrations';
import { applyMutationToDb } from '../src/utils/syncEngine';
import {
  resolveMemberPermissions,
  checkMutationPermission,
  isRecordVisibleToMember,
} from '../src/utils/rbac';
import { evaluateAccountShortfall } from '../src/utils/overdraftCheck';
import { parseBankCsvText, buildCsvImportPreview } from '../src/utils/csvStatementImport';
import { createIsolatedDemoDatabase } from '../src/utils/demoData';
import {
  computeAiCoachMetrics,
  generateProactiveAiInsights,
  answerAiCoachQuestion,
} from '../src/utils/aiCoachEngine';
import { getISTYearMonth } from '../src/utils/dateIST';
import type { FamilyFinanceDB } from '../src/types/finance';

function buildMinimalLegacyDb(): FamilyFinanceDB {
  return {
    version: 1,
    lastUpdatedAt: '2026-10-01T10:00:00+05:30',
    settings: {
      appTitle: 'Kutumba Family Finance',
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
      dashboardCards: { ...DEFAULT_DASHBOARD_CARDS },
      moduleOrder: ['dashboard', 'expenses', 'credits', 'bankAccounts'],
      businessCategories: ['Swiggy', 'Zomato'],
      businessNames: ['Primary Business'],
      language: 'en',
      familyMembers: [
        { id: 'm-admin', name: 'Rajesh', role: 'Admin', isPrimaryOwner: true },
        { id: 'm-spouse', name: 'Lakshmi', role: 'Spouse' },
        { id: 'm-viewer', name: 'Anand', role: 'Viewer' },
      ],
      activeMemberName: 'Rajesh',
      autoLockMinutes: 15,
      securityQuestion: 'Pet name?',
      securityAnswerHash: 'preserved-sec-hash',
      passwordHash: 'preserved-pw-hash',
      salt: 'preserved-salt',
      currency: 'INR',
      updatedAt: '2026-10-01T10:00:00+05:30',
    },
    bankAccounts: [
      {
        id: 'acc-sbi',
        name: 'SBI Savings',
        accountNumberMask: 'XXXX1234',
        openingBalance: 45000,
        currentBalance: 45000,
        updatedAt: '2026-10-01T10:00:00+05:30',
      },
    ],
    bankTransfers: [],
    rentalHouses: [
      {
        id: 'h-1',
        name: 'House 1',
        address: 'Bengaluru',
        tenantName: 'Kumar',
        tenantContact: '9999999999',
        monthlyRent: 15000,
        rentDueDate: 5,
        rentStatus: 'received',
        bescomAccountNumber: '1234',
        bescomAmount: 1200,
        bescomDueDate: '2026-10-18',
        bescomStatus: 'unpaid',
        notes: 'Existing lease',
        photos: [],
        paymentHistory: [],
        updatedAt: '2026-10-01T10:00:00+05:30',
      },
    ],
    incomes: [
      {
        id: 'inc-1',
        date: '2026-10-02',
        amount: 50000,
        source: 'Salary',
        category: 'Salary',
        bankAccountId: 'acc-sbi',
        paymentMethod: 'Bank Transfer',
        description: 'October Salary',
        updatedAt: '2026-10-02T10:00:00+05:30',
      },
    ],
    expenses: [
      {
        id: 'exp-1',
        date: '2026-10-03',
        categoryId: 'cat-groceries',
        categoryName: 'Groceries',
        amount: 2500,
        bankAccountId: 'acc-sbi',
        paymentMethod: 'UPI',
        expenseScope: 'daily',
        payee: 'DMart',
        description: 'Ration',
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
        updatedAt: '2026-10-03T10:00:00+05:30',
      },
    ],
    recurringReminders: [],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    categories: [],
    auditLogs: [],
  };
}

test('ensureDbMigrations preserves historical records, credentials, and balances while initializing new collections', () => {
  const legacy = buildMinimalLegacyDb();
  const migrated = ensureDbMigrations(legacy);

  assert.equal(migrated.settings.passwordHash, 'preserved-pw-hash');
  assert.equal(migrated.settings.salt, 'preserved-salt');
  assert.equal(migrated.settings.securityAnswerHash, 'preserved-sec-hash');
  assert.equal(migrated.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 45000);
  assert.equal(migrated.incomes.length, 1);
  assert.equal(migrated.expenses.length, 1);
  assert.equal(migrated.rentalHouses.length, 1);

  // Additive collections exist cleanly
  assert.ok(Array.isArray(migrated.businessProfiles));
  assert.ok(Array.isArray(migrated.businessParties));
  assert.ok(Array.isArray(migrated.businessInventory));
  assert.ok(Array.isArray(migrated.creditCards));
  assert.ok(Array.isArray(migrated.creditCardTransactions));
  assert.ok(Array.isArray(migrated.creditCardPayments));
  assert.ok(Array.isArray(migrated.budgets));
  assert.ok(migrated.bankAccounts.some((a) => a.id === 'acc-cash' && a.accountType === 'cash'));
});

test('RBAC permissions and personal vs family visibility isolation', () => {
  const db = ensureDbMigrations(buildMinimalLegacyDb());

  const viewerPerm = resolveMemberPermissions({ id: 'm-viewer', name: 'Anand', role: 'Viewer' });
  assert.equal(viewerPerm.canAddRecords, false);
  assert.equal(viewerPerm.canDeleteRecords, false);
  assert.equal(viewerPerm.canManageSettings, false);
  assert.equal(viewerPerm.canViewReports, true);

  const spousePerm = resolveMemberPermissions({ id: 'm-spouse', name: 'Lakshmi', role: 'Spouse' });
  assert.equal(spousePerm.canAddRecords, true);
  assert.equal(spousePerm.canManageSettings, false);

  const viewerMutationCheck = checkMutationPermission(db, 'upsert_expense', 'Anand');
  assert.equal(viewerMutationCheck.allowed, false);
  assert.equal(viewerMutationCheck.missingPermission, 'canAddRecords');

  const adminMutationCheck = checkMutationPermission(db, 'update_settings', 'Rajesh');
  assert.equal(adminMutationCheck.allowed, true);

  const personalExpense = {
    visibility: 'personal' as const,
    ownerMemberId: 'm-spouse',
  };
  assert.equal(isRecordVisibleToMember(personalExpense, { id: 'm-spouse', name: 'Lakshmi', role: 'Spouse' }), true);
  assert.equal(isRecordVisibleToMember(personalExpense, { id: 'm-admin', name: 'Rajesh', role: 'Admin' }), false);

  const familyExpense = { visibility: 'family' as const, ownerMemberId: 'm-spouse' };
  assert.equal(isRecordVisibleToMember(familyExpense, { id: 'm-admin', name: 'Rajesh', role: 'Admin' }), true);
});

test('Credit card 4-digit last4 validation, zero double-deduction on swipe, and bank debit on bill payment', () => {
  let db = ensureDbMigrations(buildMinimalLegacyDb());
  const startBankBalance = db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance;

  // Reject invalid last4 (< 4 digits)
  const invalidCardRes = applyMutationToDb(db, {
    mutationId: 'mut-cc-invalid',
    type: 'upsert_credit_card',
    payload: { id: 'cc-1', cardName: 'HDFC Card', issuerBank: 'HDFC', last4: '12', creditLimit: 100000 },
    clientTimestamp: '2026-11-01T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(invalidCardRes.applied, false);
  assert.equal(invalidCardRes.skippedReason, 'invalid_payload');

  // Create valid credit card with 4-digit last4
  const validCardRes = applyMutationToDb(db, {
    mutationId: 'mut-cc-valid',
    type: 'upsert_credit_card',
    payload: {
      id: 'cc-1',
      cardName: 'HDFC Millennia',
      issuerBank: 'HDFC',
      last4: '4321',
      creditLimit: 150000,
      currentOutstanding: 0,
      defaultBankAccountId: 'acc-sbi',
    },
    clientTimestamp: '2026-11-01T10:05:00+05:30',
    retryCount: 0,
  });
  assert.equal(validCardRes.applied, true);
  db = validCardRes.db;

  // Swipe ₹5,000 on card -> bank balance MUST remain unchanged!
  const swipeRes = applyMutationToDb(db, {
    mutationId: 'mut-cc-swipe',
    type: 'upsert_credit_card_tx',
    payload: {
      id: 'cctx-1',
      cardId: 'cc-1',
      date: '2026-11-05',
      amount: 5000,
      merchant: 'DMart',
      categoryName: 'Groceries',
    },
    clientTimestamp: '2026-11-05T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(swipeRes.applied, true);
  db = swipeRes.db;
  assert.equal(db.creditCards![0].currentOutstanding, 5000);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, startBankBalance);

  // Pay ₹3,000 bill from SBI -> bank decreases by 3,000 and card outstanding drops to 2,000
  const payRes = applyMutationToDb(db, {
    mutationId: 'mut-cc-pay',
    type: 'pay_credit_card_bill',
    payload: {
      cardId: 'cc-1',
      amount: 3000,
      bankAccountId: 'acc-sbi',
      date: '2026-11-10',
    },
    clientTimestamp: '2026-11-10T10:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(payRes.applied, true);
  db = payRes.db;
  assert.equal(db.creditCards![0].currentOutstanding, 2000);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')!.currentBalance, startBankBalance - 3000);
});

test('Overdraft / insufficient balance guard evaluates shortfall properly without mutating state', () => {
  const accounts = [
    {
      id: 'acc-protected',
      name: 'Protected Savings',
      accountNumberMask: 'XXXX1111',
      openingBalance: 5000,
      currentBalance: 5000,
      allowOverdraft: false,
      updatedAt: '2026-11-01',
    },
    {
      id: 'acc-od',
      name: 'Business OD',
      accountNumberMask: 'XXXX2222',
      openingBalance: 5000,
      currentBalance: 5000,
      allowOverdraft: true,
      updatedAt: '2026-11-01',
    },
  ];

  const guarded = evaluateAccountShortfall(accounts, 'acc-protected', 6200);
  assert.ok(guarded);
  assert.equal(guarded?.requiresConfirmation, true);
  assert.equal(guarded?.shortfall, 1200);

  // Editing an already-paid ₹2,000 expense to ₹6,200 means priorDeductedAmount = 2000 -> available 7000 -> no shortfall
  const editedAllowed = evaluateAccountShortfall(accounts, 'acc-protected', 6200, {
    priorDeductedAmount: 2000,
  });
  assert.equal(editedAllowed, null);

  // OD-enabled account skips warning
  const odAllowed = evaluateAccountShortfall(accounts, 'acc-od', 9000);
  assert.equal(odAllowed, null);
});

test('CSV statement import parses Indian date formats, infers categories, and flags duplicates', () => {
  const db = ensureDbMigrations(buildMinimalLegacyDb());
  const csv = [
    'Date,Narration,Debit,Credit',
    '03/10/2026,DMart Ration,2500,',
    '11/11/2026,BESCOM Electricity Bill,1840,',
    '12-Nov-2026,Salary Credit,,75000',
  ].join('\n');

  const parsed = parseBankCsvText(csv);
  assert.equal(parsed.headers.length, 4);
  assert.equal(parsed.rows.length, 3);

  const preview = buildCsvImportPreview(parsed, parsed.suggestedColumns, db, 'acc-sbi', 'bank');
  assert.equal(preview.length, 3);
  assert.equal(preview[0].isDuplicate, true);
  assert.equal(preview[0].selected, false);

  assert.equal(preview[1].date, '2026-11-11');
  assert.equal(preview[1].type, 'debit');
  assert.equal(preview[1].categoryName, 'Electricity');
  assert.equal(preview[1].isDuplicate, false);
  assert.equal(preview[1].selected, true);

  assert.equal(preview[2].date, '2026-11-12');
  assert.equal(preview[2].type, 'credit');
  assert.equal(preview[2].amount, 75000);
});

test('Demo Mode generator builds an isolated dataset and AI Coach produces bilingual insights', () => {
  const demoDb = createIsolatedDemoDatabase('en');
  const monthKey = getISTYearMonth();
  assert.ok(demoDb.bankAccounts.length >= 2);
  assert.ok((demoDb.businessProfiles || []).length >= 1);
  assert.ok((demoDb.creditCards || []).length >= 1);
  assert.ok((demoDb.budgets || []).length >= 1);

  const metrics = computeAiCoachMetrics(demoDb);
  assert.equal(metrics.monthKey, monthKey);
  assert.ok(metrics.totalLiquidBalance > 0);
  assert.ok(metrics.safeToSpend >= 0);

  const insights = generateProactiveAiInsights(demoDb);
  assert.ok(insights.length >= 2);

  const replyEn = answerAiCoachQuestion('How much is safe to spend?', demoDb, 'en');
  assert.ok(replyEn.includes('₹'));
  const replyKn = answerAiCoachQuestion('ಎಷ್ಟು ಖರ್ಚು ಮಾಡಬಹುದು?', demoDb, 'kn');
  assert.ok(replyKn.includes('₹'));
});

test('STRICT NO-SMS POLICY: codebase contains zero SMS reading, permission, or parser code', () => {
  const roots = [
    path.resolve(process.cwd(), 'src'),
    path.resolve(process.cwd(), 'server.ts'),
    path.resolve(process.cwd(), 'index.html'),
  ];

  const forbiddenPatterns = [
    /READ_SMS/i,
    /RECEIVE_SMS/i,
    /SEND_SMS/i,
    /SmsManager/i,
    /smsInbox/i,
    /readSms/i,
    /parseSms/i,
    /\bsms\s+(reader|import|parse|inbox|permission|transaction)/i,
  ];

  function collectFiles(target: string): string[] {
    if (!fs.existsSync(target)) return [];
    const stat = fs.statSync(target);
    if (stat.isFile()) return [target];
    const entries = fs.readdirSync(target, { withFileTypes: true });
    return entries.flatMap((entry) => {
      if (entry.name === 'node_modules' || entry.name === 'dist') return [];
      return collectFiles(path.join(target, entry.name));
    });
  }

  const files = roots.flatMap(collectFiles);
  assert.ok(files.length > 10, 'Expected source files to scan');

  const violations: string[] = [];
  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(content)) {
        violations.push(`${path.relative(process.cwd(), filePath)} matched ${pattern}`);
      }
    }
  }

  assert.deepEqual(violations, [], `Found forbidden SMS code: ${violations.join(', ')}`);
});
